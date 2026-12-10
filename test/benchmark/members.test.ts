import { describe, expect, it } from "vitest";
import { bankRecords, benchmarkRun } from "../../src/benchmark/members.ts";
import { referenceBank } from "./fixtures.ts";

describe("benchmark members", () => {
  const db = referenceBank();
  const records = bankRecords(db, benchmarkRun(db).id);
  const names = (number: string, type = "birth"): (string | null)[] =>
    records.find((r) => r.number === number && r.type === type)?.members.map((m) => m.given) ?? [];

  it("takes the latest run of the bank as the reference run", () => {
    expect(benchmarkRun(db).model).toBe("reference");
    expect(() => benchmarkRun(db, 99)).toThrow(/no run 99/);
  });

  it("leaves out a godparent and a priest, the main person first", () => {
    expect(names("1")).toEqual(["Іванъ", "Петръ", "Марія"]);
    expect(names("1", "marriage")).toEqual(["Ѳеодоръ", "Ксенія"]);
  });

  it("makes the parents written once members of both twin records", () => {
    expect(names("2")).toEqual(["Софія", "Семенъ", "Ѳеодосія"]);
    expect(names("3")).toEqual(["Вѣра", "Семенъ", "Ѳеодосія"]);
  });

  it("gives every record a frame on its scan", () => {
    expect(records.every((r) => r.frame !== undefined)).toBe(true);
  });
});
