// Kraken's blla network run through an injected ONNX runner, with a deliberately simplified
// post-processing in TypeScript (threshold → components → baseline polyline → geometric
// envelope). Kraken's own post-processing (Sato ridge filter, skeleton + MCP paths, seam-carved
// polygons, polygonal reading order) is what L3 would port; this probe measures how far the
// simple version gets.
import { components, median, resizeArea, resizeBilinear, simplify } from "./raster.ts";
import { finalize, type Point, type RasterImage, type RawSegment, type Segment, type SegmentationResult, type Segmenter } from "./segmenter.ts";

/** Runs the network: input [1,3,h,w] float32, returns logits [1,4,oh,ow]. */
export type NetRunner = (input: Float32Array, h: number, w: number) => Promise<{ data: Float32Array; h: number; w: number }>;

export interface BllaTimings {
  preprocessMs: number;
  networkMs: number;
  postprocessMs: number;
}

const INPUT_HEIGHT = 1800;
const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

export function createBllaOnnxSegmenter(run: NetRunner, tool: string, timings?: BllaTimings): Segmenter {
  return {
    tool,
    async segment(image: RasterImage): Promise<SegmentationResult> {
      let t = performance.now();
      const h = INPUT_HEIGHT;
      const w = Math.floor((image.width * h) / image.height);
      const src = new Float32Array(image.width * image.height * 3);
      for (let i = 0; i < image.width * image.height; i++) {
        for (let c = 0; c < 3; c++) {
          src[i * 3 + c] = (image.channels === 1 ? (image.data[i] ?? 0) : (image.data[i * 3 + c] ?? 0)) / 255;
        }
      }
      const rgb = resizeArea(src, image.width, image.height, 3, w, h);
      let max = 0;
      for (const v of rgb) if (v > max) max = v;
      // HWC → CHW, inverted as Kraken does (max − x).
      const input = new Float32Array(3 * h * w);
      for (let i = 0; i < h * w; i++) for (let c = 0; c < 3; c++) input[c * h * w + i] = max - (rgb[i * 3 + c] ?? 0);
      if (timings) timings.preprocessMs = performance.now() - t;
      t = performance.now();
      const out = await run(input, h, w);
      if (timings) timings.networkMs = performance.now() - t;
      t = performance.now();
      const ink = new Float32Array(h * w);
      for (let i = 0; i < h * w; i++) ink[i] = (input[i] ?? 0) + (input[h * w + i] ?? 0) + (input[2 * h * w + i] ?? 0);
      const segments = postprocess(out.data, out.h, out.w, { data: ink, h, w });
      if (timings) timings.postprocessMs = performance.now() - t;
      return { tool, segments };
    },
  };
}

interface Baseline {
  pts: { x: number; y: number }[];
  x0: number;
  x1: number;
}

function yAt(b: Baseline, x: number): number | undefined {
  if (x < b.x0 || x > b.x1) return undefined;
  for (let i = 0; i + 1 < b.pts.length; i++) {
    const p = b.pts[i];
    const q = b.pts[i + 1];
    if (p === undefined || q === undefined) continue;
    if (x >= p.x && x <= q.x) return q.x === p.x ? p.y : p.y + ((x - p.x) / (q.x - p.x)) * (q.y - p.y);
  }
  return b.pts[0]?.y;
}

/** Inverted ink image at network input size (sum of the three inverted channels, 0–3). */
export interface InkMap {
  readonly data: Float32Array;
  readonly h: number;
  readonly w: number;
}

export function postprocess(logits: Float32Array, oh: number, ow: number, ink: InkMap): Segment[] {
  // Work at twice the network output resolution.
  const H = oh * 2;
  const W = ow * 2;
  const plane = (c: number): Float32Array => {
    const p = new Float32Array(oh * ow);
    for (let i = 0; i < oh * ow; i++) p[i] = sigmoid(logits[c * oh * ow + i] ?? 0);
    return resizeBilinear(p, ow, oh, W, H);
  };
  const bl = plane(2);
  const reg = plane(3);
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = (bl[i] ?? 0) > 0.3 ? 1 : 0;
  const { labels, comps } = components(mask, W, H);
  const sumY = comps.map(() => new Float64Array(W));
  const cnt = comps.map(() => new Uint32Array(W));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const l = labels[y * W + x] ?? 0;
      if (l === 0) continue;
      const sy = sumY[l - 1];
      const cn = cnt[l - 1];
      if (sy === undefined || cn === undefined) continue;
      sy[x] = (sy[x] ?? 0) + y;
      cn[x] = (cn[x] ?? 0) + 1;
    }
  }
  const baselines: Baseline[] = [];
  comps.forEach((c, k) => {
    if (c.area < 20 || c.x1 - c.x0 < 8) return;
    const pts: { x: number; y: number }[] = [];
    for (let x = c.x0; x <= c.x1; x++) {
      const n = cnt[k]?.[x] ?? 0;
      if (n > 0) pts.push({ x, y: (sumY[k]?.[x] ?? 0) / n });
    }
    const s = simplify(pts, 1.5);
    baselines.push({ pts: s, x0: c.x0, x1: c.x1 });
  });

  // Line spacing: distance to the nearest baseline above at the middle of each line.
  const gaps: number[] = [];
  for (const b of baselines) {
    const xm = (b.x0 + b.x1) / 2;
    const y = yAt(b, xm) ?? 0;
    let best = Infinity;
    for (const o of baselines) {
      if (o === b) continue;
      const yo = yAt(o, xm);
      if (yo !== undefined && yo < y - 3) best = Math.min(best, y - yo);
    }
    if (best < Infinity) gaps.push(best);
  }
  const S = median(gaps) || H / 40;

  const regions: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const rmask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) rmask[i] = (reg[i] ?? 0) > 0.5 ? 1 : 0;
  for (const c of components(rmask, W, H).comps) {
    if (c.area > 0.002 * W * H) regions.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1 });
  }
  regions.sort((a, b) => (a.x1 < b.x0 ? -1 : b.x1 < a.x0 ? 1 : a.y0 - b.y0));

  const norm = (x: number, y: number): Point => ({ x: Math.min(1, Math.max(0, x / W)), y: Math.min(1, Math.max(0, y / H)) });
  const lines = baselines.map((b) => {
    const xm = (b.x0 + b.x1) / 2;
    const ym = yAt(b, xm) ?? 0;
    const region = regions.findIndex((r) => xm >= r.x0 && xm <= r.x1 && ym >= r.y0 - S && ym <= r.y1 + S);
    const step = Math.max(4, Math.round(S / 3));
    const xsamp: number[] = [];
    for (let x = b.x0; ; x = Math.min(b.x1, x + step)) {
      xsamp.push(x);
      if (x >= b.x1) break;
    }
    // Geometric envelope bounded by the neighbouring baselines, then tightened to the ink.
    const env = xsamp.map((x) => {
      const y = yAt(b, x) ?? ym;
      let above = Infinity;
      let below = Infinity;
      for (const o of baselines) {
        if (o === b) continue;
        const yo = yAt(o, x);
        if (yo === undefined) continue;
        if (yo < y - 2) above = Math.min(above, y - yo);
        else if (yo > y + 2) below = Math.min(below, yo - y);
      }
      return { x, y, up: Math.min(0.75 * S, 0.85 * above), down: Math.min(0.4 * S, 0.5 * below) };
    });
    const fx = ink.w / W;
    const fy = ink.h / H;
    const ups: number[] = [];
    const downs: number[] = [];
    for (let x = b.x0; x <= b.x1; x += 1) {
      const y = yAt(b, x) ?? ym;
      const e = env[Math.min(env.length - 1, Math.round((x - b.x0) / step))];
      if (e === undefined) continue;
      const ix = Math.min(ink.w - 1, Math.round(x * fx));
      let top = -1;
      let bot = -1;
      for (let yy = Math.ceil(y - e.up); yy <= Math.floor(y + e.down); yy++) {
        const iy = Math.min(ink.h - 1, Math.max(0, Math.round(yy * fy)));
        if ((ink.data[iy * ink.w + ix] ?? 0) > 1.2) {
          if (top < 0) top = yy;
          bot = yy;
        }
      }
      if (top >= 0) {
        ups.push(y - top);
        downs.push(bot - y);
      }
    }
    const pct = (xs: number[], q: number): number => [...xs].sort((p, r) => p - r)[Math.floor(q * (xs.length - 1))] ?? 0;
    const up = ups.length > 0 ? pct(ups, 0.99) + 3 : 0.5 * S;
    const down = downs.length > 0 ? pct(downs, 0.99) + 3 : 0.15 * S;
    const top = env.map((e) => norm(e.x, e.y - Math.min(e.up, up)));
    const bottom = env.map((e) => norm(e.x, e.y + Math.min(e.down, down)));
    return { b, region, polygon: [...top, ...bottom.reverse()], ym };
  });
  lines.sort((p, q) => p.region - q.region || p.ym - q.ym || p.b.x0 - q.b.x0);

  // Text regions only order the lines here; bank v19 has no region kind, so they are not returned.
  const raw: RawSegment[] = lines.map((l, i) => ({
    key: `s${String(i + 1)}`,
    kind: "line",
    parentKey: null,
    polygon: l.polygon,
    baseline: l.b.pts.map((p) => norm(p.x, p.y)),
  }));
  return finalize(raw);
}
