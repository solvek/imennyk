// The OAuth 2.1 requests of a public client: dynamic registration (RFC 7591), the authorization
// address, the code exchange with PKCE and the refresh with rotation.
import { z } from "zod";
import { PredokError } from "./errors.ts";
import { type Fetch, readJson, send } from "./http.ts";

/** The loopback address registered for the client; the server accepts any port on it. */
export const REGISTERED_REDIRECT_URI = "http://127.0.0.1/callback";

export const CLIENT_NAME = "Imennyk CLI";

/** An error the token endpoint answered with (`invalid_grant` and so on). */
export class OAuthError extends Error {
  override readonly name = "OAuthError";
  readonly error: string;

  constructor(error: string, description: string | undefined) {
    super(description === undefined ? error : `${error}: ${description}`);
    this.error = error;
  }
}

export interface TokenSet {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Seconds the access token lives, as the server said. */
  readonly expiresIn: number;
}

const Registration = z.object({ client_id: z.string().min(1) });

const TokenResponse = z.object({
  access_token: z.string().min(1),
  token_type: z.string().refine((type) => type.toLowerCase() === "bearer"),
  expires_in: z.number().int().positive(),
  refresh_token: z.string().min(1),
});

const ErrorResponse = z.object({
  error: z.string().min(1),
  error_description: z.string().optional(),
});

/** Registers the client and returns its `client_id`. */
export async function registerClient(
  fetchFn: Fetch,
  registrationEndpoint: string,
): Promise<string> {
  const response = await send(fetchFn, registrationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: [REGISTERED_REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new PredokError(
      "failed",
      `the login server did not register the client (HTTP ${String(response.status)})`,
    );
  }
  return (await readJson(response, Registration, "client registration")).client_id;
}

export interface AuthorizationRequest {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly challenge: string;
  readonly state: string;
  readonly resource: string;
}

/** The address the browser opens. */
export function authorizationUrl(endpoint: string, request: AuthorizationRequest): string {
  const url = new URL(endpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", request.clientId);
  url.searchParams.set("redirect_uri", request.redirectUri);
  url.searchParams.set("code_challenge", request.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("state", request.state);
  url.searchParams.set("resource", request.resource);
  return url.toString();
}

export interface CodeExchange {
  readonly code: string;
  readonly verifier: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly resource: string;
}

export function exchangeCode(
  fetchFn: Fetch,
  tokenEndpoint: string,
  exchange: CodeExchange,
): Promise<TokenSet> {
  return tokenRequest(fetchFn, tokenEndpoint, {
    grant_type: "authorization_code",
    code: exchange.code,
    code_verifier: exchange.verifier,
    client_id: exchange.clientId,
    redirect_uri: exchange.redirectUri,
    resource: exchange.resource,
  });
}

/** Trades a refresh token for a new pair; the server revokes the old refresh token. */
export function refreshTokens(
  fetchFn: Fetch,
  tokenEndpoint: string,
  refreshToken: string,
  clientId: string,
): Promise<TokenSet> {
  return tokenRequest(fetchFn, tokenEndpoint, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId,
  });
}

/**
 * Revokes a refresh token (RFC 7009): the server then ends the whole grant. An answer other than
 * 200 is an error; the token never goes into the message.
 */
export async function revokeRefreshToken(
  fetchFn: Fetch,
  revocationEndpoint: string,
  refreshToken: string,
  clientId: string,
): Promise<void> {
  const response = await send(fetchFn, revocationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      token: refreshToken,
      token_type_hint: "refresh_token",
      client_id: clientId,
    }).toString(),
  });
  await response.body?.cancel();
  if (!response.ok) {
    throw new PredokError(
      "failed",
      `the login server did not revoke the grant (HTTP ${String(response.status)})`,
    );
  }
}

async function tokenRequest(
  fetchFn: Fetch,
  tokenEndpoint: string,
  form: Record<string, string>,
): Promise<TokenSet> {
  const response = await send(fetchFn, tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form).toString(),
  });
  if (response.status === 400 || response.status === 401) {
    const error = await readJson(response, ErrorResponse, "refusal of the login server");
    throw new OAuthError(error.error, error.error_description);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new PredokError(
      "failed",
      `the login server did not issue a token (HTTP ${String(response.status)})`,
    );
  }
  const tokens = await readJson(response, TokenResponse, "token issue");
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresIn: tokens.expires_in,
  };
}
