import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseGroup, runDownload } from "../../../src/familysearch/download/command.ts";
import {
  classifyReply,
  DEFAULT_PACE,
  downloadFrames,
  type FrameReply,
  type ImageGroup,
  type Pace,
  type ScanFolder,
} from "../../../src/familysearch/download/download.ts";
import { localFolder, paceFile } from "../../../src/familysearch/download/folder.ts";
import { FRESH_PACE, runMemory } from "../../../src/familysearch/download/pace.ts";

const JPEG = new Uint8Array(2000);
const IMAGE: FrameReply = { kind: "image", bytes: JPEG };

/** A group of `count` fictional frames that answers from `replies`, then with images. */
function group(count: number, replies: FrameReply[] = []) {
  const calls = { fetched: [] as string[], refreshed: 0 };
  const images: ImageGroup = {
    frames: Array.from({ length: count }, (_, i) => ({
      name: `100000001_0000${String(i + 1)}`,
      url: `https://example.invalid/${String(i + 1)}`,
    })),
    fetch: (frame) => {
      calls.fetched.push(frame.name);
      return Promise.resolve(replies.shift() ?? IMAGE);
    },
    refresh: () => {
      calls.refreshed += 1;
      return Promise.resolve();
    },
  };
  return { images, calls };
}

function memory(present: string[] = []) {
  const saved: string[] = [];
  const folder: ScanFolder = {
    has: (file) => present.includes(file),
    save: (file) => {
      saved.push(file);
    },
  };
  return { folder, saved };
}

/** The fake clock starts here and moves only by sleeping. */
const START = Date.UTC(2026, 11, 1);
const MINUTE = 60_000;

function clock() {
  const slept: number[] = [];
  let now = START;
  return {
    slept,
    clock: {
      now: () => now,
      sleep: (ms: number) => {
        slept.push(ms);
        now += ms;
        return Promise.resolve();
      },
      random: () => 0,
    },
  };
}

const run = (
  images: ImageGroup,
  folder: ScanFolder,
  c: ReturnType<typeof clock>,
  pace: Partial<Pace> = {},
  range = { from: 1, to: 100 },
  pacing = runMemory(),
) =>
  downloadFrames(
    images,
    folder,
    { ...range, pace: { ...DEFAULT_PACE, ...pace } },
    c.clock,
    () => undefined,
    pacing,
  );

describe("download of an image group", () => {
  it("saves the frames that are missing, with a pause between them", async () => {
    const { images, calls } = group(4);
    const { folder, saved } = memory(["100000001_00002.jpeg"]);
    const c = clock();
    await expect(run(images, folder, c, {}, { from: 1, to: 3 })).resolves.toEqual({
      frames: 4,
      saved: 2,
    });
    expect(calls.fetched).toEqual(["100000001_00001", "100000001_00003"]);
    expect(saved).toEqual(["100000001_00001.jpeg", "100000001_00003.jpeg"]);
    expect(c.slept).toEqual([3000]);
  });

  it("pauses longer after every N frames", async () => {
    const { images } = group(3);
    const c = clock();
    await run(images, memory().folder, c, { cooldownEvery: 2 });
    expect(c.slept).toEqual([3000, 35 * 60_000]);
  });

  it("waits 30 and 45 minutes after two 429 in a row, then goes on", async () => {
    const limited: FrameReply = { kind: "rate-limited", retryAfterSeconds: 0 };
    const { images, calls } = group(1, [limited, limited]);
    const c = clock();
    await expect(run(images, memory().folder, c)).resolves.toMatchObject({ saved: 1 });
    expect(c.slept).toEqual([30 * 60_000, 45 * 60_000]);
    expect(calls.refreshed).toBe(2);
  });

  it("doubles the pauses after a 429", async () => {
    const limited: FrameReply = { kind: "rate-limited", retryAfterSeconds: 0 };
    const { images } = group(3, [IMAGE, limited]);
    const c = clock();
    await run(images, memory().folder, c);
    expect(c.slept).toEqual([3000, 30 * MINUTE, 6000]);
  });

  it("counts the frames of several groups together and leaves the rest to the next one", async () => {
    const pacing = runMemory();
    const c = clock();
    const pace = { cooldownEvery: 3 };
    const range = { from: 1, to: 100 };
    await run(group(2).images, memory().folder, c, pace, range, pacing);
    await run(group(1).images, memory().folder, c, pace, range, pacing);
    expect(c.slept).toEqual([3000]);
    await run(group(1).images, memory().folder, c, pace, range, pacing);
    expect(c.slept).toEqual([3000, 35 * MINUTE]);
  });

  it("does not wait for a group that is already complete", async () => {
    const c = clock();
    const pacing = runMemory({ ...FRESH_PACE, restUntil: START + MINUTE });
    const { folder } = memory(["100000001_00001.jpeg"]);
    await run(group(1).images, folder, c, {}, { from: 1, to: 100 }, pacing);
    expect(c.slept).toEqual([]);
  });

  it("counts from zero when nothing was downloaded for as long as a rest", async () => {
    const c = clock();
    const pacing = runMemory({ ...FRESH_PACE, saved: 2, lastSavedAt: START - 35 * MINUTE });
    await run(group(2).images, memory().folder, c, { cooldownEvery: 3 }, undefined, pacing);
    expect(c.slept).toEqual([3000]);
    expect(pacing.load().saved).toBe(2);
  });

  it("after a stop by 429 the next run waits and goes slower", async () => {
    const limited: FrameReply = { kind: "rate-limited", retryAfterSeconds: 0 };
    const pacing = runMemory();
    const c = clock();
    const range = { from: 1, to: 100 };
    await expect(
      run(group(1, [limited]).images, memory().folder, c, { max429: 0 }, range, pacing),
    ).rejects.toMatchObject({ code: "DOWNLOAD_RATE_LIMITED" });
    await run(group(2).images, memory().folder, c, {}, range, pacing);
    expect(c.slept).toEqual([30 * MINUTE, 6000]);
  });

  it("keeps the longer wait the site asks for, and stops after too many 429", async () => {
    const limited: FrameReply = { kind: "rate-limited", retryAfterSeconds: 7200 };
    const { images } = group(1, [limited, limited]);
    const c = clock();
    await expect(run(images, memory().folder, c, { max429: 1 })).rejects.toMatchObject({
      code: "DOWNLOAD_RATE_LIMITED",
    });
    expect(c.slept).toEqual([7_200_000]);
  });

  it.each<[FrameReply, string]>([
    [{ kind: "captcha", status: 403 }, "DOWNLOAD_CAPTCHA"],
    [{ kind: "missing" }, "DOWNLOAD_NOT_FOUND"],
    [{ kind: "unexpected", reason: "empty" }, "DOWNLOAD_FAILED"],
  ])("stops at once on %o", async (reply, code) => {
    const { images, calls } = group(2, [reply]);
    await expect(run(images, memory().folder, clock())).rejects.toMatchObject({ code });
    expect(calls.fetched).toHaveLength(1);
  });

  it("renews the access header twice, then asks to sign in", async () => {
    const auth: FrameReply = { kind: "auth" };
    const { images, calls } = group(1, [auth, auth, auth]);
    await expect(run(images, memory().folder, clock())).rejects.toMatchObject({
      code: "DOWNLOAD_AUTH_REQUIRED",
    });
    expect(calls.refreshed).toBe(2);
  });

  it("retries a network failure three times", async () => {
    const failed: FrameReply = { kind: "failed", reason: "network error" };
    const { images } = group(1, [failed, failed, failed, failed]);
    const c = clock();
    await expect(run(images, memory().folder, c)).rejects.toMatchObject({
      code: "DOWNLOAD_FAILED",
    });
    expect(c.slept).toEqual([10_000, 20_000, 30_000]);
  });
});

describe("an answer for a frame", () => {
  it.each<[number, string, number, string]>([
    [200, "image/jpeg", 2000, "image"],
    [200, "image/jpeg", 10, "unexpected"],
    [200, "text/html", 2000, "captcha"],
    [401, "", 0, "auth"],
    [403, "", 0, "captcha"],
    [404, "", 0, "missing"],
    [429, "", 0, "rate-limited"],
    [500, "", 0, "failed"],
  ])("HTTP %i %s of %i bytes is %s", (status, type, size, kind) => {
    expect(classifyReply(status, type, new Uint8Array(size), 0).kind).toBe(kind);
  });
});

describe("familysearch-download", () => {
  it("takes a group number or a film link", () => {
    expect(parseGroup("1234567")).toBe("001234567");
    expect(parseGroup("https://www.familysearch.org/uk/search/film/100000001?i=0")).toBe(
      "100000001",
    );
    expect(parseGroup("https://example.invalid/search/film/100000001")).toBeUndefined();
    expect(parseGroup("abc")).toBeUndefined();
  });

  it("saves the group into the folder and prints one JSON object", async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-download-"));
    writeFileSync(join(dir, "100000001_00001.jpeg"), JPEG);
    const out: string[] = [];
    const file = join(mkdtempSync(join(tmpdir(), "imennyk-pace-")), "state", "pace.json");
    const pace = ["--pace-file", file];
    const code = await runDownload(["download", "100000001", "--out", dir, "--json", ...pace], {
      cwd: dir,
      stdout: (t) => out.push(t),
      stderr: () => undefined,
      now: () => new Date("2026-12-01T00:00:00Z"),
      clock: clock().clock,
      openGroup: () => Promise.resolve(group(2).images),
      openFolder: localFolder,
      openPace: paceFile,
    });
    expect(code).toBe(0);
    expect(JSON.parse(out.join(""))).toEqual({
      group: "100000001",
      frames: 2,
      saved: 1,
      out: dir,
    });
    expect(readdirSync(dir).toSorted()).toEqual(["100000001_00001.jpeg", "100000001_00002.jpeg"]);
    expect(readFileSync(join(dir, "100000001_00002.jpeg"))).toHaveLength(JPEG.length);
    expect(paceFile(file).load()).toEqual({ ...FRESH_PACE, saved: 1, lastSavedAt: START });
  });
});
