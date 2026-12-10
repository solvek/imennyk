import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  canonFileSchema,
  EMPTY_CANON,
  nameCanon,
  type NameCanon,
} from "../../src/benchmark/names.ts";
import { prepareCase } from "../../src/benchmark/prepare.ts";
import { resultLine, scoreRun } from "../../src/benchmark/score.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import type { RawStore } from "../../src/workspace/store.ts";
import { member, readInto, referenceBank, scansCopy, type FScan } from "./fixtures.ts";

const noRaw: RawStore = {
  list: () => [],
  has: () => false,
  read: () => new Uint8Array(),
  write: () => undefined,
  remove: () => undefined,
};

/** A run of `scans` on a case prepared from `reference`. */
function runOf(reference: DatabaseSync, scans: readonly FScan[]): DatabaseSync {
  const target = openCaseDb(":memory:");
  prepareCase({ reference, referenceRaw: noRaw, target, targetRaw: noRaw });
  readInto(target, scans);
  return target;
}

function score(scans: FScan[], canon: NameCanon = EMPTY_CANON) {
  const reference = referenceBank();
  return scoreRun({ reference, run: runOf(reference, scans), canon });
}

describe("benchmark score", () => {
  it("gives nothing wrong for a run that reads as the reference, twins' parents twice included", () => {
    const s = score(scansCopy());
    // p1: child, father, mother (godfather and priest not scored) + 3 + 3 (the parents in both
    // twin records); p2: groom and bride (the witness not scored).
    expect(s.perScan.p1?.mentions).toBe(9);
    expect(s.perScan.p2?.mentions).toBe(2);
    expect(s.total).toMatchObject({
      mentions: 11,
      silent: 0,
      falseDoubts: 0,
      silentPer100: 0,
      falseDoubtsPer100: 0,
      missing: 0,
      extra: 0,
    });
    expect(s.total.records).toMatchObject({ reference: 4, byMarkup: 4, missing: 0, extra: 0 });
    expect(s.discrepancies).toEqual([]);
  });

  it("counts a wrong surname without a doubt as a silent error", () => {
    const scans = scansCopy();
    member(scans, "p1", "b1", "f").surname = "Вигадинський";
    const s = score(scans);
    expect(s.total.fields.surname.silent).toBe(1);
    expect(s.total.silent).toBe(1);
    expect(s.total.silentPer100).toBe(9.09);
    expect(s.total.missing).toBe(0);
    expect(s.discrepancies).toEqual([
      {
        kind: "silent",
        scan: "p1",
        record: "birth №1",
        field: "surname",
        reference: "Вигаданий",
        run: "Вигадинський",
      },
    ]);
  });

  it("counts a doubt on a right name as a false doubt, on a wrong one as an apt doubt", () => {
    const scans = scansCopy();
    const p1 = scans[0];
    if (p1 === undefined) throw new Error("no p1");
    p1.doubts.push({ element: "given", person: "b1.c" });
    member(scans, "p1", "b1", "m").given = "Маріанна";
    p1.doubts.push({ element: "given", person: "b1.m" });
    const s = score(scans);
    expect(s.total.fields.given).toMatchObject({ falseDoubt: 1, aptDoubt: 1, silent: 0 });
    expect(s.total.falseDoubtsPer100).toBe(9.09);
  });

  it("does not score a name part empty in the reference, but counts it filled", () => {
    const scans = scansCopy();
    member(scans, "p1", "b1", "c").patronymic = "Петровъ";
    const s = score(scans);
    expect(s.total.silent).toBe(0);
    expect(s.total.filledBeyond).toBe(1);
  });

  it("counts a part the run left empty as wrong", () => {
    const scans = scansCopy();
    delete member(scans, "p2", "w1", "w").surname;
    expect(score(scans).total.fields.surname.silent).toBe(1);
  });

  it("does not score age or gender", () => {
    const scans = scansCopy();
    const f = member(scans, "p1", "b1", "f");
    f.age = 45;
    member(scans, "p1", "b1", "m").gender = "male";
    const s = score(scans);
    expect(s.total).toMatchObject({ silent: 0, falseDoubts: 0, missing: 0, extra: 0 });
  });

  it("does not count a godparent or a witness, neither missing nor extra", () => {
    const scans = scansCopy();
    const b1 = scans[0]?.records[0];
    if (b1 === undefined) throw new Error("no b1");
    b1.members = b1.members.filter((m) => m.key !== "g");
    b1.ties = b1.ties.filter((t) => t.other !== "g");
    b1.members.push({ key: "g2", gender: "female", given: "Хима", surname: "Хрещена" });
    b1.ties.push({ person: "c", other: "g2", type: "godparent" });
    const s = score(scans);
    expect(s.total).toMatchObject({ missing: 0, extra: 0, mentions: 11 });
  });

  it("pairs a person whose patronymic is misread instead of making them missing and extra", () => {
    const scans = scansCopy();
    member(scans, "p1", "b2", "f").patronymic = "Мироновъ";
    const s = score(scans);
    expect(s.total).toMatchObject({ missing: 0, extra: 0 });
    expect(s.total.fields.patronymic.silent).toBe(1);
  });

  it("counts a person the reference does not have as extra", () => {
    const scans = scansCopy();
    const b1 = scans[0]?.records[0];
    b1?.members.push({ key: "s", gender: "male", given: "Остапъ", surname: "Вигаданий" });
    b1?.ties.push({ person: "s", other: "f", type: "child" });
    expect(score(scans).total).toMatchObject({ extra: 1, missing: 0 });
  });

  it("counts every scored member of a record the run skipped as missing", () => {
    const scans = scansCopy();
    const p1 = scans[0];
    if (p1 === undefined) throw new Error("no p1");
    p1.records = p1.records.filter((r) => r.key !== "b1");
    const s = score(scans);
    expect(s.total).toMatchObject({ missing: 3, extra: 0 });
    expect(s.total.records.missing).toBe(1);
  });

  it("pairs a record by its markup even when the main person is read otherwise", () => {
    const scans = scansCopy();
    const h = member(scans, "p2", "w1", "h");
    h.given = "Тимоѳей";
    h.surname = "Іншенко";
    const s = score(scans);
    expect(s.total.records).toMatchObject({ byMarkup: 4, missing: 0 });
    expect(s.total.missing + s.total.extra).toBe(2);
  });

  it("compares old spellings with a modern reference through the canon", () => {
    const reference = referenceBank();
    reference
      .prepare("update person set given = 'Федір', surname = 'Придуман' where given = 'Ѳеодоръ'")
      .run();
    reference.prepare("update person set patronymic = 'Іван' where patronymic = 'Иванова'").run();
    const canon = nameCanon(
      canonFileSchema.parse({
        given: { Ѳеодоръ: "Федір", Іван: "Іван" },
        surname: { Придуманъ: "Придуман" },
      }),
    );
    const s = scoreRun({ reference, run: runOf(reference, scansCopy()), canon });
    expect(s.total).toMatchObject({ silent: 0, missing: 0, extra: 0, outsideCanon: 0 });
    const plain = scoreRun({ reference, run: runOf(reference, scansCopy()), canon: EMPTY_CANON });
    expect(plain.total.silent).toBeGreaterThan(0);
    expect(plain.total.outsideCanon).toBe(plain.total.silent);
  });

  it("writes a result line with the run and the totals and no names of people", () => {
    const scans = scansCopy();
    member(scans, "p1", "b1", "f").surname = "Вигадинський";
    const s = score(scans);
    const line = resultLine(s, { path: "/x/ref.sqlite", md5: "abc" }, "2026-12-10T12:00:00Z", {
      cost: 0.42,
      minutes: 3,
    });
    const text = JSON.stringify(line);
    expect(line).toMatchObject({ cost: 0.42, minutes: 3, run: { model: "test-model" } });
    expect(line).not.toHaveProperty("quota");
    for (const name of ["Вигадан", "Вигадин", "Іван", "Петр", "Семен", "Придуман", "Вигадчук"]) {
      expect(text).not.toContain(name);
    }
  });
});
