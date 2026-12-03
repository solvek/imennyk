// The client of the MCP of Predok (docs/changes/contracts/predok-api.md, section 3): a fresh
// access token, one refresh and one retry on 401, `initialize` then `tools/call`, the refusal for
// points, and requests to the upload routes with the same token.
import { z } from "zod";
import { accessFresh, type CredentialStore, type Credentials } from "./credentials.ts";
import { VERSION } from "../version.ts";
import { DEFAULT_MCP_URL, MCP_PROTOCOL_VERSION, submissionsUrl } from "./discovery.ts";
import { loginRequired, PredokError } from "./errors.ts";
import { type Fetch, readJson, send } from "./http.ts";
import { OAuthError, refreshTokens } from "./oauth.ts";

export interface ClientDeps {
  readonly fetch: Fetch;
  readonly store: CredentialStore;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  /** The MCP address asked for; when it differs from the one of the login, the login is refused. */
  readonly mcp?: string;
  /** Pause before repeating a call refused for too many concurrent calls; 3 s by default. */
  readonly busyPauseMs?: number;
}

export interface ToolResult<T> {
  /** `structuredContent`, checked with the schema. */
  readonly data: T;
  /** The text blocks of `content`, for a person, as they came. */
  readonly text: readonly string[];
}

export interface PredokClient {
  /** The MCP address of the login. */
  mcp(): Promise<string>;
  callTool<T>(
    name: string,
    args: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<ToolResult<T>>;
  /**
   * A request to the upload routes (`<submissions><path>`) with the token of the login; the caller
   * reads the answer. A JSON `body` is sent as JSON.
   */
  request(
    path: string,
    init: { readonly method: string; readonly body?: unknown },
  ): Promise<Response>;
  /**
   * A request to a route the server leaves open (the consent): no token, no login needed. The
   * address is the one asked for, else the one of the login, else the default.
   */
  publicRequest(path: string): Promise<Response>;
}

/** How many times a call refused for too many concurrent calls is repeated. */
const BUSY_RETRIES = 3;

const BUSY_TEXTS = ["Забагато одночасних викликів", "Too many concurrent"];

const RpcResponse = z.union([
  z.object({ jsonrpc: z.literal("2.0"), result: z.unknown() }),
  z.object({
    jsonrpc: z.literal("2.0"),
    error: z.object({ code: z.number(), message: z.string() }),
  }),
]);

const ToolCallResult = z.object({
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })).default([]),
  structuredContent: z.unknown().optional(),
  isError: z.boolean().optional(),
});

const Refusal = z.object({
  refusal: z.object({ reason: z.literal("points") }).loose(),
  points: z.record(z.string(), z.unknown()),
});

/** The daily limit of dictionary snapshots (docs/changes/contracts/dictionary-snapshot.md). */
const DictionaryLimit = z.object({
  dictionary_limit: z.looseObject({ per_day: z.number(), resets_at: z.string() }),
});

export function createPredokClient(deps: ClientDeps): PredokClient {
  let initialized = false;
  let nextId = 1;

  async function load(): Promise<Credentials> {
    const stored = await deps.store.read();
    if (stored.kind === "none") throw loginRequired("not logged in to Predok");
    if (stored.kind === "invalid")
      throw loginRequired(`the file ${deps.store.location} is damaged`);
    if (deps.mcp !== undefined && deps.mcp !== stored.credentials.mcp) {
      throw loginRequired(`logged in to ${stored.credentials.mcp}, not to ${deps.mcp}`);
    }
    return stored.credentials;
  }

  /**
   * Refreshes under the lock. A process that waited for the lock first reads the file again: when
   * another one already spent `spent`, its fresh pair is used. The new pair is on disk before it is
   * used; a failed write is not repeated with the old refresh token.
   */
  function refresh(spent: string): Promise<Credentials> {
    return deps.store.withLock(async () => {
      const current = await load();
      if (current.refresh_token !== spent && accessFresh(current, deps.now())) return current;
      let tokens;
      try {
        tokens = await refreshTokens(
          deps.fetch,
          current.token_endpoint,
          current.refresh_token,
          current.client_id,
        );
      } catch (error) {
        if (error instanceof OAuthError && error.error === "invalid_grant") {
          throw loginRequired("Predok no longer accepts this login");
        }
        if (error instanceof OAuthError) {
          throw new PredokError("failed", `Predok did not refresh the token (${error.error})`);
        }
        throw error;
      }
      const next: Credentials = {
        ...current,
        refresh_token: tokens.refreshToken,
        access_token: tokens.accessToken,
        access_expires_at: new Date(deps.now().getTime() + tokens.expiresIn * 1000).toISOString(),
      };
      await deps.store.write(next);
      return next;
    });
  }

  /** Sends with a fresh token; on 401 refreshes once and sends once more. */
  async function authorized(
    attempt: (credentials: Credentials) => Promise<Response>,
  ): Promise<Response> {
    let credentials = await load();
    if (!accessFresh(credentials, deps.now()))
      credentials = await refresh(credentials.refresh_token);
    const first = await attempt(credentials);
    if (first.status !== 401) return first;
    await first.body?.cancel();
    const second = await attempt(await refresh(credentials.refresh_token));
    if (second.status !== 401) return second;
    await second.body?.cancel();
    throw loginRequired("Predok does not accept the token");
  }

  async function rpc(method: string, params: unknown): Promise<unknown> {
    const id = nextId++;
    const response = await authorized((credentials) =>
      send(deps.fetch, credentials.mcp, {
        method: "POST",
        headers: {
          authorization: `Bearer ${credentials.access_token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": MCP_PROTOCOL_VERSION,
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      }),
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new PredokError(
        "failed",
        `the MCP of Predok answered HTTP ${String(response.status)} to ${method}`,
      );
    }
    const answer = await readJson(response, RpcResponse, `MCP ${method}`);
    if ("error" in answer) {
      throw new PredokError(
        "failed",
        `the MCP of Predok refused ${method}: ${answer.error.message}`,
      );
    }
    return answer.result;
  }

  async function initialize(): Promise<void> {
    if (initialized) return;
    await rpc("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "imennyk", version: VERSION },
    });
    initialized = true;
  }

  return {
    async mcp() {
      return (await load()).mcp;
    },

    async callTool<T>(name: string, args: Record<string, unknown>, schema: z.ZodType<T>) {
      await initialize();
      for (let attempt = 0; ; attempt++) {
        const parsed = ToolCallResult.safeParse(await rpc("tools/call", { name, arguments: args }));
        if (!parsed.success) {
          throw new PredokError("failed", `tool ${name}: unexpected answer`);
        }
        const result = parsed.data;
        const text = result.content.flatMap((block) =>
          block.text === undefined ? [] : [block.text],
        );
        if (result.isError === true) {
          const refusal = Refusal.safeParse(result.structuredContent);
          if (refusal.success) {
            throw new PredokError("points_refused", text.join("\n"), {
              refusal: refusal.data.refusal,
              points: refusal.data.points,
            });
          }
          const limit = DictionaryLimit.safeParse(result.structuredContent);
          if (limit.success) {
            throw new PredokError("rejected", text.join("\n"), {
              reason: "dictionary_limit",
              dictionary_limit: limit.data.dictionary_limit,
            });
          }
          if (isBusy(text) && attempt < BUSY_RETRIES) {
            await deps.sleep(deps.busyPauseMs ?? 3000);
            continue;
          }
          throw new PredokError("failed", `tool ${name}: ${text.join("\n")}`);
        }
        const data = schema.safeParse(result.structuredContent);
        if (!data.success) {
          throw new PredokError("failed", `tool ${name}: unexpected structuredContent`);
        }
        return { data: data.data, text };
      }
    },

    async publicRequest(path) {
      let mcp = deps.mcp;
      if (mcp === undefined) {
        const stored = await deps.store.read();
        mcp = stored.kind === "ok" ? stored.credentials.mcp : DEFAULT_MCP_URL;
      }
      return send(deps.fetch, `${submissionsUrl(mcp)}${path}`, {
        method: "GET",
        headers: { accept: "application/json" },
      });
    },

    async request(path, init) {
      return authorized((credentials) => {
        const headers: Record<string, string> = {
          authorization: `Bearer ${credentials.access_token}`,
          accept: "application/json",
        };
        const request: RequestInit = { method: init.method, headers };
        if (init.body !== undefined) {
          headers["content-type"] = "application/json";
          request.body = JSON.stringify(init.body);
        }
        return send(deps.fetch, `${submissionsUrl(credentials.mcp)}${path}`, request);
      });
    },
  };
}

function isBusy(text: readonly string[]): boolean {
  return text.some((line) => BUSY_TEXTS.some((busy) => line.startsWith(busy)));
}
