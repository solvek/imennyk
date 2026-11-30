// Reading order of lines and regions.
//
// Ported from Kraken 7.2 (`kraken/lib/segmentation.py`: `_reading_order`, `topsort`,
// `polygonal_reading_order`), Copyright 2019 Benjamin Kiessling, Apache License 2.0 (see NOTICE).
import type { Px } from "../raster.ts";
import { type Regions, regionOf } from "./vectorize.ts";

/** A box as Kraken's pair of slices: rows y0…y1, columns x0…x1. */
export interface Span {
  readonly y0: number;
  readonly y1: number;
  readonly x0: number;
  readonly x1: number;
}

/** The partial order: `order[i * n + j]` is 1 when box i comes before box j (left-to-right text). */
export function partialOrder(boxes: readonly Span[]): Uint8Array {
  const n = boxes.length;
  const order = new Uint8Array(n * n);
  const xOverlaps = (u: Span, v: Span): boolean => u.x0 < v.x1 && u.x1 > v.x0;
  const above = (u: Span, v: Span): boolean => u.y0 < v.y0;
  const leftOf = (u: Span, v: Span): boolean => u.x1 < v.x0;
  const separates = (w: Span, u: Span, v: Span): boolean => {
    if (w === u || w === v) return false;
    if (w.y1 < Math.min(u.y0, v.y0)) return false;
    if (w.y0 > Math.max(u.y1, v.y1)) return false;
    return w.x0 < u.x1 && w.x1 > v.x0;
  };
  boxes.forEach((u, i) => {
    boxes.forEach((v, j) => {
      if (xOverlaps(u, v)) {
        if (above(u, v)) order[i * n + j] = 1;
      } else if (!boxes.some((w) => separates(w, u, v)) && leftOf(u, v)) {
        order[i * n + j] = 1;
      }
    });
  });
  return order;
}

/** Kraken's `topsort`: depth-first over predecessors, in index order. */
export function topsort(order: Uint8Array, n: number): number[] {
  const visited = new Uint8Array(n);
  const out: number[] = [];
  const visit = (k: number): void => {
    if (visited[k] === 1) return;
    visited[k] = 1;
    for (let i = 0; i < n; i++) if (order[i * n + k] === 1) visit(i);
    out.push(k);
  };
  for (let k = 0; k < n; k++) visit(k);
  return out;
}

function spanOf(line: readonly Px[]): Span {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of line) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

/**
 * Kraken's `polygonal_reading_order`: lines inside a region are ordered among themselves and the
 * region moves as one block; blocks and free lines are ordered together. Returns line indices.
 */
export function readingOrder(baselines: readonly (readonly Px[])[], regions: Regions): number[] {
  const inRegion = new Map<number, { index: number; span: Span }[]>();
  const blocks: Span[] = [];
  const blockOf: ({ kind: "line"; index: number } | { kind: "region"; id: number })[] = [];
  baselines.forEach((line, index) => {
    const id = regionOf(line, regions);
    if (id === undefined) {
      blocks.push(spanOf(line));
      blockOf.push({ kind: "line", index });
    } else {
      const list = inRegion.get(id) ?? [];
      list.push({ index, span: spanOf(line) });
      inRegion.set(id, list);
    }
  });
  const intra = new Map<number, number[]>();
  for (const frame of regions.frames) {
    const lines = inRegion.get(frame.id);
    if (lines === undefined || lines.length === 0) continue;
    const order = partialOrder(lines.map((l) => l.span));
    intra.set(
      frame.id,
      topsort(order, lines.length).map((i) => lines[i]?.index ?? -1),
    );
    blocks.push({ y0: frame.y0, y1: frame.y1, x0: frame.x0, x1: frame.x1 });
    blockOf.push({ kind: "region", id: frame.id });
  }
  const out: number[] = [];
  for (const b of topsort(partialOrder(blocks), blocks.length)) {
    const block = blockOf[b];
    if (block === undefined) continue;
    if (block.kind === "line") out.push(block.index);
    else out.push(...(intra.get(block.id) ?? []));
  }
  return out;
}
