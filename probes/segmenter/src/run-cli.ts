// Runs the probe segmenters on the rendered pages and scores them against the ground truth.
// Usage: pnpm run-probe <pages-dir> <blla.onnx> [kraken-json-dir]
// Pages without generated truth are scored against Kraken's result instead.
// kraken-json-dir holds out-kraken-<page>.json from `kraken -i <page>.jpg <out> segment -bl`.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-node";
import sharp from "sharp";
import { z } from "zod";
import { createBllaOnnxSegmenter, type BllaTimings } from "./blla-onnx.ts";
import { createClassicSegmenter } from "./classic.ts";
import { score, type Poly, type Score } from "./score.ts";
import type { Point, RasterImage, SegmentationResult } from "./segmenter.ts";

const [dir, modelPath, krakenDir] = process.argv.slice(2);
if (dir === undefined || modelPath === undefined) throw new Error("usage: run-probe <pages-dir> <blla.onnx> [kraken-json-dir]");

const PointSchema = z.object({ x: z.number(), y: z.number() });
const GtSchema = z.object({
  page: z.string(),
  kind: z.string(),
  width: z.number(),
  height: z.number(),
  lines: z.array(z.object({ id: z.string(), cell: z.string().nullable(), polygon: z.array(PointSchema), baseline: z.array(PointSchema) })),
});
const KrakenSchema = z.object({
  lines: z.array(z.object({ boundary: z.array(z.tuple([z.number(), z.number()])).nullable(), baseline: z.array(z.tuple([z.number(), z.number()])) })),
});

let t = performance.now();
const session = await ort.InferenceSession.create(readFileSync(modelPath), { executionProviders: ["cpu"], graphOptimizationLevel: "all" });
const sessionMs = performance.now() - t;
const timings: BllaTimings = { preprocessMs: 0, networkMs: 0, postprocessMs: 0 };
const onnx = createBllaOnnxSegmenter(
  async (input, h, w) => {
    const res = await session.run({ image: new ort.Tensor("float32", input, [1, 3, h, w]) });
    const o = res.logits;
    if (o === undefined) throw new Error("no logits");
    const dims = o.dims;
    const data = o.data;
    if (!(data instanceof Float32Array)) throw new Error("logits are not float32");
    return { data, h: dims[2] ?? 0, w: dims[3] ?? 0 };
  },
  "kraken-blla-onnx@7.2",
  timings,
);
const classic = createClassicSegmenter();

const lines = (r: SegmentationResult): Poly[] => r.segments.filter((s) => s.kind === "line").map((s) => ({ polygon: s.polygon }));
const fmt = (s: Score): string =>
  `cover P=${s.coverPrecision.toFixed(2)} R=${s.coverRecall.toFixed(2)} | IoU≥.5 P=${s.precision.toFixed(2)} R=${s.recall.toFixed(2)} F1=${s.f1.toFixed(2)} IoU=${s.meanIou.toFixed(2)} det=${s.detected}/${s.gt} merges=${s.merges} (cross-cell ${s.crossCellMerges}) splits=${s.splits}`;

type Variant = "classic" | "classicNoHint" | "onnx" | "kraken";
interface Row {
  page: string;
  truth: "generated" | "kraken";
  decodeMs: number;
  classicMs: number;
  onnxMs: number;
  onnxTimings: BllaTimings;
  scores: Partial<Record<Variant, Score>>;
}
const report: Row[] = [];
// Pages: every <name>.jpg in the folder. Truth: <name>.gt.json from `pnpm pages`, or else Kraken's
// own result (for real scans without a hand-made truth). Names starting with "metric" or
// "confession" are treated as ruled forms (the hint the document type would give).
const pages = readdirSync(dir).filter((f) => f.endsWith(".jpg")).map((f) => f.slice(0, -4)).sort();
for (const page of pages) {
  const jpg = join(dir, `${page}.jpg`);
  t = performance.now();
  const { data, info } = await sharp(jpg).removeAlpha().toColourspace("srgb").raw().toBuffer({ resolveWithObject: true });
  const image: RasterImage = { width: info.width, height: info.height, channels: 3, data: new Uint8Array(data.buffer, data.byteOffset, data.length) };
  const decodeMs = Math.round(performance.now() - t);
  const aspect = info.height / info.width;

  const kj = krakenDir === undefined ? undefined : join(krakenDir, `out-kraken-${page}.json`);
  const kraken: Poly[] | undefined =
    kj !== undefined && existsSync(kj)
      ? KrakenSchema.parse(JSON.parse(readFileSync(kj, "utf8")))
          .lines.filter((l) => l.boundary !== null)
          .map((l) => ({ polygon: (l.boundary ?? []).map(([x, y]): Point => ({ x: x / info.width, y: y / info.height })) }))
      : undefined;
  const gtPath = join(dir, `${page}.gt.json`);
  let truth: Poly[];
  let truthKind: Row["truth"];
  if (existsSync(gtPath)) {
    truth = GtSchema.parse(JSON.parse(readFileSync(gtPath, "utf8"))).lines.map((l) => ({ polygon: l.polygon, cell: l.cell }));
    truthKind = "generated";
  } else if (kraken !== undefined) {
    truth = kraken;
    truthKind = "kraken";
  } else {
    console.log(`${page}: no truth (neither .gt.json nor Kraken output), skipped`);
    continue;
  }
  const table = page.startsWith("metric") || page.startsWith("confession");
  const scores: Row["scores"] = {};

  t = performance.now();
  const c = await classic.segment(image, table ? { ruledTable: true } : {});
  const classicMs = Math.round(performance.now() - t);
  scores.classic = score(truth, lines(c), aspect);
  scores.classicNoHint = score(truth, lines(await classic.segment(image)), aspect);

  t = performance.now();
  const o = await onnx.segment(image);
  const onnxMs = Math.round(performance.now() - t);
  scores.onnx = score(truth, lines(o), aspect);
  if (kraken !== undefined && truthKind === "generated") scores.kraken = score(truth, kraken, aspect);
  writeFileSync(join(dir, `out-onnx-${page}.json`), JSON.stringify(o));
  writeFileSync(join(dir, `out-classic-${page}.json`), JSON.stringify(c));

  const onnxTimings = { ...timings };
  report.push({ page, truth: truthKind, decodeMs, classicMs, onnxMs, onnxTimings, scores });
  console.log(`\n${page} (${String(info.width)}x${String(info.height)}, ${String(truth.length)} lines, truth: ${truthKind})`);
  for (const [key, s] of Object.entries(scores)) console.log(`  ${key.padEnd(14)} ${fmt(s)}`);
  const tm = Object.entries(onnxTimings).map(([k, v]) => `${k} ${String(Math.round(v))}`).join(", ");
  console.log(`  time: decode ${String(decodeMs)} ms, classic ${String(classicMs)} ms, onnx ${String(onnxMs)} ms (${tm})`);
}
console.log(`\nonnx session create: ${Math.round(sessionMs)} ms`);
writeFileSync(join(dir, "report.json"), JSON.stringify({ sessionMs: Math.round(sessionMs), report }, null, 1));
