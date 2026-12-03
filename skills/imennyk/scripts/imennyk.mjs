// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  DICTIONARY_KINDS,
  PLACE_ID,
  caseSnapshotStore,
  isDictionaryKind,
  pairKey,
  parseSnapshot,
  pullIndex,
  snapshotFile
} from "./chunk-YVG7N32F.mjs";
import {
  readOperator
} from "./chunk-GY5RVXHO.mjs";
import {
  schemaObjects,
  selectRows
} from "./chunk-MO7PCADM.mjs";
import {
  external_exports,
  localCase,
  localWorkspace
} from "./chunk-DPMAV2L7.mjs";

// src/predok/cli.ts
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";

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
var LOGIN_AGAIN = "\u0443\u0432\u0456\u0439\u0434\u0456\u0442\u044C \u0437\u043D\u043E\u0432\u0443: `imennyk login`";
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
function loginRequired(why) {
  return new PredokError("login_required", `${why}: ${LOGIN_AGAIN}`);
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
var MCP_PROTOCOL_VERSION = "2025-06-18";
var ResourceDocument = external_exports.object({
  resource: external_exports.url(),
  authorization_servers: external_exports.array(external_exports.url()).min(1)
});
var ServerDocument = external_exports.object({
  issuer: external_exports.string(),
  authorization_endpoint: external_exports.url(),
  token_endpoint: external_exports.url(),
  registration_endpoint: external_exports.url().optional(),
  revocation_endpoint: external_exports.url().optional(),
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
    registrationEndpoint: server.registration_endpoint,
    ...server.revocation_endpoint === void 0 ? {} : { revocationEndpoint: server.revocation_endpoint }
  };
}
function submissionsUrl(mcp) {
  const url = new URL(mcp);
  if (!/\/mcp\/?$/.test(url.pathname)) {
    throw new PredokError("failed", `\u0430\u0434\u0440\u0435\u0441\u0430 MCP ${mcp} \u043D\u0435 \u0437\u0430\u043A\u0456\u043D\u0447\u0443\u0454\u0442\u044C\u0441\u044F \u043D\u0430 /mcp`);
  }
  url.pathname = url.pathname.replace(/\/mcp\/?$/, "/submissions");
  url.search = "";
  url.hash = "";
  return url.toString();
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

// src/predok/commands/dictionary.ts
import { existsSync } from "node:fs";

// src/dictionary/pull.ts
import { createHash } from "node:crypto";
var SnapshotMismatch = class extends Error {
  name = "SnapshotMismatch";
};
var DictionaryLink = external_exports.object({
  dictionary: external_exports.looseObject({
    kind: external_exports.string(),
    place: external_exports.string(),
    version: external_exports.string().regex(/^[0-9A-Za-z]+$/u),
    created_at: external_exports.string(),
    count: external_exports.number().int().nonnegative(),
    size: external_exports.number().int().nonnegative(),
    sha256: external_exports.string().transform((value) => value.toLowerCase()).pipe(external_exports.string().regex(/^[0-9a-f]{64}$/u)),
    url: external_exports.url(),
    expires_at: external_exports.string().optional()
  })
});
var KYIV_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Kyiv",
  year: "numeric",
  month: "2-digit",
  day: "2-digit"
});
function kyivDay(moment) {
  return KYIV_DAY.format(moment);
}
async function pullSnapshot(input) {
  const { store, place, kind } = input;
  const key = pairKey(place, kind);
  const today = kyivDay(input.now);
  const before = pullIndex(store).pulls[key];
  if (input.force !== true && before?.pulled_on === today && store.has(before.file)) {
    return { status: "today", entry: before };
  }
  const { data } = await input.tool.callTool("dictionary", { place, kind }, DictionaryLink);
  const link = data.dictionary;
  if (link.kind !== kind || link.place.toUpperCase() !== place) {
    throw new SnapshotMismatch(
      `\u041F\u0440\u0435\u0434\u043E\u043A \u0434\u0430\u0432 \u0437\u043D\u0456\u043C\u043E\u043A ${link.place} ${link.kind} \u0437\u0430\u043C\u0456\u0441\u0442\u044C ${place} ${kind}`
    );
  }
  const file = snapshotFile(place, kind, link.version);
  let status2 = "kept";
  if (!store.has(file)) {
    const bytes = await input.download(link.url);
    if (bytes.byteLength !== link.size) {
      throw new SnapshotMismatch(
        `\u0440\u043E\u0437\u043C\u0456\u0440 \u0437\u043D\u0456\u043C\u043A\u0430 ${String(bytes.byteLength)} \u0437\u0430\u043C\u0456\u0441\u0442\u044C ${String(link.size)}: \u0444\u0430\u0439\u043B \u043D\u0435 \u0437\u0431\u0435\u0440\u0435\u0436\u0435\u043D\u043E`
      );
    }
    const sum = createHash("sha256").update(bytes).digest("hex");
    if (sum !== link.sha256) {
      throw new SnapshotMismatch("\u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C\u043D\u0430 \u0441\u0443\u043C\u0430 \u0437\u043D\u0456\u043C\u043A\u0430 \u043D\u0435 \u0437\u0431\u0456\u0433\u0430\u0454\u0442\u044C\u0441\u044F: \u0444\u0430\u0439\u043B \u043D\u0435 \u0437\u0431\u0435\u0440\u0435\u0436\u0435\u043D\u043E");
    }
    const snapshot2 = parseSnapshot(bytes);
    if (snapshot2.kind !== kind || snapshot2.place !== place || snapshot2.version !== link.version) {
      throw new SnapshotMismatch("\u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u0437\u043D\u0456\u043C\u043A\u0430 \u043D\u0435 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u0430\u0454 \u0437\u0430\u043F\u0438\u0442\u0443: \u0444\u0430\u0439\u043B \u043D\u0435 \u0437\u0431\u0435\u0440\u0435\u0436\u0435\u043D\u043E");
    }
    store.write(file, bytes);
    status2 = "fetched";
  }
  const entry = {
    place,
    kind,
    version: link.version,
    created_at: link.created_at,
    count: link.count,
    size: link.size,
    sha256: link.sha256,
    file,
    pulled_on: today
  };
  const index = pullIndex(store);
  store.writeIndex({ version: 1, pulls: { ...index.pulls, [key]: entry } });
  return { status: status2, entry };
}

// src/predok/io.ts
import { parseArgs } from "node:util";

// package.json
var package_default = {
  name: "imennyk",
  version: "0.3.0",
  private: true,
  description: "Indexing of people in archival documents: scans in, a bank (a local SQLite database of persons, events and ties) out",
  license: "Apache-2.0",
  type: "module",
  packageManager: "pnpm@10.34.6",
  engines: {
    node: ">=24"
  },
  scripts: {
    typecheck: "tsc --noEmit",
    lint: "eslint . && prettier --check .",
    format: "prettier --write .",
    test: "vitest run --passWithNoTests",
    indexing: "tsx src/indexing/cli.ts",
    gortach: "tsx src/gortach/cli.ts",
    "familysearch:tree": "tsx src/familysearch/tree/cli.ts",
    read: "tsx src/read/cli.ts",
    workspace: "tsx src/workspace/cli.ts",
    "build:skill": "tsx src/skill/cli.ts",
    markup: "tsx src/markup/cli.ts",
    imennyk: "tsx src/predok/cli.ts",
    search: "tsx src/search/cli.ts",
    export: "tsx src/export/cli.ts"
  },
  dependencies: {
    "onnxruntime-node": "1.31.1",
    sharp: "0.35.6",
    yaml: "^2.9.1",
    zod: "^4.6.5"
  },
  devDependencies: {
    "@eslint/js": "^10.0.1",
    "@types/node": "^24.19.1",
    esbuild: "0.28.2",
    eslint: "^10.12.0",
    "eslint-config-prettier": "^10.1.8",
    prettier: "^3.9.9",
    tsx: "^4.23.15",
    typescript: "^6.0.3",
    "typescript-eslint": "^8.71.1",
    vitest: "^5.0.3"
  }
};

// src/version.ts
var VERSION = package_default.version;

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
function refreshTokens(fetchFn, tokenEndpoint, refreshToken, clientId) {
  return tokenRequest(fetchFn, tokenEndpoint, {
    grant_type: "refresh_token",
    refresh_token: refreshToken,
    client_id: clientId
  });
}
async function revokeRefreshToken(fetchFn, revocationEndpoint, refreshToken, clientId) {
  const response = await send(fetchFn, revocationEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      token: refreshToken,
      token_type_hint: "refresh_token",
      client_id: clientId
    }).toString()
  });
  await response.body?.cancel();
  if (!response.ok) {
    throw new PredokError(
      "failed",
      `\u0441\u0435\u0440\u0432\u0435\u0440 \u0432\u0445\u043E\u0434\u0443 \u043D\u0435 \u0432\u0456\u0434\u043A\u043B\u0438\u043A\u0430\u0432 \u0434\u043E\u0437\u0432\u0456\u043B (HTTP ${String(response.status)})`
    );
  }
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

// src/predok/client.ts
var BUSY_RETRIES = 3;
var BUSY_TEXTS = ["\u0417\u0430\u0431\u0430\u0433\u0430\u0442\u043E \u043E\u0434\u043D\u043E\u0447\u0430\u0441\u043D\u0438\u0445 \u0432\u0438\u043A\u043B\u0438\u043A\u0456\u0432", "Too many concurrent"];
var RpcResponse = external_exports.union([
  external_exports.object({ jsonrpc: external_exports.literal("2.0"), result: external_exports.unknown() }),
  external_exports.object({
    jsonrpc: external_exports.literal("2.0"),
    error: external_exports.object({ code: external_exports.number(), message: external_exports.string() })
  })
]);
var ToolCallResult = external_exports.object({
  content: external_exports.array(external_exports.object({ type: external_exports.string(), text: external_exports.string().optional() })).default([]),
  structuredContent: external_exports.unknown().optional(),
  isError: external_exports.boolean().optional()
});
var Refusal = external_exports.object({
  refusal: external_exports.object({ reason: external_exports.literal("points") }).loose(),
  points: external_exports.record(external_exports.string(), external_exports.unknown())
});
var DictionaryLimit = external_exports.object({
  dictionary_limit: external_exports.looseObject({ per_day: external_exports.number(), resets_at: external_exports.string() })
});
function createPredokClient(deps) {
  let initialized = false;
  let nextId = 1;
  async function load() {
    const stored = await deps.store.read();
    if (stored.kind === "none") throw loginRequired("\u0432\u0445\u0456\u0434 \u0443 \u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u0432\u0438\u043A\u043E\u043D\u0430\u043D\u043E");
    if (stored.kind === "invalid") throw loginRequired(`\u0444\u0430\u0439\u043B ${deps.store.location} \u043F\u043E\u0448\u043A\u043E\u0434\u0436\u0435\u043D\u043E`);
    if (deps.mcp !== void 0 && deps.mcp !== stored.credentials.mcp) {
      throw loginRequired(`\u0432\u0445\u0456\u0434 \u0432\u0438\u043A\u043E\u043D\u0430\u043D\u043E \u0434\u043B\u044F ${stored.credentials.mcp}, \u0430 \u043D\u0435 \u0434\u043B\u044F ${deps.mcp}`);
    }
    return stored.credentials;
  }
  function refresh(spent) {
    return deps.store.withLock(async () => {
      const current = await load();
      if (current.refresh_token !== spent && accessFresh(current, deps.now())) return current;
      let tokens;
      try {
        tokens = await refreshTokens(
          deps.fetch,
          current.token_endpoint,
          current.refresh_token,
          current.client_id
        );
      } catch (error) {
        if (error instanceof OAuthError && error.error === "invalid_grant") {
          throw loginRequired("\u041F\u0440\u0435\u0434\u043E\u043A \u0431\u0456\u043B\u044C\u0448\u0435 \u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u0454 \u0446\u0435\u0439 \u0432\u0445\u0456\u0434");
        }
        if (error instanceof OAuthError) {
          throw new PredokError("failed", `\u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u043E\u043D\u043E\u0432\u0438\u0432 \u0442\u043E\u043A\u0435\u043D (${error.error})`);
        }
        throw error;
      }
      const next = {
        ...current,
        refresh_token: tokens.refreshToken,
        access_token: tokens.accessToken,
        access_expires_at: new Date(deps.now().getTime() + tokens.expiresIn * 1e3).toISOString()
      };
      await deps.store.write(next);
      return next;
    });
  }
  async function authorized(attempt) {
    let credentials = await load();
    if (!accessFresh(credentials, deps.now()))
      credentials = await refresh(credentials.refresh_token);
    const first = await attempt(credentials);
    if (first.status !== 401) return first;
    await first.body?.cancel();
    const second = await attempt(await refresh(credentials.refresh_token));
    if (second.status !== 401) return second;
    await second.body?.cancel();
    throw loginRequired("\u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u0454 \u0442\u043E\u043A\u0435\u043D");
  }
  async function rpc(method, params) {
    const id = nextId++;
    const response = await authorized(
      (credentials) => send(deps.fetch, credentials.mcp, {
        method: "POST",
        headers: {
          authorization: `Bearer ${credentials.access_token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": MCP_PROTOCOL_VERSION
        },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params })
      })
    );
    if (!response.ok) {
      await response.body?.cancel();
      throw new PredokError(
        "failed",
        `MCP \u041F\u0440\u0435\u0434\u043A\u0430 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0432 HTTP ${String(response.status)} \u043D\u0430 ${method}`
      );
    }
    const answer2 = await readJson(response, RpcResponse, `MCP ${method}`);
    if ("error" in answer2) {
      throw new PredokError("failed", `MCP \u041F\u0440\u0435\u0434\u043A\u0430 \u0432\u0456\u0434\u043C\u043E\u0432\u0438\u0432 \u0443 ${method}: ${answer2.error.message}`);
    }
    return answer2.result;
  }
  async function initialize() {
    if (initialized) return;
    await rpc("initialize", {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "imennyk", version: VERSION }
    });
    initialized = true;
  }
  return {
    async mcp() {
      return (await load()).mcp;
    },
    async callTool(name, args, schema) {
      await initialize();
      for (let attempt = 0; ; attempt++) {
        const parsed = ToolCallResult.safeParse(await rpc("tools/call", { name, arguments: args }));
        if (!parsed.success) {
          throw new PredokError("failed", `\u0456\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442 ${name}: \u043D\u0435\u0441\u043F\u043E\u0434\u0456\u0432\u0430\u043D\u0430 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u044C`);
        }
        const result = parsed.data;
        const text = result.content.flatMap(
          (block) => block.text === void 0 ? [] : [block.text]
        );
        if (result.isError === true) {
          const refusal = Refusal.safeParse(result.structuredContent);
          if (refusal.success) {
            throw new PredokError("points_refused", text.join("\n"), {
              refusal: refusal.data.refusal,
              points: refusal.data.points
            });
          }
          const limit = DictionaryLimit.safeParse(result.structuredContent);
          if (limit.success) {
            throw new PredokError("rejected", text.join("\n"), {
              reason: "dictionary_limit",
              dictionary_limit: limit.data.dictionary_limit
            });
          }
          if (isBusy(text) && attempt < BUSY_RETRIES) {
            await deps.sleep(deps.busyPauseMs ?? 3e3);
            continue;
          }
          throw new PredokError("failed", `\u0456\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442 ${name}: ${text.join("\n")}`);
        }
        const data = schema.safeParse(result.structuredContent);
        if (!data.success) {
          throw new PredokError("failed", `\u0456\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442 ${name}: \u043D\u0435\u0441\u043F\u043E\u0434\u0456\u0432\u0430\u043D\u0438\u0439 structuredContent`);
        }
        return { data: data.data, text };
      }
    },
    async publicRequest(path) {
      let mcp = deps.mcp;
      if (mcp === void 0) {
        const stored = await deps.store.read();
        mcp = stored.kind === "ok" ? stored.credentials.mcp : DEFAULT_MCP_URL;
      }
      return send(deps.fetch, `${submissionsUrl(mcp)}${path}`, {
        method: "GET",
        headers: { accept: "application/json" }
      });
    },
    async request(path, init) {
      return authorized((credentials) => {
        const headers = {
          authorization: `Bearer ${credentials.access_token}`,
          accept: "application/json"
        };
        const request = { method: init.method, headers };
        if (init.body !== void 0) {
          headers["content-type"] = "application/json";
          request.body = JSON.stringify(init.body);
        }
        return send(deps.fetch, `${submissionsUrl(credentials.mcp)}${path}`, request);
      });
    }
  };
}
function isBusy(text) {
  return text.some((line) => BUSY_TEXTS.some((busy) => line.startsWith(busy)));
}

// src/predok/io.ts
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
var OPTIONS = {
  help: { type: "boolean", short: "h" },
  json: { type: "boolean" },
  mcp: { type: "string" },
  workspace: { type: "string" },
  "no-browser": { type: "boolean" },
  out: { type: "string" },
  force: { type: "boolean" },
  offline: { type: "boolean" },
  "allow-weak-sample": { type: "boolean" },
  "accept-terms": { type: "string" },
  lang: { type: "string" },
  days: { type: "boolean" },
  kind: { type: "string" }
};
function parseArguments(argv) {
  try {
    return parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: OPTIONS });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
}
function requestedMcp(values, io) {
  const env = io.env.IMENNYK_PREDOK_MCP;
  return values.mcp ?? io.workspaceMcp() ?? (env !== void 0 && env !== "" ? env : void 0);
}
function loginMcp(values, io) {
  return requestedMcp(values, io) ?? DEFAULT_MCP_URL;
}
function makeClient(values, io, store) {
  const mcp = requestedMcp(values, io);
  return createPredokClient({
    fetch: io.fetch,
    store,
    now: io.now,
    sleep: io.sleep ?? ((ms) => new Promise((resolve3) => setTimeout(resolve3, ms))),
    ...mcp === void 0 ? {} : { mcp }
  });
}

// src/predok/commands/dictionary.ts
var HELP = `usage: imennyk dictionary pull <case> <place> [--kind surnames|places|sources] [--force]
                                [--workspace DIR] [--mcp URL] [--json]
       imennyk dictionary list <case> [--workspace DIR] [--json]
pull  takes from Predok the dictionary snapshots of a place (its public id, e.g. P256, from the
      address of its page at Predok) for the case: surnames, places, sources (all three unless
      --kind names one). Each file is checked (size, sha256) and kept in <case>/dictionaries/.
      A pair \xABplace + kind\xBB pulled today (the day of Kyiv) is not asked for again (--force asks
      anyway), and a version already kept is not fetched again. Snapshots cost no units, but
      Predok gives at most so many new pairs a day: past that the exit code is 5. Needs a login.
list  the snapshots of the case, without the network.
The snapshots are the base under the dictionary of the case: hints, reading and ingest see them,
and a word of the case overrides the same word of a snapshot.
--json   one JSON object on stdout, the text on stderr`;
var KIND_TITLES = {
  surnames: "\u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0430",
  places: "\u043C\u0456\u0441\u0446\u044F",
  sources: "\u0441\u043F\u0440\u0430\u0432\u0438"
};
var STATUS_TEXT = {
  fetched: "\u0437\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0435\u043D\u043E",
  kept: "\u0442\u0430 \u0441\u0430\u043C\u0430 \u0432\u0435\u0440\u0441\u0456\u044F \u0432\u0436\u0435 \u0454",
  today: "\u0443\u0436\u0435 \u0432\u0437\u044F\u0442\u043E \u0441\u044C\u043E\u0433\u043E\u0434\u043D\u0456, \u041F\u0440\u0435\u0434\u043A\u0430 \u043D\u0435 \u043F\u0438\u0442\u0430\u043B\u0438"
};
function caseFolder(context, arg) {
  const { io, values } = context;
  const location = localCase(arg, io.workspace(values.workspace), io.cwd);
  if (!existsSync(location.dir)) throw new PredokError("failed", `\u043D\u0435\u043C\u0430\u0454 \u0441\u043F\u0440\u0430\u0432\u0438: ${location.dir}`);
  return location.dir;
}
async function pull(context, caseArg, placeArg) {
  const { io, out, values } = context;
  const place = placeArg.toUpperCase();
  if (!PLACE_ID.test(place)) {
    throw new UsageError(`a place is its public id at Predok, e.g. P256: ${placeArg}`);
  }
  let kinds = DICTIONARY_KINDS;
  if (values.kind !== void 0) {
    if (!isDictionaryKind(values.kind)) {
      throw new UsageError(`--kind is surnames, places or sources: ${values.kind}`);
    }
    kinds = [values.kind];
  }
  const store = caseSnapshotStore(caseFolder(context, caseArg));
  const download = async (url) => {
    const response = await send(io.fetch, url, { method: "GET" });
    if (!response.ok) {
      throw new PredokError(
        "failed",
        `\u0437\u043D\u0456\u043C\u043E\u043A \u043D\u0435 \u0437\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0438\u0432\u0441\u044F: \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u044C ${String(response.status)}`
      );
    }
    return new Uint8Array(await response.arrayBuffer());
  };
  const pulled = [];
  for (const kind of kinds) {
    let result;
    try {
      result = await pullSnapshot({
        place,
        kind,
        tool: context.client(),
        download,
        store,
        now: io.now(),
        force: values.force === true
      });
    } catch (error) {
      if (error instanceof SnapshotMismatch) {
        throw new PredokError("failed", error.message, { reason: "checksum" });
      }
      throw error;
    }
    const { entry } = result;
    out.say(
      `${place} ${KIND_TITLES[kind]}: \u0432\u0435\u0440\u0441\u0456\u044F ${entry.version}, \u0437\u0430\u043F\u0438\u0441\u0456\u0432 ${String(entry.count)} \u2014 ${STATUS_TEXT[result.status]}`
    );
    pulled.push({
      place,
      kind,
      version: entry.version,
      count: entry.count,
      created_at: entry.created_at,
      status: result.status,
      file: entry.file
    });
  }
  out.result({ pulled });
  return 0;
}
function list(context, caseArg) {
  const { out } = context;
  const index = pullIndex(caseSnapshotStore(caseFolder(context, caseArg)));
  const snapshots = Object.keys(index.pulls).toSorted().flatMap((key) => {
    const entry = index.pulls[key];
    return entry === void 0 ? [] : [entry];
  });
  if (snapshots.length === 0) out.say("\u0423 \u0441\u043F\u0440\u0430\u0432\u0456 \u043D\u0435\u043C\u0430\u0454 \u0437\u043D\u0456\u043C\u043A\u0456\u0432 \u0441\u043B\u043E\u0432\u043D\u0438\u043A\u0456\u0432 \u041F\u0440\u0435\u0434\u043A\u0430.");
  for (const entry of snapshots) {
    out.say(
      `${entry.place} ${KIND_TITLES[entry.kind]}: \u0432\u0435\u0440\u0441\u0456\u044F ${entry.version}, \u0437\u0430\u043F\u0438\u0441\u0456\u0432 ${String(entry.count)}, \u0432\u0437\u044F\u0442\u043E ${entry.pulled_on}`
    );
  }
  out.result({
    snapshots: snapshots.map((entry) => ({
      place: entry.place,
      kind: entry.kind,
      version: entry.version,
      count: entry.count,
      created_at: entry.created_at,
      pulled_on: entry.pulled_on,
      file: entry.file
    }))
  });
  return 0;
}
async function run(context) {
  const [action, caseArg, placeArg] = context.args;
  if (action === "pull") {
    if (caseArg === void 0 || placeArg === void 0) {
      throw new UsageError("dictionary pull needs a case and a place");
    }
    return pull(context, caseArg, placeArg);
  }
  if (action === "list") {
    if (caseArg === void 0 || placeArg !== void 0) {
      throw new UsageError("dictionary list needs a case and nothing else");
    }
    if (context.values.kind !== void 0 || context.values.force === true) {
      throw new UsageError("dictionary list takes only --workspace and --json");
    }
    return Promise.resolve(list(context, caseArg));
  }
  throw new UsageError(`dictionary takes pull or list: ${action ?? ""}`);
}
var dictionaryCommand = {
  help: HELP,
  options: ["kind", "force", "workspace", "mcp"],
  args: { min: 2, max: 3 },
  run
};

// src/predok/commands/pack.ts
import { existsSync as existsSync2, mkdirSync, mkdtempSync, rmSync as rmSync2, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname as dirname2, join as join3, resolve } from "node:path";

// src/submit/pack.ts
import { createHash as createHash2 } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join as join2 } from "node:path";
import { DatabaseSync } from "node:sqlite";

// src/submit/check.ts
var SQLITE_HEADER = "SQLite format 3\0";
var Count = external_exports.object({ n: external_exports.number() });
var Version = external_exports.object({ user_version: external_exports.number() });
function count(db, sql) {
  return selectRows(db, Count, sql)[0]?.n ?? 0;
}
function hasTable(db, name) {
  return selectRows(
    db,
    Count,
    `select count(*) as n from sqlite_master where type = 'table' and name = '${name}'`
  )[0]?.n === 1;
}
function hasColumn(db, table, column) {
  const rows = selectRows(db, external_exports.object({ name: external_exports.string() }), `pragma table_info(${table})`);
  return rows.some((row) => row.name === column);
}
var READING_TABLES = ["person", "event", "tie", "place", "name_mention", "attribute"];
function checkBank(db, header, accept) {
  const problems = [];
  const unverified = [];
  const add = (code, message, weakSample = false) => {
    problems.push(weakSample ? { code, message, weakSample: true } : { code, message });
  };
  const userVersion = selectRows(db, Version, "pragma user_version")[0]?.user_version ?? 0;
  const empty = {
    userVersion,
    counts: { scans: 0, persons: 0, events: 0, ties: 0 },
    case: { title: "" },
    run: void 0,
    knownSource: false,
    sample: void 0
  };
  if (Buffer.from(header.subarray(0, 16)).toString("latin1") !== SQLITE_HEADER) {
    add("format", "\u0444\u0430\u0439\u043B \u043D\u0435 \u0441\u0445\u043E\u0436\u0438\u0439 \u043D\u0430 \u0431\u0430\u0437\u0443 SQLite");
    return { facts: empty, problems, unverified };
  }
  if (header[18] === 2 || header[19] === 2) {
    add("format", "\u0437\u043D\u0456\u043C\u043E\u043A \u0431\u0430\u043D\u043A\u0438 \u0432 \u0440\u0435\u0436\u0438\u043C\u0456 WAL: \u043F\u043E\u0442\u0440\u0456\u0431\u0435\u043D \u0447\u0438\u0441\u0442\u0438\u0439 \u0437\u043D\u0456\u043C\u043E\u043A \u0431\u0435\u0437 \u0444\u0430\u0439\u043B\u0456\u0432 \u0436\u0443\u0440\u043D\u0430\u043B\u0443");
  }
  if (accept === void 0) {
    unverified.push("\u0432\u0435\u0440\u0441\u0456\u044F \u0431\u0430\u043D\u043A\u0438 \u0439 \u0440\u043E\u0437\u043C\u0456\u0440 \u043F\u0430\u043A\u0435\u0442\u0430: \u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u043D\u0430\u0437\u0432\u0430\u0432, \u0449\u043E \u043F\u0440\u0438\u0439\u043C\u0430\u0454");
  } else if (!accept.bankVersions.includes(userVersion)) {
    add(
      "version",
      `\u041F\u0440\u0435\u0434\u043E\u043A \u043F\u043E\u043A\u0438 \u043F\u0440\u0438\u0439\u043C\u0430\u0454 \u0431\u0430\u043D\u043A\u0438 \u0432\u0435\u0440\u0441\u0456\u0439 ${accept.bankVersions.join(", ")}, \u0430 \u0446\u044F \u043C\u0430\u0454 \u0432\u0435\u0440\u0441\u0456\u044E ${String(userVersion)}. \u0406\u043C\u0435\u043D\u043D\u0438\u043A \u043D\u0435 \u0437\u043D\u0438\u0436\u0443\u0454 \u0432\u0435\u0440\u0441\u0456\u044E \u0431\u0430\u043D\u043A\u0438, \u0442\u043E\u0436 \u043D\u0430\u0434\u0456\u0441\u043B\u0430\u0442\u0438 \u0457\u0457 \u0437\u0430\u0440\u0430\u0437 \u043D\u0435 \u043C\u043E\u0436\u043D\u0430: \u0434\u043E\u0447\u0435\u043A\u0430\u0439\u0442\u0435\u0441\u044C, \u043F\u043E\u043A\u0438 \u041F\u0440\u0435\u0434\u043E\u043A \u043F\u043E\u0447\u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u0442\u0438 \u0446\u044E \u0432\u0435\u0440\u0441\u0456\u044E.`
    );
  }
  let expected;
  try {
    expected = schemaObjects(userVersion);
  } catch {
    add(
      "version",
      `\u0431\u0430\u043D\u043A\u0430 \u043C\u0430\u0454 \u0432\u0435\u0440\u0441\u0456\u044E ${String(userVersion)}, \u044F\u043A\u043E\u0457 \u0446\u0435\u0439 \u0406\u043C\u0435\u043D\u043D\u0438\u043A \u043D\u0435 \u0437\u043D\u0430\u0454: \u043E\u043D\u043E\u0432\u0456\u0442\u044C \u0406\u043C\u0435\u043D\u043D\u0438\u043A`
    );
  }
  if (expected !== void 0) {
    const actual = selectRows(
      db,
      external_exports.object({ type: external_exports.string(), name: external_exports.string() }),
      "select type, name from sqlite_master where name not like 'sqlite_%'"
    ).map((row) => `${row.type} ${row.name}`).toSorted();
    const extra = actual.filter((name) => !expected.includes(name));
    const missing = expected.filter((name) => !actual.includes(name));
    if (extra.length > 0 || missing.length > 0) {
      add(
        "schema",
        `\u0441\u0445\u0435\u043C\u0430 \u043D\u0435 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0434\u0430\u0454 \u0432\u0435\u0440\u0441\u0456\u0457 ${String(userVersion)}` + (extra.length > 0 ? `; \u0437\u0430\u0439\u0432\u0435: ${extra.join(", ")}` : "") + (missing.length > 0 ? `; \u0431\u0440\u0430\u043A\u0443\u0454: ${missing.join(", ")}` : "")
      );
    }
  }
  if (problems.some((p) => p.code === "schema" || p.code === "format")) {
    return { facts: { ...empty, userVersion }, problems, unverified };
  }
  const integrity = selectRows(
    db,
    external_exports.object({ integrity_check: external_exports.string() }),
    "pragma integrity_check"
  );
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") {
    add("content", "\u043F\u0435\u0440\u0435\u0432\u0456\u0440\u043A\u0430 \u0446\u0456\u043B\u0456\u0441\u043D\u043E\u0441\u0442\u0456 \u0431\u0430\u043D\u043A\u0438 (integrity_check) \u043D\u0435 \u043F\u0440\u043E\u0439\u0448\u043B\u0430");
  }
  if (db.prepare("pragma foreign_key_check").all().length > 0) {
    add("content", "\u0443 \u0431\u0430\u043D\u0446\u0456 \u0454 \u043F\u043E\u0441\u0438\u043B\u0430\u043D\u043D\u044F \u0432 \u043D\u0456\u043A\u0443\u0434\u0438 (foreign_key_check)");
  }
  const kind = db.prepare("select value from meta where key = 'kind'").get();
  if (kind?.value === "familysearch-tree") {
    add(
      "content",
      "\u0446\u0435 \u0431\u0430\u043D\u043A\u0430 \u0434\u0435\u0440\u0435\u0432\u0430 FamilySearch: \u0442\u0430\u043A\u0456 \u0431\u0430\u043D\u043A\u0438 \u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u0454, \u0434\u0435\u0440\u0435\u0432\u0430 \u043D\u0430\u0434\u0441\u0438\u043B\u0430\u044E\u0442\u044C \u044F\u043A GEDCOM"
    );
  }
  const runs = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      model: external_exports.string(),
      wer: external_exports.number().nullable(),
      sample_size: external_exports.number().nullable(),
      sample_errors: external_exports.number().nullable(),
      used: external_exports.number()
    }),
    `select id, model, wer, sample_size, sample_errors,
            id in (select run_id from person union select run_id from event union select run_id from tie) as used
       from run order by started_at desc, id desc`
  );
  const measure = (r) => r.wer !== null && r.sample_size !== null && r.sample_errors !== null && r.sample_size > 0 ? { id: r.id, wer: r.wer, sample_size: r.sample_size, sample_errors: r.sample_errors } : void 0;
  const withData = runs.filter((r) => r.used === 1);
  const run5 = withData[0];
  let sample;
  if (runs.length === 0) {
    add("content", "\u0443 \u0431\u0430\u043D\u0446\u0456 \u043D\u0435\u043C\u0430\u0454 \u0436\u043E\u0434\u043D\u043E\u0433\u043E \u043F\u0440\u043E\u0433\u043E\u043D\u0443");
  } else if (run5 === void 0) {
    add("content", "\u0436\u043E\u0434\u0435\u043D \u043F\u0440\u043E\u0433\u0456\u043D \u043D\u0435 \u0437\u0430\u043B\u0438\u0448\u0438\u0432 \u0443 \u0431\u0430\u043D\u0446\u0456 \u043B\u044E\u0434\u0438\u043D\u0438, \u043F\u043E\u0434\u0456\u0457 \u0447\u0438 \u0437\u0432'\u044F\u0437\u043A\u0443");
  } else {
    const sound = [];
    for (const r of withData) {
      const m = measure(r);
      if (m === void 0) {
        add("quality", `\u043F\u0440\u043E\u0433\u0456\u043D \u2116${String(r.id)} \u0437\u0430\u043B\u0438\u0448\u0438\u0432 \u0434\u0430\u043D\u0456, \u0430 \u0439\u043E\u0433\u043E \u0432\u0438\u0431\u0456\u0440\u043A\u0430 \u043D\u0435 \u0432\u0438\u043C\u0456\u0440\u044F\u043D\u0430`);
      } else if (m.sample_errors > m.sample_size || Math.abs(m.wer - errorPercent(m.sample_errors, m.sample_size)) >= 0.05) {
        add(
          "quality",
          `\u043F\u0440\u043E\u0433\u0456\u043D \u2116${String(m.id)}: \u0447\u0430\u0441\u0442\u043A\u0430 \u043F\u043E\u043C\u0438\u043B\u043E\u043A ${String(m.wer)}% \u043D\u0435 \u0432\u0438\u043F\u043B\u0438\u0432\u0430\u0454 \u0437 \u0432\u0438\u0431\u0456\u0440\u043A\u0438 (${String(m.sample_errors)} \u0437 ${String(m.sample_size)})`
        );
      } else {
        sound.push(m);
      }
    }
    if (sound.length === withData.length) {
      const size = sound.reduce((sum, r) => sum + r.sample_size, 0);
      const errors = sound.reduce((sum, r) => sum + r.sample_errors, 0);
      sample = { size, errors, percent: errorPercent(errors, size) };
    }
    if (accept === void 0) {
      unverified.push("\u043F\u043E\u0440\u0456\u0433 \u0432\u0438\u0431\u0456\u0440\u043A\u0438: \u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u043D\u0430\u0437\u0432\u0430\u0432 \u0439\u043E\u0433\u043E");
    } else if (sample !== void 0) {
      if (accept.minSample === void 0 || accept.maxWer === void 0) {
        unverified.push("\u043F\u043E\u0440\u0456\u0433 \u0432\u0438\u0431\u0456\u0440\u043A\u0438: \u041F\u0440\u0435\u0434\u043E\u043A \u0439\u043E\u0433\u043E \u043F\u043E\u043A\u0438 \u043D\u0435 \u0432\u0456\u0434\u0434\u0430\u0454");
      }
      if (accept.minSample !== void 0 && sample.size < accept.minSample) {
        add(
          "quality",
          `\u0432\u0438\u0431\u0456\u0440\u043A\u0430 \u0437\u0430\u043C\u0430\u043B\u0430: ${String(sample.size)} \u043C\u0456\u0441\u0446\u044C \u043F\u0440\u0438 \u043C\u0456\u043D\u0456\u043C\u0443\u043C\u0456 ${String(accept.minSample)}`,
          true
        );
      }
      if (accept.maxWer !== void 0 && sample.percent > accept.maxWer) {
        add(
          "quality",
          `\u0447\u0430\u0441\u0442\u043A\u0430 \u043F\u043E\u043C\u0438\u043B\u043E\u043A ${String(sample.percent)}% (${String(sample.errors)} \u0437 ${String(sample.size)}) \u0431\u0456\u043B\u044C\u0448\u0430 \u0437\u0430 \u043F\u043E\u0440\u0456\u0433 ${String(accept.maxWer)}%`,
          true
        );
      }
    }
  }
  const orphans = count(db, "select count(*) as n from person where event_id is null");
  if (orphans > 0) {
    add(
      "content",
      `${String(orphans)} \u043B\u044E\u0434\u0435\u0439 \u0431\u0435\u0437 \u043F\u043E\u0434\u0456\u0457 (person.event_id): \u043A\u043E\u0436\u043D\u0430 \u043B\u044E\u0434\u0438\u043D\u0430 \u043D\u0430\u043B\u0435\u0436\u0438\u0442\u044C \u043F\u043E\u0434\u0456\u0457`
    );
  }
  const readTables = READING_TABLES.filter(
    (table) => hasTable(db, table) && hasColumn(db, table, "scan_id")
  );
  const read = readTables.map((table) => `select scan_id from ${table}`).join(" union ");
  const withReading = read === "" ? "select id from scan where 0" : `select scan_id as id from (${read})`;
  const scans = selectRows(
    db,
    external_exports.object({ name: external_exports.string(), url: external_exports.string(), source_id: external_exports.number().nullable() }),
    `select name, url, source_id from scan where id in (${withReading}) order by id`
  );
  const sources = count(db, "select count(*) as n from source");
  const badUrl = scans.filter((scan) => !isPublicUrl(scan.url));
  if (badUrl.length > 0) {
    add(
      "content",
      `${String(badUrl.length)} \u0441\u043A\u0430\u043D\u0456\u0432 \u0456\u0437 \u0447\u0438\u0442\u0430\u043D\u043D\u044F\u043C \u043D\u0435 \u043C\u0430\u044E\u0442\u044C \u043F\u0443\u0431\u043B\u0456\u0447\u043D\u043E\u0457 \u0430\u0434\u0440\u0435\u0441\u0438 http(s): ${listNames(badUrl.map((s) => s.name))}`
    );
  }
  const noSource = scans.filter((scan) => scan.source_id === null);
  if (noSource.length > 0 && sources !== 1) {
    add(
      "content",
      `${String(noSource.length)} \u0441\u043A\u0430\u043D\u0456\u0432 \u0456\u0437 \u0447\u0438\u0442\u0430\u043D\u043D\u044F\u043C \u0431\u0435\u0437 \u0434\u0436\u0435\u0440\u0435\u043B\u0430 (scan.source_id), \u0430 \u0434\u0436\u0435\u0440\u0435\u043B \u0443 \u0431\u0430\u043D\u0446\u0456 \u043D\u0435 \u043E\u0434\u043D\u0435: ${listNames(noSource.map((s) => s.name))}`
    );
  }
  const source = selectRows(
    db,
    external_exports.object({
      title: external_exports.string(),
      callno: external_exports.string().nullable(),
      abbr: external_exports.string().nullable(),
      name: external_exports.string().nullable()
    }),
    "select s.title, s.callno, r.abbr, r.name from source s left join repository r on r.id = s.repo_id order by s.id limit 1"
  )[0];
  if (source === void 0) add("content", "\u0443 \u0431\u0430\u043D\u0446\u0456 \u043D\u0435\u043C\u0430\u0454 \u0434\u0436\u0435\u0440\u0435\u043B\u0430 (source)");
  const repository = source?.abbr ?? source?.name ?? void 0;
  const facts = {
    userVersion,
    counts: {
      scans: scans.length,
      persons: count(db, "select count(*) as n from person"),
      events: count(db, "select count(*) as n from event"),
      ties: count(db, "select count(*) as n from tie")
    },
    case: {
      ...repository === void 0 ? {} : { repository },
      ...source?.callno == null ? {} : { callno: source.callno },
      title: source?.title ?? ""
    },
    run: run5 === void 0 ? void 0 : {
      id: run5.id,
      model: run5.model,
      wer: run5.wer,
      sample_size: run5.sample_size,
      sample_errors: run5.sample_errors
    },
    knownSource: hasKnownSource(db),
    sample
  };
  return { facts, problems, unverified };
}
var PRIVATE_V4 = /^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./u;
var KNOWN_SOURCE_NOTICE = "\u0441\u043F\u0440\u0430\u0432\u0430 \u0446\u0456\u0454\u0457 \u0431\u0430\u043D\u043A\u0438 \u0432\u0436\u0435 \u0432\u0456\u0434\u043E\u043C\u0430 \u041F\u0440\u0435\u0434\u043A\u0443: \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0438, \u044F\u043A\u0456 \u0432\u0436\u0435 \u0437\u0430\u043B\u0438\u0442\u043E, \u0432\u0434\u0440\u0443\u0433\u0435 \u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u044E\u0442\u044C\u0441\u044F, \u0442\u043E\u0436 \u0437\u0430\u043F\u0438\u0441\u0438 \u043D\u0430 \u043D\u0438\u0445 (\u0434\u043E\u0447\u0438\u0442\u0430\u043D\u0456 \u0447\u0438 \u0437 \u043D\u043E\u0432\u043E\u044E \u0440\u043E\u0437\u043C\u0456\u0442\u043A\u043E\u044E) \u0434\u043E \u041F\u0440\u0435\u0434\u043A\u0430 \u043D\u0435 \u043F\u043E\u0442\u0440\u0430\u043F\u043B\u044F\u0442\u044C. \u042F\u043A\u0456 \u0441\u0430\u043C\u0435 \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0438 \u0437\u0430\u043B\u0438\u0442\u043E, \u0406\u043C\u0435\u043D\u043D\u0438\u043A \u043D\u0435 \u0437\u043D\u0430\u0454; \u0432\u043D\u0435\u0441\u043E\u043A, \u0434\u0435 \u043D\u043E\u0432\u0438\u0445 \u0441\u043A\u0430\u043D\u0456\u0432 \u043D\u0435\u043C\u0430\u0454, \u041F\u0440\u0435\u0434\u043E\u043A \u0432\u0456\u0434\u0445\u0438\u043B\u0438\u0442\u044C \u044F\u043A \u0434\u0443\u0431\u043B\u044C.";
function hasKnownSource(db) {
  return hasTable(db, "ddb_map") && count(db, "select count(*) as n from ddb_map where kind = 'source'") > 0;
}
function isPublicUrl(text) {
  if (!URL.canParse(text)) return false;
  const url = new URL(text);
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.startsWith("[")) return false;
  if (/\.(?:local|localhost|internal|lan|home|test|invalid)$/u.test(host)) return false;
  return !(/^[\d.]+$/u.test(host) && PRIVATE_V4.test(host));
}
function errorPercent(errors, size) {
  return Math.round(errors / size * 1e3) / 10;
}
function listNames(names) {
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} \u2026` : shown;
}

// src/submit/manifest.ts
var PACKAGE_FORMAT = "imennyk-submission";
var PACKAGE_FORMAT_VERSION = 1;
var MANIFEST_FILE = "manifest.json";
var BANK_ENTRY = "case.sqlite";
var Manifest = external_exports.object({
  format: external_exports.literal(PACKAGE_FORMAT),
  format_version: external_exports.literal(PACKAGE_FORMAT_VERSION),
  created_at: external_exports.iso.datetime(),
  tool: external_exports.object({ name: external_exports.string(), version: external_exports.string() }),
  bank: external_exports.object({
    file: external_exports.literal(BANK_ENTRY),
    user_version: external_exports.number().int().positive(),
    size: external_exports.number().int().nonnegative(),
    sha256: external_exports.string().regex(/^[0-9a-f]{64}$/u)
  }),
  case: external_exports.object({
    repository: external_exports.string().optional(),
    callno: external_exports.string().optional(),
    title: external_exports.string()
  }),
  contributor: external_exports.object({ credit: external_exports.string() }).optional(),
  counts: external_exports.object({
    scans: external_exports.number().int(),
    persons: external_exports.number().int(),
    events: external_exports.number().int(),
    ties: external_exports.number().int()
  }),
  run: external_exports.object({
    id: external_exports.number().int(),
    model: external_exports.string(),
    wer: external_exports.number(),
    sample_size: external_exports.number().int(),
    sample_errors: external_exports.number().int()
  })
}).loose();

// src/submit/zip.ts
import { crc32, deflateRawSync, inflateRawSync } from "node:zlib";
var ZipError = class extends Error {
};
var LOCAL = 67324752;
var CENTRAL = 33639248;
var END = 101010256;
var UTF8 = 2048;
var VERSION2 = 20;
function dosTime(at) {
  const year = Math.max(at.getUTCFullYear(), 1980);
  return {
    time: at.getUTCHours() << 11 | at.getUTCMinutes() << 5 | at.getUTCSeconds() >> 1,
    date: year - 1980 << 9 | at.getUTCMonth() + 1 << 5 | at.getUTCDate()
  };
}
function writeZip(files, at) {
  const { time, date } = dosTime(at);
  const parts = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, "utf8");
    const raw = Buffer.from(file.data.buffer, file.data.byteOffset, file.data.byteLength);
    const packed = deflateRawSync(raw, { level: 9 });
    const deflated = packed.length < raw.length;
    const body = deflated ? packed : raw;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(LOCAL, 0);
    header.writeUInt16LE(VERSION2, 4);
    header.writeUInt16LE(UTF8, 6);
    header.writeUInt16LE(deflated ? 8 : 0, 8);
    header.writeUInt16LE(time, 10);
    header.writeUInt16LE(date, 12);
    header.writeUInt32LE(crc32(raw), 14);
    header.writeUInt32LE(body.length, 18);
    header.writeUInt32LE(raw.length, 22);
    header.writeUInt16LE(name.length, 26);
    parts.push(header, name, body);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(CENTRAL, 0);
    entry.writeUInt16LE(VERSION2, 4);
    entry.writeUInt16LE(VERSION2, 6);
    entry.writeUInt16LE(UTF8, 8);
    entry.writeUInt16LE(deflated ? 8 : 0, 10);
    entry.writeUInt16LE(time, 12);
    entry.writeUInt16LE(date, 14);
    entry.writeUInt32LE(crc32(raw), 16);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, name);
    offset += header.length + name.length + body.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, directory, end]));
}
function readZip(bytes, limits) {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (buffer.length < 22) throw new ZipError("\u043D\u0435 \u0430\u0440\u0445\u0456\u0432 zip: \u0437\u0430\u043C\u0430\u043B\u0438\u0439 \u0444\u0430\u0439\u043B");
  const endAt = buffer.length - 22;
  if (buffer.readUInt32LE(endAt) !== END) {
    throw new ZipError("\u043D\u0435 \u0430\u0440\u0445\u0456\u0432 zip: \u043D\u0435\u043C\u0430\u0454 \u0437\u0430\u043F\u0438\u0441\u0443 \u043A\u0456\u043D\u0446\u044F \u0431\u0435\u0437 \u043A\u043E\u043C\u0435\u043D\u0442\u0430\u0440\u044F");
  }
  const disk = buffer.readUInt16LE(endAt + 4);
  const directoryDisk = buffer.readUInt16LE(endAt + 6);
  const count2 = buffer.readUInt16LE(endAt + 10);
  if (disk !== 0 || directoryDisk !== 0 || buffer.readUInt16LE(endAt + 8) !== count2) {
    throw new ZipError("\u0430\u0440\u0445\u0456\u0432 \u0443 \u043A\u0456\u043B\u044C\u043A\u043E\u0445 \u0442\u043E\u043C\u0430\u0445 \u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u0454\u0442\u044C\u0441\u044F");
  }
  let cursor = buffer.readUInt32LE(endAt + 16);
  const files = [];
  for (let i = 0; i < count2; i++) {
    if (cursor + 46 > endAt || buffer.readUInt32LE(cursor) !== CENTRAL) {
      throw new ZipError("\u043F\u043E\u0448\u043A\u043E\u0434\u0436\u0435\u043D\u0438\u0439 \u043A\u0430\u0442\u0430\u043B\u043E\u0433 \u0430\u0440\u0445\u0456\u0432\u0443");
    }
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const crc = buffer.readUInt32LE(cursor + 16);
    const packedSize = buffer.readUInt32LE(cursor + 20);
    const size = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const local = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    cursor += 46 + nameLength + extraLength + commentLength;
    if ((flags & 1) !== 0) throw new ZipError(`\xAB${name}\xBB \u0437\u0430\u0448\u0438\u0444\u0440\u043E\u0432\u0430\u043D\u043E`);
    if (packedSize === 4294967295 || size === 4294967295 || local === 4294967295) {
      throw new ZipError("ZIP64 \u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u0454\u0442\u044C\u0441\u044F");
    }
    if (name === "" || /[\\/]/u.test(name) || name.includes("..")) {
      throw new ZipError(`\u043D\u0435\u0434\u043E\u0437\u0432\u043E\u043B\u0435\u043D\u0435 \u0456\u043C'\u044F \u0437\u0430\u043F\u0438\u0441\u0443: \xAB${name}\xBB`);
    }
    if (size > limits.maxFileBytes) throw new ZipError(`\xAB${name}\xBB \u0437\u0430\u0432\u0435\u043B\u0438\u043A\u0438\u0439 \u043F\u0456\u0441\u043B\u044F \u0440\u043E\u0437\u043F\u0430\u043A\u0443\u0432\u0430\u043D\u043D\u044F`);
    if (local + 30 > endAt || buffer.readUInt32LE(local) !== LOCAL) {
      throw new ZipError(`\u043F\u043E\u0448\u043A\u043E\u0434\u0436\u0435\u043D\u0438\u0439 \u0437\u0430\u043F\u0438\u0441 \xAB${name}\xBB`);
    }
    const dataAt = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (dataAt + packedSize > endAt) throw new ZipError(`\u043F\u043E\u0448\u043A\u043E\u0434\u0436\u0435\u043D\u0438\u0439 \u0437\u0430\u043F\u0438\u0441 \xAB${name}\xBB`);
    const body = buffer.subarray(dataAt, dataAt + packedSize);
    let data;
    if (method === 0) {
      data = body;
    } else if (method === 8) {
      try {
        data = inflateRawSync(body, { maxOutputLength: Math.max(size, 1) });
      } catch {
        throw new ZipError(`\xAB${name}\xBB \u043D\u0435 \u0440\u043E\u0437\u043F\u0430\u043A\u043E\u0432\u0443\u0454\u0442\u044C\u0441\u044F \u0434\u043E \u0437\u0430\u044F\u0432\u043B\u0435\u043D\u043E\u0433\u043E \u0440\u043E\u0437\u043C\u0456\u0440\u0443`);
      }
    } else {
      throw new ZipError(`\xAB${name}\xBB: \u0441\u043F\u043E\u0441\u0456\u0431 \u0441\u0442\u0438\u0441\u043D\u0435\u043D\u043D\u044F ${String(method)} \u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u0454\u0442\u044C\u0441\u044F`);
    }
    if (data.length !== size) throw new ZipError(`\xAB${name}\xBB: \u0440\u043E\u0437\u043C\u0456\u0440 \u043D\u0435 \u0437\u0431\u0456\u0433\u0430\u0454\u0442\u044C\u0441\u044F \u0456\u0437 \u0437\u0430\u044F\u0432\u043B\u0435\u043D\u0438\u043C`);
    if (crc32(data) !== crc) throw new ZipError(`\xAB${name}\xBB: \u043A\u043E\u043D\u0442\u0440\u043E\u043B\u044C\u043D\u0430 \u0441\u0443\u043C\u0430 \u043D\u0435 \u0437\u0431\u0456\u0433\u0430\u0454\u0442\u044C\u0441\u044F`);
    files.push({ name, data: new Uint8Array(data) });
  }
  return files;
}

// src/submit/pack.ts
function sha256Hex(bytes) {
  return createHash2("sha256").update(bytes).digest("hex");
}
function snapshot(bankPath, scratchDir) {
  const file = join2(scratchDir, `snapshot-${String(process.pid)}.sqlite`);
  rmSync(file, { force: true });
  const source = new DatabaseSync(bankPath, { readOnly: true });
  try {
    source.prepare("vacuum into ?").run(file);
  } finally {
    source.close();
  }
  const copy = new DatabaseSync(file);
  try {
    copy.exec("pragma journal_mode = delete");
  } finally {
    copy.close();
  }
  return { bytes: new Uint8Array(readFileSync(file)), file };
}
function packBank(input) {
  const { bytes, file } = snapshot(input.bankPath, input.scratchDir);
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    let check;
    try {
      check = checkBank(db, bytes, input.accept);
    } finally {
      db.close();
    }
    const problems = [...check.problems];
    if (input.accept?.maxUnpackedBytes !== void 0 && bytes.length > input.accept.maxUnpackedBytes) {
      problems.push({
        code: "format",
        message: `\u0431\u0430\u043D\u043A\u0430 \u0437\u0430\u0432\u0435\u043B\u0438\u043A\u0430: ${String(bytes.length)} \u0431\u0430\u0439\u0442\u0456\u0432 \u043F\u0440\u0438 \u043C\u0435\u0436\u0456 ${String(input.accept.maxUnpackedBytes)}`
      });
    }
    const blocking = problems.filter((p) => p.weakSample !== true || !input.allowWeakSample);
    const warnings = problems.filter((p) => p.weakSample === true && input.allowWeakSample);
    const run5 = check.facts.run;
    if (blocking.length > 0 || run5 === void 0 || run5.wer === null) {
      return {
        ok: false,
        problems: blocking,
        unverified: check.unverified,
        bankVersion: check.facts.userVersion
      };
    }
    const manifest = {
      format: PACKAGE_FORMAT,
      format_version: PACKAGE_FORMAT_VERSION,
      created_at: input.now.toISOString().replace(/\.\d{3}Z$/u, "Z"),
      tool: { name: input.tool.name, version: input.tool.version },
      bank: {
        file: BANK_ENTRY,
        user_version: check.facts.userVersion,
        size: bytes.length,
        sha256: sha256Hex(bytes)
      },
      case: check.facts.case,
      ...input.credit === void 0 ? {} : { contributor: { credit: input.credit } },
      counts: check.facts.counts,
      run: {
        id: run5.id,
        model: run5.model,
        wer: run5.wer,
        sample_size: run5.sample_size ?? 0,
        sample_errors: run5.sample_errors ?? 0
      }
    };
    const zip = writeZip(
      [
        {
          name: MANIFEST_FILE,
          data: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}
`)
        },
        { name: BANK_ENTRY, data: bytes }
      ],
      input.now
    );
    if (input.accept !== void 0 && zip.length > input.accept.maxBytes) {
      return {
        ok: false,
        problems: [
          {
            code: "format",
            message: `\u043F\u0430\u043A\u0435\u0442 \u0437\u0430\u0432\u0435\u043B\u0438\u043A\u0438\u0439: ${String(zip.length)} \u0431\u0430\u0439\u0442\u0456\u0432 \u043F\u0440\u0438 \u043C\u0435\u0436\u0456 ${String(input.accept.maxBytes)}`
          }
        ],
        unverified: check.unverified,
        bankVersion: check.facts.userVersion
      };
    }
    return {
      ok: true,
      zip,
      manifest,
      sample: check.facts.sample,
      notices: check.facts.knownSource ? [KNOWN_SOURCE_NOTICE] : [],
      warnings,
      unverified: check.unverified
    };
  } finally {
    rmSync(file, { force: true });
  }
}

// src/predok/submissions.ts
var ConsentResponse = external_exports.looseObject({
  version: external_exports.string().min(1),
  text: external_exports.string(),
  url: external_exports.string().optional(),
  awards_enabled: external_exports.boolean(),
  uploads_enabled: external_exports.boolean().optional(),
  accept: external_exports.looseObject({
    bank_versions: external_exports.array(external_exports.number().int()),
    max_bytes: external_exports.number().int().positive(),
    max_unpacked_bytes: external_exports.number().int().positive().optional(),
    min_sample: external_exports.number().optional(),
    max_wer: external_exports.number().optional()
  })
});
var ErrorBody = external_exports.looseObject({
  error: external_exports.string().optional(),
  message: external_exports.string().optional(),
  version: external_exports.string().nullable().optional()
});
var REFUSED = /* @__PURE__ */ new Set([403, 409, 413, 422, 429]);
async function answer(response, schema, what) {
  if (response.ok) return readJson(response, schema, what);
  let body = {};
  try {
    const parsed = ErrorBody.safeParse(await response.json());
    if (parsed.success) body = parsed.data;
  } catch {
  }
  if (REFUSED.has(response.status)) {
    const reason = body.error ?? "refused";
    const current = reason === "consent_version" && typeof body.version === "string" ? ` \u0427\u0438\u043D\u043D\u0430 \u0432\u0435\u0440\u0441\u0456\u044F \u0442\u0435\u043A\u0441\u0442\u0443 \u0437\u0433\u043E\u0434\u0438 \u2014 ${body.version}: \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u0439\u0442\u0435 \u0439\u043E\u0433\u043E \u0449\u0435 \u0440\u0430\u0437.` : "";
    throw new PredokError(
      "rejected",
      `${body.message ?? `\u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u043F\u0440\u0438\u0439\u043D\u044F\u0432 \u0437\u0430\u043F\u0438\u0442 (HTTP ${String(response.status)})`}${current}`,
      {
        reason,
        status: response.status,
        ...typeof body.version === "string" ? { version: body.version } : {}
      }
    );
  }
  throw new PredokError(
    "failed",
    `${what}: \u041F\u0440\u0435\u0434\u043E\u043A \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0432 HTTP ${String(response.status)}${body.message === void 0 ? "" : `: ${body.message}`}`
  );
}
async function readConsent(client, lang) {
  const response = await client.publicRequest(`/consent?lang=${encodeURIComponent(lang)}`);
  const body = await answer(response, ConsentResponse, "\u0442\u0435\u043A\u0441\u0442 \u0437\u0433\u043E\u0434\u0438");
  return {
    version: body.version,
    text: body.text,
    url: body.url,
    awardsEnabled: body.awards_enabled,
    uploadsEnabled: body.uploads_enabled ?? true,
    accept: {
      bankVersions: body.accept.bank_versions,
      maxBytes: body.accept.max_bytes,
      maxUnpackedBytes: body.accept.max_unpacked_bytes,
      minSample: body.accept.min_sample,
      maxWer: body.accept.max_wer
    }
  };
}
var Opened = external_exports.looseObject({
  id: external_exports.number().int(),
  upload: external_exports.looseObject({
    method: external_exports.string().min(1),
    url: external_exports.url(),
    headers: external_exports.record(external_exports.string(), external_exports.string()).default({}),
    expires_at: external_exports.string().optional()
  }),
  awards_enabled: external_exports.boolean().optional()
});
async function openSubmission(client, request) {
  const response = await client.request("", {
    method: "POST",
    body: {
      kind: "bank",
      filename: request.filename,
      size: request.size,
      sha256: request.sha256,
      consent: { version: request.consentVersion, accepted: true }
    }
  });
  const opened = await answer(response, Opened, "\u0441\u0442\u0432\u043E\u0440\u0435\u043D\u043D\u044F \u0432\u043D\u0435\u0441\u043A\u0443");
  return {
    id: opened.id,
    method: opened.upload.method,
    url: opened.upload.url,
    headers: opened.upload.headers
  };
}
async function putFile(fetchFn, ticket, bytes) {
  const response = await send(fetchFn, ticket.url, {
    method: ticket.method,
    headers: { ...ticket.headers },
    body: bytes
  });
  await response.body?.cancel();
  if (!response.ok) {
    throw new PredokError(
      "failed",
      `\u0441\u0445\u043E\u0432\u0438\u0449\u0435 \u043D\u0435 \u043F\u0440\u0438\u0439\u043D\u044F\u043B\u043E \u0444\u0430\u0439\u043B (HTTP ${String(response.status)}): \u043D\u0430\u0434\u0456\u0448\u043B\u0456\u0442\u044C \u043F\u0430\u043A\u0435\u0442 \u0437\u043D\u043E\u0432\u0443`
    );
  }
}
var Completed = external_exports.looseObject({
  id: external_exports.number().int(),
  state: external_exports.string(),
  awards_enabled: external_exports.boolean().optional(),
  reason: external_exports.string().optional(),
  message: external_exports.string().optional(),
  page: external_exports.string().optional()
});
async function completeSubmission(client, id, lang) {
  const response = await client.request(
    `/${String(id)}/complete?lang=${encodeURIComponent(lang)}`,
    {
      method: "POST"
    }
  );
  return answer(response, Completed, "\u043F\u0456\u0434\u0442\u0432\u0435\u0440\u0434\u0436\u0435\u043D\u043D\u044F \u0432\u043D\u0435\u0441\u043A\u0443");
}

// src/predok/commands/pack.ts
var TOOL = { name: "imennyk", version: VERSION };
var HELP2 = `usage: imennyk pack <case> [--out FILE] [--force] [--offline] [--allow-weak-sample]
                    [--workspace DIR] [--json]
Checks the bank of the case (a case folder or the key of a case of the workspace) and builds the
package for Predok: one zip with manifest.json and case.sqlite. The bank is only read: it is not
migrated and not changed. The same checks the server makes are made here; a bank that fails one is
not packed, and the reason is named.
What Predok accepts (versions of the bank, the size, the threshold of the sample) is asked from
Predok (no login needed); without a network, or with --offline, the rest is checked and the output
says what was not checked.
A sample worse than the threshold is packed only with --allow-weak-sample (Predok will reject it
anyway unless the threshold changes). A version of the bank Predok does not accept is never packed.
--out FILE   where to write the package (default: <case key>.imennyk.zip here)
--force      overwrite the file
--json       one JSON object on stdout, the text on stderr`;
async function acceptFromServer(context) {
  if (context.values.offline === true)
    return { accept: void 0, why: "\u0437\u0430\u043F\u0438\u0442 \u0434\u043E \u041F\u0440\u0435\u0434\u043A\u0430 \u0432\u0438\u043C\u043A\u043D\u0435\u043D\u043E (--offline)" };
  try {
    const consent = await readConsent(context.client(), "uk");
    return { accept: consent.accept, why: void 0 };
  } catch (error) {
    if (!(error instanceof PredokError)) throw error;
    return { accept: void 0, why: `\u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u0432\u0456\u0434\u043F\u043E\u0432\u0456\u0432: ${error.message}` };
  }
}
function describe(problem) {
  return `${problem.code}: ${problem.message}`;
}
async function run2(context) {
  const { io, out, values } = context;
  const [arg] = context.args;
  if (arg === void 0) throw new UsageError("pack needs a case");
  const workspace = io.workspace(values.workspace);
  const location = localCase(arg, workspace, io.cwd);
  if (!existsSync2(location.bank)) {
    throw new PredokError("failed", `\u0443 \u0441\u043F\u0440\u0430\u0432\u0456 \u043D\u0435\u043C\u0430\u0454 \u0431\u0430\u043D\u043A\u0438: ${location.bank}`);
  }
  const target = resolve(io.cwd, values.out ?? `${location.key}.imennyk.zip`);
  if (existsSync2(target) && values.force !== true) {
    throw new PredokError("failed", `${target} \u0443\u0436\u0435 \u0454: --force \u043F\u0435\u0440\u0435\u0437\u0430\u043F\u0438\u0448\u0435, --out \u0432\u043A\u0430\u0436\u0435 \u0456\u043D\u0448\u0435 \u043C\u0456\u0441\u0446\u0435`);
  }
  const { accept, why } = await acceptFromServer(context);
  const credit = readOperator(workspace, { env: io.env, home: io.home });
  const scratch = mkdtempSync(join3(tmpdir(), "imennyk-pack-"));
  let result;
  try {
    result = packBank({
      bankPath: location.bank,
      scratchDir: scratch,
      accept,
      allowWeakSample: values["allow-weak-sample"] === true,
      now: io.now(),
      tool: TOOL,
      credit
    });
  } finally {
    rmSync2(scratch, { recursive: true, force: true });
  }
  const unverified = [...why === void 0 ? [] : [why], ...result.unverified];
  if (!result.ok) {
    for (const problem of result.problems) out.note(`\u2717 ${describe(problem)}`);
    for (const line of unverified) out.note(`? \u043D\u0435 \u0437\u0432\u0456\u0440\u0435\u043D\u043E: ${line}`);
    const wrongVersion = result.problems.find((problem) => problem.code === "version");
    if (wrongVersion !== void 0) {
      throw new PredokError("rejected", wrongVersion.message, {
        reason: "version",
        ...accept === void 0 ? {} : { accepted_versions: accept.bankVersions },
        bank_version: result.bankVersion,
        problems: result.problems,
        unverified
      });
    }
    throw new PredokError("failed", "\u0411\u0430\u043D\u043A\u0443 \u043D\u0435 \u0437\u0430\u043F\u0430\u043A\u043E\u0432\u0430\u043D\u043E: \u0432\u043E\u043D\u0430 \u043D\u0435 \u043F\u0440\u043E\u0445\u043E\u0434\u0438\u0442\u044C \u043F\u0435\u0440\u0435\u0432\u0456\u0440\u043A\u0443", {
      problems: result.problems,
      unverified
    });
  }
  mkdirSync(dirname2(target), { recursive: true });
  writeFileSync(target, result.zip);
  const { manifest } = result;
  out.say(
    `\u041F\u0430\u043A\u0435\u0442 ${target}: ${String(result.zip.length)} \u0431\u0430\u0439\u0442\u0456\u0432, \u0431\u0430\u043D\u043A\u0430 \u0432\u0435\u0440\u0441\u0456\u0457 ${String(manifest.bank.user_version)}, ${String(manifest.counts.persons)} \u043B\u044E\u0434\u0435\u0439, ${String(manifest.counts.events)} \u043F\u043E\u0434\u0456\u0439, ${String(manifest.counts.ties)} \u0437\u0432'\u044F\u0437\u043A\u0456\u0432; ` + (result.sample === void 0 ? "" : `\u0432\u0438\u0431\u0456\u0440\u043A\u0430 \u0431\u0430\u043D\u043A\u0438 ${String(result.sample.size)} \u043C\u0456\u0441\u0446\u044C, \u043F\u043E\u043C\u0438\u043B\u043E\u043A ${String(result.sample.percent)}%.`)
  );
  for (const warning of result.warnings)
    out.say(`! \u043F\u0440\u043E\u043F\u0443\u0449\u0435\u043D\u043E \u0437\u0430 --allow-weak-sample: ${describe(warning)}`);
  for (const line of result.notices) out.say(`! ${line}`);
  for (const line of unverified) out.say(`? \u043D\u0435 \u0437\u0432\u0456\u0440\u0435\u043D\u043E: ${line}`);
  out.result({
    packed: true,
    file: target,
    size: result.zip.length,
    manifest,
    ...result.sample === void 0 ? {} : { sample: result.sample },
    warnings: result.warnings,
    notices: result.notices,
    known_source: result.notices.length > 0,
    unverified
  });
  return 0;
}
var packCommand = {
  help: HELP2,
  options: ["out", "force", "offline", "allow-weak-sample", "workspace", "mcp"],
  args: { min: 1, max: 1 },
  run: run2
};

// src/predok/pkce.ts
import { createHash as createHash3 } from "node:crypto";
function base64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}
function createVerifier(random) {
  return base64url(random(32));
}
function challengeOf(verifier) {
  return createHash3("sha256").update(verifier).digest("base64url");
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

// src/predok/commands/session.ts
var LOGIN_HELP = `usage: imennyk login [--mcp URL] [--no-browser] [--json]
Opens the Predok login page in the browser and waits for it on 127.0.0.1. With --no-browser the
address is only printed (to stderr): open it on this computer. The token is written to
$XDG_CONFIG_HOME/imennyk/predok.json (by default ~/.config/imennyk/), mode 0600.`;
var LOGOUT_HELP = `usage: imennyk logout [--json]
Revokes the grant on the server when Predok has an address for that (RFC 7009), then removes the
credentials file in any case. When the grant cannot be revoked (no address, no network, an
error), it says so: the grant then stays valid on the server until its refresh token expires.
Exit code 0 either way, since the login on this machine is gone.`;
var STATUS_HELP = `usage: imennyk status [--json]
Says whether there is a login, for which MCP address, and until when the access token is valid.
Does not go to the network and does not know the account name.`;
async function login_(context) {
  const { io, out, values, store } = context;
  const mcp = loginMcp(values, io);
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
async function revoke(context) {
  const stored = await context.store.read();
  if (stored.kind !== "ok") return { revoked: false };
  const { credentials } = stored;
  try {
    const endpoints = await discover(credentials.mcp, context.io.fetch);
    if (endpoints.revocationEndpoint === void 0) {
      return { revoked: false, why: "\u041F\u0440\u0435\u0434\u043E\u043A \u043D\u0435 \u043C\u0430\u0454 \u0430\u0434\u0440\u0435\u0441\u0438 \u0434\u043B\u044F \u0432\u0456\u0434\u043A\u043B\u0438\u043A\u0430\u043D\u043D\u044F" };
    }
    await revokeRefreshToken(
      context.io.fetch,
      endpoints.revocationEndpoint,
      credentials.refresh_token,
      credentials.client_id
    );
    return { revoked: true };
  } catch (error) {
    return {
      revoked: false,
      why: error instanceof Error ? error.message : "\u043D\u0435 \u0432\u0434\u0430\u043B\u043E\u0441\u044F \u0437\u0432'\u044F\u0437\u0430\u0442\u0438\u0441\u044F \u0437 \u041F\u0440\u0435\u0434\u043A\u043E\u043C"
    };
  }
}
async function logout(context) {
  const { out, store } = context;
  const { removed, revoked, why } = await store.withLock(async () => {
    const result = await revoke(context);
    return { ...result, removed: await store.remove() };
  });
  if (!removed) {
    out.say(`\u0412\u0445\u043E\u0434\u0443 \u043D\u0435 \u0431\u0443\u043B\u043E: ${store.location} \u043D\u0435\u043C\u0430\u0454.`);
  } else if (revoked) {
    out.say(`\u0412\u0445\u0456\u0434 \u0437\u0430\u0431\u0443\u0442\u043E: ${store.location} \u0432\u0438\u0434\u0430\u043B\u0435\u043D\u043E, \u0434\u043E\u0437\u0432\u0456\u043B \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0456 \u041F\u0440\u0435\u0434\u043A\u0430 \u0432\u0456\u0434\u043A\u043B\u0438\u043A\u0430\u043D\u043E.`);
  } else {
    out.say(
      `\u0412\u0445\u0456\u0434 \u0437\u0430\u0431\u0443\u0442\u043E: ${store.location} \u0432\u0438\u0434\u0430\u043B\u0435\u043D\u043E. ` + (why === void 0 ? "" : `\u0414\u043E\u0437\u0432\u0456\u043B \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0456 \u043D\u0435 \u0432\u0456\u0434\u043A\u043B\u0438\u043A\u0430\u043D\u043E (${why}). `) + "\u0414\u043E\u0437\u0432\u0456\u043B \u043D\u0430 \u0441\u0435\u0440\u0432\u0435\u0440\u0456 \u0434\u0456\u044F\u0442\u0438\u043C\u0435 \u0434\u043E \u043A\u0456\u043D\u0446\u044F \u0441\u0442\u0440\u043E\u043A\u0443 refresh-\u0442\u043E\u043A\u0435\u043D\u0430 (\u0437\u0430\u0440\u0430\u0437 \u0434\u043E 30 \u0434\u043D\u0456\u0432 \u0432\u0456\u0434 \u043E\u0441\u0442\u0430\u043D\u043D\u044C\u043E\u0433\u043E \u043E\u043D\u043E\u0432\u043B\u0435\u043D\u043D\u044F)."
    );
  }
  out.result({
    logged_out: true,
    removed,
    revoked,
    ...why === void 0 ? {} : { revoke_failed: why },
    credentials: store.location
  });
  return 0;
}
async function status(context) {
  const { io, out, store } = context;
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
var loginCommand = {
  help: LOGIN_HELP,
  options: ["mcp", "no-browser"],
  args: { min: 0, max: 0 },
  run: login_
};
var logoutCommand = {
  help: LOGOUT_HELP,
  options: [],
  args: { min: 0, max: 0 },
  run: logout
};
var statusCommand = {
  help: STATUS_HELP,
  options: [],
  args: { min: 0, max: 0 },
  run: status
};

// src/predok/commands/submit.ts
import { mkdtempSync as mkdtempSync2, readFileSync as readFileSync2, rmSync as rmSync3, writeFileSync as writeFileSync2 } from "node:fs";
import { tmpdir as tmpdir2 } from "node:os";
import { basename, join as join4, resolve as resolve2 } from "node:path";
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";

// src/submit/package.ts
var MAX_UNPACKED = 4 * 1024 * 1024 * 1024;
var PackageError = class extends Error {
};
function readPackage(bytes) {
  let files;
  try {
    files = readZip(bytes, { maxFileBytes: MAX_UNPACKED });
  } catch (error) {
    throw new PackageError(error instanceof ZipError ? error.message : "\u043D\u0435 \u0430\u0440\u0445\u0456\u0432 zip");
  }
  const names = files.map((file) => file.name).toSorted();
  if (names.length !== 2 || names[0] !== BANK_ENTRY || names[1] !== MANIFEST_FILE) {
    throw new PackageError(`\u043F\u0430\u043A\u0435\u0442 \u043C\u0430\u0454 \u043C\u0456\u0441\u0442\u0438\u0442\u0438 \u0440\u0456\u0432\u043D\u043E ${MANIFEST_FILE} \u0456 ${BANK_ENTRY}`);
  }
  const manifestFile = files.find((file) => file.name === MANIFEST_FILE);
  const bank = files.find((file) => file.name === BANK_ENTRY);
  if (manifestFile === void 0 || bank === void 0) throw new PackageError("\u043F\u0430\u043A\u0435\u0442 \u043F\u043E\u0448\u043A\u043E\u0434\u0436\u0435\u043D\u043E");
  let json;
  try {
    json = JSON.parse(new TextDecoder().decode(manifestFile.data));
  } catch {
    throw new PackageError(`${MANIFEST_FILE} \u043D\u0435 JSON`);
  }
  const manifest = Manifest.safeParse(json);
  if (!manifest.success) throw new PackageError(`${MANIFEST_FILE} \u043D\u0435 \u0437\u0430 \u043A\u043E\u043D\u0442\u0440\u0430\u043A\u0442\u043E\u043C \u043F\u0430\u043A\u0435\u0442\u0430`);
  if (manifest.data.bank.size !== bank.data.length || manifest.data.bank.sha256 !== sha256Hex(bank.data)) {
    throw new PackageError(`${BANK_ENTRY} \u043D\u0435 \u0437\u0431\u0456\u0433\u0430\u0454\u0442\u044C\u0441\u044F \u0437 \u0440\u043E\u0437\u043C\u0456\u0440\u043E\u043C \u0447\u0438 \u0441\u0443\u043C\u043E\u044E \u0432 \u043C\u0430\u043D\u0456\u0444\u0435\u0441\u0442\u0456`);
  }
  return { manifest: manifest.data, sha256: sha256Hex(bytes), size: bytes.length, bank: bank.data };
}

// src/predok/commands/submit.ts
var HELP3 = `usage: imennyk submit <package> [--accept-terms VERSION] [--lang uk|en] [--json]
Sends a package made by \`imennyk pack\` to Predok. Needs a login (\`imennyk login\`).
It shows the terms of sending (the consent text) and asks you to confirm. Without a terminal the
terms must be accepted by the flag --accept-terms with their current version: a person reads the
terms first, an agent never accepts them on its own. The file goes straight into the storage by
a signed address; sending costs no units. Predok says what it did in its own words, and that is
what is printed: units for a contribution appear only after it is accepted, and only when Predok
says that it awards them.
Exit codes: 0 sent, 1 error, 2 wrong arguments, 3 login needed, 5 Predok did not accept the
request (sending is off, the file is too big, the terms changed, the bank version is not accepted).
--json   one JSON object on stdout, the text on stderr`;
var YES = /^(так|т|yes|y)$/iu;
async function run3(context) {
  const { io, out, values } = context;
  const [arg] = context.args;
  if (arg === void 0) throw new UsageError("submit needs a package file");
  const lang = values.lang ?? "uk";
  if (lang !== "uk" && lang !== "en") throw new UsageError("--lang is uk or en");
  const path = resolve2(io.cwd, arg);
  let bytes;
  try {
    bytes = new Uint8Array(readFileSync2(path));
  } catch {
    throw new PredokError("failed", `\u043D\u0435 \u0432\u0434\u0430\u043B\u043E\u0441\u044F \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u0442\u0438 ${path}`);
  }
  let pack;
  try {
    pack = readPackage(bytes);
  } catch (error) {
    if (error instanceof PackageError) {
      throw new PredokError("failed", `${path} \u043D\u0435 \u043F\u0430\u043A\u0435\u0442 \u0406\u043C\u0435\u043D\u043D\u0438\u043A\u0430: ${error.message}`);
    }
    throw error;
  }
  const client = context.client();
  await client.mcp();
  const consent = await readConsent(client, lang);
  if (!consent.uploadsEnabled) {
    throw new PredokError("rejected", "\u041F\u0440\u0435\u0434\u043E\u043A \u0437\u0430\u0440\u0430\u0437 \u043D\u0435 \u043F\u0440\u0438\u0439\u043C\u0430\u0454 \u0432\u043D\u0435\u0441\u043A\u0438", {
      reason: "uploads_disabled"
    });
  }
  const version = pack.manifest.bank.user_version;
  if (!consent.accept.bankVersions.includes(version)) {
    throw new PredokError(
      "rejected",
      `\u041F\u0440\u0435\u0434\u043E\u043A \u043F\u043E\u043A\u0438 \u043F\u0440\u0438\u0439\u043C\u0430\u0454 \u0431\u0430\u043D\u043A\u0438 \u0432\u0435\u0440\u0441\u0456\u0439 ${consent.accept.bankVersions.join(", ")}, \u0430 \u0432 \u043F\u0430\u043A\u0435\u0442\u0456 \u0431\u0430\u043D\u043A\u0430 \u0432\u0435\u0440\u0441\u0456\u0457 ${String(version)}. \u0406\u043C\u0435\u043D\u043D\u0438\u043A \u043D\u0435 \u0437\u043D\u0438\u0436\u0443\u0454 \u0432\u0435\u0440\u0441\u0456\u044E \u0431\u0430\u043D\u043A\u0438: \u043D\u0430\u0434\u0456\u0441\u043B\u0430\u0442\u0438 \u0446\u0435\u0439 \u043F\u0430\u043A\u0435\u0442 \u0437\u0430\u0440\u0430\u0437 \u043D\u0435 \u043C\u043E\u0436\u043D\u0430.`,
      { reason: "version", accepted_versions: consent.accept.bankVersions, bank_version: version }
    );
  }
  if (pack.size > consent.accept.maxBytes) {
    throw new PredokError(
      "rejected",
      `\u043F\u0430\u043A\u0435\u0442 \u0437\u0430\u0432\u0435\u043B\u0438\u043A\u0438\u0439: ${String(pack.size)} \u0431\u0430\u0439\u0442\u0456\u0432 \u043F\u0440\u0438 \u043C\u0435\u0436\u0456 ${String(consent.accept.maxBytes)}`,
      { reason: "too_large", max_bytes: consent.accept.maxBytes }
    );
  }
  const unpacked = consent.accept.maxUnpackedBytes;
  if (unpacked !== void 0 && pack.manifest.bank.size > unpacked) {
    throw new PredokError(
      "rejected",
      `\u0431\u0430\u043D\u043A\u0430 \u0437\u0430\u0432\u0435\u043B\u0438\u043A\u0430: ${String(pack.manifest.bank.size)} \u0431\u0430\u0439\u0442\u0456\u0432 \u043F\u0440\u0438 \u043C\u0435\u0436\u0456 ${String(unpacked)}`,
      { reason: "too_large", max_unpacked_bytes: unpacked }
    );
  }
  const notices = knownSourceNotices(pack.bank);
  for (const line of notices) out.note(`! ${line}`);
  out.say(`\u0423\u043C\u043E\u0432\u0438 \u043D\u0430\u0434\u0441\u0438\u043B\u0430\u043D\u043D\u044F (\u0432\u0435\u0440\u0441\u0456\u044F ${consent.version}):`);
  out.say(consent.text);
  if (consent.url !== void 0) out.say(consent.url);
  const given = values["accept-terms"];
  if (given !== void 0) {
    if (given !== consent.version) {
      throw new PredokError(
        "rejected",
        `\u0432\u0438 \u043F\u043E\u0433\u043E\u0434\u0438\u043B\u0438 \u0432\u0435\u0440\u0441\u0456\u044E ${given}, \u0430 \u0447\u0438\u043D\u043D\u0430 \u2014 ${consent.version}: \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u0439\u0442\u0435 \u0443\u043C\u043E\u0432\u0438 \u0432\u0438\u0449\u0435 \u0439 \u043F\u043E\u0432\u0442\u043E\u0440\u0456\u0442\u044C \u0437 --accept-terms ${consent.version}`,
        { reason: "consent_version", version: consent.version }
      );
    }
  } else if (io.interactive) {
    const answer2 = await io.ask("\u041F\u0456\u0434\u0442\u0432\u0435\u0440\u0434\u0436\u0443\u0454\u0442\u0435? [\u0442\u0430\u043A/\u043D\u0456] ");
    if (!YES.test(answer2.trim())) {
      throw new PredokError("failed", "\u0417\u0433\u043E\u0434\u0438 \u043D\u0435 \u043D\u0430\u0434\u0430\u043D\u043E: \u043D\u0456\u0447\u043E\u0433\u043E \u043D\u0435 \u043D\u0430\u0434\u0456\u0441\u043B\u0430\u043D\u043E");
    }
  } else {
    throw new UsageError(
      `no terminal to ask: read the terms above and repeat with --accept-terms ${consent.version}`
    );
  }
  const ticket = await openSubmission(client, {
    filename: basename(path),
    size: pack.size,
    sha256: pack.sha256,
    consentVersion: consent.version
  });
  await putFile(io.fetch, ticket, bytes);
  const done = await completeSubmission(client, ticket.id, lang);
  if (done.state === "rejected") {
    throw new PredokError("rejected", done.message ?? `\u0412\u043D\u0435\u0441\u043E\u043A \u2116${String(ticket.id)} \u0432\u0456\u0434\u0445\u0438\u043B\u0435\u043D\u043E`, {
      reason: done.reason ?? "rejected",
      id: ticket.id,
      state: done.state
    });
  }
  out.say(done.message ?? `\u0412\u043D\u0435\u0441\u043E\u043A \u2116${String(ticket.id)} \u043E\u0442\u0440\u0438\u043C\u0430\u043D\u043E.`);
  out.result({
    submitted: true,
    id: ticket.id,
    state: done.state,
    awards_enabled: done.awards_enabled ?? consent.awardsEnabled,
    ...done.message === void 0 ? {} : { message: done.message },
    ...done.page === void 0 ? {} : { page: done.page },
    consent_version: consent.version,
    notices,
    known_source: notices.length > 0
  });
  return 0;
}
function knownSourceNotices(bank) {
  const dir = mkdtempSync2(join4(tmpdir2(), "imennyk-submit-"));
  try {
    const file = join4(dir, "case.sqlite");
    writeFileSync2(file, bank);
    const db = new DatabaseSync2(file, { readOnly: true });
    try {
      return hasKnownSource(db) ? [KNOWN_SOURCE_NOTICE] : [];
    } finally {
      db.close();
    }
  } finally {
    rmSync3(dir, { recursive: true, force: true });
  }
}
var submitCommand = {
  help: HELP3,
  options: ["accept-terms", "lang", "mcp"],
  args: { min: 1, max: 1 },
  run: run3
};

// src/predok/commands/units.ts
var HELP4 = `usage: imennyk units [--days] [--json]
Says how many units are left in the monthly limit and how many are saved, when the limit renews,
and lists your submissions with their states (the reason of a rejected or returned one, the note
of an accepted one, such as the scans Predok had already). The text about the units is Predok's
own, as it came; the states of the submissions are put in words.
Does not cost units and works when the limit is spent. Needs a login (\`imennyk login\`).
--days   also print the last 30 days: spent from the limit, spent from saved, available
--json   one JSON object on stdout: points, days, submissions (the text on stderr)`;
var Event = external_exports.looseObject({ kind: external_exports.string(), amount: external_exports.number(), label: external_exports.string() });
var Units = external_exports.looseObject({
  points: external_exports.looseObject({
    limit: external_exports.number().int(),
    limit_left: external_exports.number().int(),
    saved: external_exports.number().int(),
    period_started_at: external_exports.string().nullable(),
    renews_at: external_exports.string().nullable(),
    warning: external_exports.boolean(),
    awards_enabled: external_exports.boolean(),
    page: external_exports.string()
  }),
  days: external_exports.array(
    external_exports.looseObject({
      date: external_exports.string(),
      spent_limit: external_exports.number().int(),
      spent_saved: external_exports.number().int(),
      available: external_exports.number().int(),
      events: external_exports.array(Event)
    })
  ),
  submissions: external_exports.array(
    external_exports.looseObject({
      id: external_exports.number().int(),
      kind: external_exports.string(),
      state: external_exports.string(),
      sent_at: external_exports.string(),
      title: external_exports.string(),
      units: external_exports.number().int().optional(),
      reason: external_exports.string().optional(),
      reason_text: external_exports.string().optional()
    })
  )
});
var STATES = {
  uploading: "\u0432\u0438\u0432\u0430\u043D\u0442\u0430\u0436\u0443\u0454\u0442\u044C\u0441\u044F",
  received: "\u043E\u0442\u0440\u0438\u043C\u0430\u043D\u043E",
  accepted: "\u043F\u0440\u0438\u0439\u043D\u044F\u0442\u043E",
  returned: "\u043F\u043E\u0432\u0435\u0440\u043D\u0443\u0442\u043E",
  rejected: "\u0432\u0456\u0434\u0445\u0438\u043B\u0435\u043D\u043E",
  resolved: "\u0440\u043E\u0437\u0432'\u044F\u0437\u0430\u043D\u043E",
  reversed: "\u0432\u0456\u0434\u043A\u043B\u0438\u043A\u0430\u043D\u043E"
};
var KINDS = { bank: "\u0431\u0430\u043D\u043A\u0430", tree: "\u0434\u0435\u0440\u0435\u0432\u043E" };
async function run4(context) {
  const { out, values } = context;
  const { data, text } = await context.client().callTool("units", {}, Units);
  for (const line of text) out.say(line);
  if (data.submissions.length > 0) {
    out.say("\u0412\u043D\u0435\u0441\u043A\u0438:");
    for (const item of data.submissions) {
      out.say(
        `  \u2116${String(item.id)} ${KINDS[item.kind] ?? item.kind}, ${STATES[item.state] ?? item.state}, ${item.sent_at.slice(0, 10)} ${item.title}` + (item.units === void 0 ? "" : ` \u2014 \u043D\u0430\u0440\u0430\u0445\u043E\u0432\u0430\u043D\u043E \u044E\u043D\u0456\u0442\u0456\u0432: ${String(item.units)}`)
      );
      const why = item.reason_text ?? item.reason;
      if (why !== void 0)
        out.say(`    ${item.state === "accepted" ? "\u041F\u0440\u0438\u043C\u0456\u0442\u043A\u0430" : "\u041F\u0440\u0438\u0447\u0438\u043D\u0430"}: ${why}`);
    }
  }
  if (values.days === true) {
    out.say("\u0414\u043E\u0431\u0430        \u0437 \u043B\u0456\u043C\u0456\u0442\u0443  \u0437 \u043D\u0430\u043A\u043E\u043F\u0438\u0447\u0435\u043D\u0438\u0445  \u0434\u043E\u0441\u0442\u0443\u043F\u043D\u043E");
    for (const day of data.days) {
      out.say(
        `${day.date}  ${String(day.spent_limit).padStart(8)}  ${String(day.spent_saved).padStart(13)}  ${String(day.available).padStart(8)}`
      );
    }
  }
  out.result({ points: data.points, days: data.days, submissions: data.submissions });
  return 0;
}
var unitsCommand = {
  help: HELP4,
  options: ["days", "mcp"],
  args: { min: 0, max: 0 },
  run: run4
};

// src/predok/command.ts
var COMMANDS = {
  login: loginCommand,
  logout: logoutCommand,
  status: statusCommand,
  pack: packCommand,
  submit: submitCommand,
  units: unitsCommand,
  dictionary: dictionaryCommand
};
var USAGE = `usage: imennyk <command> [options]
  login [--mcp URL] [--no-browser]   log in to Predok in the browser (OAuth with PKCE); the token
                                     goes to ~/.config/imennyk/predok.json (mode 0600)
  logout                             revoke the grant at Predok when it can, forget the login here
  status                             say whether there is a login, without going to the network
  pack <case>                        check a bank at home and build the package for Predok
  submit <package>                   send a package: the terms, the file, the confirmation
  units                              the state of units, the chart rows, your submissions
  dictionary pull <case> <place>     take the dictionary snapshots of a place of Predok for a case
  dictionary list <case>             the dictionary snapshots of a case
options for every command:
  --json        one JSON object on stdout, the human text on stderr
  -h, --help    this help
The MCP address is --mcp, else predok.mcp of the workspace (imennyk.yaml), else
$IMENNYK_PREDOK_MCP, else ${DEFAULT_MCP_URL}.
Exit codes: 0 done, 1 error, 2 wrong arguments, 3 login needed, 4 refused for units,
5 Predok did not accept the request.`;
async function main(argv, io) {
  const { positionals, values } = parseArguments(argv);
  const [command, ...rest] = positionals;
  if (command === void 0) {
    if (values.help === true) {
      io.stdout(`${USAGE}
`);
      return 0;
    }
    throw new UsageError("no command");
  }
  const spec = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : void 0;
  if (spec === void 0) throw new UsageError(`unknown command: ${command}`);
  if (values.help === true) {
    io.stdout(`${spec.help}
`);
    return 0;
  }
  if (rest.length < spec.args.min) throw new UsageError(`${command} needs more arguments`);
  if (rest.length > spec.args.max) {
    throw new UsageError(`unexpected argument: ${rest.slice(spec.args.max).join(" ")}`);
  }
  const allowed = /* @__PURE__ */ new Set(["help", "json", ...spec.options]);
  const stray = Object.keys(values).find((name) => !allowed.has(name));
  if (stray !== void 0) {
    throw new UsageError(
      spec.options.length === 0 ? `${command} takes only --json` : `${command} does not take --${stray}`
    );
  }
  const store = fileCredentialStore(credentialsPath(io.env, io.home));
  let client;
  const context = {
    io,
    out: output(values.json === true, io),
    values,
    args: rest,
    store,
    client: () => client ??= makeClient(values, io, store)
  };
  return spec.run(context);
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
  const result = new Promise((resolve3) => {
    deliver = resolve3;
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
async function ask(question) {
  const lines = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await lines.question(question);
  } finally {
    lines.close();
  }
}
runImennyk(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
  home: homedir(),
  cwd: process.cwd(),
  workspaceMcp: () => localWorkspace()?.config.predok?.mcp,
  workspace: (explicit) => localWorkspace(explicit),
  interactive: process.stdin.isTTY && process.stderr.isTTY,
  ask,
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
