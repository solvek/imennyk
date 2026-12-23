import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { birthRange, datesOf, ingestReading } from "../../src/indexing/ingest.ts";
import { savePulled } from "../../src/indexing/pull.ts";
import { startRun } from "../../src/indexing/run.ts";

function setup(): { db: DatabaseSync; run: number } {
  const db = openCaseDb(":memory:");
  db.prepare("insert into scan (name, url, width, height) values ('n_1', 'u', 1000, 800)").run();
  const run = Number(
    db.prepare("insert into run (started_at, model) values ('2026-01-01', 'm')").run()
      .lastInsertRowid,
  );
  return { db, run };
}

const count = z.object({ n: z.number() });
function n(db: DatabaseSync, table: string): number | undefined {
  return selectRows(db, count, `select count(*) as n from ${table}`)[0]?.n;
}

const reading = {
  scan: "n_1",
  year: 1912,
  lines: [
    { key: "l1", text: "Иванъ Петровъ Кравчукъ 40 л.", box: { x: 10, y: 10, w: 300, h: 30 } },
  ],
  places: [{ key: "p1", name: "Селець", type: "settlement" }],
  households: [
    {
      key: "h1",
      number: "5",
      place: "p1",
      box: { x: 0, y: 0, w: 500, h: 100 },
      members: [
        {
          key: "a",
          head: true,
          given: "Іван",
          patronymic: "Петрович",
          surname: "Кравчук",
          gender: "male",
          age: 40,
          surname_box: { x: 200, y: 10, w: 80, h: 30 },
          line: "l1",
        },
        { key: "b", given: "Марія", surname: "Кравчук", gender: "female", age: 38 },
        { key: "c", given: "Петро", gender: "male", age: "1/2" },
      ],
      ties: [
        { person: "b", other: "a", type: "spouse" },
        { person: "c", other: "a", type: "child" },
      ],
    },
  ],
  doubts: [{ element: "surname", person: "a", read: "Кравчук", variants: "Кравчун" }],
};

describe("ingestReading", () => {
  it("writes the household as a confession event with the head as main person", () => {
    const { db, run } = setup();
    const result = ingestReading(db, run, reading);
    expect(result).toEqual({
      lines: 1,
      places: 1,
      persons: 3,
      events: 1,
      ties: 2,
      nameMentions: 6,
      doubts: 1,
      dictionary: 0,
      dictionarySkipped: [],
      attributes: 0,
      // The bank has no case: the scan stays without one, and the result says so (Z2-04).
      source: null,
      sourceFrom: "none",
      warnings: [
        "scan «n_1» is not bound to a case: the bank has none; add it with `indexing source` or `indexing source-add` and give the reading `source`",
      ],
    });
    const [event] = selectRows(
      db,
      z.object({ type: z.string(), given: z.string(), year: z.number(), number: z.string() }),
      "select e.type, p.given, e.year, e.number from event e join person p on p.id = e.main_person_id",
    );
    expect(event).toEqual({ type: "confession", given: "Іван", year: 1912, number: "5" });
  });

  it("turns whole-year age into a calculated birth range, keeps other forms", () => {
    expect(birthRange(1912, 30)).toEqual({ from: 1881, to: 1882 });
    const { db, run } = setup();
    ingestReading(db, run, reading);
    const rows = selectRows(
      db,
      z.object({
        given: z.string(),
        age: z.string(),
        from: z.number().nullable(),
        to: z.number().nullable(),
        q: z.string().nullable(),
      }),
      "select given, age, birth_from as 'from', birth_to as 'to', birth_qual as q from person order by id",
    );
    expect(rows[0]).toEqual({ given: "Іван", age: "40", from: 1871, to: 1872, q: "calculated" });
    expect(rows[2]).toEqual({ given: "Петро", age: "1/2", from: null, to: null, q: null });
  });

  it("uses the box of the name part for its mention, else the person box", () => {
    const { db, run } = setup();
    ingestReading(db, run, reading);
    const rows = selectRows(
      db,
      z.object({ w: z.number() }),
      `select round((g.x1 - g.x0) * s.width) as w from name_mention m
        join segment g on g.id = m.segment_id join scan s on s.id = m.scan_id
        where m.kind = 'surname' and m.text = 'Кравчук' order by m.id`,
    );
    expect(rows[0]?.w).toBe(80);
    expect(rows[1]?.w).toBe(500);
  });

  it("leaves the database untouched when a reference is unknown", () => {
    const { db, run } = setup();
    const bad = structuredClone(reading);
    bad.households[0]?.ties.push({ person: "zzz", other: "a", type: "child" });
    expect(() => ingestReading(db, run, bad)).toThrow(/unknown person key «zzz»/);
    for (const table of ["person", "event", "tie", "layout", "segment", "place", "doubt"]) {
      expect(n(db, table)).toBe(0);
    }
  });

  it("names the field of an invalid tie type and writes nothing", () => {
    const { db, run } = setup();
    const bad = structuredClone(reading);
    const tie = bad.households[0]?.ties[0];
    if (tie === undefined) throw new Error("fixture");
    tie.type = "brother";
    expect(() => ingestReading(db, run, bad)).toThrow(/households.*ties.*type/s);
    expect(n(db, "person")).toBe(0);
  });

  it("rejects a household without exactly one head, an unknown scan and a box outside the scan", () => {
    const { db, run } = setup();
    const noHead = structuredClone(reading);
    const first = noHead.households[0]?.members[0];
    if (first === undefined) throw new Error("fixture");
    first.head = false;
    expect(() => ingestReading(db, run, noHead)).toThrow(/exactly one head/);
    expect(() => ingestReading(db, run, { ...reading, scan: "n_9" })).toThrow(/unknown scan/);
    const outside = structuredClone(reading);
    outside.lines[0] = { key: "l1", text: "x", box: { x: 990, y: 0, w: 50, h: 5 } };
    expect(() => ingestReading(db, run, outside)).toThrow(/outside of the scan/);
    expect(n(db, "person")).toBe(0);
  });

  it("keeps the readings of earlier runs when a scan is read again", () => {
    const { db, run } = setup();
    const second = Number(
      db.prepare("insert into run (started_at, model) values ('2026-02-01', 'm2')").run()
        .lastInsertRowid,
    );
    ingestReading(db, run, reading);
    ingestReading(db, second, {
      ...reading,
      households: [{ ...reading.households[0], key: "h2" }],
    });
    expect(
      selectRows(
        db,
        z.object({ run_id: z.number(), n: z.number() }),
        "select run_id, count(*) as n from person group by run_id order by run_id",
      ),
    ).toEqual([
      { run_id: run, n: 3 },
      { run_id: second, n: 3 },
    ]);
  });

  it("adds words to the dictionary of the case once", () => {
    const { db, run } = setup();
    const withWords = {
      ...reading,
      dictionary: [{ kind: "surname", word: "Кравчук", canon: "Кравчук" }],
    };
    expect(ingestReading(db, run, withWords).dictionary).toBe(1);
    expect(ingestReading(db, run, withWords).dictionary).toBe(0);
    expect(n(db, "dict_entry")).toBe(1);
  });

  it("adds to the dictionary in a second run and keeps the words that are there", () => {
    const { db, run } = setup();
    ingestReading(db, run, {
      ...reading,
      dictionary: [{ kind: "given", word: "Вѣра", canon: "Віра", note: "перший" }],
    });
    const second = startRun(db, { startedAt: "2026-10-23T10:00:00Z", model: "other" });
    const result = ingestReading(db, second, {
      ...reading,
      dictionary: [
        { kind: "given", word: "Вѣра", canon: "Віра" },
        { kind: "given", word: "Параска", canon: "Параска" },
      ],
    });
    expect(result.dictionary).toBe(1);
    expect(result.dictionarySkipped).toEqual([]);
    expect(
      selectRows(
        db,
        z.object({ word: z.string(), canon: z.string().nullable(), note: z.string().nullable() }),
        "select word, canon, note from dict_entry order by word",
      ),
    ).toEqual([
      { word: "Вѣра", canon: "Віра", note: "перший" },
      { word: "Параска", canon: "Параска", note: null },
    ]);
  });

  it("names a word that is offered with another canon and keeps the one in the dictionary", () => {
    const { db, run } = setup();
    ingestReading(db, run, {
      ...reading,
      dictionary: [
        { kind: "given", word: "Ольга", canon: "Ольга" },
        { kind: "given", word: "Анна" },
      ],
    });
    const result = ingestReading(db, run, {
      ...reading,
      dictionary: [
        { kind: "given", word: "Ольга", canon: "Олена" },
        { kind: "given", word: "Анна", canon: "Ганна" },
        { kind: "surname", word: "Ольга", canon: "Олена" },
      ],
    });
    expect(result.dictionary).toBe(1);
    expect(result.dictionarySkipped).toEqual([
      { kind: "given", word: "Ольга", canon: "Ольга", proposed: "Олена" },
      { kind: "given", word: "Анна", canon: null, proposed: "Ганна" },
    ]);
    expect(
      selectRows(
        db,
        z.object({ canon: z.string().nullable() }),
        "select canon from dict_entry where kind = 'given' order by word",
      ),
    ).toEqual([{ canon: null }, { canon: "Ольга" }]);
  });

  it("records an unreadable word and requires its visible letters in note or read", () => {
    const { db, run } = setup();
    ingestReading(db, run, {
      ...reading,
      doubts: [{ element: "surname", person: "a", unreadable: true, read: "Па…никъ" }],
    });
    expect(
      selectRows(
        db,
        z.object({ unreadable: z.number(), read_text: z.string() }),
        "select unreadable, read_text from doubt",
      ),
    ).toEqual([{ unreadable: 1, read_text: "Па…никъ" }]);
    expect(() =>
      ingestReading(db, run, { ...reading, doubts: [{ element: "surname", unreadable: true }] }),
    ).toThrow();
  });
});

describe("doubts and scan attributes", () => {
  it("rejects a sign of doubt in a name and says where to put it", () => {
    const { db, run } = setup();
    const bad = structuredClone(reading);
    const head = bad.households[0]?.members[0];
    if (head === undefined) throw new Error("fixture");
    head.surname = "Супр…ская";
    expect(() => ingestReading(db, run, bad)).toThrow(/without «\?» or «…»/);
    head.surname = "Занцевский?";
    expect(() => ingestReading(db, run, bad)).toThrow(/without «\?» or «…»/);
    expect(n(db, "person")).toBe(0);
  });

  it("gives a doubt without its own box the box of the person", () => {
    const { db, run } = setup();
    ingestReading(db, run, {
      ...reading,
      doubts: [{ element: "surname", person: "a", read: "Кравчук", variants: "Кравчук / Кравчук" }],
    });
    expect(
      selectRows(
        db,
        z.object({ w: z.number() }),
        `select round((g.x1 - g.x0) * s.width) as w from doubt d
          join segment g on g.id = d.segment_id join scan s on s.id = d.scan_id`,
      )[0]?.w,
    ).toBe(500);
  });

  it.each(["tie", "age", "gender", "other"])(
    "rejects a doubt about «%s»: only words",
    (element) => {
      const { db, run } = setup();
      const bad = { ...reading, doubts: [{ element, person: "a", note: "not a word" }] };
      expect(() => ingestReading(db, run, bad)).toThrow();
      expect(n(db, "doubt")).toBe(0);
      expect(n(db, "person")).toBe(0);
    },
  );

  it("rejects a doubt about a name the person does not have", () => {
    const { db, run } = setup();
    const bad = { ...reading, doubts: [{ element: "patronymic", person: "b", read: "x" }] };
    expect(() => ingestReading(db, run, bad)).toThrow(/most plausible full variant/);
    expect(n(db, "doubt")).toBe(0);
  });

  it("keeps the notes of the scan as its attributes, apart from doubts, and adds the next ones", () => {
    const { db, run } = setup();
    ingestReading(db, run, {
      ...reading,
      doubts: [],
      scan_attributes: [{ type: "note", value: "left page is empty" }],
    });
    ingestReading(db, run, {
      ...reading,
      doubts: [],
      scan_attributes: [{ type: "note", value: "title page" }],
    });
    expect(
      selectRows(
        db,
        z.object({ type: z.string(), value: z.string() }),
        "select type, value from attribute where on_scan = 1 order by id",
      ),
    ).toEqual([
      { type: "note", value: "left page is empty" },
      { type: "note", value: "title page" },
    ]);
    expect(n(db, "doubt")).toBe(0);
  });
});

describe("attributes", () => {
  const withAttributes = structuredClone(reading);
  const head = withAttributes.households[0]?.members[0];
  if (head === undefined) throw new Error("fixture");
  Object.assign(head, {
    attributes: [
      { type: "occupation", value: "священник" },
      { type: "serial", value: "124" },
    ],
  });
  Object.assign(withAttributes.households[0] ?? {}, {
    attributes: [{ type: "note", value: "Номер двору виведено" }],
  });

  it("stores attributes of a person and of a household event with a type of the well", () => {
    const { db, run } = setup();
    expect(ingestReading(db, run, withAttributes).attributes).toBe(3);
    expect(
      selectRows(
        db,
        z.object({ type: z.string(), value: z.string(), owner: z.string() }),
        `select type, value, case when person_id is not null then 'person' when event_id is not null then 'event' end as owner
           from attribute order by id`,
      ),
    ).toEqual([
      { type: "occupation", value: "священник", owner: "person" },
      { type: "serial", value: "124", owner: "person" },
      { type: "note", value: "Номер двору виведено", owner: "event" },
    ]);
  });

  it("rejects a type that is not an attribute type of the well and writes nothing", () => {
    const { db, run } = setup();
    const bad = structuredClone(withAttributes);
    const member = bad.households[0]?.members[0];
    if (member === undefined) throw new Error("fixture");
    Object.assign(member, { attributes: [{ type: "mood", value: "good" }] });
    expect(() => ingestReading(db, run, bad)).toThrow(/unknown attribute type/);
    expect(n(db, "person")).toBe(0);
  });

  it("has exactly one owner", () => {
    const { db, run } = setup();
    ingestReading(db, run, withAttributes);
    expect(() =>
      db
        .prepare(
          "insert into attribute (run_id, scan_id, type, person_id, on_scan, value) values (?, 1, 'note', 1, 1, 'x')",
        )
        .run(run),
    ).toThrow();
    expect(() =>
      db
        .prepare("insert into attribute (run_id, scan_id, type, value) values (?, 1, 'note', 'x')")
        .run(run),
    ).toThrow();
  });
});

describe("source of the household", () => {
  it("links the event and the scan to a source of the bank and rejects an unknown one", () => {
    const { db, run } = setup();
    expect(() => ingestReading(db, run, { ...reading, source: 420602 })).toThrow(
      /add it to the bank first/,
    );
    savePulled(db, {
      repositories: [{ id: 67, type: "archive", name: "Державний архів", abbr: "ДАЖО", url: null }],
      sources: [
        {
          id: 420602,
          repo: 67,
          type: "confession",
          period_from: null,
          period_to: null,
          title: "Сповідні відомості",
          callno: "1/74/406",
          url: null,
        },
      ],
    });
    ingestReading(db, run, { ...reading, source: 420602 });
    expect(
      selectRows(
        db,
        z.object({ n: z.number() }),
        "select count(*) as n from event where source_id = 420602",
      )[0]?.n,
    ).toBe(1);
    expect(
      selectRows(
        db,
        z.object({ source_id: z.number().nullable() }),
        "select source_id from scan where name = ?",
        [reading.scan],
      )[0]?.source_id,
    ).toBe(420602);
  });
});

describe("household over a page break", () => {
  function twoScans(): { db: DatabaseSync; run: number } {
    const { db, run } = setup();
    db.prepare("insert into scan (name, url, width, height) values ('n_2', 'u2', 1000, 800)").run();
    ingestReading(db, run, reading);
    return { db, run };
  }
  const next = {
    scan: "n_2",
    year: 1912,
    households: [
      {
        key: "cont",
        continues: { scan: "n_1", household: "h1" },
        members: [
          { key: "k", given: "Анна", gender: "female", age: 2, box: { x: 1, y: 1, w: 50, h: 20 } },
        ],
        ties: [
          { person: "k", other: "@head", type: "child" },
          { person: "k", other: "@spouse", type: "child" },
        ],
      },
    ],
  };

  it("adds the members to the earlier household without a new event", () => {
    const { db, run } = twoScans();
    const events = n(db, "event");
    expect(ingestReading(db, run, next).events).toBe(0);
    expect(n(db, "event")).toBe(events);
    const rows = selectRows(
      db,
      z.object({ other: z.string(), scan: z.string(), event_scan: z.string() }),
      `select o.given as other, s.name as scan, es.name as event_scan
         from tie t join person o on o.id = t.other_id join scan s on s.id = t.scan_id
         join event e on e.id = t.event_id join scan es on es.id = e.scan_id
        where t.person_id = (select id from person where given = 'Анна')`,
    );
    expect(rows.map((row) => row.other).toSorted()).toEqual(["Іван", "Марія"]);
    expect(rows.every((row) => row.scan === "n_2" && row.event_scan === "n_1")).toBe(true);
  });

  it("rejects an unknown household, a head and @head in an ordinary household", () => {
    const { db, run } = twoScans();
    expect(() =>
      ingestReading(db, run, {
        ...next,
        households: [{ ...next.households[0], continues: { scan: "n_1", household: "zz" } }],
      }),
    ).toThrow(/no household «zz»/);
    const withHead = structuredClone(next);
    const member = withHead.households[0]?.members[0];
    if (member === undefined) throw new Error("fixture");
    Object.assign(member, { head: true });
    expect(() => ingestReading(db, run, withHead)).toThrow(/must have no head/);
    const ordinary = {
      ...reading,
      households: [
        {
          ...reading.households[0],
          key: "h9",
          ties: [{ person: "a", other: "@head", type: "child" }],
        },
      ],
    };
    expect(() => ingestReading(db, run, ordinary)).toThrow(/only for a continued household/);
  });
});

describe("family of a revision list", () => {
  const family = {
    scan: "n_1",
    year: 1857,
    events: [
      {
        key: "f1",
        type: "census",
        number: "1",
        date: "1857-12-28",
        members: [
          { key: "h", main: true, given: "Іванъ", surname: "Тестюкъ", gender: "male", age: 40 },
          { key: "w", given: "Марія", gender: "female", age: 38 },
          { key: "b", given: "Семенъ", gender: "male", age: 12, age_year: 1850 },
        ],
        ties: [{ person: "w", other: "h", type: "spouse" }],
      },
    ],
  };
  const next = {
    scan: "n_2",
    year: 1857,
    events: [
      {
        key: "f1b",
        type: "census",
        date: "1857-12-28",
        continues: { scan: "n_1", household: "f1" },
        members: [{ key: "d", given: "Анна", gender: "female", age: 2 }],
        ties: [
          { person: "d", other: "@head", type: "child" },
          { person: "d", other: "@spouse", type: "child" },
        ],
      },
    ],
  };
  function read(): { db: DatabaseSync; run: number } {
    const { db, run } = setup();
    db.prepare("insert into scan (name, url, width, height) values ('n_2', 'u2', 1000, 800)").run();
    ingestReading(db, run, family);
    return { db, run };
  }

  it("counts an age of the previous revision from its year and keeps the year with it", () => {
    const { db } = read();
    const people = selectRows(
      db,
      z.object({ given: z.string(), age: z.string(), from: z.number(), to: z.number() }),
      "select given, age, birth_from as 'from', birth_to as 'to' from person order by id",
    );
    expect(people.map(({ given, age }) => [given, age])).toEqual([
      ["Іванъ", "40"],
      ["Марія", "38"],
      ["Семенъ", "12 (1850)"],
    ]);
    expect(people[2]).toMatchObject({ from: 1837, to: 1838 });
  });

  it("counts a fraction by its whole years when the year of the age is given", () => {
    const { db, run } = setup();
    const halves = structuredClone(family);
    const members = halves.events[0]?.members;
    if (members === undefined) throw new Error("fixture");
    Object.assign(members[0] ?? {}, { age: "40 1/2", age_year: 1857 });
    Object.assign(members[1] ?? {}, { age: "1/2" });
    Object.assign(members[2] ?? {}, { age: "1/2", age_year: 1850 });
    ingestReading(db, run, halves);
    const ages = selectRows(
      db,
      z.object({ age: z.string(), from: z.number().nullable(), to: z.number().nullable() }),
      "select age, birth_from as 'from', birth_to as 'to' from person order by id",
    );
    expect(ages).toEqual([
      { age: "40 1/2", from: 1816, to: 1817 },
      { age: "1/2", from: null, to: null },
      { age: "1/2 (1850)", from: 1849, to: 1850 },
    ]);
  });

  it("adds the members of the next scan to the family without a new event", () => {
    const { db, run } = read();
    expect(ingestReading(db, run, next).events).toBe(0);
    expect(n(db, "event")).toBe(1);
    const parents = selectRows(
      db,
      z.object({ given: z.string() }),
      `select o.given from tie t join person p on p.id = t.person_id join person o on o.id = t.other_id
        where p.given = 'Анна'`,
    );
    expect(parents.map((row) => row.given).toSorted()).toEqual(["Іванъ", "Марія"]);
  });

  it("ties a person to any member of the continued family by its number", () => {
    const { db, run } = read();
    const nephew = structuredClone(next);
    const event = nephew.events[0];
    if (event === undefined) throw new Error("fixture");
    event.ties = [{ person: "d", other: "@3", type: "child" }];
    ingestReading(db, run, nephew);
    const parent = selectRows(
      db,
      z.object({ given: z.string() }),
      `select o.given from tie t join person p on p.id = t.person_id join person o on o.id = t.other_id
        where p.given = 'Анна'`,
    );
    expect(parent).toEqual([{ given: "Семенъ" }]);
    event.ties = [{ person: "d", other: "@9", type: "child" }];
    expect(() => ingestReading(db, run, nephew)).toThrow(/has no member 9/);
  });

  it("rejects a continued family with a main person", () => {
    const { db, run } = read();
    const withMain = structuredClone(next);
    Object.assign(withMain.events[0]?.members[0] ?? {}, { main: true });
    expect(() => ingestReading(db, run, withMain)).toThrow(/must have no main person/);
  });
});

const marriage = {
  scan: "n_1",
  year: 1882,
  places: [
    { key: "v1", name: "Тестоград", type: "settlement" },
    { key: "v2", name: "Вигадане", type: "settlement" },
  ],
  events: [
    {
      key: "m1",
      type: "marriage",
      number: "3",
      date: "1882-02-05",
      reg_date: "1882-02-05",
      attributes: [{ type: "note", value: "Згода опікунського суду від 1.02 ч. 12" }],
      members: [
        {
          key: "g",
          main: true,
          given: "Іван",
          surname: "Тестенко",
          gender: "male",
          age: 23,
          place: "v1",
        },
        { key: "b", given: "Марія", surname: "Вигадана", gender: "female", age: 19, place: "v2" },
        { key: "gf", given: "Петро", surname: "Тестенко", gender: "male" },
        { key: "bf", given: "Андрій", surname: "Вигадана", gender: "male" },
        { key: "w", given: "Семен", surname: "Свідок", gender: "male" },
        { key: "pr", given: "Григорій", surname: "Священик", gender: "male" },
      ],
      ties: [
        { person: "b", other: "g", type: "spouse" },
        { person: "g", other: "gf", type: "child" },
        { person: "b", other: "bf", type: "child" },
        { person: "w", other: "g", type: "witness" },
        { person: "pr", other: "g", type: "officiant" },
      ],
    },
    {
      key: "m2",
      type: "marriage",
      date: "1882-03",
      members: [
        { key: "g2", main: true, given: "Олекса", gender: "male" },
        { key: "b2", given: "Ганна", gender: "female" },
      ],
      ties: [{ person: "b2", other: "g2", type: "spouse" }],
    },
  ],
};

describe("ingestReading: records of a register", () => {
  it("writes a marriage as an event with its date, the people and the place of each", () => {
    const { db, run } = setup();
    const result = ingestReading(db, run, marriage);
    expect(result).toMatchObject({ events: 2, persons: 8, ties: 6, attributes: 1, places: 2 });
    const events = selectRows(
      db,
      z.object({
        type: z.string(),
        main: z.string(),
        year: z.number(),
        number: z.string().nullable(),
        from: z.string().nullable(),
        to: z.string().nullable(),
        qual: z.string().nullable(),
        reg: z.string().nullable(),
      }),
      `select e.type, p.given as main, e.year, e.number, e.date_from as 'from', e.date_to as 'to',
              e.date_qual as qual, e.reg_date as reg
         from event e join person p on p.id = e.main_person_id order by e.id`,
    );
    expect(events).toEqual([
      {
        type: "marriage",
        main: "Іван",
        year: 1882,
        number: "3",
        from: "1882-02-05",
        to: "1882-02-05",
        qual: "exact",
        reg: "1882-02-05",
      },
      {
        type: "marriage",
        main: "Олекса",
        year: 1882,
        number: null,
        from: "1882-03-01",
        to: "1882-03-31",
        qual: "exact",
        reg: null,
      },
    ]);
    const people = selectRows(
      db,
      z.object({ given: z.string(), place: z.string().nullable(), event: z.number() }),
      `select p.given, pl.name as place, p.event_id as event from person p
         left join place pl on pl.id = p.place_id order by p.id`,
    );
    expect(people.slice(0, 2)).toEqual([
      { given: "Іван", place: "Тестоград", event: 1 },
      { given: "Марія", place: "Вигадане", event: 1 },
    ]);
    expect(people.every((p) => p.event === 1 || p.event === 2)).toBe(true);
  });

  it("counts the age from the year of the event date, not of the reading", () => {
    const { db, run } = setup();
    ingestReading(db, run, { ...marriage, year: 1900 });
    const [groom] = selectRows(
      db,
      z.object({ from: z.number(), to: z.number() }),
      "select birth_from as 'from', birth_to as 'to' from person where given = 'Іван'",
    );
    expect(groom).toEqual({ from: 1858, to: 1859 });
  });

  it("dates an event without a date by the year of the reading", () => {
    const { db, run } = setup();
    const undated = structuredClone(marriage);
    const [first] = undated.events;
    if (first === undefined) throw new Error("fixture");
    delete (first as { date?: string }).date;
    ingestReading(db, run, undated);
    const [event] = selectRows(
      db,
      z.object({ year: z.number(), from: z.string().nullable() }),
      "select year, date_from as 'from' from event order by id",
    );
    expect(event).toEqual({ year: 1882, from: null });
  });

  it("rejects a record without exactly one main person, a confession record and a false date", () => {
    const { db, run } = setup();
    const none = structuredClone(marriage);
    const members = none.events[0]?.members;
    if (members === undefined) throw new Error("fixture");
    members.forEach((member) => {
      delete (member as { main?: boolean }).main;
    });
    expect(() => ingestReading(db, run, none)).toThrow(/must have exactly one main person, has 0/);

    const confession = structuredClone(marriage);
    const event = confession.events[0];
    if (event === undefined) throw new Error("fixture");
    event.type = "confession";
    expect(() => ingestReading(db, run, confession)).toThrow(/events.*type/s);

    const feb30 = structuredClone(marriage);
    const dated = feb30.events[0];
    if (dated === undefined) throw new Error("fixture");
    dated.date = "1882-02-30";
    expect(() => ingestReading(db, run, feb30)).toThrow(/not a date/);
    dated.date = "5 лютого 1882";
    expect(() => ingestReading(db, run, feb30)).toThrow(/YYYY/);
    for (const table of ["person", "event", "tie"]) expect(n(db, table)).toBe(0);
  });

  it("checks a doubt against the people of a record too", () => {
    const { db, run } = setup();
    const doubtful = {
      ...structuredClone(marriage),
      doubts: [{ element: "surname", person: "w", read: "Свідок", variants: "Свідик" }],
    };
    expect(ingestReading(db, run, doubtful).doubts).toBe(1);
    const bad = {
      ...structuredClone(marriage),
      doubts: [{ element: "patronymic", person: "w", read: "Петрович" }],
    };
    expect(() => ingestReading(db, run, bad)).toThrow(/has no patronymic/);
  });

  it("reads the date of a record whole, or by the month, or by the year", () => {
    expect(datesOf("1882")).toEqual({ from: "1882-01-01", to: "1882-12-31" });
    expect(datesOf("1884-02")).toEqual({ from: "1884-02-01", to: "1884-02-29" });
    expect(datesOf("1882-02-05")).toEqual({ from: "1882-02-05", to: "1882-02-05" });
  });
});

describe("markup of a reading", () => {
  const segmentOf = (db: DatabaseSync, sql: string): unknown[] =>
    selectRows(
      db,
      z.object({ kind: z.string(), text: z.string().nullable(), polygon: z.string().nullable() }),
      `select s.kind, s.text, s.polygon from segment s where s.id in (${sql}) order by s.id`,
    );

  it("writes the rectangles and lines as segments of a new reading layout", () => {
    const { db, run } = setup();
    ingestReading(db, run, reading);
    expect(
      selectRows(
        db,
        z.object({ version: z.number(), origin: z.string(), created_at: z.string() }),
        "select version, origin, created_at from layout",
      ),
    ).toEqual([{ version: 1, origin: "reading", created_at: "2026-01-01" }]);
    expect(
      selectRows(
        db,
        z.object({
          kind: z.string(),
          ord: z.number(),
          text: z.string().nullable(),
          run_id: z.number(),
        }),
        "select kind, ord, text, run_id from segment order by ord",
      ),
    ).toEqual([
      { kind: "line", ord: 1, text: "Иванъ Петровъ Кравчукъ 40 л.", run_id: run },
      { kind: "record", ord: 2, text: null, run_id: run },
      { kind: "line", ord: 3, text: "Иванъ Петровъ Кравчукъ 40 л.", run_id: run },
      { kind: "word", ord: 4, text: "Иванъ Петровъ Кравчукъ 40 л.", run_id: run },
    ]);
    expect(segmentOf(db, "select segment_id from event")).toEqual([
      { kind: "record", text: null, polygon: "[[0,0],[0.5,0],[0.5,0.125],[0,0.125]]" },
    ]);
    expect(segmentOf(db, "select segment_id from person where given = 'Іван'")).toEqual([
      {
        kind: "line",
        text: "Иванъ Петровъ Кравчукъ 40 л.",
        polygon: "[[0,0],[0.5,0],[0.5,0.125],[0,0.125]]",
      },
    ]);
    expect(
      segmentOf(db, "select segment_id from name_mention where kind = 'surname' and person_id = 1"),
    ).toEqual([
      {
        kind: "word",
        text: "Иванъ Петровъ Кравчукъ 40 л.",
        polygon: "[[0.2,0.0125],[0.28,0.0125],[0.28,0.05],[0.2,0.05]]",
      },
    ]);
  });

  it("gives a second reading of the scan a layout of its own", () => {
    const { db, run } = setup();
    const second = Number(
      db.prepare("insert into run (started_at, model) values ('2026-02-01', 'm2')").run()
        .lastInsertRowid,
    );
    ingestReading(db, run, reading);
    ingestReading(db, second, { ...reading, doubts: [] });
    expect(
      selectRows(
        db,
        z.object({ version: z.number(), created_at: z.string(), n: z.number() }),
        `select l.version, l.created_at, count(s.id) as n from layout l join segment s on s.layout_id = l.id
          group by l.id order by l.version`,
      ),
    ).toEqual([
      { version: 1, created_at: "2026-01-01", n: 4 },
      { version: 2, created_at: "2026-02-01", n: 4 },
    ]);
  });

  it("writes no layout for a reading without rectangles or lines", () => {
    const { db, run } = setup();
    ingestReading(db, run, {
      scan: "n_1",
      year: 1912,
      households: [
        { key: "h", members: [{ key: "a", head: true, given: "Іван", gender: "male" }] },
      ],
    });
    expect(n(db, "layout")).toBe(0);
    expect(selectRows(db, z.object({ s: z.null() }), "select segment_id as s from person")).toEqual(
      [{ s: null }],
    );
  });
});
