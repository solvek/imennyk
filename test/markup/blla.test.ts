// The blla segmenter on a fictional page with a stand-in network: lines in reading order, polygons
// around their text, the same segments on every run, the weights in the tool's name, pale ink
// found once the contrast is equalized.
import { describe, expect, it } from "vitest";
import { bllaTool, createBllaSegmenter } from "../../src/markup/blla.ts";
import { partialOrder, topsort } from "../../src/markup/kraken/order.ts";
import { FINGERPRINT, PAGE_LINES, fakeNet, fakePage, palePage } from "./fixtures.ts";

const H = 300;
/** Several segmenter runs per test; the machine may be busy with other test runs. */
const SLOW = { timeout: 30_000 };
const first = createBllaSegmenter(fakeNet(), FINGERPRINT, { inputHeight: H }).segment(fakePage());

describe("blla segmenter", () => {
  it(
    "finds the three lines of the page top to bottom, each polygon around its own line",
    SLOW,
    async () => {
      const result = await first;
      expect(result.segments.map((s) => [s.kind, s.parentKey, s.ord])).toEqual([
        ["line", null, 1],
        ["line", null, 2],
        ["line", null, 3],
      ]);
      result.segments.forEach((s, i) => {
        const line = PAGE_LINES[i];
        if (line === undefined) throw new Error("no line");
        const ys = s.polygon.map((p) => p.y * 800);
        const xs = s.polygon.map((p) => p.x * 600);
        // Around the ink of its line …
        expect(Math.min(...ys)).toBeLessThanOrEqual(line.y0);
        expect(Math.max(...ys)).toBeGreaterThanOrEqual(line.y1 - 4);
        expect(Math.min(...xs)).toBeLessThanOrEqual(line.x0 + 4);
        expect(Math.max(...xs)).toBeGreaterThanOrEqual(line.x1 - 16);
        // … and nowhere near the next one (lines are 200 px apart).
        expect(Math.min(...ys)).toBeGreaterThan(line.y0 - 100);
        expect(Math.max(...ys)).toBeLessThan(line.y1 + 100);
        for (const p of s.polygon) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(1);
          expect(Math.round(p.y * 1e6) / 1e6).toBe(p.y);
        }
        expect(s.baseline?.length).toBeGreaterThanOrEqual(2);
      });
    },
  );

  it("gives the same segments for the same page and tool", SLOW, async () => {
    const a = await first;
    const b = await createBllaSegmenter(fakeNet(), FINGERPRINT, { inputHeight: H }).segment(
      fakePage(),
    );
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });

  it("names the implementation, the weights and the switched-off equalization in the tool", () => {
    expect(bllaTool(FINGERPRINT)).toBe("imennyk-blla 1.1 sha256:c0ffee00c0ff");
    expect(bllaTool("ab".repeat(32))).not.toBe(bllaTool(FINGERPRINT));
    expect(bllaTool(FINGERPRINT, { inputHeight: 400 })).toBe(
      "imennyk-blla 1.1 sha256:c0ffee00c0ff h400",
    );
    expect(bllaTool(FINGERPRINT, { equalize: false })).toBe(
      "imennyk-blla 1.1 sha256:c0ffee00c0ff noeq",
    );
    expect(bllaTool(FINGERPRINT, { inputHeight: 400, equalize: false })).toBe(
      "imennyk-blla 1.1 sha256:c0ffee00c0ff h400 noeq",
    );
    expect(createBllaSegmenter(fakeNet(), FINGERPRINT, { equalize: false }).tool).toBe(
      "imennyk-blla 1.1 sha256:c0ffee00c0ff noeq",
    );
    expect(() => bllaTool("not hex")).toThrow(/sha256/);
  });

  it("finds the lines of pale ink only with the contrast equalized", SLOW, async () => {
    const on = await createBllaSegmenter(fakeNet(), FINGERPRINT, { inputHeight: H }).segment(
      palePage(),
    );
    const off = await createBllaSegmenter(fakeNet(), FINGERPRINT, {
      inputHeight: H,
      equalize: false,
    }).segment(palePage());
    expect(on.segments.map((s) => [s.kind, s.ord])).toEqual([
      ["line", 1],
      ["line", 2],
      ["line", 3],
    ]);
    expect(off.segments.length).toBeLessThan(3);
  });

  it("finds the same lines of dark ink with and without equalization", SLOW, async () => {
    const off = await createBllaSegmenter(fakeNet(), FINGERPRINT, {
      inputHeight: H,
      equalize: false,
    }).segment(fakePage());
    const on = await first;
    // Each segment around the same line of the page, in the same order.
    const lines = (r: typeof on): number[] =>
      r.segments.map((s) => {
        const ys = s.polygon.map((p) => p.y * 800);
        const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
        return PAGE_LINES.findIndex((l) => mid > l.y0 - 50 && mid < l.y1 + 50);
      });
    expect(lines(on)).toEqual([0, 1, 2]);
    expect(lines(off)).toEqual([0, 1, 2]);
    expect(on.segments).toHaveLength(3);
  });

  it("finds nothing on an empty page", SLOW, async () => {
    const result = await createBllaSegmenter(fakeNet(), FINGERPRINT, { inputHeight: H }).segment(
      fakePage(600, 800, []),
    );
    expect(result.segments).toEqual([]);
  });

  it("refuses a network that answers with too few channels", SLOW, async () => {
    const seg = createBllaSegmenter(
      () => Promise.resolve({ data: new Float32Array(4), channels: 1, height: 2, width: 2 }),
      FINGERPRINT,
      { inputHeight: H },
    );
    await expect(seg.segment(fakePage())).rejects.toThrow(/4 channels/);
  });

  it("refuses pixels that do not match the size", async () => {
    const seg = createBllaSegmenter(fakeNet(), FINGERPRINT, { inputHeight: H });
    await expect(
      seg.segment({ width: 10, height: 10, channels: 3, data: new Uint8Array(5) }),
    ).rejects.toThrow(/bytes/);
  });
});

describe("reading order (Kraken's)", () => {
  it("reads a column to the end before the next column", () => {
    // Two columns of two lines: left column lines 0 and 2, right column lines 1 and 3.
    const boxes = [
      { y0: 10, y1: 12, x0: 0, x1: 40 },
      { y0: 10, y1: 12, x0: 60, x1: 100 },
      { y0: 30, y1: 32, x0: 0, x1: 40 },
      { y0: 30, y1: 32, x0: 60, x1: 100 },
    ];
    expect(topsort(partialOrder(boxes), 4)).toEqual([0, 2, 1, 3]);
  });

  it("puts a line spanning both columns before the columns below it", () => {
    const boxes = [
      { y0: 30, y1: 32, x0: 0, x1: 40 },
      { y0: 30, y1: 32, x0: 60, x1: 100 },
      { y0: 5, y1: 7, x0: 0, x1: 100 },
    ];
    expect(topsort(partialOrder(boxes), 3)).toEqual([2, 0, 1]);
  });
});
