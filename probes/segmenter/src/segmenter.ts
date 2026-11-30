// The segmenter interface proposed for L3 (see docs/changes/l1-segmenter-probe.md), aligned with
// the bank-v19 contract (segment kinds, ord, polygons 0–1 with six decimals, child inside parent).
// Everything crossing it is plain data: an image as decoded pixels, a result in coordinates 0–1.
// No paths, no local programs: the caller decodes the scan (sharp in Node, canvas in a browser)
// and the implementation gets its model runner from outside.

/** A point in normalized scan coordinates: x and y are 0–1 of the image width and height. */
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

/** The kinds of bank-v19 `segment`. A segmenter gives lines, and records when it can tell them. */
export type SegmentKind = "record" | "line" | "word";

export interface Segment {
  /** Unique within one result ("s1", "s2", …); the bank assigns its own ids. */
  readonly key: string;
  readonly kind: SegmentKind;
  /** Key of the parent (older kind: record ⊃ line ⊃ word), or null. */
  readonly parentKey: string | null;
  /** Reading order among segments with the same parent (or without one), from 1. */
  readonly ord: number;
  /** Closed contour, at least 3 points, without repeating the first one. */
  readonly polygon: readonly Point[];
  /** Baseline of a line, left to right. Not stored in bank v19; useful for reading and review. */
  readonly baseline?: readonly Point[];
  /** Column of a ruled form the segment lies in, from 0 (the hint `ruledTable`). Not in bank v19. */
  readonly column?: number;
}

export interface SegmentationResult {
  /** Name and version of the implementation and model; goes to `layout.tool`. */
  readonly tool: string;
  readonly segments: readonly Segment[];
}

/** What a document type may tell the segmenter; every field is optional. */
export interface SegmentationHints {
  /** The page is a printed form with ruled columns and rows: a row is a record, a line stays in its cell. */
  readonly ruledTable?: boolean;
  /** Text direction; only "horizontal-lr" now. */
  readonly direction?: "horizontal-lr";
}

export interface Segmenter {
  readonly tool: string;
  /** Same image, hints and tool → the same result (no randomness, no clock). */
  segment(image: RasterImage, hints?: SegmentationHints): Promise<SegmentationResult>;
}

/** A segment before normalization, in any order, with `ord` still unset. */
export interface RawSegment {
  readonly key: string;
  readonly kind: SegmentKind;
  readonly parentKey: string | null;
  readonly polygon: readonly Point[];
  readonly baseline?: readonly Point[];
  readonly column?: number;
}

const round6 = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 1e6) / 1e6;
const bbox = (p: readonly Point[]): { x0: number; y0: number; x1: number; y1: number } => ({
  x0: Math.min(...p.map((q) => q.x)),
  y0: Math.min(...p.map((q) => q.y)),
  x1: Math.max(...p.map((q) => q.x)),
  y1: Math.max(...p.map((q) => q.y)),
});

/**
 * Brings raw segments to what bank v19 accepts: coordinates clamped to 0–1 and rounded to six
 * decimals, every child clipped into its parent's frame, `ord` numbered from 1 per parent group
 * in the order given (the caller passes segments already in reading order).
 */
export function finalize(raw: readonly RawSegment[]): Segment[] {
  const frames = new Map<string, { x0: number; y0: number; x1: number; y1: number }>();
  const counters = new Map<string | null, number>();
  const out: Segment[] = [];
  for (const s of raw) {
    let poly = s.polygon.map((p) => ({ x: round6(p.x), y: round6(p.y) }));
    const parent = s.parentKey === null ? undefined : frames.get(s.parentKey);
    if (s.parentKey !== null && parent === undefined) throw new Error(`parent ${s.parentKey} must come before ${s.key}`);
    if (parent !== undefined) {
      poly = poly.map((p) => ({ x: Math.min(parent.x1, Math.max(parent.x0, p.x)), y: Math.min(parent.y1, Math.max(parent.y0, p.y)) }));
    }
    const f = bbox(poly);
    if (poly.length < 3 || f.x0 >= f.x1 || f.y0 >= f.y1) continue;
    frames.set(s.key, f);
    const ord = (counters.get(s.parentKey) ?? 0) + 1;
    counters.set(s.parentKey, ord);
    const seg: Segment = { key: s.key, kind: s.kind, parentKey: s.parentKey, ord, polygon: poly };
    out.push({
      ...seg,
      ...(s.baseline === undefined ? {} : { baseline: s.baseline.map((p) => ({ x: round6(p.x), y: round6(p.y) })) }),
      ...(s.column === undefined ? {} : { column: s.column }),
    });
  }
  return out;
}
