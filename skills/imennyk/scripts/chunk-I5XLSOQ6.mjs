// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  modelLines
} from "./chunk-LRDSFGHP.mjs";
import {
  fractionText,
  framePixels
} from "./chunk-QWSU7RHB.mjs";
import {
  openCaseDb,
  selectRows
} from "./chunk-IEUFTG5W.mjs";
import {
  caseRaw,
  localCase,
  localWorkspace
} from "./chunk-BKV6X7B2.mjs";
import {
  external_exports
} from "./chunk-IVKJXUEN.mjs";

// src/markup/node.ts
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// src/markup/correlate-wasm.ts
var BLOCK = 8;
function leb(value) {
  const out = [];
  let rest = value;
  while (rest > 127) {
    out.push(rest & 127 | 128);
    rest >>>= 7;
  }
  return [...out, rest];
}
var I32 = 127;
var V128 = 123;
var get = (local) => [32, local];
var set = (local) => [33, local];
var i32Const = (value) => [65, value];
var I32_ADD = [106];
var I32_SUB = [107];
var simd = (op) => [253, ...leb(op)];
var loadPair = (offset) => [...simd(0), 3, ...leb(offset)];
var LOAD_SPLAT = [...simd(10), 3, 0];
var storeFour = (offset) => [...simd(11), 2, ...leb(offset)];
var LOW_HALVES = [
  ...simd(13),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 18, 19, 20, 21, 22, 23]
];
var F64_ADD = simd(240);
var F64_SUB = simd(241);
var F64_MUL = simd(242);
var TO_F32 = simd(94);
var increase = (local, value) => [
  ...get(local),
  ...value,
  ...I32_ADD,
  ...set(local)
];
var decrease = (local, value) => [
  ...get(local),
  ...value,
  ...I32_SUB,
  ...set(local)
];
var countdown = (counter, body) => [
  ...[2, 64, 3, 64],
  // block, loop
  ...[...get(counter), 69, 13, 1],
  // leave the block when the counter is zero
  ...body,
  ...decrease(counter, i32Const(1)),
  ...[12, 0, 11, 11]
  // back to the loop; end, end
];
function kernelCode(order, minus) {
  const [src, srcStep, out, outStep, blocks, stride, weights, radius] = [0, 1, 2, 3, 4, 5, 6, 7];
  const [ahead, behind, weight, left] = [8, 9, 10, 11];
  const w = 12;
  const sums = [13, 14, 15, 16];
  const join3 = minus ? F64_SUB : F64_ADD;
  const at = (pointer, k) => [...get(pointer), ...loadPair(k * 16)];
  const tap = (sum, k) => order === "apart" ? [
    ...[...get(sum), ...get(w), ...at(ahead, k), ...F64_MUL, ...F64_ADD],
    ...[...get(w), ...at(behind, k), ...F64_MUL, ...join3, ...set(sum)]
  ] : [
    ...[...get(sum), ...get(w), ...at(ahead, k), ...at(behind, k), ...join3],
    ...[...F64_MUL, ...F64_ADD, ...set(sum)]
  ];
  const store = (low, high, offset) => [
    ...get(out),
    ...[...get(low), ...TO_F32, ...get(high), ...TO_F32, ...LOW_HALVES],
    ...storeFour(offset)
  ];
  return countdown(blocks, [
    ...[...get(weights), ...LOAD_SPLAT, ...set(w)],
    ...sums.flatMap((sum, k) => [...get(w), ...at(src, k), ...F64_MUL, ...set(sum)]),
    ...[...get(src), ...get(stride), ...I32_ADD, ...set(ahead)],
    ...[...get(src), ...get(stride), ...I32_SUB, ...set(behind)],
    ...[...get(weights), ...i32Const(8), ...I32_ADD, ...set(weight)],
    ...[...get(radius), ...set(left)],
    ...countdown(left, [
      ...[...get(weight), ...LOAD_SPLAT, ...set(w)],
      ...sums.flatMap(tap),
      ...increase(ahead, get(stride)),
      ...decrease(behind, get(stride)),
      ...increase(weight, i32Const(8))
    ]),
    ...store(13, 14, 0),
    ...store(15, 16, 16),
    ...increase(src, get(srcStep)),
    ...increase(out, get(outStep))
  ]);
}
var KERNELS = [
  { name: "apart+", order: "apart", minus: false },
  { name: "apart-", order: "apart", minus: true },
  { name: "paired+", order: "paired", minus: false },
  { name: "paired-", order: "paired", minus: true }
];
function moduleBytes() {
  const section = (id, content) => [id, ...leb(content.length), ...content];
  const vector = (items) => [...leb(items.length), ...items.flat()];
  const text = (s) => vector(Array.from(s, (c) => [c.charCodeAt(0)]));
  const params = Array.from({ length: 8 }, () => [I32]);
  const bodies = KERNELS.map((k) => {
    const locals = vector([
      [4, I32],
      [5, V128]
    ]);
    const body = [...locals, ...kernelCode(k.order, k.minus), 11];
    return [...leb(body.length), ...body];
  });
  return Uint8Array.from([
    ...[0, 97, 115, 109, 1, 0, 0, 0],
    ...section(1, vector([[96, ...vector(params), 0]])),
    ...section(3, vector(KERNELS.map(() => [0]))),
    ...section(5, vector([[0, 1]])),
    // one memory of one page, grown on demand
    ...section(
      7,
      vector([[...text("memory"), 2, 0], ...KERNELS.map((k, i) => [...text(k.name), 0, i])])
    ),
    ...section(10, vector(bodies))
  ]);
}
var isMemory = (value) => typeof value === "object" && value !== null && "buffer" in value && "grow" in value;
var isKernel = (value) => typeof value === "function";
var loaded;
function kernels() {
  if (loaded !== void 0) return loaded;
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(moduleBytes()));
  const { memory } = exports;
  if (!isMemory(memory)) throw new Error("the correlation module exports no memory");
  loaded = {
    memory,
    run(order, minus) {
      const kernel = exports[`${order}${minus ? "-" : "+"}`];
      if (!isKernel(kernel)) throw new Error("the correlation module lacks a kernel");
      return kernel;
    }
  };
  return loaded;
}
var PAGE = 65536;
function correlator(half, minus, direction2, blocks) {
  const { memory, run } = kernels();
  const radius = half.length - 1;
  const step = direction2 === "down" ? BLOCK : 1;
  const inputLength = blocks * BLOCK + 2 * radius * step;
  const weightsBytes = Math.ceil(half.length / 8) * 64;
  const inputBytes = Math.ceil(inputLength / 8) * 64;
  const outputLength = blocks * BLOCK;
  const missing = weightsBytes + inputBytes + outputLength * 4 - memory.buffer.byteLength;
  if (missing > 0) memory.grow(Math.ceil(missing / PAGE));
  new Float64Array(memory.buffer, 0, half.length).set(half);
  const kernel = run(direction2 === "down" ? "apart" : "paired", minus);
  const centre = weightsBytes + radius * step * 8;
  const output = weightsBytes + inputBytes;
  return {
    input: new Float64Array(memory.buffer, weightsBytes, inputLength),
    output: new Float32Array(memory.buffer, output, outputLength),
    run: () => {
      kernel(centre, BLOCK * 8, output, BLOCK * 4, blocks, step * 8, 0, radius);
    }
  };
}

// src/markup/raster.ts
function plane(width, height, data) {
  return { width, height, data: data ?? new Float32Array(width * height) };
}
var PRECISION_BITS = 32 - 8 - 2;
var ONE = 2 ** PRECISION_BITS;
function sinc(x) {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}
function lanczos(x) {
  return x > -3 && x < 3 ? sinc(x) * sinc(x / 3) : 0;
}
function coefficients(inSize, outSize) {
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
    const xmin = Math.max(Math.trunc(center - support + 0.5), 0);
    const xmax = Math.min(Math.trunc(center + support + 0.5), inSize) - xmin;
    let ww = 0;
    for (let x = 0; x < xmax; x++) {
      const w = lanczos((x + xmin - center + 0.5) * ss);
      k[x] = w;
      ww += w;
    }
    for (let x = 0; x < xmax; x++) {
      const w = ww === 0 ? k[x] ?? 0 : (k[x] ?? 0) / ww;
      weights[xx * ksize + x] = w < 0 ? Math.trunc(w * ONE - 0.5) : Math.trunc(w * ONE + 0.5);
    }
    bounds[xx * 2] = xmin;
    bounds[xx * 2 + 1] = xmax;
  }
  return { bounds, weights, ksize };
}
function clip8(ss) {
  const v = Math.floor(ss / ONE);
  return v < 0 ? 0 : v > 255 ? 255 : v;
}
function resizeLanczos(src, width, height, channels, outWidth, outHeight) {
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
            ss += (data[row + (x + xmin) * channels + ch] ?? 0) * (c.weights[xx * c.ksize + x] ?? 0);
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
function luma(rgb, width, height) {
  const out = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = rgb[i * 3] ?? 0;
    const g = rgb[i * 3 + 1] ?? 0;
    const b = rgb[i * 3 + 2] ?? 0;
    out[i] = Math.floor((r * 19595 + g * 38470 + b * 7471 + 32768) / 65536);
  }
  return out;
}
function tileAxis(size, tile) {
  const count = Math.max(1, Math.round(size / tile));
  const start = new Int32Array(count);
  const end = new Int32Array(count);
  const centre = new Float64Array(count);
  for (let t2 = 0; t2 < count; t2++) {
    start[t2] = Math.floor(t2 * size / count);
    end[t2] = Math.floor((t2 + 1) * size / count);
    centre[t2] = ((start[t2] ?? 0) + (end[t2] ?? 0)) / 2;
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
    if (pos <= c0 || c1 === void 0) {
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
var BINS = 256;
function tileMapping(hist, pixels, slope, out) {
  const limit = slope * pixels / BINS;
  let excess = 0;
  for (let v = 0; v < BINS; v++) excess += Math.max(0, (hist[v] ?? 0) - limit);
  const each = excess / BINS;
  let sum = 0;
  for (let v = 0; v < BINS; v++) {
    sum += Math.min(hist[v] ?? 0, limit) + each;
    out[v] = Math.min(255, Math.round(255 * sum / pixels));
  }
}
function clahe(data, width, height, channels, options) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1)
    throw new Error("the image needs a whole positive width and height");
  if (!Number.isInteger(channels) || channels < 1 || data.length !== width * height * channels)
    throw new Error(
      `a ${String(width)}\xD7${String(height)} image of ${String(channels)} channels needs ${String(width * height * channels)} bytes`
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
          maps.subarray(offset, offset + BINS)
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
function reflectIndex(i, n) {
  if (n === 1) return 0;
  const period = 2 * n;
  let k = i % period;
  if (k < 0) k += period;
  return k < n ? k : period - 1 - k;
}
function symmetry(weights) {
  const mirrored = (t) => weights[weights.length - 1 - t] ?? 0;
  if (weights.every((w, t) => w === mirrored(t))) return 1;
  return weights.every((w, t) => w === -mirrored(t)) ? -1 : 0;
}
function correlate1d(src, weights, axis, mode, into) {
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
  const half = weights.slice(r);
  if (axis === 1) {
    const blocks = Math.ceil(width / BLOCK);
    const { input: input2, output: output2, run: run2 } = correlator(half, sign < 0, "along", blocks);
    for (let y = 0; y < height; y++) {
      const base = y * width;
      input2.set(data.subarray(base, base + width), r);
      for (let i = 1; i <= r; i++) {
        const mirrored = mode === "reflect";
        input2[r - i] = mirrored ? data[base + reflectIndex(-i, width)] ?? 0 : 0;
        input2[r + width - 1 + i] = mirrored ? data[base + reflectIndex(width - 1 + i, width)] ?? 0 : 0;
      }
      run2();
      out.data.set(output2.subarray(0, width), base);
    }
    return out;
  }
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
function correlateAny(src, weights, axis, mode, out) {
  const { width, height } = src;
  const r = (weights.length - 1) / 2;
  const n = axis === 1 ? width : height;
  const lines2 = axis === 1 ? height : width;
  const step = axis === 1 ? 1 : width;
  const line = new Float64Array(n);
  for (let l = 0; l < lines2; l++) {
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
function gaussianWeights(sigma, order, truncate) {
  const radius = Math.trunc(truncate * sigma + 0.5);
  const size = 2 * radius + 1;
  const phi = new Float64Array(size);
  let sum = 0;
  for (let i = 0; i < size; i++) {
    const x = i - radius;
    phi[i] = Math.exp(-0.5 / (sigma * sigma) * x * x);
    sum += phi[i] ?? 0;
  }
  const out = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const x = i - radius;
    const p = (phi[i] ?? 0) / sum;
    out[size - 1 - i] = order === 0 ? p : -x / (sigma * sigma) * p;
  }
  return out;
}
function gaussianFilter(src, sigma, orders, mode, truncate = 4) {
  const along0 = correlate1d(src, gaussianWeights(sigma, orders[0], truncate), 0, mode);
  return correlate1d(along0, gaussianWeights(sigma, orders[1], truncate), 1, mode, along0);
}
function maximumAt(src, size, x, y) {
  const lo = -Math.floor(size / 2);
  let max = -Infinity;
  for (let dy = lo; dy < lo + size; dy++) {
    const row = reflectIndex(y + dy, src.height) * src.width;
    for (let dx = lo; dx < lo + size; dx++)
      max = Math.max(max, src.data[row + reflectIndex(x + dx, src.width)] ?? -Infinity);
  }
  return max;
}
function sobel(gray, width, height) {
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
function components(mask) {
  const { width: w, height: h, data } = mask;
  const labels = new Int32Array(w * h);
  const comps = [];
  const stack = [];
  for (let start = 0; start < w * h; start++) {
    if (data[start] !== 1 || labels[start] !== 0) continue;
    const c = { label: comps.length + 1, area: 0, x0: w, y0: h, x1: -1, y1: -1 };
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
function skeletonize(mask) {
  const { width: w, height: h } = mask;
  const img = new Uint8Array(mask.data);
  const at = (x, y) => x < 0 || y < 0 || x >= w || y >= h ? 0 : img[y * w + x] ?? 0;
  const remove = [];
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
          if (pass === 0 ? p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0 : p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0)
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
function approximatePolyline(points, tolerance) {
  if (points.length < 3) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop() ?? [0, 0];
    const p = points[a];
    const q = points[b];
    if (p === void 0 || q === void 0 || b - a < 2) continue;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    let best = -1;
    let bestD = 0;
    for (let i = a + 1; i < b; i++) {
      const r = points[i];
      if (r === void 0) continue;
      const d = len === 0 ? Math.hypot(r.x - p.x, r.y - p.y) : Math.abs(dy * (r.x - p.x) - dx * (r.y - p.y)) / len;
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
function polylineLength(points) {
  let s = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    if (p !== void 0 && q !== void 0) s += Math.hypot(q.x - p.x, q.y - p.y);
  }
  return s;
}

// src/markup/kraken/polygon.ts
var OFFSET = 8;
var BIAS = 150;
var MAX_COLUMNS = 600;
var MASK = 99999;
var SLACK = 2;
function obstacleMap(baselines, regionLabels, width, height) {
  const lines2 = new Int32Array(width * height);
  baselines.forEach((line, index) => {
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1];
      const q = line[i];
      if (p === void 0 || q === void 0) continue;
      const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) * 2));
      for (let s = 0; s <= steps; s++) {
        const x = Math.round(p.x + (q.x - p.x) * s / steps);
        const y = Math.round(p.y + (q.y - p.y) * s / steps);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < width && yy < height) lines2[yy * width + xx] = index + 1;
          }
        }
      }
    }
  });
  return { width, height, lines: lines2, regions: regionLabels };
}
function direction(line) {
  let dx = 0;
  let dy = 0;
  for (let i = 1; i < line.length; i++) {
    const p = line[i - 1];
    const q = line[i];
    if (p === void 0 || q === void 0) continue;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    dx += (q.x - p.x) * len;
    dy += (q.y - p.y) * len;
  }
  const n = Math.hypot(dx, dy);
  return n === 0 ? { x: 1, y: 0 } : { x: dx / n, y: dy / n };
}
function resample(line, step) {
  const total = polylineLength(line);
  const out = [];
  const count = Math.max(1, Math.round(total / step));
  let seg = 1;
  let segStart = 0;
  for (let k = 0; k <= count; k++) {
    const t = total * k / count;
    while (seg < line.length - 1) {
      const p2 = line[seg - 1];
      const q2 = line[seg];
      if (p2 === void 0 || q2 === void 0) break;
      const d2 = Math.hypot(q2.x - p2.x, q2.y - p2.y);
      if (segStart + d2 >= t) break;
      segStart += d2;
      seg++;
    }
    const p = line[seg - 1];
    const q = line[seg];
    if (p === void 0 || q === void 0) break;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    const f = d === 0 ? 0 : Math.min(1, Math.max(0, (t - segStart) / d));
    out.push({ x: p.x + f * (q.x - p.x), y: p.y + f * (q.y - p.y) });
  }
  return out;
}
function reach(x, y, nx, ny, self, region, ob) {
  const { width: w, height: h } = ob;
  let last = 0;
  for (let t = 1; ; t++) {
    const xi = Math.round(x + nx * t);
    const yi = Math.round(y + ny * t);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return last;
    const k = yi * w + xi;
    const other = ob.lines[k] ?? 0;
    if (other !== 0 && other !== self + 1) return last;
    if (region !== void 0 && ob.regions[k] !== region) return last;
    last = t;
  }
}
function seam(samples, normal, start, limit, feats) {
  const cols = samples.length;
  const lo = -SLACK;
  const hi = Math.max(
    lo + 1,
    Math.ceil(Math.max(...limit.map((l, j) => l - (start[j] ?? 0)))) + SLACK
  );
  const rows = hi - lo + 1;
  const energy = new Float64Array(cols * rows);
  let sum = 0;
  let count = 0;
  for (let j = 0; j < cols; j++) {
    const s = samples[j];
    if (s === void 0) continue;
    const s0 = start[j] ?? 0;
    const lim = (limit[j] ?? 0) - s0 + SLACK;
    for (let r2 = 0; r2 < rows; r2++) {
      const dist = lo + r2;
      if (dist > lim) {
        energy[j * rows + r2] = MASK;
        continue;
      }
      const xi = Math.round(s.x + normal.x * (s0 + dist));
      const yi = Math.round(s.y + normal.y * (s0 + dist));
      const v = xi < 0 || yi < 0 || xi >= feats.width || yi >= feats.height ? MASK : feats.data[yi * feats.width + xi] ?? 0;
      energy[j * rows + r2] = v;
      if (v !== MASK) {
        sum += v;
        count++;
      }
    }
  }
  const mean = count === 0 ? 0 : sum / count;
  for (let j = 0; j < cols; j++) {
    for (let r2 = 0; r2 < rows; r2++) {
      const k = j * rows + r2;
      if ((energy[k] ?? 0) !== MASK)
        energy[k] = (energy[k] ?? 0) + Math.abs(lo + r2) * (mean / BIAS);
    }
  }
  const cost = new Float64Array(cols * rows);
  const back = new Int32Array(cols * rows);
  for (let r2 = 0; r2 < rows; r2++) cost[r2] = energy[r2] ?? 0;
  for (let j = 1; j < cols; j++) {
    for (let r2 = 0; r2 < rows; r2++) {
      let best2 = Infinity;
      let arg = r2;
      for (let d = -1; d <= 1; d++) {
        const rr = r2 + d;
        if (rr < 0 || rr >= rows) continue;
        const c = cost[(j - 1) * rows + rr] ?? Infinity;
        if (c < best2) {
          best2 = c;
          arg = rr;
        }
      }
      cost[j * rows + r2] = best2 + (energy[j * rows + r2] ?? 0);
      back[j * rows + r2] = arg;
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
  const path = new Array(cols);
  for (let j = cols - 1; j >= 0; j--) {
    path[j] = r;
    r = back[j * rows + r] ?? r;
  }
  const values = path.map((v) => v + lo);
  const m = values.reduce((a, b) => a + b, 0) / cols;
  const sd = Math.sqrt(values.reduce((a, b) => a + (b - m) * (b - m), 0) / cols);
  return values.map((v, j) => {
    const c = Math.min(m + sd, Math.max(m - sd, v));
    const lim = (limit[j] ?? 0) - (start[j] ?? 0) + SLACK;
    return c > lim ? void 0 : (start[j] ?? 0) + c;
  });
}
function linePolygon(baselines, index, region, obstacles, feats) {
  const line = baselines[index];
  const first = line?.[0];
  const last = line?.at(-1);
  if (line === void 0 || first === void 0 || last === void 0 || line.length < 2)
    return void 0;
  const dir = direction(line);
  const up = { x: dir.y, y: -dir.x };
  const length = polylineLength(line);
  if (length < 1) return void 0;
  const step = Math.max(1, length / MAX_COLUMNS);
  const samples = resample(line, step).map((p) => ({
    x: p.x,
    y: p.y,
    up: reach(p.x, p.y, up.x, up.y, index, region, obstacles),
    down: reach(p.x, p.y, -up.x, -up.y, index, region, obstacles)
  }));
  if (samples.length < 2) return void 0;
  const upStart = samples.map((s) => Math.max(0, Math.min(OFFSET, s.up - 2)));
  const upper = seam(
    samples,
    up,
    upStart,
    samples.map((s) => s.up),
    feats
  );
  const lower = seam(
    samples,
    { x: -up.x, y: -up.y },
    samples.map(() => 0),
    samples.map((s) => s.down),
    feats
  );
  const half = Math.floor(OFFSET / 2);
  const toPoints = (rows, normal, limit) => rows.flatMap((r, j) => {
    const s = samples[j];
    if (r === void 0 || s === void 0) return [];
    const d = Math.max(0, Math.min(limit(s), r + half));
    return [{ x: s.x + normal.x * d, y: s.y + normal.y * d }];
  });
  const top = approximatePolyline(
    toPoints(upper, up, (s) => s.up),
    5
  );
  const bottom = approximatePolyline(
    toPoints(lower, { x: -up.x, y: -up.y }, (s) => s.down),
    5
  );
  if (top.length === 0 && bottom.length === 0) return void 0;
  const polygon = [first, ...top, last, ...bottom.reverse()].map((p) => ({
    x: Math.trunc(p.x),
    y: Math.trunc(p.y)
  }));
  return polygon.length >= 3 ? polygon : void 0;
}

// src/markup/kraken/vectorize.ts
function sato(map) {
  const { width, height } = map;
  const neg = plane(
    width,
    height,
    map.data.map((v) => -v)
  );
  const out = new Float32Array(width * height);
  const [gr, gc, rr, rc, cc] = [0, 1, 2, 3, 4].map(() => plane(width, height));
  if (!gr || !gc || !rr || !rc || !cc) throw new Error("the ridge filter needs five maps");
  for (let sigma = 1; sigma < 10; sigma += 2) {
    const sd = sigma / Math.SQRT2;
    const g = gaussianWeights(sd, 0, 8);
    const d = gaussianWeights(sd, 1, 8);
    const gauss = (t, a, b, into) => correlate1d(correlate1d(t, a, 0, "constant", into), b, 1, "constant", into).data;
    gauss(neg, d, g, gr);
    gauss(neg, g, d, gc);
    const hrr = gauss(gr, d, g, rr);
    const hrc = gauss(gr, g, d, rc);
    const hcc = gauss(gc, g, d, cc);
    const s2 = sigma * sigma;
    for (let i = 0; i < width * height; i++) {
      const yy = hrr[i] ?? 0;
      const xx = hcc[i] ?? 0;
      const xy = hrc[i] ?? 0;
      const half = (yy - xx) / 2;
      const largest = (yy + xx) / 2 + Math.sqrt(xy * xy + half * half);
      const v = s2 * Math.max(0, largest);
      if (v > (out[i] ?? 0)) out[i] = v;
    }
  }
  return { width, height, data: out };
}
function endPoints(skel) {
  const { width: w, height: h, data } = skel;
  const out = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[y * w + x] !== 1) continue;
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h && data[yy * w + xx] === 1) n++;
        }
      }
      if (n === 1) out.push(y * w + x);
    }
  }
  return out;
}
var MAX_ENDPOINTS = 400;
var MAX_ENDPOINTS_PER_CC = 10;
function filterEndPoints(ends, skel) {
  if (ends.length <= MAX_ENDPOINTS) return ends;
  const { labels, comps } = components(skel);
  const perCc = /* @__PURE__ */ new Map();
  for (const k of ends) {
    const l = labels[k] ?? 0;
    perCc.set(l, (perCc.get(l) ?? 0) + 1);
  }
  let valid = new Set([...perCc].filter(([, n]) => n <= MAX_ENDPOINTS_PER_CC).map(([l]) => l));
  const remaining = [...valid].reduce((s, l) => s + (perCc.get(l) ?? 0), 0);
  if (remaining > MAX_ENDPOINTS) {
    const sorted = [...valid].sort(
      (a, b) => (comps[b - 1]?.area ?? 0) - (comps[a - 1]?.area ?? 0) || a - b
    );
    const budget = /* @__PURE__ */ new Set();
    let used = 0;
    for (const l of sorted) {
      const n = perCc.get(l) ?? 0;
      if (used + n > MAX_ENDPOINTS) break;
      budget.add(l);
      used += n;
    }
    valid = budget;
  }
  return ends.filter((k) => valid.has(labels[k] ?? 0));
}
function skeletonPaths(skel, ends) {
  const { width: w, height: h, data } = skel;
  const owner = new Int32Array(w * h).fill(-1);
  const parent = new Int32Array(w * h).fill(-1);
  const queue = [];
  ends.forEach((k, i) => {
    owner[k] = i;
    queue.push(k);
  });
  const contacts = /* @__PURE__ */ new Map();
  for (const k of queue) {
    const x = k % w;
    const y = (k - x) / w;
    const mine = owner[k] ?? -1;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const kk = yy * w + xx;
        if (data[kk] !== 1) continue;
        const theirs = owner[kk] ?? -1;
        if (theirs === -1) {
          owner[kk] = mine;
          parent[kk] = k;
          queue.push(kk);
        } else if (theirs !== mine) {
          const key = `${String(Math.min(mine, theirs))},${String(Math.max(mine, theirs))}`;
          if (!contacts.has(key)) contacts.set(key, [k, kk]);
        }
      }
    }
  }
  const trace = (k) => {
    const out = [];
    for (let c = k; c !== -1; c = parent[c] ?? -1) out.push({ x: c % w, y: Math.floor(c / w) });
    return out.reverse();
  };
  return [...contacts.values()].map(([a, b]) => [...trace(a), ...trace(b).reverse()]);
}
function extendToBlob(line, labels, areas, w, h) {
  const first = line[0];
  const second = line[1];
  if (first === void 0 || second === void 0) return line;
  const label = labels[first.y * w + first.x] ?? 0;
  if (label === 0 || (areas[label - 1] ?? 0) < 6) return line;
  if (line.some((p) => labels[p.y * w + p.x] !== label)) return line;
  const walk = (from, toward) => {
    const dx = from.x - toward.x;
    const dy = from.y - toward.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return from;
    const reach2 = 10 * len;
    let last = from;
    for (let t = 0.5; t <= reach2; t += 0.5) {
      const x = Math.trunc(from.x + dx / len * t);
      const y = Math.trunc(from.y + dy / len * t);
      if (x < 0 || y < 0 || x >= w || y >= h || labels[y * w + x] !== label) break;
      last = { x, y };
    }
    return last;
  };
  const out = [...line];
  out[0] = walk(first, second);
  const end = line.at(-1);
  const beforeEnd = line.at(-2);
  if (end !== void 0 && beforeEnd !== void 0) out[out.length - 1] = walk(end, beforeEnd);
  return out;
}
function vectorizeLines(maps, threshold = 0.17, minLength = 5) {
  const { width: w, height: h } = maps.baseline;
  const ridge = sato(maps.baseline);
  const bin = { width: w, height: h, data: new Uint8Array(w * h) };
  for (let i = 0; i < w * h; i++) bin.data[i] = (ridge.data[i] ?? 0) > threshold ? 1 : 0;
  const skel = skeletonize(bin);
  const ends = filterEndPoints(endPoints(skel), skel);
  if (ends.length < 2) return [];
  const paths = skeletonPaths(skel, ends).map((p) => approximatePolyline(p, 3));
  const blobs = components(bin);
  const areas = blobs.comps.map((c) => c.area);
  const extended = paths.map((p) => extendToBlob(p, blobs.labels, areas, w, h));
  const marker = (p) => maximumAt(maps.start, 20, p.x, p.y) - maximumAt(maps.end, 20, p.x, p.y);
  const out = [];
  for (let line of extended) {
    const l = line[0];
    const r = line.at(-1);
    if (l === void 0 || r === void 0) continue;
    const ml = marker(l);
    const mr = marker(r);
    if (ml > 0.2 && mr < -0.2) {
    } else if (ml < -0.2 && mr > 0.2) {
      line = [...line].reverse();
    } else if (l.x > r.x) {
      line = [...line].reverse();
    }
    if (polylineLength(line) >= minLength) out.push(line);
  }
  return out;
}
function vectorizeRegions(map, threshold = 0.5) {
  const { width: w, height: h } = map;
  const bin = { width: w, height: h, data: new Uint8Array(w * h) };
  for (let i = 0; i < w * h; i++) bin.data[i] = (map.data[i] ?? 0) > threshold ? 1 : 0;
  const { labels, comps } = components(bin);
  const frames = comps.filter((c) => c.area >= 4).map((c) => ({ id: c.label, x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 }));
  return { labels, width: w, frames };
}
function midpoint(line) {
  const half = polylineLength(line) / 2;
  let s = 0;
  for (let i = 1; i < line.length; i++) {
    const p = line[i - 1];
    const q = line[i];
    if (p === void 0 || q === void 0) continue;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (s + d >= half && d > 0) {
      const t = (half - s) / d;
      return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) };
    }
    s += d;
  }
  return line[0] ?? { x: 0, y: 0 };
}
function regionOf(line, regions) {
  const m = midpoint(line);
  const id = regions.labels[Math.round(m.y) * regions.width + Math.round(m.x)] ?? 0;
  return regions.frames.some((f) => f.id === id) ? id : void 0;
}

// src/markup/kraken/order.ts
function partialOrder(boxes) {
  const n = boxes.length;
  const order = new Uint8Array(n * n);
  const xOverlaps = (u, v) => u.x0 < v.x1 && u.x1 > v.x0;
  const above = (u, v) => u.y0 < v.y0;
  const leftOf = (u, v) => u.x1 < v.x0;
  const separates = (w, u, v) => {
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
function topsort(order, n) {
  const visited = new Uint8Array(n);
  const out = [];
  const visit = (k) => {
    if (visited[k] === 1) return;
    visited[k] = 1;
    for (let i = 0; i < n; i++) if (order[i * n + k] === 1) visit(i);
    out.push(k);
  };
  for (let k = 0; k < n; k++) visit(k);
  return out;
}
function spanOf(line) {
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
function readingOrder(baselines, regions) {
  const inRegion = /* @__PURE__ */ new Map();
  const blocks = [];
  const blockOf = [];
  baselines.forEach((line, index) => {
    const id = regionOf(line, regions);
    if (id === void 0) {
      blocks.push(spanOf(line));
      blockOf.push({ kind: "line", index });
    } else {
      const list = inRegion.get(id) ?? [];
      list.push({ index, span: spanOf(line) });
      inRegion.set(id, list);
    }
  });
  const intra = /* @__PURE__ */ new Map();
  for (const frame of regions.frames) {
    const lines2 = inRegion.get(frame.id);
    if (lines2 === void 0 || lines2.length === 0) continue;
    const order = partialOrder(lines2.map((l) => l.span));
    intra.set(
      frame.id,
      topsort(order, lines2.length).map((i) => lines2[i]?.index ?? -1)
    );
    blocks.push({ y0: frame.y0, y1: frame.y1, x0: frame.x0, x1: frame.x1 });
    blockOf.push({ kind: "region", id: frame.id });
  }
  const out = [];
  for (const b of topsort(partialOrder(blocks), blocks.length)) {
    const block = blockOf[b];
    if (block === void 0) continue;
    if (block.kind === "line") out.push(block.index);
    else out.push(...intra.get(block.id) ?? []);
  }
  return out;
}

// src/markup/segmenter.ts
var MILLION = 1e6;
function millionths(value) {
  if (!Number.isFinite(value))
    throw new Error(`a coordinate must be a number, got ${String(value)}`);
  return Math.round(Math.min(1, Math.max(0, value)) * MILLION);
}
function frameOf(points) {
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
function dedupe(points) {
  const out = [];
  for (const p of points) {
    const last2 = out.at(-1);
    if (last2?.x !== p.x || last2.y !== p.y) out.push(p);
  }
  const first = out[0];
  const last = out.at(-1);
  if (out.length > 1 && first !== void 0 && first.x === last?.x && first.y === last.y) out.pop();
  return out;
}
function finalize(raw) {
  const frames = /* @__PURE__ */ new Map();
  const counters = /* @__PURE__ */ new Map();
  const out = [];
  for (const s of raw) {
    let poly = s.polygon.map((p) => ({ x: millionths(p.x), y: millionths(p.y) }));
    if (s.parentKey !== null) {
      const parent = frames.get(s.parentKey);
      if (parent === void 0) continue;
      poly = poly.map((p) => ({
        x: Math.min(parent.x1, Math.max(parent.x0, p.x)),
        y: Math.min(parent.y1, Math.max(parent.y0, p.y))
      }));
    }
    poly = dedupe(poly);
    const f = frameOf(poly);
    if (poly.length < 3 || f.x0 >= f.x1 || f.y0 >= f.y1) continue;
    if (frames.has(s.key)) throw new Error(`duplicate segment key \xAB${s.key}\xBB`);
    frames.set(s.key, f);
    const ord = (counters.get(s.parentKey) ?? 0) + 1;
    counters.set(s.parentKey, ord);
    const toPoint = (p) => ({
      x: p.x / MILLION,
      y: p.y / MILLION
    });
    out.push({
      key: s.key,
      kind: s.kind,
      parentKey: s.parentKey,
      ord,
      polygon: poly.map(toPoint),
      ...s.baseline === void 0 ? {} : { baseline: s.baseline.map((p) => toPoint({ x: millionths(p.x), y: millionths(p.y) })) }
    });
  }
  return out;
}

// src/markup/blla.ts
var BLLA_IMPLEMENTATION = "1.1";
var BLLA_INPUT_HEIGHT = 1800;
var EQUALIZE_SLOPE = 3;
function equalizeTile(inputHeight) {
  return Math.max(8, Math.round(inputHeight / 72));
}
var START = 0;
var END = 1;
var BASELINE = 2;
var REGION = 3;
function bllaTool(modelFingerprint, options = {}) {
  const inputHeight = options.inputHeight ?? BLLA_INPUT_HEIGHT;
  if (!/^[0-9a-f]{12,64}$/u.test(modelFingerprint))
    throw new Error(
      "the model fingerprint is the hex sha256 of the weights (12 characters or more)"
    );
  const height = inputHeight === BLLA_INPUT_HEIGHT ? "" : ` h${String(inputHeight)}`;
  const equalize = options.equalize === false ? " noeq" : "";
  return `imennyk-blla ${BLLA_IMPLEMENTATION} sha256:${modelFingerprint.slice(0, 12)}${height}${equalize}`;
}
function prepare(image, outHeight, equalize) {
  const { width, height, channels, data } = image;
  if (width < 1 || height < 1 || data.length !== width * height * channels)
    throw new Error(
      `a ${String(width)}\xD7${String(height)} image needs ${String(width * height * channels)} bytes`
    );
  let rgb = data;
  if (channels === 1) {
    rgb = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const v = data[i] ?? 0;
      rgb[i * 3] = v;
      rgb[i * 3 + 1] = v;
      rgb[i * 3 + 2] = v;
    }
  }
  const outWidth = Math.trunc(width * outHeight / height);
  if (outWidth < 1) throw new Error("the image is too narrow for its height");
  const resized = resizeLanczos(rgb, width, height, 3, outWidth, outHeight);
  return {
    rgb: equalize ? clahe(resized, outWidth, outHeight, 3, {
      tile: equalizeTile(outHeight),
      slope: EQUALIZE_SLOPE
    }) : resized,
    width: outWidth,
    height: outHeight
  };
}
function tensorOf(p) {
  const n = p.width * p.height;
  let max = 0;
  for (const v of p.rgb) if (v > max) max = v;
  const top = max / 255;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) input[c * n + i] = top - (p.rgb[i * 3 + c] ?? 0) / 255;
  }
  return input;
}
function heatmap(out, channel, width, height) {
  const p = plane(width, height);
  const base = channel * out.width * out.height;
  const row = new Float32Array(out.width);
  let done = -1;
  for (let y = 0; y < height; y++) {
    const sy = Math.min(out.height - 1, Math.floor(y * out.height / height));
    if (sy === done) {
      p.data.copyWithin(y * width, (y - 1) * width, y * width);
      continue;
    }
    for (let sx = 0; sx < out.width; sx++)
      row[sx] = 1 / (1 + Math.exp(-(out.data[base + sy * out.width + sx] ?? 0)));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(out.width - 1, Math.floor(x * out.width / width));
      p.data[y * width + x] = row[sx] ?? 0;
    }
    done = sy;
  }
  return p;
}
function createBllaSegmenter(run, modelFingerprint, options = {}) {
  const inputHeight = options.inputHeight ?? BLLA_INPUT_HEIGHT;
  const equalize = options.equalize ?? true;
  if (!Number.isInteger(inputHeight) || inputHeight < 16)
    throw new Error("the input height is a whole number of 16 or more");
  const tool = bllaTool(modelFingerprint, options);
  return {
    tool,
    async segment(image) {
      const p = prepare(image, inputHeight, equalize);
      const out = await run(tensorOf(p), p.height, p.width);
      if (out.channels < 4 || out.width < 1 || out.height < 1 || out.data.length < out.channels * out.width * out.height)
        throw new Error(
          "the network must return at least 4 channels (start, end, baseline, region)"
        );
      const W = p.width;
      const H = p.height;
      const baselines = vectorizeLines({
        start: heatmap(out, START, W, H),
        end: heatmap(out, END, W, H),
        baseline: heatmap(out, BASELINE, W, H)
      });
      const regions = vectorizeRegions(heatmap(out, REGION, W, H));
      const feats = gaussianFilter(sobel(luma(p.rgb, W, H), W, H), 0.5, [0, 0], "reflect");
      const obstacles = obstacleMap(baselines, regions.labels, W, H);
      const lines2 = baselines.flatMap((baseline, index) => {
        const polygon = linePolygon(
          baselines,
          index,
          regionOf(baseline, regions),
          obstacles,
          feats
        );
        return polygon === void 0 ? [] : [{ baseline, polygon }];
      });
      const order = readingOrder(
        lines2.map((l) => l.baseline),
        regions
      );
      const norm = (q) => ({
        x: q.x / W,
        y: q.y / H
      });
      const raw = order.flatMap((i, n) => {
        const l = lines2[i];
        return l === void 0 ? [] : [
          {
            key: `s${String(n + 1)}`,
            kind: "line",
            parentKey: null,
            polygon: l.polygon.map(norm),
            baseline: l.baseline.map(norm)
          }
        ];
      });
      return { tool, segments: finalize(raw) };
    }
  };
}

// src/markup/node.ts
var RUNTIME_PACKAGES = { "onnxruntime-node": "1.31.1", sharp: "0.35.6" };
function installCommand(runtimeDir2) {
  const specs = Object.entries(RUNTIME_PACKAGES).map(([name, version]) => `${name}@${version}`);
  return `npm install --prefix ${JSON.stringify(runtimeDir2)} ${specs.join(" ")}`;
}
var MissingRuntime = class extends Error {
};
function isNotFound(error) {
  if (!(error instanceof Error) || !("code" in error)) return false;
  return error.code === "ERR_MODULE_NOT_FOUND" || error.code === "MODULE_NOT_FOUND";
}
async function fromRuntime(name, runtimeDir2) {
  let path;
  try {
    path = createRequire(join(runtimeDir2, "package.json")).resolve(name);
  } catch {
    throw new MissingRuntime(
      `${name} is needed (markup, read-batch prepare) and was found neither beside the script nor in ${runtimeDir2}; install it with:
  ${installCommand(runtimeDir2)}`
    );
  }
  return await import(pathToFileURL(path).href);
}
function field(value, key) {
  return typeof value === "object" && value !== null && key in value ? value[key] : void 0;
}
async function loadSharp(runtimeDir2) {
  try {
    return (await import("sharp")).default;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
  const mod = await fromRuntime("sharp", runtimeDir2);
  const fn = field(mod, "default") ?? mod;
  if (typeof fn !== "function") throw new Error(`${runtimeDir2}: sharp does not export a function`);
  return fn;
}
async function loadOrt(runtimeDir2) {
  try {
    return await import("onnxruntime-node");
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
  const mod = await fromRuntime("onnxruntime-node", runtimeDir2);
  const ns = typeof field(mod, "InferenceSession") === "function" ? mod : field(mod, "default");
  if (typeof field(ns, "InferenceSession") !== "function" || typeof field(ns, "Tensor") !== "function")
    throw new Error(`${runtimeDir2}: onnxruntime-node has no InferenceSession`);
  return ns;
}
async function sharpCodec(runtimeDir2) {
  const sharp = await loadSharp(runtimeDir2);
  return {
    async decode(bytes) {
      const { data, info } = await sharp(bytes, { autoOrient: false }).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
      if (info.channels !== 3)
        throw new Error(`the decoded scan has ${String(info.channels)} channels, expected 3`);
      return { width: info.width, height: info.height, channels: 3, data: new Uint8Array(data) };
    },
    async crop(bytes, frame) {
      const meta = await sharp(bytes, { autoOrient: false }).metadata();
      const rect = framePixels(frame, meta.width, meta.height);
      const width = Math.max(1, Math.min(rect.w, meta.width - rect.x));
      const height = Math.max(1, Math.min(rect.h, meta.height - rect.y));
      const out = await sharp(bytes, { autoOrient: false }).extract({ left: rect.x, top: rect.y, width, height }).jpeg({ quality: 90 }).toBuffer();
      return new Uint8Array(out);
    }
  };
}
var INTRA_OP_THREADS = 4;
async function onnxRunner(modelBytes, runtimeDir2) {
  const ort = await loadOrt(runtimeDir2);
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ["cpu"],
    intraOpNumThreads: INTRA_OP_THREADS,
    interOpNumThreads: 1,
    executionMode: "sequential",
    graphOptimizationLevel: "all"
  });
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  if (inputName === void 0 || outputName === void 0)
    throw new Error("the model has no input or no output");
  return {
    async run(input, height, width) {
      const result = await session.run({
        [inputName]: new ort.Tensor("float32", input, [1, 3, height, width])
      });
      const out = result[outputName];
      const data = out?.data;
      const [batch, channels, h, w] = out?.dims ?? [];
      if (!(data instanceof Float32Array) || batch !== 1 || channels === void 0 || h === void 0 || w === void 0)
        throw new Error("the model must return float32 [1, channels, height, width]");
      return { data, channels, height: h, width: w };
    },
    close: () => session.release()
  };
}
function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}
function md5Hex(bytes) {
  return createHash("md5").update(bytes).digest("hex");
}
async function openBllaSegmenter(modelPath2, runtimeDir2, options = {}) {
  const bytes = new Uint8Array(readFileSync(modelPath2));
  const { run, close } = await onnxRunner(bytes, runtimeDir2);
  return { segmenter: createBllaSegmenter(run, sha256Hex(bytes), options), close };
}

// src/markup/command.ts
import { existsSync, writeFileSync } from "node:fs";
import { join as join2, resolve } from "node:path";
import { parseArgs } from "node:util";

// src/markup/bank.ts
var scanRow = external_exports.object({
  id: external_exports.number(),
  name: external_exports.string(),
  width: external_exports.number(),
  height: external_exports.number(),
  md5: external_exports.string().nullable()
});
function listScans(db) {
  return selectRows(db, scanRow, "select id, name, width, height, md5 from scan order by id");
}
function modelLayoutVersion(db, scanId, tool) {
  return selectRows(
    db,
    external_exports.object({ version: external_exports.number() }),
    "select version from layout where scan_id = ? and origin = 'model' and tool = ? order by version limit 1",
    [scanId, tool]
  )[0]?.version;
}
function polygonShape(polygon) {
  const m = polygon.map((p) => [millionths(p.x), millionths(p.y)]);
  const xs = m.map(([x]) => x);
  const ys = m.map(([, y]) => y);
  return {
    polygon: `[${m.map(([x, y]) => `[${fractionText(x)},${fractionText(y)}]`).join(",")}]`,
    x0: Math.min(...xs) / 1e6,
    y0: Math.min(...ys) / 1e6,
    x1: Math.max(...xs) / 1e6,
    y1: Math.max(...ys) / 1e6
  };
}
function writeModelLayout(db, input) {
  const md5 = input.md5.toLowerCase();
  if (!/^[0-9a-f]{32}$/u.test(md5)) throw new Error(`not an md5: \xAB${input.md5}\xBB`);
  const scan = selectRows(
    db,
    scanRow,
    "select id, name, width, height, md5 from scan where id = ?",
    [input.scanId]
  )[0];
  if (scan === void 0) throw new Error(`unknown scan ${String(input.scanId)}`);
  if (scan.width !== input.width || scan.height !== input.height)
    throw new Error(
      `scan ${scan.name}: the image is ${String(input.width)}\xD7${String(input.height)}, the bank has ${String(scan.width)}\xD7${String(scan.height)}`
    );
  if (scan.md5 !== null && scan.md5.toLowerCase() !== md5)
    throw new Error(
      `scan ${scan.name}: the file has md5 ${md5}, the bank has ${scan.md5}: the scan changed`
    );
  const tool = input.result.tool;
  const known = modelLayoutVersion(db, scan.id, tool);
  if (known !== void 0) return { status: "skipped", version: known };
  db.exec("savepoint model_layout");
  try {
    if (scan.md5 === null) db.prepare("update scan set md5 = ? where id = ?").run(md5, scan.id);
    const version = (selectRows(
      db,
      external_exports.object({ v: external_exports.number() }),
      "select coalesce(max(version), 0) as v from layout where scan_id = ?",
      [scan.id]
    )[0]?.v ?? 0) + 1;
    const layoutId = Number(
      db.prepare(
        "insert into layout (scan_id, version, origin, tool, created_at) values (?, ?, 'model', ?, ?)"
      ).run(scan.id, version, tool, input.createdAt).lastInsertRowid
    );
    const insert = db.prepare(
      `insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text, run_id)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, null, null)`
    );
    const ids = /* @__PURE__ */ new Map();
    for (const s of input.result.segments) {
      const parent = s.parentKey === null ? null : ids.get(s.parentKey);
      if (parent === void 0)
        throw new Error(
          `segment ${s.key}: its parent ${String(s.parentKey)} comes later or is missing`
        );
      const shape = polygonShape(s.polygon);
      const id = Number(
        insert.run(
          layoutId,
          s.kind,
          parent,
          s.ord,
          shape.polygon,
          shape.x0,
          shape.y0,
          shape.x1,
          shape.y1
        ).lastInsertRowid
      );
      ids.set(s.key, id);
    }
    db.exec("release model_layout");
    return { status: "written", layoutId, version, segments: ids.size };
  } catch (error) {
    db.exec("rollback to model_layout");
    db.exec("release model_layout");
    throw error;
  }
}
function segmentPlace(db, segmentId) {
  const row = selectRows(
    db,
    external_exports.object({
      scan_id: external_exports.number(),
      x0: external_exports.number().nullable(),
      y0: external_exports.number().nullable(),
      x1: external_exports.number().nullable(),
      y1: external_exports.number().nullable()
    }),
    "select l.scan_id, s.x0, s.y0, s.x1, s.y1 from segment s join layout l on l.id = s.layout_id where s.id = ?",
    [segmentId]
  )[0];
  if (row === void 0) return void 0;
  const scan = listScans(db).find((s) => s.id === row.scan_id);
  if (scan === void 0) return void 0;
  const { x0, y0, x1, y1 } = row;
  return {
    scan,
    frame: x0 === null || y0 === null || x1 === null || y1 === null ? null : { x0, y0, x1, y1 }
  };
}

// src/markup/command.ts
var HELP = {
  "": `usage: markup <command> [options]
  run <case> [scan\u2026]              mark up the scans of a case with the line segmenter
  crop <case> <segment> <file>    cut the frame of a segment out of its scan into a JPEG
  lines <case> <scan>             the lines of the model's markup of a scan, for a reading

  <case> is a case folder or the key of a case of the workspace. Every command takes --help
  and --json. Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  run: `usage: markup run <case> [scan\u2026] [--model FILE] [--runtime DIR] [--no-equalize]
                  [--workspace DIR] [--json]
  Finds the text lines of every scan of the bank (or of the scans named) whose file is among the
  raw files of the case (<scan name>.jpg, .jpeg, .png or .webp), and writes them into the bank as
  a new layout with origin 'model'; fills in the md5 of the scan. A scan already marked up by the
  same tool (same implementation, same weights, same equalization) is skipped; a scan whose file
  is not the size or the md5 the bank has is refused.
  The contrast of a scan is equalized (CLAHE) before the network, so that pale ink is found;
  --no-equalize switches it off, and the tool's name then ends in "noeq".
  The model is --model, then $IMENNYK_BLLA_MODEL, then the blla.onnx that comes with the skill
  (skills/imennyk/assets/blla.onnx; see docs/markup.md).
  onnxruntime-node and sharp come from node_modules, or else from the runtime folder: --runtime,
  then $IMENNYK_RUNTIME, then $XDG_CACHE_HOME/imennyk/runtime (~/.cache/imennyk/runtime).`,
  crop: `usage: markup crop <case> <segment id> <file> [--runtime DIR] [--workspace DIR] [--json]
  Writes the rectangle of the segment's frame on its scan to <file> as a JPEG.`,
  lines: `usage: markup lines <case> <scan> [--workspace DIR] [--json]
  Prints the lines of the latest layout of the model of the scan in reading order: the segment
  id a reading names in \`lines[].segment\`, the order and the frame in pixels of the scan
  (x y w\xD7h). Needs neither the model nor the runtime folder.`
};
var UsageError = class extends Error {
};
function cacheDir(place) {
  const xdg = place.env.XDG_CACHE_HOME;
  return join2(xdg !== void 0 && xdg !== "" ? xdg : join2(place.home, ".cache"), "imennyk");
}
function nonEmpty(value) {
  return value === void 0 || value === "" ? void 0 : value;
}
function modelPath(flag, place, bundled) {
  return resolve(place.cwd, flag ?? nonEmpty(place.env.IMENNYK_BLLA_MODEL) ?? bundled);
}
function runtimeDir(flag, place) {
  return resolve(
    place.cwd,
    flag ?? nonEmpty(place.env.IMENNYK_RUNTIME) ?? join2(cacheDir(place), "runtime")
  );
}
var IMAGE = /\.(jpe?g|png|webp)$/iu;
function scanFile(store, scan) {
  const files = store.list().filter((f) => IMAGE.test(f) && f.replace(/\.[^.]+$/u, "") === scan);
  return files.toSorted(
    (a, b) => Number(!/\.jpg$/iu.test(a)) - Number(!/\.jpg$/iu.test(b)) || a.localeCompare(b)
  )[0];
}
function describe(o) {
  switch (o.status) {
    case "written":
      return `${o.scan}: layout v${String(o.version)}, ${String(o.segments)} lines`;
    case "skipped":
      return o.reason === "marked" ? `${o.scan}: skipped, already marked up by this tool (layout v${String(o.version ?? 0)})` : `${o.scan}: skipped, no raw file`;
    case "failed":
      return `${o.scan}: failed: ${o.message}`;
  }
}
function openCase(arg, values, io) {
  const location = localCase(arg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank))
    throw new Error(`no bank at ${location.bank}: run \`indexing init\` first`);
  return { bank: location.bank, raw: caseRaw(location.dir, location.raw) };
}
async function openTools(values, io) {
  const model = modelPath(values.model, io, io.bundledModel);
  if (!existsSync(model))
    throw new Error(
      `no model at ${model}: the skill comes with assets/blla.onnx; pass --model or set IMENNYK_BLLA_MODEL to use another (docs/markup.md)`
    );
  const runtime = runtimeDir(values.runtime, io);
  const codec = await io.openCodec(runtime);
  return {
    codec,
    segmenter: await io.openSegmenter(model, runtime, { equalize: values.equalize })
  };
}
async function markScan(db, scan, bytes, tools, io) {
  const { segmenter } = tools.segmenter;
  const done = modelLayoutVersion(db, scan.id, segmenter.tool);
  if (done !== void 0)
    return { scan: scan.name, status: "skipped", reason: "marked", version: done };
  try {
    const image = await tools.codec.decode(bytes);
    const written = writeModelLayout(db, {
      scanId: scan.id,
      md5: md5Hex(bytes),
      width: image.width,
      height: image.height,
      result: await segmenter.segment(image),
      createdAt: io.now()
    });
    return written.status === "written" ? { scan: scan.name, status: "written", version: written.version, segments: written.segments } : { scan: scan.name, status: "skipped", reason: "marked", version: written.version };
  } catch (error) {
    if (error instanceof MissingRuntime) throw error;
    return {
      scan: scan.name,
      status: "failed",
      message: error instanceof Error ? error.message : "failed"
    };
  }
}
async function runScans(caseArg, names, values, io) {
  const { bank, raw } = openCase(caseArg, values, io);
  const db = openCaseDb(bank);
  try {
    const all = listScans(db);
    const unknown = names.filter((n) => !all.some((s) => s.name === n));
    if (unknown.length > 0)
      throw new UsageError(`no such scans in the bank: ${unknown.join(", ")}`);
    const scans = names.length === 0 ? all : all.filter((s) => names.includes(s.name));
    const files = new Map(scans.map((s) => [s.name, scanFile(raw, s.name)]));
    const outcomes = [];
    const record = (o) => {
      outcomes.push(o);
      if (!values.json) io.stdout(`${describe(o)}
`);
    };
    const opened = [...files.values()].some((f) => f !== void 0) ? await openTools(values, io) : void 0;
    try {
      for (const scan of scans) {
        const file = files.get(scan.name);
        if (file === void 0 || opened === void 0) {
          record({ scan: scan.name, status: "skipped", reason: "no-file" });
          continue;
        }
        record(await markScan(db, scan, raw.read(file), opened, io));
      }
    } finally {
      await opened?.segmenter.close();
    }
    const failed = outcomes.filter((o) => o.status === "failed").length;
    if (values.json) io.stdout(`${JSON.stringify({ bank, scans: outcomes })}
`);
    else if (outcomes.length === 0) io.stdout("the bank has no scans\n");
    return failed > 0 ? 1 : 0;
  } finally {
    db.close();
  }
}
async function crop(caseArg, id, file, values, io) {
  if (!/^[1-9][0-9]*$/u.test(id))
    throw new UsageError(`a segment id is a whole number, got \xAB${id}\xBB`);
  const { bank, raw } = openCase(caseArg, values, io);
  const db = openCaseDb(bank);
  try {
    const place = segmentPlace(db, Number(id));
    if (place === void 0) throw new Error(`no segment ${id} in the bank`);
    if (place.frame === null) throw new Error(`segment ${id} has no place on the scan (text only)`);
    const name = scanFile(raw, place.scan.name);
    if (name === void 0) throw new Error(`no raw file for scan ${place.scan.name}`);
    const codec = await io.openCodec(runtimeDir(values.runtime, io));
    const jpeg = await codec.crop(raw.read(name), place.frame);
    const out = resolve(io.cwd, file);
    writeFileSync(out, jpeg);
    io.stdout(
      values.json ? `${JSON.stringify({ segment: Number(id), scan: place.scan.name, frame: place.frame, file: out })}
` : `segment ${id} of ${place.scan.name} \u2192 ${out}
`
    );
    return 0;
  } finally {
    db.close();
  }
}
function lines(caseArg, scan, values, io) {
  const { bank } = openCase(caseArg, values, io);
  const db = openCaseDb(bank);
  try {
    const found = modelLines(db, scan);
    if (found.length === 0)
      throw new Error(
        `scan ${scan} has no lines of the model: run \`markup run ${caseArg} ${scan}\` first`
      );
    io.stdout(
      values.json ? `${JSON.stringify(found)}
` : found.map(
        (l) => `${String(l.id)}	${String(l.ord)}	${String(l.x)} ${String(l.y)} ${String(l.w)}\xD7${String(l.h)}
`
      ).join("")
    );
    return 0;
  } finally {
    db.close();
  }
}
async function main(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
        model: { type: "string" },
        runtime: { type: "string" },
        workspace: { type: "string" },
        "no-equalize": { type: "boolean" }
      }
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values: v } = parsed;
  const [command, ...args] = positionals;
  if (command === void 0) {
    if (v.help === true) {
      io.stdout(`${HELP[""] ?? ""}
`);
      return 0;
    }
    throw new UsageError("no command");
  }
  if (command === "" || !(command in HELP)) throw new UsageError(`unknown command \xAB${command}\xBB`);
  if (v.help === true) {
    io.stdout(`${HELP[command] ?? ""}
`);
    return 0;
  }
  const values = {
    json: v.json === true,
    model: v.model,
    runtime: v.runtime,
    workspace: v.workspace,
    equalize: v["no-equalize"] !== true
  };
  if (command === "run") {
    const [caseArg2, ...scans] = args;
    if (caseArg2 === void 0) throw new UsageError("run takes a case");
    return runScans(caseArg2, scans, values, io);
  }
  if (command === "lines") {
    const [caseArg2, scan, ...extra2] = args;
    if (caseArg2 === void 0 || scan === void 0 || extra2.length > 0)
      throw new UsageError("lines takes a case and a scan");
    return lines(caseArg2, scan, values, io);
  }
  const [caseArg, id, file, ...extra] = args;
  if (caseArg === void 0 || id === void 0 || file === void 0 || extra.length > 0)
    throw new UsageError("crop takes a case, a segment id and a file");
  return crop(caseArg, id, file, values, io);
}
async function runMarkup(argv, io) {
  try {
    return await main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    if (argv.includes("--json"))
      io.stdout(`${JSON.stringify({ error: usage ? "usage" : "failed", message })}
`);
    io.stderr(usage ? `${message}
${HELP[""] ?? ""}
` : `${message}
`);
    return usage ? 2 : 1;
  }
}

export {
  listScans,
  loadSharp,
  sharpCodec,
  openBllaSegmenter,
  runtimeDir,
  scanFile,
  runMarkup
};
