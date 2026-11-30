// Small raster helpers shared by both probe segmenters; plain TypeScript, no native code.
import type { RasterImage } from "./segmenter.ts";

export interface Gray {
  readonly width: number;
  readonly height: number;
  /** 0 = black, 1 = white. */
  readonly data: Float32Array;
}

export function toGray(im: RasterImage): Gray {
  const n = im.width * im.height;
  const data = new Float32Array(n);
  if (im.channels === 1) {
    for (let i = 0; i < n; i++) data[i] = (im.data[i] ?? 0) / 255;
  } else {
    for (let i = 0; i < n; i++) {
      data[i] = (0.299 * (im.data[i * 3] ?? 0) + 0.587 * (im.data[i * 3 + 1] ?? 0) + 0.114 * (im.data[i * 3 + 2] ?? 0)) / 255;
    }
  }
  return { width: im.width, height: im.height, data };
}

/** Area-average resize of an interleaved image with `ch` channels (good for downscaling). */
export function resizeArea(src: Float32Array, sw: number, sh: number, ch: number, dw: number, dh: number): Float32Array {
  const out = new Float32Array(dw * dh * ch);
  const fx = sw / dw;
  const fy = sh / dh;
  const acc = new Float64Array(ch);
  for (let y = 0; y < dh; y++) {
    const ya = y * fy;
    const yb = ya + fy;
    for (let x = 0; x < dw; x++) {
      const xa = x * fx;
      const xb = xa + fx;
      acc.fill(0);
      let wsum = 0;
      for (let sy = Math.floor(ya); sy < Math.min(sh, Math.ceil(yb)); sy++) {
        const wy = Math.min(yb, sy + 1) - Math.max(ya, sy);
        for (let sx = Math.floor(xa); sx < Math.min(sw, Math.ceil(xb)); sx++) {
          const w = wy * (Math.min(xb, sx + 1) - Math.max(xa, sx));
          const k = (sy * sw + sx) * ch;
          for (let c = 0; c < ch; c++) acc[c] = (acc[c] ?? 0) + w * (src[k + c] ?? 0);
          wsum += w;
        }
      }
      for (let c = 0; c < ch; c++) out[(y * dw + x) * ch + c] = (acc[c] ?? 0) / wsum;
    }
  }
  return out;
}

/** Bilinear upscaling of a single-channel map. */
export function resizeBilinear(src: Float32Array, sw: number, sh: number, dw: number, dh: number): Float32Array {
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(sh - 1, Math.max(0, ((y + 0.5) * sh) / dh - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(sw - 1, Math.max(0, ((x + 0.5) * sw) / dw - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      const a = (src[y0 * sw + x0] ?? 0) * (1 - tx) + (src[y0 * sw + x1] ?? 0) * tx;
      const b = (src[y1 * sw + x0] ?? 0) * (1 - tx) + (src[y1 * sw + x1] ?? 0) * tx;
      out[y * dw + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

export interface Component {
  readonly label: number;
  area: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 8-connected components of a binary mask; returns labels (0 = background) and component stats. */
export function components(mask: Uint8Array, w: number, h: number): { labels: Int32Array; comps: Component[] } {
  const labels = new Int32Array(w * h);
  const comps: Component[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (mask[start] !== 1 || labels[start] !== 0) continue;
    const c: Component = { label: comps.length + 1, area: 0, x0: w, y0: h, x1: -1, y1: -1 };
    comps.push(c);
    labels[start] = c.label;
    stack.push(start);
    while (stack.length > 0) {
      const k = stack.pop() ?? 0;
      const x = k % w;
      const y = (k - x) / w;
      c.area++;
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const kk = yy * w + xx;
          if (mask[kk] === 1 && labels[kk] === 0) {
            labels[kk] = c.label;
            stack.push(kk);
          }
        }
      }
    }
  }
  return { labels, comps };
}

/** Ramer–Douglas–Peucker simplification of a polyline. */
export function simplify(pts: readonly { x: number; y: number }[], eps: number): { x: number; y: number }[] {
  if (pts.length < 3) return [...pts];
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (first === undefined || last === undefined) return [];
  let best = -1;
  let bestD = 0;
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const len = Math.hypot(dx, dy) || 1;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    if (p === undefined) continue;
    const d = Math.abs(dy * (p.x - first.x) - dx * (p.y - first.y)) / len;
    if (d > bestD) {
      bestD = d;
      best = i;
    }
  }
  if (bestD <= eps) return [first, last];
  return [...simplify(pts.slice(0, best + 1), eps).slice(0, -1), ...simplify(pts.slice(best), eps)];
}

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
}
