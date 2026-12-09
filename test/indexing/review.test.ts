import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openCaseDb } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import {
  checkPerson,
  errorRate,
  findItem,
  fixName,
  listCases,
  listItems,
  listRuns,
  progress,
  refreshRunErrorRate,
  reopen,
  reviewTone,
  setSegmentText,
  setStatus,
  fixPersonName,
  fixPersonNames,
  type ItemRef,
  type ReviewSet,
} from "../../src/indexing/review.ts";
import { startRun, writeRunErrorRate, runSummary } from "../../src/indexing/run.ts";
import {
  clearVerified,
  correctedAmong,
  setVerified,
  verifiedAmong,
} from "../../src/indexing/verification.ts";

const box = (y: number) => ({ x: 10, y, w: 100, h: 15 });
/** When the reviewer acts: a fixed time, never the clock. */
const AT = "2026-12-04T10:00:00Z";

interface Fixture {
  readonly db: DatabaseSync;
  readonly run: number;
}

/** Two scans, two households and six doubts; all names invented. */
function fixture(): Fixture {
  const db = openCaseDb(":memory:");
  db.exec(`
    insert into scan (name, url, width, height) values ('n_1', 'https://example.org/n_1', 2000, 2000);
    insert into scan (name, url, width, height) values ('n_2', 'https://example.org/n_2', 2000, 2000);
  `);
  const run = startRun(db, { startedAt: "2026-10-22T10:00:00Z", model: "test-model" });
  ingestReading(db, run, {
    scan: "n_1",
    year: 1912,
    places: [{ key: "v", name: "Селець", type: "settlement", box: box(5) }],
    households: [
      {
        key: "h1",
        place: "v",
        members: [
          { key: "t", head: true, given: "Тарас", surname: "Петренко", box: box(10) },
          { key: "s", given: "Соломонія", box: box(30) },
          { key: "c", given: "Петро", patronymic: "Тарасовъ", surname: "Петренко", box: box(50) },
        ],
        ties: [{ person: "c", other: "t", type: "child" }],
      },
    ],
    doubts: [
      { element: "surname", person: "t", read: "Петренко", variants: "Петренко", box: box(10) },
      { element: "given", person: "s", read: "Соломонія", box: box(30) },
      { element: "patronymic", person: "c", read: "Тарасовъ", box: box(50) },
      { element: "place", place: "v", read: "Селець", box: box(5) },
      { element: "surname", person: "t", read: "Петренко" },
    ],
  });
  ingestReading(db, run, {
    scan: "n_2",
    year: 1912,
    households: [
      {
        key: "h2",
        members: [
          { key: "i", head: true, given: "Іван", surname: "Шевчук", box: box(10) },
          { key: "x", given: "Ганна", surname: "Шевчук", box: box(30) },
        ],
      },
    ],
    doubts: [{ element: "given", person: "x", read: "Ганна", box: box(30) }],
  });
  return { db, run };
}

function id(db: DatabaseSync, sql: string, ...params: string[]): number {
  const row = db.prepare(sql).get(...params);
  return Number(row?.id);
}

const doubtOf = (db: DatabaseSync, element: string, person: string): number =>
  id(
    db,
    `select d.id from doubt d join person p on p.id = d.person_id
      where d.element = ? and p.given = ? order by d.id`,
    element,
    person,
  );

const placeDoubt = (db: DatabaseSync): number =>
  id(db, "select id from doubt where element = 'place'");

function personField(db: DatabaseSync, personId: number, column: string): unknown {
  return db.prepare(`select ${column} as v from person where id = ?`).get(personId)?.v;
}

const SETS: readonly ReviewSet[] = ["doubt"];

/** A name item that can be fixed: a surname doubt. */
function nameRef(db: DatabaseSync, set: ReviewSet): ItemRef {
  return { set, id: doubtOf(db, "surname", "Тарас") };
}

describe("listCases", () => {
  it("lists sorted folder names and skips files", () => {
    const root = mkdtempSync(join(tmpdir(), "gortach-cases-"));
    mkdirSync(join(root, "b-case"));
    mkdirSync(join(root, "a-case"));
    writeFileSync(join(root, "readme.md"), "x");
    expect(listCases(root)).toEqual(["a-case", "b-case"]);
  });
});

describe("listItems and progress", () => {
  it("describes doubts and puts open ones first", () => {
    const { db, run } = fixture();
    const first = doubtOf(db, "surname", "Тарас");
    setStatus(db, { set: "doubt", id: first }, "confirmed");
    const items = listItems(db, "doubt", run);
    expect(items).toHaveLength(6);
    expect(items.at(-1)?.id).toBe(first);
    const surname = items.find((item) => item.id === first);
    expect(surname).toMatchObject({
      set: "doubt",
      scan: "n_1",
      url: "https://example.org/n_1",
      element: "surname",
      readText: "Петренко",
      variants: "Петренко",
      status: "confirmed",
      currentValue: "Петренко",
      editable: true,
      scanFile: "n_1.jpg",
      scanWidth: 2000,
      scanHeight: 2000,
      box: { x: 10, y: 10, w: 100, h: 15 },
    });
  });

  it("has no box for a doubt without one, but still the scan", () => {
    const { db, run } = fixture();
    db.exec("update doubt set segment_id = null where id = 1");
    const items = listItems(db, "doubt", run).filter((item) => item.box === null);
    expect(items.map((item) => item.id)).toEqual([1]);
    expect(items[0]?.scanFile).toBe("n_1.jpg");
  });

  it("filters by element and state", () => {
    const { db, run } = fixture();
    expect(listItems(db, "doubt", run, { element: "given" })).toHaveLength(2);
    setStatus(db, { set: "doubt", id: placeDoubt(db) }, "unknown", "faded");
    expect(listItems(db, "doubt", run, { status: "unknown" })).toHaveLength(1);
    expect(listItems(db, "doubt", run, { status: "open", element: "place" })).toHaveLength(0);
  });

  it("counts progress overall and by element", () => {
    const { db, run } = fixture();
    setStatus(db, { set: "doubt", id: placeDoubt(db) }, "confirmed");
    const result = progress(db, run);
    expect(result).toMatchObject({ total: 6, reviewed: 1 });
    expect(result.byElement.map((row) => row.element)).toEqual([
      "given",
      "patronymic",
      "place",
      "surname",
    ]);
    expect(result.byElement.find((row) => row.element === "place")).toEqual({
      element: "place",
      total: 1,
      reviewed: 1,
    });
  });

  it("has no progress for a run without doubts", () => {
    const db = openCaseDb(":memory:");
    const run = startRun(db, { startedAt: "2026-10-22T10:00:00Z", model: "test-model" });
    expect(progress(db, run)).toEqual({ total: 0, reviewed: 0, byElement: [] });
  });
});

describe.each(SETS)("fixName in the %s set", (set) => {
  it("changes the person and the mentions of the same part, and fixes the item", () => {
    const { db, run } = fixture();
    const ref = nameRef(db, set);
    const before = listItems(db, set, run).find((item) => item.id === ref.id);
    fixName(db, ref, "Заицевскій", AT, "checked");
    const after = listItems(db, set, run).find((item) => item.id === ref.id);
    expect(after).toMatchObject({ status: "fixed", note: "checked", currentValue: "Заицевскій" });
    expect(after?.readText).toBe(before?.readText);
    const personId = after?.personId ?? 0;
    expect(personField(db, personId, "surname")).toBe("Заицевскій");
    const texts = db
      .prepare("select text from name_mention where person_id = ? and kind = 'surname'")
      .all(personId)
      .map((row) => row.text);
    expect(texts).toEqual(["Заицевскій"]);
    expect(personField(db, personId, "given")).not.toBe("Заицевскій");
  });

  it.each(["Заиц…скій", "Зай?", "", "  ", "а..."])("refuses %j and changes nothing", (value) => {
    const { db, run } = fixture();
    const ref = nameRef(db, set);
    const before = JSON.stringify(listItems(db, set, run));
    expect(() => {
      fixName(db, ref, value, AT);
    }).toThrow();
    expect(JSON.stringify(listItems(db, set, run))).toBe(before);
    expect(db.prepare("select count(*) as n from name_mention where text = ?").get(value)?.n).toBe(
      0,
    );
  });

  it("accepts spellings from before the reform", () => {
    const { db, run } = fixture();
    fixName(db, nameRef(db, set), "Тимощукъ", AT);
    expect(listItems(db, set, run).filter((item) => item.status === "fixed")).toHaveLength(1);
  });
});

describe("fixName limits", () => {
  it("refuses a doubt about a place: only name parts are fixed by a value", () => {
    const { db, run } = fixture();
    const ref = { set: "doubt", id: placeDoubt(db) } as const;
    expect(listItems(db, "doubt", run).find((item) => item.id === ref.id)?.editable).toBe(false);
    expect(() => {
      fixName(db, ref, "Щось", AT);
    }).toThrow(/can be fixed/);
    expect(listItems(db, "doubt", run).find((item) => item.id === ref.id)?.status).toBe("open");
  });

  it("changes the patronymic of a doubt about it", () => {
    const { db } = fixture();
    fixName(db, { set: "doubt", id: doubtOf(db, "patronymic", "Петро") }, "Тарасовичъ", AT);
    expect(db.prepare("select patronymic from person where given = 'Петро'").get()).toEqual({
      patronymic: "Тарасовичъ",
    });
  });

  it("changes the given name of a doubt about it", () => {
    const { db } = fixture();
    const ref = { set: "doubt", id: doubtOf(db, "given", "Соломонія") } as const;
    fixName(db, ref, "Соломія", AT);
    expect(db.prepare("select count(*) as n from person where given = 'Соломія'").get()?.n).toBe(1);
    expect(
      db.prepare("select text from name_mention where kind = 'given' and text = 'Соломія'").all(),
    ).toHaveLength(1);
  });

  it("leaves another run's mention alone", () => {
    const { db } = fixture();
    const personId = id(db, "select id from person where given = 'Тарас'");
    const second = startRun(db, { startedAt: "2026-10-23T10:00:00Z", model: "other" });
    db.prepare(
      "insert into name_mention (run_id, scan_id, person_id, kind, text) values (?, 1, ?, 'surname', 'Петренко')",
    ).run(second, personId);
    fixName(db, nameRef(db, "doubt"), "Петриненко", AT);
    expect(
      db
        .prepare("select text from name_mention where run_id = ? and person_id = ?")
        .get(second, personId)?.text,
    ).toBe("Петренко");
  });

  it("refuses an item that does not exist", () => {
    const { db } = fixture();
    expect(() => {
      fixName(db, { set: "doubt", id: 99 }, "Х", AT);
    }).toThrow(/no doubt 99/);
  });
});

describe.each(SETS)("setStatus and reopen in the %s set", (set) => {
  it("changes the state and the note, not the values", () => {
    const { db, run } = fixture();
    const ref = nameRef(db, set);
    const before = listItems(db, set, run).find((item) => item.id === ref.id);
    setStatus(db, ref, "unknown", "  blurred ");
    const after = listItems(db, set, run).find((item) => item.id === ref.id);
    expect(after).toMatchObject({
      status: "unknown",
      note: "blurred",
      currentValue: before?.currentValue,
    });
    expect(after?.readText).toBe(before?.readText);
    setStatus(db, ref, "confirmed");
    expect(listItems(db, set, run).find((item) => item.id === ref.id)).toMatchObject({
      status: "confirmed",
      note: null,
    });
  });

  it("opens again: state and note go, the fixed value stays", () => {
    const { db, run } = fixture();
    const ref = nameRef(db, set);
    fixName(db, ref, "Тимощукъ", AT, "note");
    reopen(db, ref);
    const item = listItems(db, set, run).find((candidate) => candidate.id === ref.id);
    expect(item).toMatchObject({ status: "open", note: null, currentValue: "Тимощукъ" });
  });
});

describe("reviewTone", () => {
  it.each([
    ["open", null],
    ["confirmed", "ok"],
    ["fixed", "error"],
    ["unknown", "error"],
  ] as const)("gives %s the tone %s", (status, tone) => {
    expect(reviewTone(status)).toBe(tone);
  });
});

describe("error rate", () => {
  /** A run of 20 persons with a surname each, and none checked. */
  function twenty(): Fixture & { persons: number[] } {
    const db = openCaseDb(":memory:");
    db.exec("insert into scan (name, url, width, height) values ('n_1', 'u', 5000, 5000)");
    const run = startRun(db, { startedAt: "2026-10-22T10:00:00Z", model: "test-model" });
    ingestReading(db, run, {
      scan: "n_1",
      year: 1912,
      households: [
        {
          key: "h",
          members: Array.from({ length: 20 }, (_, i) => ({
            key: `p${String(i)}`,
            head: i === 0,
            surname: `Прізвище${String(i)}`,
            box: box(10 + i * 20),
          })),
        },
      ],
    });
    const persons = db
      .prepare("select id from person order by id")
      .all()
      .map((row) => Number(row.id));
    return { db, run, persons };
  }

  const at = (list: readonly number[], i: number): number => {
    const value = list[i];
    if (value === undefined) throw new Error(`no person ${String(i)}`);
    return value;
  };

  it("is none while nobody of the run is checked", () => {
    const { db, run } = twenty();
    expect(errorRate(db, run)).toBeNull();
    expect(runSummary(db, run).errorRate).toBeNull();
  });

  it("counts the corrected among the checked persons and writes it into the run at once", () => {
    const { db, run, persons } = twenty();
    for (let i = 0; i < 3; i += 1) fixPersonName(db, at(persons, i), "surname", "Нове", AT);
    for (let i = 3; i < 20; i += 1) checkPerson(db, at(persons, i), true, AT);
    expect(errorRate(db, run)).toEqual({ runId: run, size: 20, errors: 3, percent: 15 });
    expect(runSummary(db, run)).toMatchObject({
      model: "test-model",
      errorRate: { size: 20, errors: 3, percent: 15 },
    });
  });

  it("rounds to 0.1", () => {
    const { db, run, persons } = twenty();
    fixPersonName(db, at(persons, 0), "surname", "Нове", AT);
    checkPerson(db, at(persons, 1), true, AT);
    checkPerson(db, at(persons, 2), true, AT);
    expect(runSummary(db, run).errorRate).toEqual({ size: 3, errors: 1, percent: 33.3 });
  });

  it("does not count a person whose check was taken away, and counts her fix again on a new check", () => {
    const { db, run, persons } = twenty();
    fixPersonName(db, at(persons, 0), "surname", "Нове", AT);
    checkPerson(db, at(persons, 1), true, AT);
    checkPerson(db, at(persons, 0), false, AT);
    expect(runSummary(db, run).errorRate).toEqual({ size: 1, errors: 0, percent: 0 });
    checkPerson(db, at(persons, 0), true, AT);
    expect(runSummary(db, run).errorRate).toEqual({ size: 2, errors: 1, percent: 50 });
    checkPerson(db, at(persons, 0), false, AT);
    checkPerson(db, at(persons, 1), false, AT);
    expect(runSummary(db, run).errorRate).toBeNull();
  });

  it("does not take saving the name as it is for a correction", () => {
    const { db, run, persons } = twenty();
    fixPersonNames(db, at(persons, 0), [], AT);
    expect(runSummary(db, run).errorRate).toEqual({ size: 1, errors: 0, percent: 0 });
    expect(correctedAmong(db, "person", persons).size).toBe(0);
  });

  it("is counted again by refreshRunErrorRate after a change made outside the review", () => {
    const { db, run, persons } = twenty();
    checkPerson(db, at(persons, 0), true, AT);
    db.exec("delete from verification");
    expect(runSummary(db, run).errorRate).toEqual({ size: 1, errors: 0, percent: 0 });
    expect(refreshRunErrorRate(db, run)).toBeNull();
    expect(runSummary(db, run).errorRate).toBeNull();
  });
});

describe("several runs in one case", () => {
  /** The fixture, and a second run that read the first scan again: 3 persons and 2 doubts. */
  function twoRuns(): { db: DatabaseSync; first: number; second: number } {
    const { db, run: first } = fixture();
    const second = startRun(db, {
      startedAt: "2026-10-23T10:00:00Z",
      model: "other-model",
      note: "second parish",
    });
    ingestReading(db, second, {
      scan: "n_1",
      year: 1912,
      households: [
        {
          key: "h",
          members: [
            { key: "a", head: true, given: "Олена", surname: "Коваль", box: box(10) },
            { key: "b", given: "Марко", surname: "Коваль", box: box(30) },
            { key: "c", given: "Ілько", surname: "Мазур", box: box(50) },
          ],
        },
      ],
      doubts: [
        { element: "surname", person: "a", read: "Коваль", box: box(10) },
        { element: "given", person: "b", read: "Марко", box: box(30) },
      ],
    });
    return { db, first, second };
  }

  it("lists the runs with their model and note", () => {
    const { db, first, second } = twoRuns();
    expect(listRuns(db)).toEqual([
      { id: first, model: "test-model", note: null, startedAt: "2026-10-22T10:00:00Z" },
      {
        id: second,
        model: "other-model",
        note: "second parish",
        startedAt: "2026-10-23T10:00:00Z",
      },
    ]);
  });

  it("keeps items and progress of every run apart", () => {
    const { db, first, second } = twoRuns();
    expect(listItems(db, "doubt", first)).toHaveLength(6);
    expect(listItems(db, "doubt", second)).toHaveLength(2);

    const doubt = listItems(db, "doubt", second)[0];
    expect(doubt).toBeDefined();
    if (doubt === undefined) return;
    setStatus(db, { set: "doubt", id: doubt.id }, "confirmed");
    expect(progress(db, first)).toMatchObject({ total: 6, reviewed: 0 });
    expect(progress(db, second)).toMatchObject({ total: 2, reviewed: 1 });
  });

  it("does not find an item through another run", () => {
    const { db, first, second } = twoRuns();
    for (const set of SETS) {
      const ofFirst = listItems(db, set, first)[0];
      const ofSecond = listItems(db, set, second)[0];
      expect(ofFirst).toBeDefined();
      expect(ofSecond).toBeDefined();
      if (ofFirst === undefined || ofSecond === undefined) return;
      expect(findItem(db, { set, id: ofFirst.id }, first)?.id).toBe(ofFirst.id);
      expect(findItem(db, { set, id: ofFirst.id }, second)).toBeUndefined();
      expect(findItem(db, { set, id: ofSecond.id }, first)).toBeUndefined();
    }
  });

  it("counts the error rate of each run from its own persons, touching no other run", () => {
    const { db, first, second } = twoRuns();
    const firstBefore = runSummary(db, first);
    const ofSecond = db
      .prepare("select id from person where run_id = ? order by id")
      .all(second)
      .map((row) => Number(row.id));
    const [a, b] = ofSecond;
    if (a === undefined || b === undefined) throw new Error("no persons in the second run");
    fixPersonName(db, a, "surname", "Нове", AT);
    checkPerson(db, b, true, AT);
    expect(errorRate(db, first)).toBeNull();
    expect(errorRate(db, second)).toEqual({ runId: second, size: 2, errors: 1, percent: 50 });
    expect(runSummary(db, first)).toEqual(firstBefore);
    expect(runSummary(db, second).errorRate).toEqual({ size: 2, errors: 1, percent: 50 });
  });
});

describe("writeRunErrorRate", () => {
  it("changes only the rate of the run", () => {
    const { db, run } = fixture();
    const before = runSummary(db, run);
    expect(before.errorRate).toBeNull();
    writeRunErrorRate(db, run, { size: 20, errors: 3, percent: 15 });
    expect(runSummary(db, run)).toEqual({
      ...before,
      errorRate: { size: 20, errors: 3, percent: 15 },
    });
  });

  it("refuses an unknown run and a rate over 100", () => {
    const { db, run } = fixture();
    expect(() => {
      writeRunErrorRate(db, 99, { size: 4, errors: 1, percent: 25 });
    }).toThrow(/unknown run/);
    expect(() => {
      writeRunErrorRate(db, run, { size: 4, errors: 1, percent: 125 });
    }).toThrow();
  });
});

function marks(db: DatabaseSync): unknown[] {
  return db
    .prepare("select kind, entity_id, checked_at from verification order by entity_id")
    .all()
    .map((row) => ({ ...row }));
}

describe("the mark «corrected by a human»", () => {
  it("is set with the check by a fix of a name, and stays when the check is taken away", () => {
    const { db } = fixture();
    const ref = { set: "doubt", id: doubtOf(db, "surname", "Тарас") } as const;
    const taras = findItem(db, ref, 1)?.personId ?? 0;
    fixName(db, ref, "Петренків", AT);
    expect(correctedAmong(db, "person", [taras])).toEqual(new Set([taras]));
    expect(verifiedAmong(db, "person", [taras])).toEqual(new Set([taras]));
    checkPerson(db, taras, false, "2026-12-05T10:00:00Z");
    expect(correctedAmong(db, "person", [taras])).toEqual(new Set([taras]));
    fixPersonName(db, taras, "given", "Тарасъ", "2026-12-06T10:00:00Z");
    expect(
      db.prepare("select corrected_at from correction where entity_id = ?").get(taras)
        ?.corrected_at,
    ).toBe(AT);
  });

  it("is not set by a fix that is refused, nor by a check", () => {
    const { db } = fixture();
    const ivan = id(db, "select id from person where given = 'Іван'");
    expect(() => {
      fixPersonName(db, ivan, "surname", "Шев…", AT);
    }).toThrow();
    checkPerson(db, ivan, true, AT);
    expect(correctedAmong(db, "person", [ivan])).toEqual(new Set());
  });
});

describe("the mark «checked by a human»", () => {
  it("is set by a fix of an item in the same transaction as the value", () => {
    const { db } = fixture();
    const ref = { set: "doubt", id: doubtOf(db, "surname", "Тарас") } as const;
    const person = id(db, "select id from person where given = 'Тарас'");
    expect(marks(db)).toEqual([]);
    fixName(db, ref, "Заицевскій", AT);
    expect(personField(db, person, "surname")).toBe("Заицевскій");
    expect(marks(db)).toEqual([{ kind: "person", entity_id: person, checked_at: AT }]);
  });

  it("is not set by a fix that is refused", () => {
    const { db } = fixture();
    const ref = { set: "doubt", id: doubtOf(db, "surname", "Тарас") } as const;
    expect(() => {
      fixName(db, ref, "Заиц…скій", AT);
    }).toThrow();
    const person = id(db, "select id from person where given = 'Іван'");
    expect(() => {
      fixPersonName(db, person, "given", "Іва?", AT);
    }).toThrow();
    expect(marks(db)).toEqual([]);
  });

  it("is set by a fix of a person without an item: the person and the mentions change", () => {
    const { db } = fixture();
    const person = id(db, "select id from person where given = 'Іван'");
    const before = db.prepare("select status from doubt order by id").all();
    fixPersonName(db, person, "surname", "Шевченко", AT);
    expect(personField(db, person, "surname")).toBe("Шевченко");
    expect(
      db
        .prepare("select text from name_mention where person_id = ? and kind = 'surname'")
        .all(person)
        .map((row) => row.text),
    ).toEqual(["Шевченко"]);
    expect(db.prepare("select status from doubt order by id").all()).toEqual(before);
    expect(verifiedAmong(db, "person", [person])).toEqual(new Set([person]));
  });

  it("is set again by a fix after it was taken away", () => {
    const { db } = fixture();
    const person = id(db, "select id from person where given = 'Іван'");
    setVerified(db, "person", person, AT);
    clearVerified(db, "person", person);
    expect(marks(db)).toEqual([]);
    fixPersonName(db, person, "given", "Йван", "2026-12-04T11:00:00Z");
    expect(marks(db)).toEqual([
      { kind: "person", entity_id: person, checked_at: "2026-12-04T11:00:00Z" },
    ]);
  });

  it("is set and taken away by hand without changing a value; twice is still one mark", () => {
    const { db } = fixture();
    const person = id(db, "select id from person where given = 'Іван'");
    const before = db.prepare("select * from person order by id").all();
    setVerified(db, "person", person, AT);
    setVerified(db, "person", person, "2026-12-04T12:00:00Z");
    expect(marks(db)).toEqual([
      { kind: "person", entity_id: person, checked_at: "2026-12-04T12:00:00Z" },
    ]);
    clearVerified(db, "person", person);
    clearVerified(db, "person", person);
    expect(marks(db)).toEqual([]);
    expect(db.prepare("select * from person order by id").all()).toEqual(before);
  });

  it("is independent of the state of an item: a state does not set it, reopening keeps it", () => {
    const { db } = fixture();
    const ref = { set: "doubt", id: doubtOf(db, "given", "Соломонія") } as const;
    setStatus(db, ref, "unknown");
    expect(marks(db)).toEqual([]);
    fixName(db, ref, "Соломія", AT);
    reopen(db, ref);
    const person = id(db, "select id from person where given = 'Соломія'");
    expect(marks(db)).toEqual([{ kind: "person", entity_id: person, checked_at: AT }]);
  });

  it("is not set by a fix of the text of a segment", () => {
    const { db } = fixture();
    const segment = id(
      db,
      "select segment_id as id from person where given = 'Тарас' and segment_id is not null",
    );
    setSegmentText(db, segment, "Тарасъ Петренко");
    expect(marks(db)).toEqual([]);
  });

  it("fixes several parts with their items at once, or none when one is refused", () => {
    const { db } = fixture();
    const person = id(db, "select id from person where given = 'Петро'");
    const ref = { set: "doubt", id: doubtOf(db, "patronymic", "Петро") } as const;
    const before = db.prepare("select * from person order by id").all();
    expect(() => {
      fixPersonNames(
        db,
        person,
        [
          { part: "given", value: "Петръ" },
          { part: "patronymic", value: "Тарас…", item: ref },
        ],
        AT,
      );
    }).toThrow();
    expect(db.prepare("select * from person order by id").all()).toEqual(before);
    expect(() => {
      fixPersonNames(db, person, [{ part: "surname", value: "Петрів", item: ref }], AT);
    }).toThrow(/can be fixed/);
    fixPersonNames(
      db,
      person,
      [
        { part: "given", value: "Петръ" },
        { part: "patronymic", value: "Тарасовичъ", item: ref },
      ],
      AT,
    );
    expect(personField(db, person, "given")).toBe("Петръ");
    expect(personField(db, person, "patronymic")).toBe("Тарасовичъ");
    expect(db.prepare("select status from doubt where id = ?").get(ref.id)?.status).toBe("fixed");
    expect(marks(db)).toEqual([{ kind: "person", entity_id: person, checked_at: AT }]);
  });
});

describe("setSegmentText", () => {
  function segmentOf(db: DatabaseSync): number {
    return id(
      db,
      "select segment_id as id from person where given = 'Тарас' and segment_id is not null",
    );
  }

  it("changes the text of this segment only", () => {
    const { db } = fixture();
    const segment = segmentOf(db);
    const others = db
      .prepare("select id, text from segment where id <> ? order by id")
      .all(segment);
    const persons = db.prepare("select * from person order by id").all();
    setSegmentText(db, segment, "  Тарасъ Петренко ");
    expect(db.prepare("select text from segment where id = ?").get(segment)?.text).toBe(
      "Тарасъ Петренко",
    );
    expect(
      db.prepare("select id, text from segment where id <> ? order by id").all(segment),
    ).toEqual(others);
    expect(db.prepare("select * from person order by id").all()).toEqual(persons);
  });

  it.each(["", "   "])("refuses the empty text %j and changes nothing", (text) => {
    const { db } = fixture();
    const segment = segmentOf(db);
    const before = db.prepare("select * from segment order by id").all();
    expect(() => {
      setSegmentText(db, segment, text);
    }).toThrow(/empty/);
    expect(db.prepare("select * from segment order by id").all()).toEqual(before);
  });

  it("refuses the same text and a segment that is not in the bank", () => {
    const { db } = fixture();
    const segment = segmentOf(db);
    setSegmentText(db, segment, "Тарасъ");
    expect(() => {
      setSegmentText(db, segment, "Тарасъ");
    }).toThrow(/same/);
    expect(() => {
      setSegmentText(db, 9999, "Тарасъ");
    }).toThrow(/no segment/);
  });
});

describe("checkPerson", () => {
  const personOf = (db: DatabaseSync, given: string): number =>
    id(db, "select id from person where given = ?", given);
  const statuses = (db: DatabaseSync, personId: number): unknown => ({
    doubts: db
      .prepare("select status from doubt where person_id = ? order by id")
      .all(personId)
      .map((row) => row.status),
  });

  it("confirms the open items of a person with the mark, and opens them again without it", () => {
    const { db } = fixture();
    const petro = personOf(db, "Петро");
    expect(statuses(db, petro)).toEqual({ doubts: ["open"] });
    const changed = checkPerson(db, petro, true, AT);
    expect(changed.map((ref) => ref.set)).toEqual(["doubt"]);
    expect(statuses(db, petro)).toEqual({ doubts: ["confirmed"] });
    expect(verifiedAmong(db, "person", [petro])).toEqual(new Set([petro]));
    expect(correctedAmong(db, "person", [petro])).toEqual(new Set());
    checkPerson(db, petro, false, AT);
    expect(statuses(db, petro)).toEqual({ doubts: ["open"] });
    expect(verifiedAmong(db, "person", [petro])).toEqual(new Set());
  });

  it("leaves fixed and unreadable items as they are, and touches no one else", () => {
    const { db } = fixture();
    const taras = personOf(db, "Тарас");
    fixName(db, { set: "doubt", id: doubtOf(db, "surname", "Тарас") }, "Петренків", AT);
    const ivanna = personOf(db, "Ганна");
    setStatus(db, { set: "doubt", id: doubtOf(db, "given", "Ганна") }, "unknown");
    const fixedBefore = statuses(db, taras);
    checkPerson(db, taras, false, AT);
    checkPerson(db, taras, true, AT);
    const on = statuses(db, taras);
    checkPerson(db, taras, false, AT);
    expect(statuses(db, taras)).toEqual(fixedBefore);
    expect(JSON.stringify(on)).not.toContain("open");
    checkPerson(db, ivanna, true, AT);
    checkPerson(db, ivanna, false, AT);
    expect(statuses(db, ivanna)).toMatchObject({ doubts: ["unknown"] });
    expect(() => checkPerson(db, 999, true, AT)).toThrow("no person 999");
  });
});
