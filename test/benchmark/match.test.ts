import { describe, expect, it } from "vitest";
import { assign, matchMembers, matchRecords } from "../../src/benchmark/match.ts";
import type { BankRecord, Member } from "../../src/benchmark/members.ts";
import { EMPTY_CANON } from "../../src/benchmark/names.ts";

function person(id: number, given: string, surname: string | null, main = false): Member {
  return {
    personId: id,
    given,
    patronymic: null,
    surname,
    gender: null,
    main,
    doubted: new Set(),
  };
}

function record(id: number, members: Member[], y?: number): BankRecord {
  return {
    eventId: id,
    scan: "p1",
    type: "death",
    number: String(id),
    frame: y === undefined ? undefined : { x0: 0.1, y0: y, x1: 0.9, y1: y + 0.1 },
    members,
  };
}

describe("benchmark matching", () => {
  it("assigns rows to columns with the least total cost", () => {
    expect(
      assign([
        [4, 1, 3],
        [2, 0, 5],
        [3, 2, 2],
      ]),
    ).toEqual([1, 0, 2]);
  });

  it("pairs records without markup by the name of the main person", () => {
    const refs = [
      record(1, [person(1, "Степанъ", "Вигаданий", true)], 0.1),
      record(2, [person(2, "Ганна", "Іншенко", true)], 0.3),
    ];
    const runs = [
      record(11, [person(12, "Ганна", "Іншенко", true)]),
      record(12, [person(11, "Степан", "Вигаданий", true)]),
    ];
    const m = matchRecords(EMPTY_CANON, refs, runs);
    expect(
      m.pairs
        .map((p) => [p.reference.eventId, p.run.eventId, p.by])
        .toSorted((a, b) => Number(a[0]) - Number(b[0])),
    ).toEqual([
      [1, 12, "name"],
      [2, 11, "name"],
    ]);
    expect(m.missing).toEqual([]);
  });

  it("leaves a record of the reference without a pair missing", () => {
    const refs = [record(1, [person(1, "Степанъ", "Вигаданий", true)], 0.1)];
    const runs = [record(11, [person(11, "Ганна", "Іншенко", true)], 0.5)];
    const m = matchRecords(EMPTY_CANON, refs, runs);
    expect(m.pairs).toEqual([]);
    expect(m.missing.map((r) => r.eventId)).toEqual([1]);
    expect(m.extra.map((r) => r.eventId)).toEqual([11]);
  });

  it("does not pair members too unlike", () => {
    const m = matchMembers(
      EMPTY_CANON,
      [person(1, "Степанъ", "Вигаданий"), person(2, "Ганна", "Вигадана")],
      [person(11, "Ганна", "Вигадана"), person(12, "Охрімъ", "Зовсімінший")],
    );
    expect(m.pairs.map((p) => [p.reference.personId, p.run.personId])).toEqual([[2, 11]]);
    expect(m.missing.map((p) => p.personId)).toEqual([1]);
    expect(m.extra.map((p) => p.personId)).toEqual([12]);
  });
});
