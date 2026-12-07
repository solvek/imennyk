// The command `markup` as a function: arguments in, an exit code out. The folder, the environment,
// the clock and the heavy parts (the segmenter, the image codec) are passed in, so tests run it in
// their own process with a stand-in network. Exit codes: 0 done, 1 error, 2 wrong arguments.
import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { openCaseDb } from "../indexing/db.ts";
import { modelLines } from "../indexing/reading-segments.ts";
import { caseRaw } from "../workspace/fs.ts";
import { localCase, localWorkspace, type Place } from "../workspace/local.ts";
import type { RawStore } from "../workspace/store.ts";
import {
  type BankScan,
  listScans,
  modelLayoutVersion,
  segmentPlace,
  writeModelLayout,
} from "./bank.ts";
import { type ImageCodec, MissingRuntime, md5Hex } from "./node.ts";
import type { Segmenter } from "./segmenter.ts";

const HELP: Record<string, string> = {
  "": `usage: markup <command> [options]
  run <case> [scan…]              mark up the scans of a case with the line segmenter
  crop <case> <segment> <file>    cut the frame of a segment out of its scan into a JPEG
  lines <case> <scan>             the lines of the model's markup of a scan, for a reading

  <case> is a case folder or the key of a case of the workspace. Every command takes --help
  and --json. Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  run: `usage: markup run <case> [scan…] [--model FILE] [--runtime DIR] [--no-equalize]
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
  (x y w×h). Needs neither the model nor the runtime folder.`,
};

class UsageError extends Error {}

/** The segmenter the command works with, and how to let it go. */
export interface OpenedSegmenter {
  readonly segmenter: Segmenter;
  readonly close: () => Promise<void>;
}

/** What the command needs from outside its process. */
export interface MarkupIo extends Place {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The current time, ISO 8601 in UTC (written as `layout.created_at`). */
  readonly now: () => string;
  readonly openSegmenter: (
    modelPath: string,
    runtimeDir: string,
    options: { readonly equalize: boolean },
  ) => Promise<OpenedSegmenter>;
  readonly openCodec: (runtimeDir: string) => Promise<ImageCodec>;
  /** The model that comes with the skill, used when neither --model nor the environment names one. */
  readonly bundledModel: string;
}

function cacheDir(place: Place): string {
  const xdg = place.env.XDG_CACHE_HOME;
  return join(xdg !== undefined && xdg !== "" ? xdg : join(place.home, ".cache"), "imennyk");
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

/** Where the model is looked for: the flag, the environment, the model of the skill. */
export function modelPath(flag: string | undefined, place: Place, bundled: string): string {
  return resolve(place.cwd, flag ?? nonEmpty(place.env.IMENNYK_BLLA_MODEL) ?? bundled);
}

/** Where onnxruntime-node and sharp are looked for when they are not beside the script. */
export function runtimeDir(flag: string | undefined, place: Place): string {
  return resolve(
    place.cwd,
    flag ?? nonEmpty(place.env.IMENNYK_RUNTIME) ?? join(cacheDir(place), "runtime"),
  );
}

const IMAGE = /\.(jpe?g|png|webp)$/iu;

/** The raw file of a scan: its name plus an image extension, `.jpg` first. */
export function scanFile(store: RawStore, scan: string): string | undefined {
  const files = store.list().filter((f) => IMAGE.test(f) && f.replace(/\.[^.]+$/u, "") === scan);
  return files.toSorted(
    (a, b) => Number(!/\.jpg$/iu.test(a)) - Number(!/\.jpg$/iu.test(b)) || a.localeCompare(b),
  )[0];
}

export type ScanOutcome =
  | {
      readonly scan: string;
      readonly status: "written";
      readonly version: number;
      readonly segments: number;
    }
  | {
      readonly scan: string;
      readonly status: "skipped";
      readonly reason: "marked" | "no-file";
      readonly version?: number;
    }
  | { readonly scan: string; readonly status: "failed"; readonly message: string };

function describe(o: ScanOutcome): string {
  switch (o.status) {
    case "written":
      return `${o.scan}: layout v${String(o.version)}, ${String(o.segments)} lines`;
    case "skipped":
      return o.reason === "marked"
        ? `${o.scan}: skipped, already marked up by this tool (layout v${String(o.version ?? 0)})`
        : `${o.scan}: skipped, no raw file`;
    case "failed":
      return `${o.scan}: failed: ${o.message}`;
  }
}

interface Values {
  readonly json: boolean;
  readonly model: string | undefined;
  readonly runtime: string | undefined;
  readonly workspace: string | undefined;
  readonly equalize: boolean;
}

function openCase(arg: string, values: Values, io: MarkupIo): { bank: string; raw: RawStore } {
  const location = localCase(arg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank))
    throw new Error(`no bank at ${location.bank}: run \`indexing init\` first`);
  return { bank: location.bank, raw: caseRaw(location.dir, location.raw) };
}

interface Tools {
  readonly codec: ImageCodec;
  readonly segmenter: OpenedSegmenter;
}

async function openTools(values: Values, io: MarkupIo): Promise<Tools> {
  const model = modelPath(values.model, io, io.bundledModel);
  if (!existsSync(model))
    throw new Error(
      `no model at ${model}: the skill comes with assets/blla.onnx; pass --model or set IMENNYK_BLLA_MODEL to use another (docs/markup.md)`,
    );
  const runtime = runtimeDir(values.runtime, io);
  const codec = await io.openCodec(runtime);
  return {
    codec,
    segmenter: await io.openSegmenter(model, runtime, { equalize: values.equalize }),
  };
}

/** Marks up one scan; an error of this scan becomes its outcome, a missing runtime stops everything. */
async function markScan(
  db: DatabaseSync,
  scan: BankScan,
  bytes: Uint8Array,
  tools: Tools,
  io: MarkupIo,
): Promise<ScanOutcome> {
  const { segmenter } = tools.segmenter;
  const done = modelLayoutVersion(db, scan.id, segmenter.tool);
  if (done !== undefined)
    return { scan: scan.name, status: "skipped", reason: "marked", version: done };
  try {
    const image = await tools.codec.decode(bytes);
    const written = writeModelLayout(db, {
      scanId: scan.id,
      md5: md5Hex(bytes),
      width: image.width,
      height: image.height,
      result: await segmenter.segment(image),
      createdAt: io.now(),
    });
    return written.status === "written"
      ? { scan: scan.name, status: "written", version: written.version, segments: written.segments }
      : { scan: scan.name, status: "skipped", reason: "marked", version: written.version };
  } catch (error) {
    if (error instanceof MissingRuntime) throw error;
    return {
      scan: scan.name,
      status: "failed",
      message: error instanceof Error ? error.message : "failed",
    };
  }
}

async function runScans(
  caseArg: string,
  names: readonly string[],
  values: Values,
  io: MarkupIo,
): Promise<number> {
  const { bank, raw } = openCase(caseArg, values, io);
  const db = openCaseDb(bank);
  try {
    const all = listScans(db);
    const unknown = names.filter((n) => !all.some((s) => s.name === n));
    if (unknown.length > 0)
      throw new UsageError(`no such scans in the bank: ${unknown.join(", ")}`);
    const scans: BankScan[] = names.length === 0 ? all : all.filter((s) => names.includes(s.name));
    const files = new Map(scans.map((s) => [s.name, scanFile(raw, s.name)]));
    const outcomes: ScanOutcome[] = [];
    const record = (o: ScanOutcome): void => {
      outcomes.push(o);
      if (!values.json) io.stdout(`${describe(o)}\n`);
    };
    const opened = [...files.values()].some((f) => f !== undefined)
      ? await openTools(values, io)
      : undefined;
    try {
      for (const scan of scans) {
        const file = files.get(scan.name);
        if (file === undefined || opened === undefined) {
          record({ scan: scan.name, status: "skipped", reason: "no-file" });
          continue;
        }
        record(await markScan(db, scan, raw.read(file), opened, io));
      }
    } finally {
      await opened?.segmenter.close();
    }
    const failed = outcomes.filter((o) => o.status === "failed").length;
    if (values.json) io.stdout(`${JSON.stringify({ bank, scans: outcomes })}\n`);
    else if (outcomes.length === 0) io.stdout("the bank has no scans\n");
    return failed > 0 ? 1 : 0;
  } finally {
    db.close();
  }
}

async function crop(
  caseArg: string,
  id: string,
  file: string,
  values: Values,
  io: MarkupIo,
): Promise<number> {
  if (!/^[1-9][0-9]*$/u.test(id))
    throw new UsageError(`a segment id is a whole number, got «${id}»`);
  const { bank, raw } = openCase(caseArg, values, io);
  const db = openCaseDb(bank);
  try {
    const place = segmentPlace(db, Number(id));
    if (place === undefined) throw new Error(`no segment ${id} in the bank`);
    if (place.frame === null) throw new Error(`segment ${id} has no place on the scan (text only)`);
    const name = scanFile(raw, place.scan.name);
    if (name === undefined) throw new Error(`no raw file for scan ${place.scan.name}`);
    const codec = await io.openCodec(runtimeDir(values.runtime, io));
    const jpeg = await codec.crop(raw.read(name), place.frame);
    const out = resolve(io.cwd, file);
    writeFileSync(out, jpeg);
    io.stdout(
      values.json
        ? `${JSON.stringify({ segment: Number(id), scan: place.scan.name, frame: place.frame, file: out })}\n`
        : `segment ${id} of ${place.scan.name} → ${out}\n`,
    );
    return 0;
  } finally {
    db.close();
  }
}

function lines(caseArg: string, scan: string, values: Values, io: MarkupIo): number {
  const { bank } = openCase(caseArg, values, io);
  const db = openCaseDb(bank);
  try {
    const found = modelLines(db, scan);
    if (found.length === 0)
      throw new Error(
        `scan ${scan} has no lines of the model: run \`markup run ${caseArg} ${scan}\` first`,
      );
    io.stdout(
      values.json
        ? `${JSON.stringify(found)}\n`
        : found
            .map(
              (l) =>
                `${String(l.id)}\t${String(l.ord)}\t${String(l.x)} ${String(l.y)} ${String(l.w)}×${String(l.h)}\n`,
            )
            .join(""),
    );
    return 0;
  } finally {
    db.close();
  }
}

async function main(argv: readonly string[], io: MarkupIo): Promise<number> {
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
        "no-equalize": { type: "boolean" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values: v } = parsed;
  const [command, ...args] = positionals;
  if (command === undefined) {
    if (v.help === true) {
      io.stdout(`${HELP[""] ?? ""}\n`);
      return 0;
    }
    throw new UsageError("no command");
  }
  if (command === "" || !(command in HELP)) throw new UsageError(`unknown command «${command}»`);
  if (v.help === true) {
    io.stdout(`${HELP[command] ?? ""}\n`);
    return 0;
  }
  const values: Values = {
    json: v.json === true,
    model: v.model,
    runtime: v.runtime,
    workspace: v.workspace,
    equalize: v["no-equalize"] !== true,
  };
  if (command === "run") {
    const [caseArg, ...scans] = args;
    if (caseArg === undefined) throw new UsageError("run takes a case");
    return runScans(caseArg, scans, values, io);
  }
  if (command === "lines") {
    const [caseArg, scan, ...extra] = args;
    if (caseArg === undefined || scan === undefined || extra.length > 0)
      throw new UsageError("lines takes a case and a scan");
    return lines(caseArg, scan, values, io);
  }
  const [caseArg, id, file, ...extra] = args;
  if (caseArg === undefined || id === undefined || file === undefined || extra.length > 0)
    throw new UsageError("crop takes a case, a segment id and a file");
  return crop(caseArg, id, file, values, io);
}

/** Runs `markup <argv>`; resolves to the exit code. */
export async function runMarkup(argv: readonly string[], io: MarkupIo): Promise<number> {
  try {
    return await main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    if (argv.includes("--json"))
      io.stdout(`${JSON.stringify({ error: usage ? "usage" : "failed", message })}\n`);
    io.stderr(usage ? `${message}\n${HELP[""] ?? ""}\n` : `${message}\n`);
    return usage ? 2 : 1;
  }
}
