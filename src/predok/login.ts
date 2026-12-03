// The login of `imennyk login`: discovery, registration, PKCE, the loopback return and the code
// exchange. Everything outside the process (network, storage, browser, clock, randomness) is
// passed in.
import type { CredentialStore, Credentials } from "./credentials.ts";
import { discover } from "./discovery.ts";
import { PredokError } from "./errors.ts";
import type { Fetch } from "./http.ts";
import type { StartLoopback } from "./loopback.ts";
import { authorizationUrl, exchangeCode, OAuthError, registerClient } from "./oauth.ts";
import { challengeOf, createState, createVerifier, type RandomBytes } from "./pkce.ts";

export interface LoginDeps {
  readonly fetch: Fetch;
  readonly store: CredentialStore;
  readonly startLoopback: StartLoopback;
  /** Shows the authorization address to the person (opens a browser, prints it, or both). */
  readonly openBrowser: (url: string) => void | Promise<void>;
  readonly randomBytes: RandomBytes;
  readonly now: () => Date;
  /** How long to wait for the browser to come back; 5 minutes by default. */
  readonly timeoutMs?: number;
}

export interface LoginResult {
  readonly mcp: string;
  readonly accessExpiresAt: string;
  /** Where the credentials were written. */
  readonly location: string;
}

/** Logs in to the Predok behind `mcp` and stores the credentials. */
export async function login(mcp: string, deps: LoginDeps): Promise<LoginResult> {
  const endpoints = await discover(mcp, deps.fetch);
  const clientId =
    (await reusableClientId(deps.store, endpoints.resource, endpoints.tokenEndpoint)) ??
    (await registerClient(deps.fetch, endpoints.registrationEndpoint));
  const receiver = await deps.startLoopback();
  try {
    const verifier = createVerifier(deps.randomBytes);
    const state = createState(deps.randomBytes);
    await deps.openBrowser(
      authorizationUrl(endpoints.authorizationEndpoint, {
        clientId,
        redirectUri: receiver.redirectUri,
        challenge: challengeOf(verifier),
        state,
        resource: endpoints.resource,
      }),
    );
    const back = await withTimeout(receiver.result, deps.timeoutMs ?? 300_000);
    if (back.state !== state) {
      throw new PredokError(
        "failed",
        "the answer of the browser does not belong to this login (state does not match)",
      );
    }
    if (back.kind === "error") {
      throw new PredokError(
        "failed",
        back.error === "access_denied"
          ? "access not granted: the login was cancelled on the page of Predok"
          : `Predok gave no login code (${back.error})`,
      );
    }
    let tokens;
    try {
      tokens = await exchangeCode(deps.fetch, endpoints.tokenEndpoint, {
        code: back.code,
        verifier,
        clientId,
        redirectUri: receiver.redirectUri,
        resource: endpoints.resource,
      });
    } catch (error) {
      if (error instanceof OAuthError) {
        throw new PredokError("failed", `Predok did not issue a token (${error.error})`);
      }
      throw error;
    }
    const credentials: Credentials = {
      version: 1,
      mcp,
      resource: endpoints.resource,
      token_endpoint: endpoints.tokenEndpoint,
      client_id: clientId,
      refresh_token: tokens.refreshToken,
      access_token: tokens.accessToken,
      access_expires_at: new Date(deps.now().getTime() + tokens.expiresIn * 1000).toISOString(),
    };
    await deps.store.withLock(() => deps.store.write(credentials));
    return { mcp, accessExpiresAt: credentials.access_expires_at, location: deps.store.location };
  } finally {
    await receiver.close();
  }
}

/** The client registered by an earlier login to the same server, if any. */
async function reusableClientId(
  store: CredentialStore,
  resource: string,
  tokenEndpoint: string,
): Promise<string | undefined> {
  const stored = await store.read();
  return stored.kind === "ok" &&
    stored.credentials.resource === resource &&
    stored.credentials.token_endpoint === tokenEndpoint
    ? stored.credentials.client_id
    : undefined;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new PredokError("failed", "the browser did not come back to Imennyk in time; try again"),
      );
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}
