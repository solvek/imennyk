// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);

// src/indexing/markup.ts
var SEGMENT_KINDS = ["record", "line", "word"];
var LAYOUT_ORIGINS = ["model", "reading", "manual"];
var MILLION = 1e6;
function layoutOriginOf(origin) {
  switch (origin) {
    case "crop":
      return "reading";
    case "htr_line":
      return "model";
    case "manual":
      return "manual";
  }
}
function toMillionths(pixel, size) {
  if (!Number.isInteger(pixel) || !Number.isInteger(size) || pixel < 0 || size <= 0) {
    throw new Error(
      `a pixel coordinate and a size must be whole numbers, got ${String(pixel)} of ${String(size)}`
    );
  }
  return Math.floor((2 * pixel * MILLION + size) / (2 * size));
}
function fractionText(millionths) {
  if (!Number.isInteger(millionths) || millionths < 0 || millionths > MILLION) {
    throw new Error(
      `a fraction in millionths must be a whole number within 0\u20131000000, got ${String(millionths)}`
    );
  }
  if (millionths === MILLION) return "1";
  if (millionths === 0) return "0";
  return `0.${String(millionths).padStart(6, "0").replace(/0+$/, "")}`;
}
function rectShape(rect, width, height) {
  return frameShape(rectMillionths(rect, width, height));
}
function rectMillionths(rect, width, height) {
  if (rect.x + rect.w > width || rect.y + rect.h > height) {
    throw new Error("box is outside of the scan");
  }
  return {
    x0: toMillionths(rect.x, width),
    y0: toMillionths(rect.y, height),
    x1: toMillionths(rect.x + rect.w, width),
    y1: toMillionths(rect.y + rect.h, height)
  };
}
function frameShape(frame) {
  const [fx0, fy0, fx1, fy1] = [frame.x0, frame.y0, frame.x1, frame.y1].map(fractionText);
  return {
    polygon: `[[${String(fx0)},${String(fy0)}],[${String(fx1)},${String(fy0)}],[${String(fx1)},${String(fy1)}],[${String(fx0)},${String(fy1)}]]`,
    x0: frame.x0 / MILLION,
    y0: frame.y0 / MILLION,
    x1: frame.x1 / MILLION,
    y1: frame.y1 / MILLION
  };
}
function framePixels(frame, width, height) {
  const x = Math.round(frame.x0 * width);
  const y = Math.round(frame.y0 * height);
  return { x, y, w: Math.round(frame.x1 * width) - x, h: Math.round(frame.y1 * height) - y };
}

export {
  SEGMENT_KINDS,
  LAYOUT_ORIGINS,
  layoutOriginOf,
  fractionText,
  rectShape,
  rectMillionths,
  frameShape,
  framePixels
};
