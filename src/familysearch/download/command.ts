// The command of `familysearch-download` as a function: arguments in, an exit code out. The browser,
// the folder, the clock and the output are passed in, so tests run it in their own process.
// Exit codes: 0 done, 1 error or stopped by the site, 2 wrong arguments.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  DEFAULT_PACE,
  DownloadStopped,
  downloadFrames,
  type Clock,
  type ImageGroup,
  type ScanFolder,
} from "./download.ts";
import { runMemory, type PaceMemory } from "./pace.ts";

const DEVTOOLS = "http://127.0.0.1:9222";

const HELP: Readonly<Record<string, string>> = {
  "": `usage: familysearch-download <command> [options]
  download <group>   full-size scans of a FamilySearch image group, one by one, through the signed-in Chrome

  Every command takes --help and --json. The Chrome of the host must be up and signed in
  (references/familysearch-scans.md). Exit codes: 0 done, 1 error or stopped, 2 wrong arguments.`,
  download: `usage: familysearch-download download <group> --out DIR [options]
  <group> is the image group number (DGS) or a …/search/film/<number> link.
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
  Stops at once on a captcha or a 403: do not retry in a loop, tell the person.`,
};

/** What the command needs from outside its process. */
export interface DownloadIo {
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly now: () => Date;
  readonly clock: Clock;
  readonly openGroup: (dgs: string, devtools: string) => Promise<ImageGroup>;
  readonly openFolder: (dir: string) => ScanFolder;
  readonly openPace: (file: string) => PaceMemory;
}

class UsageError extends Error {}

/** The nine-digit image group number from a number or a film link. */
export function parseGroup(text: string): string | undefined {
  const match =
    /^(?:(\d{1,9})|https:\/\/www\.familysearch\.org\/.*search\/film\/(\d{1,9})\b.*)$/.exec(text);
  return (match?.[1] ?? match?.[2])?.padStart(9, "0");
}

function whole(name: string, text: string | undefined, fallback: number, least = 0): number {
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value < least) {
    throw new UsageError(`--${name} needs a whole number from ${String(least)}`);
  }
  return value;
}

async function main(argv: readonly string[], io: DownloadIo): Promise<number> {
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
        json: { type: "boolean" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, group] = positionals;
  if (values.help === true) {
    io.stdout(`${HELP[command ?? ""] ?? HELP[""] ?? ""}\n`);
    return 0;
  }
  if (command !== "download") {
    throw new UsageError(command === undefined ? "no command" : `unknown command: ${command}`);
  }
  const dgs = group === undefined ? undefined : parseGroup(group);
  if (dgs === undefined) throw new UsageError("an image group number or a film link is needed");
  if (values.out === undefined) throw new UsageError("--out is required");
  const out = resolve(io.cwd, values.out);
  const options = {
    from: whole("from", values.from, 1, 1),
    to: whole("to", values.to, Number.MAX_SAFE_INTEGER, 1),
    pace: {
      pauseSeconds: whole("pause-s", values["pause-s"], DEFAULT_PACE.pauseSeconds),
      jitterSeconds: whole("jitter-s", values["jitter-s"], DEFAULT_PACE.jitterSeconds),
      cooldownEvery: whole("cooldown-every", values["cooldown-every"], DEFAULT_PACE.cooldownEvery),
      cooldownMinutes: whole("cooldown-min", values["cooldown-min"], DEFAULT_PACE.cooldownMinutes),
      max429: whole("max-429", values["max-429"], DEFAULT_PACE.max429),
    },
  };
  const initialWait = whole("initial-wait-min", values["initial-wait-min"], 0);
  const paceFile = values["pace-file"];
  const memory = paceFile === undefined ? runMemory() : io.openPace(resolve(io.cwd, paceFile));
  const json = values.json === true;
  const log = (line: string): void => {
    (json ? io.stderr : io.stdout)(`[${io.now().toISOString()}] ${line}\n`);
  };

  if (initialWait > 0) {
    log(`waiting ${String(initialWait)} min before starting`);
    await io.clock.sleep(initialWait * 60_000);
  }
  const images = await io.openGroup(dgs, values.devtools ?? DEVTOOLS);
  log(`group ${dgs}: ${String(images.frames.length)} frames`);
  const result = await downloadFrames(images, io.openFolder(out), options, io.clock, log, memory);
  if (json) io.stdout(`${JSON.stringify({ group: dgs, ...result, out })}\n`);
  else {
    io.stdout(`downloaded ${String(result.saved)} new of ${String(result.frames)} -> ${out}\n`);
  }
  return 0;
}

/** Runs one command line; never throws: a failure becomes a message and an exit code. */
export async function runDownload(argv: readonly string[], io: DownloadIo): Promise<number> {
  try {
    return await main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    const code = error instanceof DownloadStopped ? error.code : usage ? "usage" : "failed";
    io.stderr(`${message}\n`);
    if (usage) io.stderr(`${HELP[""] ?? ""}\n`);
    if (argv.includes("--json")) io.stdout(`${JSON.stringify({ error: code, message })}\n`);
    return usage ? 2 : 1;
  }
}
