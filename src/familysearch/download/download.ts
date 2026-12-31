// Downloads the frames of one FamilySearch image group, slowly: one frame at a time with a long
// random pause, and longer and longer waits when the site answers 429. The site, the disk and the
// clock come from outside, so the pace and the stop rules are tested without any of them.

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
  readonly sleep: (ms: number) => Promise<void>;
  /** A number in [0, 1). */
  readonly random: () => number;
}

export interface Pace {
  readonly pauseSeconds: number;
  readonly jitterSeconds: number;
  /** A long pause after this many saved frames; 0 is never. */
  readonly cooldownEvery: number;
  readonly cooldownMinutes: number;
  /** How many 429 answers in a row are waited out before stopping. */
  readonly max429: number;
}

export const DEFAULT_PACE: Pace = {
  pauseSeconds: 180,
  jitterSeconds: 60,
  cooldownEvery: 0,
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
): Promise<DownloadResult> {
  const { pace } = options;
  const total = group.frames.length;
  const todo = group.frames
    .map((frame, index) => ({ frame, position: index + 1, file: frameFile(frame) }))
    .filter((t) => t.position >= options.from && t.position <= options.to && !folder.has(t.file));
  let saved = 0;
  let limited = 0;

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
        if (limited > pace.max429) {
          throw stop("DOWNLOAD_RATE_LIMITED", `HTTP 429 x${String(limited)}`);
        }
        const base = BACKOFF_429_MINUTES[Math.min(limited, BACKOFF_429_MINUTES.length) - 1] ?? 90;
        const minutes = Math.max(base + clock.random() * 5, reply.retryAfterSeconds / 60);
        log(
          `HTTP 429 #${String(limited)}/${String(pace.max429)} at ${at}: ` +
            `waiting ${minutes.toFixed(1)} min`,
        );
        await clock.sleep(Math.round(minutes * 60_000));
        // The header may have grown stale in a long wait; if it cannot be renewed, try the old one.
        try {
          await group.refresh();
        } catch {
          log("could not renew the access header, going on with the old one");
        }
      }
    }
    saved += 1;
    log(`saved ${at} (+${String(saved)}/${String(todo.length)})`);
    if (saved === todo.length) break;
    if (pace.cooldownEvery > 0 && saved % pace.cooldownEvery === 0) {
      log(`pause of ${String(pace.cooldownMinutes)} min after ${String(saved)} frames`);
      await clock.sleep(pace.cooldownMinutes * 60_000);
    } else {
      await clock.sleep(
        pace.pauseSeconds * 1000 + Math.round(clock.random() * pace.jitterSeconds * 1000),
      );
    }
  }
  return { frames: total, saved };
}
