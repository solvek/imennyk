// The search index of one case on a fictional bank.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { openCaseDb, SCHEMA_VERSION } from "../../src/indexing/db.ts";
import {
  buildIndex,
  indexState,
  IndexNotFresh,
  searchCase,
  searchIndex,
  type Hit,
} from "../../src/search/index.ts";
import { BankVersionMismatch, readBank } from "../../src/search/source.ts";
import { fillFictionalBank } from "./fixtures.ts";

function setup(): {
  bank: DatabaseSync;
  index: DatabaseSync;
  ids: ReturnType<typeof fillFictionalBank>;
} {
  const bank = openCaseDb(":memory:");
  const ids = fillFictionalBank(bank);
  const index = new DatabaseSync(":memory:");
  buildIndex(bank, index);
  return { bank, index, ids };
}

const find = (index: DatabaseSync, query: string, kinds?: Hit["kind"][]): Hit[] =>
  searchIndex(index, "ДАЖО-1-1-1", query, { kinds });

/** Every row of every table of a database, to compare two databases. */
function dumpTables(db: DatabaseSync, tables: readonly string[]): string {
  return JSON.stringify(
    tables.map((table) => db.prepare(`select * from ${table} order by 1`).all()),
  );
}

describe("buildIndex", () => {
  it("counts what it indexed and writes nothing to the bank", () => {
    const bank = openCaseDb(":memory:");
    fillFictionalBank(bank);
    const tables = ["person", "place", "event", "segment", "name_mention", "doubt", "dict_entry"];
    const before = dumpTables(bank, tables);
    const summary = buildIndex(bank, new DatabaseSync(":memory:"));
    expect(summary.counts).toEqual({ person: 4, place: 1, event: 1, segment: 2 });
    expect(dumpTables(bank, tables)).toBe(before);
    expect(bank.prepare("pragma user_version").get()).toEqual({ user_version: SCHEMA_VERSION });
  });

  it("gives the same index from the same bank", () => {
    const { bank, index } = setup();
    const other = new DatabaseSync(":memory:");
    const first = buildIndex(bank, other);
    const second = buildIndex(bank, index);
    expect(second).toEqual(first);
    expect(dumpTables(index, ["entry", "meta"])).toBe(dumpTables(other, ["entry", "meta"]));
  });

  it("gives the same results after the index is dropped and built again", () => {
    const { bank, index } = setup();
    const queries = ["Ковальчук", "Kowalczuk", "Хворост", "хрещення 1862", "дочь Іван", "Мар"];
    const before = queries.map((q) => find(index, q));
    index.close();
    const fresh = new DatabaseSync(":memory:");
    buildIndex(bank, fresh);
    expect(queries.map((q) => find(fresh, q))).toEqual(before);
    // Rebuilding in place over an old index gives the same too.
    buildIndex(bank, fresh);
    expect(queries.map((q) => find(fresh, q))).toEqual(before);
  });
});

describe("searchIndex", () => {
  it.each(["Ковальчук", "ковалчук", "Kowalczuk", "Kovalchuk"])(
    "finds a person by the spelling %s",
    (query) => {
      const { index, ids } = setup();
      const persons = find(index, query, ["person"]).map((hit) => hit.id);
      expect(persons).toEqual(expect.arrayContaining([ids.ivan, ids.maria, ids.petro]));
      expect(persons).not.toContain(ids.koval);
    },
  );

  it("puts the exact spelling above the skeleton", () => {
    const { index, ids } = setup();
    const persons = find(index, "Ковалчук", ["person"]);
    expect(persons[0]?.id).toBe(ids.petro);
    expect(persons.map((hit) => hit.id)).toContain(ids.ivan);
  });

  it("finds a person by a form read in the document, a doubt and the case dictionary", () => {
    const { index, ids } = setup();
    expect(find(index, "Ковалів").map((hit) => hit.id)).toEqual([ids.koval]);
    expect(find(index, "Ковальчик", ["person"]).map((hit) => hit.id)).toEqual([ids.ivan]);
    expect(find(index, "Игнатий").map((hit) => hit.id)).toEqual([ids.koval]);
    expect(find(index, "ремісник").map((hit) => hit.id)).toEqual([ids.ivan]);
  });

  it("finds a person with all the words of the query only", () => {
    const { index, ids } = setup();
    expect(find(index, "Марія Ковальчук", ["person"]).map((hit) => hit.id)).toEqual([ids.maria]);
    expect(find(index, "Гнат Ковальчук", ["person"])).toEqual([]);
  });

  it("links a hit to the case, the scan and the segment", () => {
    const { index, ids } = setup();
    const hit = find(index, "Іван Петрович", ["person"])[0];
    expect(hit).toMatchObject({
      kind: "person",
      case: "ДАЖО-1-1-1",
      id: ids.ivan,
      label: "Іван Петрович Ковальчук",
      scan: { id: ids.scan, name: "n_1" },
      segment: ids.line,
      run: ids.run,
    });
  });

  it("finds a place by the start of its name, not by the middle", () => {
    const { index, ids } = setup();
    expect(find(index, "Хворост", ["place"]).map((hit) => hit.id)).toEqual([ids.place]);
    expect(find(index, "Khvorostiv", ["place"]).map((hit) => hit.id)).toEqual([ids.place]);
    expect(find(index, "ворост")).toEqual([]);
  });

  it("finds an event by its type in either language and its year", () => {
    const { index, ids } = setup();
    for (const query of ["хрещення 1862", "baptism 1862", "хрещення Хворостів Марія"]) {
      expect(find(index, query, ["event"]).map((hit) => hit.id)).toEqual([ids.baptism]);
    }
    expect(find(index, "хрещення 1863")).toEqual([]);
    expect(find(index, "хрещення", ["event"])[0]?.label).toBe(
      "хрещення 1862 № 14, Хворостів, Марія Іванівна Ковальчук",
    );
  });

  it("finds a line of the transcription", () => {
    const { index, ids } = setup();
    const hits = find(index, "дочь Іван", ["segment"]);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({
      kind: "segment",
      id: ids.line,
      segment: ids.line,
      label: "Родилась Марія дочь Івана Ковальчука",
    });
  });

  it("keeps to the kinds asked for", () => {
    const { index } = setup();
    expect(new Set(find(index, "Хворост").map((hit) => hit.kind))).toEqual(
      new Set(["place", "event", "segment"]),
    );
    expect(find(index, "Хворост", ["place"]).every((hit) => hit.kind === "place")).toBe(true);
  });

  it("keeps to the limit and finds nothing for an empty query", () => {
    const { index } = setup();
    expect(searchIndex(index, "k", "Ковальчук", { limit: 2 })).toHaveLength(2);
    expect(find(index, "  ,, ")).toEqual([]);
    expect(() => searchIndex(index, "k", "x", { limit: 0 })).toThrow(/limit/u);
  });
});

describe("indexState", () => {
  it("is missing without an index and fresh right after building", () => {
    const { bank, index } = setup();
    expect(indexState(bank, undefined).state).toBe("missing");
    expect(indexState(bank, new DatabaseSync(":memory:")).state).toBe("missing");
    expect(indexState(bank, index)).toMatchObject({ state: "fresh", reason: null });
  });

  it("finds the index stale when a surname was fixed, and gives none of the old data", () => {
    const { bank, index, ids } = setup();
    bank.prepare("update person set surname = 'Шевчук' where id = ?").run(ids.petro);
    expect(indexState(bank, index)).toMatchObject({ state: "stale", reason: "bank" });
    expect(() => searchCase(bank, index, "k", "Ковалчук")).toThrow(IndexNotFresh);
    buildIndex(bank, index);
    expect(searchCase(bank, index, "k", "Шевчук").map((hit) => hit.id)).toEqual([ids.petro]);
  });

  it("is not stale after a change the index does not hold", () => {
    const { bank, index } = setup();
    bank.prepare("update run set note = 'checked'").run();
    expect(indexState(bank, index).state).toBe("fresh");
  });

  it("finds an index of another format stale", () => {
    const { bank, index } = setup();
    index.prepare("update meta set value = '0' where key = 'format'").run();
    expect(indexState(bank, index)).toMatchObject({ state: "stale", reason: "format" });
  });

  it("refuses a bank of another schema version", () => {
    const bank = new DatabaseSync(":memory:");
    bank.exec("pragma user_version = 18");
    expect(() => readBank(bank)).toThrow(BankVersionMismatch);
  });
});
