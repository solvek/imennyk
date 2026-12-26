// Baselines and text regions from the heatmaps of the blla network.
//
// Ported from Kraken 7.2 (`kraken/lib/segmentation.py`: `_sato`, `vectorize_lines`,
// `_extend_boundaries`, `vectorize_regions`), Copyright 2019 Benjamin Kiessling, Apache License 2.0
// (see NOTICE). Exact where the arithmetic allows it; the skeleton (Zhang–Suen), the paths between
// skeleton end points (breadth-first over the skeleton) and the extension to the blob boundary
// (a walk along the end segment) are approximations, described in docs/markup.md.
import {
  type Mask,
  type Plane,
  type Px,
  approximatePolyline,
  components,
  correlate1d,
  gaussianWeights,
  maximumAt,
  plane,
  polylineLength,
  skeletonize,
} from "../raster.ts";

/** Kraken's ridge filter: the Sato tubeness over sigmas 1, 3, 5, 7, 9 with truncation at 8 std. */
export function sato(map: Plane): Plane {
  const { width, height } = map;
  const neg = plane(
    width,
    height,
    map.data.map((v) => -v),
  );
  const out = new Float32Array(width * height);
  // The maps of a scale are written over at the next one: a spread has some 8 million pixels.
  const [gr, gc, rr, rc, cc] = [0, 1, 2, 3, 4].map(() => plane(width, height));
  if (!gr || !gc || !rr || !rc || !cc) throw new Error("the ridge filter needs five maps");
  for (let sigma = 1; sigma < 10; sigma += 2) {
    const sd = sigma / Math.SQRT2;
    const g = gaussianWeights(sd, 0, 8);
    const d = gaussianWeights(sd, 1, 8);
    // gaussian_filter(t, sd, order=(a, b)): along y with order a, then along x with order b.
    const gauss = (t: Plane, a: Float64Array, b: Float64Array, into: Plane): Float32Array =>
      correlate1d(correlate1d(t, a, 0, "constant", into), b, 1, "constant", into).data;
    gauss(neg, d, g, gr);
    gauss(neg, g, d, gc);
    const hrr = gauss(gr, d, g, rr);
    const hrc = gauss(gr, g, d, rc);
    const hcc = gauss(gc, g, d, cc);
    const s2 = sigma * sigma;
    for (let i = 0; i < width * height; i++) {
      const yy = hrr[i] ?? 0;
      const xx = hcc[i] ?? 0;
      const xy = hrc[i] ?? 0;
      const half = (yy - xx) / 2;
      const largest = (yy + xx) / 2 + Math.sqrt(xy * xy + half * half);
      const v = s2 * Math.max(0, largest);
      if (v > (out[i] ?? 0)) out[i] = v;
    }
  }
  return { width, height, data: out };
}

/** End points of a skeleton (a set pixel with exactly one set neighbour), in row-major order. */
function endPoints(skel: Mask): number[] {
  const { width: w, height: h, data } = skel;
  const out: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[y * w + x] !== 1) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && data[yy * w + xx] === 1) n++;
        }
      }
      if (n === 1) out.push(y * w + x);
    }
  }
  return out;
}

const MAX_ENDPOINTS = 400;
const MAX_ENDPOINTS_PER_CC = 10;

/** Kraken's guard against noisy skeletons: components with many end points are dropped. */
function filterEndPoints(ends: number[], skel: Mask): number[] {
  if (ends.length <= MAX_ENDPOINTS) return ends;
  const { labels, comps } = components(skel);
  const perCc = new Map<number, number>();
  for (const k of ends) {
    const l = labels[k] ?? 0;
    perCc.set(l, (perCc.get(l) ?? 0) + 1);
  }
  let valid = new Set([...perCc].filter(([, n]) => n <= MAX_ENDPOINTS_PER_CC).map(([l]) => l));
  const remaining = [...valid].reduce((s, l) => s + (perCc.get(l) ?? 0), 0);
  if (remaining > MAX_ENDPOINTS) {
    const sorted = [...valid].sort(
      (a, b) => (comps[b - 1]?.area ?? 0) - (comps[a - 1]?.area ?? 0) || a - b,
    );
    const budget = new Set<number>();
    let used = 0;
    for (const l of sorted) {
      const n = perCc.get(l) ?? 0;
      if (used + n > MAX_ENDPOINTS) break;
      budget.add(l);
      used += n;
    }
    valid = budget;
  }
  return ends.filter((k) => valid.has(labels[k] ?? 0));
}

/**
 * Paths between end points along the skeleton: every end point grows over the skeleton at once,
 * and where the areas of two end points touch, the path from one through the contact to the other
 * is a line (skimage `MCP_Connect` with zero cost on the skeleton, as Kraken's `LineMCP`).
 */
function skeletonPaths(skel: Mask, ends: readonly number[]): Px[][] {
  const { width: w, height: h, data } = skel;
  const owner = new Int32Array(w * h).fill(-1);
  const parent = new Int32Array(w * h).fill(-1);
  const queue: number[] = [];
  ends.forEach((k, i) => {
    owner[k] = i;
    queue.push(k);
  });
  const contacts = new Map<string, readonly [number, number]>();
  // The queue grows while it is walked: an array iterator sees the new entries.
  for (const k of queue) {
    const x = k % w;
    const y = (k - x) / w;
    const mine = owner[k] ?? -1;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const kk = yy * w + xx;
        if (data[kk] !== 1) continue;
        const theirs = owner[kk] ?? -1;
        if (theirs === -1) {
          owner[kk] = mine;
          parent[kk] = k;
          queue.push(kk);
        } else if (theirs !== mine) {
          const key = `${String(Math.min(mine, theirs))},${String(Math.max(mine, theirs))}`;
          if (!contacts.has(key)) contacts.set(key, [k, kk]);
        }
      }
    }
  }
  const trace = (k: number): Px[] => {
    const out: Px[] = [];
    for (let c = k; c !== -1; c = parent[c] ?? -1) out.push({ x: c % w, y: Math.floor(c / w) });
    return out.reverse();
  };
  return [...contacts.values()].map(([a, b]) => [...trace(a), ...trace(b).reverse()]);
}

/** Moves the ends of a baseline outward along its end segments to the edge of its blob. */
function extendToBlob(
  line: Px[],
  labels: Int32Array,
  areas: readonly number[],
  w: number,
  h: number,
): Px[] {
  const first = line[0];
  const second = line[1];
  if (first === undefined || second === undefined) return line;
  const label = labels[first.y * w + first.x] ?? 0;
  if (label === 0 || (areas[label - 1] ?? 0) < 6) return line;
  if (line.some((p) => labels[p.y * w + p.x] !== label)) return line;
  const walk = (from: Px, toward: Px): Px => {
    const dx = from.x - toward.x;
    const dy = from.y - toward.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return from;
    const reach = 10 * len;
    let last = from;
    for (let t = 0.5; t <= reach; t += 0.5) {
      const x = Math.trunc(from.x + (dx / len) * t);
      const y = Math.trunc(from.y + (dy / len) * t);
      if (x < 0 || y < 0 || x >= w || y >= h || labels[y * w + x] !== label) break;
      last = { x, y };
    }
    return last;
  };
  const out = [...line];
  out[0] = walk(first, second);
  const end = line.at(-1);
  const beforeEnd = line.at(-2);
  if (end !== undefined && beforeEnd !== undefined) out[out.length - 1] = walk(end, beforeEnd);
  return out;
}

export interface Heatmaps {
  readonly start: Plane;
  readonly end: Plane;
  readonly baseline: Plane;
}

/** Kraken's `vectorize_lines` for horizontal text: baselines as polylines (x, y) in reading direction. */
export function vectorizeLines(maps: Heatmaps, threshold = 0.17, minLength = 5): Px[][] {
  const { width: w, height: h } = maps.baseline;
  const ridge = sato(maps.baseline);
  const bin: Mask = { width: w, height: h, data: new Uint8Array(w * h) };
  for (let i = 0; i < w * h; i++) bin.data[i] = (ridge.data[i] ?? 0) > threshold ? 1 : 0;
  const skel = skeletonize(bin);
  const ends = filterEndPoints(endPoints(skel), skel);
  if (ends.length < 2) return [];
  const paths = skeletonPaths(skel, ends).map((p) => approximatePolyline(p, 3));
  const blobs = components(bin);
  const areas = blobs.comps.map((c) => c.area);
  const extended = paths.map((p) => extendToBlob(p, blobs.labels, areas, w, h));
  // Kraken filters both marker maps whole (maximum over 20 × 20) and reads them at the line ends.
  const marker = (p: Px): number =>
    maximumAt(maps.start, 20, p.x, p.y) - maximumAt(maps.end, 20, p.x, p.y);
  const out: Px[][] = [];
  for (let line of extended) {
    const l = line[0];
    const r = line.at(-1);
    if (l === undefined || r === undefined) continue;
    const ml = marker(l);
    const mr = marker(r);
    if (ml > 0.2 && mr < -0.2) {
      // already from start to end
    } else if (ml < -0.2 && mr > 0.2) {
      line = [...line].reverse();
    } else if (l.x > r.x) {
      // Not sure of the markers: a horizontal line reads left to right.
      line = [...line].reverse();
    }
    if (polylineLength(line) >= minLength) out.push(line);
  }
  return out;
}

/** A text region: a blob of the region map with its frame; `labels` tells which pixels are in it. */
export interface Regions {
  readonly labels: Int32Array;
  readonly width: number;
  readonly frames: readonly {
    readonly id: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }[];
}

/** Kraken's `vectorize_regions`: blobs of the region map above the threshold, in label order. */
export function vectorizeRegions(map: Plane, threshold = 0.5): Regions {
  const { width: w, height: h } = map;
  const bin: Mask = { width: w, height: h, data: new Uint8Array(w * h) };
  for (let i = 0; i < w * h; i++) bin.data[i] = (map.data[i] ?? 0) > threshold ? 1 : 0;
  const { labels, comps } = components(bin);
  // A blob too small to trace a boundary around is no region (Kraken needs > 2 boundary points).
  const frames = comps
    .filter((c) => c.area >= 4)
    .map((c) => ({ id: c.label, x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }));
  return { labels, width: w, frames };
}

/** The point at half the length of a polyline. */
export function midpoint(line: readonly Px[]): Px {
  const half = polylineLength(line) / 2;
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const p = line[i - 1];
    const q = line[i];
    if (p === undefined || q === undefined) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (s + d >= half && d > 0) {
      const t = (half - s) / d;
      return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) };
    }
    s += d;
  }
  return line[0] ?? { x: 0, y: 0 };
}

/** The region whose blob holds the middle of the baseline (Kraken's `is_in_region`), or undefined. */
export function regionOf(line: readonly Px[], regions: Regions): number | undefined {
  const m = midpoint(line);
  const id = regions.labels[Math.round(m.y) * regions.width + Math.round(m.x)] ?? 0;
  return regions.frames.some((f) => f.id === id) ? id : undefined;
}
