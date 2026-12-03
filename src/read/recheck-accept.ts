// The answers of the second pass into the compact files: for every key of the plan the answer
// gives the given name, patronymic, surname and age, the text of the row and its doubts; they
// replace those of the person in its file. A row the file no longer has as the plan saw it is left
// alone (a person may have fixed it), and a key without a well-formed answer keeps the first pass.
import { z } from "zod";
import { resultLine, usageOf } from "./batch-accept.ts";
import { type TokenUsage, NO_USAGE, addUsage, batchCost } from "./prices.ts";
import type { RecheckPlan, RecheckReason } from "./recheck.ts";

/** Where the compact files are, with a place for the first pass of a file changed. */
export interface RecheckStore {
  read(scan: string): string | undefined;
  write(scan: string, text: string): void;
  /** Keeps the file of the first pass once, before the first change. */
  keepFirst(scan: string, text: string): void;
}

/** An answer for one key. */
export interface RecheckAnswer {
  readonly given: string;
  readonly patronymic: string;
  readonly surname: string;
  readonly age: string;
  readonly text?: string;
  readonly doubts: readonly string[];
}

const DOUBT = /^(given|patronymic|surname);[^;]*(;.*)?$/u;

/** The blocks of an answer by key; lines that fit no block are named. */
export function parseAnswer(text: string): {
  answers: Map<string, RecheckAnswer>;
  errors: string[];
} {
  const answers = new Map<string, RecheckAnswer>();
  const errors: string[] = [];
  let key: string | undefined;
  let current: { -readonly [K in keyof RecheckAnswer]: RecheckAnswer[K] } | undefined;
  let doubts: string[] = [];
  const close = (): void => {
    if (key !== undefined && current !== undefined) {
      if (answers.has(key)) errors.push(`${key}: a second answer`);
      else answers.set(key, { ...current, doubts });
    }
    key = undefined;
    current = undefined;
    doubts = [];
  };
  for (const raw of text.replace(/^```[^\n]*\n|```\s*$/gu, "").split("\n")) {
    const line = raw.trim();
    if (line === "") continue;
    const head = /^(r\d+);(.*)$/u.exec(line);
    if (head !== null) {
      close();
      const fields = (head[2] ?? "").split(";").map((f) => f.trim());
      if (fields.length !== 4) {
        errors.push(`${head[1] ?? ""}: ${String(fields.length)} fields, not 4`);
        continue;
      }
      const [given = "", patronymic = "", surname = "", age = ""] = fields;
      key = head[1];
      current = { given, patronymic, surname, age, doubts: [] };
      continue;
    }
    if (current === undefined) {
      errors.push(`a line outside a block: ${line}`);
      continue;
    }
    if (line.startsWith("=")) current.text = line.slice(1).trim();
    else if (line.startsWith("!")) {
      const doubt = line.slice(1).trim();
      if (DOUBT.test(doubt)) doubts.push(doubt);
      else errors.push(`${key ?? ""}: not a doubt: ${line}`);
    } else errors.push(`${key ?? ""}: a line outside the format: ${line}`);
  }
  close();
  return { answers, errors };
}

/** The person line with the four fields of the answer. */
export function correctedLine(raw: string, answer: RecheckAnswer): string {
  const parts = raw.trim().split(";");
  while (parts.length < 7) parts.push("");
  parts[3] = answer.given;
  parts[4] = answer.patronymic;
  parts[5] = answer.surname;
  parts[6] = answer.age;
  return parts.join(";");
}

/** What became of a key. */
export type RecheckStatus =
  "changed" | "same" | "already" | "conflict" | "no-answer" | "malformed" | "no-file";

export interface RecheckChange {
  readonly field: "given" | "patronymic" | "surname" | "age" | "text" | "doubts";
  readonly from: string;
  readonly to: string;
}

export interface RecheckedRow {
  readonly scan: string;
  readonly customId: string;
  readonly key: string;
  readonly y: number;
  readonly page: string;
  readonly reasons: readonly RecheckReason[];
  readonly status: RecheckStatus;
  readonly changes: readonly RecheckChange[];
  readonly error?: string;
}

export interface RecheckReport {
  readonly rows: readonly RecheckedRow[];
  /** Requests of the plan without a succeeded answer, with why. */
  readonly failed: readonly { readonly customId: string; readonly why: string }[];
  /** Lines of the results whose `custom_id` the plan does not have. */
  readonly unknown: readonly string[];
  readonly usage: TokenUsage;
  readonly cost: number | undefined;
  readonly models: readonly string[];
}

interface Block {
  readonly start: number;
  readonly end: number;
  readonly person: string;
  readonly text?: string;
  readonly doubts: readonly string[];
}

/** The block of the person whose line is at `start`: the line and its `=` and `!` lines. */
function blockAt(lines: readonly string[], start: number): Block | undefined {
  const person = lines[start];
  if (person === undefined) return undefined;
  let end = start;
  let text: string | undefined;
  const doubts: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = (lines[i] ?? "").trim();
    if (line.startsWith("=")) text = line.slice(1).trim();
    else if (line.startsWith("!")) doubts.push(line.slice(1).trim());
    else break;
    end = i;
  }
  return { start, end, person, ...(text === undefined ? {} : { text }), doubts };
}

function fieldsOf(raw: string): Record<"given" | "patronymic" | "surname" | "age", string> {
  const parts = raw
    .trim()
    .split(";")
    .map((p) => p.trim());
  return {
    given: parts[3] ?? "",
    patronymic: parts[4] ?? "",
    surname: parts[5] ?? "",
    age: parts[6] ?? "",
  };
}

/** Accepts the results of a second pass into the files of the plan. */
export function acceptRecheck(
  plan: RecheckPlan,
  results: string,
  store: RecheckStore,
): RecheckReport {
  const byId = new Map(plan.requests.map((request) => [request.customId, request]));
  const answers = new Map<string, { answers: Map<string, RecheckAnswer>; errors: string[] }>();
  const failed: { customId: string; why: string }[] = [];
  const unknown: string[] = [];
  const models = new Set<string>();
  let usage = NO_USAGE;
  let cost: number | undefined = 0;
  results.split("\n").forEach((raw, index) => {
    if (raw.trim() === "") return;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error(`results line ${String(index + 1)} is not JSON`);
    }
    const line = resultLine.parse(value);
    if (!byId.has(line.custom_id)) {
      unknown.push(line.custom_id);
      return;
    }
    if (answers.has(line.custom_id) || failed.some((f) => f.customId === line.custom_id)) {
      throw new Error(`results line ${String(index + 1)}: a second result for ${line.custom_id}`);
    }
    const result = line.result;
    if (result.type !== "succeeded") {
      failed.push({ customId: line.custom_id, why: result.type });
      return;
    }
    const message = result.message;
    const used = usageOf(message.usage);
    usage = addUsage(usage, used);
    const price = batchCost(message.model, used);
    cost = cost === undefined || price === undefined ? undefined : cost + price;
    models.add(message.model);
    if (message.stop_reason === "max_tokens" || message.stop_reason === "refusal") {
      failed.push({ customId: line.custom_id, why: message.stop_reason });
      return;
    }
    const text = message.content
      .filter((block) => block.type === "text")
      .map((block) => block.text ?? "")
      .join("");
    answers.set(line.custom_id, parseAnswer(text));
  });

  const rows: RecheckedRow[] = [];
  const scans = [...new Set(plan.requests.map((r) => r.scan))];
  for (const scan of scans) {
    const original = store.read(scan);
    const lines = original?.split("\n") ?? [];
    const edits = new Map<number, { block: Block; replacement: string[] }>();
    for (const request of plan.requests.filter((r) => r.scan === scan)) {
      const got = answers.get(request.customId);
      for (const row of request.rows) {
        const base = {
          scan,
          customId: request.customId,
          key: row.key,
          y: row.y,
          page: row.page,
          reasons: row.reasons,
        };
        if (original === undefined) {
          rows.push({ ...base, status: "no-file", changes: [] });
          continue;
        }
        if (got === undefined) {
          rows.push({ ...base, status: "no-answer", changes: [] });
          continue;
        }
        const answer = got.answers.get(row.key);
        if (answer === undefined) {
          const error = got.errors.find((e) => e.startsWith(`${row.key}:`));
          rows.push({
            ...base,
            status: error === undefined ? "no-answer" : "malformed",
            changes: [],
            ...(error === undefined ? {} : { error }),
          });
          continue;
        }
        const block = blockAt(lines, row.line);
        // The second pass corrects and never deletes: an empty field keeps the first reading, and
        // the age changes only when it was asked (only then is the age column on the images).
        const first = fieldsOf(row.raw);
        const asksAge = row.reasons.some((r) => r.kind === "age");
        const merged: RecheckAnswer = {
          ...answer,
          given: answer.given === "" ? first.given : answer.given,
          patronymic: answer.patronymic === "" ? first.patronymic : answer.patronymic,
          surname: answer.surname === "" ? first.surname : answer.surname,
          age: asksAge && answer.age !== "" ? answer.age : first.age,
        };
        const corrected = correctedLine(row.raw, merged);
        if (block?.person.trim() !== row.raw.trim()) {
          const already = block?.person.trim() === corrected;
          rows.push({
            ...base,
            status: already ? "already" : "conflict",
            changes: [],
            ...(already ? {} : { error: "the line of the file is not the one the plan read" }),
          });
          continue;
        }
        const changes: RecheckChange[] = [];
        for (const field of ["given", "patronymic", "surname", "age"] as const) {
          if (first[field] !== merged[field]) {
            changes.push({ field, from: first[field], to: merged[field] });
          }
        }
        const text = answer.text ?? block.text;
        if (text !== block.text)
          changes.push({ field: "text", from: block.text ?? "", to: text ?? "" });
        if (answer.doubts.join(" | ") !== block.doubts.join(" | ")) {
          changes.push({
            field: "doubts",
            from: block.doubts.join(" | "),
            to: answer.doubts.join(" | "),
          });
        }
        const replacement = [
          corrected,
          ...(text === undefined ? [] : [`= ${text}`]),
          ...answer.doubts.map((d) => `! ${d}`),
        ];
        edits.set(row.line, { block, replacement });
        rows.push({ ...base, status: changes.length === 0 ? "same" : "changed", changes });
      }
    }
    const changed = rows.some((r) => r.scan === scan && r.status === "changed");
    if (original === undefined || !changed) continue;
    const out: string[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const edit = edits.get(i);
      if (edit === undefined) {
        out.push(lines[i] ?? "");
        continue;
      }
      out.push(...edit.replacement);
      i = edit.block.end;
    }
    store.keepFirst(scan, original);
    store.write(scan, out.join("\n"));
  }
  for (const request of plan.requests) {
    const got = answers.get(request.customId);
    if (got === undefined) continue;
    const keys = new Set(request.rows.map((r) => r.key));
    for (const key of got.answers.keys()) {
      if (!keys.has(key))
        failed.push({
          customId: request.customId,
          why: `an answer for ${key}, which the request does not have`,
        });
    }
  }
  return { rows, failed, unknown, usage, cost, models: [...models] };
}

/** The plan file, checked. */
export const recheckPlanSchema = z.object({
  version: z.literal(1),
  requests: z.array(
    z.object({
      customId: z.string(),
      scan: z.string(),
      rows: z.array(
        z.object({
          key: z.string(),
          line: z.number(),
          raw: z.string(),
          y: z.number(),
          page: z.string(),
          reasons: z.array(
            z.object({
              kind: z.enum([
                "surname",
                "given",
                "patronymic",
                "doubt",
                "household-surname",
                "neighbour-surname",
                "age",
              ]),
              text: z.string(),
            }),
          ),
        }),
      ),
    }),
  ),
});

/** The report as TSV: a line per key, a column per field changed. */
export function reportTsv(report: RecheckReport): string {
  const lines = ["scan\tkey\ty\tpage\tstatus\treasons\tchanges\terror"];
  for (const row of report.rows) {
    lines.push(
      [
        row.scan,
        row.key,
        String(row.y),
        row.page,
        row.status,
        row.reasons.map((r) => r.kind).join(","),
        row.changes.map((c) => `${c.field}: «${c.from}» → «${c.to}»`).join(" | "),
        row.error ?? "",
      ].join("\t"),
    );
  }
  return `${lines.join("\n")}\n`;
}
