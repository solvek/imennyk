// Coordinates of the markup (bank v19): fractions of the scan's width and height, kept to six
// decimals and written canonically, so a segment reads the same in SQL, in TypeScript and in the
// text dump. Migration 0019 computes the same numbers with the same integer arithmetic.
import type { BOX_ORIGINS } from "./enums.ts";

type BoxOrigin = (typeof BOX_ORIGINS)[number];

/** Kinds of a segment, from the oldest. */
export const SEGMENT_KINDS = ["record", "line", "word"] as const;
export type SegmentKind = (typeof SEGMENT_KINDS)[number];

/** Origins of a layout. */
export const LAYOUT_ORIGINS = ["model", "reading", "manual"] as const;
export type LayoutOrigin = (typeof LAYOUT_ORIGINS)[number];

const MILLION = 1_000_000;

/** The layout a rectangle of a reading goes to, by the origin the reading gives it. */
export function layoutOriginOf(origin: BoxOrigin): LayoutOrigin {
  switch (origin) {
    case "crop":
      return "reading";
    case "htr_line":
      return "model";
    case "manual":
      return "manual";
  }
}

/**
 * `pixel / size` in millionths, rounded half up with integers only: no floating-point error, so
 * the result is the one SQL gets with `(2 * pixel * 1000000 + size) / (2 * size)`.
 */
export function toMillionths(pixel: number, size: number): number {
  if (!Number.isInteger(pixel) || !Number.isInteger(size) || pixel < 0 || size <= 0) {
    throw new Error(
      `a pixel coordinate and a size must be whole numbers, got ${String(pixel)} of ${String(size)}`,
    );
  }
  return Math.floor((2 * pixel * MILLION + size) / (2 * size));
}

/** The canonical text of a fraction in millionths: `0`, `1` or `0.` and up to six digits. */
export function fractionText(millionths: number): string {
  if (!Number.isInteger(millionths) || millionths < 0 || millionths > MILLION) {
    throw new Error(
      `a fraction in millionths must be a whole number within 0–1000000, got ${String(millionths)}`,
    );
  }
  if (millionths === MILLION) return "1";
  if (millionths === 0) return "0";
  return `0.${String(millionths).padStart(6, "0").replace(/0+$/, "")}`;
}

/** A polygon with the frame derived from it, as stored in a segment. */
export interface SegmentShape {
  readonly polygon: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A rectangle in pixels of a scan. */
export interface PixelRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** The segment shape of a pixel rectangle on a scan of `width × height`; it must lie within it. */
export function rectShape(rect: PixelRect, width: number, height: number): SegmentShape {
  return frameShape(rectMillionths(rect, width, height));
}

/** A frame in whole millionths of the scan's width and height. */
export interface MillionthsFrame {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** A pixel rectangle on a scan of `width × height` in millionths; it must lie within the scan. */
export function rectMillionths(rect: PixelRect, width: number, height: number): MillionthsFrame {
  if (rect.x + rect.w > width || rect.y + rect.h > height) {
    throw new Error("box is outside of the scan");
  }
  return {
    x0: toMillionths(rect.x, width),
    y0: toMillionths(rect.y, height),
    x1: toMillionths(rect.x + rect.w, width),
    y1: toMillionths(rect.y + rect.h, height),
  };
}

/** The segment shape of a rectangle given in millionths: four corners clockwise from top left. */
export function frameShape(frame: MillionthsFrame): SegmentShape {
  const [fx0, fy0, fx1, fy1] = [frame.x0, frame.y0, frame.x1, frame.y1].map(fractionText);
  return {
    polygon: `[[${String(fx0)},${String(fy0)}],[${String(fx1)},${String(fy0)}],[${String(fx1)},${String(fy1)}],[${String(fx0)},${String(fy1)}]]`,
    x0: frame.x0 / MILLION,
    y0: frame.y0 / MILLION,
    x1: frame.x1 / MILLION,
    y1: frame.y1 / MILLION,
  };
}

/** The pixel rectangle of a segment frame on a scan of `width × height`. */
export function framePixels(
  frame: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number },
  width: number,
  height: number,
): PixelRect {
  const x = Math.round(frame.x0 * width);
  const y = Math.round(frame.y0 * height);
  return { x, y, w: Math.round(frame.x1 * width) - x, h: Math.round(frame.y1 * height) - y };
}
