// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  external_exports
} from "./chunk-IVKJXUEN.mjs";

// src/familysearch/download/cli.ts
import { setTimeout as sleep } from "node:timers/promises";

// src/familysearch/download/pace.ts
var time = external_exports.number().int().nonnegative();
var paceStateSchema = external_exports.strictObject({
  /** Frames saved since the last long rest. */
  saved: external_exports.number().int().nonnegative(),
  /** When the last frame was saved; all times are milliseconds since 1970, 0 is never. */
  lastSavedAt: time,
  /** No request before this moment. */
  restUntil: time,
  /** The pauses are doubled until this moment. */
  slowUntil: time
});
var FRESH_PACE = { saved: 0, lastSavedAt: 0, restUntil: 0, slowUntil: 0 };
function runMemory(state = FRESH_PACE) {
  let current = state;
  return {
    load: () => current,
    save: (next) => {
      current = next;
    }
  };
}

// src/familysearch/download/download.ts
var DEFAULT_PACE = {
  pauseSeconds: 3,
  jitterSeconds: 2,
  cooldownEvery: 800,
  cooldownMinutes: 35,
  max429: 6
};
var DownloadStopped = class extends Error {
  code;
  constructor(code, message) {
    super(message);
    this.code = code;
  }
};
var BACKOFF_429_MINUTES = [30, 45, 60, 90];
var SLOW_FACTOR = 2;
var SLOW_HOURS = 24;
var REST_AFTER_STOP_MINUTES = 30;
var MAX_REFRESHES = 2;
var MAX_FAILURES = 4;
var frameFile = (frame) => `${frame.name.replace(/[^\w.-]/g, "_")}.jpeg`;
function classifyReply(status, contentType, bytes, retryAfterSeconds) {
  if (status === 401) return { kind: "auth" };
  if (status === 403 || contentType.includes("text/html")) return { kind: "captcha", status };
  if (status === 429) return { kind: "rate-limited", retryAfterSeconds };
  if (status === 404) return { kind: "missing" };
  if (status < 200 || status > 299) return { kind: "failed", reason: `HTTP ${String(status)}` };
  if (!contentType.includes("image/") || bytes.length < 1e3) {
    return { kind: "unexpected", reason: `${contentType}, ${String(bytes.length)} bytes` };
  }
  return { kind: "image", bytes };
}
async function downloadFrames(group, folder, options, clock, log, memory = runMemory()) {
  const { pace } = options;
  const total = group.frames.length;
  const todo = group.frames.map((frame, index) => ({ frame, position: index + 1, file: frameFile(frame) })).filter((t) => t.position >= options.from && t.position <= options.to && !folder.has(t.file));
  let saved = 0;
  let limited = 0;
  let state = memory.load();
  const remember = (change) => {
    state = { ...state, ...change };
    memory.save(state);
  };
  const restUntil = (minutes) => clock.now() + Math.round(minutes * 6e4);
  const rest = async () => {
    await clock.sleep(state.restUntil - clock.now());
    try {
      await group.refresh();
    } catch {
      log("could not renew the access header, going on with the old one");
    }
  };
  if (todo.length > 0) {
    if (clock.now() - state.lastSavedAt >= pace.cooldownMinutes * 6e4) remember({ saved: 0 });
    if (state.restUntil > clock.now()) {
      const minutes = (state.restUntil - clock.now()) / 6e4;
      log(`an earlier download asked for a rest: waiting ${minutes.toFixed(1)} min`);
      await rest();
    }
  }
  for (const { frame, position, file } of todo) {
    const at = `${String(position)}/${String(total)}`;
    const stop = (code, detail) => new DownloadStopped(code, `stopped at ${at}: ${code} (${detail})`);
    let refreshes = 0;
    let failures = 0;
    for (; ; ) {
      const reply = await group.fetch(frame);
      if (reply.kind === "image") {
        folder.save(file, reply.bytes);
        limited = 0;
        break;
      }
      if (reply.kind === "captcha") throw stop("DOWNLOAD_CAPTCHA", `HTTP ${String(reply.status)}`);
      if (reply.kind === "missing") throw stop("DOWNLOAD_NOT_FOUND", "HTTP 404");
      if (reply.kind === "unexpected") throw stop("DOWNLOAD_FAILED", reply.reason);
      if (reply.kind === "auth") {
        refreshes += 1;
        if (refreshes > MAX_REFRESHES) throw stop("DOWNLOAD_AUTH_REQUIRED", "HTTP 401");
        await group.refresh();
      } else if (reply.kind === "failed") {
        failures += 1;
        if (failures >= MAX_FAILURES) throw stop("DOWNLOAD_FAILED", reply.reason);
        await clock.sleep(failures * 1e4);
      } else {
        limited += 1;
        const slowUntil = clock.now() + SLOW_HOURS * 36e5;
        const asked = reply.retryAfterSeconds / 60;
        if (limited > pace.max429) {
          const minutes2 = Math.max(REST_AFTER_STOP_MINUTES, asked);
          remember({ saved: 0, restUntil: restUntil(minutes2), slowUntil });
          throw stop("DOWNLOAD_RATE_LIMITED", `HTTP 429 x${String(limited)}`);
        }
        const base = BACKOFF_429_MINUTES[Math.min(limited, BACKOFF_429_MINUTES.length) - 1] ?? 90;
        const minutes = Math.max(base + clock.random() * 5, asked);
        log(
          `HTTP 429 #${String(limited)}/${String(pace.max429)} at ${at}: waiting ${minutes.toFixed(1)} min`
        );
        remember({ saved: 0, restUntil: restUntil(minutes), slowUntil });
        await rest();
      }
    }
    saved += 1;
    const count = state.saved + 1;
    const tired = pace.cooldownEvery > 0 && count >= pace.cooldownEvery;
    remember({
      saved: tired ? 0 : count,
      lastSavedAt: clock.now(),
      ...tired && { restUntil: restUntil(pace.cooldownMinutes) }
    });
    log(`saved ${at} (+${String(saved)}/${String(todo.length)})`);
    if (saved === todo.length) break;
    if (tired) {
      log(`pause of ${String(pace.cooldownMinutes)} min after ${String(count)} frames`);
      await rest();
    } else {
      const factor = state.slowUntil > clock.now() ? SLOW_FACTOR : 1;
      const seconds = pace.pauseSeconds + clock.random() * pace.jitterSeconds;
      await clock.sleep(Math.round(seconds * factor * 1e3));
    }
  }
  return { frames: total, saved };
}

// src/familysearch/download/browser.ts
var LIST = "https://www.familysearch.org/service/records/storage/dascloud/das/v2";
var IMAGES = "https://sg30p0.familysearch.org/service/records/storage/deepzoomcloud";
var HEADER_WAIT_MS = 25e3;
var TAB = external_exports.object({
  id: external_exports.string(),
  type: external_exports.string().optional(),
  url: external_exports.string().optional(),
  webSocketDebuggerUrl: external_exports.string().optional()
});
var MESSAGE = external_exports.object({
  id: external_exports.number().optional(),
  method: external_exports.string().optional(),
  params: external_exports.unknown().optional(),
  result: external_exports.unknown().optional()
});
var REQUEST = external_exports.object({
  request: external_exports.object({ url: external_exports.string(), headers: external_exports.record(external_exports.string(), external_exports.string()) })
});
var EVALUATED = external_exports.object({
  result: external_exports.object({ value: external_exports.unknown().optional() }).optional(),
  exceptionDetails: external_exports.unknown().optional()
});
var FRAMES = external_exports.array(external_exports.object({ apid: external_exports.string(), name: external_exports.string() }));
var isViewer = (url) => url.includes("familysearch.org/uk/ark:") || url.includes("familysearch.org/ark:");
var listScript = (dgs) => `(async () => {
  const json = async (u) => {
    const r = await fetch(u, { headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error("the list of frames answered HTTP " + r.status);
    return r.json();
  };
  const group = await json("${LIST}/dgs:${dgs}");
  const children = group.link?.find((l) => l.rel === "children")?.href;
  if (!children) throw new Error("no frames in the image group ${dgs}");
  const list = await json(children);
  return list.children
    .sort((a, b) => Number(a.order) - Number(b.order))
    .map(({ apid, name }) => ({ apid, name }));
})()`;
async function readViewer(devtools, dgs) {
  const tabs = external_exports.array(TAB).parse(await (await fetch(`${devtools}/json/list`)).json());
  const open = tabs.find((t) => t.type === "page" && isViewer(t.url ?? ""));
  const tab = open ?? TAB.parse(await (await fetch(`${devtools}/json/new?about:blank`, { method: "PUT" })).json());
  if (tab.webSocketDebuggerUrl === void 0) {
    throw new Error("the tab of Chrome is busy: close its DevTools window");
  }
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  try {
    await new Promise((resolve2, reject) => {
      ws.addEventListener("open", () => {
        resolve2();
      });
      ws.addEventListener("error", () => {
        reject(new Error("cannot connect to Chrome DevTools"));
      });
    });
    let counter = 0;
    let timer;
    const pending = /* @__PURE__ */ new Map();
    let found = () => void 0;
    const header = new Promise((resolve2, reject) => {
      found = resolve2;
      timer = setTimeout(() => {
        reject(
          new Error(
            "the viewer asked for no image: sign in, open an image of the group in Chrome and retry"
          )
        );
      }, HEADER_WAIT_MS);
    });
    header.catch(() => void 0);
    ws.addEventListener("message", (event) => {
      const message = MESSAGE.parse(JSON.parse(String(event.data)));
      if (message.id !== void 0) {
        pending.get(message.id)?.(message.result);
        pending.delete(message.id);
        return;
      }
      if (message.method !== "Network.requestWillBeSent") return;
      const sent = REQUEST.safeParse(message.params);
      if (!sent.success || !sent.data.request.url.startsWith(IMAGES)) return;
      const { headers } = sent.data.request;
      const value = headers.Authorization ?? headers.authorization;
      if (value !== void 0) found(value);
    });
    const send = (method, params = {}) => new Promise((resolve2) => {
      counter += 1;
      pending.set(counter, resolve2);
      ws.send(JSON.stringify({ id: counter, method, params }));
    });
    try {
      await send("Network.enable");
      if (open === void 0) {
        await send("Page.navigate", {
          url: `https://www.familysearch.org/uk/search/film/${dgs}?i=0`
        });
      } else {
        await send("Page.reload");
      }
      const value = await header;
      const reply = EVALUATED.parse(
        await send("Runtime.evaluate", {
          expression: listScript(dgs),
          awaitPromise: true,
          returnByValue: true
        })
      );
      if (reply.exceptionDetails !== void 0) {
        throw new Error(`browser error: ${JSON.stringify(reply.exceptionDetails)}`);
      }
      const frames = FRAMES.parse(reply.result?.value).map(({ apid, name }) => ({
        name,
        url: `${IMAGES}/dz/v1/apid:${apid}/dist.jpg`
      }));
      return { header: value, frames };
    } finally {
      clearTimeout(timer);
    }
  } finally {
    ws.close();
    if (open === void 0) await fetch(`${devtools}/json/close/${tab.id}`);
  }
}
async function openImageGroup(dgs, devtools) {
  const first = await readViewer(devtools, dgs);
  let { header } = first;
  return {
    frames: first.frames,
    fetch: async (frame) => {
      try {
        const reply = await fetch(frame.url, {
          headers: { Authorization: header, Accept: "image/jpeg,*/*" },
          signal: AbortSignal.timeout(12e4)
        });
        return classifyReply(
          reply.status,
          reply.headers.get("content-type") ?? "",
          new Uint8Array(await reply.arrayBuffer()),
          Number(reply.headers.get("retry-after")) || 0
        );
      } catch (error) {
        const reason = error instanceof Error ? error.message : "no answer";
        return { kind: "failed", reason: `network error: ${reason}` };
      }
    },
    refresh: async () => {
      ({ header } = await readViewer(devtools, dgs));
    }
  };
}

// src/familysearch/download/command.ts
import { resolve } from "node:path";
import { parseArgs } from "node:util";
var DEVTOOLS = "http://127.0.0.1:9222";
var HELP = {
  "": `usage: familysearch-download <command> [options]
  download <group>   full-size scans of a FamilySearch image group, one by one, through the signed-in Chrome

  Every command takes --help and --json. The Chrome of the host must be up and signed in
  (references/familysearch-scans.md). Exit codes: 0 done, 1 error or stopped, 2 wrong arguments.`,
  download: `usage: familysearch-download download <group> --out DIR [options]
  <group> is the image group number (DGS) or a \u2026/search/film/<number> link.
  Saves each frame as DIR/<frame name>.jpeg; frames already there are skipped, so running the
  command again continues an interrupted download.
  --from N, --to N     positions in the group, counted from 1 (default: all)
  --pause-s S          pause between frames, seconds (default ${String(DEFAULT_PACE.pauseSeconds)})
  --jitter-s S         random addition to the pause, up to S seconds (default ${String(DEFAULT_PACE.jitterSeconds)})
  --cooldown-every N   a long rest after every N saved frames, 0 is never (default ${String(DEFAULT_PACE.cooldownEvery)})
  --cooldown-min M     its length in minutes (default 35)
  --max-429 N          HTTP 429 answers in a row waited out, 30, 45, 60, then 90 min (default 6);
                       after a 429 the pauses are doubled for 24 hours
  --pace-file FILE     remembers the frames since the last rest, a rest not over yet and the
                       slower pace: give the same file to every download of an account
  --initial-wait-min M wait before touching the site, after a stop by HTTP 429 (default 0)
  --devtools URL       DevTools address of Chrome (default ${DEVTOOLS})
  --json               one JSON object on stdout; progress goes to stderr
  Stops at once on a captcha or a 403: do not retry in a loop, tell the person.`
};
var UsageError = class extends Error {
};
function parseGroup(text) {
  const match = /^(?:(\d{1,9})|https:\/\/www\.familysearch\.org\/.*search\/film\/(\d{1,9})\b.*)$/.exec(text);
  return (match?.[1] ?? match?.[2])?.padStart(9, "0");
}
function whole(name, text, fallback, least = 0) {
  if (text === void 0) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < least) {
    throw new UsageError(`--${name} needs a whole number from ${String(least)}`);
  }
  return value;
}
async function main(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        out: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        "pause-s": { type: "string" },
        "jitter-s": { type: "string" },
        "cooldown-every": { type: "string" },
        "cooldown-min": { type: "string" },
        "max-429": { type: "string" },
        "pace-file": { type: "string" },
        "initial-wait-min": { type: "string" },
        devtools: { type: "string" },
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" }
      }
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, group] = positionals;
  if (values.help === true) {
    io.stdout(`${HELP[command ?? ""] ?? HELP[""] ?? ""}
`);
    return 0;
  }
  if (command !== "download") {
    throw new UsageError(command === void 0 ? "no command" : `unknown command: ${command}`);
  }
  const dgs = group === void 0 ? void 0 : parseGroup(group);
  if (dgs === void 0) throw new UsageError("an image group number or a film link is needed");
  if (values.out === void 0) throw new UsageError("--out is required");
  const out = resolve(io.cwd, values.out);
  const options = {
    from: whole("from", values.from, 1, 1),
    to: whole("to", values.to, Number.MAX_SAFE_INTEGER, 1),
    pace: {
      pauseSeconds: whole("pause-s", values["pause-s"], DEFAULT_PACE.pauseSeconds),
      jitterSeconds: whole("jitter-s", values["jitter-s"], DEFAULT_PACE.jitterSeconds),
      cooldownEvery: whole("cooldown-every", values["cooldown-every"], DEFAULT_PACE.cooldownEvery),
      cooldownMinutes: whole("cooldown-min", values["cooldown-min"], DEFAULT_PACE.cooldownMinutes),
      max429: whole("max-429", values["max-429"], DEFAULT_PACE.max429)
    }
  };
  const initialWait = whole("initial-wait-min", values["initial-wait-min"], 0);
  const paceFile2 = values["pace-file"];
  const memory = paceFile2 === void 0 ? runMemory() : io.openPace(resolve(io.cwd, paceFile2));
  const json = values.json === true;
  const log = (line) => {
    (json ? io.stderr : io.stdout)(`[${io.now().toISOString()}] ${line}
`);
  };
  if (initialWait > 0) {
    log(`waiting ${String(initialWait)} min before starting`);
    await io.clock.sleep(initialWait * 6e4);
  }
  const images = await io.openGroup(dgs, values.devtools ?? DEVTOOLS);
  log(`group ${dgs}: ${String(images.frames.length)} frames`);
  const result = await downloadFrames(images, io.openFolder(out), options, io.clock, log, memory);
  if (json) io.stdout(`${JSON.stringify({ group: dgs, ...result, out })}
`);
  else {
    io.stdout(`downloaded ${String(result.saved)} new of ${String(result.frames)} -> ${out}
`);
  }
  return 0;
}
async function runDownload(argv, io) {
  try {
    return await main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    const code = error instanceof DownloadStopped ? error.code : usage ? "usage" : "failed";
    io.stderr(`${message}
`);
    if (usage) io.stderr(`${HELP[""] ?? ""}
`);
    if (argv.includes("--json")) io.stdout(`${JSON.stringify({ error: code, message })}
`);
    return usage ? 2 : 1;
  }
}

// src/familysearch/download/folder.ts
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
function localFolder(dir) {
  return {
    has: (file) => {
      const path = join(dir, file);
      return existsSync(path) && statSync(path).size > 0;
    },
    save: (file, bytes) => {
      mkdirSync(dir, { recursive: true });
      const path = join(dir, file);
      writeFileSync(`${path}.part`, bytes);
      renameSync(`${path}.part`, path);
    }
  };
}
function paceFile(path) {
  return {
    load: () => existsSync(path) ? paceStateSchema.parse(JSON.parse(readFileSync(path, "utf8"))) : FRESH_PACE,
    save: (state) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(`${path}.part`, `${JSON.stringify(state)}
`);
      renameSync(`${path}.part`, path);
    }
  };
}

// src/familysearch/download/cli.ts
process.exitCode = await runDownload(process.argv.slice(2), {
  cwd: process.cwd(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => /* @__PURE__ */ new Date(),
  clock: { now: () => Date.now(), sleep: async (ms) => sleep(ms), random: () => Math.random() },
  openGroup: openImageGroup,
  openFolder: localFolder,
  openPace: paceFile
});
