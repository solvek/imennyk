// Raster operations of the segmenter in TypeScript (one loop in WebAssembly), each written to give the numbers of the
// library Kraken calls for it (Pillow, scipy.ndimage, scikit-image), so that the port in kraken/
// sees the same maps as Kraken does. Planes are row-major, `data[y * width + x]`.
import { BLOCK, correlator } from "./correlate-wasm.ts";

/** A single-channel float map. */
export interface Plane {
  readonly width: number;
  readonly height: number;
  readonly data: Float32Array;
}

/** A binary map: 1 set, 0 not. */
export interface Mask {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export function plane(width: number, height: number, data?: Float32Array): Plane {
  return { width, height, data: data ?? new Float32Array(width * height) };
}

// --- Pillow ---------------------------------------------------------------------------------

const PRECISION_BITS = 32 - 8 - 2;
const ONE = 2 ** PRECISION_BITS;

function sinc(x: number): number {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function lanczos(x: number): number {
  return x > -3 && x < 3 ? sinc(x) * sinc(x / 3) : 0;
}

interface Coefficients {
  readonly bounds: Int32Array; // [xmin, count] per output pixel
  readonly weights: Float64Array; // fixed point, ksize per output pixel
  readonly ksize: number;
}

/** Pillow's `precompute_coeffs` + `normalize_coeffs_8bpc` for the Lanczos filter. */
function coefficients(inSize: number, outSize: number): Coefficients {
  const scale = inSize / outSize;
  const filterscale = Math.max(scale, 1);
  const support = 3 * filterscale;
  const ksize = Math.ceil(support) * 2 + 1;
  const bounds = new Int32Array(outSize * 2);
  const weights = new Float64Array(outSize * ksize);
  const k = new Float64Array(ksize);
  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale;
    const ss = 1 / filterscale;
    // Pillow truncates toward zero here.
    const xmin = Math.max(Math.trunc(center - support + 0.5), 0);
    const xmax = Math.min(Math.trunc(center + support + 0.5), inSize) - xmin;
    let ww = 0;
    for (let x = 0; x < xmax; x++) {
      const w = lanczos((x + xmin - center + 0.5) * ss);
      k[x] = w;
      ww += w;
    }
    for (let x = 0; x < xmax; x++) {
      const w = ww === 0 ? (k[x] ?? 0) : (k[x] ?? 0) / ww;
      weights[xx * ksize + x] = w < 0 ? Math.trunc(w * ONE - 0.5) : Math.trunc(w * ONE + 0.5);
    }
    bounds[xx * 2] = xmin;
    bounds[xx * 2 + 1] = xmax;
  }
  return { bounds, weights, ksize };
}

function clip8(ss: number): number {
  const v = Math.floor(ss / ONE);
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * Pillow's `Image.resize(size, LANCZOS)` of an 8-bit image with `channels` interleaved channels:
 * a horizontal pass, then a vertical one, rounded to 8 bits in between.
 */
export function resizeLanczos(
  src: Uint8Array,
  width: number,
  height: number,
  channels: number,
  outWidth: number,
  outHeight: number,
): Uint8Array {
  let data = src;
  let w = width;
  if (outWidth !== width) {
    const c = coefficients(width, outWidth);
    const out = new Uint8Array(outWidth * height * channels);
    for (let y = 0; y < height; y++) {
      const row = y * width * channels;
      for (let xx = 0; xx < outWidth; xx++) {
        const xmin = c.bounds[xx * 2] ?? 0;
        const count = c.bounds[xx * 2 + 1] ?? 0;
        for (let ch = 0; ch < channels; ch++) {
          let ss = ONE / 2;
          for (let x = 0; x < count; x++) {
            ss +=
              (data[row + (x + xmin) * channels + ch] ?? 0) * (c.weights[xx * c.ksize + x] ?? 0);
          }
          out[(y * outWidth + xx) * channels + ch] = clip8(ss);
        }
      }
    }
    data = out;
    w = outWidth;
  }
  if (outHeight !== height) {
    const c = coefficients(height, outHeight);
    const out = new Uint8Array(w * outHeight * channels);
    const stride = w * channels;
    for (let yy = 0; yy < outHeight; yy++) {
      const ymin = c.bounds[yy * 2] ?? 0;
      const count = c.bounds[yy * 2 + 1] ?? 0;
      for (let i = 0; i < stride; i++) {
        let ss = ONE / 2;
        for (let y = 0; y < count; y++) {
          ss += (data[(y + ymin) * stride + i] ?? 0) * (c.weights[yy * c.ksize + y] ?? 0);
        }
        out[yy * stride + i] = clip8(ss);
      }
    }
    data = out;
  }
  return data === src ? new Uint8Array(src) : data;
}

/** Pillow's RGB → L conversion (ITU-R 601-2 luma, fixed point). */
export function luma(rgb: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = rgb[i * 3] ?? 0;
    const g = rgb[i * 3 + 1] ?? 0;
    const b = rgb[i * 3 + 2] ?? 0;
    out[i] = Math.floor((r * 19595 + g * 38470 + b * 7471 + 0x8000) / 65536);
  }
  return out;
}

// --- Contrast equalization -------------------------------------------------------------------
// Not a step of Kraken: Imennyk equalizes the input so that pale ink reaches the network. Contrast
// limited adaptive histogram equalization after Zuiderveld (Graphics Gems IV, 1994): a mapping per
// tile from its clipped histogram, blended bilinearly between the four nearest tile centres.

/** Tiles along one side: their bounds and centres, and for each pixel its two tiles and weight. */
interface TileAxis {
  readonly count: number;
  readonly start: Int32Array;
  readonly end: Int32Array;
  /** The tile at or before the pixel's position among the centres. */
  readonly lo: Int32Array;
  /** The tile after it (the same one at the edges). */
  readonly hi: Int32Array;
  /** Weight of `hi`, 0–1. */
  readonly weight: Float64Array;
}

function tileAxis(size: number, tile: number): TileAxis {
  const count = Math.max(1, Math.round(size / tile));
  const start = new Int32Array(count);
  const end = new Int32Array(count);
  const centre = new Float64Array(count);
  for (let t = 0; t < count; t++) {
    start[t] = Math.floor((t * size) / count);
    end[t] = Math.floor(((t + 1) * size) / count);
    centre[t] = ((start[t] ?? 0) + (end[t] ?? 0)) / 2;
  }
  const lo = new Int32Array(size);
  const hi = new Int32Array(size);
  const weight = new Float64Array(size);
  let t = 0;
  for (let p = 0; p < size; p++) {
    const pos = p + 0.5;
    while (t + 1 < count && (centre[t + 1] ?? 0) <= pos) t++;
    const c0 = centre[t] ?? 0;
    const c1 = centre[t + 1];
    if (pos <= c0 || c1 === undefined) {
      lo[p] = t;
      hi[p] = t;
      weight[p] = 0;
    } else {
      lo[p] = t;
      hi[p] = t + 1;
      weight[p] = (pos - c0) / (c1 - c0);
    }
  }
  return { count, start, end, lo, hi, weight };
}

const BINS = 256;

/**
 * The mapping 0–255 of one tile of one channel: its histogram clipped at `slope` times the mean
 * bin, the excess given back to all bins evenly (exactly, not in whole pixels, so that tiles of
 * the same content but another size map alike), then summed up.
 */
function tileMapping(hist: Int32Array, pixels: number, slope: number, out: Uint8Array): void {
  const limit = (slope * pixels) / BINS;
  let excess = 0;
  for (let v = 0; v < BINS; v++) excess += Math.max(0, (hist[v] ?? 0) - limit);
  const each = excess / BINS;
  let sum = 0;
  for (let v = 0; v < BINS; v++) {
    sum += Math.min(hist[v] ?? 0, limit) + each;
    out[v] = Math.min(255, Math.round((255 * sum) / pixels));
  }
}

/**
 * Contrast limited adaptive histogram equalization of an 8-bit image with interleaved channels,
 * each channel on its own. `tile` is the side of a tile in pixels (the image is split into
 * `round(size / tile)` tiles along each side); `slope` limits a histogram bin to `slope` times
 * the mean bin of a tile. Integer histograms and one rounding per pixel: the same bytes everywhere.
 */
export function clahe(
  data: Uint8Array,
  width: number,
  height: number,
  channels: number,
  options: { readonly tile: number; readonly slope: number },
): Uint8Array {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
    throw new Error("the image needs a whole positive width and height");
  if (!Number.isInteger(channels) || channels < 1 || data.length !== width * height * channels)
    throw new Error(
      `a ${String(width)}×${String(height)} image of ${String(channels)} channels needs ${String(width * height * channels)} bytes`,
    );
  if (!Number.isInteger(options.tile) || options.tile < 1)
    throw new Error("the tile is a whole number of pixels, 1 or more");
  if (!Number.isFinite(options.slope) || options.slope < 1)
    throw new Error("the slope is a number of 1 or more");
  const xs = tileAxis(width, options.tile);
  const ys = tileAxis(height, options.tile);
  const out = new Uint8Array(data.length);
  const maps = new Uint8Array(xs.count * ys.count * BINS);
  const hist = new Int32Array(BINS);
  for (let c = 0; c < channels; c++) {
    for (let ty = 0; ty < ys.count; ty++) {
      const y0 = ys.start[ty] ?? 0;
      const y1 = ys.end[ty] ?? 0;
      for (let tx = 0; tx < xs.count; tx++) {
        const x0 = xs.start[tx] ?? 0;
        const x1 = xs.end[tx] ?? 0;
        hist.fill(0);
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const v = data[(y * width + x) * channels + c] ?? 0;
            hist[v] = (hist[v] ?? 0) + 1;
          }
        const offset = (ty * xs.count + tx) * BINS;
        tileMapping(
          hist,
          (x1 - x0) * (y1 - y0),
          options.slope,
          maps.subarray(offset, offset + BINS),
        );
      }
    }
    for (let y = 0; y < height; y++) {
      const rowLo = (ys.lo[y] ?? 0) * xs.count;
      const rowHi = (ys.hi[y] ?? 0) * xs.count;
      const wy = ys.weight[y] ?? 0;
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * channels + c;
        const v = data[i] ?? 0;
        const lo = xs.lo[x] ?? 0;
        const hi = xs.hi[x] ?? 0;
        const wx = xs.weight[x] ?? 0;
        const a = maps[(rowLo + lo) * BINS + v] ?? 0;
        const b = maps[(rowLo + hi) * BINS + v] ?? 0;
        const d = maps[(rowHi + lo) * BINS + v] ?? 0;
        const e = maps[(rowHi + hi) * BINS + v] ?? 0;
        const top = a + (b - a) * wx;
        const bottom = d + (e - d) * wx;
        out[i] = Math.round(top + (bottom - top) * wy);
      }
    }
  }
  return out;
}

// --- scipy.ndimage ---------------------------------------------------------------------------

/** How a filter sees beyond the edge: zeros, or the edge mirrored (`d c b a | a b c d`). */
export type EdgeMode = "constant" | "reflect";

function reflectIndex(i: number, n: number): number {
  if (n === 1) return 0;
  const period = 2 * n;
  let k = i % period;
  if (k < 0) k += period;
  return k < n ? k : period - 1 - k;
}

/** 1 for weights symmetric around the centre, −1 for antisymmetric ones, 0 for any other. */
function symmetry(weights: Float64Array): -1 | 0 | 1 {
  const mirrored = (t: number): number => weights[weights.length - 1 - t] ?? 0;
  if (weights.every((w, t) => w === mirrored(t))) return 1;
  return weights.every((w, t) => w === -mirrored(t)) ? -1 : 0;
}

/**
 * `scipy.ndimage.correlate1d` along `axis` (0 = rows, i.e. along y; 1 = along x): out[i] is the sum
 * of weights[t + r] · in[i + t] for t in −r…r. The result goes to `into` when given: a map of the
 * same size, which may be `src` itself.
 */
export function correlate1d(
  src: Plane,
  weights: Float64Array,
  axis: 0 | 1,
  mode: EdgeMode,
  into?: Plane,
): Plane {
  const { width, height, data } = src;
  const out = into ?? plane(width, height);
  if (out.width !== width || out.height !== height)
    throw new Error("a map is correlated into a map of the same size");
  const r = (weights.length - 1) / 2;
  const sign = symmetry(weights);
  if (sign === 0) {
    correlateAny(src, weights, axis, mode, out);
    return out;
  }
  // Symmetric (smoothing) and antisymmetric (derivative) weights pair up taps, as scipy does:
  // out = w[r]·in[i] + Σ w[r+t]·(in[i+t] ± in[i−t]).
  const half = weights.slice(r);
  if (axis === 1) {
    const blocks = Math.ceil(width / BLOCK);
    const { input, output, run } = correlator(half, sign < 0, "along", blocks);
    for (let y = 0; y < height; y++) {
      const base = y * width;
      input.set(data.subarray(base, base + width), r);
      for (let i = 1; i <= r; i++) {
        const mirrored = mode === "reflect";
        input[r - i] = mirrored ? (data[base + reflectIndex(-i, width)] ?? 0) : 0;
        input[r + width - 1 + i] = mirrored
          ? (data[base + reflectIndex(width - 1 + i, width)] ?? 0)
          : 0;
      }
      run();
      out.data.set(output.subarray(0, width), base);
    }
    return out;
  }
  // Along y: strips of BLOCK columns, so that all the rows a tap reaches lie side by side.
  const { input, output, run } = correlator(half, sign < 0, "down", height);
  for (let x0 = 0; x0 < width; x0 += BLOCK) {
    const columns = Math.min(BLOCK, width - x0);
    for (let y = -r; y < height + r; y++) {
      const inside = y >= 0 && y < height;
      const from = (inside ? y : reflectIndex(y, height)) * width + x0;
      const to = (y + r) * BLOCK;
      if (inside || mode === "reflect")
        for (let k = 0; k < columns; k++) input[to + k] = data[from + k] ?? 0;
      else for (let k = 0; k < columns; k++) input[to + k] = 0;
    }
    run();
    for (let y = 0; y < height; y++) {
      const to = y * width + x0;
      for (let k = 0; k < columns; k++) out.data[to + k] = output[y * BLOCK + k] ?? 0;
    }
  }
  return out;
}

/** `correlate1d` with weights of no symmetry, one tap after another. */
function correlateAny(
  src: Plane,
  weights: Float64Array,
  axis: 0 | 1,
  mode: EdgeMode,
  out: Plane,
): void {
  const { width, height } = src;
  const r = (weights.length - 1) / 2;
  const n = axis === 1 ? width : height;
  const lines = axis === 1 ? height : width;
  const step = axis === 1 ? 1 : width;
  const line = new Float64Array(n);
  for (let l = 0; l < lines; l++) {
    const base = axis === 1 ? l * width : l;
    for (let i = 0; i < n; i++) line[i] = src.data[base + i * step] ?? 0;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let t = -r; t <= r; t++) {
        const at = i + t;
        if (mode === "reflect") s += (weights[t + r] ?? 0) * (line[reflectIndex(at, n)] ?? 0);
        else if (at >= 0 && at < n) s += (weights[t + r] ?? 0) * (line[at] ?? 0);
      }
      out.data[base + i * step] = s;
    }
  }
}

/**
 * The correlation weights of `scipy.ndimage.gaussian_filter1d` of order 0 (smoothing) or 1 (first
 * derivative), radius `int(truncate · sigma + 0.5)`.
 */
export function gaussianWeights(sigma: number, order: 0 | 1, truncate: number): Float64Array {
  const radius = Math.trunc(truncate * sigma + 0.5);
  const size = 2 * radius + 1;
  const phi = new Float64Array(size);
  let sum = 0;
  for (let i = 0; i < size; i++) {
    const x = i - radius;
    phi[i] = Math.exp((-0.5 / (sigma * sigma)) * x * x);
    sum += phi[i] ?? 0;
  }
  // The kernel is reversed for correlation: weight at offset t is kernel(−t).
  const out = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const x = i - radius;
    const p = (phi[i] ?? 0) / sum;
    out[size - 1 - i] = order === 0 ? p : (-x / (sigma * sigma)) * p;
  }
  return out;
}

/** `scipy.ndimage.gaussian_filter` with an order per axis ([along y, along x]). */
export function gaussianFilter(
  src: Plane,
  sigma: number,
  orders: readonly [0 | 1, 0 | 1],
  mode: EdgeMode,
  truncate = 4,
): Plane {
  const along0 = correlate1d(src, gaussianWeights(sigma, orders[0], truncate), 0, mode);
  return correlate1d(along0, gaussianWeights(sigma, orders[1], truncate), 1, mode, along0);
}

/**
 * One pixel of `scipy.ndimage.maximum_filter(size)` with mirrored edges: the greatest value of the
 * window of offsets −⌊size/2⌋ … size−⌊size/2⌋−1 around (x, y).
 */
export function maximumAt(src: Plane, size: number, x: number, y: number): number {
  const lo = -Math.floor(size / 2);
  let max = -Infinity;
  for (let dy = lo; dy < lo + size; dy++) {
    const row = reflectIndex(y + dy, src.height) * src.width;
    for (let dx = lo; dx < lo + size; dx++)
      max = Math.max(max, src.data[row + reflectIndex(x + dx, src.width)] ?? -Infinity);
  }
  return max;
}

// --- scikit-image ----------------------------------------------------------------------------

/** `skimage.filters.sobel` of an 8-bit image: the gradient magnitude √((sx² + sy²) / 2), image in 0–1. */
export function sobel(gray: Uint8Array, width: number, height: number): Plane {
  const image = plane(width, height);
  for (let i = 0; i < width * height; i++) image.data[i] = (gray[i] ?? 0) / 255;
  const smooth = new Float64Array([0.25, 0.5, 0.25]);
  const edge = new Float64Array([1, 0, -1]);
  const sy = correlate1d(correlate1d(image, edge, 0, "reflect"), smooth, 1, "reflect");
  const sx = correlate1d(correlate1d(image, smooth, 0, "reflect"), edge, 1, "reflect");
  const out = plane(width, height);
  for (let i = 0; i < width * height; i++) {
    const a = sy.data[i] ?? 0;
    const b = sx.data[i] ?? 0;
    out.data[i] = Math.sqrt((a * a + b * b) / 2);
  }
  return out;
}

/** A connected component of a mask (8-connected), with its pixel count and frame. */
export interface Component {
  readonly label: number;
  area: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 8-connected components, labelled from 1 in row-major order of their first pixel; 0 = background. */
export function components(mask: Mask): { labels: Int32Array; comps: Component[] } {
  const { width: w, height: h, data } = mask;
  const labels = new Int32Array(w * h);
  const comps: Component[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (data[start] !== 1 || labels[start] !== 0) continue;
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
          if (data[kk] === 1 && labels[kk] === 0) {
            labels[kk] = c.label;
            stack.push(kk);
          }
        }
      }
    }
  }
  return { labels, comps };
}

/** Thins a mask to one-pixel-wide lines (Zhang–Suen); scikit-image's own table differs on single pixels. */
export function skeletonize(mask: Mask): Mask {
  const { width: w, height: h } = mask;
  const img = new Uint8Array(mask.data);
  const at = (x: number, y: number): number =>
    x < 0 || y < 0 || x >= w || y >= h ? 0 : (img[y * w + x] ?? 0);
  const remove: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      remove.length = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (img[y * w + x] !== 1) continue;
          const p2 = at(x, y - 1);
          const p3 = at(x + 1, y - 1);
          const p4 = at(x + 1, y);
          const p5 = at(x + 1, y + 1);
          const p6 = at(x, y + 1);
          const p7 = at(x - 1, y + 1);
          const p8 = at(x - 1, y);
          const p9 = at(x - 1, y - 1);
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let a = 0;
          for (let i = 0; i < 8; i++) if (seq[i] === 0 && seq[i + 1] === 1) a++;
          if (a !== 1) continue;
          if (
            pass === 0
              ? p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0
              : p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0
          )
            continue;
          remove.push(y * w + x);
        }
      }
      for (const k of remove) img[k] = 0;
      if (remove.length > 0) changed = true;
    }
  }
  return { width: w, height: h, data: img };
}

/** A point of a polyline in pixels. */
export interface Px {
  readonly x: number;
  readonly y: number;
}

/** Ramer–Douglas–Peucker (`skimage.measure.approximate_polygon` for an open chain). */
export function approximatePolyline(points: readonly Px[], tolerance: number): Px[] {
  if (points.length < 3) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop() ?? [0, 0];
    const p = points[a];
    const q = points[b];
    if (p === undefined || q === undefined || b - a < 2) continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    let best = -1;
    let bestD = 0;
    for (let i = a + 1; i < b; i++) {
      const r = points[i];
      if (r === undefined) continue;
      const d =
        len === 0
          ? Math.hypot(r.x - p.x, r.y - p.y)
          : Math.abs(dy * (r.x - p.x) - dx * (r.y - p.y)) / len;
      if (d > bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0 && bestD > tolerance) {
      keep[best] = 1;
      stack.push([a, best], [best, b]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Length of a polyline. */
export function polylineLength(points: readonly Px[]): number {
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    if (p !== undefined && q !== undefined) s += Math.hypot(q.x - p.x, q.y - p.y);
  }
  return s;
}
