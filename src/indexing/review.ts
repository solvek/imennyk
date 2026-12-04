// Review of a case by a human: doubts and places of the sample are one kind of item with one set
// of states; only the error rate is specific to the sample.
import { readdirSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { inTransaction, selectRows } from "./db.ts";
import { REVIEW_STATUSES } from "./enums.ts";
import { framePixels } from "./markup.ts";
import { namePart } from "./reading.ts";
import { readRunErrorRate, writeRunErrorRate, type RunErrorRate } from "./run.ts";
import { markVerified } from "./verification.ts";

export type ReviewSet = "doubt" | "sample";

/** Address of one item: `doubt.id` or `sample.id`; both are unique in the whole database. */
export interface ItemRef {
  readonly set: ReviewSet;
  readonly id: number;
}

export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export type ReviewTone = "ok" | "error";

/** The parts of a name a reviewer can fix by typing a value. */
export const NAME_COLUMNS = ["given", "patronymic", "surname"] as const;
export type NameColumn = (typeof NAME_COLUMNS)[number];

export function isNameColumn(value: string | null): value is NameColumn {
  return NAME_COLUMNS.some((column) => column === value);
}

/** Green for a correct item, red for a wrong one, nothing while it is open. */
export function reviewTone(status: string): ReviewTone | null {
  if (status === "confirmed") return "ok";
  if (status === "open") return null;
  return "error";
}

/** Names of the sub-folders of `root`: one per case; nothing inside them is read. */
export function listCases(root: string): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();
}

export interface ReviewItem {
  readonly set: ReviewSet;
  readonly id: number;
  /** Place in the sample of its run (1…), or null for a doubt. */
  readonly rank: number | null;
  readonly scan: string;
  readonly scanId: number;
  /** The segment the item points at, or null. */
  readonly segmentId: number | null;
  readonly url: string;
  /** File of the full scan in `raw/`. */
  readonly scanFile: string;
  readonly scanWidth: number;
  readonly scanHeight: number;
  /** The place on the scan, or null when the item has no box. */
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  } | null;
  readonly personId: number | null;
  readonly element: string;
  /** What the agent read (for the sample, the snapshot once the place has been reviewed). */
  readonly readText: string | null;
  readonly variants: string | null;
  readonly agentNote: string | null;
  readonly status: ReviewStatus;
  readonly note: string | null;
  /** The name part now in the database, when the item can be fixed by typing a value. */
  readonly currentValue: string | null;
  readonly editable: boolean;
}

export interface ItemFilter {
  readonly element?: string;
  readonly status?: string;
  /** Items of one scan only. */
  readonly scanId?: number;
}

const itemRow = z.object({
  id: z.number(),
  rank: z.number().nullable(),
  scan: z.string(),
  scan_id: z.number(),
  segment_id: z.number().nullable(),
  url: z.string(),
  width: z.number(),
  height: z.number(),
  x0: z.number().nullable(),
  y0: z.number().nullable(),
  x1: z.number().nullable(),
  y1: z.number().nullable(),
  person_id: z.number().nullable(),
  run_id: z.number(),
  element: z.string(),
  read_text: z.string().nullable(),
  variants: z.string().nullable(),
  agent_note: z.string().nullable(),
  status: z.string(),
  note: z.string().nullable(),
  current_value: z.string().nullable(),
});

const DOUBT_SQL = `
  select d.id, null as rank, s.name as scan, s.id as scan_id, d.segment_id, s.url, s.width, s.height, g.x0, g.y0, g.x1, g.y1,
         d.person_id, d.run_id, d.element, d.read_text, d.variants, d.note as agent_note,
         d.status, d.resolution as note,
         case d.element when 'given' then p.given when 'patronymic' then p.patronymic
                        when 'surname' then p.surname end as current_value
    from doubt d
    join scan s on s.id = d.scan_id
    left join segment g on g.id = d.segment_id
    left join person p on p.id = d.person_id`;

const SAMPLE_SQL = `
  select sm.id, sm.rank, s.name as scan, s.id as scan_id, m.segment_id, s.url, s.width, s.height, g.x0, g.y0, g.x1, g.y1,
         m.person_id, m.run_id, 'surname' as element, coalesce(sm.read_text, m.text) as read_text,
         null as variants, null as agent_note, sm.status, sm.note, m.text as current_value
    from sample sm
    join name_mention m on m.id = sm.name_mention_id
    join scan s on s.id = m.scan_id
    left join segment g on g.id = m.segment_id`;

function itemSql(set: ReviewSet): string {
  return set === "doubt" ? DOUBT_SQL : SAMPLE_SQL;
}

function toStatus(value: string): ReviewStatus {
  const status = REVIEW_STATUSES.find((candidate) => candidate === value);
  if (status === undefined) throw new Error(`unknown review status «${value}»`);
  return status;
}

function toItem(set: ReviewSet, row: z.infer<typeof itemRow>): ReviewItem {
  const editable = row.person_id !== null && (set === "sample" || isNameColumn(row.element));
  return {
    set,
    id: row.id,
    rank: row.rank,
    scan: row.scan,
    scanId: row.scan_id,
    segmentId: row.segment_id,
    url: row.url,
    scanFile: `${row.scan}.jpg`,
    scanWidth: row.width,
    scanHeight: row.height,
    box:
      row.x0 === null || row.y0 === null || row.x1 === null || row.y1 === null
        ? null
        : framePixels({ x0: row.x0, y0: row.y0, x1: row.x1, y1: row.y1 }, row.width, row.height),
    personId: row.person_id,
    element: row.element,
    readText: row.read_text,
    variants: row.variants,
    agentNote: row.agent_note,
    status: toStatus(row.status),
    note: row.note,
    currentValue: row.current_value,
    editable,
  };
}

/**
 * Items of a set that belong to run `runId`, open ones first; `filter` narrows by element and by
 * state. Doubts go in the order they were found, places of the sample in the order of their rank.
 */
export function listItems(
  db: DatabaseSync,
  set: ReviewSet,
  runId: number,
  filter: ItemFilter = {},
): ReviewItem[] {
  const orderColumn = set === "doubt" ? "d.id" : "sm.rank";
  const statusColumn = set === "doubt" ? "d.status" : "sm.status";
  const elementColumn = set === "doubt" ? "d.element" : "'surname'";
  const runColumn = set === "doubt" ? "d.run_id" : "sm.run_id";
  const params: (string | number)[] = [runId];
  const where: string[] = [`${runColumn} = ?`];
  if (filter.element !== undefined) {
    where.push(`${elementColumn} = ?`);
    params.push(filter.element);
  }
  if (filter.status !== undefined) {
    where.push(`${statusColumn} = ?`);
    params.push(filter.status);
  }
  if (filter.scanId !== undefined) {
    where.push("s.id = ?");
    params.push(filter.scanId);
  }
  const sql = `${itemSql(set)}
    where ${where.join(" and ")}
    order by (${statusColumn} <> 'open'), ${orderColumn}`;
  return selectRows(db, itemRow, sql, params).map((row) => toItem(set, row));
}

function getItem(db: DatabaseSync, ref: ItemRef): { item: ReviewItem; runId: number } {
  const idColumn = ref.set === "doubt" ? "d.id" : "sm.id";
  const row = selectRows(db, itemRow, `${itemSql(ref.set)} where ${idColumn} = ?`, [ref.id])[0];
  if (row === undefined) throw new Error(`no ${ref.set} ${String(ref.id)}`);
  return { item: toItem(ref.set, row), runId: row.run_id };
}

/** One item of run `runId` by its address, or undefined when there is none (or it is of another run). */
export function findItem(db: DatabaseSync, ref: ItemRef, runId: number): ReviewItem | undefined {
  try {
    const found = getItem(db, ref);
    return found.runId === runId ? found.item : undefined;
  } catch {
    return undefined;
  }
}

export interface RunSummary {
  readonly id: number;
  readonly model: string;
  readonly note: string | null;
  readonly startedAt: string;
}

const runSummaryRow = z.object({
  id: z.number(),
  model: z.string(),
  note: z.string().nullable(),
  started_at: z.string(),
});

/** Runs of the case, the oldest first. */
export function listRuns(db: DatabaseSync): RunSummary[] {
  return selectRows(
    db,
    runSummaryRow,
    "select id, model, note, started_at from run order by id",
  ).map((row) => ({ id: row.id, model: row.model, note: row.note, startedAt: row.started_at }));
}

export interface Progress {
  readonly total: number;
  /** Items that are not open. */
  readonly reviewed: number;
  readonly byElement: readonly { element: string; total: number; reviewed: number }[];
}

const progressRow = z.object({ element: z.string(), total: z.number(), reviewed: z.number() });

/** How much of a set of run `runId` has been reviewed. */
export function progress(db: DatabaseSync, set: ReviewSet, runId: number): Progress {
  const sql =
    set === "doubt"
      ? `select element, count(*) as total, coalesce(sum(status <> 'open'), 0) as reviewed
           from doubt where run_id = ? group by element order by element`
      : `select 'surname' as element, count(*) as total, coalesce(sum(status <> 'open'), 0) as reviewed
           from sample where run_id = ? having count(*) > 0`;
  const byElement = selectRows(db, progressRow, sql, [runId]);
  return {
    total: byElement.reduce((sum, row) => sum + row.total, 0),
    reviewed: byElement.reduce((sum, row) => sum + row.reviewed, 0),
    byElement,
  };
}

function cleanNote(note: string | undefined): string | null {
  const trimmed = note?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}

/** Writes state and note; the snapshot of the reading of a sample place is taken first. */
function writeStatus(
  db: DatabaseSync,
  ref: ItemRef,
  status: ReviewStatus,
  note: string | null,
): void {
  if (ref.set === "doubt") {
    db.prepare("update doubt set status = ?, resolution = ? where id = ?").run(
      status,
      note,
      ref.id,
    );
    return;
  }
  db.prepare(
    `update sample set read_text = coalesce(read_text, (select text from name_mention where id = name_mention_id))
      where id = ?`,
  ).run(ref.id);
  db.prepare("update sample set status = ?, note = ? where id = ?").run(status, note, ref.id);
}

/** Marks an item as correct, or as unreadable / unknown, leaving the values as they are. */
export function setStatus(
  db: DatabaseSync,
  ref: ItemRef,
  status: "confirmed" | "unknown",
  note?: string,
): void {
  inTransaction(db, () => {
    getItem(db, ref);
    writeStatus(db, ref, status, cleanNote(note));
  });
}

/** Opens a reviewed item again; the state and the note go, values changed by a fix stay. */
export function reopen(db: DatabaseSync, ref: ItemRef): void {
  inTransaction(db, () => {
    getItem(db, ref);
    if (ref.set === "doubt") {
      db.prepare("update doubt set status = 'open', resolution = null where id = ?").run(ref.id);
    } else {
      db.prepare("update sample set status = 'open', note = null where id = ?").run(ref.id);
    }
  });
}

const itemIdRow = z.object({ id: z.number() });

/** The review items about a person in a given state: doubts about her and sample places of her name. */
function personItems(db: DatabaseSync, personId: number, status: ReviewStatus): ItemRef[] {
  const doubts = selectRows(
    db,
    itemIdRow,
    "select id from doubt where person_id = ? and status = ? order by id",
    [personId, status],
  ).map((row) => ({ set: "doubt" as const, id: row.id }));
  const sample = selectRows(
    db,
    itemIdRow,
    `select s.id from sample s join name_mention m on m.id = s.name_mention_id
      where m.person_id = ? and s.status = ? order by s.id`,
    [personId, status],
  ).map((row) => ({ set: "sample" as const, id: row.id }));
  return [...doubts, ...sample];
}

/**
 * A reviewer checks a person, or takes the check away, in one transaction. Checking says that all
 * read of her is right: the mark is set at `at` and her open doubts and sample places become
 * «confirmed». Taking it away drops the mark and opens again the items it confirmed (those in the
 * state «confirmed»); fixed or unreadable ones stay as they are. Returns the items changed.
 */
export function checkPerson(
  db: DatabaseSync,
  personId: number,
  on: boolean,
  at: string,
): ItemRef[] {
  return inTransaction(db, () => {
    const person = db.prepare("select 1 from person where id = ?").get(personId);
    if (person === undefined) throw new Error(`no person ${String(personId)}`);
    if (on) {
      markVerified(db, "person", personId, at);
      const open = personItems(db, personId, "open");
      for (const ref of open) writeStatus(db, ref, "confirmed", null);
      return open;
    }
    db.prepare("delete from verification where kind = 'person' and entity_id = ?").run(personId);
    const confirmed = personItems(db, personId, "confirmed");
    for (const ref of confirmed) {
      if (ref.set === "doubt")
        db.prepare("update doubt set status = 'open', resolution = null where id = ?").run(ref.id);
      else db.prepare("update sample set status = 'open', note = null where id = ?").run(ref.id);
    }
    return confirmed;
  });
}

/** A value the reading would accept for a name part, or an error that says why not. */
function nameValue(value: string): string {
  const parsed = namePart.safeParse(value.trim());
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
  }
  return parsed.data;
}

/** One part of the name of a person to set; `item` is the doubt or sample place it answers. */
export interface NameChange {
  readonly part: NameColumn;
  readonly value: string;
  readonly item?: ItemRef | undefined;
}

const personRunRow = z.object({ run_id: z.number() });

/**
 * Sets parts of the name of a person by a reviewer: the person and every mention of that part in
 * the same run change together; a part that answers an item makes the item «fixed» (the reading of
 * a sample place is kept); the person is marked «checked by a human» at `at`. One transaction: a
 * value the reading would refuse, or an item of another person or part, changes nothing.
 */
export function fixPersonNames(
  db: DatabaseSync,
  personId: number,
  changes: readonly NameChange[],
  at: string,
  note?: string,
): void {
  const person = selectRows(db, personRunRow, "select run_id from person where id = ?", [
    personId,
  ])[0];
  if (person === undefined) throw new Error(`no person ${String(personId)}`);
  const planned = changes.map((change) => {
    const value = nameValue(change.value);
    if (change.item === undefined) return { ...change, value, found: undefined };
    const found = getItem(db, change.item);
    const column = change.item.set === "sample" ? "surname" : found.item.element;
    if (!found.item.editable || found.item.personId !== personId || column !== change.part) {
      throw new Error("only the given name, patronymic and surname can be fixed by a value");
    }
    return { ...change, value, found };
  });
  inTransaction(db, () => {
    for (const change of planned) {
      const runId = change.found?.runId ?? person.run_id;
      // The snapshot of a sample place has to be taken before the mention changes.
      if (change.item?.set === "sample" && change.found !== undefined)
        writeStatus(db, change.item, change.found.item.status, change.found.item.note);
      db.prepare(`update person set ${change.part} = ? where id = ?`).run(change.value, personId);
      db.prepare(
        "update name_mention set text = ? where person_id = ? and kind = ? and run_id = ?",
      ).run(change.value, personId, change.part, runId);
      if (change.item !== undefined) writeStatus(db, change.item, "fixed", cleanNote(note));
    }
    markVerified(db, "person", personId, at);
  });
}

/** Sets one part of the name of a person that has no item to answer; see {@link fixPersonNames}. */
export function fixPersonName(
  db: DatabaseSync,
  personId: number,
  part: NameColumn,
  value: string,
  at: string,
): void {
  fixPersonNames(db, personId, [{ part, value }], at);
}

/**
 * Sets the name part of an item: the person and every mention of that part in the same run change
 * together, the item becomes «fixed», and the person is marked «checked by a human» at `at`. A value
 * the reading would refuse changes nothing.
 */
export function fixName(
  db: DatabaseSync,
  ref: ItemRef,
  value: string,
  at: string,
  note?: string,
): void {
  nameValue(value);
  const { item } = getItem(db, ref);
  const column = ref.set === "sample" ? "surname" : item.element;
  if (!item.editable || item.personId === null || !isNameColumn(column)) {
    throw new Error("only the given name, patronymic and surname can be fixed by a value");
  }
  fixPersonNames(db, item.personId, [{ part: column, value, item: ref }], at, note);
}

/**
 * Sets the text of a segment by a reviewer: only this segment changes; persons, events and ties
 * stay, and nobody is marked «checked by a human». An empty text, or the same text, is refused.
 */
export function setSegmentText(db: DatabaseSync, segmentId: number, text: string): void {
  const value = text.trim();
  if (value === "") throw new Error("the text of a segment cannot be empty");
  const row = selectRows(
    db,
    z.object({ text: z.string().nullable() }),
    "select text from segment where id = ?",
    [segmentId],
  )[0];
  if (row === undefined) throw new Error(`no segment ${String(segmentId)}`);
  if (row.text === value) throw new Error("the text is the same: nothing to change");
  db.prepare("update segment set text = ? where id = ?").run(value, segmentId);
}

// ---- Error rate of the sample

export interface ErrorRate extends RunErrorRate {
  readonly runId: number;
}

/** Share of wrong places (fixed + unreadable) in the sample of run `runId`, to 0.1 %. */
export function errorRate(db: DatabaseSync, runId: number): ErrorRate {
  const rows = selectRows(
    db,
    z.object({ status: z.string() }),
    "select status from sample where run_id = ?",
    [runId],
  );
  if (rows.length === 0) throw new Error("the sample is not built yet");
  const errors = rows.filter((row) => reviewTone(row.status) === "error").length;
  return {
    runId,
    size: rows.length,
    errors,
    percent: Math.round((errors / rows.length) * 1000) / 10,
  };
}

/**
 * Makes every open place of the sample of run `runId` «correct», counts the rate and writes it
 * into the run in the bank, all in one transaction. Other runs are not touched.
 */
export function recordErrorRate(db: DatabaseSync, runId: number): ErrorRate {
  return inTransaction(db, () => {
    for (const item of listItems(db, "sample", runId, { status: "open" })) {
      writeStatus(db, { set: "sample", id: item.id }, "confirmed", null);
    }
    const rate = errorRate(db, runId);
    writeRunErrorRate(db, rate.runId, rate);
    return rate;
  });
}

/** The rate last written for run `runId`, if its sample is built and there is one. */
export function recordedErrorRate(db: DatabaseSync, runId: number): RunErrorRate | null {
  try {
    errorRate(db, runId);
  } catch {
    return null;
  }
  return readRunErrorRate(db, runId);
}
