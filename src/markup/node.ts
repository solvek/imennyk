// The Node side of the markup, outside the core: sharp decodes and crops scans, onnxruntime-node
// runs the network, node:crypto gives the fingerprints. Both heavy packages are loaded only when a
// scan is actually marked up: from node_modules when there is one (the repository), otherwise from
// a runtime folder the user installs them into (the skill ships without node_modules).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type * as Ort from "onnxruntime-node";
import type SharpModule from "sharp";
import { framePixels } from "../indexing/markup.ts";
import { type NetRunner, createBllaSegmenter } from "./blla.ts";
import type { RasterImage, Segmenter } from "./segmenter.ts";

/** The packages the markup needs at work and the versions it was built with. */
export const RUNTIME_PACKAGES = { "onnxruntime-node": "1.31.1", sharp: "0.35.6" } as const;

/** The command that puts the packages into a runtime folder. */
export function installCommand(runtimeDir: string): string {
  const specs = Object.entries(RUNTIME_PACKAGES).map(([name, version]) => `${name}@${version}`);
  return `npm install --prefix ${JSON.stringify(runtimeDir)} ${specs.join(" ")}`;
}

/** A heavy package is neither in node_modules nor in the runtime folder. */
export class MissingRuntime extends Error {}

type Sharp = typeof SharpModule;
type OrtModule = typeof Ort;

function isNotFound(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  return error.code === "ERR_MODULE_NOT_FOUND" || error.code === "MODULE_NOT_FOUND";
}

/** Imports `name` from the runtime folder; throws MissingRuntime when it is not there. */
async function fromRuntime(
  name: keyof typeof RUNTIME_PACKAGES,
  runtimeDir: string,
): Promise<unknown> {
  let path: string;
  try {
    path = createRequire(join(runtimeDir, "package.json")).resolve(name);
  } catch {
    throw new MissingRuntime(
      `${name} is needed (markup, read-batch prepare) and was found neither beside the script nor in ${runtimeDir}; install it with:\n  ${installCommand(runtimeDir)}`,
    );
  }
  return (await import(pathToFileURL(path).href)) as unknown;
}

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

/** sharp from node_modules, or else from the runtime folder. */
export async function loadSharp(runtimeDir: string): Promise<Sharp> {
  try {
    return (await import("sharp")).default;
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
  const mod = await fromRuntime("sharp", runtimeDir);
  const fn = field(mod, "default") ?? mod;
  if (typeof fn !== "function") throw new Error(`${runtimeDir}: sharp does not export a function`);
  // Validated just above: the default export of sharp is its factory function.
  return fn as Sharp;
}

async function loadOrt(runtimeDir: string): Promise<OrtModule> {
  try {
    return await import("onnxruntime-node");
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
  const mod = await fromRuntime("onnxruntime-node", runtimeDir);
  const ns = typeof field(mod, "InferenceSession") === "function" ? mod : field(mod, "default");
  if (
    typeof field(ns, "InferenceSession") !== "function" ||
    typeof field(ns, "Tensor") !== "function"
  )
    throw new Error(`${runtimeDir}: onnxruntime-node has no InferenceSession`);
  // Validated just above: the module has the two constructors the runner uses.
  return ns as OrtModule;
}

/** Decodes and crops scans. */
export interface ImageCodec {
  /** The pixels of an image file as RGB, without applying EXIF orientation. */
  decode(bytes: Uint8Array): Promise<RasterImage>;
  /** The rectangle of the frame (fractions of the image) as a JPEG. */
  crop(
    bytes: Uint8Array,
    frame: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number },
  ): Promise<Uint8Array>;
}

/** The codec on sharp. */
export async function sharpCodec(runtimeDir: string): Promise<ImageCodec> {
  const sharp = await loadSharp(runtimeDir);
  return {
    async decode(bytes) {
      const { data, info } = await sharp(bytes, { autoOrient: false })
        .removeAlpha()
        .toColourspace("srgb")
        .raw()
        .toBuffer({ resolveWithObject: true });
      if (info.channels !== 3)
        throw new Error(`the decoded scan has ${String(info.channels)} channels, expected 3`);
      return { width: info.width, height: info.height, channels: 3, data: new Uint8Array(data) };
    },
    async crop(bytes, frame) {
      const meta = await sharp(bytes, { autoOrient: false }).metadata();
      const rect = framePixels(frame, meta.width, meta.height);
      const width = Math.max(1, Math.min(rect.w, meta.width - rect.x));
      const height = Math.max(1, Math.min(rect.h, meta.height - rect.y));
      const out = await sharp(bytes, { autoOrient: false })
        .extract({ left: rect.x, top: rect.y, width, height })
        .jpeg({ quality: 90 })
        .toBuffer();
      return new Uint8Array(out);
    },
  };
}

/** Threads of the network: fixed, so the same model gives the same numbers on every run. */
const INTRA_OP_THREADS = 4;

/** A network runner on onnxruntime: CPU, fixed threads, sequential execution. */
export async function onnxRunner(
  modelBytes: Uint8Array,
  runtimeDir: string,
): Promise<{ readonly run: NetRunner; readonly close: () => Promise<void> }> {
  const ort = await loadOrt(runtimeDir);
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ["cpu"],
    intraOpNumThreads: INTRA_OP_THREADS,
    interOpNumThreads: 1,
    executionMode: "sequential",
    graphOptimizationLevel: "all",
  });
  const inputName = session.inputNames[0];
  const outputName = session.outputNames[0];
  if (inputName === undefined || outputName === undefined)
    throw new Error("the model has no input or no output");
  return {
    async run(input, height, width) {
      const result = await session.run({
        [inputName]: new ort.Tensor("float32", input, [1, 3, height, width]),
      });
      const out = result[outputName];
      const data = out?.data;
      const [batch, channels, h, w] = out?.dims ?? [];
      if (
        !(data instanceof Float32Array) ||
        batch !== 1 ||
        channels === undefined ||
        h === undefined ||
        w === undefined
      )
        throw new Error("the model must return float32 [1, channels, height, width]");
      return { data, channels, height: h, width: w };
    },
    close: () => session.release(),
  };
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function md5Hex(bytes: Uint8Array): string {
  return createHash("md5").update(bytes).digest("hex");
}

/** The blla segmenter on the model file at `modelPath`; `equalize` as in `createBllaSegmenter`. */
export async function openBllaSegmenter(
  modelPath: string,
  runtimeDir: string,
  options: { readonly equalize?: boolean } = {},
): Promise<{ readonly segmenter: Segmenter; readonly close: () => Promise<void> }> {
  const bytes = new Uint8Array(readFileSync(modelPath));
  const { run, close } = await onnxRunner(bytes, runtimeDir);
  return { segmenter: createBllaSegmenter(run, sha256Hex(bytes), options), close };
}
