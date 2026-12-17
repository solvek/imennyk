// One scan of the compact notation into a run of the bank: the counters, the household, the place
// and the section the run stopped at are taken from the bank, so `indexing compact` and the
// acceptance of a batch read every file the same way.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { BaseDictionary } from "../dictionary/base.ts";
import { type CompactSummary, type CompactTail, compactToReading } from "./compact.ts";
import { selectRows } from "./db.ts";
import { type DerivedNames, deriveNames } from "./derive-names.ts";
import { type IngestResult, ingestReading } from "./ingest.ts";
import { modelLines } from "./reading-segments.ts";

/** The last serial numbers of men and women the run has written. */
export function runCounters(db: DatabaseSync, runId: number): { m: number; f: number } {
  const counter = (gender: string): number =>
    selectRows(
      db,
      z.object({ n: z.number() }),
      `select coalesce(max(cast(a.value as integer)), 0) as n from attribute a
         join person p on p.id = a.person_id
        where a.type = 'serial' and p.run_id = ? and p.gender = ?`,
      [runId, gender],
    )[0]?.n ?? 0;
  return { m: counter("male"), f: counter("female") };
}

/**
 * The last household the run has written (a continuation writes no household of its own, so this
 * is the one it continues), with its place and section; undefined for a run without one.
 */
export function runTail(db: DatabaseSync, runId: number): CompactTail | undefined {
  const event = selectRows(
    db,
    z.object({
      id: z.number(),
      key: z.string(),
      scan: z.string(),
      head: z.number(),
      place: z.string().nullable(),
      type: z.string().nullable(),
    }),
    `select e.id, e.key, s.name as scan, e.main_person_id as head, p.name as place, p.type
       from event e join scan s on s.id = e.scan_id left join place p on p.id = e.place_id
      where e.run_id = ? and e.type = 'confession' and e.main_person_id is not null
        and e.key is not null
      order by e.id desc limit 1`,
    [runId],
  )[0];
  if (event === undefined) return undefined;
  const spouse =
    selectRows(
      db,
      z.object({ n: z.number() }),
      "select count(*) as n from tie where event_id = ? and other_id = ? and type = 'spouse'",
      [event.id, event.head],
    )[0]?.n ?? 0;
  const section = selectRows(
    db,
    z.object({ value: z.string() }),
    "select value from attribute where event_id = ? and type = 'status' order by id desc limit 1",
    [event.id],
  )[0]?.value;
  return {
    scan: event.scan,
    household: event.key,
    spouse: spouse > 0,
    ...(event.place === null
      ? {}
      : { place: { name: event.place, ...(event.type === null ? {} : { type: event.type }) } }),
    ...(section === undefined ? {} : { section }),
  };
}

export interface CompactIntoRun {
  readonly summary: CompactSummary;
  readonly result: IngestResult;
  /** The name parts the register does not write, derived from the households of the run. */
  readonly derived: DerivedNames;
}

/**
 * Reads one file of the compact notation and writes it into the run: the counters continue from
 * the last serial numbers of the run, `-` continues its last household, place and section, and
 * the rows of a scan marked up by the model go onto its lines. Then the empty surnames and
 * patronymics of the run are derived from its households (`deriveNames`), so a household continued
 * on this scan gets them too.
 */
export function compactIntoRun(
  db: DatabaseSync,
  runId: number,
  text: string,
  options: { readonly base?: BaseDictionary } = {},
): CompactIntoRun {
  const previous = runTail(db, runId);
  const { reading, summary } = compactToReading(text, {
    start: runCounters(db, runId),
    ...(previous === undefined ? {} : { previous }),
    markup: (scan) => modelLines(db, scan),
  });
  const result = ingestReading(
    db,
    runId,
    reading,
    options.base === undefined ? {} : { base: options.base },
  );
  return { summary, result, derived: deriveNames(db, runId) };
}
