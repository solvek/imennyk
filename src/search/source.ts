// What the search index reads from a bank, and the fingerprint of it. Building the index and
// checking whether it is stale run the same queries, so the fingerprint changes exactly when the
// content of the index would.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { SCHEMA_VERSION } from "../indexing/db.ts";

/** Version of the layout and content of the index; another number in a file makes it stale. */
export const INDEX_FORMAT = 1;

/** Attributes whose values are words worth finding; links, YAML and ids are left out. */
const WORD_ATTRIBUTES = [
  "religion",
  "status",
  "occupation",
  "cause",
  "nationality",
  "nick",
  "marital",
  "origin",
  "address",
] as const;

const text = z.string().nullable();
const id = z.number().int();

const PersonRow = z.object({
  id,
  run_id: id,
  scan_id: id,
  scan_name: z.string(),
  segment_id: id.nullable(),
  event_id: id.nullable(),
  given: text,
  patronymic: text,
  surname: text,
  age: text,
});
const PlaceRow = z.object({
  id,
  run_id: id,
  scan_id: id,
  scan_name: z.string(),
  segment_id: id.nullable(),
  name: z.string(),
  type: text,
});
const EventRow = z.object({
  id,
  run_id: id,
  scan_id: id,
  scan_name: z.string(),
  segment_id: id.nullable(),
  type: z.string(),
  main_person_id: id.nullable(),
  year: id.nullable(),
  date_from: text,
  date_to: text,
  reg_date: text,
  number: text,
  place: text,
});
const SegmentRow = z.object({
  id,
  run_id: id.nullable(),
  scan_id: id,
  scan_name: z.string(),
  text: z.string(),
});
const MentionRow = z.object({ person_id: id, text: z.string() });
const DoubtRow = z.object({
  person_id: id.nullable(),
  place_id: id.nullable(),
  read_text: text,
  variants: text,
});
const DictRow = z.object({ kind: z.string(), word: z.string(), canon: text });
const AttributeRow = z.object({
  person_id: id.nullable(),
  event_id: id.nullable(),
  value: z.string(),
});

export type PersonRow = z.infer<typeof PersonRow>;
export type PlaceRow = z.infer<typeof PlaceRow>;
export type EventRow = z.infer<typeof EventRow>;
export type SegmentRow = z.infer<typeof SegmentRow>;
export type MentionRow = z.infer<typeof MentionRow>;
export type DoubtRow = z.infer<typeof DoubtRow>;
export type DictRow = z.infer<typeof DictRow>;
export type AttributeRow = z.infer<typeof AttributeRow>;

/** Everything the index is made of, in a fixed order. */
export interface BankRows {
  readonly persons: readonly PersonRow[];
  readonly places: readonly PlaceRow[];
  readonly events: readonly EventRow[];
  readonly segments: readonly SegmentRow[];
  readonly mentions: readonly MentionRow[];
  readonly doubts: readonly DoubtRow[];
  readonly dictionary: readonly DictRow[];
  readonly attributes: readonly AttributeRow[];
}

/** The rows of a bank and the fingerprint of them. */
export interface BankSource {
  readonly rows: BankRows;
  readonly fingerprint: string;
}

/** The bank is of another schema version than this code: it must be opened (migrated) first. */
export class BankVersionMismatch extends Error {}

function schemaVersion(bank: DatabaseSync): number {
  return z
    .object({ user_version: z.number() })
    .parse({ ...bank.prepare("pragma user_version").get() }).user_version;
}

/** Throws unless the bank has the schema version this code reads. */
export function requireCurrentBank(bank: DatabaseSync): void {
  const version = schemaVersion(bank);
  if (version !== SCHEMA_VERSION)
    throw new BankVersionMismatch(
      `the bank has schema version ${String(version)}, the index reads ${String(SCHEMA_VERSION)}: open it with the indexing tool first`,
    );
}

const QUERIES = {
  persons: [
    PersonRow,
    `select p.id, p.run_id, p.scan_id, s.name as scan_name, p.segment_id, p.event_id,
            p.given, p.patronymic, p.surname, p.age
       from person p join scan s on s.id = p.scan_id order by p.id`,
  ],
  places: [
    PlaceRow,
    `select p.id, p.run_id, p.scan_id, s.name as scan_name, p.segment_id, p.name, p.type
       from place p join scan s on s.id = p.scan_id order by p.id`,
  ],
  events: [
    EventRow,
    `select e.id, e.run_id, e.scan_id, s.name as scan_name, e.segment_id, e.type, e.main_person_id,
            e.year, e.date_from, e.date_to, e.reg_date, e.number, pl.name as place
       from event e join scan s on s.id = e.scan_id left join place pl on pl.id = e.place_id
      order by e.id`,
  ],
  segments: [
    SegmentRow,
    `select g.id, g.run_id, l.scan_id, s.name as scan_name, g.text
       from segment g join layout l on l.id = g.layout_id join scan s on s.id = l.scan_id
      where g.text is not null order by g.id`,
  ],
  mentions: [MentionRow, "select person_id, text from name_mention order by person_id, id"],
  doubts: [
    DoubtRow,
    `select person_id, place_id, read_text, variants from doubt
      where (person_id is not null or place_id is not null)
        and (read_text is not null or variants is not null)
      order by id`,
  ],
  dictionary: [
    DictRow,
    "select kind, word, canon from dict_entry where kind <> 'abbreviation' order by kind, word",
  ],
  attributes: [
    AttributeRow,
    `select person_id, event_id, value from attribute
      where (person_id is not null or event_id is not null)
        and type in (${WORD_ATTRIBUTES.map((type) => `'${type}'`).join(", ")})
      order by id`,
  ],
} as const;

type QueryName = keyof typeof QUERIES;
const QUERY_NAMES = Object.keys(QUERIES).filter((name): name is QueryName => name in QUERIES);

/** Runs `fn` in a read transaction, so every query sees one state of the bank. */
function snapshot<T>(bank: DatabaseSync, fn: () => T): T {
  if (bank.isTransaction) return fn();
  bank.exec("begin");
  try {
    return fn();
  } finally {
    bank.exec("commit");
  }
}

/**
 * The fingerprint of what the index is made of: SHA-256 of the format of the index, the schema
 * version of the bank and every row the index reads, in order. Rows are hashed as SQLite gives
 * them (arrays of values), without validation: nothing here is used but the hash.
 */
function fingerprintOf(bank: DatabaseSync): string {
  const hash = createHash("sha256");
  hash.update(`imennyk-search ${String(INDEX_FORMAT)} bank ${String(SCHEMA_VERSION)}\n`);
  for (const name of QUERY_NAMES) {
    const statement = bank.prepare(QUERIES[name][1]);
    statement.setReturnArrays(true);
    hash.update(`${name}\n${JSON.stringify(statement.all())}\n`);
  }
  return hash.digest("hex");
}

/** The fingerprint of the bank as it is now (see {@link readBank}). Writes nothing to the bank. */
export function bankFingerprint(bank: DatabaseSync): string {
  requireCurrentBank(bank);
  return snapshot(bank, () => fingerprintOf(bank));
}

/**
 * Reads what the index is made of, every row validated, and its fingerprint, from one state of the
 * bank. Writes nothing to the bank.
 */
export function readBank(bank: DatabaseSync): BankSource {
  requireCurrentBank(bank);
  return snapshot(bank, () => {
    const read = <T extends z.ZodType>(schema: T, sql: string): z.infer<T>[] =>
      bank
        .prepare(sql)
        .all()
        .map((raw) => schema.parse({ ...raw }));
    const rows: BankRows = {
      persons: read(...QUERIES.persons),
      places: read(...QUERIES.places),
      events: read(...QUERIES.events),
      segments: read(...QUERIES.segments),
      mentions: read(...QUERIES.mentions),
      doubts: read(...QUERIES.doubts),
      dictionary: read(...QUERIES.dictionary),
      attributes: read(...QUERIES.attributes),
    };
    return { rows, fingerprint: fingerprintOf(bank) };
  });
}
