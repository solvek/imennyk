// Search indexes of many cases on disk, and the command `search`, run inside the test process.
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb } from "../../src/indexing/db.ts";
import { buildCase, caseState, searchCases, type SearchCases } from "../../src/search/cases.ts";
import { runSearch } from "../../src/search/command.ts";
import { diskIndexStore } from "../../src/search/fs.ts";
import { createWorkspace } from "../../src/workspace/fs.ts";
import { fillFictionalBank } from "./fixtures.ts";

let dir: string;
let cases: string;

/** Two fictional cases with banks and one case folder without a bank, in a workspace. */
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "imennyk-search-"));
  const { workspace } = createWorkspace(dir, { credit: "Jane Doe" }, dir);
  cases = workspace.cases;
  for (const key of ["ДАЖО-1-1-1", "ДАЖО-1-1-2"]) {
    const bank = openCaseDb(join(cases, key, "case.sqlite"));
    fillFictionalBank(bank);
    bank.close();
  }
  openCaseDb(join(cases, "ДАЖО-1-1-3", "unused.sqlite")).close();
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function source(keys = ["ДАЖО-1-1-1", "ДАЖО-1-1-2"]): SearchCases {
  return {
    keys,
    openBank: (key) => new DatabaseSync(join(cases, key, "case.sqlite")),
    indexes: diskIndexStore((key) => join(cases, key)),
  };
}

function fixSurname(key: string, from: string, to: string): void {
  const bank = new DatabaseSync(join(cases, key, "case.sqlite"));
  bank.prepare("update person set surname = ? where surname = ?").run(to, from);
  bank.close();
}

describe("disk index store", () => {
  it("keeps the index beside the bank in a folder that ignores itself in git", () => {
    buildCase(source(), "ДАЖО-1-1-1");
    const folder = join(cases, "ДАЖО-1-1-1", ".index");
    expect(existsSync(join(folder, "search.sqlite"))).toBe(true);
    expect(readFileSync(join(folder, ".gitignore"), "utf8")).toMatch(/^\*$/mu);
    source().indexes.remove("ДАЖО-1-1-1");
    expect(existsSync(folder)).toBe(false);
  });

  it("gives the same results after the index file is deleted and built again", () => {
    const set = source();
    buildCase(set, "ДАЖО-1-1-1");
    const before = searchCases(set, "Ковальчук", { build: "never" });
    set.indexes.remove("ДАЖО-1-1-1");
    expect(caseState(set, "ДАЖО-1-1-1").state).toBe("missing");
    buildCase(set, "ДАЖО-1-1-1");
    expect(searchCases(set, "Ковальчук", { build: "never" })).toEqual({
      ...before,
      skipped: before.skipped,
    });
  });
});

describe("searchCases", () => {
  it("finds a person in both cases with their keys", () => {
    const result = searchCases(source(), "Kowalczuk Петрович", {
      build: "missing-or-stale",
      kinds: ["person"],
    });
    expect(result.built).toEqual(["ДАЖО-1-1-1", "ДАЖО-1-1-2"]);
    expect(result.hits.map((hit) => hit.case)).toEqual(["ДАЖО-1-1-1", "ДАЖО-1-1-2"]);
  });

  it("leaves out and names a case whose index is stale, without building it", () => {
    const set = source();
    buildCase(set, "ДАЖО-1-1-1");
    buildCase(set, "ДАЖО-1-1-2");
    fixSurname("ДАЖО-1-1-2", "Ковалчук", "Шевчук");
    const result = searchCases(set, "Ковалчук", { build: "never", kinds: ["person"] });
    expect(result.built).toEqual([]);
    expect(result.skipped).toMatchObject([{ case: "ДАЖО-1-1-2", state: "stale", reason: "bank" }]);
    expect(new Set(result.hits.map((hit) => hit.case))).toEqual(new Set(["ДАЖО-1-1-1"]));
    expect(searchCases(set, "Шевчук", { build: "never" }).hits).toEqual([]);
  });

  it("builds a stale index first when asked, and finds the new data", () => {
    const set = source();
    buildCase(set, "ДАЖО-1-1-2");
    fixSurname("ДАЖО-1-1-2", "Ковалчук", "Шевчук");
    const result = searchCases(set, "Шевчук", {
      build: "missing-or-stale",
      only: ["ДАЖО-1-1-2"],
    });
    expect(result.built).toEqual(["ДАЖО-1-1-2"]);
    expect(result.hits.map((hit) => [hit.case, hit.label])).toEqual([
      ["ДАЖО-1-1-2", "Петро Шевчук"],
    ]);
  });

  it("refuses a case that is not among the cases", () => {
    expect(() => searchCases(source(), "x", { build: "never", only: ["ДАЖО-1-1-3"] })).toThrow(
      /no case/u,
    );
  });
});

describe("search command", () => {
  function run(...args: string[]): { status: number; stdout: string; stderr: string } {
    let stdout = "";
    let stderr = "";
    const status = runSearch(args, {
      cwd: dir,
      env: {},
      home: dir,
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
      now: () => 0,
    });
    return { status, stdout, stderr };
  }
  const json = (text: string): unknown => JSON.parse(text);

  it.each(["", "build", "status", "find", "remove"])("prints help for «%s»", (command) => {
    const result = run(...(command === "" ? [] : [command]), "--help");
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^usage: search/u);
  });

  it("builds, reports, finds and removes over the cases of the workspace", () => {
    const status = z.object({
      cases: z.array(z.object({ case: z.string(), state: z.string() })),
    });
    expect(status.parse(json(run("status", "--json").stdout)).cases).toEqual([
      { case: "ДАЖО-1-1-1", state: "missing" },
      { case: "ДАЖО-1-1-2", state: "missing" },
    ]);
    const built = run("build", "ДАЖО-1-1-1");
    expect(built.status).toBe(0);
    expect(built.stdout).toBe(
      "ДАЖО-1-1-1  built: 4 persons, 1 places, 1 events, 2 lines in 0 ms\n",
    );

    const found = run("find", "Хворост", "--kind", "place", "--json");
    expect(found.status).toBe(0);
    const result = z
      .object({
        built: z.array(z.string()),
        skipped: z.array(z.unknown()),
        hits: z.array(z.object({ kind: z.string(), case: z.string(), label: z.string() })),
      })
      .parse(json(found.stdout));
    expect(result.built).toEqual(["ДАЖО-1-1-2"]);
    expect(result.hits.map((hit) => [hit.kind, hit.case, hit.label])).toEqual([
      ["place", "ДАЖО-1-1-1", "Хворостів"],
      ["place", "ДАЖО-1-1-2", "Хворостів"],
    ]);

    fixSurname("ДАЖО-1-1-1", "Коваль", "Кузьмич");
    expect(run("status", "ДАЖО-1-1-1").stdout).toBe("ДАЖО-1-1-1  stale (the bank changed)\n");
    const left = run("find", "Ковалів", "--no-build");
    expect(left.stdout).toBe(
      "ДАЖО-1-1-1  left out: index stale\n[person] ДАЖО-1-1-2  Гнат Коваль  (scan n_1)\n",
    );

    const removed = run("remove", "--json");
    expect(json(removed.stdout)).toEqual({ removed: ["ДАЖО-1-1-1", "ДАЖО-1-1-2"] });
    expect(existsSync(join(cases, "ДАЖО-1-1-1", ".index"))).toBe(false);
  });

  it("takes a case folder by path", () => {
    const result = run("find", "дочь", "--case", join(cases, "ДАЖО-1-1-2"));
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("[segment] ДАЖО-1-1-2  Родилась Марія дочь Івана Ковальчука");
  });

  it("refuses wrong arguments with code 2 and a folder without a bank with code 1", () => {
    expect(run("find").status).toBe(2);
    expect(run("find", "x", "--kind", "scan").status).toBe(2);
    expect(run("find", "x", "--limit", "0").status).toBe(2);
    expect(run("status", "--kind", "person").status).toBe(2);
    expect(run("nothing").status).toBe(2);
    const missing = run("status", join(cases, "ДАЖО-1-1-3"), "--json");
    expect(missing.status).toBe(1);
    expect(json(missing.stdout)).toMatchObject({ error: "failed" });
  });

  it("refuses a bank of an older schema version without touching it", () => {
    const path = join(cases, "ДАЖО-1-1-1", "case.sqlite");
    const bank = new DatabaseSync(path);
    bank.exec("pragma user_version = 18");
    bank.close();
    const result = run("status", "ДАЖО-1-1-1");
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/schema version 18/u);
  });
});
