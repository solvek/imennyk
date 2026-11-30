import { describe, expect, it } from "vitest";
import {
  fractionText,
  framePixels,
  layoutOriginOf,
  rectShape,
  toMillionths,
} from "../../src/indexing/markup.ts";

describe("markup coordinates", () => {
  it("rounds a pixel to millionths of the size, half up, with integers", () => {
    expect(toMillionths(1500, 3000)).toBe(500_000);
    expect(toMillionths(1, 3)).toBe(333_333);
    expect(toMillionths(2, 3)).toBe(666_667);
    expect(toMillionths(1, 2_000_000)).toBe(1);
    expect(toMillionths(0, 7)).toBe(0);
    expect(toMillionths(7, 7)).toBe(1_000_000);
    expect(() => toMillionths(1.5, 7)).toThrow();
    expect(() => toMillionths(1, 0)).toThrow();
  });

  it("writes a fraction canonically", () => {
    expect([0, 1_000_000, 100_000, 202_500, 1, 123_457].map(fractionText)).toEqual([
      "0",
      "1",
      "0.1",
      "0.2025",
      "0.000001",
      "0.123457",
    ]);
    expect(() => fractionText(1_000_001)).toThrow();
  });

  it("turns a pixel rectangle into a polygon with its frame", () => {
    expect(rectShape({ x: 300, y: 800, w: 2400, h: 100 }, 3000, 4000)).toEqual({
      polygon: "[[0.1,0.2],[0.9,0.2],[0.9,0.225],[0.1,0.225]]",
      x0: 0.1,
      y0: 0.2,
      x1: 0.9,
      y1: 0.225,
    });
    expect(() => rectShape({ x: 2900, y: 0, w: 200, h: 10 }, 3000, 4000)).toThrow(
      /outside of the scan/,
    );
  });

  it("gives the pixels of a frame back exactly", () => {
    for (const rect of [
      { x: 0, y: 0, w: 1, h: 1 },
      { x: 17, y: 23, w: 4982, h: 2978 },
      { x: 1234, y: 567, w: 891, h: 1011 },
    ]) {
      expect(framePixels(rectShape(rect, 4999, 3001), 4999, 3001)).toEqual(rect);
    }
  });

  it("maps the origin of a rectangle to the origin of its layout", () => {
    expect(layoutOriginOf("crop")).toBe("reading");
    expect(layoutOriginOf("htr_line")).toBe("model");
    expect(layoutOriginOf("manual")).toBe("manual");
  });
});
