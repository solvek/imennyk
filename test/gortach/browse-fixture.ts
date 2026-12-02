// A fictional case with markup for Gortach's browsing: invented people and scans, nothing real.
// Scan `n_1` (600 × 800) has a model layout of three lines and a reading layout made from it: a
// baptism on lines 1–2 and a death on line 3. Scan `n_2` is a confession page read without
// markup and without boxes (no layout at all), its address is not http. Scan `n_3` has only an
// address.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { selectRows } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { modelLines } from "../../src/indexing/reading-segments.ts";
import { startRun } from "../../src/indexing/run.ts";
import { writeModelLayout } from "../../src/markup/bank.ts";

const MD5 = "0123456789abcdef0123456789abcdef";
const AT = "2026-11-30T10:00:00Z";

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function id(db: DatabaseSync, sql: string, params: (string | number)[] = []): number {
  const row = selectRows(db, z.object({ id: z.number() }), sql, params)[0];
  if (row === undefined) throw new Error(`nothing for ${sql}`);
  return row.id;
}

export interface MarkupCase {
  readonly scans: { readonly n1: number; readonly n2: number; readonly n3: number };
  readonly run: number;
  /** Model lines of `n_1`, in order. */
  readonly modelLines: readonly number[];
  readonly persons: {
    readonly child: number;
    readonly father: number;
    readonly mother: number;
    readonly godfather: number;
    readonly dead: number;
    readonly head: number;
    readonly wife: number;
    readonly son: number;
  };
  readonly events: { readonly baptism: number; readonly death: number; readonly household: number };
  readonly place: number;
}

/** Fills an empty bank (v19) with the fictional case. */
export function fillMarkupCase(db: DatabaseSync, surname = "Ковальчук"): MarkupCase {
  const insertScan = db.prepare(
    "insert into scan (name, url, width, height) values (?, ?, 600, 800)",
  );
  insertScan.run("n_1", "https://example.org/n_1.jpg");
  insertScan.run("n_2", "local copy");
  insertScan.run("n_3", "https://example.org/n_3.jpg");
  const n1 = id(db, "select id from scan where name = 'n_1'");
  writeModelLayout(db, {
    scanId: n1,
    md5: MD5,
    width: 600,
    height: 800,
    createdAt: AT,
    result: {
      tool: "fictional-seg 1",
      segments: [0.25, 0.5, 0.75].map((y, i) => ({
        key: `s${String(i + 1)}`,
        kind: "line" as const,
        parentKey: null,
        ord: i + 1,
        polygon: rect(0.1, y, 0.9, y + 0.04),
      })),
    },
  });
  const lines = modelLines(db, "n_1");
  const [a, b, c] = lines.map((line) => line.id);
  const first = lines[0];
  if (a === undefined || b === undefined || c === undefined || first === undefined)
    throw new Error("no model lines");
  const run = startRun(db, { startedAt: "2026-12-01T09:00:00Z", model: "fictional-model" });
  ingestReading(db, run, {
    scan: "n_1",
    year: 1862,
    places: [{ key: "v", name: "Хворостів", type: "settlement" }],
    lines: [
      { key: "a", segment: a, text: `Родилась Марія дочь Івана ${surname}` },
      { key: "b", segment: b, text: "Восприемник Гнат Коваль" },
      { key: "c", segment: c, text: `умеръ Степанъ ${surname}` },
    ],
    events: [
      {
        key: "e1",
        type: "baptism",
        date: "1862-03-04",
        number: "14",
        place: "v",
        lines: ["a", "b"],
        members: [
          { key: "child", main: true, gender: "female", given: "Марія", line: "a" },
          {
            key: "father",
            gender: "male",
            given: "Іван",
            surname,
            line: "a",
            surname_box: { x: 400, y: first.y + 2, w: 120, h: Math.max(1, first.h - 4) },
          },
          { key: "mother", gender: "female", given: "Ганна", line: "a" },
          { key: "godfather", gender: "male", given: "Гнат", surname: "Коваль", line: "b" },
        ],
        ties: [
          { person: "child", other: "father", type: "child" },
          { person: "child", other: "mother", type: "child" },
          { person: "godfather", other: "child", type: "godparent" },
        ],
      },
      {
        key: "e2",
        type: "death",
        date: "1862-05-01",
        lines: ["c"],
        members: [{ key: "dead", main: true, gender: "male", given: "Степанъ", surname }],
      },
    ],
    doubts: [{ element: "surname", person: "father", read: surname, variants: "Ковальчик" }],
  });
  const run2 = run;
  ingestReading(db, run2, {
    scan: "n_2",
    year: 1870,
    places: [{ key: "v", name: "Селець", type: "settlement" }],
    households: [
      {
        key: "h1",
        number: "7",
        place: "v",
        members: [
          { key: "t", head: true, gender: "male", given: "Тарас", surname: "Петренко", age: 40 },
          { key: "w", gender: "female", given: "Соломонія", surname: "Петренко", age: 35 },
          { key: "s", gender: "male", given: "Петро", surname: "Петренко", age: 10 },
        ],
        ties: [
          { person: "w", other: "t", type: "spouse" },
          { person: "s", other: "t", type: "child" },
        ],
      },
    ],
  });
  const person = (given: string): number =>
    id(db, "select id from person where given = ?", [given]);
  const event = (type: string): number => id(db, "select id from event where type = ?", [type]);
  return {
    scans: {
      n1,
      n2: id(db, "select id from scan where name = 'n_2'"),
      n3: id(db, "select id from scan where name = 'n_3'"),
    },
    run,
    modelLines: [a, b, c],
    persons: {
      child: person("Марія"),
      father: person("Іван"),
      mother: person("Ганна"),
      godfather: person("Гнат"),
      dead: person("Степанъ"),
      head: person("Тарас"),
      wife: person("Соломонія"),
      son: person("Петро"),
    },
    events: { baptism: event("baptism"), death: event("death"), household: event("confession") },
    place: id(db, "select id from place where name = 'Хворостів'"),
  };
}

export interface TwoReadings {
  readonly scan: number;
  /** The person read by the first run (record on lines 1–2) and by the second (line 3). */
  readonly first: number;
  readonly second: number;
  /** The line of the first reading with text. */
  readonly firstLine: number;
}

/**
 * Scan `n_4`: a model layout of three lines read by two runs, as a case read in parts — the first
 * run reads a birth on lines 1–2 (reading layout 2), the second a death on line 3 (layout 3).
 */
export function readTwice(db: DatabaseSync): TwoReadings {
  db.prepare("insert into scan (name, url, width, height) values ('n_4', 'local', 600, 800)").run();
  const scan = id(db, "select id from scan where name = 'n_4'");
  writeModelLayout(db, {
    scanId: scan,
    md5: MD5,
    width: 600,
    height: 800,
    createdAt: AT,
    result: {
      tool: "fictional-seg 1",
      segments: [0.25, 0.5, 0.75].map((y, i) => ({
        key: `s${String(i + 1)}`,
        kind: "line" as const,
        parentKey: null,
        ord: i + 1,
        polygon: rect(0.1, y, 0.9, y + 0.04),
      })),
    },
  });
  const [a, b, c] = modelLines(db, "n_4").map((line) => line.id);
  if (a === undefined || b === undefined || c === undefined) throw new Error("no model lines");
  const first = startRun(db, { startedAt: "2026-12-02T09:00:00Z", model: "fictional-model" });
  ingestReading(db, first, {
    scan: "n_4",
    year: 1874,
    lines: [
      { key: "a", segment: a, text: "Родился Олекса сынъ Дениса Вигаданого" },
      { key: "b", segment: b, text: "Восприемница Ксенія Вигадана" },
    ],
    events: [
      {
        key: "e1",
        type: "birth",
        date: "1874",
        lines: ["a", "b"],
        members: [
          { key: "child", main: true, gender: "male", given: "Олекса", line: "a" },
          { key: "godmother", gender: "female", given: "Ксенія", surname: "Вигадана", line: "b" },
        ],
        ties: [{ person: "godmother", other: "child", type: "godparent" }],
      },
    ],
  });
  const second = startRun(db, { startedAt: "2026-12-02T10:00:00Z", model: "fictional-model" });
  ingestReading(db, second, {
    scan: "n_4",
    year: 1874,
    lines: [{ key: "c", segment: c, text: "умеръ Тимофій Вигаданий" }],
    events: [
      {
        key: "e2",
        type: "death",
        lines: ["c"],
        members: [{ key: "dead", main: true, gender: "male", given: "Тимофій" }],
      },
    ],
  });
  return {
    scan,
    first: id(db, "select id from person where given = 'Олекса'"),
    second: id(db, "select id from person where given = 'Тимофій'"),
    firstLine: id(
      db,
      "select id from segment where text = 'Родился Олекса сынъ Дениса Вигаданого'",
    ),
  };
}
