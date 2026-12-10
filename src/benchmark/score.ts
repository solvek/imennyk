// The score of a run against the reference: for every scored mention of the reference (a person in
// a record) and every name part — given name, patronymic, surname — one cell: right, a silent error
// (wrong and not doubted), a false doubt (right and doubted) or an apt doubt (wrong and doubted).
// Age, gender and role are not scored (owner, 2026-12-10). A part empty in the reference is not
// scored either; the run filling it is only counted.
import type { DatabaseSync } from "node:sqlite";
import { matchMembers, matchRecords } from "./match.ts";
import { bankRecords, benchmarkRun, type BankRecord, type Member, type RunRow } from "./members.ts";
import { NAME_FIELDS, nameKey, sameName, type NameCanon, type NameField } from "./names.ts";

export type Cell = "right" | "silent" | "falseDoubt" | "aptDoubt";

export type Cells = Record<Cell, number>;

export interface Tally {
  /** Scored mentions of the reference: the denominator «per 100 names». */
  readonly mentions: number;
  readonly fields: Readonly<Record<NameField, Cells>>;
  readonly silent: number;
  readonly falseDoubts: number;
  readonly silentPer100: number;
  readonly falseDoubtsPer100: number;
  readonly missing: number;
  readonly extra: number;
  /** Name parts empty in the reference that the run filled. */
  readonly filledBeyond: number;
  /** Wrong name parts where the canon did not know one of the two spellings. */
  readonly outsideCanon: number;
  readonly records: {
    readonly reference: number;
    readonly byMarkup: number;
    readonly byName: number;
    readonly missing: number;
    readonly extra: number;
  };
}

/** One thing a person reviewing the score may want to see; names of people, so never in a result line. */
export interface Discrepancy {
  readonly kind: "silent" | "falseDoubt" | "aptDoubt" | "missing" | "extra";
  readonly scan: string;
  /** The record: its type and number, or the id of its event. */
  readonly record: string;
  readonly field?: NameField;
  readonly reference?: string;
  readonly run?: string;
}

export interface Score {
  readonly referenceRun: RunRow;
  readonly run: RunRow;
  readonly scans: readonly string[];
  readonly perScan: Readonly<Record<string, Tally>>;
  readonly total: Tally;
  readonly discrepancies: readonly Discrepancy[];
}

interface Counter {
  mentions: number;
  fields: Record<NameField, Cells>;
  missing: number;
  extra: number;
  filledBeyond: number;
  outsideCanon: number;
  records: { reference: number; byMarkup: number; byName: number; missing: number; extra: number };
}

const noCells = (): Cells => ({ right: 0, silent: 0, falseDoubt: 0, aptDoubt: 0 });

function counter(): Counter {
  return {
    mentions: 0,
    fields: { given: noCells(), patronymic: noCells(), surname: noCells() },
    missing: 0,
    extra: 0,
    filledBeyond: 0,
    outsideCanon: 0,
    records: { reference: 0, byMarkup: 0, byName: 0, missing: 0, extra: 0 },
  };
}

function per100(count: number, mentions: number): number {
  return mentions === 0 ? 0 : Math.round((count * 10000) / mentions) / 100;
}

function tally(c: Counter): Tally {
  const sum = (cell: Cell): number => NAME_FIELDS.reduce((n, f) => n + c.fields[f][cell], 0);
  const silent = sum("silent");
  const falseDoubts = sum("falseDoubt");
  return {
    mentions: c.mentions,
    fields: c.fields,
    silent,
    falseDoubts,
    silentPer100: per100(silent, c.mentions),
    falseDoubtsPer100: per100(falseDoubts, c.mentions),
    missing: c.missing,
    extra: c.extra,
    filledBeyond: c.filledBeyond,
    outsideCanon: c.outsideCanon,
    records: c.records,
  };
}

function add(into: Counter, from: Counter): void {
  into.mentions += from.mentions;
  for (const f of NAME_FIELDS) {
    for (const cell of ["right", "silent", "falseDoubt", "aptDoubt"] as const) {
      into.fields[f][cell] += from.fields[f][cell];
    }
  }
  into.missing += from.missing;
  into.extra += from.extra;
  into.filledBeyond += from.filledBeyond;
  into.outsideCanon += from.outsideCanon;
  for (const k of ["reference", "byMarkup", "byName", "missing", "extra"] as const) {
    into.records[k] += from.records[k];
  }
}

function recordLabel(r: BankRecord): string {
  return r.number === null ? `${r.type} e${String(r.eventId)}` : `${r.type} №${r.number}`;
}

function fullName(m: Member): string {
  return [m.surname, m.given, m.patronymic].filter((part) => part !== null).join(" ");
}

/** The cell of one name part of a pair, or undefined when the reference has no such part. */
export function cellOf(
  canon: NameCanon,
  field: NameField,
  reference: string | null,
  run: string | null,
  doubted: boolean,
): { cell: Cell; outsideCanon: boolean } | undefined {
  if (reference === null) return undefined;
  if (run === null) return { cell: doubted ? "aptDoubt" : "silent", outsideCanon: false };
  const a = nameKey(canon, field, reference);
  const b = nameKey(canon, field, run);
  if (sameName(a, b)) return { cell: doubted ? "falseDoubt" : "right", outsideCanon: false };
  return { cell: doubted ? "aptDoubt" : "silent", outsideCanon: !a.known || !b.known };
}

export interface ScoreInput {
  readonly reference: DatabaseSync;
  readonly run: DatabaseSync;
  readonly canon: NameCanon;
  /** The run of the bank to score; the latest when not given. */
  readonly runId?: number;
}

/** Scores a run of a bank against the reference bank; both are only read. */
export function scoreRun(input: ScoreInput): Score {
  const { canon } = input;
  const referenceRun = benchmarkRun(input.reference);
  const run = benchmarkRun(input.run, input.runId);
  const refs = bankRecords(input.reference, referenceRun.id);
  const runs = bankRecords(input.run, run.id);
  const scans = [...new Set(refs.map((r) => r.scan))];
  const counters = new Map<string, Counter>(scans.map((s) => [s, counter()]));
  const of = (scan: string): Counter => {
    const known = counters.get(scan);
    if (known !== undefined) return known;
    const fresh = counter();
    counters.set(scan, fresh);
    return fresh;
  };
  const discrepancies: Discrepancy[] = [];

  for (const r of refs) {
    const c = of(r.scan);
    c.records.reference += 1;
    c.mentions += r.members.length;
  }
  const records = matchRecords(canon, refs, runs);
  for (const r of records.missing) {
    const c = of(r.scan);
    c.records.missing += 1;
    c.missing += r.members.length;
    for (const m of r.members) {
      discrepancies.push({
        kind: "missing",
        scan: r.scan,
        record: recordLabel(r),
        reference: fullName(m),
      });
    }
  }
  for (const r of records.extra) {
    const c = of(r.scan);
    c.records.extra += 1;
    c.extra += r.members.length;
    for (const m of r.members) {
      discrepancies.push({ kind: "extra", scan: r.scan, record: recordLabel(r), run: fullName(m) });
    }
  }
  for (const pair of records.pairs) {
    const c = of(pair.reference.scan);
    const scan = pair.reference.scan;
    const record = recordLabel(pair.reference);
    if (pair.by === "markup") c.records.byMarkup += 1;
    else c.records.byName += 1;
    const members = matchMembers(canon, pair.reference.members, pair.run.members);
    c.missing += members.missing.length;
    c.extra += members.extra.length;
    for (const m of members.missing) {
      discrepancies.push({ kind: "missing", scan, record, reference: fullName(m) });
    }
    for (const m of members.extra) {
      discrepancies.push({ kind: "extra", scan, record, run: fullName(m) });
    }
    for (const { reference, run: read } of members.pairs) {
      for (const field of NAME_FIELDS) {
        const result = cellOf(canon, field, reference[field], read[field], read.doubted.has(field));
        if (result === undefined) {
          if (read[field] !== null) c.filledBeyond += 1;
          continue;
        }
        c.fields[field][result.cell] += 1;
        if (result.outsideCanon) c.outsideCanon += 1;
        if (result.cell !== "right") {
          discrepancies.push({
            kind: result.cell,
            scan,
            record,
            field,
            reference: reference[field] ?? "",
            run: read[field] ?? "",
          });
        }
      }
    }
  }

  const total = counter();
  const perScan: Record<string, Tally> = {};
  for (const [scan, c] of counters) {
    perScan[scan] = tally(c);
    add(total, c);
  }
  return {
    referenceRun,
    run,
    scans: [...counters.keys()],
    perScan,
    total: tally(total),
    discrepancies,
  };
}

/** What the person running the benchmark gives about the run, as is. */
export interface RunCost {
  /** Dollars. */
  readonly cost?: number;
  readonly minutes?: number;
  /** Points of a quota, as the person writes them. */
  readonly quota?: string;
}

/** The line of the results file: no names of people. */
export interface ResultLine {
  readonly benchmark: { readonly path: string; readonly md5: string };
  readonly run: RunRow;
  readonly scoredAt: string;
  readonly perScan: Readonly<Record<string, Tally>>;
  readonly total: Tally;
  readonly cost?: number;
  readonly minutes?: number;
  readonly quota?: string;
}

export function resultLine(
  score: Score,
  benchmark: { readonly path: string; readonly md5: string },
  scoredAt: string,
  cost: RunCost = {},
): ResultLine {
  return {
    benchmark,
    run: score.run,
    scoredAt,
    perScan: score.perScan,
    total: score.total,
    ...(cost.cost === undefined ? {} : { cost: cost.cost }),
    ...(cost.minutes === undefined ? {} : { minutes: cost.minutes }),
    ...(cost.quota === undefined ? {} : { quota: cost.quota }),
  };
}
