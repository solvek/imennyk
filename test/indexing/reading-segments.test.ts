// The reading with markup: lines of the model's layout named by id, records of lines, words of
// boxes, one new layout `reading`; what is refused; and the reading without markup as before.
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { modelLines } from "../../src/indexing/reading-segments.ts";
import { writeModelLayout } from "../../src/markup/bank.ts";
import { createBllaSegmenter } from "../../src/markup/blla.ts";
import { FINGERPRINT, fakeNet, fakePage } from "../markup/fixtures.ts";

const MD5 = "0123456789abcdef0123456789abcdef";
const AT = "2026-11-30T10:00:00Z";

function bank(): { db: DatabaseSync; run: number } {
  const db = openCaseDb(":memory:");
  for (const name of ["p1", "p2"]) {
    db.prepare("insert into scan (name, url, width, height) values (?, 'u', 600, 800)").run(name);
  }
  const run = Number(
    db.prepare("insert into run (started_at, model) values ('2026-12-01T09:00:00Z', 'm')").run()
      .lastInsertRowid,
  );
  return { db, run };
}

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** A model layout of `scan` with three lines: px 60–540 × 200–232, 400–432, 600–632. */
function modelLayout(db: DatabaseSync, scan: string): number[] {
  const scanId = selectRows(
    db,
    z.object({ id: z.number() }),
    "select id from scan where name = ?",
    [scan],
  )[0]?.id;
  if (scanId === undefined) throw new Error("no scan");
  writeModelLayout(db, {
    scanId,
    md5: MD5,
    width: 600,
    height: 800,
    createdAt: AT,
    result: {
      tool: "test-seg 1",
      segments: [0.25, 0.5, 0.75].map((y, i) => ({
        key: `s${String(i + 1)}`,
        kind: "line" as const,
        parentKey: null,
        ord: i + 1,
        polygon: rect(0.1, y, 0.9, y + 0.04),
      })),
    },
  });
  return modelLines(db, scan).map((line) => line.id);
}

const segmentRow = z.object({
  id: z.number(),
  layout_id: z.number(),
  kind: z.string(),
  parent_id: z.number().nullable(),
  ord: z.number(),
  polygon: z.string().nullable(),
  x0: z.number().nullable(),
  y0: z.number().nullable(),
  x1: z.number().nullable(),
  y1: z.number().nullable(),
  text: z.string().nullable(),
  run_id: z.number().nullable(),
});
type SegmentRow = z.infer<typeof segmentRow>;

function segments(db: DatabaseSync): Map<number, SegmentRow> {
  return new Map(
    selectRows(db, segmentRow, "select * from segment order by id").map((s) => [s.id, s]),
  );
}

function kindOf(db: DatabaseSync, id: number | null): string | undefined {
  return id === null ? undefined : segments(db).get(id)?.kind;
}

function count(db: DatabaseSync, table: string): number {
  return (
    selectRows(db, z.object({ n: z.number() }), `select count(*) as n from ${table}`)[0]?.n ?? -1
  );
}

interface TestBox {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface TestMember {
  key: string;
  main?: boolean;
  gender: string;
  given?: string;
  surname?: string;
  line?: string;
  box?: TestBox;
  given_box?: TestBox;
  surname_box?: TestBox;
}
interface TestReading {
  scan: string;
  year: number;
  lines: { key: string; segment?: number | undefined; text?: string }[];
  events: {
    key: string;
    type: string;
    date?: string;
    line?: string;
    lines?: string[];
    members: TestMember[];
    ties?: { person: string; other: string; type: string }[];
  }[];
  doubts: { element: string; person: string; read: string; variants: string }[];
}

/** Two records of a register on lines of the model: a birth on two lines, a death on one. */
function birthAndDeath(ids: readonly number[]): TestReading {
  const [a, b, c] = ids;
  return {
    scan: "p1",
    year: 1885,
    lines: [
      { key: "a", segment: a, text: "Іванъ, родители Петръ Вигаданий" },
      { key: "b", segment: b, text: "и Марія" },
      { key: "c", segment: c, text: "умеръ Степанъ Вигаданий" },
    ],
    events: [
      {
        key: "e1",
        type: "birth",
        date: "1885-03-02",
        lines: ["a", "b"],
        members: [
          {
            key: "child",
            main: true,
            gender: "male",
            given: "Іванъ",
            line: "a",
            // Sticks out above the line: cut to its frame.
            given_box: { x: 60, y: 190, w: 80, h: 40 },
          },
          {
            key: "father",
            gender: "male",
            given: "Петръ",
            surname: "Вигаданий",
            line: "a",
            surname_box: { x: 400, y: 202, w: 130, h: 28 },
          },
          { key: "mother", gender: "female", given: "Марія", line: "b" },
        ],
        ties: [
          { person: "child", other: "father", type: "child" },
          { person: "child", other: "mother", type: "child" },
        ],
      },
      {
        key: "e2",
        type: "death",
        lines: ["c"],
        members: [
          { key: "dead", main: true, gender: "male", given: "Степанъ", surname: "Вигаданий" },
        ],
      },
    ],
    doubts: [{ element: "surname", person: "father", read: "Вигаданий", variants: "Вигодний" }],
  };
}

describe("reading with markup", () => {
  it("binds the events to records and every name to a line or a word, from the segmenter on", async () => {
    const { db, run } = bank();
    // The whole path: the segmenter finds the lines of a page, the bank keeps them as a model layout.
    const found = await createBllaSegmenter(fakeNet(), FINGERPRINT, { inputHeight: 300 }).segment(
      fakePage(),
    );
    writeModelLayout(db, {
      scanId: 1,
      md5: MD5,
      width: 600,
      height: 800,
      result: found,
      createdAt: AT,
    });
    const lines = modelLines(db, "p1");
    expect(lines).toHaveLength(3);
    expect(lines.map((l) => l.ord)).toEqual([1, 2, 3]);
    const reading = birthAndDeath(lines.map((l) => l.id));
    // The boxes of the reading lie on the lines the segmenter found (px 200–232 for the first one).
    const first = lines[0];
    if (first === undefined) throw new Error("no line");
    const child = reading.events[0]?.members[0];
    if (child !== undefined) child.given_box = { x: 60, y: first.y, w: 80, h: first.h };
    const father = reading.events[0]?.members[1];
    if (father?.surname_box !== undefined) {
      Object.assign(father.surname_box, { y: first.y + 2, h: Math.max(1, first.h - 4) });
    }
    ingestReading(db, run, reading);

    const all = segments(db);
    const events = selectRows(
      db,
      z.object({ key: z.string(), segment_id: z.number().nullable() }),
      "select key, segment_id from event order by id",
    );
    expect(events).toHaveLength(2);
    for (const event of events) expect(kindOf(db, event.segment_id)).toBe("record");

    const persons = selectRows(
      db,
      z.object({ segment_id: z.number().nullable() }),
      "select segment_id from person",
    );
    expect(persons).toHaveLength(4);
    for (const person of persons) expect(kindOf(db, person.segment_id)).toBe("line");

    const mentions = selectRows(
      db,
      z.object({ kind: z.string(), text: z.string(), segment_id: z.number().nullable() }),
      "select kind, text, segment_id from name_mention order by id",
    );
    expect(mentions.length).toBeGreaterThan(0);
    for (const mention of mentions) {
      expect(["line", "word"]).toContain(kindOf(db, mention.segment_id));
    }
    const surname = mentions.find((m) => m.kind === "surname" && m.text === "Вигаданий");
    expect(kindOf(db, surname?.segment_id ?? null)).toBe("word");

    // The reading layout: records → lines → words, every child in its parent's frame.
    const layouts = selectRows(
      db,
      z.object({ id: z.number(), version: z.number(), origin: z.string() }),
      "select id, version, origin from layout order by version",
    );
    expect(layouts.map((l) => [l.version, l.origin])).toEqual([
      [1, "model"],
      [2, "reading"],
    ]);
    for (const s of all.values()) {
      if (s.parent_id === null) continue;
      const parent = all.get(s.parent_id);
      if (parent === undefined) throw new Error("no parent");
      expect(s.layout_id).toBe(parent.layout_id);
      expect(s.x0 ?? 0).toBeGreaterThanOrEqual(parent.x0 ?? 0);
      expect(s.y0 ?? 0).toBeGreaterThanOrEqual(parent.y0 ?? 0);
      expect(s.x1 ?? 1).toBeLessThanOrEqual(parent.x1 ?? 1);
      expect(s.y1 ?? 1).toBeLessThanOrEqual(parent.y1 ?? 1);
    }
    // The model's lines stay without text; their copies carry what was read.
    const model = layouts[0]?.id;
    for (const s of all.values()) if (s.layout_id === model) expect(s.text).toBeNull();
    const copies = [...all.values()].filter((s) => s.kind === "line" && s.layout_id !== model);
    expect(copies.map((s) => s.text)).toEqual([
      "Іванъ, родители Петръ Вигаданий",
      "и Марія",
      "умеръ Степанъ Вигаданий",
    ]);
    expect(copies.map((s) => s.polygon)).toEqual(lines.map((l) => all.get(l.id)?.polygon));
  });

  it("writes records, lines and words in reading order with the frames they come from", () => {
    const { db, run } = bank();
    const ids = modelLayout(db, "p1");
    ingestReading(db, run, birthAndDeath(ids));
    const all = [...segments(db).values()].filter((s) => s.layout_id === 2);
    const records = all.filter((s) => s.kind === "record");
    expect(records.map((r) => [r.ord, r.polygon])).toEqual([
      [1, "[[0.1,0.25],[0.9,0.25],[0.9,0.54],[0.1,0.54]]"],
      [2, "[[0.1,0.75],[0.9,0.75],[0.9,0.79],[0.1,0.79]]"],
    ]);
    const [birth, death] = records;
    const lines = all.filter((s) => s.kind === "line");
    expect(lines.map((l) => [l.parent_id, l.ord])).toEqual([
      [birth?.id, 1],
      [birth?.id, 2],
      [death?.id, 1],
    ]);
    // The given name of the child is cut to the line (y 0.25), the surname of the father is a word.
    const words = all.filter((s) => s.kind === "word");
    expect(words.map((w) => [w.parent_id, w.ord, w.polygon, w.text])).toEqual([
      [lines[0]?.id, 1, "[[0.1,0.25],[0.233333,0.25],[0.233333,0.2875],[0.1,0.2875]]", "Іванъ"],
      [
        lines[0]?.id,
        2,
        "[[0.666667,0.2525],[0.883333,0.2525],[0.883333,0.2875],[0.666667,0.2875]]",
        "Вигаданий",
      ],
    ]);
    // The doubt about the surname points at the word of the surname.
    const doubt = selectRows(
      db,
      z.object({ segment_id: z.number().nullable() }),
      "select segment_id from doubt",
    )[0];
    expect(doubt?.segment_id).toBe(words[1]?.id);
    // The person of a one-line record is on that line; ties are on the line of their person.
    const dead = selectRows(
      db,
      z.object({ segment_id: z.number().nullable() }),
      "select segment_id from person where given = 'Степанъ'",
    )[0];
    expect(dead?.segment_id).toBe(lines[2]?.id);
    const ties = selectRows(
      db,
      z.object({ segment_id: z.number().nullable() }),
      "select segment_id from tie order by id",
    );
    expect(ties.map((t) => t.segment_id)).toEqual([lines[0]?.id, lines[0]?.id]);
  });

  it("keeps lines outside records at the top level and lines the model missed as boxes", () => {
    const { db, run } = bank();
    const [a] = modelLayout(db, "p1");
    ingestReading(db, run, {
      scan: "p1",
      year: 1885,
      lines: [
        { key: "title", box: { x: 100, y: 40, w: 400, h: 60 }, text: "Метрическая книга" },
        { key: "a", segment: a },
        { key: "next", text: "Иванъ" },
      ],
      events: [
        {
          key: "e1",
          type: "birth",
          lines: ["a", "next"],
          members: [
            { key: "x", main: true, gender: "male", given: "Іванъ", line: "a" },
            { key: "y", gender: "male", given: "Иванъ", line: "next" },
          ],
        },
      ],
    });
    const all = [...segments(db).values()].filter((s) => s.layout_id === 2);
    expect(all.map((s) => [s.kind, s.parent_id === null, s.ord, s.text])).toEqual([
      ["line", true, 1, "Метрическая книга"],
      ["record", true, 2, null],
      ["line", false, 1, null],
      ["line", false, 2, "Иванъ"],
    ]);
  });

  it("refuses a segment of another scan and leaves the bank as it was", () => {
    const { db, run } = bank();
    const [a, b, c] = modelLayout(db, "p1");
    const other = modelLayout(db, "p2");
    const reading = birthAndDeath([a ?? 0, b ?? 0, c ?? 0]);
    const firstLine = reading.lines[0];
    if (firstLine === undefined) throw new Error("no line");
    firstLine.segment = other[0];
    const before = count(db, "segment");
    expect(() => ingestReading(db, run, reading)).toThrow(/is on scan «p2», not on «p1»/u);
    expect(count(db, "segment")).toBe(before);
    expect(count(db, "layout")).toBe(2);
    expect(count(db, "person")).toBe(0);
  });

  it("refuses a box that does not lie on a line, so no word falls outside its parent", () => {
    const { db, run } = bank();
    const reading = birthAndDeath(modelLayout(db, "p1"));
    const child = reading.events[0]?.members[0];
    if (child === undefined) throw new Error("no child");
    child.given_box = { x: 60, y: 300, w: 80, h: 40 };
    expect(() => ingestReading(db, run, reading)).toThrow(
      /person «child»: box 60,300 80×40 does not lie on a line/u,
    );
    expect(count(db, "layout")).toBe(1);
    expect(count(db, "person")).toBe(0);
  });

  it("refuses a segment that is not a line with a contour", () => {
    const { db, run } = bank();
    const ids = modelLayout(db, "p1");
    ingestReading(db, run, birthAndDeath(ids));
    const record = selectRows(
      db,
      z.object({ id: z.number() }),
      "select id from segment where kind = 'record' limit 1",
    )[0]?.id;
    expect(() =>
      ingestReading(db, run, {
        scan: "p1",
        year: 1885,
        lines: [{ key: "a", segment: record }],
        events: [
          {
            key: "e",
            type: "birth",
            lines: ["a"],
            members: [{ key: "z", main: true, gender: "male", given: "Іванъ" }],
          },
        ],
      }),
    ).toThrow(/is a record, not a line/u);
    expect(() =>
      ingestReading(db, run, {
        scan: "p1",
        year: 1885,
        lines: [{ key: "a", segment: 9999 }],
      }),
    ).toThrow(/no segment 9999/u);
    // A line of text alone, without a place on the scan.
    const textOnly = Number(
      db
        .prepare("insert into segment (layout_id, kind, ord, text) values (2, 'line', 99, 'Іванъ')")
        .run().lastInsertRowid,
    );
    expect(() =>
      ingestReading(db, run, {
        scan: "p1",
        year: 1885,
        lines: [{ key: "a", segment: textOnly }],
      }),
    ).toThrow(/has no place on the scan/u);
  });

  it.each([
    [
      "a line of the model read twice",
      (r: TestReading) => {
        const [first, second] = r.lines;
        if (first !== undefined && second !== undefined) second.segment = first.segment;
      },
      /is read twice, as lines «a» and «b»/u,
    ],
    [
      "a line in two records",
      (r: TestReading) => {
        const death = r.events[1];
        if (death !== undefined) death.lines = ["b", "c"];
      },
      /line «b» is in two records: record «e1» and record «e2»/u,
    ],
    [
      "a record without lines",
      (r: TestReading) => {
        const death = r.events[1];
        if (death !== undefined) delete death.lines;
      },
      /record «e2» has no `lines`/u,
    ],
    [
      "a person without a line in a record of two lines",
      (r: TestReading) => {
        const mother = r.events[0]?.members[2];
        if (mother !== undefined) delete mother.line;
      },
      /person «mother» has no `line`, and record «e1» has several lines/u,
    ],
    [
      "a person in a box",
      (r: TestReading) => {
        const mother = r.events[0]?.members[2];
        if (mother !== undefined) mother.box = { x: 60, y: 400, w: 300, h: 32 };
      },
      /person «mother»: in a reading with markup a person is on its `line`/u,
    ],
    [
      "a record with `line`",
      (r: TestReading) => {
        const death = r.events[1];
        if (death !== undefined) death.line = "c";
      },
      /record «e2»: in a reading with markup a record names its lines in `lines`/u,
    ],
  ])("refuses %s", (_name, spoil, message) => {
    const { db, run } = bank();
    const reading = birthAndDeath(modelLayout(db, "p1"));
    spoil(reading);
    expect(() => ingestReading(db, run, reading)).toThrow(message);
    expect(count(db, "layout")).toBe(1);
    expect(count(db, "event")).toBe(0);
  });
});

describe("reading without markup", () => {
  /** A reading of boxes and lines, as before the markup of a model. */
  const legacy = {
    scan: "p1",
    year: 1912,
    lines: [
      { key: "l1", text: "Иванъ Петровъ Вигаданий 40", box: { x: 60, y: 200, w: 480, h: 32 } },
    ],
    households: [
      {
        key: "h1",
        box: { x: 0, y: 190, w: 600, h: 300 },
        members: [
          {
            key: "a",
            head: true,
            given: "Иванъ",
            surname: "Вигаданий",
            gender: "male",
            age: 40,
            line: "l1",
            surname_box: { x: 400, y: 200, w: 120, h: 30 },
          },
          { key: "b", given: "Марія", gender: "female", age: 38 },
        ],
        ties: [{ person: "b", other: "a", type: "spouse" }],
      },
    ],
    doubts: [{ element: "surname", person: "a", read: "Вигаданий" }],
  };

  const written = (db: DatabaseSync) => ({
    segments: selectRows(
      db,
      z.object({
        kind: z.string(),
        parent_id: z.number().nullable(),
        ord: z.number(),
        polygon: z.string().nullable(),
        text: z.string().nullable(),
      }),
      `select s.kind, s.parent_id, s.ord, s.polygon, s.text from segment s
         join layout l on l.id = s.layout_id where l.origin <> 'model' order by s.id`,
    ),
    entities: selectRows(
      db,
      z.object({ owner: z.string(), kind: z.string().nullable() }),
      `select 'person' as owner, s.kind from person p left join segment s on s.id = p.segment_id
       union all select 'event', s.kind from event e left join segment s on s.id = e.segment_id
       union all select 'mention', s.kind from name_mention m left join segment s on s.id = m.segment_id
       union all select 'doubt', s.kind from doubt d left join segment s on s.id = d.segment_id`,
    ),
  });

  it("is written the same on a scan with and without a model layout", () => {
    const plain = bank();
    ingestReading(plain.db, plain.run, legacy);
    const marked = bank();
    modelLayout(marked.db, "p1");
    ingestReading(marked.db, marked.run, legacy);
    expect(written(marked.db)).toEqual(written(plain.db));
    expect(written(plain.db).segments.map((s) => s.kind)).toEqual([
      "line",
      "line",
      "word",
      "record",
    ]);
  });

  it("still needs text for a line without a segment", () => {
    const { db, run } = bank();
    expect(() =>
      ingestReading(db, run, {
        scan: "p1",
        year: 1912,
        lines: [{ key: "l1", box: { x: 60, y: 200, w: 480, h: 32 } }],
      }),
    ).toThrow(/line «l1» has no text/u);
  });
});
