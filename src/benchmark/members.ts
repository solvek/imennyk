// The records of a bank as the benchmark sees them: for every event with a main person, its
// members, which of them are scored, where the record is on the scan and which name parts a doubt
// of the run touches. A member is a person of the record (`person.event_id`) or a person a tie of
// the record names, so a person written once for two records (the parents of twins) is a member of
// both. Godparents, witnesses and clergy are not scored (owner, 2026-12-10).
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { selectRows } from "../indexing/db.ts";
import { isNameField, type NameField } from "./names.ts";

/** Ties whose persons are not scored when they have no other tie in the record. */
export const UNSCORED_TIES: readonly string[] = ["godparent", "witness", "officiant"];

/** A frame on the scan in fractions of its size. */
export interface Frame {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Member {
  readonly personId: number;
  readonly given: string | null;
  readonly patronymic: string | null;
  readonly surname: string | null;
  readonly gender: string | null;
  readonly main: boolean;
  /** The name parts the run doubts. */
  readonly doubted: ReadonlySet<NameField>;
}

export interface BankRecord {
  readonly eventId: number;
  readonly scan: string;
  readonly type: string;
  readonly number: string | null;
  /** The frame of the record: its segment, else the frames of its members' lines together. */
  readonly frame: Frame | undefined;
  /** The scored members, the main person first. */
  readonly members: readonly Member[];
}

const runRow = z.object({ id: z.number(), model: z.string(), started_at: z.string() });
export type RunRow = z.infer<typeof runRow>;

/** The run of the bank: the one asked for, else the latest. */
export function benchmarkRun(db: DatabaseSync, runId?: number): RunRow {
  const rows = selectRows(
    db,
    runRow,
    runId === undefined
      ? "select id, model, started_at from run order by id desc limit 1"
      : "select id, model, started_at from run where id = ?",
    runId === undefined ? [] : [runId],
  );
  const run = rows[0];
  if (run === undefined)
    throw new Error(runId === undefined ? "the bank has no run" : `no run ${String(runId)}`);
  return run;
}

const eventRow = z.object({
  id: z.number(),
  scan: z.string(),
  type: z.string(),
  number: z.string().nullable(),
  main: z.number(),
  x0: z.number().nullable(),
  y0: z.number().nullable(),
  x1: z.number().nullable(),
  y1: z.number().nullable(),
});
const personRow = z.object({
  id: z.number(),
  event_id: z.number().nullable(),
  given: z.string().nullable(),
  patronymic: z.string().nullable(),
  surname: z.string().nullable(),
  gender: z.string().nullable(),
  x0: z.number().nullable(),
  y0: z.number().nullable(),
  x1: z.number().nullable(),
  y1: z.number().nullable(),
});
const tieRow = z.object({
  event_id: z.number(),
  person_id: z.number(),
  other_id: z.number(),
  type: z.string(),
});
const doubtRow = z.object({ person_id: z.number(), element: z.string() });

function frameOf(row: {
  x0: number | null;
  y0: number | null;
  x1: number | null;
  y1: number | null;
}): Frame | undefined {
  const { x0, y0, x1, y1 } = row;
  return x0 === null || y0 === null || x1 === null || y1 === null ? undefined : { x0, y0, x1, y1 };
}

function union(frames: readonly Frame[]): Frame | undefined {
  if (frames.length === 0) return undefined;
  return {
    x0: Math.min(...frames.map((f) => f.x0)),
    y0: Math.min(...frames.map((f) => f.y0)),
    x1: Math.max(...frames.map((f) => f.x1)),
    y1: Math.max(...frames.map((f) => f.y1)),
  };
}

/** The records of run `runId`, in the order of their events. */
export function bankRecords(db: DatabaseSync, runId: number): BankRecord[] {
  const events = selectRows(
    db,
    eventRow,
    `select e.id, s.name as scan, e.type, e.number, e.main_person_id as main,
            g.x0, g.y0, g.x1, g.y1
       from event e join scan s on s.id = e.scan_id left join segment g on g.id = e.segment_id
      where e.run_id = ? and e.main_person_id is not null order by e.id`,
    [runId],
  );
  const persons = new Map(
    selectRows(
      db,
      personRow,
      `select p.id, p.event_id, p.given, p.patronymic, p.surname, p.gender, g.x0, g.y0, g.x1, g.y1
         from person p left join segment g on g.id = p.segment_id where p.run_id = ?`,
      [runId],
    ).map((p) => [p.id, p]),
  );
  const ties = selectRows(
    db,
    tieRow,
    "select event_id, person_id, other_id, type from tie where run_id = ? and event_id is not null",
    [runId],
  );
  const doubts = new Map<number, Set<NameField>>();
  for (const d of selectRows(
    db,
    doubtRow,
    "select person_id, element from doubt where run_id = ? and person_id is not null",
    [runId],
  )) {
    const element = d.element;
    if (!isNameField(element)) continue;
    const set = doubts.get(d.person_id) ?? new Set<NameField>();
    set.add(element);
    doubts.set(d.person_id, set);
  }

  return events.map((event) => {
    const own = ties.filter((t) => t.event_id === event.id);
    const ids = new Set<number>([event.main]);
    for (const p of persons.values()) if (p.event_id === event.id) ids.add(p.id);
    for (const t of own) {
      ids.add(t.person_id);
      ids.add(t.other_id);
    }
    const typesOf = (id: number): string[] =>
      own.filter((t) => t.person_id === id || t.other_id === id).map((t) => t.type);
    const scored = [...ids].filter((id) => {
      if (id === event.main) return true;
      const types = typesOf(id);
      return types.length === 0 || types.some((type) => !UNSCORED_TIES.includes(type));
    });
    const members = scored
      .toSorted((a, b) => Number(b === event.main) - Number(a === event.main) || a - b)
      .flatMap((id): Member[] => {
        const p = persons.get(id);
        if (p === undefined) return [];
        return [
          {
            personId: id,
            given: p.given,
            patronymic: p.patronymic,
            surname: p.surname,
            gender: p.gender,
            main: id === event.main,
            doubted: doubts.get(id) ?? new Set(),
          },
        ];
      });
    const lineFrames = [...ids].flatMap((id) => {
      const p = persons.get(id);
      const frame = p === undefined ? undefined : frameOf(p);
      return frame === undefined || p?.event_id !== event.id ? [] : [frame];
    });
    return {
      eventId: event.id,
      scan: event.scan,
      type: event.type,
      number: event.number,
      frame: frameOf(event) ?? union(lineFrames),
      members,
    };
  });
}
