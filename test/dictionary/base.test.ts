import type { DatabaseSync } from "node:sqlite";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { adoptSource, matchPlace } from "../../src/dictionary/bank.ts";
import { EMPTY_BASE, loadBase } from "../../src/dictionary/base.ts";
import { ddbNumber, parseSnapshot } from "../../src/dictionary/snapshot.ts";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { caseHints, formatHints } from "../../src/indexing/hints.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { readingSchema } from "../../src/indexing/reading.ts";
import { startRun } from "../../src/indexing/run.ts";
import { alignSurnames, surnamesOf } from "../../src/read/dictionary.ts";
import { z } from "zod";
import { allThree, buildSnapshot, memoryStore, storeWith, PLACES, SURNAMES } from "./fixtures.ts";

const box = { x: 10, y: 10, w: 100, h: 15 };

function freshCase(): { db: DatabaseSync; run: number } {
  const db = openCaseDb(":memory:");
  db.exec("insert into scan (name, url, width, height) values ('1', 'u', 2000, 2000)");
  db.exec("insert into scan (name, url, width, height) values ('2', 'u', 2000, 2000)");
  const run = startRun(db, { startedAt: "2026-12-01T10:00:00Z", model: "m1" });
  return { db, run };
}

function reading(scan: string, places: { key: string; name: string; type?: string }[]) {
  return {
    scan,
    year: 1850,
    places,
    households: [
      {
        key: "h",
        place: places[0]?.key,
        members: [{ key: `p${scan}`, head: true, given: "Іван", surname: "Вигаданенко", box }],
      },
    ],
    dictionary: [{ kind: "surname", word: "Тестенко", canon: "Тестенків" }],
  };
}

function ddbMap(db: DatabaseSync) {
  return selectRows(
    db,
    z.object({ kind: z.string(), local_id: z.number(), ddb_id: z.number() }),
    "select kind, local_id, ddb_id from ddb_map order by kind, local_id",
  );
}

describe("the snapshot file", () => {
  it("reads the records it knows and skips unknown kinds and fields", () => {
    const snapshot = parseSnapshot(buildSnapshot("places", "P256", PLACES).bytes);
    expect(snapshot.kind).toBe("places");
    expect(snapshot.places.map((place) => place.id)).toEqual(["P40", "P256", "P301", "P302"]);
    expect(snapshot.places[3]).toEqual({
      id: "P302",
      form: "Нижня Вигадка",
      variants: [],
      type: "hamlet",
      parent: "P256",
    });
    const surnames = parseSnapshot(buildSnapshot("surnames", "P256", SURNAMES).bytes);
    expect(surnames.surnames).toHaveLength(2);
  });

  it("leaves a place of an unknown type without a type, and works without years", () => {
    const snapshot = parseSnapshot(
      buildSnapshot("places", "P256", [
        { t: "place", id: "P9", form: "Хутір", variants: [], type: "khutir", parent: null },
      ]).bytes,
    );
    expect(snapshot.places[0]?.type).toBeNull();
  });

  it("refuses a file that is not a snapshot", () => {
    expect(() => parseSnapshot(new Uint8Array([1, 2, 3]))).toThrow(/gzip/);
    expect(() => parseSnapshot(gzipSync('{"format":"other"}\n'))).toThrow();
  });

  it("turns public ids into the numbers of ddb_map by the rule of Predok", () => {
    expect(ddbNumber("P256")).toBe(256);
    expect(ddbNumber("S812")).toBe(812);
    expect(ddbNumber("P4294967295")).toBe(-1);
    expect(ddbNumber("R2147483648")).toBe(-2147483648);
    expect(ddbNumber("S2147483648")).toBe(2147483648);
    expect(ddbNumber("S18446744073709551615")).toBe(-1);
    expect(ddbNumber("256")).toBeUndefined();
  });
});

describe("the base under the dictionary of the case", () => {
  it("is empty without snapshots, and the case works as before", () => {
    const { db, run } = freshCase();
    expect(loadBase(memoryStore())).toEqual(EMPTY_BASE);
    const result = ingestReading(db, run, reading("1", [{ key: "v", name: "Вигадане" }]), {
      base: loadBase(memoryStore()),
    });
    expect(result.placesMapped).toBe(0);
    expect(ddbMap(db)).toEqual([]);
    expect(caseHints(db, { base: EMPTY_BASE })).toEqual(caseHints(db));
  });

  it("puts the words of Predok under those of the case; a word of the case overrides", () => {
    const { db, run } = freshCase();
    ingestReading(db, run, reading("1", []));
    const hints = caseHints(db, { base: loadBase(allThree()) });
    const surnames = hints.dictionary.filter((entry) => entry.kind === "surname");
    expect(surnames).toEqual([
      { kind: "surname", word: "Тестенко", canon: "Тестенків", note: null },
      { kind: "surname", word: "Вигаданенко", canon: null, note: "Predok", origin: "predok" },
      {
        kind: "surname",
        word: "Wygadanenko",
        canon: "Вигаданенко",
        note: "Predok",
        origin: "predok",
      },
      {
        kind: "surname",
        word: "Выгаданенко",
        canon: "Вигаданенко",
        note: "Predok",
        origin: "predok",
      },
    ]);
    expect(hints.dictionary).toContainEqual({
      kind: "place",
      word: "Нижня Вигадка",
      canon: null,
      note: "Predok P302 hamlet",
      origin: "predok",
    });
    expect(formatHints(hints)).toContain("surname\tWygadanenko\tВигаданенко\tPredok");
    expect(caseHints(db, { kind: "given", base: loadBase(allThree()) }).dictionary).toEqual([]);
  });

  it("lets reading align a surname to a surname of Predok", () => {
    const { db } = freshCase();
    const surnames = surnamesOf(caseHints(db, { base: loadBase(allThree()) }));
    expect(surnames).toContain("Вигаданенко");
    expect(surnames).not.toContain("Выгаданенко");
    const aligned = alignSurnames(
      readingSchema.parse({
        scan: "1",
        year: 1850,
        events: [
          {
            key: "e",
            type: "birth",
            members: [{ key: "a", main: true, given: "Іван", surname: "Вигаданенка", box }],
          },
        ],
      }),
      surnames,
    );
    expect(aligned.events[0]?.members[0]?.surname).toBe("Вигаданенко");
  });
});

describe("ids of Predok in ddb_map", () => {
  it("maps a place that matches one place of a snapshot", () => {
    const { db, run } = freshCase();
    const result = ingestReading(
      db,
      run,
      reading("1", [
        { key: "a", name: "Нижня Вигадка" },
        { key: "b", name: "Вигадане" },
        { key: "c", name: "Wygadane", type: "settlement" },
        { key: "d", name: "Невідоме" },
      ]),
      { base: loadBase(allThree()) },
    );
    expect(result.placesMapped).toBe(2);
    const ids = selectRows(
      db,
      z.object({ id: z.number(), name: z.string() }),
      "select id, name from place order by id",
    );
    const idOf = (name: string) => ids.find((row) => row.name === name)?.id;
    expect(ddbMap(db)).toEqual([
      { kind: "place", local_id: idOf("Нижня Вигадка"), ddb_id: 302 },
      { kind: "place", local_id: idOf("Wygadane"), ddb_id: 301 },
    ]);
  });

  it("does not map two places of the same name when the type is not read", () => {
    const base = loadBase(allThree());
    expect(matchPlace(base, "Вигадане", null, null)).toBeUndefined();
    expect(matchPlace(base, "Вигадане", "parish", null)?.id).toBe("P256");
    expect(matchPlace(base, "Вигадка", null, "Нижня Вигадка")?.id).toBe("P302");
  });

  it("adds a source of a snapshot once, with its repository", () => {
    const { db } = freshCase();
    const base = loadBase(allThree());
    const first = adoptSource(db, base, "S812");
    const again = adoptSource(db, base, "S812");
    expect(first.added).toBe(true);
    expect(again).toEqual({ ...first, added: false });
    expect(ddbMap(db)).toEqual([
      { kind: "repository", local_id: first.repository, ddb_id: 3 },
      { kind: "source", local_id: first.source, ddb_id: 812 },
    ]);
    const source = selectRows(
      db,
      z.object({
        title: z.string(),
        callno: z.string(),
        type: z.string(),
        period_from: z.string(),
        period_to: z.string(),
      }),
      "select title, callno, type, period_from, period_to from source",
    );
    expect(source).toEqual([
      {
        title: "Сповідний розпис с. Вигадане, 1850",
        callno: "1-77-1234",
        type: "confession",
        period_from: "1850-01-01",
        period_to: "1850-12-31",
      },
    ]);
    expect(() => adoptSource(db, base, "S9")).toThrow(/no source S9/);
  });

  it("takes the repository the bank already has by name and maps it, without a twin (Z2-06)", () => {
    const { db } = freshCase();
    // As `indexing:pull` of Predok leaves it: the repository without a mapping, the abbreviation
    // in another case.
    db.exec(
      "insert into repository (type, name, abbr) values ('archive', 'державний архів вигаданої області', 'Даво')",
    );
    const adopted = adoptSource(db, loadBase(allThree()), "S812");
    expect(adopted).toEqual({ source: 1, repository: 1, added: true });
    expect(selectRows(db, z.object({ id: z.number() }), "select id from repository")).toEqual([
      { id: 1 },
    ]);
    expect(ddbMap(db)).toEqual([
      { kind: "repository", local_id: 1, ddb_id: 3 },
      { kind: "source", local_id: 1, ddb_id: 812 },
    ]);
  });

  it("writes a new repository when the namesake of the bank is another one of Predok", () => {
    const { db } = freshCase();
    db.exec(
      "insert into repository (type, name, abbr) values ('archive', 'Державний архів Вигаданої області', null)",
    );
    db.exec("insert into ddb_map (kind, local_id, ddb_id) values ('repository', 1, 7)");
    const adopted = adoptSource(db, loadBase(allThree()), "S812");
    expect(adopted).toEqual({ source: 1, repository: 2, added: true, namesake: 1 });
    expect(ddbMap(db)).toEqual([
      { kind: "repository", local_id: 1, ddb_id: 7 },
      { kind: "repository", local_id: 2, ddb_id: 3 },
      { kind: "source", local_id: 1, ddb_id: 812 },
    ]);
  });

  it("writes the period of a snapshot in days and a repository without a type as an archive", () => {
    const { db } = freshCase();
    const base = loadBase(
      storeWith([
        {
          ...buildSnapshot("sources", "P256", [
            { t: "repository", id: "R4", form: "Вигаданий парафіяльний архів" },
            {
              t: "source",
              id: "S900",
              form: "Метрична книга, 1851–1852",
              type: "register",
              period: ["1851-03", "1852"],
              repository: "R4",
            },
            { t: "source", id: "S901", form: "Від року", period: ["1852-02", null] },
            { t: "source", id: "S902", form: "Нечитний період", period: ["невідомо", "1853"] },
          ]),
          kind: "sources",
        },
      ]),
    );
    adoptSource(db, base, "S900");
    adoptSource(db, base, "S901");
    expect(() => adoptSource(db, base, "S902")).toThrow(/S902.*«невідомо»/s);
    expect(
      selectRows(
        db,
        z.object({ period_from: z.string().nullable(), period_to: z.string().nullable() }),
        "select period_from, period_to from source order by id",
      ),
    ).toEqual([
      { period_from: "1851-03-01", period_to: "1852-12-31" },
      { period_from: "1852-02-01", period_to: null },
    ]);
    expect(selectRows(db, z.object({ type: z.string() }), "select type from repository")).toEqual([
      { type: "archive" },
    ]);
  });
});
