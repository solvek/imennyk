// The blla segmenter: Kraken's default baseline network (run by whoever passes `run`, for example
// onnxruntime in Node or in a browser) and Kraken's post-processing ported to TypeScript (kraken/).
// Input preparation follows Kraken 7.2 (`blla.compute_segmentation_map`, `ImageInputTransforms`):
// RGB resized with Lanczos to a height of 1800, scaled to 0–1 and inverted (max − x); the network
// output is upsampled (nearest) to the resized image and passed through a sigmoid. Everything after
// it runs on that resized image; coordinates are then divided by its size, which gives fractions of
// the scan. One step is Imennyk's own, not Kraken's: unless switched off, the resized image is
// equalized (CLAHE) first, so that pale ink reaches the network and the line polygons.
import { linePolygon, obstacleMap } from "./kraken/polygon.ts";
import { readingOrder } from "./kraken/order.ts";
import { regionOf, vectorizeLines, vectorizeRegions } from "./kraken/vectorize.ts";
import { type Plane, clahe, gaussianFilter, luma, plane, resizeLanczos, sobel } from "./raster.ts";
import {
  type RasterImage,
  type RawSegment,
  type SegmentationResult,
  type Segmenter,
  finalize,
} from "./segmenter.ts";

/** Version of this implementation: changes whenever the same weights could give other segments. */
export const BLLA_IMPLEMENTATION = "1.1";

/** Height of the network input (the model's `input` spec). */
export const BLLA_INPUT_HEIGHT = 1800;

/** Limit of the contrast equalization: a histogram bin of a tile is cut at 3 times the mean. */
const EQUALIZE_SLOPE = 3;

/** Side of an equalization tile at the input height: 1/72 of it (25 px at 1800), 8 at least. */
export function equalizeTile(inputHeight: number): number {
  return Math.max(8, Math.round(inputHeight / 72));
}

/** Channels of the blla output: start and end markers of a line, baselines, text regions. */
const START = 0;
const END = 1;
const BASELINE = 2;
const REGION = 3;

/** The network output: `channels` planes of `height × width` logits. */
export interface NetOutput {
  readonly data: Float32Array;
  readonly channels: number;
  readonly height: number;
  readonly width: number;
}

/** Runs the network on a float32 tensor [1, 3, height, width] (CHW) and returns its logits. */
export type NetRunner = (input: Float32Array, height: number, width: number) => Promise<NetOutput>;

/** Options of the blla segmenter. */
export interface BllaOptions {
  /** The model's input height (1800 for blla); a smaller one is for tests. */
  readonly inputHeight?: number;
  /** Equalize the contrast of the input (CLAHE); on unless false. */
  readonly equalize?: boolean;
}

/**
 * The name of the tool for `layout.tool`: implementation version, a fingerprint of the weights,
 * the input height when not the model's, and `noeq` when the contrast is not equalized.
 */
export function bllaTool(modelFingerprint: string, options: BllaOptions = {}): string {
  const inputHeight = options.inputHeight ?? BLLA_INPUT_HEIGHT;
  if (!/^[0-9a-f]{12,64}$/u.test(modelFingerprint))
    throw new Error(
      "the model fingerprint is the hex sha256 of the weights (12 characters or more)",
    );
  const height = inputHeight === BLLA_INPUT_HEIGHT ? "" : ` h${String(inputHeight)}`;
  const equalize = options.equalize === false ? " noeq" : "";
  return `imennyk-blla ${BLLA_IMPLEMENTATION} sha256:${modelFingerprint.slice(0, 12)}${height}${equalize}`;
}

/** The image the network sees: RGB at the input height, 8 bits. */
interface Prepared {
  readonly rgb: Uint8Array;
  readonly width: number;
  readonly height: number;
}

function prepare(image: RasterImage, outHeight: number, equalize: boolean): Prepared {
  const { width, height, channels, data } = image;
  if (width < 1 || height < 1 || data.length !== width * height * channels)
    throw new Error(
      `a ${String(width)}×${String(height)} image needs ${String(width * height * channels)} bytes`,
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
  const outWidth = Math.trunc((width * outHeight) / height);
  if (outWidth < 1) throw new Error("the image is too narrow for its height");
  const resized = resizeLanczos(rgb, width, height, 3, outWidth, outHeight);
  return {
    rgb: equalize
      ? clahe(resized, outWidth, outHeight, 3, {
          tile: equalizeTile(outHeight),
          slope: EQUALIZE_SLOPE,
        })
      : resized,
    width: outWidth,
    height: outHeight,
  };
}

function tensorOf(p: Prepared): Float32Array {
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

/** One output channel upsampled (nearest, as torch) to the prepared image, through a sigmoid. */
function heatmap(out: NetOutput, channel: number, width: number, height: number): Plane {
  const p = plane(width, height);
  const base = channel * out.width * out.height;
  const row = new Float32Array(out.width);
  let done = -1;
  for (let y = 0; y < height; y++) {
    const sy = Math.min(out.height - 1, Math.floor((y * out.height) / height));
    if (sy === done) {
      p.data.copyWithin(y * width, (y - 1) * width, y * width);
      continue;
    }
    for (let sx = 0; sx < out.width; sx++)
      row[sx] = 1 / (1 + Math.exp(-(out.data[base + sy * out.width + sx] ?? 0)));
    for (let x = 0; x < width; x++) {
      const sx = Math.min(out.width - 1, Math.floor((x * out.width) / width));
      p.data[y * width + x] = row[sx] ?? 0;
    }
    done = sy;
  }
  return p;
}

/**
 * A segmenter running the blla network through `run`; `modelFingerprint` is the hex sha256 of the
 * weights.
 */
export function createBllaSegmenter(
  run: NetRunner,
  modelFingerprint: string,
  options: BllaOptions = {},
): Segmenter {
  const inputHeight = options.inputHeight ?? BLLA_INPUT_HEIGHT;
  const equalize = options.equalize ?? true;
  if (!Number.isInteger(inputHeight) || inputHeight < 16)
    throw new Error("the input height is a whole number of 16 or more");
  const tool = bllaTool(modelFingerprint, options);
  return {
    tool,
    async segment(image: RasterImage): Promise<SegmentationResult> {
      const p = prepare(image, inputHeight, equalize);
      const out = await run(tensorOf(p), p.height, p.width);
      if (
        out.channels < 4 ||
        out.width < 1 ||
        out.height < 1 ||
        out.data.length < out.channels * out.width * out.height
      )
        throw new Error(
          "the network must return at least 4 channels (start, end, baseline, region)",
        );
      const W = p.width;
      const H = p.height;
      const baselines = vectorizeLines({
        start: heatmap(out, START, W, H),
        end: heatmap(out, END, W, H),
        baseline: heatmap(out, BASELINE, W, H),
      });
      const regions = vectorizeRegions(heatmap(out, REGION, W, H));
      const feats = gaussianFilter(sobel(luma(p.rgb, W, H), W, H), 0.5, [0, 0], "reflect");
      const obstacles = obstacleMap(baselines, regions.labels, W, H);
      const lines = baselines.flatMap((baseline, index) => {
        const polygon = linePolygon(
          baselines,
          index,
          regionOf(baseline, regions),
          obstacles,
          feats,
        );
        return polygon === undefined ? [] : [{ baseline, polygon }];
      });
      const order = readingOrder(
        lines.map((l) => l.baseline),
        regions,
      );
      const norm = (q: { readonly x: number; readonly y: number }): { x: number; y: number } => ({
        x: q.x / W,
        y: q.y / H,
      });
      const raw: RawSegment[] = order.flatMap((i, n) => {
        const l = lines[i];
        return l === undefined
          ? []
          : [
              {
                key: `s${String(n + 1)}`,
                kind: "line" as const,
                parentKey: null,
                polygon: l.polygon.map(norm),
                baseline: l.baseline.map(norm),
              },
            ];
      });
      return { tool, segments: finalize(raw) };
    },
  };
}
