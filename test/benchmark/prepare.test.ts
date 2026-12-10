import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { prepareCase } from "../../src/benchmark/prepare.ts";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { folderRawStore } from "../../src/workspace/fs.ts";
import { referenceBank } from "./fixtures.ts";

const n = z.object({ n: z.number() });
const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function folder(): string {
  const dir = mkdtempSync(join(tmpdir(), "benchmark-"));
  dirs.push(dir);
  return dir;
}

describe("benchmark prepare", () => {
  it("makes a case with the scans, raw files, model markup and sources, and nothing read", () => {
    const dir = folder();
    const refPath = join(dir, "ref", "bank.sqlite");
    referenceBank(refPath).close();
    const refRaw = folderRawStore(join(dir, "ref", "raw"));
    refRaw.write("p1.jpg", "jpeg one");
    refRaw.write("p2.jpg", "jpeg two");
    const before = readFileSync(refPath);

    const reference = openCaseDb(refPath);
    const target = openCaseDb(join(dir, "run", "bank.sqlite"));
    const targetRaw = folderRawStore(join(dir, "run", "raw"));
    const result = prepareCase({ reference, referenceRaw: refRaw, target, targetRaw });
    reference.close();

    expect(result).toMatchObject({ scans: 2, rawFiles: 2, layouts: 2, segments: 12, sources: 1 });
    const count = (sql: string): number => selectRows(target, n, sql)[0]?.n ?? -1;
    expect(
      count("select count(*) as n from scan where md5 = '0123456789abcdef0123456789abcdef'"),
    ).toBe(2);
    expect(count("select count(*) as n from layout where origin = 'model'")).toBe(2);
    expect(count("select count(*) as n from segment")).toBe(12);
    expect(count("select count(*) as n from source where id = 70 and repo_id = 7")).toBe(1);
    expect(count("select count(*) as n from ddb_map where kind = 'source'")).toBe(1);
    for (const table of [
      "run",
      "person",
      "event",
      "tie",
      "doubt",
      "attribute",
      "verification",
      "correction",
    ]) {
      expect(count(`select count(*) as n from ${table}`)).toBe(0);
    }
    expect(count("select count(*) as n from layout where origin <> 'model'")).toBe(0);
    expect(targetRaw.list()).toEqual(["p1.jpg", "p2.jpg"]);
    expect(new TextDecoder().decode(targetRaw.read("p2.jpg"))).toBe("jpeg two");
    expect(readFileSync(refPath).equals(before)).toBe(true);
  });

  it("keeps the polygons of the model, so lines are the same lines", () => {
    const reference = referenceBank();
    const target = openCaseDb(":memory:");
    const raw = folderRawStore(join(folder(), "raw"));
    prepareCase({ reference, referenceRaw: raw, target, targetRaw: raw });
    const polygons = (db: typeof target): string[] =>
      selectRows(
        db,
        z.object({ polygon: z.string() }),
        "select s.polygon from segment s join layout l on l.id = s.layout_id where l.origin = 'model' order by s.id",
      ).map((r) => r.polygon);
    expect(polygons(target)).toEqual(polygons(reference));
  });

  it("refuses a bank that is not empty", () => {
    const reference = referenceBank();
    const raw = folderRawStore(join(folder(), "raw"));
    expect(() =>
      prepareCase({ reference, referenceRaw: raw, target: referenceBank(), targetRaw: raw }),
    ).toThrow(/not empty/);
  });
});
