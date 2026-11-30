// The shared normalization keeps the rules of bank v19 (contract, section 2) for every segmenter.
import { describe, expect, it } from "vitest";
import { finalize, millionths, type RawSegment } from "../../src/markup/segmenter.ts";

const square = (x0: number, y0: number, x1: number, y1: number): RawSegment["polygon"] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

describe("finalize", () => {
  it("rounds to six decimals and clamps to 0–1", () => {
    const [s] = finalize([
      { key: "a", kind: "line", parentKey: null, polygon: square(-0.1, 0.12345678, 1.3, 0.5) },
    ]);
    expect(s?.polygon).toEqual(square(0, 0.123457, 1, 0.5));
  });

  it("numbers ord from 1 per parent group in the order given", () => {
    const out = finalize([
      { key: "r1", kind: "record", parentKey: null, polygon: square(0.1, 0.1, 0.9, 0.3) },
      { key: "l1", kind: "line", parentKey: "r1", polygon: square(0.1, 0.1, 0.9, 0.2) },
      { key: "r2", kind: "record", parentKey: null, polygon: square(0.1, 0.4, 0.9, 0.6) },
      { key: "l2", kind: "line", parentKey: "r1", polygon: square(0.1, 0.2, 0.9, 0.3) },
      { key: "l3", kind: "line", parentKey: "r2", polygon: square(0.1, 0.4, 0.9, 0.5) },
    ]);
    expect(out.map((s) => [s.key, s.ord])).toEqual([
      ["r1", 1],
      ["l1", 1],
      ["r2", 2],
      ["l2", 2],
      ["l3", 1],
    ]);
  });

  it("clips a child into the frame of its parent", () => {
    const out = finalize([
      { key: "r", kind: "record", parentKey: null, polygon: square(0.1, 0.2, 0.9, 0.3) },
      { key: "l", kind: "line", parentKey: "r", polygon: square(0.05, 0.25, 0.95, 0.31) },
    ]);
    expect(out[1]?.polygon).toEqual(square(0.1, 0.25, 0.9, 0.3));
  });

  it("drops degenerate contours, repeated points and the children of a dropped parent", () => {
    const out = finalize([
      { key: "flat", kind: "record", parentKey: null, polygon: square(0.1, 0.2, 0.9, 0.2) },
      { key: "child", kind: "line", parentKey: "flat", polygon: square(0.1, 0.2, 0.9, 0.3) },
      {
        key: "dup",
        kind: "line",
        parentKey: null,
        polygon: [
          { x: 0.1, y: 0.1 },
          { x: 0.1, y: 0.1 },
          { x: 0.2, y: 0.2 },
          { x: 0.1, y: 0.1 },
        ],
      },
      { key: "ok", kind: "line", parentKey: null, polygon: square(0.1, 0.5, 0.2, 0.6) },
    ]);
    expect(out.map((s) => [s.key, s.ord])).toEqual([["ok", 1]]);
  });

  it("refuses a key used twice", () => {
    expect(() =>
      finalize([
        { key: "a", kind: "line", parentKey: null, polygon: square(0.1, 0.1, 0.2, 0.2) },
        { key: "a", kind: "line", parentKey: null, polygon: square(0.3, 0.1, 0.4, 0.2) },
      ]),
    ).toThrow(/duplicate/);
  });

  it("refuses a coordinate that is not a number", () => {
    expect(() => millionths(Number.NaN)).toThrow(/number/);
  });
});
