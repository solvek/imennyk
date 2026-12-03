// The results of a batch of confession scans into the bank. Every line of the results file is a
// line of the Message Batches results (`custom_id`, `result`). An answer becomes the compact file
// of its scan; then the files go into the run in the order of the scans of the bank, each with the
// same check as `indexing compact` (the schema, the counters of men and women continuing across
// the scans of the run, `printed`). A scan that fails, or has no file, stops the writing there:
// the scans after it wait, since the counters, `cont -`, `place -` and `section -` of each continue
// the one before. A file already in the folder is kept (it may have been fixed by hand), so
// running the acceptance again continues where it stopped.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { BaseDictionary } from "../dictionary/base.ts";
import { compactIntoRun } from "../indexing/compact-run.ts";
import type { CompactSummary } from "../indexing/compact.ts";
import { selectRows } from "../indexing/db.ts";
import { customIdOf } from "./confession-batch.ts";
import { type TokenUsage, NO_USAGE, addUsage, batchCost } from "./prices.ts";
import { readScanNames } from "./progress.ts";

/** Where the compact files of the scans live. */
export interface CompactStore {
  read(scan: string): string | undefined;
  write(scan: string, text: string): void;
  /** Keeps an answer that is not a file (cut off), for a person to look at. */
  writeFailed(scan: string, text: string): void;
}

export const usageSchema = z.object({
  input_tokens: z.number(),
  output_tokens: z.number(),
  cache_creation_input_tokens: z.number().nullable().optional(),
  cache_read_input_tokens: z.number().nullable().optional(),
  cache_creation: z
    .object({ ephemeral_5m_input_tokens: z.number(), ephemeral_1h_input_tokens: z.number() })
    .nullable()
    .optional(),
});

export const resultLine = z.object({
  custom_id: z.string(),
  result: z.discriminatedUnion("type", [
    z.object({
      type: z.literal("succeeded"),
      message: z.object({
        model: z.string(),
        stop_reason: z.string().nullable(),
        content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
        usage: usageSchema,
      }),
    }),
    z.object({
      type: z.literal("errored"),
      error: z
        .object({
          error: z.object({ type: z.string(), message: z.string() }).optional(),
        })
        .optional(),
    }),
    z.object({ type: z.literal("canceled") }),
    z.object({ type: z.literal("expired") }),
  ]),
});

/** What the batch gave for a scan. */
export type ResultStatus =
  "succeeded" | "errored" | "canceled" | "expired" | "refused" | "cut-off" | "empty";

/** What became of the scan in the bank. */
/** What became of the scan in the bank; `held` — files only, nothing written into the run. */
export type IngestStatus = "ingested" | "already" | "failed" | "waiting" | "held";

export interface AcceptedScan {
  readonly scan: string;
  readonly customId: string;
  readonly result: ResultStatus;
  /** Why the batch gave no file: the error of the API, the stop reason. */
  readonly message?: string;
  /** The file of the scan: written now, kept as it was, or none. */
  readonly file: "written" | "kept" | "none";
  readonly ingest: IngestStatus;
  /** Why the scan was not written: the error of the check, or the scan it waits for. */
  readonly error?: string;
  readonly summary?: CompactSummary;
  readonly warnings?: readonly string[];
  readonly model?: string;
  readonly usage?: TokenUsage;
  readonly cost?: number;
}

export interface AcceptReport {
  readonly scans: readonly AcceptedScan[];
  /** Lines whose `custom_id` is no scan of the bank. */
  readonly unknown: readonly string[];
  readonly usage: TokenUsage;
  /** Dollars at batch prices; undefined when a model has no price. */
  readonly cost: number | undefined;
  readonly models: readonly string[];
}

export function usageOf(usage: z.infer<typeof usageSchema>): TokenUsage {
  const created = usage.cache_creation_input_tokens ?? 0;
  const split = usage.cache_creation;
  return {
    input: usage.input_tokens,
    output: usage.output_tokens,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    // The requests ask for an hour; without the split all of it is counted at that rate.
    cacheWrite5m: split?.ephemeral_5m_input_tokens ?? 0,
    cacheWrite1h: split === null || split === undefined ? created : split.ephemeral_1h_input_tokens,
  };
}

/** The text of an answer as a compact file of `scan`: no fences, the `scan` line its own. */
export function answerFile(text: string, scan: string): string {
  let body = text.trim();
  const fenced = /^```[^\n]*\n([\s\S]*?)\n?```$/u.exec(body);
  if (fenced?.[1] !== undefined) body = fenced[1].trim();
  const lines = body.split("\n");
  const at = lines.findIndex((line) => /^scan(\s|$)/u.test(line.trim()));
  if (at === -1) lines.unshift(`scan ${scan}`);
  else lines[at] = `scan ${scan}`;
  return `${lines.join("\n")}\n`;
}

interface Pending {
  scan: string;
  customId: string;
  result: ResultStatus;
  message?: string;
  file: AcceptedScan["file"];
  model?: string;
  usage?: TokenUsage;
  cost?: number;
}

/**
 * Accepts the results of a batch into a run: writes the compact file of every answered scan,
 * then writes the files into the run in the order of the scans, stopping at the first that fails.
 */
export function acceptBatch(
  db: DatabaseSync,
  runId: number,
  results: string,
  store: CompactStore,
  options: {
    readonly overwrite?: boolean;
    readonly base?: BaseDictionary;
    /** Write the compact files only, nothing into the run (the second pass comes between). */
    readonly filesOnly?: boolean;
  } = {},
): AcceptReport {
  const scans = selectRows(
    db,
    z.object({ id: z.number(), name: z.string() }),
    "select id, name from scan order by id",
  );
  const byCustomId = new Map(scans.map((scan) => [customIdOf(scan.name), scan]));
  const pending = new Map<string, Pending>();
  const order = new Map<string, number>();
  const unknown: string[] = [];
  let total = NO_USAGE;
  let cost: number | undefined = 0;
  const models = new Set<string>();

  results.split("\n").forEach((raw, index) => {
    if (raw.trim() === "") return;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error(`results line ${String(index + 1)} is not JSON`);
    }
    const parsed = resultLine.safeParse(value);
    if (!parsed.success) {
      throw new Error(
        `results line ${String(index + 1)} is not a result of a batch: ${parsed.error.message}`,
      );
    }
    const line = parsed.data;
    const scan = byCustomId.get(line.custom_id);
    if (scan === undefined) {
      unknown.push(line.custom_id);
      return;
    }
    if (pending.has(scan.name)) {
      throw new Error(`results line ${String(index + 1)}: a second result for «${scan.name}»`);
    }
    order.set(scan.name, scan.id);
    const item: Pending = {
      scan: scan.name,
      customId: line.custom_id,
      result: line.result.type,
      file: store.read(scan.name) === undefined ? "none" : "kept",
    };
    const result = line.result;
    if (result.type === "errored") {
      const error = result.error?.error;
      item.message = error === undefined ? "errored" : `${error.type}: ${error.message}`;
    } else if (result.type === "succeeded") {
      const message = result.message;
      const usage = usageOf(message.usage);
      const scanCost = batchCost(message.model, usage);
      models.add(message.model);
      total = addUsage(total, usage);
      cost = cost === undefined || scanCost === undefined ? undefined : cost + scanCost;
      item.model = message.model;
      item.usage = usage;
      if (scanCost !== undefined) item.cost = scanCost;
      const text = message.content
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("");
      if (message.stop_reason === "refusal") {
        item.result = "refused";
        item.message = "the model declined to answer (stop_reason refusal)";
      } else if (message.stop_reason === "max_tokens") {
        item.result = "cut-off";
        item.message = "the answer was cut off (max_tokens)";
        store.writeFailed(scan.name, text);
      } else if (text.trim() === "") {
        item.result = "empty";
        item.message = "the answer has no text";
      } else if (item.file === "none" || options.overwrite === true) {
        store.write(scan.name, answerFile(text, scan.name));
        item.file = "written";
      }
    }
    pending.set(scan.name, item);
  });

  // Into the run, scan after scan.
  const done = readScanNames(db, runId);
  const lastDone = Math.max(0, ...scans.filter((s) => done.has(s.name)).map((s) => s.id));
  const accepted: AcceptedScan[] = [];
  let blocker: string | undefined;
  const idOf = (item: Pending): number => order.get(item.scan) ?? 0;
  for (const item of [...pending.values()].toSorted((a, b) => idOf(a) - idOf(b))) {
    const rest: Pending = item;
    if (options.filesOnly === true) {
      accepted.push({ ...rest, ingest: done.has(item.scan) ? "already" : "held" });
      continue;
    }
    if (done.has(item.scan)) {
      accepted.push({ ...rest, ingest: "already" });
      continue;
    }
    if (blocker !== undefined) {
      accepted.push({ ...rest, ingest: "waiting", error: `waits for scan «${blocker}»` });
      continue;
    }
    if (idOf(item) < lastDone) {
      blocker = item.scan;
      accepted.push({
        ...rest,
        ingest: "failed",
        error: "a later scan of this run is already written; this one would break the order",
      });
      continue;
    }
    const text = store.read(item.scan);
    if (text === undefined) {
      blocker = item.scan;
      accepted.push({ ...rest, ingest: "waiting", error: "no compact file for this scan" });
      continue;
    }
    const named = /^\s*scan\s+(.+?)\s*$/mu.exec(text)?.[1];
    if (named !== item.scan) {
      blocker = item.scan;
      accepted.push({
        ...rest,
        ingest: "failed",
        error: `the compact file names scan «${named ?? ""}», not «${item.scan}»`,
      });
      continue;
    }
    try {
      const { summary, result } = compactIntoRun(
        db,
        runId,
        text,
        options.base === undefined ? {} : { base: options.base },
      );
      accepted.push({
        ...rest,
        ingest: "ingested",
        summary,
        ...(result.warnings.length === 0 ? {} : { warnings: result.warnings }),
      });
    } catch (error) {
      blocker = item.scan;
      accepted.push({
        ...rest,
        ingest: "failed",
        error: error instanceof Error ? error.message : "the file was refused",
      });
    }
  }
  return { scans: accepted, unknown, usage: total, cost, models: [...models] };
}
