// What Gortach shows of a bank besides the review: lists and cards of scans, persons, events
// (households and records), ties and places, and a scan with its markup. Read only: nothing here
// writes to the bank. Every function takes an open bank and returns plain data; HTML is elsewhere.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { selectRows } from "../indexing/db.ts";
import {
  LAYOUT_ORIGINS,
  SEGMENT_KINDS,
  type LayoutOrigin,
  type SegmentKind,
} from "../indexing/markup.ts";

/** Rows on one page of a list. */
export const PAGE_SIZE = 50;
/** The most persons or events a place card lists; the total is given beside. */
export const PLACE_LIST_LIMIT = 200;

/** Asked for what the bank does not have: an unknown id, a page past the end, a foreign segment. */
export class NotInBank extends Error {}

export interface Page<T> {
  readonly items: readonly T[];
  readonly total: number;
  /** 1-based. */
  readonly page: number;
  /** At least 1, even for an empty list. */
  readonly pages: number;
}

export interface ScanRef {
  readonly id: number;
  readonly name: string;
}

export interface PersonRef {
  readonly id: number;
  readonly label: string;
}

export interface EventRef {
  readonly id: number;
  readonly type: string;
  readonly year: number | null;
  readonly number: string | null;
}

export interface PlaceRef {
  readonly id: number;
  readonly name: string;
  readonly type: string | null;
}

export interface LayoutRef {
  readonly id: number;
  readonly version: number;
  readonly origin: LayoutOrigin;
}

/** The segment of an entity, with the text of its line (its own or that of the nearest ancestor). */
export interface SegmentRef {
  readonly id: number;
  readonly kind: SegmentKind;
  readonly layout: LayoutRef;
  readonly text: string | null;
}

export interface Attribute {
  readonly type: string;
  readonly value: string;
}

const count = z.object({ n: z.number() });

function total(db: DatabaseSync, table: string): number {
  return selectRows(db, count, `select count(*) as n from ${table}`)[0]?.n ?? 0;
}

function pageOf(totalRows: number, page: number): { page: number; pages: number; offset: number } {
  const pages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  if (!Number.isInteger(page) || page < 1 || page > pages) throw new NotInBank();
  return { page, pages, offset: (page - 1) * PAGE_SIZE };
}

/** The name of a person to show: the parts that are there, or «(без імені)». */
export function personLabel(parts: {
  readonly given: string | null;
  readonly patronymic: string | null;
  readonly surname: string | null;
}): string {
  const name = [parts.given, parts.patronymic, parts.surname]
    .filter((part): part is string => part !== null && part !== "")
    .join(" ");
  return name === "" ? "(без імені)" : name;
}

function placeholders(values: readonly unknown[]): string {
  return values.map(() => "?").join(", ");
}

/** Counts per id of `column` in `table` for the given ids: one pass, not one query per row. */
function countsBy(
  db: DatabaseSync,
  table: string,
  column: string,
  ids: readonly number[],
): Map<number, number> {
  if (ids.length === 0) return new Map();
  const rows = selectRows(
    db,
    z.object({ key: z.number(), n: z.number() }),
    `select ${column} as key, count(*) as n from ${table} where ${column} in (${placeholders(ids)}) group by ${column}`,
    ids,
  );
  return new Map(rows.map((row) => [row.key, row.n]));
}

// --- Segments ---------------------------------------------------------------------------------

const layoutRow = z.object({
  id: z.number(),
  scan_id: z.number(),
  version: z.number(),
  origin: z.enum(LAYOUT_ORIGINS),
  tool: z.string().nullable(),
  created_at: z.string(),
});

const segmentRefRow = z.object({
  id: z.number(),
  kind: z.enum(SEGMENT_KINDS),
  parent_id: z.number().nullable(),
  text: z.string().nullable(),
  layout_id: z.number(),
  version: z.number(),
  origin: z.enum(LAYOUT_ORIGINS),
});

function segmentRow(db: DatabaseSync, id: number): z.infer<typeof segmentRefRow> | undefined {
  return selectRows(
    db,
    segmentRefRow,
    `select g.id, g.kind, g.parent_id, g.text, g.layout_id, l.version, l.origin
       from segment g join layout l on l.id = g.layout_id where g.id = ?`,
    [id],
  )[0];
}

/** The segment of an entity with the text of its line: its own, else the nearest ancestor's. */
export function segmentRef(db: DatabaseSync, id: number | null): SegmentRef | null {
  if (id === null) return null;
  const own = segmentRow(db, id);
  if (own === undefined) return null;
  let text = own.text;
  let parent = own.parent_id;
  // A segment has at most two ancestors (word → line → record); the bound keeps a bad bank finite.
  for (let depth = 0; text === null && parent !== null && depth < 8; depth += 1) {
    const up = segmentRow(db, parent);
    if (up === undefined) break;
    text = up.text;
    parent = up.parent_id;
  }
  return {
    id: own.id,
    kind: own.kind,
    layout: { id: own.layout_id, version: own.version, origin: own.origin },
    text,
  };
}

// --- Lists ------------------------------------------------------------------------------------

export interface ScanRow {
  readonly id: number;
  readonly name: string;
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly persons: number;
  readonly events: number;
  readonly layouts: number;
}

const NUMBER = /^\d+$/u;

/**
 * The order of scans everywhere in Gortach: names that are numbers by their value (`434` before
 * `1000`), then the other names by their characters.
 */
export function compareScanNames(a: string, b: string): number {
  const an = NUMBER.test(a);
  const bn = NUMBER.test(b);
  if (an && bn) {
    const byValue = Number(a) - Number(b);
    if (byValue !== 0) return byValue;
  } else if (an !== bn) {
    return an ? -1 : 1;
  }
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Every scan of the bank, in the order of {@link compareScanNames}. */
export function scanOrder(db: DatabaseSync): ScanRef[] {
  return selectRows(db, z.object({ id: z.number(), name: z.string() }), "select id, name from scan")
    .toSorted((a, b) => compareScanNames(a.name, b.name) || a.id - b.id)
    .map((row) => ({ id: row.id, name: row.name }));
}

export function listScans(db: DatabaseSync, page: number): Page<ScanRow> {
  const order = scanOrder(db);
  const at = pageOf(order.length, page);
  const ids = order.slice(at.offset, at.offset + PAGE_SIZE).map((scan) => scan.id);
  const rows = new Map(
    (ids.length === 0
      ? []
      : selectRows(
          db,
          z.object({
            id: z.number(),
            name: z.string(),
            url: z.string(),
            width: z.number(),
            height: z.number(),
          }),
          `select id, name, url, width, height from scan where id in (${placeholders(ids)})`,
          ids,
        )
    ).map((row) => [row.id, row]),
  );
  const persons = countsBy(db, "person", "scan_id", ids);
  const events = countsBy(db, "event", "scan_id", ids);
  const layouts = countsBy(db, "layout", "scan_id", ids);
  return {
    items: ids.flatMap((id) => {
      const row = rows.get(id);
      return row === undefined
        ? []
        : [
            {
              ...row,
              persons: persons.get(id) ?? 0,
              events: events.get(id) ?? 0,
              layouts: layouts.get(id) ?? 0,
            },
          ];
    }),
    total: order.length,
    page: at.page,
    pages: at.pages,
  };
}

export interface PersonRow {
  readonly id: number;
  readonly label: string;
  readonly gender: string | null;
  readonly age: string | null;
  readonly scan: ScanRef;
  readonly event: EventRef | null;
}

const personListRow = z.object({
  id: z.number(),
  given: z.string().nullable(),
  patronymic: z.string().nullable(),
  surname: z.string().nullable(),
  gender: z.string().nullable(),
  age: z.string().nullable(),
  scan_id: z.number(),
  scan_name: z.string(),
  event_id: z.number().nullable(),
  event_type: z.string().nullable(),
  event_year: z.number().nullable(),
  event_number: z.string().nullable(),
});

const PERSON_SELECT = `
  select p.id, p.given, p.patronymic, p.surname, p.gender, p.age, p.scan_id, s.name as scan_name,
         e.id as event_id, e.type as event_type, e.year as event_year, e.number as event_number
    from person p
    join scan s on s.id = p.scan_id
    left join event e on e.id = p.event_id`;

function toPersonRow(row: z.infer<typeof personListRow>): PersonRow {
  return {
    id: row.id,
    label: personLabel(row),
    gender: row.gender,
    age: row.age,
    scan: { id: row.scan_id, name: row.scan_name },
    event:
      row.event_id === null || row.event_type === null
        ? null
        : {
            id: row.event_id,
            type: row.event_type,
            year: row.event_year,
            number: row.event_number,
          },
  };
}

export function listPersons(db: DatabaseSync, page: number): Page<PersonRow> {
  const all = total(db, "person");
  const at = pageOf(all, page);
  const rows = selectRows(db, personListRow, `${PERSON_SELECT} order by p.id limit ? offset ?`, [
    PAGE_SIZE,
    at.offset,
  ]);
  return { items: rows.map(toPersonRow), total: all, page: at.page, pages: at.pages };
}

export interface EventRow {
  readonly id: number;
  readonly type: string;
  readonly year: number | null;
  readonly dateFrom: string | null;
  readonly dateTo: string | null;
  readonly dateQual: string | null;
  readonly number: string | null;
  readonly place: string | null;
  readonly main: PersonRef | null;
  readonly members: number;
  readonly scan: ScanRef;
}

const eventListRow = z.object({
  id: z.number(),
  type: z.string(),
  year: z.number().nullable(),
  date_from: z.string().nullable(),
  date_to: z.string().nullable(),
  date_qual: z.string().nullable(),
  number: z.string().nullable(),
  place: z.string().nullable(),
  main_id: z.number().nullable(),
  given: z.string().nullable(),
  patronymic: z.string().nullable(),
  surname: z.string().nullable(),
  scan_id: z.number(),
  scan_name: z.string(),
});

export function listEvents(db: DatabaseSync, page: number): Page<EventRow> {
  const all = total(db, "event");
  const at = pageOf(all, page);
  const rows = selectRows(
    db,
    eventListRow,
    `select e.id, e.type, e.year, e.date_from, e.date_to, e.date_qual, e.number, pl.name as place, m.id as main_id,
            m.given, m.patronymic, m.surname, e.scan_id, s.name as scan_name
       from event e
       join scan s on s.id = e.scan_id
       left join place pl on pl.id = e.place_id
       left join person m on m.id = e.main_person_id
      order by e.id limit ? offset ?`,
    [PAGE_SIZE, at.offset],
  );
  const members = countsBy(
    db,
    "person",
    "event_id",
    rows.map((row) => row.id),
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      type: row.type,
      year: row.year,
      dateFrom: row.date_from,
      dateTo: row.date_to,
      dateQual: row.date_qual,
      number: row.number,
      place: row.place,
      main: row.main_id === null ? null : { id: row.main_id, label: personLabel(row) },
      members: members.get(row.id) ?? 0,
      scan: { id: row.scan_id, name: row.scan_name },
    })),
    total: all,
    page: at.page,
    pages: at.pages,
  };
}

export interface TieRow {
  readonly id: number;
  readonly type: string;
  readonly relation: string | null;
  readonly person: PersonRef;
  /** The gender of `person`: the type of a tie is said of that person (a godmother, a godfather). */
  readonly personGender: string | null;
  readonly other: PersonRef;
  readonly event: number | null;
  readonly scan: ScanRef;
}

const tieListRow = z.object({
  id: z.number(),
  type: z.string(),
  relation: z.string().nullable(),
  up: z.number().nullable(),
  down: z.number().nullable(),
  event_id: z.number().nullable(),
  segment_id: z.number().nullable(),
  scan_id: z.number(),
  scan_name: z.string(),
  person_id: z.number(),
  p_gender: z.string().nullable(),
  p_given: z.string().nullable(),
  p_patronymic: z.string().nullable(),
  p_surname: z.string().nullable(),
  other_id: z.number(),
  o_given: z.string().nullable(),
  o_patronymic: z.string().nullable(),
  o_surname: z.string().nullable(),
});

const TIE_SELECT = `
  select t.id, t.type, t.relation, t.up, t.down, t.event_id, t.segment_id, t.scan_id,
         s.name as scan_name,
         t.person_id, p.gender as p_gender, p.given as p_given, p.patronymic as p_patronymic, p.surname as p_surname,
         t.other_id, o.given as o_given, o.patronymic as o_patronymic, o.surname as o_surname
    from tie t
    join scan s on s.id = t.scan_id
    join person p on p.id = t.person_id
    join person o on o.id = t.other_id`;

function toTieRow(row: z.infer<typeof tieListRow>): TieRow {
  return {
    id: row.id,
    type: row.type,
    relation: row.relation,
    person: {
      id: row.person_id,
      label: personLabel({
        given: row.p_given,
        patronymic: row.p_patronymic,
        surname: row.p_surname,
      }),
    },
    personGender: row.p_gender,
    other: {
      id: row.other_id,
      label: personLabel({
        given: row.o_given,
        patronymic: row.o_patronymic,
        surname: row.o_surname,
      }),
    },
    event: row.event_id,
    scan: { id: row.scan_id, name: row.scan_name },
  };
}

export function listTies(db: DatabaseSync, page: number): Page<TieRow> {
  const all = total(db, "tie");
  const at = pageOf(all, page);
  const rows = selectRows(db, tieListRow, `${TIE_SELECT} order by t.id limit ? offset ?`, [
    PAGE_SIZE,
    at.offset,
  ]);
  return { items: rows.map(toTieRow), total: all, page: at.page, pages: at.pages };
}

export interface PlaceRow extends PlaceRef {
  readonly scan: ScanRef;
  readonly persons: number;
  readonly events: number;
}

export function listPlaces(db: DatabaseSync, page: number): Page<PlaceRow> {
  const all = total(db, "place");
  const at = pageOf(all, page);
  const rows = selectRows(
    db,
    z.object({
      id: z.number(),
      name: z.string(),
      type: z.string().nullable(),
      scan_id: z.number(),
      scan_name: z.string(),
    }),
    `select pl.id, pl.name, pl.type, pl.scan_id, s.name as scan_name
       from place pl join scan s on s.id = pl.scan_id order by pl.id limit ? offset ?`,
    [PAGE_SIZE, at.offset],
  );
  const ids = rows.map((row) => row.id);
  const persons = countsBy(db, "person", "place_id", ids);
  const events = countsBy(db, "event", "place_id", ids);
  return {
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      scan: { id: row.scan_id, name: row.scan_name },
      persons: persons.get(row.id) ?? 0,
      events: events.get(row.id) ?? 0,
    })),
    total: all,
    page: at.page,
    pages: at.pages,
  };
}

// --- Cards ------------------------------------------------------------------------------------

function attributes(db: DatabaseSync, column: string, id: number): Attribute[] {
  return selectRows(
    db,
    z.object({ type: z.string(), value: z.string() }),
    `select type, value from attribute where ${column} = ? order by id`,
    [id],
  );
}

function scanRef(db: DatabaseSync, id: number): ScanRef {
  const row = selectRows(
    db,
    z.object({ id: z.number(), name: z.string() }),
    "select id, name from scan where id = ?",
    [id],
  )[0];
  if (row === undefined) throw new NotInBank();
  return row;
}

function eventRef(db: DatabaseSync, id: number | null): EventRef | null {
  if (id === null) return null;
  return (
    selectRows(
      db,
      z.object({
        id: z.number(),
        type: z.string(),
        year: z.number().nullable(),
        number: z.string().nullable(),
      }),
      "select id, type, year, number from event where id = ?",
      [id],
    )[0] ?? null
  );
}

function placeRef(db: DatabaseSync, id: number | null): PlaceRef | null {
  if (id === null) return null;
  return (
    selectRows(
      db,
      z.object({ id: z.number(), name: z.string(), type: z.string().nullable() }),
      "select id, name, type from place where id = ?",
      [id],
    )[0] ?? null
  );
}

const nameRow = z.object({
  id: z.number(),
  given: z.string().nullable(),
  patronymic: z.string().nullable(),
  surname: z.string().nullable(),
});

function personRef(db: DatabaseSync, id: number | null): PersonRef | null {
  if (id === null) return null;
  const row = selectRows(
    db,
    nameRow,
    "select id, given, patronymic, surname from person where id = ?",
    [id],
  )[0];
  return row === undefined ? null : { id: row.id, label: personLabel(row) };
}

function personRefs(
  db: DatabaseSync,
  where: string,
  params: readonly number[],
  limit?: number,
): PersonRef[] {
  return selectRows(
    db,
    nameRow,
    `select id, given, patronymic, surname from person where ${where} order by id${limit === undefined ? "" : ` limit ${String(limit)}`}`,
    params,
  ).map((row) => ({ id: row.id, label: personLabel(row) }));
}

/** A tie seen from one person: the other person and which side this person is on. */
export interface PersonTie {
  readonly id: number;
  readonly type: string;
  readonly relation: string | null;
  /** `person`: this person is `person_id` of the tie (the child of `child`); `other`: the other side. */
  readonly side: "person" | "other";
  readonly other: PersonRef;
  /** The gender of the person the type is said of (`person_id` of the tie). */
  readonly personGender: string | null;
  readonly event: number | null;
}

export interface NameMention {
  readonly id: number;
  readonly kind: string;
  readonly text: string;
  readonly segment: SegmentRef | null;
}

export interface PersonDoubt {
  readonly id: number;
  readonly element: string;
  readonly readText: string | null;
  readonly variants: string | null;
  readonly status: string;
  readonly run: number;
}

export interface PersonCard {
  readonly id: number;
  readonly label: string;
  readonly given: string | null;
  readonly patronymic: string | null;
  readonly surname: string | null;
  readonly gender: string | null;
  readonly age: string | null;
  readonly birth: {
    readonly from: number | null;
    readonly to: number | null;
    readonly qual: string | null;
  };
  readonly run: number;
  readonly scan: ScanRef;
  readonly segment: SegmentRef | null;
  readonly event: EventRef | null;
  readonly place: PlaceRef | null;
  readonly ties: readonly PersonTie[];
  readonly mentions: readonly NameMention[];
  readonly doubts: readonly PersonDoubt[];
  readonly attributes: readonly Attribute[];
}

export function personCard(db: DatabaseSync, id: number): PersonCard {
  const row = selectRows(
    db,
    z.object({
      id: z.number(),
      run_id: z.number(),
      scan_id: z.number(),
      segment_id: z.number().nullable(),
      gender: z.string().nullable(),
      given: z.string().nullable(),
      patronymic: z.string().nullable(),
      surname: z.string().nullable(),
      age: z.string().nullable(),
      birth_from: z.number().nullable(),
      birth_to: z.number().nullable(),
      birth_qual: z.string().nullable(),
      event_id: z.number().nullable(),
      place_id: z.number().nullable(),
    }),
    "select * from person where id = ?",
    [id],
  )[0];
  if (row === undefined) throw new NotInBank();
  const ties = selectRows(
    db,
    tieListRow,
    `${TIE_SELECT} where t.person_id = ? or t.other_id = ? order by t.id`,
    [id, id],
  ).map((tie): PersonTie => {
    const shown = toTieRow(tie);
    const side = tie.person_id === id ? "person" : "other";
    return {
      id: tie.id,
      type: tie.type,
      relation: tie.relation,
      side,
      other: side === "person" ? shown.other : shown.person,
      personGender: tie.p_gender,
      event: tie.event_id,
    };
  });
  const mentions = selectRows(
    db,
    z.object({
      id: z.number(),
      kind: z.string(),
      text: z.string(),
      segment_id: z.number().nullable(),
    }),
    "select id, kind, text, segment_id from name_mention where person_id = ? order by id",
    [id],
  ).map((m) => ({ id: m.id, kind: m.kind, text: m.text, segment: segmentRef(db, m.segment_id) }));
  const doubts = selectRows(
    db,
    z.object({
      id: z.number(),
      element: z.string(),
      read_text: z.string().nullable(),
      variants: z.string().nullable(),
      status: z.string(),
      run_id: z.number(),
    }),
    "select id, element, read_text, variants, status, run_id from doubt where person_id = ? order by id",
    [id],
  ).map((d) => ({
    id: d.id,
    element: d.element,
    readText: d.read_text,
    variants: d.variants,
    status: d.status,
    run: d.run_id,
  }));
  return {
    id: row.id,
    label: personLabel(row),
    given: row.given,
    patronymic: row.patronymic,
    surname: row.surname,
    gender: row.gender,
    age: row.age,
    birth: { from: row.birth_from, to: row.birth_to, qual: row.birth_qual },
    run: row.run_id,
    scan: scanRef(db, row.scan_id),
    segment: segmentRef(db, row.segment_id),
    event: eventRef(db, row.event_id),
    place: placeRef(db, row.place_id),
    ties,
    mentions,
    doubts,
    attributes: attributes(db, "person_id", id),
  };
}

export interface EventCard {
  readonly id: number;
  readonly type: string;
  readonly year: number | null;
  readonly dateFrom: string | null;
  readonly dateTo: string | null;
  readonly dateQual: string | null;
  readonly regDate: string | null;
  readonly number: string | null;
  readonly key: string | null;
  readonly run: number;
  readonly scan: ScanRef;
  readonly segment: SegmentRef | null;
  readonly place: PlaceRef | null;
  readonly main: PersonRef | null;
  /** The persons read in this event (a household's members, the people of a record). */
  readonly members: readonly PersonRef[];
  readonly ties: readonly TieRow[];
  readonly attributes: readonly Attribute[];
}

export function eventCard(db: DatabaseSync, id: number): EventCard {
  const row = selectRows(
    db,
    z.object({
      id: z.number(),
      run_id: z.number(),
      scan_id: z.number(),
      segment_id: z.number().nullable(),
      type: z.string(),
      main_person_id: z.number().nullable(),
      year: z.number().nullable(),
      place_id: z.number().nullable(),
      number: z.string().nullable(),
      key: z.string().nullable(),
      date_from: z.string().nullable(),
      date_to: z.string().nullable(),
      date_qual: z.string().nullable(),
      reg_date: z.string().nullable(),
    }),
    `select id, run_id, scan_id, segment_id, type, main_person_id, year, place_id, number, key,
            date_from, date_to, date_qual, reg_date
       from event where id = ?`,
    [id],
  )[0];
  if (row === undefined) throw new NotInBank();
  return {
    id: row.id,
    type: row.type,
    year: row.year,
    dateFrom: row.date_from,
    dateTo: row.date_to,
    dateQual: row.date_qual,
    regDate: row.reg_date,
    number: row.number,
    key: row.key,
    run: row.run_id,
    scan: scanRef(db, row.scan_id),
    segment: segmentRef(db, row.segment_id),
    place: placeRef(db, row.place_id),
    main: personRef(db, row.main_person_id),
    members: personRefs(db, "event_id = ?", [id]),
    ties: selectRows(db, tieListRow, `${TIE_SELECT} where t.event_id = ? order by t.id`, [id]).map(
      toTieRow,
    ),
    attributes: attributes(db, "event_id", id),
  };
}

export interface TieCard extends TieRow {
  readonly up: number | null;
  readonly down: number | null;
  readonly segment: SegmentRef | null;
  readonly eventRef: EventRef | null;
  readonly attributes: readonly Attribute[];
}

export function tieCard(db: DatabaseSync, id: number): TieCard {
  const row = selectRows(db, tieListRow, `${TIE_SELECT} where t.id = ?`, [id])[0];
  if (row === undefined) throw new NotInBank();
  return {
    ...toTieRow(row),
    up: row.up,
    down: row.down,
    segment: segmentRef(db, row.segment_id),
    eventRef: eventRef(db, row.event_id),
    attributes: attributes(db, "tie_id", id),
  };
}

export interface PlaceCard extends PlaceRef {
  readonly scan: ScanRef;
  readonly segment: SegmentRef | null;
  /** At most {@link PLACE_LIST_LIMIT}; `total` says how many there are. */
  readonly persons: { readonly items: readonly PersonRef[]; readonly total: number };
  readonly events: { readonly items: readonly EventRef[]; readonly total: number };
  readonly attributes: readonly Attribute[];
}

export function placeCard(db: DatabaseSync, id: number): PlaceCard {
  const row = selectRows(
    db,
    z.object({
      id: z.number(),
      scan_id: z.number(),
      segment_id: z.number().nullable(),
      name: z.string(),
      type: z.string().nullable(),
    }),
    "select id, scan_id, segment_id, name, type from place where id = ?",
    [id],
  )[0];
  if (row === undefined) throw new NotInBank();
  const persons = countsBy(db, "person", "place_id", [id]).get(id) ?? 0;
  const events = countsBy(db, "event", "place_id", [id]).get(id) ?? 0;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    scan: scanRef(db, row.scan_id),
    segment: segmentRef(db, row.segment_id),
    persons: { items: personRefs(db, "place_id = ?", [id], PLACE_LIST_LIMIT), total: persons },
    events: {
      items: selectRows(
        db,
        z.object({
          id: z.number(),
          type: z.string(),
          year: z.number().nullable(),
          number: z.string().nullable(),
        }),
        `select id, type, year, number from event where place_id = ? order by id limit ${String(PLACE_LIST_LIMIT)}`,
        [id],
      ),
      total: events,
    },
    attributes: attributes(db, "place_id", id),
  };
}

// --- A scan with its markup --------------------------------------------------------------------

export interface LayoutSummary extends LayoutRef {
  readonly tool: string | null;
  readonly createdAt: string;
  readonly segments: number;
}

/** What links to a segment. A name mention is shown through its person. */
export interface SegmentLink {
  readonly kind: "person" | "event" | "tie" | "place" | "mention" | "doubt" | "attribute";
  readonly id: number;
  /** The person of a mention, a doubt or an attribute, when it has one. */
  readonly person: number | null;
}

export interface SegmentView {
  readonly id: number;
  readonly kind: SegmentKind;
  readonly parent: number | null;
  readonly ord: number;
  /** 0 for a segment without a parent, 1 for its children and so on. */
  readonly depth: number;
  /** Points as fractions 0–1 of the width and height of the scan; null for text without a place. */
  readonly polygon: readonly (readonly [number, number])[] | null;
  readonly frame: {
    readonly x0: number;
    readonly y0: number;
    readonly x1: number;
    readonly y1: number;
  } | null;
  readonly text: string | null;
  readonly links: readonly SegmentLink[];
  /** The version of the layout the segment belongs to. */
  readonly layoutVersion: number;
}

/** Where an entity read on the scan points: its segment and the version of that segment's layout. */
export interface OnScan {
  readonly segment: number | null;
  readonly layoutVersion: number | null;
}

export type ScanPerson = PersonRef & OnScan;
export type ScanEvent = EventRef & OnScan;

export interface ScanView {
  readonly scan: {
    readonly id: number;
    readonly name: string;
    readonly url: string;
    readonly width: number;
    readonly height: number;
  };
  readonly layouts: readonly LayoutSummary[];
  /**
   * The layouts shown, by version: every `reading` layout together in the default view, else one
   * layout; empty for a scan without layouts.
   */
  readonly shown: readonly LayoutSummary[];
  /** Whether this is the default view (everything read on the scan), not one version asked for. */
  readonly combined: boolean;
  /** The segments shown, layout after layout, each in reading order: a parent before its children. */
  readonly segments: readonly SegmentView[];
  /** The segment asked for, when one was. */
  readonly selected: number | null;
  readonly persons: readonly ScanPerson[];
  readonly events: readonly ScanEvent[];
}

const ORIGIN_RANK: Readonly<Record<LayoutOrigin, number>> = { reading: 0, model: 1, manual: 2 };

/**
 * The layouts a scan shows by default, by version: every `reading` layout (everything read on the
 * scan, run after run), else the latest `model`, else the latest `manual`; none without layouts.
 */
export function defaultLayouts<
  T extends { readonly version: number; readonly origin: LayoutOrigin },
>(layouts: readonly T[]): T[] {
  const readings = layouts.filter((l) => l.origin === "reading");
  if (readings.length > 0) return readings.toSorted((a, b) => a.version - b.version);
  const latest = layouts.toSorted(
    (a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] || b.version - a.version,
  )[0];
  return latest === undefined ? [] : [latest];
}

export interface ScanQuery {
  /** A version of the layouts of this scan. */
  readonly version?: number | undefined;
  /** A segment of this scan: its layout is shown and the segment selected. Wins over `version`. */
  readonly segment?: number | undefined;
}

const pointList = z.array(z.tuple([z.number(), z.number()])).min(3);

function scanLayouts(db: DatabaseSync, scanId: number): LayoutSummary[] {
  const rows = selectRows(
    db,
    layoutRow,
    "select * from layout where scan_id = ? order by version",
    [scanId],
  );
  const segments = countsBy(
    db,
    "segment",
    "layout_id",
    rows.map((row) => row.id),
  );
  return rows.map((row) => ({
    id: row.id,
    version: row.version,
    origin: row.origin,
    tool: row.tool,
    createdAt: row.created_at,
    segments: segments.get(row.id) ?? 0,
  }));
}

const LINK_TABLES = [
  ["person", "person", "id"],
  ["event", "event", "null"],
  ["tie", "tie", "null"],
  ["place", "place", "null"],
  ["mention", "name_mention", "person_id"],
  ["doubt", "doubt", "person_id"],
  ["attribute", "attribute", "person_id"],
] as const;

function segmentLinks(db: DatabaseSync, layoutId: number): Map<number, SegmentLink[]> {
  const links = new Map<number, SegmentLink[]>();
  const row = z.object({ id: z.number(), segment_id: z.number(), person: z.number().nullable() });
  for (const [kind, table, person] of LINK_TABLES) {
    const rows = selectRows(
      db,
      row,
      `select id, segment_id, ${person} as person from ${table}
        where segment_id in (select id from segment where layout_id = ?) order by id`,
      [layoutId],
    );
    for (const r of rows) {
      const list = links.get(r.segment_id) ?? [];
      list.push({ kind, id: r.id, person: r.person });
      links.set(r.segment_id, list);
    }
  }
  return links;
}

function layoutSegments(db: DatabaseSync, layoutId: number, version: number): SegmentView[] {
  const rows = selectRows(
    db,
    z.object({
      id: z.number(),
      kind: z.enum(SEGMENT_KINDS),
      parent_id: z.number().nullable(),
      ord: z.number(),
      polygon: z.string().nullable(),
      x0: z.number().nullable(),
      y0: z.number().nullable(),
      x1: z.number().nullable(),
      y1: z.number().nullable(),
      text: z.string().nullable(),
    }),
    "select id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text from segment where layout_id = ? order by ord, id",
    [layoutId],
  );
  const links = segmentLinks(db, layoutId);
  const children = new Map<number | null, typeof rows>();
  const ids = new Set(rows.map((r) => r.id));
  for (const r of rows) {
    // A parent outside this layout cannot be (the schema forbids it); treat it as none anyway.
    const parent = r.parent_id !== null && ids.has(r.parent_id) ? r.parent_id : null;
    const list = children.get(parent) ?? [];
    list.push(r);
    children.set(parent, list);
  }
  const out: SegmentView[] = [];
  const walk = (parent: number | null, depth: number): void => {
    for (const r of children.get(parent) ?? []) {
      out.push({
        id: r.id,
        kind: r.kind,
        parent: r.parent_id,
        ord: r.ord,
        depth,
        polygon: r.polygon === null ? null : pointList.parse(JSON.parse(r.polygon)),
        frame:
          r.x0 === null || r.y0 === null || r.x1 === null || r.y1 === null
            ? null
            : { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 },
        text: r.text,
        links: links.get(r.id) ?? [],
        layoutVersion: version,
      });
      walk(r.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

function scanEntities(
  db: DatabaseSync,
  scanId: number,
): { persons: ScanPerson[]; events: ScanEvent[] } {
  const persons = selectRows(
    db,
    z.object({
      id: z.number(),
      given: z.string().nullable(),
      patronymic: z.string().nullable(),
      surname: z.string().nullable(),
      segment_id: z.number().nullable(),
      version: z.number().nullable(),
    }),
    `select p.id, p.given, p.patronymic, p.surname, p.segment_id, l.version
       from person p left join segment g on g.id = p.segment_id left join layout l on l.id = g.layout_id
      where p.scan_id = ? order by p.id`,
    [scanId],
  ).map((p) => ({
    id: p.id,
    label: personLabel(p),
    segment: p.segment_id,
    layoutVersion: p.version,
  }));
  const events = selectRows(
    db,
    z.object({
      id: z.number(),
      type: z.string(),
      year: z.number().nullable(),
      number: z.string().nullable(),
      segment_id: z.number().nullable(),
      version: z.number().nullable(),
    }),
    `select e.id, e.type, e.year, e.number, e.segment_id, l.version
       from event e left join segment g on g.id = e.segment_id left join layout l on l.id = g.layout_id
      where e.scan_id = ? order by e.id`,
    [scanId],
  ).map((e) => ({
    id: e.id,
    type: e.type,
    year: e.year,
    number: e.number,
    segment: e.segment_id,
    layoutVersion: e.version,
  }));
  return { persons, events };
}

/** A scan with the layout chosen by {@link ScanQuery} (else the default) and what was read on it. */
export function scanView(db: DatabaseSync, scanId: number, query: ScanQuery = {}): ScanView {
  const scan = selectRows(
    db,
    z.object({
      id: z.number(),
      name: z.string(),
      url: z.string(),
      width: z.number(),
      height: z.number(),
    }),
    "select id, name, url, width, height from scan where id = ?",
    [scanId],
  )[0];
  if (scan === undefined) throw new NotInBank();
  const layouts = scanLayouts(db, scanId);
  const fallback = defaultLayouts(layouts);
  let shown: readonly LayoutSummary[] = fallback;
  let combined = true;
  let selected: number | null = null;
  if (query.segment !== undefined) {
    const segment = segmentRow(db, query.segment);
    const own = segment === undefined ? undefined : layouts.find((l) => l.id === segment.layout_id);
    if (own === undefined) throw new NotInBank();
    // A segment of the default view is selected there; one of another layout opens that layout.
    if (!fallback.includes(own)) {
      shown = [own];
      combined = false;
    }
    selected = query.segment;
  } else if (query.version !== undefined) {
    const one = layouts.find((l) => l.version === query.version);
    if (one === undefined) throw new NotInBank();
    shown = [one];
    combined = false;
  }
  return {
    scan,
    layouts,
    shown,
    combined,
    segments: shown.flatMap((layout) => layoutSegments(db, layout.id, layout.version)),
    selected,
    ...scanEntities(db, scanId),
  };
}

/** Where the image of a scan comes from: the raw store of the case, its address, or nowhere. */
export type ScanImage =
  | { readonly kind: "raw"; readonly file: string }
  | { readonly kind: "url"; readonly url: string }
  | null;

export function scanImage(
  scan: { readonly name: string; readonly url: string },
  hasRaw: (file: string) => boolean,
): ScanImage {
  const file = `${scan.name}.jpg`;
  if (hasRaw(file)) return { kind: "raw", file };
  if (/^https?:\/\//iu.test(scan.url)) return { kind: "url", url: scan.url };
  return null;
}

/**
 * Of the given segments, those the default view of their scan shows (see {@link defaultLayouts}):
 * a hit elsewhere would lead to a segment the scan page does not show.
 */
export function shownSegments(db: DatabaseSync, segmentIds: readonly number[]): Set<number> {
  if (segmentIds.length === 0) return new Set();
  const rows = selectRows(
    db,
    z.object({ id: z.number(), layout_id: z.number(), scan_id: z.number() }),
    `select g.id, g.layout_id, l.scan_id from segment g join layout l on l.id = g.layout_id
      where g.id in (${placeholders(segmentIds)})`,
    segmentIds,
  );
  const shown = new Set<number>();
  for (const scan of new Set(rows.map((r) => r.scan_id))) {
    const layouts = selectRows(db, layoutRow, "select * from layout where scan_id = ?", [scan]);
    for (const layout of defaultLayouts(layouts)) shown.add(layout.id);
  }
  return new Set(rows.filter((r) => shown.has(r.layout_id)).map((r) => r.id));
}
