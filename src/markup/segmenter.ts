// The segmenter interface (docs/changes/l1-segmenter-probe.md, bank-v19 contract): an image goes in
// as decoded pixels, segments come out in fractions of the scan (0–1). No paths, no local programs:
// the caller decodes the scan and the implementation gets its network from outside, so the same
// core runs in Node and in a browser. `finalize` is the one place that keeps the rules of bank v19.

/** A point in fractions of the scan: x of the width, y of the height, origin top left. */
export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A decoded image, 8 bits per channel, rows top to bottom, channels interleaved. */
export interface RasterImage {
  readonly width: number;
  readonly height: number;
  /** 1 = grayscale, 3 = RGB. */
  readonly channels: 1 | 3;
  readonly data: Uint8Array;
}

/** The kinds of a bank-v19 segment, from the oldest. */
export type SegmentKind = "record" | "line" | "word";

export interface Segment {
  /** Unique within one result ("s1", "s2", …); the bank assigns its own ids. */
  readonly key: string;
  readonly kind: SegmentKind;
  /** Key of the parent (of an older kind), or null. */
  readonly parentKey: string | null;
  /** Reading order among the segments with the same parent (or none), from 1. */
  readonly ord: number;
  /** Closed contour, at least 3 points, the first one not repeated; six decimals at most. */
  readonly polygon: readonly Point[];
  /** Baseline of a line, in reading direction. Not stored in bank v19. */
  readonly baseline?: readonly Point[];
}

export interface SegmentationResult {
  /** Name, version and model of the implementation; goes to `layout.tool`. */
  readonly tool: string;
  readonly segments: readonly Segment[];
}

/** What a document type may tell the segmenter; every field is optional. */
export interface SegmentationHints {
  /** Text direction; only "horizontal-lr" now. */
  readonly direction?: "horizontal-lr";
}

export interface Segmenter {
  readonly tool: string;
  /** Same image, hints and tool → the same result (no randomness, no clock). */
  segment(image: RasterImage, hints?: SegmentationHints): Promise<SegmentationResult>;
}

/** A segment before normalization, already in reading order, with `ord` unset. */
export interface RawSegment {
  readonly key: string;
  readonly kind: SegmentKind;
  readonly parentKey: string | null;
  readonly polygon: readonly Point[];
  readonly baseline?: readonly Point[];
}

const MILLION = 1_000_000;

/** A fraction clamped to 0–1, in whole millionths. */
export function millionths(value: number): number {
  if (!Number.isFinite(value))
    throw new Error(`a coordinate must be a number, got ${String(value)}`);
  return Math.round(Math.min(1, Math.max(0, value)) * MILLION);
}

interface Frame {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

function frameOf(points: readonly { readonly x: number; readonly y: number }[]): Frame {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}

/** Drops points equal to the previous one (and a last point equal to the first). */
function dedupe(points: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const p of points) {
    const last = out.at(-1);
    if (last?.x !== p.x || last.y !== p.y) out.push(p);
  }
  const first = out[0];
  const last = out.at(-1);
  if (out.length > 1 && first !== undefined && first.x === last?.x && first.y === last.y) out.pop();
  return out;
}

/**
 * Brings raw segments to what bank v19 accepts: coordinates clamped to 0–1 in whole millionths,
 * every child clipped into its parent's frame, degenerate contours dropped (with their children),
 * `ord` numbered from 1 per parent group in the order given.
 */
export function finalize(raw: readonly RawSegment[]): Segment[] {
  const frames = new Map<string, Frame>();
  const counters = new Map<string | null, number>();
  const out: Segment[] = [];
  for (const s of raw) {
    let poly = s.polygon.map((p) => ({ x: millionths(p.x), y: millionths(p.y) }));
    if (s.parentKey !== null) {
      const parent = frames.get(s.parentKey);
      // A parent that was dropped takes its children with it.
      if (parent === undefined) continue;
      poly = poly.map((p) => ({
        x: Math.min(parent.x1, Math.max(parent.x0, p.x)),
        y: Math.min(parent.y1, Math.max(parent.y0, p.y)),
      }));
    }
    poly = dedupe(poly);
    const f = frameOf(poly);
    if (poly.length < 3 || f.x0 >= f.x1 || f.y0 >= f.y1) continue;
    if (frames.has(s.key)) throw new Error(`duplicate segment key «${s.key}»`);
    frames.set(s.key, f);
    const ord = (counters.get(s.parentKey) ?? 0) + 1;
    counters.set(s.parentKey, ord);
    const toPoint = (p: { x: number; y: number }): Point => ({
      x: p.x / MILLION,
      y: p.y / MILLION,
    });
    out.push({
      key: s.key,
      kind: s.kind,
      parentKey: s.parentKey,
      ord,
      polygon: poly.map(toPoint),
      ...(s.baseline === undefined
        ? {}
        : { baseline: s.baseline.map((p) => toPoint({ x: millionths(p.x), y: millionths(p.y) })) }),
    });
  }
  return out;
}
