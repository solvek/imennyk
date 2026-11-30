// Classic line finding without a network: Sauvola binarization, deskew by projection variance,
// ruled-line detection (form grids become cells), then projection profiles per cell or column.
import { components, resizeArea, toGray } from "./raster.ts";
import { finalize, type Point, type RasterImage, type RawSegment, type SegmentationHints, type SegmentationResult, type Segmenter } from "./segmenter.ts";

const WORK_HEIGHT = 1700;

interface Box {
  /** Row and column of a form cell; absent for a column of free text. */
  row?: number;
  col?: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function sauvola(g: Float32Array, w: number, h: number, win: number, k: number): Uint8Array {
  const S = new Float64Array((w + 1) * (h + 1));
  const S2 = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rs = 0;
    let rs2 = 0;
    for (let x = 0; x < w; x++) {
      const v = g[y * w + x] ?? 1;
      rs += v;
      rs2 += v * v;
      S[(y + 1) * (w + 1) + x + 1] = (S[y * (w + 1) + x + 1] ?? 0) + rs;
      S2[(y + 1) * (w + 1) + x + 1] = (S2[y * (w + 1) + x + 1] ?? 0) + rs2;
    }
  }
  const out = new Uint8Array(w * h);
  const r = Math.floor(win / 2);
  for (let y = 0; y < h; y++) {
    const ya = Math.max(0, y - r);
    const yb = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r);
      const xb = Math.min(w, x + r + 1);
      const n = (yb - ya) * (xb - xa);
      const at = (A: Float64Array): number =>
        (A[yb * (w + 1) + xb] ?? 0) - (A[ya * (w + 1) + xb] ?? 0) - (A[yb * (w + 1) + xa] ?? 0) + (A[ya * (w + 1) + xa] ?? 0);
      const m = at(S) / n;
      const sd = Math.sqrt(Math.max(0, at(S2) / n - m * m));
      out[y * w + x] = (g[y * w + x] ?? 1) < m * (1 + k * (sd / 0.5 - 1)) ? 1 : 0;
    }
  }
  return out;
}

function estimateSkew(b: Uint8Array, w: number, h: number): number {
  const pts: number[] = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (b[y * w + x] === 1) pts.push(x - w / 2, y);
  let best = 0;
  let bestV = -1;
  for (let a = -3; a <= 3.0001; a += 0.1) {
    const t = Math.tan((a * Math.PI) / 180);
    const prof = new Float64Array(h + w);
    for (let i = 0; i < pts.length; i += 2) {
      const r = Math.round((pts[i + 1] ?? 0) - (pts[i] ?? 0) * t + w / 2);
      if (r >= 0 && r < prof.length) prof[r] = (prof[r] ?? 0) + 1;
    }
    let v = 0;
    for (const p of prof) v += p * p;
    if (v > bestV) {
      bestV = v;
      best = a;
    }
  }
  return best;
}

/** Lengths of runs of set pixels along rows (horizontal) with gaps up to `gap` bridged. */
function longRuns(b: Uint8Array, w: number, h: number, horizontal: boolean, minLen: number, gap: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const outer = horizontal ? h : w;
  const inner = horizontal ? w : h;
  const at = (o: number, i: number): number => (horizontal ? o * w + i : i * w + o);
  for (let o = 1; o < outer - 1; o++) {
    let start = -1;
    let lastOn = -1;
    for (let i = 0; i <= inner; i++) {
      const on =
        i < inner &&
        (b[at(o, i)] === 1 || b[at(o - 1, i)] === 1 || b[at(o + 1, i)] === 1);
      if (on) {
        if (start < 0) start = i;
        lastOn = i;
      } else if (start >= 0 && i - lastOn > gap) {
        if (lastOn - start + 1 >= minLen) for (let j = start; j <= lastOn; j++) out[at(o, j)] = 1;
        start = -1;
      }
    }
  }
  return out;
}

/** Centres of bands (rows or columns) where the rule mask is dense. */
function ruleCentres(mask: Uint8Array, w: number, h: number, horizontal: boolean, minCover: number): number[] {
  const n = horizontal ? h : w;
  const prof = new Float64Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x] === 1) prof[horizontal ? y : x] = (prof[horizontal ? y : x] ?? 0) + 1;
  const out: number[] = [];
  let s = -1;
  for (let i = 0; i <= n; i++) {
    const on = i < n && (prof[i] ?? 0) >= minCover;
    if (on && s < 0) s = i;
    if (!on && s >= 0) {
      out.push((s + i - 1) / 2);
      s = -1;
    }
  }
  // merge rules closer than 8 px (a wobbly rule spans several rows)
  const merged: number[] = [];
  for (const c of out) {
    const last = merged[merged.length - 1];
    if (last !== undefined && c - last < 8) merged[merged.length - 1] = (last + c) / 2;
    else merged.push(c);
  }
  return merged;
}

interface FoundLine {
  box: Box;
  baseline: number;
}

/** Projection-profile line finding inside one block of the deskewed ink mask. */
function linesInBlock(b: Uint8Array, w: number, blk: Box, xh: number): FoundLine[] {
  const hgt = blk.y1 - blk.y0;
  if (hgt < 4 || blk.x1 - blk.x0 < 4) return [];
  const prof = new Float64Array(hgt);
  for (let y = blk.y0; y < blk.y1; y++) {
    let n = 0;
    for (let x = blk.x0; x < blk.x1; x++) n += b[y * w + x] ?? 0;
    prof[y - blk.y0] = n;
  }
  const r = Math.max(1, Math.round(xh / 4));
  const sm = new Float64Array(hgt);
  for (let i = 0; i < hgt; i++) {
    let s = 0;
    let c = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(hgt - 1, i + r); j++) {
      s += prof[j] ?? 0;
      c++;
    }
    sm[i] = s / c;
  }
  const peak = Math.max(...sm);
  if (peak < 2) return [];
  const thr = Math.max(1.5, 0.18 * peak);
  const out: FoundLine[] = [];
  let s = -1;
  for (let i = 0; i <= hgt; i++) {
    const on = i < hgt && (sm[i] ?? 0) > thr;
    if (on && s < 0) s = i;
    if (!on && s >= 0) {
      const core0 = blk.y0 + s;
      const core1 = blk.y0 + i;
      if (core1 - core0 >= Math.max(3, xh * 0.35)) {
        const ya = Math.max(blk.y0, Math.round(core0 - xh * 0.7));
        const yb = Math.min(blk.y1, Math.round(core1 + xh * 0.5));
        let x0 = blk.x1;
        let x1 = blk.x0;
        let y0 = yb;
        let y1 = ya;
        for (let y = ya; y < yb; y++) {
          for (let x = blk.x0; x < blk.x1; x++) {
            if (b[y * w + x] === 1) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
          }
        }
        if (x1 - x0 >= xh) out.push({ box: { x0, y0, x1, y1 }, baseline: core1 });
      }
      s = -1;
    }
  }
  return out;
}

export function createClassicSegmenter(): Segmenter {
  const tool = "classic-projection probe";
  return {
    tool,
    segment(image: RasterImage, hints?: SegmentationHints): Promise<SegmentationResult> {
      const g0 = toGray(image);
      const H = Math.min(WORK_HEIGHT, image.height);
      const W = Math.round((image.width * H) / image.height);
      const g = resizeArea(g0.data, image.width, image.height, 1, W, H);
      const raw = sauvola(g, W, H, 41, 0.2);
      const angle = estimateSkew(raw, W, H);
      const t = Math.tan((angle * Math.PI) / 180);
      const shift = (x: number): number => Math.round((x - W / 2) * t);
      const b = new Uint8Array(W * H);
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const ys = y + shift(x);
          if (ys >= 0 && ys < H) b[y * W + x] = raw[ys * W + x] ?? 0;
        }
      }
      // Ruled lines: found, kept as table grid, removed from the ink.
      const hr = longRuns(b, W, H, true, Math.round(W * 0.06), 3);
      const vr = longRuns(b, W, H, false, Math.round(H * 0.04), 3);
      for (let i = 0; i < W * H; i++) if (hr[i] === 1 || vr[i] === 1) b[i] = 0;
      const vCentres = ruleCentres(vr, W, H, false, H * 0.15);
      const hCentres = ruleCentres(hr, W, H, true, W * 0.25);

      // x-height from connected components of the cleaned ink.
      const { comps } = components(b, W, H);
      const hs = comps.filter((c) => c.area > 6).map((c) => c.y1 - c.y0 + 1).sort((p, q) => p - q);
      const xh = Math.max(4, hs[Math.floor(hs.length * 0.5)] ?? 10);

      const blocks: Box[] = [];
      const table = (hints?.ruledTable ?? false) || (vCentres.length >= 3 && hCentres.length >= 3);
      if (table) {
        const xs = [0, ...vCentres, W].sort((p, q) => p - q);
        const ys = [0, ...hCentres, H].sort((p, q) => p - q);
        for (let j = 0; j + 1 < ys.length; j++) {
          for (let i = 0; i + 1 < xs.length; i++) {
            blocks.push({ row: j, col: i, x0: Math.round((xs[i] ?? 0) + 3), x1: Math.round((xs[i + 1] ?? 0) - 3), y0: Math.round((ys[j] ?? 0) + 3), y1: Math.round((ys[j + 1] ?? 0) - 3) });
          }
        }
      } else {
        // Columns: split at wide vertical gaps of the ink profile (and at vertical rules).
        const colProf = new Float64Array(W);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) colProf[x] = (colProf[x] ?? 0) + (b[y * W + x] ?? 0);
        const minGap = Math.round(W * 0.03);
        let s = -1;
        let lastInk = -minGap - 1;
        let start = 0;
        for (let x = 0; x <= W; x++) {
          const ink = x < W && (colProf[x] ?? 0) > H * 0.002 && !vCentres.some((c) => Math.abs(c - x) < 3);
          if (ink) {
            if (s < 0) {
              if (x - lastInk > minGap && x > 0) start = x;
              s = x;
            }
            lastInk = x;
          } else if (s >= 0 && (x === W || x - lastInk > minGap)) {
            blocks.push({ x0: Math.max(0, start - 2), x1: Math.min(W, lastInk + 3), y0: 0, y1: H });
            s = -1;
          }
        }
      }
      // Forms: row by row, inside a row column by column; free text: column by column.
      blocks.sort((p, q) => (table ? (p.row ?? 0) - (q.row ?? 0) || (p.col ?? 0) - (q.col ?? 0) : p.x0 - q.x0));

      const back = (x: number, y: number): Point => ({ x: x / W, y: (y + (x - W / 2) * t) / H });
      const out: RawSegment[] = [];
      let n = 0;
      const key = (): string => `s${String(++n)}`;
      const rowKeys = new Map<number, string>();
      for (const blk of blocks) {
        const found = linesInBlock(b, W, blk, xh);
        if (found.length === 0) continue;
        let parentKey: string | null = null;
        if (blk.row !== undefined) {
          const existing = rowKeys.get(blk.row);
          if (existing === undefined) {
            parentKey = key();
            rowKeys.set(blk.row, parentKey);
            // A record spans the whole row of the form, from the first rule to the last.
            const rx0 = Math.max(0, (vCentres[0] ?? 0) - 2);
            const rx1 = Math.min(W, (vCentres[vCentres.length - 1] ?? W) + 2);
            out.push({ key: parentKey, kind: "record", parentKey: null, polygon: [back(rx0, blk.y0 - 3), back(rx1, blk.y0 - 3), back(rx1, blk.y1 + 3), back(rx0, blk.y1 + 3)] });
          } else parentKey = existing;
        }
        for (const f of found) {
          const { x0, y0, x1, y1 } = f.box;
          out.push({
            key: key(),
            kind: "line",
            parentKey,
            polygon: [back(x0, y0), back(x1 + 1, y0), back(x1 + 1, y1 + 1), back(x0, y1 + 1)],
            baseline: [back(x0, f.baseline), back(x1 + 1, f.baseline)],
            ...(blk.col === undefined ? {} : { column: blk.col }),
          });
        }
      }
      return Promise.resolve({ tool, segments: finalize(out) });
    },
  };
}
