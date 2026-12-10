// The second pass of the batch reading: the compact file read back, the rows marked by code, the
// candidates, the groups and their tiles, the requests and the plan. Fictional people.
import { describe, expect, it } from "vitest";
import type { MarkupLine } from "../../src/indexing/reading-segments.ts";
import {
  FREQUENT_ABOVE,
  MAX_IMAGES,
  type RecheckDictionaries,
  candidatesOf,
  flagRows,
  foldOld,
  groupRows,
  lexicon,
  lexiconsOf,
  packRequests,
  parseNotation,
  planOf,
  recheckContent,
  recheckId,
  recheckInstructions,
  recheckRequest,
  tilePlan,
} from "../../src/read/recheck.ts";
import { pageBounds } from "../../src/read/confession-batch.ts";
import { wordList } from "../../src/read/recheck-command.ts";
import { cyrillicProse } from "../skill/language.ts";

const FILE = `scan s1
year 1912
cols L 1150 2050
cols R 3700 4650
page L
place Тестове settlement
section Крестьяне
1200#19;H;m;Иванъ;Климовъ;Вигаданюкъ;44;6;
= Иванъ Климовъ Вигаданюкъ
1400#20;W;f;Татіана;Иванова;;40;8;
= Жена его Татіана Иванова
1530#21;S;m;Александръ;;;10;;
= дѣти ихъ: Александръ
1640#22;D;f;Наталія;;;35;;
= Наталія
1770#23;H;m;Макарій;Петровъ;Сидорукъ;29;;
! patronymic;Петровъ;Пет…
= Макарій Петровъ Сидорукъ
1900#24;W;f;Маланія;Павлова;;26;;
= Жена его Маланія Павлова
2050#25;H;m;Петръ;Ивановъ;Сидорокъ;50;;
= Петръ Ивановъ Сидорокъ
printed 3 4
page R
cont - spouse
1300;S;m;Ѳеодоръ;;;7;;
= Ѳеодоръ
`;

const DICTIONARIES: RecheckDictionaries = {
  surnames: [
    { form: "Сидорукъ", n: 150 },
    { form: "Сидорокъ", n: 3 },
    { form: "Вигаданюк", n: 30 },
  ],
  given: [
    { form: "Иванъ", n: 400 },
    { form: "Татіана", n: 100 },
    { form: "Александръ", n: 80 },
    { form: "Наталія", n: 50 },
    { form: "Макарій", n: 20 },
    { form: "Меланія", n: 65 },
    { form: "Петръ", n: 200 },
    { form: "Ѳеодоръ", n: 200 },
  ],
  patronymic: [
    { form: "Климовъ", n: 30 },
    { form: "Иванова", n: 400 },
    { form: "Петровъ", n: 300 },
    { form: "Павлова", n: 200 },
    { form: "Ивановъ", n: 300 },
  ],
};

/** Other scans of the parish: each surname of FILE is carried by three more persons. */
const PARISH = parseNotation(`scan s0
cols L 100 900
page L
${["Вигаданюкъ", "Сидорукъ", "Сидорокъ"]
  .flatMap((surname) =>
    [1, 2, 3].map((i) => `${String(i * 100)};H;m;Иванъ;Петровъ;${surname};40;;`),
  )
  .join("\n")}
`);

/** Lines of the model in the name column of page L, one per row, 100 px high. */
const LINES: MarkupLine[] = [1100, 1200, 1400, 1530, 1640, 1770, 1900, 2050, 2200].map((y, i) => ({
  id: 18 + i,
  ord: i + 1,
  x: 1170,
  y: y - 30,
  w: 880,
  h: 100,
}));

describe("parseNotation", () => {
  it("reads the persons with their pages, households, texts and doubts", () => {
    const file = parseNotation(FILE);
    expect(file.scan).toBe("s1");
    expect(file.cols).toEqual({ L: [1150, 2050], R: [3700, 4650] });
    expect(file.rows).toHaveLength(8);
    const [head, , , , second, , , cont] = file.rows;
    expect(head).toMatchObject({ y: 1200, segment: 19, role: "H", surname: "Вигаданюкъ" });
    expect(head?.text).toBe("Иванъ Климовъ Вигаданюкъ");
    expect(second).toMatchObject({ household: 1, doubts: ["patronymic;Петровъ;Пет…"] });
    expect(second?.blockEnd).toBe((second?.line ?? 0) + 2);
    expect(cont).toMatchObject({ page: "R", household: 3, role: "S" });
  });
});

describe("wordList", () => {
  it("reads a form with its count, an empty gender being no count", () => {
    expect(wordList("Марія||760\nИванъ|male|463\nПасовъ|15\n# comment\nСидорукъ\n")).toEqual([
      { form: "Марія", n: 760 },
      { form: "Иванъ", n: 463 },
      { form: "Пасовъ", n: 15 },
      { form: "Сидорукъ", n: 20 },
    ]);
  });
});

describe("foldOld and candidates", () => {
  it("folds the letters the old spelling writes in two ways", () => {
    expect(foldOld("Ѳеодоръ")).toBe(foldOld("Феодор"));
    expect(foldOld("Сидорукъ")).toBe("сидорук");
    expect(foldOld("Андрѣй")).toBe("андрей");
  });

  it("gives the near words of the case and of the first pass, closest and most frequent first", () => {
    const known = lexicon([
      { form: "Пасовъ", n: 15 },
      { form: "Масюкъ", n: 12 },
      { form: "Панасюкъ", n: 68 },
      { form: "Шевчукъ", n: 145 },
    ]);
    const read = lexicon([{ form: "Пасюкъ", n: 5 }]);
    const list = candidatesOf("Пасюкъ", known, read);
    expect(list.map((c) => c.form)).toEqual(["Пасюкъ", "Масюкъ", "Панасюкъ", "Пасовъ"]);
    expect(list[0]).toMatchObject({ known: 0, read: 5, distance: 0 });
  });
});

describe("flagRows", () => {
  const file = parseNotation(FILE);
  const flags = flagRows(file, lexiconsOf(DICTIONARIES, [file, PARISH]));
  const reasons = (index: number): string[] => (flags.get(index) ?? []).map((r) => r.kind);

  it("leaves a known word alone and marks an unknown one", () => {
    expect(reasons(1)).toEqual([]);
    expect(reasons(0)).toEqual([]);
    expect(reasons(5)).toEqual(["given"]);
  });

  it("marks a rare surname beside a frequent one and neighbouring heads", () => {
    expect(FREQUENT_ABOVE).toBe(100);
    expect(reasons(6)).toContain("surname");
    expect(reasons(6)).toContain("neighbour-surname");
    expect(reasons(4)).toContain("neighbour-surname");
  });

  it("marks a doubt and an age that breaks the household", () => {
    expect(reasons(4)).toContain("doubt");
    expect(reasons(3)).toEqual(["age"]);
    expect(reasons(2)).toEqual([]);
  });

  it("marks a surname few persons of the parish carry, and rare and modern spellings", () => {
    const text = `scan s3
cols L 100 900
page L
1000;H;m;Ѳома;Ѳедоровъ;Вигаданюкъ;50;;
1100;W;f;Ѳекла;Иванова;;40;;
2000;H;m;Фома;Ивановъ;Сидорукъ;50;;
`;
    const scan = parseNotation(text);
    const dictionaries: RecheckDictionaries = {
      ...DICTIONARIES,
      given: [
        ...DICTIONARIES.given,
        { form: "Ѳома", n: 40 },
        { form: "Фома", n: 2 },
        { form: "Ѳекла", n: 2 },
      ],
      patronymic: [...DICTIONARIES.patronymic, { form: "Ѳедоровъ", n: 50 }],
    };
    const marked = flagRows(scan, lexiconsOf(dictionaries, [scan]));
    const texts = (index: number): string[] => (marked.get(index) ?? []).map((r) => r.text);
    expect(texts(0)).toEqual(["прізвище «Вигаданюкъ» у парафії лише в 1"]);
    expect(texts(1)).toEqual(["ім'я «Ѳекла» у списках лише 2"]);
    expect(texts(2)).toContain("ім'я «Фома» осучаснене? у списках частіше «Ѳома»");
  });

  it("marks surnames that disagree in a household", () => {
    const text = `scan s2
cols L 100 900
page L
1000;H;m;Иванъ;Петровъ;Сидорукъ;50;;
1100;S;m;Петръ;Ивановъ;Сидорокъ;20;;
`;
    const other = parseNotation(text);
    const marked = flagRows(other, lexiconsOf(DICTIONARIES, [other]));
    expect(marked.get(0)?.map((r) => r.kind)).toContain("household-surname");
    expect(marked.get(1)?.map((r) => r.kind)).toContain("household-surname");
  });
});

describe("groups, tiles and requests", () => {
  const file = parseNotation(FILE);
  const lexicons = lexiconsOf(DICTIONARIES, [file, PARISH]);
  const flags = flagRows(file, lexicons);
  const groups = groupRows(file, flags, lexicons, {
    width: 6200,
    height: 4700,
    pages: pageBounds(6200),
    lines: LINES,
    zoom: 3,
  });

  it("groups neighbouring rows of a page and cuts the band from the lines above and below", () => {
    expect(groups.map((g) => g.rows.map((r) => r.line))).toEqual([
      [file.rows[3]?.line, file.rows[4]?.line, file.rows[5]?.line],
      [file.rows[6]?.line],
    ]);
    const [first] = groups;
    const tile = first?.crops[0];
    expect(tile?.x).toBe(950);
    expect(tile?.y).toBe(1500);
    expect((tile?.y ?? 0) + (tile?.h ?? 0)).toBe(2120);
    expect(tile?.marks?.map((m) => m.text)).toEqual(["#1", "#2", "#3"]);
    expect(tile?.marks?.[0]?.y).toBe(1660);
    expect(first?.crops.at(-1)?.kind).toBe("row");
    expect(first?.rows[1]?.candidates.patronymic?.[0]?.form).toBe("Петровъ");
  });

  it("keeps every tile inside the largest image and covers the width with overlap", () => {
    const tiles = tilePlan(950, 2130, { y0: 1000, y1: 1450 }, 3, [], "L");
    expect(tiles.length).toBeGreaterThan(1);
    for (const t of tiles) {
      const w = t.outW + t.left + t.right;
      expect(w).toBeLessThanOrEqual(2576);
      expect(t.outH).toBeLessThanOrEqual(2576);
      expect(w * t.outH).toBeLessThanOrEqual(3_600_000);
      expect(t.scale).toBe(3);
    }
    expect(tiles[0]?.x).toBe(950);
    expect((tiles.at(-1)?.x ?? 0) + (tiles.at(-1)?.w ?? 0)).toBe(2130);
    expect((tiles[0]?.x ?? 0) + (tiles[0]?.w ?? 0)).toBeGreaterThan(tiles[1]?.x ?? 0);
  });

  it("packs groups into requests of at most twenty images, keys counted in each", () => {
    const many = Array.from({ length: 12 }, () => groups[1]).filter((g) => g !== undefined);
    const requests = packRequests("s1", many);
    expect(requests.length).toBeGreaterThan(1);
    for (const r of requests) {
      expect(r.groups.reduce((n, g) => n + g.crops.length, 0)).toBeLessThanOrEqual(MAX_IMAGES);
      expect(r.groups.flatMap((g) => g.rows.map((x) => x.key))[0]).toBe("r1");
    }
    expect(requests.map((r) => r.customId).slice(0, 2)).toEqual(["s_s1-r1", "s_s1-r2"]);
    expect(recheckId("x".repeat(70), 1)).toMatch(/^h_[0-9a-f]{16}-r1$/u);
    expect(recheckId("x".repeat(60), 1)).toMatch(/^q_[0-9a-f]{16}$/u);
  });

  it("writes a request without the words of the first pass, with candidates, images and the plan", () => {
    const [request] = packRequests("s1", groups);
    if (request === undefined) throw new Error("no request");
    const images = request.groups.map((g) =>
      g.crops.map((crop) => ({ crop, bytes: new Uint8Array([1]) })),
    );
    const content = recheckContent({ request, file, images });
    const text = content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
    expect(text).toContain(
      "r2: #2 on the crops, y 1790: head of household, man, the row has a surname. Check: patronymic, surname.",
    );
    expect(text).toContain("candidates of the case (given name): Меланія (65)");
    // English around the words of the case (AGENTS.md, «English for models»).
    expect(cyrillicProse(text.replace(/^ {2}candidates of the case .*$/gmu, ""))).toEqual([]);
    // The words of the first pass are not shown: they would lead the reader back to them.
    expect(text).not.toContain("Маланія");
    expect(text).not.toContain("1770#23");
    expect(content.filter((b) => b.type === "image")).toHaveLength(
      request.groups.reduce((n, g) => n + g.crops.length, 0),
    );
    const line = recheckRequest({
      customId: request.customId,
      model: "claude-opus-5-5",
      effort: "high",
      maxTokens: 16_000,
      system: recheckInstructions("правила справи"),
      content,
    });
    expect(line.params.output_config).toEqual({ effort: "high" });
    expect(JSON.stringify(line.params.system)).toContain("правила справи");
    const plan = planOf([request]);
    expect(plan.requests[0]?.rows.map((r) => r.key)).toEqual(["r1", "r2", "r3", "r4"]);
    expect(plan.requests[0]?.rows[0]?.raw).toBe("1640#22;D;f;Наталія;;;35;;");
  });
});
