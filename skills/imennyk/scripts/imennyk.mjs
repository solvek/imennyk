// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  external_exports,
  localWorkspace
} from "./chunk-CRSMNZ72.mjs";

// src/predok/cli.ts
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";

// src/predok/command.ts
import { parseArgs } from "node:util";

// src/predok/credentials.ts
import { join } from "node:path";
var Credentials = external_exports.object({
  version: external_exports.literal(1),
  /** The MCP address the login was made for. */
  mcp: external_exports.url(),
  /** The exact `resource` the tokens were issued for. */
  resource: external_exports.url(),
  token_endpoint: external_exports.url(),
  client_id: external_exports.string().min(1),
  refresh_token: external_exports.string().min(1),
  access_token: external_exports.string().min(1),
  access_expires_at: external_exports.iso.datetime({ offset: true })
});
function parseCredentials(text) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: "invalid" };
  }
  const parsed = Credentials.safeParse(value);
  return parsed.success ? { kind: "ok", credentials: parsed.data } : { kind: "invalid" };
}
function credentialsPath(env, home) {
  const config = env.XDG_CONFIG_HOME;
  return join(
    config !== void 0 && config !== "" ? config : join(home, ".config"),
    "imennyk",
    "predok.json"
  );
}
function accessFresh(credentials, now, marginMs = 6e4) {
  return Date.parse(credentials.access_expires_at) - now.getTime() > marginMs;
}

// src/predok/errors.ts
var EXIT_CODES = {
  failed: 1,
  login_required: 3,
  points_refused: 4,
  rejected: 5
};
var PredokError = class extends Error {
  name = "PredokError";
  code;
  exitCode;
  /** Data for `--json` beside `error` and `message` (for a refusal: `refusal` and `points`). */
  details;
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.exitCode = EXIT_CODES[code];
    this.details = details;
  }
};

// src/predok/http.ts
async function send(fetchFn, url, init) {
  try {
    return await fetchFn(url, { ...init, redirect: "error" });
  } catch {
    throw new PredokError("failed", `\u043D\u0435 \u0432\u0434\u0430\u043B\u043E\u0441\u044F \u0437'\u0454\u0434\u043D\u0430\u0442\u0438\u0441\u044F \u0437 ${originOf(url)}`);
  }
}
async function readJson(response, schema, what) {
  let body;
  try {
    body = await response.json();
  } catch {
    throw new PredokError("failed", `${what}: \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u044C \u043D\u0435 JSON (HTTP ${String(response.status)})`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new PredokError(
      "failed",
      `${what}: \u043D\u0435\u0441\u043F\u043E\u0434\u0456\u0432\u0430\u043D\u0430 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u044C (HTTP ${String(response.status)})`
    );
  }
  return parsed.data;
}
function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return "\u0441\u0435\u0440\u0432\u0435\u0440\u043E\u043C";
  }
}

// src/predok/discovery.ts
var DEFAULT_MCP_URL = "https://api.predok.ai/mcp";
var ResourceDocument = external_exports.object({
  resource: external_exports.url(),
  authorization_servers: external_exports.array(external_exports.url()).min(1)
});
var ServerDocument = external_exports.object({
  issuer: external_exports.string(),
  authorization_endpoint: external_exports.url(),
  token_endpoint: external_exports.url(),
  registration_endpoint: external_exports.url().optional(),
  code_challenge_methods_supported: external_exports.array(external_exports.string()).optional()
});
async function discover(mcp, fetchFn) {
  const probe = await send(fetchFn, mcp, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" })
  });
  await probe.body?.cancel();
  const metadataUrl = resourceMetadataUrl(probe.headers.get("www-authenticate"));
  if (probe.status !== 401 || metadataUrl === void 0) {
    throw new PredokError(
      "failed",
      `${mcp} \u043D\u0435 \u0441\u0445\u043E\u0436\u0438\u0439 \u043D\u0430 MCP \u041F\u0440\u0435\u0434\u043A\u0430: \u043D\u0435\u043C\u0430\u0454 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u0456 401 \u0437 \u0430\u0434\u0440\u0435\u0441\u043E\u044E \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430 \u0440\u0435\u0441\u0443\u0440\u0441\u0443`
    );
  }
  const resource = await readJson(
    await send(fetchFn, metadataUrl, { headers: { accept: "application/json" } }),
    ResourceDocument,
    "\u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0440\u0435\u0441\u0443\u0440\u0441\u0443"
  );
  const [issuer] = resource.authorization_servers;
  if (issuer === void 0) throw new PredokError("failed", "\u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0440\u0435\u0441\u0443\u0440\u0441\u0443 \u0431\u0435\u0437 \u0441\u0435\u0440\u0432\u0435\u0440\u0430 \u0432\u0445\u043E\u0434\u0443");
  const server = await readJson(
    await send(fetchFn, serverMetadataUrl(issuer), { headers: { accept: "application/json" } }),
    ServerDocument,
    "\u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0441\u0435\u0440\u0432\u0435\u0440\u0430 \u0432\u0445\u043E\u0434\u0443"
  );
  if (trimSlash(server.issuer) !== trimSlash(issuer)) {
    throw new PredokError("failed", "\u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442 \u0441\u0435\u0440\u0432\u0435\u0440\u0430 \u0432\u0445\u043E\u0434\u0443 \u043D\u0430\u043B\u0435\u0436\u0438\u0442\u044C \u0456\u043D\u0448\u043E\u043C\u0443 \u0441\u0435\u0440\u0432\u0435\u0440\u0443");
  }
  if (!(server.code_challenge_methods_supported ?? []).includes("S256")) {
    throw new PredokError("failed", "\u0441\u0435\u0440\u0432\u0435\u0440 \u0432\u0445\u043E\u0434\u0443 \u043D\u0435 \u043F\u0456\u0434\u0442\u0440\u0438\u043C\u0443\u0454 PKCE S256");
  }
  if (server.registration_endpoint === void 0) {
    throw new PredokError("failed", "\u0441\u0435\u0440\u0432\u0435\u0440 \u0432\u0445\u043E\u0434\u0443 \u043D\u0435 \u043C\u0430\u0454 \u0430\u0434\u0440\u0435\u0441\u0438 \u0440\u0435\u0454\u0441\u0442\u0440\u0430\u0446\u0456\u0457 \u043A\u043B\u0456\u0454\u043D\u0442\u0430");
  }
  return {
    mcp,
    resource: resource.resource,
    authorizationEndpoint: server.authorization_endpoint,
    tokenEndpoint: server.token_endpoint,
    registrationEndpoint: server.registration_endpoint
  };
}
function resourceMetadataUrl(header) {
  if (header === null) return void 0;
  const value = /resource_metadata="([^"]+)"/.exec(header)?.[1];
  return value !== void 0 && URL.canParse(value) ? value : void 0;
}
function serverMetadataUrl(issuer) {
  const url = new URL(issuer);
  const path = url.pathname === "/" ? "" : trimSlash(url.pathname);
  return `${url.origin}/.well-known/oauth-authorization-server${path}`;
}
function trimSlash(text) {
  return text.endsWith("/") ? text.slice(0, -1) : text;
}

// src/predok/file-store.ts
import { randomUUID } from "node:crypto";
import { chmod, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
function fileCredentialStore(path, options = {}) {
  const lockTimeoutMs = options.lockTimeoutMs ?? 3e4;
  const staleLockMs = options.staleLockMs ?? 6e4;
  const sleep = options.sleep ?? ((ms) => new Promise((done) => setTimeout(done, ms)));
  const lockPath = `${path}.lock`;
  const folder = dirname(path);
  async function ensureFolder() {
    await mkdir(folder, { recursive: true, mode: 448 });
  }
  async function takeLock() {
    await ensureFolder();
    const started = Date.now();
    for (; ; ) {
      try {
        const handle = await open(lockPath, "wx", 384);
        await handle.close();
        return;
      } catch (error) {
        if (!isCode(error, "EEXIST")) throw error;
      }
      const lock = await stat(lockPath).catch(() => void 0);
      if (lock !== void 0 && Date.now() - lock.mtimeMs > staleLockMs) {
        await rm(lockPath, { force: true });
        continue;
      }
      if (Date.now() - started > lockTimeoutMs) {
        throw new PredokError("failed", `${lockPath} \u0442\u0440\u0438\u043C\u0430\u0454 \u0456\u043D\u0448\u0438\u0439 \u043F\u0440\u043E\u0446\u0435\u0441 \u0406\u043C\u0435\u043D\u043D\u0438\u043A\u0430`);
      }
      await sleep(25);
    }
  }
  return {
    location: path,
    async read() {
      let text;
      try {
        text = await readFile(path, "utf8");
      } catch (error) {
        if (isCode(error, "ENOENT")) return { kind: "none" };
        throw error;
      }
      return parseCredentials(text);
    },
    async write(credentials) {
      await ensureFolder();
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        const handle = await open(temporary, "wx", 384);
        try {
          await handle.writeFile(`${JSON.stringify(credentials, null, 2)}
`);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await chmod(temporary, 384);
        await rename(temporary, path);
      } catch (error) {
        await rm(temporary, { force: true });
        throw new PredokError(
          "failed",
          `\u043D\u0435 \u0432\u0434\u0430\u043B\u043E\u0441\u044F \u0437\u0430\u043F\u0438\u0441\u0430\u0442\u0438 ${path}: ${isCode(error, "EACCES") ? "\u043D\u0435\u043C\u0430\u0454 \u043F\u0440\u0430\u0432" : "\u043F\u043E\u043C\u0438\u043B\u043A\u0430 \u0437\u0430\u043F\u0438\u0441\u0443"}`
        );
      }
    },
    async remove() {
      try {
        await rm(path);
        return true;
      } catch (error) {
        if (isCode(error, "ENOENT")) return false;
        throw error;
      }
    },
    async withLock(task) {
      await takeLock();
      try {
        return await task();
      } finally {
        await rm(lockPath, { force: true });
      }
    }
  };
}
function isCode(error, code) {
  return error instanceof Error && "code" in error && error.code === code;
}

// src/predok/oauth.ts
var REGISTERED_REDIRECT_URI = "http://127.0.0.1/callback";
var CLIENT_NAME = "Imennyk CLI";
var OAuthError = class extends Error {
  name = "OAuthError";
  error;
  constructor(error, description) {
    super(description === void 0 ? error : `${error}: ${description}`);
    this.error = error;
  }
};
var Registration = external_exports.object({ client_id: external_exports.string().min(1) });
var TokenResponse = external_exports.object({
  access_token: external_exports.string().min(1),
  token_type: external_exports.string().refine((type) => type.toLowerCase() === "bearer"),
  expires_in: external_exports.number().int().positive(),
  refresh_token: external_exports.string().min(1)
});
var ErrorResponse = external_exports.object({
  error: external_exports.string().min(1),
  error_description: external_exports.string().optional()
});
async function registerClient(fetchFn, registrationEndpoint) {
  const response = await send(fetchFn, registrationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      redirect_uris: [REGISTERED_REDIRECT_URI],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"]
    })
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new PredokError(
      "failed",
      `\u0441\u0435\u0440\u0432\u0435\u0440 \u0432\u0445\u043E\u0434\u0443 \u043D\u0435 \u0437\u0430\u0440\u0435\u0454\u0441\u0442\u0440\u0443\u0432\u0430\u0432 \u043A\u043B\u0456\u0454\u043D\u0442\u0430 (HTTP ${String(response.status)})`
    );
  }
  return (await readJson(response, Registration, "\u0440\u0435\u0454\u0441\u0442\u0440\u0430\u0446\u0456\u044F \u043A\u043B\u0456\u0454\u043D\u0442\u0430")).client_id;
}
function authorizationUrl(endpoint, request) {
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
function exchangeCode(fetchFn, tokenEndpoint, exchange) {
  return tokenRequest(fetchFn, tokenEndpoint, {
    grant_type: "authorization_code",
    code: exchange.code,
    code_verifier: exchange.verifier,
    client_id: exchange.clientId,
    redirect_uri: exchange.redirectUri,
    resource: exchange.resource
  });
}
async function tokenRequest(fetchFn, tokenEndpoint, form) {
  const response = await send(fetchFn, tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams(form).toString()
  });
  if (response.status === 400 || response.status === 401) {
    const error = await readJson(response, ErrorResponse, "\u0432\u0456\u0434\u043C\u043E\u0432\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0430 \u0432\u0445\u043E\u0434\u0443");
    throw new OAuthError(error.error, error.error_description);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new PredokError(
      "failed",
      `\u0441\u0435\u0440\u0432\u0435\u0440 \u0432\u0445\u043E\u0434\u0443 \u043D\u0435 \u0432\u0438\u0434\u0430\u0432 \u0442\u043E\u043A\u0435\u043D (HTTP ${String(response.status)})`
    );
  }
  const tokens = await readJson(response, TokenResponse, "\u0432\u0438\u0434\u0430\u0447\u0430 \u0442\u043E\u043A\u0435\u043D\u0430");
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresIn: tokens.expires_in
  };
}

// src/predok/pkce.ts
import { createHash } from "node:crypto";
function base64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}
function createVerifier(random) {
  return base64url(random(32));
}
function challengeOf(verifier) {
  return createHash("sha256").update(verifier).digest("base64url");
}
function createState(random) {
  return base64url(random(16));
}

// src/predok/login.ts
async function login(mcp, deps) {
  const endpoints = await discover(mcp, deps.fetch);
  const clientId = await reusableClientId(deps.store, endpoints.resource, endpoints.tokenEndpoint) ?? await registerClient(deps.fetch, endpoints.registrationEndpoint);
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
        resource: endpoints.resource
      })
    );
    const back = await withTimeout(receiver.result, deps.timeoutMs ?? 3e5);
    if (back.state !== state) {
      throw new PredokError(
        "failed",
        "\u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u044C \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0430 \u043D\u0435 \u043D\u0430\u043B\u0435\u0436\u0438\u0442\u044C \u0446\u044C\u043E\u043C\u0443 \u0432\u0445\u043E\u0434\u0443 (state \u043D\u0435 \u0437\u0431\u0456\u0433\u0441\u044F)"
      );
    }
    if (back.kind === "error") {
      throw new PredokError(
        "failed",
        back.error === "access_denied" ? "\u0434\u043E\u0441\u0442\u0443\u043F \u043D\u0435 \u043D\u0430\u0434\u0430\u043D\u043E: \u0432\u0445\u0456\u0434 \u0441\u043A\u0430\u0441\u043E\u0432\u0430\u043D\u043E \u043D\u0430 \u0441\u0442\u043E\u0440\u0456\u043D\u0446\u0456 \u041F\u0440\u0435\u0434\u043A\u0430" : `\u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u0434\u0430\u0432 \u043A\u043E\u0434\u0443 \u0432\u0445\u043E\u0434\u0443 (${back.error})`
      );
    }
    let tokens;
    try {
      tokens = await exchangeCode(deps.fetch, endpoints.tokenEndpoint, {
        code: back.code,
        verifier,
        clientId,
        redirectUri: receiver.redirectUri,
        resource: endpoints.resource
      });
    } catch (error) {
      if (error instanceof OAuthError) {
        throw new PredokError("failed", `\u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u0432\u0438\u0434\u0430\u0432 \u0442\u043E\u043A\u0435\u043D (${error.error})`);
      }
      throw error;
    }
    const credentials = {
      version: 1,
      mcp,
      resource: endpoints.resource,
      token_endpoint: endpoints.tokenEndpoint,
      client_id: clientId,
      refresh_token: tokens.refreshToken,
      access_token: tokens.accessToken,
      access_expires_at: new Date(deps.now().getTime() + tokens.expiresIn * 1e3).toISOString()
    };
    await deps.store.withLock(() => deps.store.write(credentials));
    return { mcp, accessExpiresAt: credentials.access_expires_at, location: deps.store.location };
  } finally {
    await receiver.close();
  }
}
async function reusableClientId(store, resource, tokenEndpoint) {
  const stored = await store.read();
  return stored.kind === "ok" && stored.credentials.resource === resource && stored.credentials.token_endpoint === tokenEndpoint ? stored.credentials.client_id : void 0;
}
function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(
        new PredokError("failed", "\u0431\u0440\u0430\u0443\u0437\u0435\u0440 \u043D\u0435 \u043F\u043E\u0432\u0435\u0440\u043D\u0443\u0432\u0441\u044F \u0434\u043E \u0406\u043C\u0435\u043D\u043D\u0438\u043A\u0430 \u0432\u0447\u0430\u0441\u043D\u043E; \u0441\u043F\u0440\u043E\u0431\u0443\u0439\u0442\u0435 \u0449\u0435 \u0440\u0430\u0437")
      );
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    clearTimeout(timer);
  });
}

// src/predok/command.ts
var USAGE = `usage: imennyk <command> [options]
  login [--mcp URL] [--no-browser]   log in to Predok in the browser (OAuth with PKCE); the token
                                     goes to ~/.config/imennyk/predok.json (mode 0600)
  logout                             forget the login on this machine (removes the file)
  status                             say whether there is a login, without going to the network
options for every command:
  --json        one JSON object on stdout, the human text on stderr
  -h, --help    this help
The MCP address is --mcp, else predok.mcp of the workspace (imennyk.yaml), else
$IMENNYK_PREDOK_MCP, else ${DEFAULT_MCP_URL}.
Exit codes: 0 done, 1 error, 2 wrong arguments, 3 login needed.`;
var HELP = {
  login: `usage: imennyk login [--mcp URL] [--no-browser] [--json]
Opens the Predok login page in the browser and waits for it on 127.0.0.1. With --no-browser the
address is only printed (to stderr): open it on this computer. The token is written to
$XDG_CONFIG_HOME/imennyk/predok.json (by default ~/.config/imennyk/), mode 0600.`,
  logout: `usage: imennyk logout [--json]
Removes the credentials file. Predok has no address to revoke the grant, so it stays valid on the
server until its refresh token expires.`,
  status: `usage: imennyk status [--json]
Says whether there is a login, for which MCP address, and until when the access token is valid.
Does not go to the network and does not know the account name.`
};
var UsageError = class extends Error {
};
function output(json, io) {
  return {
    json,
    say: (line) => {
      (json ? io.stderr : io.stdout)(`${line}
`);
    },
    note: (line) => {
      io.stderr(`${line}
`);
    },
    result: (value) => {
      if (json) io.stdout(`${JSON.stringify(value)}
`);
    }
  };
}
async function main(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
        mcp: { type: "string" },
        "no-browser": { type: "boolean" }
      }
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, ...rest] = positionals;
  if (command === void 0) {
    if (values.help === true) {
      io.stdout(`${USAGE}
`);
      return 0;
    }
    throw new UsageError("no command");
  }
  const help = HELP[command];
  if (help === void 0) throw new UsageError(`unknown command: ${command}`);
  if (values.help === true) {
    io.stdout(`${help}
`);
    return 0;
  }
  if (rest.length > 0) throw new UsageError(`unexpected argument: ${rest.join(" ")}`);
  if (command !== "login" && (values.mcp !== void 0 || values["no-browser"] !== void 0)) {
    throw new UsageError(`${command} takes only --json`);
  }
  const out = output(values.json === true, io);
  const store = fileCredentialStore(credentialsPath(io.env, io.home));
  if (command === "login") {
    const envMcp = io.env.IMENNYK_PREDOK_MCP;
    const mcp = values.mcp ?? io.workspaceMcp() ?? (envMcp !== void 0 && envMcp !== "" ? envMcp : DEFAULT_MCP_URL);
    if (!URL.canParse(mcp)) throw new UsageError(`not an address: ${mcp}`);
    const browser = values["no-browser"] !== true;
    const done = await login(mcp, {
      fetch: io.fetch,
      store,
      startLoopback: io.startLoopback,
      openBrowser: async (url) => {
        out.note(`\u0412\u0456\u0434\u043A\u0440\u0438\u0439\u0442\u0435 \u0432 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0456: ${url}`);
        if (browser) await io.openBrowser(url);
      },
      randomBytes: io.randomBytes,
      now: io.now
    });
    out.say(`\u0412\u0445\u0456\u0434 \u0432\u0438\u043A\u043E\u043D\u0430\u043D\u043E. \u0422\u043E\u043A\u0435\u043D \u0437\u0431\u0435\u0440\u0435\u0436\u0435\u043D\u043E \u0432 ${done.location}`);
    out.result({
      logged_in: true,
      mcp: done.mcp,
      access_expires_at: done.accessExpiresAt,
      credentials: done.location
    });
    return 0;
  }
  if (command === "logout") {
    const removed = await store.withLock(() => store.remove());
    out.say(
      removed ? `\u0412\u0445\u0456\u0434 \u0437\u0430\u0431\u0443\u0442\u043E: ${store.location} \u0432\u0438\u0434\u0430\u043B\u0435\u043D\u043E. \u0414\u043E\u0437\u0432\u0456\u043B \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0456 \u041F\u0440\u0435\u0434\u043A\u0430 \u0434\u0456\u0454 \u0434\u043E \u043A\u0456\u043D\u0446\u044F \u0441\u0442\u0440\u043E\u043A\u0443 refresh-\u0442\u043E\u043A\u0435\u043D\u0430 \u2014 \u0432\u0456\u0434\u043A\u043B\u0438\u043A\u0430\u0442\u0438 \u0439\u043E\u0433\u043E \u0437 \u0406\u043C\u0435\u043D\u043D\u0438\u043A\u0430 \u043D\u0435 \u043C\u043E\u0436\u043D\u0430.` : `\u0412\u0445\u043E\u0434\u0443 \u043D\u0435 \u0431\u0443\u043B\u043E: ${store.location} \u043D\u0435\u043C\u0430\u0454.`
    );
    out.result({ logged_out: true, removed, credentials: store.location });
    return 0;
  }
  const stored = await store.read();
  if (stored.kind === "ok") {
    const { mcp, access_expires_at: expires } = stored.credentials;
    const fresh = accessFresh(stored.credentials, io.now(), 0);
    out.say(
      `\u0412\u0445\u0456\u0434 \u0432\u0438\u043A\u043E\u043D\u0430\u043D\u043E \u0434\u043B\u044F ${mcp}. \u0422\u043E\u043A\u0435\u043D \u0434\u043E\u0441\u0442\u0443\u043F\u0443 ${fresh ? `\u0434\u0456\u0439\u0441\u043D\u0438\u0439 \u0434\u043E ${expires}` : "\u043F\u0440\u043E\u0441\u0442\u0440\u043E\u0447\u0435\u043D\u0438\u0439"} (\u043E\u043D\u043E\u0432\u0438\u0442\u044C\u0441\u044F \u0441\u0430\u043C \u0437\u0430 \u043D\u0430\u0441\u0442\u0443\u043F\u043D\u043E\u0433\u043E \u0437\u0432\u0435\u0440\u043D\u0435\u043D\u043D\u044F).`
    );
    out.result({
      logged_in: true,
      mcp,
      access_expires_at: expires,
      access_valid: fresh,
      credentials: store.location
    });
  } else {
    out.say(
      stored.kind === "invalid" ? `\u0424\u0430\u0439\u043B ${store.location} \u043F\u043E\u0448\u043A\u043E\u0434\u0436\u0435\u043D\u043E: \u0443\u0432\u0456\u0439\u0434\u0456\u0442\u044C \u0437\u043D\u043E\u0432\u0443: \`imennyk login\`` : "\u0412\u0445\u0456\u0434 \u0443 \u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u0432\u0438\u043A\u043E\u043D\u0430\u043D\u043E: `imennyk login`"
    );
    out.result({
      logged_in: false,
      invalid: stored.kind === "invalid",
      credentials: store.location
    });
  }
  return 0;
}
async function runImennyk(argv, io) {
  const json = argv.includes("--json");
  try {
    return await main(argv, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`${error.message}
${USAGE}
`);
      if (json) io.stdout(`${JSON.stringify({ error: "usage", message: error.message })}
`);
      return 2;
    }
    const known = error instanceof PredokError ? error : new PredokError("failed", error instanceof Error ? error.message : "\u043D\u0435\u0432\u0456\u0434\u043E\u043C\u0430 \u043F\u043E\u043C\u0438\u043B\u043A\u0430");
    io.stderr(`${known.message}
`);
    if (json) {
      io.stdout(
        `${JSON.stringify({ error: known.code, message: known.message, ...known.details })}
`
      );
    }
    return known.exitCode;
  }
}

// src/predok/loopback.ts
import { createServer } from "node:http";
var PAGE = `<!doctype html><meta charset="utf-8"><title>\u0406\u043C\u0435\u043D\u043D\u0438\u043A</title>
<p>\u0406\u043C\u0435\u043D\u043D\u0438\u043A \u043E\u0442\u0440\u0438\u043C\u0430\u0432 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u044C \u041F\u0440\u0435\u0434\u043A\u0430. \u0426\u0435 \u0432\u0456\u043A\u043D\u043E \u043C\u043E\u0436\u043D\u0430 \u0437\u0430\u043A\u0440\u0438\u0442\u0438.</p>`;
var startLoopback = () => new Promise((resolveStart, rejectStart) => {
  let deliver = () => void 0;
  const result = new Promise((resolve) => {
    deliver = resolve;
  });
  let delivered = false;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method !== "GET" || url.pathname !== "/callback" || delivered) {
      response.writeHead(404).end();
      return;
    }
    delivered = true;
    const state = url.searchParams.get("state") ?? void 0;
    const code = url.searchParams.get("code");
    deliver(
      code !== null && code !== "" ? { kind: "code", code, state } : { kind: "error", error: url.searchParams.get("error") ?? "no_code", state }
    );
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", connection: "close" }).end(PAGE);
  });
  server.once("error", rejectStart);
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (address === null || typeof address === "string") {
      server.close();
      rejectStart(new Error("loopback server has no port"));
      return;
    }
    resolveStart({
      redirectUri: `http://127.0.0.1:${String(address.port)}/callback`,
      result,
      close: () => new Promise((done) => {
        server.closeAllConnections();
        server.close(() => {
          done();
        });
      })
    });
  });
});

// src/predok/cli.ts
function openInBrowser(url) {
  const [command, args] = process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["rundll32", ["url.dll,FileProtocolHandler", url]] : ["xdg-open", [url]];
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.on("error", () => void 0);
    child.unref();
  } catch {
  }
}
runImennyk(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
  home: homedir(),
  workspaceMcp: () => localWorkspace()?.config.predok?.mcp,
  fetch: (input, init) => fetch(input, init),
  startLoopback,
  openBrowser: openInBrowser,
  randomBytes: (size) => randomBytes(size),
  now: () => /* @__PURE__ */ new Date()
}).then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    process.exitCode = 1;
  }
);
