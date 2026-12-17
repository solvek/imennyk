// Name parts the confession register does not write, derived from the households of a run: the
// rules of skills/imennyk/references/document-types/confession.md, «Derived names». People are fictional.
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { compactIntoRun } from "../../src/indexing/compact-run.ts";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import {
  deriveNames,
  derivedNote,
  derivedPartsOf,
  formalOf,
  patronymicFor,
  possessiveOf,
  surnameFor,
} from "../../src/indexing/derive-names.ts";
import { caseHints } from "../../src/indexing/hints.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { compactToReading } from "../../src/indexing/compact.ts";
import { startRun } from "../../src/indexing/run.ts";

function bank() {
  const db = openCaseDb(":memory:");
  for (const name of ["s1", "s2"]) {
    db.prepare("insert into scan (name, url, width, height) values (?, 'u', 3000, 4000)").run(name);
  }
  const run = startRun(db, { startedAt: "2026-12-17T10:00:00Z", model: "m" });
  return { db, run };
}

/** Ingests the compact text without deriving, as a bank read before `derive-names` existed. */
function ingestOnly(db: ReturnType<typeof bank>["db"], run: number, text: string): void {
  const { reading } = compactToReading(text, { start: { m: 0, f: 0 } });
  ingestReading(db, run, reading);
}

const HOUSE = `scan s1
year 1912
place Вигадане settlement
cols L 100 900
page L
1850;H;m;Гордѣй;Александровъ;Вигаданюкъ;44;;
1900;W;f;Параскева;Іоакимова;;40;;
1950;S;m;Герасимъ;;;12;;
2000;D;f;Марія;;;8;;
2100;s;m;Иванъ;;;20;;
2200;s;m;Захарій;;;29;;женатъ
2300;W@2200;f;Анастасія;Жданова;;27;;
2400;S@2200;m;Владиміръ;;;5;;
2450;D@2200;f;Ксенія;;;3;;
2500;H;f;Марія;Несторова;Вигадинская;45;;
2600;s;m;Ксенофонтъ;;;24;;
2650;d;f;Ольга;;;20;;
2700;H;m;Петръ;Лукинъ;Вигадовскій;50;;
2750;W;f;Анна;;;45;;
2800;D;f;Ѳекла;;;18;;
2850;K:братъ:1:1;m;Корнилій;;;40;;
2900;K:сестра:1:1;f;Агафія;;;35;;
2950;K:внучка:2:0;f;Меланія;;;2;;
3000;H;m;Лука;;Вигадько;60;;
3050;S;m;Илія;;Свой;30;;
3100;D;f;Пелагея;Лукина;;25;;
`;

const personRow = z.object({
  given: z.string().nullable(),
  patronymic: z.string().nullable(),
  surname: z.string().nullable(),
});

function persons(db: ReturnType<typeof bank>["db"]) {
  return selectRows(db, personRow, "select given, patronymic, surname from person order by id").map(
    (p) => [p.given, p.patronymic, p.surname].filter((w) => w !== null).join(" "),
  );
}

function notes(db: ReturnType<typeof bank>["db"]) {
  return selectRows(
    db,
    z.object({ given: z.string(), value: z.string() }),
    `select p.given, a.value from attribute a join person p on p.id = a.person_id
      where a.type = 'note' order by a.id`,
  ).map((n) => `${n.given}: ${n.value}`);
}

describe("deriveNames", () => {
  it("fills the members' surnames and patronymics from their households", () => {
    const { db, run } = bank();
    ingestOnly(db, run, HOUSE);
    const derived = deriveNames(db, run);
    expect(persons(db)).toEqual([
      "Гордѣй Александровъ Вигаданюкъ",
      // A wife: her husband's surname; her patronymic is her father's and is never derived.
      "Параскева Іоакимова Вигаданюкъ",
      // Children of the head and his wife, and of the head only.
      "Герасимъ Гордѣевъ Вигаданюкъ",
      "Марія Гордѣева Вигаданюкъ",
      "Иванъ Гордѣевъ Вигаданюкъ",
      "Захарій Гордѣевъ Вигаданюкъ",
      // The wife of the son and their children: through the son's derived surname.
      "Анастасія Жданова Вигаданюкъ",
      "Владиміръ Захаріевъ Вигаданюкъ",
      "Ксенія Захаріева Вигаданюкъ",
      // A widow's household: her surname in the gender form, no patronymic.
      "Марія Несторова Вигадинская",
      "Ксенофонтъ Вигадинскій",
      "Ольга Вигадинская",
      "Петръ Лукинъ Вигадовскій",
      "Анна Вигадовская",
      "Ѳекла Петрова Вигадовская",
      // A brother and an unmarried sister of the head: his surname and patronymic.
      "Корнилій Лукинъ Вигадовскій",
      "Агафія Лукина Вигадовская",
      // A granddaughter: whose child she is the row does not say.
      "Меланія",
      "Лука Вигадько",
      // What was read stays: the son's own surname, the daughter's own patronymic.
      "Илія Лукинъ Свой",
      "Пелагея Лукина Вигадько",
    ]);
    expect(derived).toEqual({
      persons: 16,
      surnames: { father: 8, mother: 2, husband: 3, sibling: 2 },
      patronymics: { father: 8, mother: 0, husband: 0, sibling: 2 },
    });
    expect(notes(db)).toContain(
      "Герасимъ: Прізвище й по батькові виведено з запису батька; у документі не записано",
    );
    expect(notes(db)).toContain(
      "Параскева: Прізвище виведено з запису чоловіка; у документі не записано",
    );
    expect(notes(db)).toContain(
      "Ксенофонтъ: Прізвище виведено з запису матері; у документі не записано",
    );
    expect(notes(db)).toContain(
      "Илія: По батькові виведено з запису батька; у документі не записано",
    );
    expect(notes(db)).toContain(
      "Агафія: Прізвище й по батькові виведено з запису голови двору (брата чи сестри); у документі не записано",
    );
  });

  it("writes no name mention for a derived part", () => {
    const { db, run } = bank();
    ingestOnly(db, run, HOUSE);
    const count = (): number =>
      selectRows(db, z.object({ n: z.number() }), "select count(*) as n from name_mention")[0]?.n ??
      0;
    const before = count();
    deriveNames(db, run);
    expect(count()).toBe(before);
  });

  it("changes nothing when run again", () => {
    const { db, run } = bank();
    ingestOnly(db, run, HOUSE);
    deriveNames(db, run);
    const names = persons(db);
    const written = notes(db);
    expect(deriveNames(db, run)).toEqual({
      persons: 0,
      surnames: { father: 0, mother: 0, husband: 0, sibling: 0 },
      patronymics: { father: 0, mother: 0, husband: 0, sibling: 0 },
    });
    expect(persons(db)).toEqual(names);
    expect(notes(db)).toEqual(written);
  });

  it("leaves a married or widowed woman's surname and a mother's derived surname alone", () => {
    const { db, run } = bank();
    ingestOnly(
      db,
      run,
      `scan s1
year 1912
cols L 100 900
page L
1000;H;m;Иванъ;Петровъ;Вигаданецъ;60;;
1100;D;f;Ганна;;;35;;вдова
1200;S@1100;m;Павелъ;;;10;;
1300;D;f;Ирина;;;30;;
1400;K:зять:0:1;m;Остапъ;;;32;;
1500;K:сестра:1:1;f;Текла;;;55;;вдова
1600;S@1500;m;Левъ;;;20;;
`,
    );
    deriveNames(db, run);
    expect(persons(db)).toEqual([
      "Иванъ Петровъ Вигаданецъ",
      // A daughter with a child and no husband in the household may be a widow: patronymic only.
      "Ганна Иванова",
      // Her son: no father in the household, her surname was not read.
      "Павелъ",
      "Ирина Иванова Вигаданецъ",
      "Остапъ",
      // A sister with children of her own may carry a married surname: her patronymic only.
      "Текла Петрова",
      "Левъ",
    ]);
  });

  it("derives the formal patronymic where the register writes «-вичъ» forms", () => {
    const { db, run } = bank();
    ingestOnly(
      db,
      run,
      `scan s1
year 1912
cols L 100 900
page L
1000;H;m;Иванъ;Петровичъ;Вигаданецъ;60;;
1100;S;m;Петръ;;;30;;
1150;D;f;Анна;;;28;;
1200;K:братъ:1:1;m;Лука;;;55;;
1250;K:сестра:1:1;f;Ирина;;;50;;
`,
    );
    deriveNames(db, run);
    expect(persons(db)).toEqual([
      "Иванъ Петровичъ Вигаданецъ",
      "Петръ Ивановичъ Вигаданецъ",
      "Анна Ивановна Вигаданецъ",
      "Лука Петровичъ Вигаданецъ",
      "Ирина Петровна Вигаданецъ",
    ]);
  });

  it("gives a sibling of a woman head her patronymic but not her surname", () => {
    const { db, run } = bank();
    ingestOnly(
      db,
      run,
      `scan s1
year 1946
cols L 100 900
page L
1000;H;f;Анна;Ильинична;Вигаданая;30;;
1100;K:брат:1:1;m;Петр;;;35;;
`,
    );
    deriveNames(db, run);
    expect(persons(db)).toEqual(["Анна Ильинична Вигаданая", "Петр Ильич"]);
  });

  it("takes a sibling from a «kin» tie without a relation word and from a «relative» «брат»", () => {
    const { db, run } = bank();
    ingestOnly(
      db,
      run,
      `scan s1
year 1946
cols L 100 900
page L
1000;H;m;Иван;Петрович;Вигаданюк;40;;
1100;K:брат:1:1;m;Семен;;;35;;
`,
    );
    db.prepare("update tie set relation = null where type = 'kin'").run();
    deriveNames(db, run);
    expect(persons(db)).toEqual(["Иван Петрович Вигаданюк", "Семен Петрович Вигаданюк"]);

    const other = bank();
    ingestOnly(
      other.db,
      other.run,
      `scan s1
year 1946
cols L 100 900
page L
1000;H;m;Иван;Петрович;Вигаданюк;40;;
1100;K:брат:1:1;m;Семен;;;35;;
`,
    );
    other.db
      .prepare(
        "update tie set type = 'relative', relation = 'брат', up = null, down = null where type = 'kin'",
      )
      .run();
    deriveNames(other.db, other.run);
    expect(persons(other.db)).toEqual(["Иван Петрович Вигаданюк", "Семен Петрович Вигаданюк"]);
  });

  it("is applied by `compact`, also to a household continued on the next scan", () => {
    const { db, run } = bank();
    const first = compactIntoRun(
      db,
      run,
      `scan s1
year 1912
place Вигадане settlement
cols L 100 900
page L
1000;H;m;Ѳома;Яковлевъ;Вигаданюкъ;40;;
1100;W;f;Ирина;;;35;;
`,
    );
    expect(first.derived.surnames.husband).toBe(1);
    const second = compactIntoRun(
      db,
      run,
      `scan s2
year 1912
place -
cols L 100 900
page L
cont -
300;D;f;Варвара;;;3;;
`,
    );
    expect(second.derived).toEqual({
      persons: 1,
      surnames: { father: 1, mother: 0, husband: 0, sibling: 0 },
      patronymics: { father: 1, mother: 0, husband: 0, sibling: 0 },
    });
    expect(persons(db)).toEqual([
      "Ѳома Яковлевъ Вигаданюкъ",
      "Ирина Вигаданюкъ",
      "Варвара Ѳомина Вигаданюкъ",
    ]);
  });

  it("does not count derived parts among the names read in the case", () => {
    const { db, run } = bank();
    ingestOnly(db, run, HOUSE);
    deriveNames(db, run);
    const surnames = caseHints(db, { kind: "surname" }).names;
    expect(surnames.find((n) => n.text === "Вигаданюкъ")?.count).toBe(1);
    const patronymics = caseHints(db, { kind: "patronymic" }).names;
    expect(patronymics.find((n) => n.text === "Гордѣевъ")).toBeUndefined();
  });
});

describe("name forms", () => {
  it("builds the possessive patronymic of a father's given name", () => {
    const cases: [string, string][] = [
      ["Иванъ", "Ивановъ"],
      ["Василій", "Василіевъ"],
      ["Гордѣй", "Гордѣевъ"],
      ["Андрей", "Андреевъ"],
      ["Илія", "Ильинъ"],
      ["Лука", "Лукинъ"],
      ["Ѳома", "Ѳоминъ"],
      ["Никита", "Никитинъ"],
      ["Димитрій", "Димитріевъ"],
      ["Ѳеодоръ", "Ѳеодоровъ"],
      ["Петръ", "Петровъ"],
      ["Павелъ", "Павловъ"],
      ["Яковъ", "Яковлевъ"],
      ["Михаилъ", "Михайловъ"],
      ["Левъ", "Львовъ"],
      ["Николай", "Николаевъ"],
      ["Савва", "Саввинъ"],
      ["Игорь", "Игоревъ"],
    ];
    for (const [given, patronymic] of cases) expect(possessiveOf(given, true)).toBe(patronymic);
    expect(possessiveOf("Иван", false)).toBe("Иванов");
    for (const given of ["Павло", "Захарія", "", "Иванъ Петръ"]) {
      expect(possessiveOf(given, true)).toBeUndefined();
    }
  });

  it("builds the formal patronymic of a father's given name", () => {
    const cases: [string, string][] = [
      ["Иван", "Иванович"],
      ["Андрей", "Андреевич"],
      ["Николай", "Николаевич"],
      ["Василий", "Васильевич"],
      ["Григорий", "Григорьевич"],
      ["Дмитрий", "Дмитриевич"],
      ["Яков", "Яковлевич"],
      ["Павел", "Павлович"],
      ["Михаил", "Михайлович"],
      ["Лев", "Львович"],
      ["Игорь", "Игоревич"],
      ["Илья", "Ильич"],
      ["Лука", "Лукич"],
      ["Никита", "Никитич"],
    ];
    for (const [given, patronymic] of cases) expect(formalOf(given, false)).toBe(patronymic);
    expect(formalOf("Иванъ", true)).toBe("Ивановичъ");
    expect(formalOf("Василій", true)).toBe("Василіевичъ");
    for (const given of ["Павло", "Захарія", "Анна", ""])
      expect(formalOf(given, false)).toBeUndefined();
  });

  it("puts a patronymic into the form of the other gender in its own style", () => {
    expect(patronymicFor("Иванович", "female")).toBe("Ивановна");
    expect(patronymicFor("Ивановичъ", "female")).toBe("Ивановна");
    expect(patronymicFor("Ивановна", "male")).toBe("Иванович");
    expect(patronymicFor("Ильич", "female")).toBe("Ильинична");
    expect(patronymicFor("Ильинична", "male")).toBe("Ильич");
    expect(patronymicFor("Гордѣевъ", "female")).toBe("Гордѣева");
    expect(patronymicFor("Гордѣева", "female")).toBe("Гордѣева");
    expect(patronymicFor("Гордѣева", "male")).toBeUndefined();
  });

  it("puts a surname into the form of the other gender only where it is safe", () => {
    expect(surnameFor("Вигадинскій", "male", "female")).toBe("Вигадинская");
    expect(surnameFor("Вигадецкій", "male", "female")).toBe("Вигадецкая");
    expect(surnameFor("Вигадный", "male", "female")).toBe("Вигадная");
    expect(surnameFor("Вигадой", "male", "female")).toBe("Вигадая");
    expect(surnameFor("Вигаданюкъ", "male", "female")).toBe("Вигаданюкъ");
    expect(surnameFor("Вигадинская", "female", "male")).toBe("Вигадинскій");
    expect(surnameFor("Вигаданюкъ", "female", "male")).toBe("Вигаданюкъ");
    for (const surname of ["Вигадная", "Вигадова", "Вигадска"]) {
      expect(surnameFor(surname, "female", "male")).toBeUndefined();
    }
  });

  it("reads back the parts of its own notes only", () => {
    expect(derivedPartsOf(derivedNote(new Set(["surname", "patronymic"]), "father"))).toEqual([
      "surname",
      "patronymic",
    ]);
    expect(derivedPartsOf(derivedNote(new Set(["patronymic"]), "sibling"))).toEqual(["patronymic"]);
    expect(derivedPartsOf("Прізвище нерозбірливе")).toEqual([]);
  });
});
