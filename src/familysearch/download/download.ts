// Downloads the frames of one FamilySearch image group: one frame at a time with a short random
// pause, a long rest before the site starts to refuse, longer and longer waits when it answers 429
// and a slower pace after that. The site, the disk, the clock and the memory of the pace come from
// outside, so the pace and the stop rules are tested without any of them.
import { runMemory, type PaceMemory, type PaceState } from "./pace.ts";

export interface Frame {
  /** The name of the frame in its group, for example «100000001_00007». */
  readonly name: string;
  /** The address of the full-size JPEG. */
  readonly url: string;
}

export type FrameReply =
  | { readonly kind: "image"; readonly bytes: Uint8Array }
  | { readonly kind: "auth" }
  | { readonly kind: "captcha"; readonly status: number }
  | { readonly kind: "missing" }
  | { readonly kind: "rate-limited"; readonly retryAfterSeconds: number }
  | { readonly kind: "failed"; readonly reason: string }
  | { readonly kind: "unexpected"; readonly reason: string };

export interface ImageGroup {
  /** All frames of the group, in order. */
  readonly frames: readonly Frame[];
  readonly fetch: (frame: Frame) => Promise<FrameReply>;
  /** Takes the access header from the viewer again. */
  readonly refresh: () => Promise<void>;
}

export interface ScanFolder {
  /** Whether a non-empty file of this name is already there. */
  readonly has: (file: string) => boolean;
  readonly save: (file: string, bytes: Uint8Array) => void;
}

export interface Clock {
  /** Milliseconds since 1970. */
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
  /** A number in [0, 1). */
  readonly random: () => number;
}

export interface Pace {
  readonly pauseSeconds: number;
  readonly jitterSeconds: number;
  /** A long rest after this many saved frames, counted across runs; 0 is never. */
  readonly cooldownEvery: number;
  readonly cooldownMinutes: number;
  /** How many 429 answers in a row are waited out before stopping. */
  readonly max429: number;
}

export const DEFAULT_PACE: Pace = {
  pauseSeconds: 3,
  jitterSeconds: 2,
  cooldownEvery: 800,
  cooldownMinutes: 35,
  max429: 6,
};

export type StopCode =
  | "DOWNLOAD_AUTH_REQUIRED"
  | "DOWNLOAD_CAPTCHA"
  | "DOWNLOAD_NOT_FOUND"
  | "DOWNLOAD_RATE_LIMITED"
  | "DOWNLOAD_FAILED";

export class DownloadStopped extends Error {
  readonly code: StopCode;

  constructor(code: StopCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface DownloadOptions {
  /** First and last position in the group, counted from 1. */
  readonly from: number;
  readonly to: number;
  readonly pace: Pace;
}

export interface DownloadResult {
  readonly frames: number;
  readonly saved: number;
}

/** Waits after the first, second, third and every later 429 in a row, in minutes. */
const BACKOFF_429_MINUTES = [30, 45, 60, 90] as const;
/** After a 429 the pauses are this many times longer, for this long. */
const SLOW_FACTOR = 2;
const SLOW_HOURS = 24;
/** A new run waits at least this long after a stop by 429. */
const REST_AFTER_STOP_MINUTES = 30;
const MAX_REFRESHES = 2;
const MAX_FAILURES = 4;

export const frameFile = (frame: Frame): string => `${frame.name.replace(/[^\w.-]/g, "_")}.jpeg`;

/** What an HTTP answer for a frame means. A 403 or a web page is a block or a captcha: stop. */
export function classifyReply(
  status: number,
  contentType: string,
  bytes: Uint8Array,
  retryAfterSeconds: number,
): FrameReply {
  if (status === 401) return { kind: "auth" };
  if (status === 403 || contentType.includes("text/html")) return { kind: "captcha", status };
  if (status === 429) return { kind: "rate-limited", retryAfterSeconds };
  if (status === 404) return { kind: "missing" };
  if (status < 200 || status > 299) return { kind: "failed", reason: `HTTP ${String(status)}` };
  if (!contentType.includes("image/") || bytes.length < 1000) {
    return { kind: "unexpected", reason: `${contentType}, ${String(bytes.length)} bytes` };
  }
  return { kind: "image", bytes };
}

/**
 * Saves the frames of `from`–`to` that are not in the folder yet, so running it again continues an
 * interrupted download. Throws {@link DownloadStopped} when going on would be wrong.
 */
export async function downloadFrames(
  group: ImageGroup,
  folder: ScanFolder,
  options: DownloadOptions,
  clock: Clock,
  log: (line: string) => void,
  memory: PaceMemory = runMemory(),
): Promise<DownloadResult> {
  const { pace } = options;
  const total = group.frames.length;
  const todo = group.frames
    .map((frame, index) => ({ frame, position: index + 1, file: frameFile(frame) }))
    .filter((t) => t.position >= options.from && t.position <= options.to && !folder.has(t.file));
  let saved = 0;
  let limited = 0;

  let state = memory.load();
  const remember = (change: Partial<PaceState>): void => {
    state = { ...state, ...change };
    memory.save(state);
  };
  const restUntil = (minutes: number): number => clock.now() + Math.round(minutes * 60_000);
  /** Waits out the rest in the state. The access header may grow stale in it. */
  const rest = async (): Promise<void> => {
    await clock.sleep(state.restUntil - clock.now());
    try {
      await group.refresh();
    } catch {
      log("could not renew the access header, going on with the old one");
    }
  };

  if (todo.length > 0) {
    if (clock.now() - state.lastSavedAt >= pace.cooldownMinutes * 60_000) remember({ saved: 0 });
    if (state.restUntil > clock.now()) {
      const minutes = (state.restUntil - clock.now()) / 60_000;
      log(`an earlier download asked for a rest: waiting ${minutes.toFixed(1)} min`);
      await rest();
    }
  }

  for (const { frame, position, file } of todo) {
    const at = `${String(position)}/${String(total)}`;
    const stop = (code: StopCode, detail: string): DownloadStopped =>
      new DownloadStopped(code, `stopped at ${at}: ${code} (${detail})`);
    let refreshes = 0;
    let failures = 0;
    for (;;) {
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
        await clock.sleep(failures * 10_000);
      } else {
        limited += 1;
        const slowUntil = clock.now() + SLOW_HOURS * 3_600_000;
        const asked = reply.retryAfterSeconds / 60;
        if (limited > pace.max429) {
          const minutes = Math.max(REST_AFTER_STOP_MINUTES, asked);
          remember({ saved: 0, restUntil: restUntil(minutes), slowUntil });
          throw stop("DOWNLOAD_RATE_LIMITED", `HTTP 429 x${String(limited)}`);
        }
        const base = BACKOFF_429_MINUTES[Math.min(limited, BACKOFF_429_MINUTES.length) - 1] ?? 90;
        const minutes = Math.max(base + clock.random() * 5, asked);
        log(
          `HTTP 429 #${String(limited)}/${String(pace.max429)} at ${at}: ` +
            `waiting ${minutes.toFixed(1)} min`,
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
      ...(tired && { restUntil: restUntil(pace.cooldownMinutes) }),
    });
    log(`saved ${at} (+${String(saved)}/${String(todo.length)})`);
    // The rest after the last frame is left in the memory for the next run.
    if (saved === todo.length) break;
    if (tired) {
      log(`pause of ${String(pace.cooldownMinutes)} min after ${String(count)} frames`);
      await rest();
    } else {
      const factor = state.slowUntil > clock.now() ? SLOW_FACTOR : 1;
      const seconds = pace.pauseSeconds + clock.random() * pace.jitterSeconds;
      await clock.sleep(Math.round(seconds * factor * 1000));
    }
  }
  return { frames: total, saved };
}
