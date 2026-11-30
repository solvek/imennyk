// The polygon of a text line: a seam of least energy above the baseline and one below it, inside
// the area between the line and its neighbours.
//
// Ported from Kraken 7.2 (`kraken/lib/segmentation.py`: `calculate_polygonal_environment`,
// `_calc_roi`, `_extract_patch`, `_calc_seam`), Copyright 2019 Benjamin Kiessling, Apache License
// 2.0 (see NOTICE). The method and its constants are Kraken's: energy = Sobel smoothed by 0.5 plus
// a bias growing with the distance from the baseline (mean energy / 150 per pixel), the area
// bounded by the neighbouring baselines (1 px away), the region and the page, seams clipped to
// mean ± std, the upper seam started 8 px above the baseline, both seams moved 4 px outward. The
// difference: instead of rotating a patch and intersecting with shapely, the seam is searched in a
// straightened grid — columns along the baseline, rows along its normal (docs/markup.md).
import { type Plane, type Px, approximatePolyline, polylineLength } from "../raster.ts";

const OFFSET = 8;
const BIAS = 150;
const MAX_COLUMNS = 600;
const MASK = 99999;
const SLACK = 2;

/** What stops the area of a line: other baselines (by index) and, when the line is in a region, its edge. */
export interface Obstacles {
  readonly width: number;
  readonly height: number;
  /** Per pixel: index + 1 of a baseline passing within 1 px, or 0. */
  readonly lines: Int32Array;
  /** Per pixel: the region label (0 = none). */
  readonly regions: Int32Array;
}

/** Draws every baseline, 1 px thick on each side, into a map of line indices. */
export function obstacleMap(
  baselines: readonly (readonly Px[])[],
  regionLabels: Int32Array,
  width: number,
  height: number,
): Obstacles {
  const lines = new Int32Array(width * height);
  baselines.forEach((line, index) => {
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1];
      const q = line[i];
      if (p === undefined || q === undefined) continue;
      const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * 2));
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(p.x + ((q.x - p.x) * s) / steps);
        const y = Math.round(p.y + ((q.y - p.y) * s) / steps);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < width && yy < height) lines[yy * width + xx] = index + 1;
          }
        }
      }
    }
  });
  return { width, height, lines, regions: regionLabels };
}

interface Sample {
  readonly x: number;
  readonly y: number;
  /** How far the area reaches along the normal: up (away from the text side's opposite) and down. */
  readonly up: number;
  readonly down: number;
}

/** The length-weighted mean direction of a polyline, unit length. */
function direction(line: readonly Px[]): Px {
  let dx = 0;
  let dy = 0;
  for (let i = 1; i < line.length; i++) {
    const p = line[i - 1];
    const q = line[i];
    if (p === undefined || q === undefined) continue;
    // Kraken weights each segment vector by its own length.
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    dx += (q.x - p.x) * len;
    dy += (q.y - p.y) * len;
  }
  const n = Math.hypot(dx, dy);
  return n === 0 ? { x: 1, y: 0 } : { x: dx / n, y: dy / n };
}

/** Points along a polyline every `step` px, the first and the last point included. */
function resample(line: readonly Px[], step: number): Px[] {
  const total = polylineLength(line);
  const out: Px[] = [];
  const count = Math.max(1, Math.round(total / step));
  let seg = 1;
  let segStart = 0;
  for (let k = 0; k <= count; k++) {
    const t = (total * k) / count;
    while (seg < line.length - 1) {
      const p = line[seg - 1];
      const q = line[seg];
      if (p === undefined || q === undefined) break;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (segStart + d >= t) break;
      segStart += d;
      seg++;
    }
    const p = line[seg - 1];
    const q = line[seg];
    if (p === undefined || q === undefined) break;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    const f = d === 0 ? 0 : Math.min(1, Math.max(0, (t - segStart) / d));
    out.push({ x: p.x + f * (q.x - p.x), y: p.y + f * (q.y - p.y) });
  }
  return out;
}

/** How far a ray goes from (x, y) along (nx, ny) before it meets another line, the region edge or the page edge. */
function reach(
  x: number,
  y: number,
  nx: number,
  ny: number,
  self: number,
  region: number | undefined,
  ob: Obstacles,
): number {
  const { width: w, height: h } = ob;
  let last = 0;
  for (let t = 1; ; t++) {
    const xi = Math.round(x + nx * t);
    const yi = Math.round(y + ny * t);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return last;
    const k = yi * w + xi;
    const other = ob.lines[k] ?? 0;
    if (other !== 0 && other !== self + 1) return last;
    if (region !== undefined && ob.regions[k] !== region) return last;
    last = t;
  }
}

/**
 * The seam of least energy across the columns: rows are distances along `normal` from `start`
 * offsets; cells beyond the area are masked. Returns per column the row (distance) of the seam, or
 * undefined where the seam fell into the masked part.
 */
function seam(
  samples: readonly Sample[],
  normal: Px,
  start: readonly number[],
  limit: readonly number[],
  feats: Plane,
): (number | undefined)[] {
  const cols = samples.length;
  const lo = -SLACK;
  const hi = Math.max(
    lo + 1,
    Math.ceil(Math.max(...limit.map((l, j) => l - (start[j] ?? 0)))) + SLACK,
  );
  const rows = hi - lo + 1;
  const energy = new Float64Array(cols * rows);
  let sum = 0;
  let count = 0;
  for (let j = 0; j < cols; j++) {
    const s = samples[j];
    if (s === undefined) continue;
    const s0 = start[j] ?? 0;
    const lim = (limit[j] ?? 0) - s0 + SLACK;
    for (let r = 0; r < rows; r++) {
      const dist = lo + r;
      if (dist > lim) {
        energy[j * rows + r] = MASK;
        continue;
      }
      const xi = Math.round(s.x + normal.x * (s0 + dist));
      const yi = Math.round(s.y + normal.y * (s0 + dist));
      const v =
        xi < 0 || yi < 0 || xi >= feats.width || yi >= feats.height
          ? MASK
          : (feats.data[yi * feats.width + xi] ?? 0);
      energy[j * rows + r] = v;
      if (v !== MASK) {
        sum += v;
        count++;
      }
    }
  }
  const mean = count === 0 ? 0 : sum / count;
  for (let j = 0; j < cols; j++) {
    for (let r = 0; r < rows; r++) {
      const k = j * rows + r;
      // Distance from the baseline the seam starts at, as the chessboard distance Kraken uses.
      if ((energy[k] ?? 0) !== MASK)
        energy[k] = (energy[k] ?? 0) + Math.abs(lo + r) * (mean / BIAS);
    }
  }
  // Dynamic programming from the first column to the last, moving at most one row per column.
  const cost = new Float64Array(cols * rows);
  const back = new Int32Array(cols * rows);
  for (let r = 0; r < rows; r++) cost[r] = energy[r] ?? 0;
  for (let j = 1; j < cols; j++) {
    for (let r = 0; r < rows; r++) {
      let best = Infinity;
      let arg = r;
      for (let d = -1; d <= 1; d++) {
        const rr = r + d;
        if (rr < 0 || rr >= rows) continue;
        const c = cost[(j - 1) * rows + rr] ?? Infinity;
        if (c < best) {
          best = c;
          arg = rr;
        }
      }
      cost[j * rows + r] = best + (energy[j * rows + r] ?? 0);
      back[j * rows + r] = arg;
    }
  }
  let r = 0;
  let best = Infinity;
  for (let rr = 0; rr < rows; rr++) {
    const c = cost[(cols - 1) * rows + rr] ?? Infinity;
    if (c < best) {
      best = c;
      r = rr;
    }
  }
  const path = new Array<number>(cols);
  for (let j = cols - 1; j >= 0; j--) {
    path[j] = r;
    r = back[j * rows + r] ?? r;
  }
  // Clip the seam to mean ± std of its rows (Kraken: against outliers).
  const values = path.map((v) => v + lo);
  const m = values.reduce((a, b) => a + b, 0) / cols;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - m) * (b - m), 0) / cols);
  return values.map((v, j) => {
    const c = Math.min(m + sd, Math.max(m - sd, v));
    const lim = (limit[j] ?? 0) - (start[j] ?? 0) + SLACK;
    return c > lim ? undefined : (start[j] ?? 0) + c;
  });
}

/**
 * The polygon around baseline `index` (pixels of the network input), or undefined when no area is
 * left around it. The polygon starts at the first baseline point, runs along the upper seam to
 * the last baseline point and back along the lower seam.
 */
export function linePolygon(
  baselines: readonly (readonly Px[])[],
  index: number,
  region: number | undefined,
  obstacles: Obstacles,
  feats: Plane,
): Px[] | undefined {
  const line = baselines[index];
  const first = line?.[0];
  const last = line?.at(-1);
  if (line === undefined || first === undefined || last === undefined || line.length < 2)
    return undefined;
  const dir = direction(line);
  // Up is to the left of the reading direction (y grows downward); the text is above a baseline.
  const up: Px = { x: dir.y, y: -dir.x };
  const length = polylineLength(line);
  if (length < 1) return undefined;
  const step = Math.max(1, length / MAX_COLUMNS);
  const samples: Sample[] = resample(line, step).map((p) => ({
    x: p.x,
    y: p.y,
    up: reach(p.x, p.y, up.x, up.y, index, region, obstacles),
    down: reach(p.x, p.y, -up.x, -up.y, index, region, obstacles),
  }));
  if (samples.length < 2) return undefined;
  // The upper seam starts above the baseline (the text is there), clamped to the area minus 2 px.
  const upStart = samples.map((s) => Math.max(0, Math.min(OFFSET, s.up - 2)));
  const upper = seam(
    samples,
    up,
    upStart,
    samples.map((s) => s.up),
    feats,
  );
  const lower = seam(
    samples,
    { x: -up.x, y: -up.y },
    samples.map(() => 0),
    samples.map((s) => s.down),
    feats,
  );
  const half = Math.floor(OFFSET / 2);
  const toPoints = (
    rows: readonly (number | undefined)[],
    normal: Px,
    limit: (s: Sample) => number,
  ): Px[] =>
    rows.flatMap((r, j) => {
      const s = samples[j];
      if (r === undefined || s === undefined) return [];
      // Moved outward by half the offset, then kept inside the area.
      const d = Math.max(0, Math.min(limit(s), r + half));
      return [{ x: s.x + normal.x * d, y: s.y + normal.y * d }];
    });
  const top = approximatePolyline(
    toPoints(upper, up, (s) => s.up),
    5,
  );
  const bottom = approximatePolyline(
    toPoints(lower, { x: -up.x, y: -up.y }, (s) => s.down),
    5,
  );
  if (top.length === 0 && bottom.length === 0) return undefined;
  const polygon = [first, ...top, last, ...bottom.reverse()].map((p) => ({
    x: Math.trunc(p.x),
    y: Math.trunc(p.y),
  }));
  return polygon.length >= 3 ? polygon : undefined;
}
