// Review of a case by a human: doubts are the review items, with one set of states; the error rate
// of a run is counted from the persons a reviewer checked and, among them, those a reviewer corrected.
import { readdirSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { inTransaction, selectRows } from "./db.ts";
import { REVIEW_STATUSES } from "./enums.ts";
import { framePixels } from "./markup.ts";
import { namePart } from "./reading.ts";
import { writeRunErrorRate, type RunErrorRate } from "./run.ts";
import { markCorrected, markVerified } from "./verification.ts";

/** The kind of a review item: only doubts are left (the fixed sample is gone, migration 0021). */
export type ReviewSet = "doubt";

/** Address of one item: `doubt.id`. */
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
  /** What the agent read. */
  readonly readText: string | null;
  readonly variants: string | null;
  readonly agentNote: string | null;
  readonly status: ReviewStatus;
  readonly note: string | null;
  /** The name part now in the database, when the item can be fixed by typing a value. */
  readonly currentValue: string | null;
  readonly editable: boolean;
}

const personRunRow = z.object({ run_id: z.number() });

export interface ItemFilter {
  readonly element?: string;
  readonly status?: string;
  /** Items of one scan only. */
  readonly scanId?: number;
}

const itemRow = z.object({
  id: z.number(),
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
  select d.id, s.name as scan, s.id as scan_id, d.segment_id, s.url, s.width, s.height, g.x0, g.y0, g.x1, g.y1,
         d.person_id, d.run_id, d.element, d.read_text, d.variants, d.note as agent_note,
         d.status, d.resolution as note,
         case d.element when 'given' then p.given when 'patronymic' then p.patronymic
                        when 'surname' then p.surname end as current_value
    from doubt d
    join scan s on s.id = d.scan_id
    left join segment g on g.id = d.segment_id
    left join person p on p.id = d.person_id`;

function toStatus(value: string): ReviewStatus {
  const status = REVIEW_STATUSES.find((candidate) => candidate === value);
  if (status === undefined) throw new Error(`unknown review status «${value}»`);
  return status;
}

function toItem(set: ReviewSet, row: z.infer<typeof itemRow>): ReviewItem {
  const editable = row.person_id !== null && isNameColumn(row.element);
  return {
    set,
    id: row.id,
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
 * Items of a set that belong to run `runId`, open ones first, then in the order they were found;
 * `filter` narrows by element and by state.
 */
export function listItems(
  db: DatabaseSync,
  set: ReviewSet,
  runId: number,
  filter: ItemFilter = {},
): ReviewItem[] {
  const params: (string | number)[] = [runId];
  const where: string[] = ["d.run_id = ?"];
  if (filter.element !== undefined) {
    where.push("d.element = ?");
    params.push(filter.element);
  }
  if (filter.status !== undefined) {
    where.push("d.status = ?");
    params.push(filter.status);
  }
  if (filter.scanId !== undefined) {
    where.push("s.id = ?");
    params.push(filter.scanId);
  }
  const sql = `${DOUBT_SQL}
    where ${where.join(" and ")}
    order by (d.status <> 'open'), d.id`;
  return selectRows(db, itemRow, sql, params).map((row) => toItem(set, row));
}

function getItem(db: DatabaseSync, ref: ItemRef): { item: ReviewItem; runId: number } {
  const row = selectRows(db, itemRow, `${DOUBT_SQL} where d.id = ?`, [ref.id])[0];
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

/** How much of the doubts of run `runId` has been reviewed. */
export function progress(db: DatabaseSync, runId: number): Progress {
  const byElement = selectRows(
    db,
    progressRow,
    `select element, count(*) as total, coalesce(sum(status <> 'open'), 0) as reviewed
       from doubt where run_id = ? group by element order by element`,
    [runId],
  );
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

/** Writes state and note. */
function writeStatus(
  db: DatabaseSync,
  ref: ItemRef,
  status: ReviewStatus,
  note: string | null,
): void {
  db.prepare("update doubt set status = ?, resolution = ? where id = ?").run(status, note, ref.id);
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
    writeStatus(db, ref, "open", null);
  });
}

const itemIdRow = z.object({ id: z.number() });

/** The doubts about a person in a given state. */
function personItems(db: DatabaseSync, personId: number, status: ReviewStatus): ItemRef[] {
  return selectRows(
    db,
    itemIdRow,
    "select id from doubt where person_id = ? and status = ? order by id",
    [personId, status],
  ).map((row) => ({ set: "doubt" as const, id: row.id }));
}

/**
 * A reviewer checks a person, or takes the check away, in one transaction. Checking says that all
 * read of her is right: the mark is set at `at` and her open doubts become «confirmed». Taking it
 * away drops the mark and opens again the doubts it confirmed (those in the state «confirmed»);
 * fixed or unreadable ones stay as they are, and so does the mark «corrected». The error rate of
 * her run is counted again. Returns the items changed.
 */
export function checkPerson(
  db: DatabaseSync,
  personId: number,
  on: boolean,
  at: string,
): ItemRef[] {
  return inTransaction(db, () => {
    const person = selectRows(db, personRunRow, "select run_id from person where id = ?", [
      personId,
    ])[0];
    if (person === undefined) throw new Error(`no person ${String(personId)}`);
    let changed: ItemRef[];
    if (on) {
      markVerified(db, "person", personId, at);
      changed = personItems(db, personId, "open");
      for (const ref of changed) writeStatus(db, ref, "confirmed", null);
    } else {
      db.prepare("delete from verification where kind = 'person' and entity_id = ?").run(personId);
      changed = personItems(db, personId, "confirmed");
      for (const ref of changed) writeStatus(db, ref, "open", null);
    }
    refreshRunErrorRate(db, person.run_id);
    return changed;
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

/** One part of the name of a person to set; `item` is the doubt it answers. */
export interface NameChange {
  readonly part: NameColumn;
  readonly value: string;
  readonly item?: ItemRef | undefined;
}

/**
 * Sets parts of the name of a person by a reviewer: the person and every mention of that part in
 * the same run change together; a part that answers an item makes the item «fixed»; the person is
 * marked «checked by a human» and «corrected by a human» at `at`, and the error rate of her run is
 * counted again. One transaction: a value the reading would refuse, or an item of another person
 * or part, changes nothing.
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
    if (
      !found.item.editable ||
      found.item.personId !== personId ||
      found.item.element !== change.part
    ) {
      throw new Error("only the given name, patronymic and surname can be fixed by a value");
    }
    return { ...change, value, found };
  });
  inTransaction(db, () => {
    for (const change of planned) {
      const runId = change.found?.runId ?? person.run_id;
      db.prepare(`update person set ${change.part} = ? where id = ?`).run(change.value, personId);
      db.prepare(
        "update name_mention set text = ? where person_id = ? and kind = ? and run_id = ?",
      ).run(change.value, personId, change.part, runId);
      if (change.item !== undefined) writeStatus(db, change.item, "fixed", cleanNote(note));
    }
    markVerified(db, "person", personId, at);
    if (planned.length > 0) markCorrected(db, "person", personId, at);
    refreshRunErrorRate(db, person.run_id);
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
  const column = item.element;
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

// ---- Error rate of a run

export interface ErrorRate extends RunErrorRate {
  readonly runId: number;
}

const rateRow = z.object({ size: z.number(), errors: z.number() });

/**
 * The error rate of run `runId` by the review: of its persons a human checked, the share a human
 * corrected, to 0.1 %; null while none is checked.
 */
export function errorRate(db: DatabaseSync, runId: number): ErrorRate | null {
  const row = selectRows(
    db,
    rateRow,
    `select count(*) as size, count(c.entity_id) as errors
       from person p
       join verification v on v.kind = 'person' and v.entity_id = p.id
       left join correction c on c.kind = 'person' and c.entity_id = p.id
      where p.run_id = ?`,
    [runId],
  )[0];
  if (row === undefined || row.size === 0) return null;
  return {
    runId,
    size: row.size,
    errors: row.errors,
    percent: Math.round((row.errors / row.size) * 1000) / 10,
  };
}

/**
 * Counts the error rate of run `runId` again and writes it into the run (cleared while nobody is
 * checked). One statement each: it joins the transaction of the caller. Other runs are not touched.
 */
export function refreshRunErrorRate(db: DatabaseSync, runId: number): ErrorRate | null {
  const rate = errorRate(db, runId);
  writeRunErrorRate(db, runId, rate);
  return rate;
}
