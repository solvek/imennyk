// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);

// src/indexing/markup.ts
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
  if (rect.x + rect.w > width || rect.y + rect.h > height) {
    throw new Error("box is outside of the scan");
  }
  const mx0 = toMillionths(rect.x, width);
  const my0 = toMillionths(rect.y, height);
  const mx1 = toMillionths(rect.x + rect.w, width);
  const my1 = toMillionths(rect.y + rect.h, height);
  const [fx0, fy0, fx1, fy1] = [mx0, my0, mx1, my1].map(fractionText);
  return {
    polygon: `[[${String(fx0)},${String(fy0)}],[${String(fx1)},${String(fy0)}],[${String(fx1)},${String(fy1)}],[${String(fx0)},${String(fy1)}]]`,
    x0: mx0 / MILLION,
    y0: my0 / MILLION,
    x1: mx1 / MILLION,
    y1: my1 / MILLION
  };
}
function framePixels(frame, width, height) {
  const x = Math.round(frame.x0 * width);
  const y = Math.round(frame.y0 * height);
  return { x, y, w: Math.round(frame.x1 * width) - x, h: Math.round(frame.y1 * height) - y };
}

export {
  layoutOriginOf,
  fractionText,
  rectShape,
  framePixels
};
