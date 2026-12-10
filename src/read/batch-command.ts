// The command `read-batch` as a function: arguments in, an exit code out. `prepare` writes the
// requests of a set of scans for the Message Batches API (one JSONL line per scan); `accept` takes
// the results file the API gives back and writes the scans into a run. Imennyk sends nothing to the
// API: a submitter (the ordo plugin) sends the requests file as it is and writes the results file.
// Exit codes: 0 done, 1 error (or a scan that failed), 2 wrong arguments.
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadBase } from "../dictionary/base.ts";
import { caseSnapshotStore } from "../dictionary/fs.ts";
import { openCaseDb } from "../indexing/db.ts";
import { caseHints } from "../indexing/hints.ts";
import { modelLines } from "../indexing/reading-segments.ts";
import { listScans } from "../markup/bank.ts";
import { runtimeDir, scanFile } from "../markup/command.ts";
import { caseRaw } from "../workspace/fs.ts";
import { localCase, localWorkspace, type Place } from "../workspace/local.ts";
import { type AcceptReport, type AcceptedScan, acceptBatch } from "./batch-accept.ts";
import type { ScanOpener } from "./batch-node.ts";
import { UsageError } from "./batch-usage.ts";
import {
  type BatchEffort,
  DEFAULT_BATCH_EFFORT,
  DEFAULT_BATCH_MODEL,
  DEFAULT_MAX_TOKENS,
  EFFORTS,
  batchInstructions,
  batchRequest,
  cropPlan,
  customIdOf,
  pageBounds,
  scanContent,
} from "./confession-batch.ts";
import { surnamesOf } from "./dictionary.ts";
import { recheckAccept, recheckPrepare } from "./recheck-command.ts";

const HELP: Record<string, string> = {
  "": `usage: read-batch <command> [options]
  prepare <case> [scan…]                  write the requests of the scans for the Message Batches API
  accept <case> <run id> <results.jsonl>  write the results of a batch into a run
  recheck prepare <case> [scan…]          the second pass: requests for the rows to read again
  recheck accept <results.jsonl>          the second pass: the answers into the compact files

  Confession lists in the compact notation (references/document-types/confession.md). Imennyk
  sends nothing to the API: a submitter sends the requests file as it is and writes the results
  file (the contract is docs/batch-reading.md). Every command takes --help and --json.
  Exit codes: 0 done, 1 error or a scan that failed, 2 wrong arguments.`,
  prepare: `usage: read-batch prepare <case> [scan…] --out FILE [options]
  Writes one line per scan to FILE: a request object of the Message Batches API
  ({"custom_id", "params"}). The scans are those named, or --range FIRST-LAST (the scans of the
  bank from FIRST to LAST in the order of the bank); each needs its raw file in the case.
  Every request has the strips of the spread and enlarged crops of the name column with the ruler
  of the scan's pixels and the ids of the lines of the model's markup (markup run first).
  --range A-B          the scans of the bank from A to B
  --model M            the model (default ${DEFAULT_BATCH_MODEL})
  --effort E           low, medium, high, xhigh or max (default ${DEFAULT_BATCH_EFFORT})
  --max-tokens N       default ${String(DEFAULT_MAX_TOKENS)}
  --year Y             the year of the document (the base of ages)
  --pages L:a-b,R:c-d  x ranges of the pages (default: the two halves of the spread)
  --cols L:a-b,R:c-d   x ranges of the name column of each page, written into every file
  --cols-file F        JSON {"<scan>": "L:a-b,R:c-d"}: the name column of single scans
  --notes F            rules of this case, added to the instructions after the recipe
  --surnames F         one surname per line (repeatable), added to those of the bank
  --names F            a list of spellings (given names, patronymics), one per line (repeatable)
  --recipe F           the recipe (default: document-types/confession.md of the skill)
  --strip-zoom Z       enlargement of the strips (default 0.6)
  --zoom Z             enlargement of the name column (default 1.75)
  --quality Q          JPEG quality of the images (default 80)
  --runtime DIR        where sharp is when it is not beside the script (as for markup)`,
  accept: `usage: read-batch accept <case> <run id> <results.jsonl> --dir DIR [--overwrite] [--json]
  Reads the results file of a batch (lines {"custom_id", "result"} as the API gives them). The
  answer of every scan becomes DIR/<scan>.txt (an existing file is kept unless --overwrite; a
  cut-off answer goes to DIR/failed/<scan>.txt). Then the files are written into the run in the
  order of the scans, each with the check of \`indexing compact\`; the first scan that fails or
  has no file stops the writing, and the scans after it wait. Prints errored, expired and refused
  scans, the failed check, the tokens and the cost at batch prices. Run it again after fixing a
  file: scans already in the run are skipped.
  --files-only         write the compact files only, nothing into the run (before \`recheck\`)`,
  recheck: `usage: read-batch recheck prepare <case> [scan…] --dir DIR --out FILE [options]
       read-batch recheck accept <results.jsonl> --dir DIR [--plan FILE] [--json]
  The second pass over the compact files of the first (\`accept --files-only\`). prepare marks the
  rows of persons to read again (a surname the case does not know, or a rare one beside a frequent
  one; a given name or patronymic not in the lists; a doubt; surnames that disagree in a household
  or between neighbouring heads; ages that break a household), cuts each group of neighbouring
  marked rows from the lines of the model's markup, enlarged, and writes one request per group of
  groups of a scan (at most 20 images) with the first reading and candidates found by code, and
  the plan (DIR/recheck-plan.json unless --plan). accept puts the answers into DIR/<scan>.txt
  (fields, text of the row, doubts; the first pass is kept in DIR/pass1/) and writes
  DIR/recheck-report.tsv; then \`read-batch accept\` writes the files into the run.
  --dir DIR            the folder of the compact files
  --out FILE           the requests file (prepare)
  --plan FILE          the plan (default DIR/recheck-plan.json)
  --surnames F         surnames known to the case: form or form|n per line (repeatable)
  --given F            spellings of given names: form|gender|n per line (repeatable)
  --patronymic F       spellings of patronymics, the same (repeatable)
  --notes F            rules of this case, added to the instructions
  --model M            the model (default ${DEFAULT_BATCH_MODEL})
  --effort E           default high
  --max-tokens N       default 16000
  --zoom Z             enlargement of the name column (default 3)
  --pages L:a-b,R:c-d  x ranges of the pages (default: the two halves of the spread)
  --quality Q          JPEG quality (default 80)`,
};

/** What the command needs from outside its process. */
export interface ReadBatchIo extends Place {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** Opens scans for cutting (sharp); loaded only when a scan is cut. */
  readonly openScans: (runtimeDir: string, quality: number) => Promise<ScanOpener>;
  /** The recipe of the confession list that comes with the skill. */
  readonly recipe: string;
}

function numberOf(value: string | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0)
    throw new UsageError(`--${name} is a positive number: ${value}`);
  return n;
}

/** `L:100-900,R:3000-3900` → {L: [100, 900], R: [3000, 3900]}. */
export function parseRanges(text: string, what: string): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const part of text.split(",")) {
    const m = /^\s*([A-Za-z0-9]+):(\d+)-(\d+)\s*$/u.exec(part);
    if (m === null) throw new UsageError(`${what}: «${part}» is not NAME:x0-x1`);
    const [, name = "", a = "", b = ""] = m;
    if (Number(b) <= Number(a)) throw new UsageError(`${what}: «${part}» ends before it begins`);
    out[name] = [Number(a), Number(b)];
  }
  return out;
}

function listFile(path: string): string[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
}

interface PrepareValues {
  readonly out: string;
  readonly range: string | undefined;
  readonly model: string;
  readonly effort: BatchEffort;
  readonly maxTokens: number;
  readonly year: number | undefined;
  readonly pages: Record<string, [number, number]> | undefined;
  readonly cols: Record<string, [number, number]> | undefined;
  readonly colsFile: string | undefined;
  readonly notes: string | undefined;
  readonly surnames: readonly string[];
  readonly names: readonly string[];
  readonly recipe: string | undefined;
  readonly stripZoom: number;
  readonly zoom: number;
  readonly quality: number;
  readonly runtime: string | undefined;
  readonly workspace: string | undefined;
  readonly json: boolean;
}

interface PreparedScan {
  readonly scan: string;
  readonly customId?: string;
  readonly status: "written" | "skipped";
  readonly reason?: string;
  readonly images?: number;
  readonly bytes?: number;
  /** Image tokens as the API counts them (width × height / 750 of each image). */
  readonly imageTokens?: number;
}

async function prepare(
  caseArg: string,
  names: readonly string[],
  values: PrepareValues,
  io: ReadBatchIo,
): Promise<number> {
  const location = localCase(caseArg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank)) {
    throw new Error(`no bank at ${location.bank}: run \`indexing init\` first`);
  }
  const db = openCaseDb(location.bank);
  try {
    const all = listScans(db);
    let scans = all;
    if (values.range !== undefined) {
      const m = /^(.+?)-(.+)$/u.exec(values.range);
      const from = all.findIndex((s) => s.name === m?.[1]);
      const to = all.findIndex((s) => s.name === m?.[2]);
      if (m === null || from === -1 || to === -1 || to < from) {
        throw new UsageError(
          `--range ${values.range}: two scans of the bank, the first before the last`,
        );
      }
      scans = all.slice(from, to + 1);
    }
    if (names.length > 0) {
      const unknown = names.filter((n) => !all.some((s) => s.name === n));
      if (unknown.length > 0)
        throw new UsageError(`no such scans in the bank: ${unknown.join(", ")}`);
      scans = scans.filter((s) => names.includes(s.name));
    }
    if (values.range === undefined && names.length === 0) {
      throw new UsageError("prepare takes scans or --range");
    }
    const ids = new Map<string, string>();
    for (const scan of all) {
      const id = customIdOf(scan.name);
      const other = ids.get(id);
      if (other !== undefined)
        throw new Error(`scans «${other}» and «${scan.name}» share the id ${id}`);
      ids.set(id, scan.name);
    }
    const colsOf: Record<string, Record<string, [number, number]>> = {};
    if (values.colsFile !== undefined) {
      const parsed: unknown = JSON.parse(readFileSync(resolve(io.cwd, values.colsFile), "utf8"));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new UsageError('--cols-file is a JSON object {scan: "L:a-b,R:c-d"}');
      }
      for (const [scan, text] of Object.entries(parsed)) {
        if (typeof text !== "string")
          throw new UsageError(`--cols-file: «${scan}» is not a string`);
        colsOf[scan] = parseRanges(text, `--cols-file ${scan}`);
      }
    }
    const base = loadBase(caseSnapshotStore(location.dir));
    const surnames = [
      ...new Set([
        ...surnamesOf(caseHints(db, { base })),
        ...values.surnames.flatMap((file) => listFile(resolve(io.cwd, file))),
      ]),
    ];
    const recipe =
      values.recipe === undefined
        ? io.recipe
        : readFileSync(resolve(io.cwd, values.recipe), "utf8");
    const system = batchInstructions({
      recipe,
      ...(values.notes === undefined
        ? {}
        : { notes: readFileSync(resolve(io.cwd, values.notes), "utf8") }),
      dictionaries: {
        surnames,
        lists: values.names.map((file) => ({
          title: `Spellings (${file.split("/").at(-1) ?? file}): one spelling per line with what is known about it`,
          lines: listFile(resolve(io.cwd, file)),
        })),
      },
    });
    const raw = caseRaw(location.dir, location.raw);
    const out = resolve(io.cwd, values.out);
    const fd = openSync(out, "w");
    const outcomes: PreparedScan[] = [];
    let open: ScanOpener | undefined;
    try {
      for (const scan of scans) {
        const file = scanFile(raw, scan.name);
        if (file === undefined) {
          outcomes.push({ scan: scan.name, status: "skipped", reason: "no raw file" });
          continue;
        }
        open ??= await io.openScans(runtimeDir(values.runtime, io), values.quality);
        const image = await open(raw.read(file));
        if (image.width !== scan.width || image.height !== scan.height) {
          outcomes.push({
            scan: scan.name,
            status: "skipped",
            reason: `the file is ${String(image.width)}×${String(image.height)}, the bank has ${String(scan.width)}×${String(scan.height)}`,
          });
          continue;
        }
        const lines = modelLines(db, scan.name);
        const cols = colsOf[scan.name] ?? values.cols;
        const crops = cropPlan(scan, {
          ...(values.pages === undefined ? {} : { pages: values.pages }),
          ...(cols === undefined ? {} : { cols }),
          stripZoom: values.stripZoom,
          columnZoom: values.zoom,
          lines,
        });
        const images = await image.cut(crops);
        const request = batchRequest({
          scan: scan.name,
          model: values.model,
          effort: values.effort,
          maxTokens: values.maxTokens,
          system,
          content: scanContent({
            scan: scan.name,
            width: scan.width,
            height: scan.height,
            ...(values.year === undefined ? {} : { year: values.year }),
            pages: pageBounds(scan.width, values.pages),
            ...(cols === undefined ? {} : { cols }),
            modelLines: lines.length,
            images,
          }),
        });
        const line = `${JSON.stringify(request)}\n`;
        writeSync(fd, line);
        outcomes.push({
          scan: scan.name,
          customId: request.custom_id,
          status: "written",
          images: images.length,
          bytes: Buffer.byteLength(line),
          imageTokens: crops.reduce(
            (sum, c) => sum + Math.ceil(((c.outW + c.left + c.right) * c.outH) / 750),
            0,
          ),
        });
        if (!values.json) {
          io.stdout(
            `${scan.name}\t${request.custom_id}\t${String(images.length)} images\t${String(Math.round(Buffer.byteLength(line) / 1024))} KB\n`,
          );
        }
      }
    } finally {
      closeSync(fd);
    }
    const written = outcomes.filter((o) => o.status === "written");
    const summary = {
      file: out,
      model: values.model,
      effort: values.effort,
      requests: written.length,
      bytes: written.reduce((sum, o) => sum + (o.bytes ?? 0), 0),
      largest: Math.max(0, ...written.map((o) => o.bytes ?? 0)),
      imageTokens: written.reduce((sum, o) => sum + (o.imageTokens ?? 0), 0),
      systemChars: system.length,
      skipped: outcomes.filter((o) => o.status === "skipped"),
    };
    if (values.json) io.stdout(`${JSON.stringify({ ...summary, scans: outcomes })}\n`);
    else {
      for (const o of summary.skipped) io.stdout(`${o.scan}\tskipped: ${o.reason ?? ""}\n`);
      io.stdout(
        `${String(summary.requests)} requests → ${out} (${String(Math.round(summary.bytes / 1048576))} MB, largest line ${String(Math.round(summary.largest / 1024))} KB, ≈ ${String(summary.imageTokens)} image tokens, instructions ${String(summary.systemChars)} characters)\n`,
      );
    }
    return 0;
  } finally {
    db.close();
  }
}

function describe(s: AcceptedScan): string {
  const parts = [s.scan, s.result];
  if (s.message !== undefined) parts.push(s.message);
  parts.push(`file ${s.file}`, s.ingest);
  if (s.summary !== undefined) {
    parts.push(
      `${String(s.summary.persons)} persons, ${String(s.summary.households)} households, counters ${String(s.summary.counters.m)}/${String(s.summary.counters.f)}`,
    );
  }
  if (s.error !== undefined) parts.push(s.error);
  return parts.join("\t");
}

function money(cost: number | undefined): string {
  return cost === undefined ? "no price for this model" : `$${cost.toFixed(2)}`;
}

function printReport(report: AcceptReport, io: ReadBatchIo): void {
  for (const scan of report.scans) io.stdout(`${describe(scan)}\n`);
  for (const id of report.unknown) io.stdout(`${id}\tno scan of the bank has this custom_id\n`);
  const u = report.usage;
  const count = (status: AcceptedScan["ingest"]): number =>
    report.scans.filter((s) => s.ingest === status).length;
  io.stdout(
    `ingested ${String(count("ingested"))}, already ${String(count("already"))}, failed ${String(count("failed"))}, waiting ${String(count("waiting"))}, held ${String(count("held"))}; ` +
      `tokens in ${String(u.input)}, cache read ${String(u.cacheRead)}, cache write ${String(u.cacheWrite5m + u.cacheWrite1h)}, out ${String(u.output)}; ` +
      `cost at batch prices ${money(report.cost)}${report.models.length === 0 ? "" : ` (${report.models.join(", ")})`}\n`,
  );
}

function accept(
  caseArg: string,
  runArg: string,
  resultsFile: string,
  dir: string,
  overwrite: boolean,
  values: {
    readonly workspace: string | undefined;
    readonly json: boolean;
    readonly filesOnly: boolean;
  },
  io: ReadBatchIo,
): number {
  const runId = Number(runArg);
  if (!Number.isInteger(runId) || runId < 1)
    throw new UsageError(`a run id is a whole number: ${runArg}`);
  const location = localCase(caseArg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank)) throw new Error(`no bank at ${location.bank}`);
  const folder = resolve(io.cwd, dir);
  mkdirSync(folder, { recursive: true });
  const path = (scan: string): string => join(folder, `${scan}.txt`);
  const db = openCaseDb(location.bank);
  try {
    const report = acceptBatch(
      db,
      runId,
      readFileSync(resolve(io.cwd, resultsFile), "utf8"),
      {
        read: (scan) => (existsSync(path(scan)) ? readFileSync(path(scan), "utf8") : undefined),
        write: (scan, text) => {
          writeFileSync(path(scan), text);
        },
        writeFailed: (scan, text) => {
          mkdirSync(join(folder, "failed"), { recursive: true });
          writeFileSync(join(folder, "failed", `${scan}.txt`), text);
        },
      },
      {
        overwrite,
        base: loadBase(caseSnapshotStore(location.dir)),
        filesOnly: values.filesOnly,
      },
    );
    if (values.json) io.stdout(`${JSON.stringify(report)}\n`);
    else printReport(report, io);
    const bad = values.filesOnly
      ? report.scans.some((s) => s.file === "none")
      : report.scans.some((s) => s.ingest === "failed" || s.ingest === "waiting");
    return bad || report.unknown.length > 0 ? 1 : 0;
  } finally {
    db.close();
  }
}

async function main(argv: readonly string[], io: ReadBatchIo): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
        out: { type: "string" },
        range: { type: "string" },
        model: { type: "string" },
        effort: { type: "string" },
        "max-tokens": { type: "string" },
        year: { type: "string" },
        pages: { type: "string" },
        cols: { type: "string" },
        "cols-file": { type: "string" },
        notes: { type: "string" },
        surnames: { type: "string", multiple: true },
        names: { type: "string", multiple: true },
        recipe: { type: "string" },
        "strip-zoom": { type: "string" },
        zoom: { type: "string" },
        quality: { type: "string" },
        runtime: { type: "string" },
        dir: { type: "string" },
        overwrite: { type: "boolean" },
        "files-only": { type: "boolean" },
        plan: { type: "string" },
        given: { type: "string", multiple: true },
        patronymic: { type: "string", multiple: true },
        workspace: { type: "string" },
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
  const json = v.json === true;
  if (command === "recheck") {
    const [action, ...rest] = args;
    if (v.dir === undefined) throw new UsageError("recheck needs --dir DIR of the compact files");
    if (action === "prepare") {
      const [caseArg, ...names] = rest;
      if (caseArg === undefined) throw new UsageError("recheck prepare takes a case");
      if (v.out === undefined) throw new UsageError("recheck prepare needs --out FILE");
      const effort = EFFORTS.find((e) => e === (v.effort ?? "high"));
      if (effort === undefined) throw new UsageError(`--effort is one of ${EFFORTS.join(", ")}`);
      const quality = numberOf(v.quality, "quality", 80);
      if (quality > 100) throw new UsageError("--quality is at most 100");
      return recheckPrepare(
        caseArg,
        names,
        {
          dir: v.dir,
          out: v.out,
          plan: v.plan,
          model: v.model ?? DEFAULT_BATCH_MODEL,
          effort,
          maxTokens: Math.round(numberOf(v["max-tokens"], "max-tokens", 16_000)),
          pages: v.pages === undefined ? undefined : parseRanges(v.pages, "--pages"),
          notes: v.notes,
          surnames: v.surnames ?? [],
          given: v.given ?? [],
          patronymic: v.patronymic ?? [],
          zoom: numberOf(v.zoom, "zoom", 3),
          quality,
          runtime: v.runtime,
          workspace: v.workspace,
          json,
        },
        io,
      );
    }
    if (action === "accept") {
      const [results, ...extra] = rest;
      if (results === undefined || extra.length > 0) {
        throw new UsageError("recheck accept takes a results file");
      }
      return recheckAccept(results, { dir: v.dir, plan: v.plan, json }, io);
    }
    throw new UsageError("recheck is prepare or accept");
  }
  if (command === "prepare") {
    const [caseArg, ...names] = args;
    if (caseArg === undefined) throw new UsageError("prepare takes a case");
    if (v.out === undefined) throw new UsageError("prepare needs --out FILE");
    const effort = EFFORTS.find((e) => e === (v.effort ?? DEFAULT_BATCH_EFFORT));
    if (effort === undefined) throw new UsageError(`--effort is one of ${EFFORTS.join(", ")}`);
    const year = v.year === undefined ? undefined : Number(v.year);
    if (year !== undefined && !Number.isInteger(year))
      throw new UsageError(`--year is a year: ${v.year ?? ""}`);
    const quality = numberOf(v.quality, "quality", 80);
    if (quality > 100) throw new UsageError("--quality is at most 100");
    return prepare(
      caseArg,
      names,
      {
        out: v.out,
        range: v.range,
        model: v.model ?? DEFAULT_BATCH_MODEL,
        effort,
        maxTokens: Math.round(numberOf(v["max-tokens"], "max-tokens", DEFAULT_MAX_TOKENS)),
        year,
        pages: v.pages === undefined ? undefined : parseRanges(v.pages, "--pages"),
        cols: v.cols === undefined ? undefined : parseRanges(v.cols, "--cols"),
        colsFile: v["cols-file"],
        notes: v.notes,
        surnames: v.surnames ?? [],
        names: v.names ?? [],
        recipe: v.recipe,
        stripZoom: numberOf(v["strip-zoom"], "strip-zoom", 0.6),
        zoom: numberOf(v.zoom, "zoom", 1.75),
        quality,
        runtime: v.runtime,
        workspace: v.workspace,
        json,
      },
      io,
    );
  }
  const [caseArg, runArg, results, ...extra] = args;
  if (caseArg === undefined || runArg === undefined || results === undefined || extra.length > 0) {
    throw new UsageError("accept takes a case, a run id and a results file");
  }
  if (v.dir === undefined) throw new UsageError("accept needs --dir DIR for the compact files");
  return accept(
    caseArg,
    runArg,
    results,
    v.dir,
    v.overwrite === true,
    { workspace: v.workspace, json, filesOnly: v["files-only"] === true },
    io,
  );
}

/** Runs `read-batch <argv>`; resolves to the exit code. */
export async function runReadBatch(argv: readonly string[], io: ReadBatchIo): Promise<number> {
  try {
    return await main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    if (argv.includes("--json")) {
      io.stdout(`${JSON.stringify({ error: usage ? "usage" : "failed", message })}\n`);
    }
    io.stderr(usage ? `${message}\n${HELP[""] ?? ""}\n` : `${message}\n`);
    return usage ? 2 : 1;
  }
}
