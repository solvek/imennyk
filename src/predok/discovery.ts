// Finds the OAuth addresses of Predok from the address of its MCP, as any MCP client does
// (docs/changes/contracts/predok-api.md, section 1): 401 → protected resource → authorization server.
import { z } from "zod";
import { PredokError } from "./errors.ts";
import { type Fetch, readJson, send } from "./http.ts";

/** The address of the MCP of Predok when nothing else is given. */
export const DEFAULT_MCP_URL = "https://api.predok.ai/mcp";

/** The MCP protocol version the client speaks. */
export const MCP_PROTOCOL_VERSION = "2025-06-18";

export interface PredokEndpoints {
  /** The address the client was given. */
  readonly mcp: string;
  /** The exact address of the MCP from the protected resource document; goes as `resource`. */
  readonly resource: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly registrationEndpoint: string;
  /** Where a refresh token is revoked (RFC 7009), when the server says. */
  readonly revocationEndpoint?: string;
}

const ResourceDocument = z.object({
  resource: z.url(),
  authorization_servers: z.array(z.url()).min(1),
});

const ServerDocument = z.object({
  issuer: z.string(),
  authorization_endpoint: z.url(),
  token_endpoint: z.url(),
  registration_endpoint: z.url().optional(),
  revocation_endpoint: z.url().optional(),
  code_challenge_methods_supported: z.array(z.string()).optional(),
});

/** Asks the MCP without a token and follows the documents its 401 points to. */
export async function discover(mcp: string, fetchFn: Fetch): Promise<PredokEndpoints> {
  const probe = await send(fetchFn, mcp, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" }),
  });
  await probe.body?.cancel();
  const metadataUrl = resourceMetadataUrl(probe.headers.get("www-authenticate"));
  if (probe.status !== 401 || metadataUrl === undefined) {
    throw new PredokError(
      "failed",
      `${mcp} does not look like the MCP of Predok: no 401 answer with the address of the resource document`,
    );
  }
  const resource = await readJson(
    await send(fetchFn, metadataUrl, { headers: { accept: "application/json" } }),
    ResourceDocument,
    "resource document",
  );
  const [issuer] = resource.authorization_servers;
  if (issuer === undefined)
    throw new PredokError("failed", "the resource document names no login server");
  const server = await readJson(
    await send(fetchFn, serverMetadataUrl(issuer), { headers: { accept: "application/json" } }),
    ServerDocument,
    "login server document",
  );
  if (trimSlash(server.issuer) !== trimSlash(issuer)) {
    throw new PredokError("failed", "the login server document belongs to another server");
  }
  if (!(server.code_challenge_methods_supported ?? []).includes("S256")) {
    throw new PredokError("failed", "the login server does not support PKCE S256");
  }
  if (server.registration_endpoint === undefined) {
    throw new PredokError("failed", "the login server has no client registration address");
  }
  return {
    mcp,
    resource: resource.resource,
    authorizationEndpoint: server.authorization_endpoint,
    tokenEndpoint: server.token_endpoint,
    registrationEndpoint: server.registration_endpoint,
    ...(server.revocation_endpoint === undefined
      ? {}
      : { revocationEndpoint: server.revocation_endpoint }),
  };
}

/** The address of the upload routes beside an MCP address: the last `mcp` becomes `submissions`. */
export function submissionsUrl(mcp: string): string {
  const url = new URL(mcp);
  if (!/\/mcp\/?$/.test(url.pathname)) {
    throw new PredokError("failed", `the MCP address ${mcp} does not end in /mcp`);
  }
  url.pathname = url.pathname.replace(/\/mcp\/?$/, "/submissions");
  url.search = "";
  url.hash = "";
  return url.toString();
}

function resourceMetadataUrl(header: string | null): string | undefined {
  if (header === null) return undefined;
  const value = /resource_metadata="([^"]+)"/.exec(header)?.[1];
  return value !== undefined && URL.canParse(value) ? value : undefined;
}

/** RFC 8414 §3: the well-known part goes between the host and the path of the issuer. */
function serverMetadataUrl(issuer: string): string {
  const url = new URL(issuer);
  const path = url.pathname === "/" ? "" : trimSlash(url.pathname);
  return `${url.origin}/.well-known/oauth-authorization-server${path}`;
}

function trimSlash(text: string): string {
  return text.endsWith("/") ? text.slice(0, -1) : text;
}
