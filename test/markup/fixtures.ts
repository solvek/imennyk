// A fictional page and a stand-in for the blla network, for the segmenter tests: no real scan,
// no real weights. The page is paper with dark word blocks on a few text lines; the stand-in reads
// the ink of its input and answers with the four maps blla gives (start, end, baseline, region).
import type { NetOutput, NetRunner } from "../../src/markup/blla.ts";
import type { RasterImage } from "../../src/markup/segmenter.ts";

export interface FakeLine {
  readonly y0: number;
  readonly y1: number;
  readonly x0: number;
  readonly x1: number;
}

/** Three lines of "words" on a 600×800 page, unless other lines are given. */
export const PAGE_LINES: readonly FakeLine[] = [
  { y0: 200, y1: 232, x0: 60, x1: 540 },
  { y0: 400, y1: 432, x0: 60, x1: 500 },
  { y0: 600, y1: 632, x0: 100, x1: 540 },
];

/** A grayscale-looking RGB page: paper 235, ink 30, words 70 px wide with 14 px gaps. */
export function fakePage(
  width = 600,
  height = 800,
  lines: readonly FakeLine[] = PAGE_LINES,
): RasterImage {
  const data = new Uint8Array(width * height * 3).fill(235);
  for (const l of lines) {
    for (let y = l.y0; y < l.y1; y++) {
      for (let x = l.x0; x < l.x1; x++) {
        if ((x - l.x0) % 84 >= 70) continue;
        data.fill(30, (y * width + x) * 3, (y * width + x) * 3 + 3);
      }
    }
  }
  return { width, height, channels: 3, data };
}

/**
 * A pale page: paper 225–245 and strokes of ink 125–145 (6 px of every 8) in a fixed grain, as
 * faded ink on a scan. The stand-in network sees none of it unless the contrast is equalized.
 */
export function palePage(
  width = 600,
  height = 800,
  lines: readonly FakeLine[] = PAGE_LINES,
): RasterImage {
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ink = lines.some(
        (l) =>
          y >= l.y0 &&
          y < l.y1 &&
          x >= l.x0 &&
          x < l.x1 &&
          (x - l.x0) % 84 < 70 &&
          (x - l.x0) % 8 < 6,
      );
      const i = (y * width + x) * 3;
      data.fill((ink ? 125 : 225) + ((x * 7 + y * 13) % 21), i, i + 3);
    }
  }
  return { width, height, channels: 3, data };
}

/** The stand-in network: output at a quarter of the input, logits ±8. */
export function fakeNet(calls?: { count: number }): NetRunner {
  return (input: Float32Array, height: number, width: number): Promise<NetOutput> => {
    if (calls !== undefined) calls.count++;
    const oh = Math.floor(height / 4);
    const ow = Math.floor(width / 4);
    const ink = new Uint8Array(oh * ow);
    for (let oy = 0; oy < oh; oy++) {
      for (let ox = 0; ox < ow; ox++) {
        let s = 0;
        for (let y = oy * 4; y < oy * 4 + 4; y++)
          for (let x = ox * 4; x < ox * 4 + 4; x++) s += input[y * width + x] ?? 0;
        ink[oy * ow + ox] = s / 16 > 0.4 ? 1 : 0;
      }
    }
    // Ink joined across the gaps between words.
    const line = (oy: number, ox: number): boolean => {
      if (oy < 0 || oy >= oh) return false;
      for (let x = Math.max(0, ox - 3); x <= Math.min(ow - 1, ox + 3); x++)
        if (ink[oy * ow + x] === 1) return true;
      return false;
    };
    const data = new Float32Array(4 * oh * ow).fill(-8);
    const set = (c: number, oy: number, ox: number): void => {
      data[c * oh * ow + oy * ow + ox] = 8;
    };
    for (let oy = 0; oy < oh; oy++) {
      for (let ox = 0; ox < ow; ox++) {
        if (!line(oy, ox)) continue;
        if (!line(oy, ox - 1)) set(0, oy, ox);
        if (!line(oy, ox + 1)) set(1, oy, ox);
        if (!line(oy + 1, ox)) set(2, oy, ox);
        for (let dy = -3; dy <= 3; dy++)
          for (let dx = -3; dx <= 3; dx++) {
            const y = oy + dy;
            const x = ox + dx;
            if (y >= 0 && x >= 0 && y < oh && x < ow) set(3, y, x);
          }
      }
    }
    return Promise.resolve({ data, channels: 4, height: oh, width: ow });
  };
}

export const FINGERPRINT = "c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00c0ffee00";
