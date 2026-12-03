// The answers of the second pass into the compact files: fields, text and doubts of a row, the file
// of the first pass kept, a row changed since the plan left alone, keys without an answer named,
// tokens and cost. Fictional people.
import { describe, expect, it } from "vitest";
import {
  type RecheckStore,
  acceptRecheck,
  correctedLine,
  parseAnswer,
  reportTsv,
} from "../../src/read/recheck-accept.ts";
import type { RecheckPlan } from "../../src/read/recheck.ts";

const FILE = `scan s1
page L
1200#19;H;m;Иванъ;Петровъ;Пасюкъ;44;6;
= Пасюкъ Иванъ Петровъ
! surname;Пасюкъ;Пасовъ
1400#20;W;f;Татіана;Иванова;;40;8;
= Жена его Татіана Иванова
1500#21;S;m;Петръ;;;10;;
printed 2 8
`;

const PLAN: RecheckPlan = {
  version: 1,
  requests: [
    {
      customId: "s_s1-r1",
      scan: "s1",
      rows: [
        {
          key: "r1",
          line: 2,
          raw: "1200#19;H;m;Иванъ;Петровъ;Пасюкъ;44;6;",
          y: 1230,
          page: "L",
          reasons: [{ kind: "surname", text: "прізвище «Пасюкъ» не відоме справі" }],
        },
        {
          key: "r2",
          line: 5,
          raw: "1400#20;W;f;Татіана;Иванова;;40;8;",
          y: 1430,
          page: "L",
          reasons: [{ kind: "given", text: "ім'я" }],
        },
        {
          key: "r3",
          line: 7,
          raw: "1500#21;S;m;Петръ;;;10;;",
          y: 1530,
          page: "L",
          reasons: [{ kind: "age", text: "вік" }],
        },
      ],
    },
  ],
};

function result(customId: string, text: string): string {
  return JSON.stringify({
    custom_id: customId,
    result: {
      type: "succeeded",
      message: {
        model: "claude-opus-5-5",
        stop_reason: "end_turn",
        content: [
          { type: "thinking", thinking: "…" },
          { type: "text", text },
        ],
        usage: { input_tokens: 10_000, output_tokens: 2_000, cache_read_input_tokens: 5_000 },
      },
    },
  });
}

function memory(files: Record<string, string>): RecheckStore & {
  files: Record<string, string>;
  first: Record<string, string>;
} {
  const first: Record<string, string> = {};
  return {
    files,
    first,
    read: (scan) => files[scan],
    write: (scan, text) => {
      files[scan] = text;
    },
    keepFirst: (scan, text) => {
      first[scan] ??= text;
    },
  };
}

describe("parseAnswer", () => {
  it("reads the blocks and names what is outside the format", () => {
    const { answers, errors } = parseAnswer(
      "```\nr1;Иванъ;Петровъ;Пасовъ;44\n= Пасовъ Иванъ Петровъ\n! surname;Пасовъ;Пасюкъ;перше «о»\nr2;Татіана;Иванова\nпояснення\n```",
    );
    expect(answers.get("r1")).toEqual({
      given: "Иванъ",
      patronymic: "Петровъ",
      surname: "Пасовъ",
      age: "44",
      text: "Пасовъ Иванъ Петровъ",
      doubts: ["surname;Пасовъ;Пасюкъ;перше «о»"],
    });
    expect(answers.has("r2")).toBe(false);
    expect(errors).toEqual(["r2: 2 fields, not 4", "a line outside a block: пояснення"]);
  });

  it("puts the four fields into the person line and keeps the rest", () => {
    expect(
      correctedLine("1200#19;H;m;Иванъ;Петровъ;Пасюкъ;44;6;note", {
        given: "Иванъ",
        patronymic: "Петровъ",
        surname: "Пасовъ",
        age: "45",
        doubts: [],
      }),
    ).toBe("1200#19;H;m;Иванъ;Петровъ;Пасовъ;45;6;note");
  });
});

describe("acceptRecheck", () => {
  it("corrects the fields, the text and the doubts, and keeps the first pass", () => {
    const store = memory({ s1: FILE });
    const report = acceptRecheck(
      PLAN,
      result(
        "s_s1-r1",
        "r1;Иванъ;Петровъ;Пасовъ;44\n= Пасовъ Иванъ Петровъ\nr2;Татіана;Иванова;;40\n= Жена его Татіана Иванова\nr3;Петръ;;;10\n= дѣти ихъ: Петръ",
      ),
      store,
    );
    expect(store.first.s1).toBe(FILE);
    expect(store.files.s1).toBe(`scan s1
page L
1200#19;H;m;Иванъ;Петровъ;Пасовъ;44;6;
= Пасовъ Иванъ Петровъ
1400#20;W;f;Татіана;Иванова;;40;8;
= Жена его Татіана Иванова
1500#21;S;m;Петръ;;;10;;
= дѣти ихъ: Петръ
printed 2 8
`);
    expect(report.rows.map((r) => r.status)).toEqual(["changed", "same", "changed"]);
    expect(report.rows[0]?.changes).toEqual([
      { field: "surname", from: "Пасюкъ", to: "Пасовъ" },
      { field: "text", from: "Пасюкъ Иванъ Петровъ", to: "Пасовъ Иванъ Петровъ" },
      { field: "doubts", from: "surname;Пасюкъ;Пасовъ", to: "" },
    ]);
    expect(report.cost).toBeCloseTo(0.02 + 0.0005 + 0.02, 6);
    expect(reportTsv(report)).toContain(
      "s1\tr1\t1230\tL\tchanged\tsurname\tsurname: «Пасюкъ» → «Пасовъ»",
    );

    // The same results again: the rows already have the answer, nothing changes.
    const again = acceptRecheck(
      PLAN,
      result("s_s1-r1", "r1;Иванъ;Петровъ;Пасовъ;44\n= Пасовъ Иванъ Петровъ"),
      store,
    );
    expect(again.rows.map((r) => r.status)).toEqual(["already", "no-answer", "no-answer"]);
    expect(store.first.s1).toBe(FILE);
  });

  it("leaves a row a person changed and names keys without a good answer", () => {
    const fixed = FILE.replace("Пасюкъ;44", "Пасюта;44");
    const store = memory({ s1: fixed });
    const report = acceptRecheck(
      PLAN,
      result("s_s1-r1", "r1;Иванъ;Петровъ;Пасовъ;44\nr2;Татіана;Иванова\nr9;А;Б;В;1"),
      store,
    );
    expect(report.rows.map((r) => r.status)).toEqual(["conflict", "malformed", "no-answer"]);
    expect(store.files.s1).toBe(fixed);
    expect(store.first.s1).toBeUndefined();
    expect(report.failed).toEqual([
      { customId: "s_s1-r1", why: "an answer for r9, which the request does not have" },
    ]);
  });

  it("names a failed request and an unknown custom_id", () => {
    const store = memory({ s1: FILE });
    const report = acceptRecheck(
      PLAN,
      [
        JSON.stringify({ custom_id: "s_s1-r1", result: { type: "expired" } }),
        result("s_s9-r1", "r1;А;Б;В;1"),
      ].join("\n"),
      store,
    );
    expect(report.failed).toEqual([{ customId: "s_s1-r1", why: "expired" }]);
    expect(report.unknown).toEqual(["s_s9-r1"]);
    expect(report.rows.every((r) => r.status === "no-answer")).toBe(true);
    expect(() =>
      acceptRecheck(PLAN, `${result("s_s1-r1", "")}\n${result("s_s1-r1", "")}`, store),
    ).toThrow(/a second result/u);
  });
});

describe("acceptRecheck merges a blind answer", () => {
  it("keeps a word the answer leaves empty and the age unless the age was asked", () => {
    const store = memory({ s1: FILE });
    const report = acceptRecheck(
      PLAN,
      result(
        "s_s1-r1",
        "r1;Иванъ;;Пасовъ;\n= Пасовъ Иванъ Петр.\nr2;Татіяна;Иванова;;41\nr3;Петръ;;;11",
      ),
      store,
    );
    expect(report.rows.map((r) => r.status)).toEqual(["changed", "changed", "changed"]);
    expect(store.files.s1).toContain(
      "1200#19;H;m;Иванъ;Петровъ;Пасовъ;44;6;\n= Пасовъ Иванъ Петр.\n",
    );
    expect(store.files.s1).toContain(
      "1400#20;W;f;Татіяна;Иванова;;40;8;\n= Жена его Татіана Иванова\n",
    );
    expect(store.files.s1).toContain("1500#21;S;m;Петръ;;;11;;\nprinted");
    expect(report.rows[1]?.changes).toEqual([{ field: "given", from: "Татіана", to: "Татіяна" }]);
  });
});
