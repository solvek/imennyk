// What Gortach shows of a bank: lists, cards, a scan with its markup, and the search over cases.
// The data functions are tested without HTTP; the pages are in gortach-browse.test.ts.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  defaultLayouts,
  eventCard,
  listEvents,
  listPersons,
  listPlaces,
  listScans,
  compareScanNames,
  scanOrder,
  listTies,
  NotInBank,
  PAGE_SIZE,
  personCard,
  placeCard,
  scanImage,
  scanView,
  tieCard,
} from "../../src/gortach/browse.ts";
import { datePhrase, tieWords } from "../../src/gortach/browse-pages.ts";
import { findInCases } from "../../src/gortach/find.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import { fixName } from "../../src/indexing/review.ts";
import { writeModelLayout } from "../../src/markup/bank.ts";
import type { SearchCases } from "../../src/search/cases.ts";
import { diskIndexStore } from "../../src/search/fs.ts";
import { fillMarkupCase, readTwice, type MarkupCase } from "./browse-fixture.ts";

/** When the reviewer acts: a fixed time, never the clock. */
const AT = "2026-12-04T10:00:00Z";

let db: DatabaseSync;
let ids: MarkupCase;

beforeEach(() => {
  db = openCaseDb(":memory:");
  ids = fillMarkupCase(db);
});

afterEach(() => {
  db.close();
});

/** A reading layout `version` of `scan` with one line of text; returns the id of the line. */
function readingLayout(scan: number, version: number, text: string, bank = db): number {
  const layout = Number(
    bank
      .prepare(
        "insert into layout (scan_id, version, origin, created_at) values (?, ?, 'reading', '2026-12-02T09:00:00Z')",
      )
      .run(scan, version).lastInsertRowid,
  );
  return Number(
    bank
      .prepare(
        `insert into segment (layout_id, kind, ord, polygon, x0, y0, x1, y1, text, run_id)
         values (?, 'line', 1, '[[0.1,0.25],[0.9,0.25],[0.9,0.29],[0.1,0.29]]', 0.1, 0.25, 0.9, 0.29, ?, ?)`,
      )
      .run(layout, text, ids.run).lastInsertRowid,
  );
}

describe("lists", () => {
  it("pages through 120 persons by 50, in the order of ids", () => {
    const insert = db.prepare(
      "insert into person (run_id, scan_id, given, surname) values (?, ?, ?, 'Вигаданий')",
    );
    for (let i = 0; i < 112; i += 1) insert.run(ids.run, ids.scans.n2, `Особа${String(i)}`);
    const first = listPersons(db, 1);
    expect(first.total).toBe(120);
    expect(first.pages).toBe(3);
    expect(first.items).toHaveLength(PAGE_SIZE);
    const second = listPersons(db, 2);
    expect(second.page).toBe(2);
    expect(second.items.map((p) => p.id)).toEqual(Array.from({ length: 50 }, (_, i) => 51 + i));
    expect(listPersons(db, 3).items).toHaveLength(20);
    expect(() => listPersons(db, 4)).toThrow(NotInBank);
    expect(() => listPersons(db, 0)).toThrow(NotInBank);
  });

  it("gives an empty list one page", () => {
    const empty = openCaseDb(":memory:");
    expect(listTies(empty, 1)).toEqual({ items: [], total: 0, page: 1, pages: 1 });
    empty.close();
  });

  it("lists every kind with what links it to the rest", () => {
    const scans = listScans(db, 1).items;
    expect(scans.map((s) => [s.name, s.persons, s.events, s.layouts])).toEqual([
      ["n_1", 5, 2, 2],
      ["n_2", 3, 1, 0],
      ["n_3", 0, 0, 0],
    ]);
    const child = listPersons(db, 1).items.find((p) => p.id === ids.persons.child);
    expect(child).toMatchObject({
      label: "Марія",
      gender: "female",
      scan: { name: "n_1" },
      event: { id: ids.events.baptism, type: "baptism", number: "14" },
    });
    const household = listEvents(db, 1).items.find((e) => e.id === ids.events.household);
    expect(household).toMatchObject({
      type: "confession",
      number: "7",
      place: "Селець",
      main: { id: ids.persons.head, label: "Тарас Петренко" },
      members: 3,
    });
    const godparent = listTies(db, 1).items.find((t) => t.type === "godparent");
    expect(godparent).toMatchObject({
      person: { id: ids.persons.godfather, label: "Гнат Коваль" },
      other: { id: ids.persons.child },
      event: ids.events.baptism,
    });
    const places = listPlaces(db, 1).items;
    expect(places.map((p) => [p.name, p.events, p.persons])).toEqual([
      ["Хворостів", 1, 0],
      ["Селець", 1, 0],
    ]);
  });
});

describe("the order of scans", () => {
  it("puts numbers by their value and other names after them", () => {
    expect(["1000", "n_2", "434", "435", "abc", "0007"].toSorted(compareScanNames)).toEqual([
      "0007",
      "434",
      "435",
      "1000",
      "abc",
      "n_2",
    ]);
  });

  it("lists the scans by number and pages the sorted list", () => {
    const bank = openCaseDb(":memory:");
    const insert = bank.prepare(
      "insert into scan (name, url, width, height) values (?, 'u', 10, 10)",
    );
    for (const name of ["1000", "434", "435"]) insert.run(name);
    expect(listScans(bank, 1).items.map((s) => s.name)).toEqual(["434", "435", "1000"]);
    expect(scanOrder(bank).map((s) => s.name)).toEqual(["434", "435", "1000"]);
    for (let n = 1; n <= 60; n += 1) insert.run(String(2000 - n));
    const second = listScans(bank, 2);
    expect(second.total).toBe(63);
    // 434, 435, 1000, then 1940…1999: the second page starts at the 51st, 1987.
    expect(second.items.map((s) => s.name)).toEqual(
      Array.from({ length: 13 }, (_, i) => String(1987 + i)),
    );
    bank.close();
  });
});

describe("cards", () => {
  it("leads from a person to her event, ties, the other person and her place on the scan", () => {
    const card = personCard(db, ids.persons.child);
    expect(card.event?.id).toBe(ids.events.baptism);
    expect(card.segment).toMatchObject({
      kind: "line",
      layout: { version: 2, origin: "reading" },
      text: "Родилась Марія дочь Івана Ковальчук",
    });
    expect(card.ties.map((t) => [t.type, t.side, t.other.id])).toEqual([
      ["child", "person", ids.persons.father],
      ["child", "person", ids.persons.mother],
      ["godparent", "other", ids.persons.godfather],
    ]);
    expect(card.scan).toEqual({ id: ids.scans.n1, name: "n_1" });
  });

  it("gives a name read in a word the text of the word, and a person's doubts", () => {
    const card = personCard(db, ids.persons.father);
    const surname = card.mentions.find((m) => m.kind === "surname");
    expect(surname?.segment).toMatchObject({ kind: "word", text: "Ковальчук" });
    expect(card.doubts).toEqual([
      {
        id: 1,
        element: "surname",
        readText: "Ковальчук",
        variants: "Ковальчик",
        status: "open",
        run: ids.run,
      },
    ]);
  });

  it("takes the text of a segment without text from its nearest ancestor with text", () => {
    // A word without text of the father's line: the text shown is the line's.
    const word = Number(
      db
        .prepare(
          `insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1)
           select layout_id, 'word', id, 9, '[[0.2,0.26],[0.3,0.26],[0.3,0.28],[0.2,0.28]]', 0.2, 0.26, 0.3, 0.28
             from segment where text = 'Родилась Марія дочь Івана Ковальчук'`,
        )
        .run().lastInsertRowid,
    );
    db.prepare("update person set segment_id = ? where id = ?").run(word, ids.persons.mother);
    expect(personCard(db, ids.persons.mother).segment).toMatchObject({
      id: word,
      kind: "word",
      text: "Родилась Марія дочь Івана Ковальчук",
    });
  });

  it("lists the members of a household and the ties of an event", () => {
    const card = eventCard(db, ids.events.household);
    expect(card.members.map((p) => p.label)).toEqual([
      "Тарас Петренко",
      "Соломонія Петренко",
      "Петро Петренко",
    ]);
    expect(card.ties.map((t) => t.type)).toEqual(["spouse", "child"]);
    expect(card.segment).toBeNull();
    const baptism = eventCard(db, ids.events.baptism);
    expect(baptism).toMatchObject({
      dateFrom: "1862-03-04",
      number: "14",
      place: { id: ids.place, name: "Хворостів" },
      main: { id: ids.persons.child },
      segment: { kind: "record", text: null },
    });
  });

  it("shows a tie with both persons and its event, and a place with its events", () => {
    const tie = listTies(db, 1).items[0];
    if (tie === undefined) throw new Error("no tie");
    expect(tieCard(db, tie.id)).toMatchObject({
      type: "child",
      person: { id: ids.persons.child },
      other: { id: ids.persons.father },
      eventRef: { id: ids.events.baptism },
    });
    expect(placeCard(db, ids.place)).toMatchObject({
      name: "Хворостів",
      events: { items: [{ id: ids.events.baptism }], total: 1 },
      persons: { items: [], total: 0 },
    });
  });

  it("does not know an id the bank has not", () => {
    expect(() => personCard(db, 999)).toThrow(NotInBank);
    expect(() => eventCard(db, 999)).toThrow(NotInBank);
    expect(() => tieCard(db, 999)).toThrow(NotInBank);
    expect(() => placeCard(db, 999)).toThrow(NotInBank);
    expect(() => scanView(db, 999)).toThrow(NotInBank);
  });
});

describe("a scan with its markup", () => {
  it("shows the latest reading over the model, its segments in reading order with what points to them", () => {
    const view = scanView(db, ids.scans.n1);
    expect(view.layouts.map((l) => [l.version, l.origin, l.segments])).toEqual([
      [1, "model", 3],
      [2, "reading", 6],
    ]);
    expect(view.shown.map((l) => l.version)).toEqual([2]);
    expect(view.combined).toBe(true);
    expect(view.segments.map((s) => [s.kind, s.depth, s.text])).toEqual([
      ["record", 0, null],
      ["line", 1, "Родилась Марія дочь Івана Ковальчук"],
      ["word", 2, "Ковальчук"],
      ["line", 1, "Восприемник Гнат Коваль"],
      ["record", 0, null],
      ["line", 1, "умеръ Степанъ Ковальчук"],
    ]);
    const [record, line, word] = view.segments;
    // Polygons in fractions of the scan, the frame their bounds.
    expect(line?.polygon).toEqual([
      [0.1, 0.25],
      [0.9, 0.25],
      [0.9, 0.29],
      [0.1, 0.29],
    ]);
    expect(line?.frame).toEqual({ x0: 0.1, y0: 0.25, x1: 0.9, y1: 0.29 });
    expect(line?.layoutVersion).toBe(2);
    expect(record?.links).toEqual([{ kind: "event", id: ids.events.baptism, person: null }]);
    const linePersons = line?.links.filter((l) => l.kind === "person").map((l) => l.id);
    expect(linePersons).toEqual([ids.persons.child, ids.persons.father, ids.persons.mother]);
    expect(word?.links.map((l) => [l.kind, l.person])).toEqual([
      ["mention", ids.persons.father],
      ["doubt", ids.persons.father],
    ]);
    // Persons and events of the scan point to segments of the layout shown.
    expect(view.persons.find((p) => p.id === ids.persons.child)).toEqual({
      id: ids.persons.child,
      label: "Марія",
      segment: line?.id,
      layoutVersion: 2,
    });
    expect(view.events.map((e) => [e.type, e.layoutVersion])).toEqual([
      ["baptism", 2],
      ["death", 2],
    ]);
  });

  it("shows every reading of a scan read by two runs together, each segment of its own layout", () => {
    const two = readTwice(db);
    const view = scanView(db, two.scan);
    expect(view.combined).toBe(true);
    expect(view.shown.map((l) => [l.version, l.origin])).toEqual([
      [2, "reading"],
      [3, "reading"],
    ]);
    expect(view.segments.map((s) => [s.layoutVersion, s.kind, s.text])).toEqual([
      [2, "record", null],
      [2, "line", "Родился Олекса сынъ Дениса Вигаданого"],
      [2, "line", "Восприемница Ксенія Вигадана"],
      [3, "record", null],
      [3, "line", "умеръ Тимофій Вигаданий"],
    ]);
    // Persons of both runs are tied to the segments shown.
    const shownIds = new Set(view.segments.map((s) => s.id));
    for (const person of view.persons) expect(shownIds.has(person.segment ?? -1)).toBe(true);
    const line = view.segments.find((s) => s.text?.startsWith("умеръ") === true);
    expect(line?.links.filter((l) => l.kind === "person").map((l) => l.id)).toEqual([two.second]);
  });

  it("opens one version alone, and a segment of an older reading in the view of all readings", () => {
    const two = readTwice(db);
    const third = scanView(db, two.scan, { version: 3 });
    expect(third.combined).toBe(false);
    expect(third.shown.map((l) => l.version)).toEqual([3]);
    expect(third.persons.find((p) => p.id === two.first)?.layoutVersion).toBe(2);
    expect(third.segments.every((s) => s.layoutVersion === 3)).toBe(true);
    const asked = scanView(db, two.scan, { segment: two.firstLine });
    expect(asked.combined).toBe(true);
    expect(asked.shown.map((l) => l.version)).toEqual([2, 3]);
    expect(asked.selected).toBe(two.firstLine);
    // A segment of the model opens the model alone.
    const model = scanView(db, two.scan, { version: 1 }).segments[0]?.id;
    const modelView = scanView(db, two.scan, { segment: model });
    expect(modelView.shown.map((l) => l.origin)).toEqual(["model"]);
    expect(modelView.combined).toBe(false);
    expect(() => scanView(db, two.scan, { version: 9 })).toThrow(NotInBank);
    // A segment of another scan is not one of this scan.
    expect(() => scanView(db, ids.scans.n2, { segment: two.firstLine })).toThrow(NotInBank);
  });

  it("shows the model's lines without text when the scan has only a model layout", () => {
    writeModelLayout(db, {
      scanId: ids.scans.n3,
      md5: "0123456789abcdef0123456789abcdef",
      width: 600,
      height: 800,
      createdAt: "2026-11-30T10:00:00Z",
      result: {
        tool: "fictional-seg 1",
        segments: [
          {
            key: "s1",
            kind: "line",
            parentKey: null,
            ord: 1,
            polygon: [
              { x: 0.1, y: 0.1 },
              { x: 0.9, y: 0.1 },
              { x: 0.9, y: 0.15 },
              { x: 0.1, y: 0.15 },
            ],
          },
        ],
      },
    });
    const view = scanView(db, ids.scans.n3);
    expect(view.shown.map((l) => l.origin)).toEqual(["model"]);
    // The default view of a scan without readings: the model alone.
    expect(view.combined).toBe(true);
    expect(view.segments.map((s) => [s.kind, s.text])).toEqual([["line", null]]);
  });

  it("shows a scan without markup with what was read on it", () => {
    const view = scanView(db, ids.scans.n2);
    expect(view.layouts).toEqual([]);
    expect(view.shown).toEqual([]);
    expect(view.segments).toEqual([]);
    expect(view.persons.map((p) => [p.label, p.segment])).toEqual([
      ["Тарас Петренко", null],
      ["Соломонія Петренко", null],
      ["Петро Петренко", null],
    ]);
    expect(view.events.map((e) => e.type)).toEqual(["confession"]);
  });

  it("keeps a segment with text but no place in the transcription", () => {
    const layout = Number(
      db
        .prepare(
          "insert into layout (scan_id, version, origin, created_at) values (?, 1, 'reading', '2026-12-02T09:00:00Z')",
        )
        .run(ids.scans.n2).lastInsertRowid,
    );
    db.prepare(
      "insert into segment (layout_id, kind, ord, text) values (?, 'line', 1, 'Тарасъ Петренко 40')",
    ).run(layout);
    const [line] = scanView(db, ids.scans.n2).segments;
    expect(line).toMatchObject({ text: "Тарасъ Петренко 40", polygon: null, frame: null });
  });

  it("shows every reading by default, else the latest model, else the latest manual", () => {
    const l = (version: number, origin: "model" | "reading" | "manual") => ({ version, origin });
    const versions = (layouts: ReturnType<typeof l>[]) =>
      defaultLayouts(layouts).map((layout) => layout.version);
    expect(versions([l(1, "model"), l(2, "reading"), l(3, "model")])).toEqual([2]);
    expect(versions([l(3, "reading"), l(1, "model"), l(2, "reading")])).toEqual([2, 3]);
    expect(versions([l(1, "model"), l(2, "model"), l(3, "manual")])).toEqual([2]);
    expect(versions([l(1, "manual"), l(2, "manual")])).toEqual([2]);
    expect(versions([])).toEqual([]);
  });

  it("takes the image from the raw store, else from an http address, else has none", () => {
    const has = (file: string) => file === "n_1.jpg";
    expect(scanImage({ name: "n_1", url: "https://example.org/n_1.jpg" }, has)).toEqual({
      kind: "raw",
      file: "n_1.jpg",
    });
    expect(scanImage({ name: "n_3", url: "https://example.org/n_3.jpg" }, has)).toEqual({
      kind: "url",
      url: "https://example.org/n_3.jpg",
    });
    expect(scanImage({ name: "n_2", url: "local copy" }, has)).toBeNull();
  });
});

describe("search over cases", () => {
  let dir: string;
  const KEYS = ["ДАЖО-1-1-1", "ДАЖО-1-1-2"];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "gortach-find-"));
    for (const key of KEYS) {
      const bank = openCaseDb(join(dir, key, "bank.sqlite"));
      fillMarkupCase(bank);
      bank.close();
    }
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const cases = (): SearchCases => ({
    keys: KEYS,
    openBank: (key) => openCaseDb(join(dir, key, "bank.sqlite")),
    indexes: diskIndexStore((key) => join(dir, key)),
  });

  it("finds a Cyrillic surname written in Latin letters in both cases", () => {
    const result = findInCases(cases(), { text: "Kowalczuk Іван", kind: "person" });
    expect(result.rebuilt).toEqual(KEYS);
    expect(result.hits.map((h) => [h.case, h.label])).toEqual([
      ["ДАЖО-1-1-1", "Іван Ковальчук"],
      ["ДАЖО-1-1-2", "Іван Ковальчук"],
    ]);
    // A hit knows its scan and segment: the card and the place on the scan.
    expect(result.hits[0]).toMatchObject({ kind: "person", scan: { name: "n_1" } });
    expect(result.hits[0]?.segment).not.toBeNull();
  });

  it("searches one case when one is named, and builds nothing twice", () => {
    findInCases(cases(), { text: "Ковальчук" });
    const result = findInCases(cases(), { text: "Ковальчук", case: "ДАЖО-1-1-2" });
    expect(result.rebuilt).toEqual([]);
    expect(new Set(result.hits.map((h) => h.case))).toEqual(new Set(["ДАЖО-1-1-2"]));
  });

  it("builds a stale index again after the bank changed, and finds the new value only", () => {
    findInCases(cases(), { text: "Ковальчук" });
    const bank = openCaseDb(join(dir, "ДАЖО-1-1-1", "bank.sqlite"));
    fixName(bank, { set: "doubt", id: 1 }, "Ковальський", AT);
    bank.close();
    const result = findInCases(cases(), { text: "Ковальський", kind: "person" });
    expect(result.rebuilt).toEqual(["ДАЖО-1-1-1"]);
    expect(result.hits.map((h) => [h.case, h.label])).toEqual([["ДАЖО-1-1-1", "Іван Ковальський"]]);
  });

  it("finds the text of every reading of a scan, and no copy kept in a model layout", () => {
    const bank = openCaseDb(join(dir, "ДАЖО-1-1-1", "bank.sqlite"));
    readTwice(bank);
    readingLayout(1, 3, "Родилась Марія дочь Івана Ковальчука", bank);
    // A model layout with text (not written so today) is not shown while readings are.
    bank
      .prepare(
        `insert into segment (layout_id, kind, ord, text)
         select id, 'line', 9, 'Родилась Марія у моделі' from layout where scan_id = 1 and version = 1`,
      )
      .run();
    bank.close();
    const born = findInCases(cases(), { text: "Родилась", kind: "segment", case: KEYS[0] });
    expect(born.hits.map((h) => h.label).toSorted()).toEqual([
      "Родилась Марія дочь Івана Ковальчук",
      "Родилась Марія дочь Івана Ковальчука",
    ]);
    const older = findInCases(cases(), { text: "Олекса", kind: "segment", case: KEYS[0] });
    expect(older.hits.map((h) => h.label)).toEqual(["Родился Олекса сынъ Дениса Вигаданого"]);
  });

  it("finds nothing for an empty query and refuses a case without a bank", () => {
    expect(findInCases(cases(), { text: "  " })).toEqual({ hits: [], rebuilt: [] });
    expect(() => findInCases(cases(), { text: "Іван", case: "ДАЖО-9" })).toThrow();
  });
});

describe("labels", () => {
  it("writes a date as it was written: a year, a month, a day or a span, a qualifier in words", () => {
    expect(datePhrase("1874-01-01", "1874-12-31", "exact")).toBe("1874");
    expect(datePhrase("1874-02-01", "1874-02-28", "exact")).toBe("1874-02");
    expect(datePhrase("1876-02-01", "1876-02-29", null)).toBe("1876-02");
    expect(datePhrase("1874-02-01", "1874-02-27", "exact")).toBe("1874-02-01 – 1874-02-27");
    expect(datePhrase("1862-03-04", "1862-03-04", "exact")).toBe("1862-03-04");
    expect(datePhrase("1862-03-04", null, "about")).toBe("1862-03-04 (близько)");
    expect(datePhrase("1860-01-01", "1860-12-31", "calculated")).toBe("1860 (обчислено)");
    expect(datePhrase(null, null, null)).toBeNull();
  });

  it("names the type of a tie for the gender of its person", () => {
    const tie = (type: string, personGender: string | null) => ({
      type,
      relation: null,
      personGender,
    });
    expect(tieWords(tie("godparent", "female"))).toBe("хрещена");
    expect(tieWords(tie("godparent", "male"))).toBe("хрещений");
    expect(tieWords(tie("godparent", null))).toBe("хрещений чи хрещена");
    expect(tieWords({ type: "kin", relation: "дядько", personGender: "male" })).toBe(
      "родич (дядько)",
    );
  });
});
