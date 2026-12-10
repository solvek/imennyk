// The command `benchmark` as a function: arguments in, an exit code out. The clock and the output
// are passed in, so tests run it in their own process. Exit codes: 0 done, 1 error, 2 wrong
// arguments.
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { z } from "zod";
import { loadBase } from "../dictionary/base.ts";
import { caseSnapshotStore } from "../dictionary/fs.ts";
import { openCaseDb, SCHEMA_VERSION, selectRows } from "../indexing/db.ts";
import { folderRawStore } from "../workspace/fs.ts";
import { BANK_FILE } from "../workspace/locate.ts";
import { canonFileSchema, nameCanon, NAME_FIELDS, type NameField } from "./names.ts";
import { prepareCase } from "./prepare.ts";
import { resultLine, scoreRun, type RunCost, type Score, type Tally } from "./score.ts";

const HELP: Record<string, string> = {
  "": `usage: benchmark <command> [options]
  prepare <reference> <folder>    an empty case for a run, made from the reference
  score <reference> <case>        score the run of a case against the reference

  <reference> and <case> are case folders (bank.sqlite and raw/ inside) or bank files. The
  reference is only read. Every command takes --help. Exit codes: 0 done, 1 error, 2 wrong
  arguments. See docs/benchmark.md.`,
  prepare: `usage: benchmark prepare <reference> <folder> [--json]
  Writes into <folder> a new case: the scans and raw files of the reference, the model's markup
  of every scan, its sources and repositories, and nothing that was read. Refuses a folder that
  already has a bank.`,
  score: `usage: benchmark score <reference> <case> [--run ID] [--canon FILE] [--cost DOLLARS]
                       [--minutes N] [--quota TEXT] [--details] [--json] [--append FILE]
  Scores the run of <case> (the latest, or --run) against the reference: for every scored person
  of a record and every name part (given name, patronymic, surname) right, silent error, false
  doubt or apt doubt; per 100 names; missing and extra persons. Godparents, witnesses and clergy
  are not scored, nor age, gender or role.
  --canon FILE    spelling → canon of given names and surnames ({"given": {…}, "surname": {…}});
                  the surname snapshots of the case are added to it
  --cost, --minutes, --quota   what the run cost, as given; without them there is no cost
  --details       list every silent error, doubt, missing and extra person (with names)
  --json          print the result line instead of the report
  --append FILE   add the result line to FILE (JSON lines); the line has no names of people`,
};

class UsageError extends Error {}

export interface BenchmarkIo {
  readonly cwd: string;
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The current time, ISO 8601 in UTC. */
  readonly now: () => string;
}

/** The bank file and the raw folder of a case folder or a bank file. */
function place(cwd: string, path: string): { bank: string; raw: string; dir: string } {
  const abs = resolve(cwd, path);
  if (abs.endsWith(".sqlite"))
    return { bank: abs, raw: join(dirname(abs), "raw"), dir: dirname(abs) };
  return { bank: join(abs, BANK_FILE), raw: join(abs, "raw"), dir: abs };
}

const versionRow = z.object({ user_version: z.number() });

/** A bank opened only for reading; it must be of the current schema. */
function openReadOnly(path: string): DatabaseSync {
  if (!existsSync(path)) throw new Error(`no bank at ${path}`);
  const db = new DatabaseSync(path, { readOnly: true });
  const version = selectRows(db, versionRow, "pragma user_version")[0]?.user_version;
  if (version !== SCHEMA_VERSION) {
    db.close();
    throw new Error(
      `${path} is a bank of schema ${String(version)}, not ${String(SCHEMA_VERSION)}: open it with the indexing tools once to migrate it`,
    );
  }
  return db;
}

function number(flag: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value.trim() === "" || !Number.isFinite(n) || n < 0)
    throw new UsageError(`--${flag} wants a number of zero or more, not «${value}»`);
  return n;
}

function prepare(args: readonly string[], io: BenchmarkIo): number {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { json: { type: "boolean" }, help: { type: "boolean" } },
  });
  if (values.help === true) {
    io.stdout(`${HELP.prepare ?? ""}\n`);
    return 0;
  }
  const [from, to] = positionals;
  if (from === undefined || to === undefined || positionals.length > 2)
    throw new UsageError("prepare wants <reference> <folder>");
  const reference = place(io.cwd, from);
  const target = place(io.cwd, to);
  if (existsSync(target.bank)) throw new Error(`${target.bank} already exists`);
  const refDb = openReadOnly(reference.bank);
  const targetDb = openCaseDb(target.bank);
  try {
    const result = prepareCase({
      reference: refDb,
      referenceRaw: folderRawStore(reference.raw),
      target: targetDb,
      targetRaw: folderRawStore(target.raw),
    });
    io.stdout(
      values.json === true
        ? `${JSON.stringify({ case: target.dir, ...result })}\n`
        : `Справа для прогону: ${target.dir}\n` +
            `  сканів ${String(result.scans)}, сирих файлів ${String(result.rawFiles)}, ` +
            `розміток моделі ${String(result.layouts)} (${String(result.segments)} сегментів), ` +
            `джерел ${String(result.sources)}, сховищ ${String(result.repositories)}\n`,
    );
  } finally {
    refDb.close();
    targetDb.close();
  }
  return 0;
}

const FIELD_NAMES: Record<NameField, string> = {
  given: "ім'я",
  patronymic: "по батькові",
  surname: "прізвище",
};

function tallyLines(label: string, t: Tally): string[] {
  const lines = [
    `${label}: ${String(t.mentions)} осіб у ${String(t.records.reference)} записах`,
    `  тихі помилки ${String(t.silent)} (${String(t.silentPer100)} на 100 імен), хибні сумніви ${String(t.falseDoubts)} (${String(t.falseDoubtsPer100)} на 100)`,
    `  пропущені ${String(t.missing)}, зайві ${String(t.extra)}; записів: за розміткою ${String(t.records.byMarkup)}, за іменем ${String(t.records.byName)}, пропущених ${String(t.records.missing)}, зайвих ${String(t.records.extra)}`,
  ];
  for (const f of NAME_FIELDS) {
    const c = t.fields[f];
    lines.push(
      `  ${FIELD_NAMES[f]}: добре ${String(c.right)}, тиха помилка ${String(c.silent)}, хибний сумнів ${String(c.falseDoubt)}, влучний сумнів ${String(c.aptDoubt)}`,
    );
  }
  if (t.filledBeyond > 0) lines.push(`  заповнено понад еталон: ${String(t.filledBeyond)}`);
  if (t.outsideCanon > 0) lines.push(`  розбіжностей поза каноном: ${String(t.outsideCanon)}`);
  return lines;
}

const KIND_NAMES = {
  silent: "тиха помилка",
  falseDoubt: "хибний сумнів",
  aptDoubt: "влучний сумнів",
  missing: "пропущена особа",
  extra: "зайва особа",
} as const;

function report(score: Score, cost: RunCost, details: boolean): string {
  const lines = [
    `Прогін ${String(score.run.id)} (${score.run.model}, ${score.run.started_at}) проти еталона`,
    ...score.scans.flatMap((scan) => {
      const t = score.perScan[scan];
      return t === undefined ? [] : tallyLines(`Скан ${scan}`, t);
    }),
    ...tallyLines("Разом", score.total),
    cost.cost === undefined ? "Вартість невідома" : `Вартість: $${String(cost.cost)}`,
    ...(cost.minutes === undefined ? [] : [`Тривалість: ${String(cost.minutes)} хв`]),
    ...(cost.quota === undefined ? [] : [`Квота: ${cost.quota}`]),
  ];
  if (details) {
    lines.push("Розбіжності:");
    for (const d of score.discrepancies) {
      const field = d.field === undefined ? "" : ` ${FIELD_NAMES[d.field]}:`;
      const values =
        d.reference !== undefined && d.run !== undefined
          ? ` «${d.reference}» → «${d.run}»`
          : ` «${d.reference ?? d.run ?? ""}»`;
      lines.push(`  ${d.scan}, ${d.record}, ${KIND_NAMES[d.kind]}:${field}${values}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

function score(args: readonly string[], io: BenchmarkIo): number {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      run: { type: "string" },
      canon: { type: "string" },
      cost: { type: "string" },
      minutes: { type: "string" },
      quota: { type: "string" },
      details: { type: "boolean" },
      json: { type: "boolean" },
      append: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help === true) {
    io.stdout(`${HELP.score ?? ""}\n`);
    return 0;
  }
  const [from, of] = positionals;
  if (from === undefined || of === undefined || positionals.length > 2)
    throw new UsageError("score wants <reference> <case>");
  const runId = number("run", values.run);
  const dollars = number("cost", values.cost);
  const minutes = number("minutes", values.minutes);
  const cost: RunCost = {
    ...(dollars === undefined ? {} : { cost: dollars }),
    ...(minutes === undefined ? {} : { minutes }),
    ...(values.quota === undefined || values.quota.trim() === "" ? {} : { quota: values.quota }),
  };
  const reference = place(io.cwd, from);
  const runCase = place(io.cwd, of);
  const canonFile =
    values.canon === undefined
      ? undefined
      : canonFileSchema.parse(JSON.parse(readFileSync(resolve(io.cwd, values.canon), "utf8")));
  const canon = nameCanon(canonFile, loadBase(caseSnapshotStore(runCase.dir)).surnames);
  const refDb = openReadOnly(reference.bank);
  const runDb = openReadOnly(runCase.bank);
  try {
    const result = scoreRun({
      reference: refDb,
      run: runDb,
      canon,
      ...(runId === undefined ? {} : { runId }),
    });
    const md5 = createHash("md5").update(readFileSync(reference.bank)).digest("hex");
    const line = resultLine(result, { path: reference.bank, md5 }, io.now(), cost);
    const json = `${JSON.stringify(line)}\n`;
    if (values.append !== undefined) appendFileSync(resolve(io.cwd, values.append), json);
    io.stdout(values.json === true ? json : report(result, cost, values.details === true));
  } finally {
    refDb.close();
    runDb.close();
  }
  return 0;
}

export function runBenchmark(argv: readonly string[], io: BenchmarkIo): number {
  const [command, ...rest] = argv;
  try {
    switch (command) {
      case "prepare":
        return prepare(rest, io);
      case "score":
        return score(rest, io);
      case undefined:
      case "--help":
      case "-h":
        io.stdout(`${HELP[""] ?? ""}\n`);
        return command === undefined ? 2 : 0;
      default:
        throw new UsageError(`unknown command «${command}»`);
    }
  } catch (error) {
    if (error instanceof UsageError || (error instanceof TypeError && "code" in error)) {
      io.stderr(`${error.message}\n\n${HELP[command ?? ""] ?? HELP[""] ?? ""}\n`);
      return 2;
    }
    io.stderr(`benchmark: ${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}
