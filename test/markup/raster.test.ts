// The raster operations give the numbers of the libraries Kraken calls (Pillow, scipy, skimage).
import { describe, expect, it } from "vitest";
import {
  approximatePolyline,
  components,
  correlate1d,
  gaussianWeights,
  luma,
  maximumFilter,
  plane,
  resizeLanczos,
  skeletonize,
  sobel,
} from "../../src/markup/raster.ts";

describe("Pillow", () => {
  it("keeps a flat image flat and the size right when resizing", () => {
    const src = new Uint8Array(40 * 30 * 3).fill(200);
    const out = resizeLanczos(src, 40, 30, 3, 13, 10);
    expect(out.length).toBe(13 * 10 * 3);
    expect(new Set(out)).toEqual(new Set([200]));
  });

  it("resizes as Pillow's LANCZOS does", () => {
    const src = Uint8Array.from({ length: 40 * 30 * 3 }, (_, i) => i % 251);
    const out = resizeLanczos(src, 40, 30, 3, 13, 10);
    // numpy: Image.fromarray(src.reshape(30, 40, 3)).resize((13, 10), LANCZOS)[::3, ::4, 0]
    const picked = [0, 3, 6, 9].map((y) => [0, 4, 8, 12].map((x) => out[(y * 13 + x) * 3]));
    expect(picked).toEqual([
      [124, 93, 127, 164],
      [136, 180, 80, 122],
      [84, 124, 162, 74],
      [172, 69, 104, 140],
    ]);
  });

  it("returns a copy for the same size", () => {
    const src = new Uint8Array([1, 2, 3, 4]);
    const out = resizeLanczos(src, 2, 2, 1, 2, 2);
    expect([...out]).toEqual([1, 2, 3, 4]);
    expect(out).not.toBe(src);
  });

  it("converts RGB to L with Pillow's weights", () => {
    expect([...luma(new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 10, 20, 30]), 4, 1)]).toEqual([
      76, 150, 29, 18,
    ]);
  });
});

describe("scipy.ndimage", () => {
  it("builds normalized Gaussian weights and an odd derivative", () => {
    const g = gaussianWeights(2, 0, 4);
    expect(g.length).toBe(17);
    expect(g.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
    const d = gaussianWeights(2, 1, 4);
    expect((d[0] ?? 0) + (d[16] ?? 0)).toBeCloseTo(0, 15);
    // Correlation weights: the derivative of a rising ramp is positive.
    const ramp = plane(
      17,
      1,
      Float32Array.from({ length: 17 }, (_, i) => i),
    );
    // scipy.ndimage.gaussian_filter1d(arange(17), 2, order=1, truncate=4)[8]
    expect(correlate1d(ramp, d, 1, "reflect").data[8]).toBeCloseTo(0.9996532513, 6);
  });

  it("pads with zeros or with the mirrored edge", () => {
    const p = plane(3, 1, new Float32Array([1, 2, 3]));
    const w = new Float64Array([1, 0, 0]); // out[i] = in[i − 1]
    expect([...correlate1d(p, w, 1, "constant").data]).toEqual([0, 1, 2]);
    expect([...correlate1d(p, w, 1, "reflect").data]).toEqual([1, 1, 2]);
    const col = plane(1, 3, new Float32Array([1, 2, 3]));
    expect([...correlate1d(col, w, 0, "reflect").data]).toEqual([1, 1, 2]);
  });

  it("takes the maximum over a window of offsets −size/2 … size/2 − 1", () => {
    const p = plane(6, 1, new Float32Array([0, 0, 0, 5, 0, 0]));
    // scipy.ndimage.maximum_filter([0, 0, 0, 5, 0, 0], size=4)
    expect([...maximumFilter(p, 4).data]).toEqual([0, 0, 5, 5, 5, 5]);
  });
});

describe("scikit-image", () => {
  it("gives the Sobel magnitude of a step", () => {
    const g = new Uint8Array(5 * 3);
    for (let y = 0; y < 3; y++) for (let x = 3; x < 5; x++) g[y * 5 + x] = 255;
    const s = sobel(g, 5, 3);
    // skimage.filters.sobel of the same step: 0, 0, 0.707107, 0.707107, 0 on every row.
    expect([...s.data.slice(5, 10)].map((v) => Number(v.toFixed(6)))).toEqual([
      0, 0, 0.707107, 0.707107, 0,
    ]);
  });

  it("labels 8-connected components in row-major order", () => {
    const mask = {
      width: 4,
      height: 3,
      data: new Uint8Array([1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0]),
    };
    const { comps } = components(mask);
    expect(comps.map((c) => [c.label, c.area])).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it("thins a bar to a one-pixel line", () => {
    const w = 30;
    const h = 9;
    const data = new Uint8Array(w * h);
    for (let y = 2; y < 7; y++) for (let x = 3; x < 27; x++) data[y * w + x] = 1;
    const skel = skeletonize({ width: w, height: h, data });
    const rows = new Set<number>();
    let count = 0;
    skel.data.forEach((v, i) => {
      if (v === 1) {
        rows.add(Math.floor(i / w));
        count++;
      }
    });
    expect(rows.size).toBe(1);
    expect(count).toBeGreaterThan(15);
  });

  it("simplifies a polyline within the tolerance", () => {
    const pts = Array.from({ length: 11 }, (_, i) => ({ x: i, y: i === 5 ? 1 : 0 }));
    expect(approximatePolyline(pts, 3)).toEqual([pts[0], pts[10]]);
    expect(approximatePolyline(pts, 0.8)).toEqual([pts[0], pts[5], pts[10]]);
  });
});
