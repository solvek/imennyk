import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { EMPTY_BASE, loadBase } from "../../src/dictionary/base.ts";
import { caseSnapshotStore } from "../../src/dictionary/fs.ts";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { runIndexing } from "../../src/indexing/command.ts";
import { addSource, normalizeCallno, parsePeriod, periodOf } from "../../src/indexing/source.ts";
import { checkBank } from "../../src/submit/check.ts";
import { allThree, buildSnapshot, SOURCES, storeWith } from "../dictionary/fixtures.ts";

const NEW_CASE = {
  repository: "Державний архів Вигаданої області",
  abbr: "ДАВО",
  callno: "1/77/1234",
  title: "Сповідний розпис с. Нижня Вигадка",
  type: "confession",
  period: "1850",
} as const;

function sources(db: DatabaseSync) {
  return selectRows(
    db,
    z.object({
      id: z.number(),
      repo_id: z.number().nullable(),
      type: z.string(),
      period_from: z.string().nullable(),
      period_to: z.string().nullable(),
      title: z.string(),
      callno: z.string().nullable(),
      url: z.string().nullable(),
    }),
    "select id, repo_id, type, period_from, period_to, title, callno, url from source order by id",
  );
}

function repositories(db: DatabaseSync) {
  return selectRows(
    db,
    z.object({ id: z.number(), type: z.string(), name: z.string(), abbr: z.string().nullable() }),
    "select id, type, name, abbr from repository order by id",
  );
}

describe("the period", () => {
  it("is written in full days, as the loading of Predok reads it", () => {
    expect(parsePeriod("1850")).toEqual({ from: "1850-01-01", to: "1850-12-31" });
    expect(parsePeriod("1852-02")).toEqual({ from: "1852-02-01", to: "1852-02-29" });
    expect(parsePeriod("1851-02")).toEqual({ from: "1851-02-01", to: "1851-02-28" });
    expect(parsePeriod("1850-03-05")).toEqual({ from: "1850-03-05", to: "1850-03-05" });
    expect(parsePeriod("1850..1852-06")).toEqual({ from: "1850-01-01", to: "1852-06-30" });
    expect(parsePeriod("1850-1852")).toEqual({ from: "1850-01-01", to: "1852-12-31" });
  });

  it("refuses a period it cannot read or that ends before it starts", () => {
    for (const bad of ["1850-13", "1850-02-30", "185", "1852..1850", "1850 р.", "1850..", ""]) {
      expect(() => parsePeriod(bad), bad).toThrow(/period/);
    }
  });
});

describe("the period of a snapshot", () => {
  it("keeps an open bound open and refuses a bound that is not a date", () => {
    expect(periodOf("1852-02", null)).toEqual({ from: "1852-02-01", to: null });
    expect(periodOf(null, "1852-02")).toEqual({ from: null, to: "1852-02-29" });
    expect(periodOf("1850", "1850")).toEqual({ from: "1850-01-01", to: "1850-12-31" });
    expect(() => periodOf("1850..1852", null)).toThrow(/«1850..1852»/);
    expect(() => periodOf("1853", "1850")).toThrow(/ends before/);
  });
});

describe("the call number", () => {
  it("takes the form of ddb: parts by slashes, no spaces, no leading zeros", () => {
    expect(normalizeCallno("01/077/1234")).toBe("1/77/1234");
    expect(normalizeCallno("Р-6129/15/138")).toBe("Р-6129/15/138");
    expect(normalizeCallno("5//12")).toBe("5//12");
    expect(normalizeCallno("35/3/2/+")).toBe("35/3/2/+");
    for (const bad of ["1-77-1234", "1 / 77 / 1234", "1/77", "/77/1", "1/2/3/4/5"]) {
      expect(() => normalizeCallno(bad), bad).toThrow(/call number/);
    }
  });
});

describe("addSource", () => {
  it("writes a case Predok does not know with its repository, and pack finds the source", () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-source-"));
    const path = join(dir, "bank.sqlite");
    const db = openCaseDb(path);
    const header = (): Uint8Array => new Uint8Array(readFileSync(path).subarray(0, 100));
    expect(checkBank(db, header(), undefined).problems.map((p) => p.message)).toContain(
      "the bank has no source (source)",
    );
    const added = addSource(db, EMPTY_BASE, NEW_CASE);
    expect(added).toEqual({ source: 1, repository: 1, added: true });
    expect(repositories(db)).toEqual([
      { id: 1, type: "archive", name: NEW_CASE.repository, abbr: "ДАВО" },
    ]);
    expect(sources(db)).toEqual([
      {
        id: 1,
        repo_id: 1,
        type: "confession",
        period_from: "1850-01-01",
        period_to: "1850-12-31",
        title: NEW_CASE.title,
        callno: "1/77/1234",
        url: null,
      },
    ]);
    expect(checkBank(db, header(), undefined).problems.map((p) => p.message)).not.toContain(
      "the bank has no source (source)",
    );
    db.close();
  });

  it("gives the same id for the same case, refuses the same call number with other fields", () => {
    const db = openCaseDb(":memory:");
    const first = addSource(db, EMPTY_BASE, NEW_CASE);
    expect(addSource(db, EMPTY_BASE, { ...NEW_CASE, callno: "01/77/1234" })).toEqual({
      ...first,
      added: false,
    });
    expect(() => addSource(db, EMPTY_BASE, { ...NEW_CASE, title: "Інша назва" })).toThrow(
      /already.*title/s,
    );
    // Another case of the same repository: the repository is not doubled, also by its abbreviation.
    const other = addSource(db, EMPTY_BASE, {
      ...NEW_CASE,
      repository: "ДАВО",
      callno: "1/77/1235",
    });
    expect(other).toEqual({ source: 2, repository: 1, added: true });
    expect(repositories(db)).toHaveLength(1);
    expect(sources(db)).toHaveLength(2);
  });

  it("refuses an unknown type, a missing field and an address that is not http(s)", () => {
    const db = openCaseDb(":memory:");
    expect(() => addSource(db, EMPTY_BASE, { ...NEW_CASE, type: "metric" })).toThrow(/confession/);
    expect(() => addSource(db, EMPTY_BASE, { ...NEW_CASE, repositoryType: "other" })).toThrow(
      /archive/,
    );
    expect(() => addSource(db, EMPTY_BASE, { ...NEW_CASE, title: " " })).toThrow(/title/);
    expect(() => addSource(db, EMPTY_BASE, { ...NEW_CASE, url: "ftp://x" })).toThrow(/http/);
    expect(sources(db)).toEqual([]);
    expect(repositories(db)).toEqual([]);
  });

  it("takes a repository of a snapshot by its abbreviation, with its id of Predok", () => {
    const db = openCaseDb(":memory:");
    const added = addSource(db, loadBase(allThree()), {
      repository: "Даво",
      callno: "1/77/9999",
      title: NEW_CASE.title,
      type: NEW_CASE.type,
      period: NEW_CASE.period,
    });
    expect(added.added).toBe(true);
    expect(repositories(db)).toEqual([
      { id: 1, type: "archive", name: "Державний архів Вигаданої області", abbr: "ДАВО" },
    ]);
    expect(
      selectRows(
        db,
        z.object({ kind: z.string(), ddb_id: z.number() }),
        "select kind, ddb_id from ddb_map",
      ),
    ).toEqual([{ kind: "repository", ddb_id: 3 }]);
  });

  it("maps a repository of a snapshot the bank already has, whatever the case of the letters", () => {
    const db = openCaseDb(":memory:");
    db.exec(
      "insert into repository (type, name, abbr) values ('archive', 'державний архів вигаданої області', null)",
    );
    const added = addSource(db, loadBase(allThree()), { ...NEW_CASE, callno: "1/77/9999" });
    expect(added).toEqual({ source: 1, repository: 1, added: true });
    expect(repositories(db)).toHaveLength(1);
    expect(
      selectRows(
        db,
        z.object({ kind: z.string(), local_id: z.number(), ddb_id: z.number() }),
        "select kind, local_id, ddb_id from ddb_map",
      ),
    ).toEqual([{ kind: "repository", local_id: 1, ddb_id: 3 }]);
  });

  it("sends a case a snapshot already has to `source <S…>`", () => {
    const db = openCaseDb(":memory:");
    // The same case as S812, its call number written in the form of ddb.
    const base = loadBase(
      storeWith([
        {
          ...buildSnapshot(
            "sources",
            "P256",
            SOURCES.map((record) =>
              record.t === "source" ? { ...record, callno: "1/77/1234" } : record,
            ),
          ),
          kind: "sources",
        },
      ]),
    );
    expect(() => addSource(db, base, NEW_CASE)).toThrow(/indexing source .*S812/);
    expect(sources(db)).toEqual([]);
  });
});

describe("indexing source-add", () => {
  it("writes the case from the command line and prints one JSON object", () => {
    const home = mkdtempSync(join(tmpdir(), "imennyk-source-cli-"));
    const caseDir = join(home, "case");
    mkdirSync(caseDir);
    const out: string[] = [];
    const err: string[] = [];
    const run = (argv: string[]): number =>
      runIndexing(argv, {
        cwd: home,
        env: {},
        home,
        stdout: (text) => out.push(text),
        stderr: (text) => err.push(text),
        now: () => "2026-12-02T00:00:00.000Z",
        procedureSha: () => undefined,
      });
    const args = [
      "source-add",
      caseDir,
      "--repository",
      NEW_CASE.repository,
      "--abbr",
      "ДАВО",
      "--callno",
      "1/77/1234",
      "--title",
      NEW_CASE.title,
      "--type",
      "confession",
      "--period",
      "1850",
    ];
    expect(run([...args, "--json"])).toBe(0);
    expect(JSON.parse(out.join(""))).toEqual({ source: 1, repository: 1, added: true });
    out.length = 0;
    expect(run(args)).toBe(0);
    expect(out.join("")).toContain("is already in the bank");
    expect(run(["source-add", caseDir, "--title", "x"])).toBe(1);
    expect(err.join("")).toMatch(/--repository/);
    const db = openCaseDb(join(caseDir, "bank.sqlite"));
    expect(sources(db)).toHaveLength(1);
    expect(loadBase(caseSnapshotStore(caseDir))).toEqual(EMPTY_BASE);
    out.length = 0;
    expect(run(["source-add", "--help"])).toBe(0);
    expect(out.join("")).toMatch(/usage: indexing source-add/);
  });
});
