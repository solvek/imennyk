// Polygon quality against the ground truth of a fictional page: one-to-one matching by IoU of
// rasterized polygons, plus merges (one detection over several true lines) and splits.
import type { Point } from "./segmenter.ts";

export interface Poly {
  readonly polygon: readonly Point[];
  readonly cell?: string | null;
}

interface Mask {
  x0: number;
  y0: number;
  w: number;
  h: number;
  bits: Uint8Array;
  area: number;
}

/** Scanline fill of a polygon given in pixels of a grid `gw`×`gh`. */
function rasterize(poly: readonly Point[], gw: number, gh: number): Mask {
  const pts = poly.map((p) => ({ x: p.x * gw, y: p.y * gh }));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const x1 = Math.min(gw - 1, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const y1 = Math.min(gh - 1, Math.ceil(Math.max(...ys)));
  const w = Math.max(1, x1 - x0 + 1);
  const h = Math.max(1, y1 - y0 + 1);
  const bits = new Uint8Array(w * h);
  let area = 0;
  for (let y = y0; y <= y1; y++) {
    const cy = y + 0.5;
    const cross: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (a === undefined || b === undefined) continue;
      if (a.y <= cy !== b.y <= cy) cross.push(a.x + ((cy - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    cross.sort((p, q) => p - q);
    for (let k = 0; k + 1 < cross.length; k += 2) {
      const xa = Math.max(x0, Math.ceil((cross[k] ?? 0) - 0.5));
      const xb = Math.min(x1, Math.floor((cross[k + 1] ?? 0) - 0.5));
      for (let x = xa; x <= xb; x++) {
        bits[(y - y0) * w + (x - x0)] = 1;
        area++;
      }
    }
  }
  return { x0, y0, w, h, bits, area };
}

function intersection(a: Mask, b: Mask): number {
  const xa = Math.max(a.x0, b.x0);
  const xb = Math.min(a.x0 + a.w, b.x0 + b.w);
  const ya = Math.max(a.y0, b.y0);
  const yb = Math.min(a.y0 + a.h, b.y0 + b.h);
  if (xa >= xb || ya >= yb) return 0;
  let n = 0;
  for (let y = ya; y < yb; y++) {
    for (let x = xa; x < xb; x++) {
      if (a.bits[(y - a.y0) * a.w + (x - a.x0)] === 1 && b.bits[(y - b.y0) * b.w + (x - b.x0)] === 1) n++;
    }
  }
  return n;
}

export interface Score {
  readonly gt: number;
  readonly detected: number;
  readonly matched: number;
  readonly precision: number;
  readonly recall: number;
  readonly f1: number;
  readonly meanIou: number;
  /** Detections covering ≥50% of each of two or more true lines. */
  readonly merges: number;
  /** Of those, merges of lines from different table cells. */
  readonly crossCellMerges: number;
  /** True lines covered ≥20% each by two or more detections. */
  readonly splits: number;
  /** Share of true lines covered ≥75% by one detection that covers no other line and is at most 3× its area. */
  readonly coverRecall: number;
  /** Share of detections that are such a cover of exactly one true line. */
  readonly coverPrecision: number;
}

export function score(gt: readonly Poly[], det: readonly Poly[], aspect: number, iouThreshold = 0.5): Score {
  const gw = 1600;
  const gh = Math.round(1600 * aspect);
  const G = gt.map((g) => rasterize(g.polygon, gw, gh));
  const D = det.map((d) => rasterize(d.polygon, gw, gh));
  const pairs: { i: number; j: number; iou: number; inter: number }[] = [];
  const coverG = G.map(() => [] as number[]);
  const coverD = D.map(() => [] as number[]);
  const cover75 = D.map(() => [] as number[]);
  G.forEach((g, i) => {
    D.forEach((d, j) => {
      const inter = intersection(g, d);
      if (inter === 0) return;
      const iou = inter / (g.area + d.area - inter);
      pairs.push({ i, j, iou, inter });
      if (inter >= 0.5 * g.area) coverD[j]?.push(i);
      if (inter >= 0.75 * g.area && d.area <= 3 * g.area) cover75[j]?.push(i);
      if (inter >= 0.2 * g.area) coverG[i]?.push(j);
    });
  });
  pairs.sort((a, b) => b.iou - a.iou);
  const usedG = new Set<number>();
  const usedD = new Set<number>();
  let iouSum = 0;
  for (const p of pairs) {
    if (p.iou < iouThreshold) break;
    if (usedG.has(p.i) || usedD.has(p.j)) continue;
    usedG.add(p.i);
    usedD.add(p.j);
    iouSum += p.iou;
  }
  const matched = usedG.size;
  const merges = coverD.filter((c) => c.length >= 2);
  const crossCell = merges.filter((c) => new Set(c.map((i) => gt[i]?.cell ?? null)).size > 1).length;
  const goodDet = cover75.map((c, j) => c.length === 1 && (coverD[j]?.length ?? 0) === 1);
  const found = new Set<number>();
  cover75.forEach((c, j) => {
    if (goodDet[j] === true && c[0] !== undefined) found.add(c[0]);
  });
  const precision = det.length === 0 ? 0 : matched / det.length;
  const recall = gt.length === 0 ? 0 : matched / gt.length;
  return {
    gt: gt.length,
    detected: det.length,
    matched,
    precision,
    recall,
    f1: precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall),
    meanIou: matched === 0 ? 0 : iouSum / matched,
    merges: merges.length,
    crossCellMerges: crossCell,
    splits: coverG.filter((c) => c.length >= 2).length,
    coverRecall: gt.length === 0 ? 0 : found.size / gt.length,
    coverPrecision: det.length === 0 ? 0 : goodDet.filter(Boolean).length / det.length,
  };
}
