// A stand-in for Predok in the test process: OAuth (discovery, DCR, PKCE, rotation of refresh
// tokens with reuse detection) and an MCP endpoint, on 127.0.0.1 and a free port. It never talks to
// the real predok.ai. Every secret it issues is recorded, so that tests can look for leaks.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { z } from "zod";

const Registration = z.object({ redirect_uris: z.array(z.string()).default([]) });
const RpcMessage = z.object({
  id: z.number(),
  method: z.string(),
  params: z.object({ name: z.string().optional(), arguments: z.unknown().optional() }).optional(),
});

export type AuthorizeMode = "approve" | "deny" | "wrong-state";

export interface ToolAnswer {
  content: { type: "text"; text: string }[];
  structuredContent?: unknown;
  isError?: boolean;
}

export interface FakePredok {
  readonly origin: string;
  readonly mcp: string;
  /** Every token and code the server handed out. */
  readonly secrets: Set<string>;
  /** How the authorization page answers. */
  authorizeMode: AuthorizeMode;
  /** The token endpoint refuses the code with `invalid_grant`. */
  refuseCode: boolean;
  /** Drop `S256` from the server document. */
  withoutS256: boolean;
  /** `expires_in` of new access tokens. */
  accessSeconds: number;
  /** Answers `tools/call`; the default answers `{ok: true}`. */
  tool: (name: string, args: unknown) => ToolAnswer;
  readonly counts: {
    register: number;
    refresh: number;
    toolCalls: number;
    mcpUnauthorized: number;
  };
  /** Paths of every request with their bearer token, in order (for the upload route tests). */
  readonly requests: { method: string; path: string }[];
  /** The server forgets every access token (as if they expired there). */
  expireAccessTokens(): void;
  /** The grant is revoked: no token works and no refresh is accepted. */
  revokeAll(): void;
  close(): Promise<void>;
}

interface Code {
  clientId: string;
  redirectUri: string;
  challenge: string;
  resource: string;
}

export async function startFakePredok(): Promise<FakePredok> {
  let counter = 0;
  const clients = new Map<string, string[]>();
  const codes = new Map<string, Code>();
  const access = new Set<string>();
  const refresh = new Map<string, { clientId: string; spent: boolean }>();
  let revoked = false;

  const state: {
    authorizeMode: AuthorizeMode;
    refuseCode: boolean;
    withoutS256: boolean;
    accessSeconds: number;
    tool: (name: string, args: unknown) => ToolAnswer;
  } = {
    authorizeMode: "approve",
    refuseCode: false,
    withoutS256: false,
    accessSeconds: 3600,
    tool: () => ({ content: [{ type: "text", text: "готово" }], structuredContent: { ok: true } }),
  };
  const secrets = new Set<string>();
  const counts = { register: 0, refresh: 0, toolCalls: 0, mcpUnauthorized: 0 };
  const requests: { method: string; path: string }[] = [];

  function secret(kind: string): string {
    counter += 1;
    const value = `${kind}-${String(counter)}-${createHash("sha256")
      .update(`${kind}${String(counter)}`)
      .digest("hex")
      .slice(0, 24)}`;
    secrets.add(value);
    return value;
  }

  function issue(clientId: string): Record<string, unknown> {
    const accessToken = secret("ACCESS");
    const refreshToken = secret("REFRESH");
    access.add(accessToken);
    refresh.set(refreshToken, { clientId, spent: false });
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: state.accessSeconds,
      refresh_token: refreshToken,
    };
  }

  let origin = "";
  const json = (response: ServerResponse, status: number, body: unknown, headers = {}): void => {
    response.writeHead(status, { "content-type": "application/json", ...headers });
    response.end(JSON.stringify(body));
  };

  const server: Server = createServer((request, response) => {
    void handle(request, response).catch(() => {
      if (!response.headersSent) json(response, 500, { error: "server_error" });
    });
  });

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? "/", origin);
    const body = await readBody(request);
    requests.push({ method: request.method ?? "", path: url.pathname });
    const bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? "")?.[1];
    const authorized = bearer !== undefined && access.has(bearer) && !revoked;
    const unauthorized = (): void => {
      json(
        response,
        401,
        { error: "unauthorized" },
        {
          "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
        },
      );
    };

    if (url.pathname === "/.well-known/oauth-protected-resource") {
      json(response, 200, { resource: `${origin}/mcp`, authorization_servers: [origin] });
      return;
    }
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      json(response, 200, {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        response_types_supported: ["code"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        code_challenge_methods_supported: state.withoutS256 ? ["plain"] : ["S256"],
        token_endpoint_auth_methods_supported: ["none"],
      });
      return;
    }
    if (url.pathname === "/oauth/register" && request.method === "POST") {
      const parsed = Registration.parse(JSON.parse(body));
      counts.register += 1;
      const clientId = `client-${String(counts.register)}`;
      clients.set(clientId, parsed.redirect_uris);
      json(response, 201, { client_id: clientId, redirect_uris: parsed.redirect_uris });
      return;
    }
    if (url.pathname === "/oauth/authorize" && request.method === "GET") {
      const q = url.searchParams;
      const clientId = q.get("client_id") ?? "";
      const redirectUri = q.get("redirect_uri") ?? "";
      const registered = clients.get(clientId) ?? [];
      const loopback = new URL(redirectUri);
      const accepted = registered.some((uri) => {
        const r = new URL(uri);
        return r.hostname === loopback.hostname && r.pathname === loopback.pathname;
      });
      if (
        !accepted ||
        q.get("response_type") !== "code" ||
        q.get("code_challenge_method") !== "S256" ||
        q.get("resource") !== `${origin}/mcp` ||
        (q.get("state") ?? "") === "" ||
        (q.get("code_challenge") ?? "") === ""
      ) {
        json(response, 400, { error: "invalid_request" });
        return;
      }
      const back = new URL(redirectUri);
      if (state.authorizeMode === "deny") {
        back.searchParams.set("error", "access_denied");
        back.searchParams.set("state", q.get("state") ?? "");
      } else {
        const code = secret("CODE");
        codes.set(code, {
          clientId,
          redirectUri,
          challenge: q.get("code_challenge") ?? "",
          resource: q.get("resource") ?? "",
        });
        back.searchParams.set("code", code);
        back.searchParams.set(
          "state",
          state.authorizeMode === "wrong-state" ? "someone-else" : (q.get("state") ?? ""),
        );
      }
      response.writeHead(302, { location: back.toString() }).end();
      return;
    }
    if (url.pathname === "/oauth/token" && request.method === "POST") {
      const form = new URLSearchParams(body);
      const clientId = form.get("client_id") ?? "";
      if (form.get("grant_type") === "authorization_code") {
        const code = codes.get(form.get("code") ?? "");
        codes.delete(form.get("code") ?? "");
        const verifier = form.get("code_verifier") ?? "";
        const challenge = createHash("sha256").update(verifier).digest("base64url");
        if (
          state.refuseCode ||
          code?.clientId !== clientId ||
          code.redirectUri !== form.get("redirect_uri") ||
          code.resource !== form.get("resource") ||
          code.challenge !== challenge
        ) {
          json(response, 400, {
            error: "invalid_grant",
            error_description: "code is no longer valid",
          });
          return;
        }
        json(response, 200, issue(clientId));
        return;
      }
      if (form.get("grant_type") === "refresh_token") {
        counts.refresh += 1;
        const token = refresh.get(form.get("refresh_token") ?? "");
        if (revoked) {
          json(response, 400, { error: "invalid_grant", error_description: "grant was revoked" });
          return;
        }
        if (token?.clientId !== clientId) {
          json(response, 400, {
            error: "invalid_grant",
            error_description: "unknown refresh token",
          });
          return;
        }
        if (token.spent) {
          revoked = true;
          json(response, 400, {
            error: "invalid_grant",
            error_description: "refresh token was reused",
          });
          return;
        }
        token.spent = true;
        json(response, 200, issue(clientId));
        return;
      }
      json(response, 400, { error: "unsupported_grant_type" });
      return;
    }
    if (url.pathname === "/mcp" && request.method === "POST") {
      if (!authorized) {
        counts.mcpUnauthorized += 1;
        unauthorized();
        return;
      }
      const message = RpcMessage.parse(JSON.parse(body));
      if (message.method === "initialize") {
        json(response, 200, {
          jsonrpc: "2.0",
          id: message.id,
          result: {
            protocolVersion: "2025-06-18",
            capabilities: { tools: {} },
            serverInfo: { name: "fake-predok" },
          },
        });
        return;
      }
      if (message.method === "tools/call") {
        counts.toolCalls += 1;
        json(response, 200, {
          jsonrpc: "2.0",
          id: message.id,
          result: state.tool(message.params?.name ?? "", message.params?.arguments),
        });
        return;
      }
      json(response, 200, {
        jsonrpc: "2.0",
        id: message.id,
        error: { code: -32601, message: "no such method" },
      });
      return;
    }
    if (url.pathname.startsWith("/submissions")) {
      if (!authorized) {
        unauthorized();
        return;
      }
      json(response, 200, {
        path: url.pathname,
        body: body === "" ? null : z.unknown().parse(JSON.parse(body)),
      });
      return;
    }
    json(response, 404, { error: "not_found" });
  }

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  origin = `http://127.0.0.1:${String(address.port)}`;

  return Object.assign(state, {
    origin,
    mcp: `${origin}/mcp`,
    secrets,
    counts,
    requests,
    expireAccessTokens: () => {
      access.clear();
    },
    revokeAll: () => {
      revoked = true;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  });
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", reject);
  });
}

/** A browser for tests: opens the authorization address and follows the redirect to the loopback. */
export async function fakeBrowser(url: string): Promise<void> {
  const response = await fetch(url, { redirect: "follow" });
  await response.text();
}
