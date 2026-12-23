// Writes the reading of one scan into the case database, in one transaction.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { BaseDictionary } from "../dictionary/base.ts";
import { mapPlaces } from "../dictionary/bank.ts";
import { inTransaction, selectRows } from "./db.ts";
import { type Reading, readingSchema } from "./reading.ts";
import { type Placer, legacyPlacer, readsMarkup } from "./placement.ts";
import { markupPlacer } from "./reading-segments.ts";

/** A word of the reading that the dictionary of the case kept as it was: it has another `canon`. */
export interface DictionarySkip {
  readonly kind: string;
  readonly word: string;
  /** The `canon` the dictionary has for the word; null when it has none. */
  readonly canon: string | null;
  /** The `canon` the reading offered. */
  readonly proposed: string;
}

export interface IngestResult {
  readonly lines: number;
  readonly places: number;
  readonly persons: number;
  readonly events: number;
  readonly ties: number;
  readonly nameMentions: number;
  readonly doubts: number;
  readonly dictionary: number;
  /** Words offered with a `canon` that differs from the one already in the dictionary. */
  readonly dictionarySkipped: readonly DictionarySkip[];
  readonly attributes: number;
  /** Places that got the id of Predok from the base dictionary; only when a base was given. */
  readonly placesMapped?: number;
  /** The case (source) the scan and the events of the reading are bound to; null for none. */
  readonly source: number | null;
  /**
   * Where the case came from: the reading's `source`, the case the scan already had, the only
   * case of the bank (the reading named none), or none.
   */
  readonly sourceFrom: "reading" | "scan" | "only" | "none";
  /** What the person should know: a scan left without a case. */
  readonly warnings: readonly string[];
}

/**
 * The case of the scan of a reading: the one the reading names; else the one the scan has; else
 * the only case of the bank, as `pack` and the loading into a database take it (Z2-04); else none,
 * with a warning.
 */
function sourceOf(
  db: DatabaseSync,
  reading: Reading,
  scan: { readonly id: number; readonly source_id: number | null },
): { source: number | null; from: IngestResult["sourceFrom"]; warnings: string[] } {
  if (reading.source !== undefined)
    return { source: reading.source, from: "reading", warnings: [] };
  if (scan.source_id !== null) return { source: scan.source_id, from: "scan", warnings: [] };
  const sources = selectRows(db, z.object({ id: z.number() }), "select id from source order by id");
  const [only, ...more] = sources;
  if (only !== undefined && more.length === 0)
    return { source: only.id, from: "only", warnings: [] };
  return {
    source: null,
    from: "none",
    warnings: [
      sources.length === 0
        ? `scan «${reading.scan}» is not bound to a case: the bank has none; add it with \`indexing source\` or \`indexing source-add\` and give the reading \`source\``
        : `scan «${reading.scan}» is not bound to a case: the bank has ${String(sources.length)} cases and the reading names none; give the reading \`source\``,
    ],
  };
}

export interface IngestOptions {
  /** The base dictionary of the case (the snapshots of Predok): places matched in it get its id. */
  readonly base?: BaseDictionary;
}

/** Birth range of a person who is `age` full years old in the document of `year`. */
export function birthRange(year: number, age: number): { from: number; to: number } {
  return { from: year - age - 1, to: year - age };
}

function lookup(map: ReadonlyMap<string, number>, key: string, what: string): number {
  const id = map.get(key);
  if (id === undefined) throw new Error(`unknown ${what} key «${key}»`);
  return id;
}

interface Continued {
  readonly eventId: number;
  readonly headId: number;
  readonly spouseId: number | undefined;
  /** Every member, in the order written. */
  readonly memberIds: readonly number[];
}

type Household = Reading["households"][number];
type EventRecord = Reading["events"][number];
type Member = Household["members"][number] | EventRecord["members"][number];

/**
 * A household and a record of a register are written alike: an event with a main person (the head
 * of a household) and the people read in it. This is what both are turned into.
 */
interface Group {
  readonly kind: "household" | "event";
  readonly key: string;
  readonly type: string;
  readonly number: string | undefined;
  readonly place: string | undefined;
  readonly date: string | undefined;
  readonly dateQual: string | undefined;
  readonly regDate: string | undefined;
  readonly attributes: Household["attributes"];
  readonly members: readonly {
    readonly member: Member;
    readonly main: boolean;
    readonly place: string | undefined;
  }[];
  readonly ties: Household["ties"];
  readonly continues: Household["continues"];
  readonly box: Household["box"];
  readonly line: Household["line"];
  readonly lines: Household["lines"];
}

function groupsOf(reading: Reading): Group[] {
  const households = reading.households.map((household): Group => ({
    kind: "household",
    key: household.key,
    type: "confession",
    number: household.number,
    place: household.place,
    date: undefined,
    dateQual: undefined,
    regDate: undefined,
    attributes: household.attributes,
    members: household.members.map((member) => ({
      member,
      main: member.head,
      place: undefined,
    })),
    ties: household.ties,
    continues: household.continues,
    box: household.box,
    line: household.line,
    lines: household.lines,
  }));
  const events = reading.events.map((event): Group => ({
    kind: "event",
    key: event.key,
    type: event.type,
    number: event.number,
    place: event.place,
    date: event.date,
    dateQual: event.date_qual,
    regDate: event.reg_date,
    attributes: event.attributes,
    members: event.members.map((member) => ({ member, main: member.main, place: member.place })),
    ties: event.ties,
    continues: event.continues,
    box: event.box,
    line: event.line,
    lines: event.lines,
  }));
  return [...households, ...events];
}

/** First and last day of a date given as `YYYY`, `YYYY-MM` or `YYYY-MM-DD`. */
export function datesOf(date: string): { from: string; to: string } {
  const [y = "", m, d] = date.split("-");
  const year = Number(y);
  const month = m === undefined ? undefined : Number(m);
  const day = d === undefined ? undefined : Number(d);
  const last = (mm: number): number => new Date(Date.UTC(year, mm, 0)).getUTCDate();
  if (month !== undefined && (month < 1 || month > 12)) throw new Error(`not a date: «${date}»`);
  if (month !== undefined && day !== undefined && (day < 1 || day > last(month))) {
    throw new Error(`not a date: «${date}»`);
  }
  const two = (n: number): string => String(n).padStart(2, "0");
  if (month === undefined) return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (day === undefined)
    return { from: `${y}-${two(month)}-01`, to: `${y}-${two(month)}-${two(last(month))}` };
  const full = `${y}-${two(month)}-${two(day)}`;
  return { from: full, to: full };
}

/**
 * The age as the bank keeps it. An age of another year than that of the event carries its year
 * («12 (1850)»), so that no reader of the bank counts it from the date of the event.
 */
function ageText(member: Member, eventYear: number): string | null {
  if (member.age === undefined) return null;
  const { age, age_year: year } = member;
  return year === undefined || year === eventYear
    ? String(age)
    : `${String(age)} (${String(year)})`;
}

/**
 * The whole years to count the birth from: of a number, and of a fraction («40 1/2», «1/2») when
 * the reading says the year the age is counted in.
 */
function wholeYears(member: Member): number | undefined {
  if (typeof member.age === "number") return member.age;
  if (member.age === undefined || member.age_year === undefined) return undefined;
  const fraction = /^(?:(\d+) )?\d+\/\d+$/.exec(member.age);
  return fraction === null ? undefined : Number(fraction[1] ?? 0);
}

/** The household (a confession, a census family) of an earlier reading of `scan` with this key. */
function findHousehold(
  db: DatabaseSync,
  from: { readonly scan: string; readonly household: string },
): Continued {
  const event = selectRows(
    db,
    z.object({ id: z.number(), main_person_id: z.number() }),
    `select e.id, e.main_person_id from event e join scan s on s.id = e.scan_id
      where s.name = ? and e.key = ? and e.main_person_id is not null order by e.run_id desc limit 1`,
    [from.scan, from.household],
  )[0];
  if (event === undefined) {
    throw new Error(`no household «${from.household}» read on scan «${from.scan}» to continue`);
  }
  const spouse = selectRows(
    db,
    z.object({ person_id: z.number() }),
    "select person_id from tie where event_id = ? and other_id = ? and type = 'spouse' order by id limit 1",
    [event.id, event.main_person_id],
  )[0];
  const memberIds = selectRows(
    db,
    z.object({ id: z.number() }),
    "select id from person where event_id = ? order by id",
    [event.id],
  ).map((row) => row.id);
  return {
    eventId: event.id,
    headId: event.main_person_id,
    spouseId: spouse?.person_id,
    memberIds,
  };
}

function insert(db: DatabaseSync, sql: string, params: (string | number | null)[]): number {
  return Number(db.prepare(sql).run(...params).lastInsertRowid);
}

/**
 * Validates `input` and writes it as the reading of run `runId`. Nothing is written when the
 * input is invalid or refers to something that does not exist.
 */
export function ingestReading(
  db: DatabaseSync,
  runId: number,
  input: unknown,
  options: IngestOptions = {},
): IngestResult {
  const reading: Reading = readingSchema.parse(input);
  const base = options.base;
  return inTransaction(db, () => {
    const result = writeReading(db, runId, reading);
    if (base === undefined) return result;
    const scan = selectRows(
      db,
      z.object({ id: z.number() }),
      "select id from scan where name = ?",
      [reading.scan],
    )[0];
    return {
      ...result,
      placesMapped: scan === undefined ? 0 : mapPlaces(db, base, runId, scan.id),
    };
  });
}

function writeReading(db: DatabaseSync, runId: number, reading: Reading): IngestResult {
  const scan = selectRows(
    db,
    z.object({ id: z.number(), source_id: z.number().nullable() }),
    "select id, source_id from scan where name = ?",
    [reading.scan],
  )[0];
  if (scan === undefined) throw new Error(`unknown scan «${reading.scan}»`);
  if (
    selectRows(db, z.object({ id: z.number() }), "select id from run where id = ?", [runId])
      .length === 0
  ) {
    throw new Error(`unknown run ${String(runId)}`);
  }
  const scanId = scan.id;
  if (
    reading.source !== undefined &&
    selectRows(db, z.object({ id: z.number() }), "select id from source where id = ?", [
      reading.source,
    ]).length === 0
  ) {
    throw new Error(`unknown source ${String(reading.source)}: add it to the bank first`);
  }
  const bound = sourceOf(db, reading, scan);
  if (bound.source !== null) {
    db.prepare("update scan set source_id = ? where id = ? and source_id is null").run(
      bound.source,
      scanId,
    );
  }

  const placer: Placer = readsMarkup(reading)
    ? markupPlacer(db, scanId, runId, reading)
    : legacyPlacer(db, scanId, runId);

  const counts = {
    lines: 0,
    places: 0,
    persons: 0,
    events: 0,
    ties: 0,
    nameMentions: 0,
    doubts: 0,
    dictionary: 0,
    attributes: 0,
  };
  type Owner = "person_id" | "event_id" | "tie_id" | "place_id" | "on_scan";
  type Attribute = Reading["scan_attributes"][number];
  const addAttributes = (
    owner: Owner,
    ownerId: number | undefined,
    attributes: readonly Attribute[],
    segmentOf: (box: Attribute["box"]) => number | null,
  ): void => {
    for (const attribute of attributes) {
      insert(
        db,
        `insert into attribute (run_id, scan_id, segment_id, type, ${owner}, value) values (?, ?, ?, ?, ?, ?)`,
        [runId, scanId, segmentOf(attribute.box), attribute.type, ownerId ?? 1, attribute.value],
      );
      counts.attributes += 1;
    }
  };
  addAttributes("on_scan", undefined, reading.scan_attributes, (box) => placer.scanAttribute(box));

  for (const line of reading.lines) {
    placer.line(line);
    counts.lines += 1;
  }

  const placeIds = new Map<string, number>();
  for (const place of reading.places) {
    if (placeIds.has(place.key)) throw new Error(`duplicate place key «${place.key}»`);
    placeIds.set(
      place.key,
      insert(
        db,
        "insert into place (run_id, scan_id, segment_id, name, type) values (?, ?, ?, ?, ?)",
        [runId, scanId, placer.place(place), place.name, place.type ?? null],
      ),
    );
    counts.places += 1;
  }

  const personIds = new Map<string, number>();
  const groups = groupsOf(reading);
  for (const group of groups) {
    const mains = group.members.filter((member) => member.main);
    const continued =
      group.continues === undefined ? undefined : findHousehold(db, group.continues);
    if (continued === undefined ? mains.length !== 1 : mains.length !== 0) {
      const what = group.kind === "household" ? "household" : "event";
      const who = group.kind === "household" ? "head" : "main person";
      throw new Error(
        continued === undefined
          ? `${what} «${group.key}» must have exactly one ${who}, has ${String(mains.length)}`
          : `${what} «${group.key}» continues another one and must have no ${who}`,
      );
    }
    const at = placer.group({
      kind: group.kind,
      key: group.key,
      box: group.box,
      line: group.line,
      lines: group.lines,
      continues: continued !== undefined,
    });
    const eventYear = group.date === undefined ? reading.year : Number(group.date.slice(0, 4));
    const memberIds = new Map<string, number>();
    for (const { member, place } of group.members) {
      if (personIds.has(member.key)) throw new Error(`duplicate person key «${member.key}»`);
      const years = wholeYears(member);
      const birth =
        years === undefined ? undefined : birthRange(member.age_year ?? eventYear, years);
      const memberAt = at.member(member);
      const id = insert(
        db,
        `insert into person (run_id, scan_id, segment_id, gender, given, patronymic, surname,
                             age, birth_from, birth_to, birth_qual, place_id)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId,
          scanId,
          memberAt.person(),
          member.gender ?? null,
          member.given ?? null,
          member.patronymic ?? null,
          member.surname ?? null,
          ageText(member, eventYear),
          birth?.from ?? null,
          birth?.to ?? null,
          birth === undefined ? null : "calculated",
          place === undefined ? null : lookup(placeIds, place, "place"),
        ],
      );
      addAttributes("person_id", id, member.attributes, (box) => memberAt.attribute(box));
      personIds.set(member.key, id);
      memberIds.set(member.key, id);
      counts.persons += 1;
      for (const [kind, text, partBox] of [
        ["given", member.given, member.given_box],
        ["patronymic", member.patronymic, member.patronymic_box],
        ["surname", member.surname, member.surname_box],
      ] as const) {
        if (text === undefined) continue;
        insert(
          db,
          `insert into name_mention (run_id, scan_id, segment_id, person_id, kind, text)
           values (?, ?, ?, ?, ?, ?)`,
          [runId, scanId, memberAt.namePart(kind, partBox), id, kind, text],
        );
        counts.nameMentions += 1;
      }
    }
    const main = mains[0];
    let eventId: number;
    if (continued !== undefined) {
      eventId = continued.eventId;
    } else {
      if (main === undefined) throw new Error("unreachable: an event without a main person");
      const date = group.date === undefined ? undefined : datesOf(group.date);
      eventId = insert(
        db,
        `insert into event (run_id, scan_id, segment_id, type, main_person_id, year, place_id,
                            number, key, source_id, date_from, date_to, date_qual, reg_date)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId,
          scanId,
          at.event(),
          group.type,
          lookup(memberIds, main.member.key, "person"),
          eventYear,
          group.place === undefined ? null : lookup(placeIds, group.place, "place"),
          group.number ?? null,
          group.key,
          bound.source,
          date?.from ?? null,
          date?.to ?? null,
          date === undefined ? null : (group.dateQual ?? "exact"),
          group.regDate ?? null,
        ],
      );
      counts.events += 1;
    }
    for (const id of memberIds.values()) {
      db.prepare("update person set event_id = ? where id = ?").run(eventId, id);
    }
    addAttributes("event_id", eventId, group.attributes, (box) => at.eventAttribute(box));
    const tieEnd = (ref: string): number => {
      if (ref === "@head" || ref === "@spouse") {
        if (continued === undefined) throw new Error(`«${ref}» is only for a continued household`);
        const id = ref === "@head" ? continued.headId : continued.spouseId;
        if (id === undefined) throw new Error(`the continued household has no ${ref.slice(1)}`);
        return id;
      }
      const position = /^@(\d+)$/.exec(ref)?.[1];
      if (position !== undefined) {
        if (continued === undefined) throw new Error(`«${ref}» is only for a continued household`);
        const id = continued.memberIds[Number(position) - 1];
        if (id === undefined) throw new Error(`the continued household has no member ${position}`);
        return id;
      }
      return lookup(memberIds, ref, "person");
    };
    for (const tie of group.ties) {
      insert(
        db,
        `insert into tie (run_id, scan_id, segment_id, person_id, other_id, type, relation, up,
                          down, event_id)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId,
          scanId,
          at.tie(tie),
          tieEnd(tie.person),
          tieEnd(tie.other),
          tie.type,
          tie.relation ?? null,
          tie.up ?? null,
          tie.down ?? null,
          eventId,
        ],
      );
      counts.ties += 1;
    }
  }

  const membersByKey = new Map(
    groups.flatMap((group) => group.members.map(({ member }) => [member.key, member] as const)),
  );
  for (const doubt of reading.doubts) {
    if (
      doubt.person !== undefined &&
      (doubt.element === "surname" || doubt.element === "given" || doubt.element === "patronymic")
    ) {
      const member = membersByKey.get(doubt.person);
      if (member?.[doubt.element] === undefined) {
        throw new Error(
          `doubt about the ${doubt.element} of «${doubt.person}», but the person has no ${doubt.element}: put the most plausible full variant there`,
        );
      }
    }
    insert(
      db,
      `insert into doubt (run_id, scan_id, segment_id, element, person_id, place_id, read_text,
                          variants, unreadable, note)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        runId,
        scanId,
        placer.doubt(doubt),
        doubt.element,
        doubt.person === undefined ? null : lookup(personIds, doubt.person, "person"),
        doubt.place === undefined ? null : lookup(placeIds, doubt.place, "place"),
        doubt.read ?? null,
        doubt.variants ?? null,
        doubt.unreadable ? 1 : 0,
        doubt.note ?? null,
      ],
    );
    counts.doubts += 1;
  }

  placer.finish();

  // The dictionary belongs to the case and every run adds to it: a new word is added, a word that
  // is there stays as it is, and one offered with another `canon` is named in the result.
  const dictionarySkipped: DictionarySkip[] = [];
  for (const entry of reading.dictionary) {
    const existing = selectRows(
      db,
      z.object({ canon: z.string().nullable() }),
      "select canon from dict_entry where kind = ? and word = ?",
      [entry.kind, entry.word],
    )[0];
    if (existing === undefined) {
      db.prepare("insert into dict_entry (kind, word, canon, note) values (?, ?, ?, ?)").run(
        entry.kind,
        entry.word,
        entry.canon ?? null,
        entry.note ?? null,
      );
      counts.dictionary += 1;
    } else if (entry.canon !== undefined && entry.canon !== existing.canon) {
      dictionarySkipped.push({
        kind: entry.kind,
        word: entry.word,
        canon: existing.canon,
        proposed: entry.canon,
      });
    }
  }

  return {
    ...counts,
    dictionarySkipped,
    source: bound.source,
    sourceFrom: bound.from,
    warnings: bound.warnings,
  };
}
