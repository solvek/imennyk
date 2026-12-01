// The search index of one case: a separate SQLite database (never the bank), built in full from
// the bank and knowing the fingerprint of what it was built from. The caller opens both databases
// and closes them; nothing here knows where they are.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { inTransaction, selectRows } from "../indexing/db.ts";
import { bankFingerprint, INDEX_FORMAT, readBank, type BankRows } from "./source.ts";
import { indexedText, matchQuery } from "./text.ts";

export const ENTRY_KINDS = ["person", "place", "event", "segment"] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

/** Ukrainian names of event types: an event is found by either name. */
const EVENT_NAMES: Readonly<Record<string, string>> = {
  birth: "народження",
  baptism: "хрещення",
  marriage: "шлюб",
  banns: "оголошення",
  divorce: "розлучення",
  death: "смерть",
  burial: "поховання",
  census: "перепис",
  confession: "сповідь",
  residence: "проживання",
  occupation: "заняття",
  military: "військова служба",
  emigration: "еміграція",
  education: "освіта",
  property: "майно",
};

/** Ukrainian names of place types. */
const PLACE_NAMES: Readonly<Record<string, string>> = {
  country: "країна",
  region: "губернія",
  district: "повіт",
  volost: "волость",
  parish: "парафія",
  settlement: "село",
  colony: "колонія",
  hamlet: "хутір",
  church: "церква",
  cemetery: "цвинтар",
  street: "вулиця",
  building: "будинок",
};

/** How many records of each kind an index holds. */
export type IndexCounts = Readonly<Record<EntryKind, number>>;

export interface BuildSummary {
  readonly fingerprint: string;
  readonly counts: IndexCounts;
}

/** `fresh`: built from the bank as it is; `stale`: the bank (or the format) changed; `missing`: none. */
export type IndexStatus = "fresh" | "stale" | "missing";

export interface IndexState {
  readonly state: IndexStatus;
  /** Why it is stale: the content of the bank, or the format of the index. */
  readonly reason: "bank" | "format" | null;
  /** The fingerprint of the bank now. */
  readonly fingerprint: string;
  /** What the index holds, when it has a readable header. */
  readonly counts: IndexCounts | null;
}

/** One record found. */
export interface Hit {
  readonly kind: EntryKind;
  /** The key of the case. */
  readonly case: string;
  /** The id of the person, place, event or segment in the bank. */
  readonly id: number;
  /** What to show. */
  readonly label: string;
  readonly scan: { readonly id: number; readonly name: string };
  /** The segment of the record (for a segment, the segment itself), when it has one. */
  readonly segment: number | null;
  readonly run: number | null;
  /** bm25 of FTS5: lower is better. */
  readonly rank: number;
}

export interface SearchOptions {
  /** Only these kinds; all when missing or empty. */
  readonly kinds?: readonly EntryKind[] | undefined;
  /** The most hits to return (default 50). */
  readonly limit?: number | undefined;
}

export const DEFAULT_LIMIT = 50;

/** Asked to search an index that is not built from the bank as it is now. */
export class IndexNotFresh extends Error {
  constructor(readonly state: IndexState) {
    super(
      state.state === "missing"
        ? "the case has no search index: build it first"
        : `the search index is stale (${state.reason === "format" ? "built by another version" : "the bank changed"}): build it again`,
    );
  }
}

const SCHEMA = `
create table meta (key text primary key, value text not null) strict;
create table entry (
  id         integer primary key,
  kind       text not null check (kind in ('person', 'place', 'event', 'segment')),
  ref_id     integer not null,
  scan_id    integer not null,
  scan_name  text not null,
  segment_id integer,
  run_id     integer,
  label      text not null,
  unique (kind, ref_id)
) strict;
create virtual table entry_fts using fts5(
  words, skeleton, content = '', tokenize = 'unicode61 remove_diacritics 0'
);`;

interface Entry {
  readonly kind: EntryKind;
  readonly ref: number;
  readonly scan: number;
  readonly scanName: string;
  readonly segment: number | null;
  readonly run: number | null;
  readonly label: string;
  readonly parts: readonly (string | null)[];
}

function join(parts: readonly (string | null)[], separator = " "): string {
  return parts
    .filter((part): part is string => part !== null && part.trim() !== "")
    .join(separator);
}

function group<T>(rows: readonly T[], key: (row: T) => number | null): Map<number, T[]> {
  const map = new Map<number, T[]>();
  for (const row of rows) {
    const k = key(row);
    if (k === null) continue;
    const list = map.get(k);
    if (list === undefined) map.set(k, [row]);
    else list.push(row);
  }
  return map;
}

/** Words of the case dictionary that are spellings of the same name: kind → word → its group. */
function dictionaryGroups(rows: BankRows["dictionary"]): (kind: string, word: string) => string[] {
  const canonOf = new Map<string, string>();
  const members = new Map<string, Set<string>>();
  const key = (kind: string, word: string): string => `${kind}\u0000${word}`;
  for (const row of rows) {
    const canon = row.canon ?? row.word;
    canonOf.set(key(row.kind, row.word), canon);
    const set = members.get(key(row.kind, canon)) ?? new Set([canon]);
    set.add(row.word);
    members.set(key(row.kind, canon), set);
  }
  return (kind, word) => {
    const canon = canonOf.get(key(kind, word)) ?? word;
    return [...(members.get(key(kind, canon)) ?? [])].filter((w) => w !== word).toSorted();
  };
}

function personName(p: {
  given: string | null;
  patronymic: string | null;
  surname: string | null;
}): string {
  return join([p.given, p.patronymic, p.surname]);
}

/** The records of the index, in the order they get their ids. */
function entries(rows: BankRows): Entry[] {
  const mentions = group(rows.mentions, (m) => m.person_id);
  const personDoubts = group(rows.doubts, (d) => d.person_id);
  const placeDoubts = group(rows.doubts, (d) => d.place_id);
  const personAttributes = group(rows.attributes, (a) => a.person_id);
  const eventAttributes = group(rows.attributes, (a) => a.event_id);
  const eventPersons = group(rows.persons, (p) => p.event_id);
  const persons = new Map(rows.persons.map((p) => [p.id, p]));
  const variants = dictionaryGroups(rows.dictionary);
  const doubtWords = (list: readonly BankRows["doubts"][number][] | undefined): string[] =>
    (list ?? []).flatMap((d) => [d.read_text ?? "", d.variants ?? ""]);

  const out: Entry[] = [];
  for (const p of rows.persons) {
    const name = personName(p);
    out.push({
      kind: "person",
      ref: p.id,
      scan: p.scan_id,
      scanName: p.scan_name,
      segment: p.segment_id,
      run: p.run_id,
      label: join([name === "" ? "(без імені)" : name, p.age === null ? null : `(${p.age})`]),
      parts: [
        p.given,
        p.patronymic,
        p.surname,
        ...(mentions.get(p.id) ?? []).map((m) => m.text),
        ...doubtWords(personDoubts.get(p.id)),
        ...(p.given === null ? [] : variants("given", p.given)),
        ...(p.patronymic === null ? [] : variants("patronymic", p.patronymic)),
        ...(p.surname === null ? [] : variants("surname", p.surname)),
        ...(personAttributes.get(p.id) ?? []).map((a) => a.value),
      ],
    });
  }
  for (const p of rows.places) {
    out.push({
      kind: "place",
      ref: p.id,
      scan: p.scan_id,
      scanName: p.scan_name,
      segment: p.segment_id,
      run: p.run_id,
      label: p.name,
      parts: [
        p.name,
        ...variants("place", p.name),
        ...doubtWords(placeDoubts.get(p.id)),
        p.type,
        p.type === null ? null : (PLACE_NAMES[p.type] ?? null),
      ],
    });
  }
  for (const e of rows.events) {
    const main = e.main_person_id === null ? undefined : persons.get(e.main_person_id);
    const typeName = EVENT_NAMES[e.type] ?? e.type;
    const when = e.year === null ? e.date_from : String(e.year);
    out.push({
      kind: "event",
      ref: e.id,
      scan: e.scan_id,
      scanName: e.scan_name,
      segment: e.segment_id,
      run: e.run_id,
      label: join(
        [
          join([typeName, when, e.number === null ? null : `№ ${e.number}`]),
          e.place,
          main === undefined ? null : personName(main),
        ],
        ", ",
      ),
      parts: [
        e.type,
        typeName,
        e.year === null ? null : String(e.year),
        e.date_from,
        e.date_to,
        e.reg_date,
        e.number,
        e.place,
        main === undefined ? null : personName(main),
        ...(eventPersons.get(e.id) ?? []).filter((p) => p.id !== main?.id).map(personName),
        ...(eventAttributes.get(e.id) ?? []).map((a) => a.value),
      ],
    });
  }
  for (const g of rows.segments) {
    out.push({
      kind: "segment",
      ref: g.id,
      scan: g.scan_id,
      scanName: g.scan_name,
      segment: g.id,
      run: g.run_id,
      label: g.text,
      parts: [g.text],
    });
  }
  return out;
}

/**
 * Builds the index from the bank anew, in one transaction: whatever the index held is dropped.
 * The same bank gives the same index. Writes nothing to the bank.
 */
export function buildIndex(bank: DatabaseSync, index: DatabaseSync): BuildSummary {
  const { rows, fingerprint } = readBank(bank);
  const all = entries(rows);
  const counts: Record<EntryKind, number> = { person: 0, place: 0, event: 0, segment: 0 };
  inTransaction(index, () => {
    index.exec(
      "drop table if exists entry_fts; drop table if exists entry; drop table if exists meta;",
    );
    index.exec(SCHEMA);
    const entry = index.prepare(
      `insert into entry (id, kind, ref_id, scan_id, scan_name, segment_id, run_id, label)
       values (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const fts = index.prepare("insert into entry_fts (rowid, words, skeleton) values (?, ?, ?)");
    all.forEach((e, i) => {
      const rowid = i + 1;
      entry.run(rowid, e.kind, e.ref, e.scan, e.scanName, e.segment, e.run, e.label);
      const text = indexedText(e.parts);
      fts.run(rowid, text.words, text.skeleton);
      counts[e.kind] += 1;
    });
    const meta = index.prepare("insert into meta (key, value) values (?, ?)");
    meta.run("format", String(INDEX_FORMAT));
    meta.run("fingerprint", fingerprint);
    meta.run("counts", JSON.stringify(counts));
  });
  // A rebuild leaves the pages of the old index free; give them back so the file keeps the size
  // of one build.
  const free = z
    .object({ freelist_count: z.number() })
    .parse({ ...index.prepare("pragma freelist_count").get() }).freelist_count;
  if (free > 0) index.exec("vacuum");
  return { fingerprint, counts };
}

const Counts = z.object({
  person: z.number().int(),
  place: z.number().int(),
  event: z.number().int(),
  segment: z.number().int(),
});

/** The header of an index: format, fingerprint and counts; undefined when there is none. */
function readMeta(
  index: DatabaseSync,
): { format: string; fingerprint: string; counts: IndexCounts | null } | undefined {
  const hasMeta = index
    .prepare("select 1 from sqlite_master where type = 'table' and name = 'meta'")
    .get();
  if (hasMeta === undefined) return undefined;
  const values = new Map(
    selectRows(
      index,
      z.object({ key: z.string(), value: z.string() }),
      "select key, value from meta",
    ).map((row) => [row.key, row.value]),
  );
  const format = values.get("format");
  const fingerprint = values.get("fingerprint");
  if (format === undefined || fingerprint === undefined) return undefined;
  const counts = Counts.safeParse(JSON.parse(values.get("counts") ?? "null"));
  return { format, fingerprint, counts: counts.success ? counts.data : null };
}

/** Whether the index was built from the bank as it is now. `index` undefined: there is none. */
export function indexState(bank: DatabaseSync, index: DatabaseSync | undefined): IndexState {
  const fingerprint = bankFingerprint(bank);
  const meta = index === undefined ? undefined : readMeta(index);
  if (meta === undefined) return { state: "missing", reason: null, fingerprint, counts: null };
  if (meta.format !== String(INDEX_FORMAT))
    return { state: "stale", reason: "format", fingerprint, counts: meta.counts };
  if (meta.fingerprint !== fingerprint)
    return { state: "stale", reason: "bank", fingerprint, counts: meta.counts };
  return { state: "fresh", reason: null, fingerprint, counts: meta.counts };
}

const HitRow = z.object({
  kind: z.enum(ENTRY_KINDS),
  ref_id: z.number().int(),
  scan_id: z.number().int(),
  scan_name: z.string(),
  segment_id: z.number().int().nullable(),
  run_id: z.number().int().nullable(),
  label: z.string(),
  rank: z.number(),
});

function limitOf(options: SearchOptions): number {
  const limit = options.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`limit must be a positive integer`);
  return limit;
}

/**
 * Searches an index without checking it against the bank: for a caller that has just checked or
 * built it. `caseKey` goes into every hit. Hits come best first, then in the order of the index.
 */
export function searchIndex(
  index: DatabaseSync,
  caseKey: string,
  query: string,
  options: SearchOptions = {},
): Hit[] {
  const match = matchQuery(query);
  const limit = limitOf(options);
  if (match === undefined) return [];
  const kinds = options.kinds ?? [];
  const filter = kinds.length === 0 ? "" : `and e.kind in (${kinds.map(() => "?").join(", ")})`;
  const rows = selectRows(
    index,
    HitRow,
    `select e.kind, e.ref_id, e.scan_id, e.scan_name, e.segment_id, e.run_id, e.label,
            bm25(entry_fts, 10.0, 1.0) as rank
       from entry_fts join entry e on e.id = entry_fts.rowid
      where entry_fts match ? ${filter}
      order by rank, e.id
      limit ?`,
    [match, ...kinds, limit],
  );
  return rows.map((row) => ({
    kind: row.kind,
    case: caseKey,
    id: row.ref_id,
    label: row.label,
    scan: { id: row.scan_id, name: row.scan_name },
    segment: row.segment_id,
    run: row.run_id,
    rank: row.rank,
  }));
}

/** Searches the index of one case; throws {@link IndexNotFresh} unless it is built from the bank as it is. */
export function searchCase(
  bank: DatabaseSync,
  index: DatabaseSync | undefined,
  caseKey: string,
  query: string,
  options: SearchOptions = {},
): Hit[] {
  const state = indexState(bank, index);
  if (state.state !== "fresh" || index === undefined) throw new IndexNotFresh(state);
  return searchIndex(index, caseKey, query, options);
}
