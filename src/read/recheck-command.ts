// `read-batch recheck prepare | accept`: the second pass of the batch reading as functions of the
// command. `prepare` reads the compact files of the first pass in a folder, marks the rows to read
// again, cuts their crops and writes the requests file and the plan; `accept` puts the answers of
// the batch into the files and writes the report. Imennyk sends nothing to the API.
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { loadBase } from "../dictionary/base.ts";
import { caseSnapshotStore } from "../dictionary/fs.ts";
import { openCaseDb } from "../indexing/db.ts";
import { caseHints } from "../indexing/hints.ts";
import { modelLines } from "../indexing/reading-segments.ts";
import { listScans } from "../markup/bank.ts";
import { runtimeDir, scanFile } from "../markup/command.ts";
import { folderRawStore } from "../workspace/fs.ts";
import { localCase, localWorkspace, type Place } from "../workspace/local.ts";
import type { ScanOpener } from "./batch-node.ts";
import { UsageError } from "./batch-usage.ts";
import { type BatchEffort, pageBounds } from "./confession-batch.ts";
import {
  type NotationFile,
  RARE_BELOW,
  type RecheckDictionaries,
  type WordCount,
  flagRows,
  groupRows,
  lexiconsOf,
  packRequests,
  parseNotation,
  planOf,
  recheckContent,
  recheckInstructions,
  recheckRequest,
} from "./recheck.ts";
import { acceptRecheck, recheckPlanSchema, reportTsv } from "./recheck-accept.ts";

export interface RecheckIo extends Place {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly openScans: (runtimeDir: string, quality: number) => Promise<ScanOpener>;
}

/**
 * A list of words, one per line: `form`, `form|n` or `form|gender|n` (the lists of spellings);
 * a word without a number counts as known, not rare.
 */
export function wordList(text: string): WordCount[] {
  const words: WordCount[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const parts = line.split("|").map((p) => p.trim());
    const form = parts[0] ?? "";
    if (form === "") continue;
    // An empty field (`Марія||760`: no gender) is not a count of 0.
    const n = parts
      .slice(1)
      .filter((part) => /^\d+$/u.test(part))
      .map(Number)
      .find((value) => Number.isInteger(value) && value >= 0);
    words.push({ form, n: n ?? RARE_BELOW });
  }
  return words;
}

export interface RecheckPrepareValues {
  readonly dir: string;
  readonly out: string;
  readonly plan: string | undefined;
  readonly model: string;
  readonly effort: BatchEffort;
  readonly maxTokens: number;
  readonly pages: Record<string, [number, number]> | undefined;
  readonly notes: string | undefined;
  readonly surnames: readonly string[];
  readonly given: readonly string[];
  readonly patronymic: readonly string[];
  readonly zoom: number;
  readonly quality: number;
  readonly runtime: string | undefined;
  readonly workspace: string | undefined;
  readonly json: boolean;
}

/** `recheck prepare`: the requests and the plan of the files of a folder. */
export async function recheckPrepare(
  caseArg: string,
  names: readonly string[],
  values: RecheckPrepareValues,
  io: RecheckIo,
): Promise<number> {
  const location = localCase(caseArg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank)) throw new Error(`no bank at ${location.bank}`);
  const folder = resolve(io.cwd, values.dir);
  if (!existsSync(folder)) throw new UsageError(`no folder ${folder}`);
  const db = openCaseDb(location.bank);
  try {
    const all = listScans(db);
    const inFolder = new Set(
      readdirSync(folder)
        .filter((f) => f.endsWith(".txt"))
        .map((f) => f.slice(0, -4)),
    );
    const unknown = names.filter((n) => !all.some((s) => s.name === n));
    if (unknown.length > 0)
      throw new UsageError(`no such scans in the bank: ${unknown.join(", ")}`);
    const scans = all.filter(
      (s) => inFolder.has(s.name) && (names.length === 0 || names.includes(s.name)),
    );
    if (scans.length === 0)
      throw new UsageError(`no compact files of scans of the bank in ${folder}`);
    const files = new Map<string, NotationFile>();
    for (const scan of scans) {
      files.set(scan.name, parseNotation(readFileSync(join(folder, `${scan.name}.txt`), "utf8")));
    }
    // What the case knows: the snapshots of Predok, the bank (other runs, the dictionary), lists.
    const base = loadBase(caseSnapshotStore(location.dir));
    const hints = caseHints(db, { base });
    const known = (
      kind: "surname" | "given" | "patronymic",
      lists: readonly string[],
    ): WordCount[] => [
      ...(kind === "surname"
        ? base.surnames.flatMap((s) => [s.form, ...s.variants].map((form) => ({ form, n: s.n })))
        : []),
      ...hints.dictionary
        .filter((d) => d.kind === kind && d.origin !== "predok")
        .map((d) => ({ form: d.word, n: RARE_BELOW })),
      ...hints.names.filter((n) => n.kind === kind).map((n) => ({ form: n.text, n: n.count })),
      ...lists.flatMap((file) => wordList(readFileSync(resolve(io.cwd, file), "utf8"))),
    ];
    const dictionaries: RecheckDictionaries = {
      surnames: known("surname", values.surnames),
      given: known("given", values.given),
      patronymic: known("patronymic", values.patronymic),
    };
    const lexicons = lexiconsOf(dictionaries, [...files.values()]);
    const system = recheckInstructions(
      values.notes === undefined ? undefined : readFileSync(resolve(io.cwd, values.notes), "utf8"),
    );
    const raw = folderRawStore(location.raw);
    const out = resolve(io.cwd, values.out);
    const fd = openSync(out, "w");
    const planned = [];
    const outcomes: {
      scan: string;
      persons: number;
      flagged: number;
      groups: number;
      requests: number;
      images: number;
      imageTokens: number;
      skipped?: string;
    }[] = [];
    const reasons = new Map<string, number>();
    let open: ScanOpener | undefined;
    try {
      for (const scan of scans) {
        const file = files.get(scan.name);
        if (file === undefined) continue;
        const flags = flagRows(file, lexicons);
        for (const list of flags.values()) {
          for (const kind of new Set(list.map((r) => r.kind))) {
            reasons.set(kind, (reasons.get(kind) ?? 0) + 1);
          }
        }
        const base = { scan: scan.name, persons: file.rows.length, flagged: flags.size };
        if (flags.size === 0) {
          outcomes.push({ ...base, groups: 0, requests: 0, images: 0, imageTokens: 0 });
          continue;
        }
        const path = scanFile(raw, scan.name);
        if (path === undefined) {
          outcomes.push({
            ...base,
            groups: 0,
            requests: 0,
            images: 0,
            imageTokens: 0,
            skipped: "no raw file",
          });
          continue;
        }
        const groups = groupRows(file, flags, lexicons, {
          width: scan.width,
          height: scan.height,
          pages: pageBounds(scan.width, values.pages),
          lines: modelLines(db, scan.name),
          zoom: values.zoom,
        });
        const requests = packRequests(scan.name, groups);
        open ??= await io.openScans(runtimeDir(values.runtime, io), values.quality);
        const image = await open(raw.read(path));
        let images = 0;
        let imageTokens = 0;
        for (const request of requests) {
          const cut = [];
          for (const group of request.groups) {
            cut.push(await image.cut(group.crops));
            images += group.crops.length;
            imageTokens += group.crops.reduce(
              (sum, c) => sum + Math.ceil(((c.outW + c.left + c.right) * c.outH) / 750),
              0,
            );
          }
          const line = recheckRequest({
            customId: request.customId,
            model: values.model,
            effort: values.effort,
            maxTokens: values.maxTokens,
            system,
            content: recheckContent({ request, file, images: cut }),
          });
          writeSync(fd, `${JSON.stringify(line)}\n`);
        }
        planned.push(...requests);
        outcomes.push({
          ...base,
          groups: groups.length,
          requests: requests.length,
          images,
          imageTokens,
        });
        if (!values.json) {
          io.stdout(
            `${scan.name}\t${String(file.rows.length)} persons\t${String(flags.size)} flagged\t${String(groups.length)} groups\t${String(requests.length)} requests\t${String(images)} images\t≈ ${String(imageTokens)} image tokens\n`,
          );
        }
      }
    } finally {
      closeSync(fd);
    }
    const planPath = resolve(io.cwd, values.plan ?? join(folder, "recheck-plan.json"));
    writeFileSync(planPath, `${JSON.stringify(planOf(planned), null, 1)}\n`);
    const summary = {
      file: out,
      plan: planPath,
      model: values.model,
      effort: values.effort,
      persons: outcomes.reduce((n, o) => n + o.persons, 0),
      flagged: outcomes.reduce((n, o) => n + o.flagged, 0),
      requests: planned.length,
      images: outcomes.reduce((n, o) => n + o.images, 0),
      imageTokens: outcomes.reduce((n, o) => n + o.imageTokens, 0),
      reasons: Object.fromEntries(reasons),
      systemChars: system.length,
    };
    if (values.json) io.stdout(`${JSON.stringify({ ...summary, scans: outcomes })}\n`);
    else {
      for (const o of outcomes.filter((x) => x.skipped !== undefined)) {
        io.stdout(`${o.scan}\tskipped: ${o.skipped ?? ""}\n`);
      }
      io.stdout(
        `${String(summary.flagged)} of ${String(summary.persons)} persons flagged (${Object.entries(
          summary.reasons,
        )
          .map(([k, n]) => `${k} ${String(n)}`)
          .join(
            ", ",
          )}); ${String(summary.requests)} requests → ${out}, ${String(summary.images)} images, ≈ ${String(summary.imageTokens)} image tokens; plan → ${planPath}\n`,
      );
    }
    return 0;
  } finally {
    db.close();
  }
}

/** `recheck accept`: the answers into the files of the folder, the report beside them. */
export function recheckAccept(
  resultsFile: string,
  values: { readonly dir: string; readonly plan: string | undefined; readonly json: boolean },
  io: RecheckIo,
): number {
  const folder = resolve(io.cwd, values.dir);
  const planPath = resolve(io.cwd, values.plan ?? join(folder, "recheck-plan.json"));
  if (!existsSync(planPath)) throw new UsageError(`no plan at ${planPath}`);
  const plan = recheckPlanSchema.parse(JSON.parse(readFileSync(planPath, "utf8")));
  const path = (scan: string): string => join(folder, `${scan}.txt`);
  const report = acceptRecheck(plan, readFileSync(resolve(io.cwd, resultsFile), "utf8"), {
    read: (scan) => (existsSync(path(scan)) ? readFileSync(path(scan), "utf8") : undefined),
    write: (scan, text) => {
      writeFileSync(path(scan), text);
    },
    keepFirst: (scan, text) => {
      const first = join(folder, "pass1", `${scan}.txt`);
      if (existsSync(first)) return;
      mkdirSync(join(folder, "pass1"), { recursive: true });
      writeFileSync(first, text);
    },
  });
  const reportPath = join(folder, "recheck-report.tsv");
  writeFileSync(reportPath, reportTsv(report));
  const count = new Map<string, number>();
  for (const row of report.rows) count.set(row.status, (count.get(row.status) ?? 0) + 1);
  const fields = new Map<string, number>();
  for (const row of report.rows) {
    for (const change of row.changes) fields.set(change.field, (fields.get(change.field) ?? 0) + 1);
  }
  if (values.json) io.stdout(`${JSON.stringify({ ...report, report: reportPath })}\n`);
  else {
    for (const f of report.failed) io.stdout(`${f.customId}\t${f.why}\n`);
    for (const id of report.unknown) io.stdout(`${id}\tnot in the plan\n`);
    for (const row of report.rows.filter((r) => r.error !== undefined)) {
      io.stdout(`${row.scan}\t${row.key}\t${row.status}\t${row.error ?? ""}\n`);
    }
    const u = report.usage;
    io.stdout(
      `${[...count].map(([k, n]) => `${k} ${String(n)}`).join(", ")}; fields changed: ${[...fields].map(([k, n]) => `${k} ${String(n)}`).join(", ") || "none"}; ` +
        `tokens in ${String(u.input)}, cache read ${String(u.cacheRead)}, cache write ${String(u.cacheWrite5m + u.cacheWrite1h)}, out ${String(u.output)}; ` +
        `cost at batch prices ${report.cost === undefined ? "no price for this model" : `$${report.cost.toFixed(2)}`}; report → ${reportPath}\n`,
    );
  }
  const bad = report.rows.some((r) =>
    ["conflict", "no-answer", "malformed", "no-file"].includes(r.status),
  );
  return bad || report.failed.length > 0 || report.unknown.length > 0 ? 1 : 0;
}
