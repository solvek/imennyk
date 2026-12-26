// The WebAssembly kernel of `correlate1d` gives the numbers of the scalar loop to the last bit: the
// markup of a scan must not depend on how fast it was made.
import { describe, expect, it } from "vitest";
import {
  type EdgeMode,
  type Plane,
  correlate1d,
  gaussianWeights,
  plane,
} from "../../src/markup/raster.ts";

/** A map of values 0–1 that look random but are the same on every run. */
function noise(width: number, height: number): Plane {
  let state = 12345;
  return plane(
    width,
    height,
    Float32Array.from({ length: width * height }, () => {
      state = (Math.imul(state, 1103515245) + 12345) >>> 0;
      return state / 2 ** 32;
    }),
  );
}

/** The correlation written out tap by tap, pairs added up in the order of scipy's loops. */
function scalar(src: Plane, weights: Float64Array, axis: 0 | 1, mode: EdgeMode): Float32Array {
  const { width, height, data } = src;
  const r = (weights.length - 1) / 2;
  const sign = weights[0] === weights[2 * r] ? 1 : -1;
  const n = axis === 0 ? height : width;
  const mirror = (i: number): number => {
    const k = ((i % (2 * n)) + 2 * n) % (2 * n);
    return k < n ? k : 2 * n - 1 - k;
  };
  return Float32Array.from({ length: width * height }, (_, index) => {
    const x = index % width;
    const y = (index - x) / width;
    const at = (t: number): number => {
      const i = (axis === 0 ? y : x) + t;
      if (mode === "constant" && (i < 0 || i >= n)) return 0;
      const k = mode === "constant" ? i : mirror(i);
      return data[axis === 0 ? k * width + x : y * width + k] ?? 0;
    };
    let s = (weights[r] ?? 0) * at(0);
    for (let t = 1; t <= r; t++) {
      const w = weights[r + t] ?? 0;
      if (axis === 0) {
        s += w * at(t);
        s += sign * w * at(-t);
      } else s += w * (at(t) + sign * at(-t));
    }
    return s;
  });
}

describe("correlate1d in WebAssembly", () => {
  // Widths around the block of 8 pixels, and maps smaller than the kernel.
  const sizes = [
    [1, 1],
    [7, 5],
    [8, 30],
    [9, 64],
    [131, 77],
  ] as const;
  for (const order of [0, 1] as const)
    for (const axis of [0, 1] as const)
      for (const mode of ["constant", "reflect"] as const)
        it(`equals the scalar loop: order ${String(order)}, axis ${String(axis)}, ${mode}`, () => {
          for (const [width, height] of sizes)
            for (const sigma of [0.5, 1 / Math.SQRT2, 9 / Math.SQRT2]) {
              const src = noise(width, height);
              const weights = gaussianWeights(sigma, order, 8);
              const out = correlate1d(src, weights, axis, mode).data;
              const expected = scalar(src, weights, axis, mode);
              expect(out.findIndex((v, i) => v !== expected[i])).toBe(-1);
            }
        });

  it("writes into the map it is given, the source itself too", () => {
    const weights = gaussianWeights(2, 1, 8);
    for (const axis of [0, 1] as const) {
      const src = noise(37, 41);
      const expected = scalar(src, weights, axis, "constant");
      expect(correlate1d(src, weights, axis, "constant", src)).toBe(src);
      expect(src.data).toEqual(expected);
    }
    expect(() => correlate1d(noise(4, 4), weights, 0, "constant", plane(4, 5))).toThrow(
      /same size/u,
    );
  });
});
