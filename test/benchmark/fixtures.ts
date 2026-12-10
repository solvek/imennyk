// Fictional banks for the benchmark tests: a reference with markup and a run read on a case made
// from it. The people are invented. Scan p1: a birth with godfather and priest, and twins whose
// parents the reference writes once; scan p2: a marriage with a witness.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { modelLines } from "../../src/indexing/reading-segments.ts";
import { writeModelLayout } from "../../src/markup/bank.ts";

export const MD5 = "0123456789abcdef0123456789abcdef";
const AT = "2026-12-10T10:00:00Z";
const LINES = 6;

export interface FMember {
  key: string;
  main?: boolean;
  gender?: "male" | "female";
  given?: string;
  patronymic?: string;
  surname?: string;
  age?: number;
}
export interface FTie {
  person: string;
  other: string;
  type: string;
}
export interface FRecord {
  key: string;
  type: "birth" | "marriage";
  number: string;
  /** Indexes of the model lines of the scan (0-based). */
  lines: number[];
  members: FMember[];
  ties: FTie[];
}
export interface FDoubt {
  element: string;
  person: string;
}
export interface FScan {
  scan: string;
  year: number;
  records: FRecord[];
  doubts: FDoubt[];
}

/** The reference as read; the twins' parents are merged after ingest (`mergeTwins`). */
export function referenceScans(): FScan[] {
  return [
    {
      scan: "p1",
      year: 1864,
      doubts: [],
      records: [
        {
          key: "b1",
          type: "birth",
          number: "1",
          lines: [0, 1],
          members: [
            { key: "c", main: true, gender: "male", given: "Іванъ", surname: "Вигаданий" },
            {
              key: "f",
              gender: "male",
              given: "Петръ",
              patronymic: "Степановъ",
              surname: "Вигаданий",
              age: 30,
            },
            { key: "m", gender: "female", given: "Марія", patronymic: "Иванова" },
            { key: "g", gender: "male", given: "Онисимъ", surname: "Хрестний" },
            { key: "o", gender: "male", given: "Сидоръ", surname: "Попенко" },
          ],
          ties: [
            { person: "c", other: "f", type: "child" },
            { person: "c", other: "m", type: "child" },
            { person: "f", other: "m", type: "spouse" },
            { person: "c", other: "g", type: "godparent" },
            { person: "c", other: "o", type: "officiant" },
          ],
        },
        twin("b2", "2", 2, "Софія"),
        twin("b3", "3", 3, "Вѣра"),
      ],
    },
    {
      scan: "p2",
      year: 1864,
      doubts: [],
      records: [
        {
          key: "w1",
          type: "marriage",
          number: "1",
          lines: [0, 1, 2],
          members: [
            { key: "h", main: true, gender: "male", given: "Ѳеодоръ", surname: "Придуманъ" },
            { key: "w", gender: "female", given: "Ксенія", surname: "Небувалецъ" },
            { key: "x", gender: "male", given: "Яковъ", surname: "Свідченко" },
          ],
          ties: [
            { person: "h", other: "w", type: "spouse" },
            { person: "h", other: "x", type: "witness" },
          ],
        },
      ],
    },
  ];
}

function twin(key: string, number: string, line: number, given: string): FRecord {
  return {
    key,
    type: "birth",
    number,
    lines: [line],
    members: [
      { key: "c", main: true, gender: "female", given },
      {
        key: "f",
        gender: "male",
        given: "Семенъ",
        patronymic: "Михайловъ",
        surname: "Вигадчукъ",
      },
      { key: "m", gender: "female", given: "Ѳеодосія", patronymic: "Иванова" },
    ],
    ties: [
      { person: "c", other: "f", type: "child" },
      { person: "c", other: "m", type: "child" },
      { person: "f", other: "m", type: "spouse" },
    ],
  };
}

/** The reading JSON of a scan on the model lines `ids`. */
export function readingOf(scan: FScan, ids: readonly number[]): unknown {
  const used = [...new Set(scan.records.flatMap((r) => r.lines))].toSorted((a, b) => a - b);
  return {
    scan: scan.scan,
    year: scan.year,
    lines: used.map((i) => ({ key: `l${String(i)}`, segment: ids[i] })),
    events: scan.records.map((r) => ({
      key: r.key,
      type: r.type,
      number: r.number,
      lines: r.lines.map((i) => `l${String(i)}`),
      members: r.members.map((m) => ({
        ...m,
        key: `${r.key}.${m.key}`,
        line: `l${String(r.lines[0] ?? 0)}`,
      })),
      ties: r.ties.map((t) => ({
        person: `${r.key}.${t.person}`,
        other: `${r.key}.${t.other}`,
        type: t.type,
      })),
    })),
    doubts: scan.doubts.map((d) => ({ element: d.element, person: d.person, read: "x" })),
  };
}

const rect = (y: number) => [
  { x: 0.1, y },
  { x: 0.9, y },
  { x: 0.9, y: y + 0.05 },
  { x: 0.1, y: y + 0.05 },
];

/** A bank with scans p1 and p2 and a model layout of six lines on each. */
export function emptyBank(path = ":memory:"): DatabaseSync {
  const db = openCaseDb(path);
  for (const name of ["p1", "p2"]) {
    db.prepare(
      "insert into scan (name, url, width, height, md5) values (?, 'https://example.org/scan', 600, 800, ?)",
    ).run(name, MD5);
    const id = scanId(db, name);
    writeModelLayout(db, {
      scanId: id,
      md5: MD5,
      width: 600,
      height: 800,
      createdAt: AT,
      result: {
        tool: "test-seg 1",
        segments: Array.from({ length: LINES }, (_, i) => ({
          key: `s${String(i)}`,
          kind: "line" as const,
          parentKey: null,
          ord: i + 1,
          polygon: rect(0.1 + i * 0.12),
        })),
      },
    });
  }
  db.prepare(
    "insert into repository (id, type, name) values (7, 'archive', 'Вигаданий архів')",
  ).run();
  db.prepare(
    "insert into source (id, repo_id, type, title) values (70, 7, 'register', 'Вигадана книга')",
  ).run();
  db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('source', 70, 70)").run();
  return db;
}

function scanId(db: DatabaseSync, name: string): number {
  const id = selectRows(db, z.object({ id: z.number() }), "select id from scan where name = ?", [
    name,
  ])[0]?.id;
  if (id === undefined) throw new Error(`no scan ${name}`);
  return id;
}

/** Writes the scans as one run of `db`; returns the run id. */
export function readInto(db: DatabaseSync, scans: readonly FScan[], model = "test-model"): number {
  const run = Number(
    db.prepare("insert into run (started_at, model) values ('2026-12-10T11:00:00Z', ?)").run(model)
      .lastInsertRowid,
  );
  for (const scan of scans) {
    const ids = modelLines(db, scan.scan).map((l) => l.id);
    ingestReading(db, run, readingOf(scan, ids));
  }
  return run;
}

const idRow = z.object({ id: z.number() });

/** The reference way of the twins: the parents of the second written once, as in the first. */
export function mergeTwins(db: DatabaseSync): void {
  const person = (event: string, given: string): number => {
    const id = selectRows(
      db,
      idRow,
      `select p.id from person p join event e on e.id = p.event_id
        where e.number = ? and e.type = 'birth' and p.given = ?`,
      [event, given],
    )[0]?.id;
    if (id === undefined) throw new Error(`no ${given} in №${event}`);
    return id;
  };
  const f1 = person("2", "Семенъ");
  const m1 = person("2", "Ѳеодосія");
  const f2 = person("3", "Семенъ");
  const m2 = person("3", "Ѳеодосія");
  db.prepare("update tie set other_id = ? where other_id = ? and type = 'child'").run(f1, f2);
  db.prepare("update tie set other_id = ? where other_id = ? and type = 'child'").run(m1, m2);
  db.prepare("delete from tie where person_id in (?, ?) or other_id in (?, ?)").run(f2, m2, f2, m2);
  for (const table of ["name_mention", "attribute", "doubt"]) {
    db.prepare(`delete from ${table} where person_id in (?, ?)`).run(f2, m2);
  }
  db.prepare("delete from person where id in (?, ?)").run(f2, m2);
}

/** The reference bank: read, then the twins' parents merged. */
export function referenceBank(path = ":memory:"): DatabaseSync {
  const db = emptyBank(path);
  readInto(db, referenceScans(), "reference");
  mergeTwins(db);
  return db;
}

/** A deep copy of the reference scans to put errors into. */
export function scansCopy(): FScan[] {
  return structuredClone(referenceScans());
}

/** The member `key` of record `record` of scan `scan`. */
export function member(scans: FScan[], scan: string, record: string, key: string): FMember {
  const found = scans
    .find((s) => s.scan === scan)
    ?.records.find((r) => r.key === record)
    ?.members.find((m) => m.key === key);
  if (found === undefined) throw new Error(`no member ${scan}/${record}/${key}`);
  return found;
}
