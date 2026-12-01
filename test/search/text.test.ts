// Words and skeletons of the search index.
import { describe, expect, it } from "vitest";
import { indexedText, matchQuery, skeleton, words } from "../../src/search/text.ts";

const skel = (word: string): string => skeleton(words(word)[0] ?? "");

describe("words", () => {
  it("lowers the case and drops stress marks and apostrophes, keeping й and ї", () => {
    expect(words("ІВА́Н Мар'яна Мар’яна, Їжак-Йосип 1862")).toEqual([
      "іван",
      "маряна",
      "маряна",
      "їжак",
      "йосип",
      "1862",
    ]);
  });
});

describe("skeleton", () => {
  it.each([
    ["Ковальчук", "Ковалчук", "Kowalczuk", "Kovalchuk", "Kovalčuk"],
    ["Марія", "Мария", "Марья", "Maria", "Marja"],
    ["Юрій", "Юрий", "Yuriy", "Jurij"],
    ["Щербак", "Szczerbak", "Shcherbak"],
    ["Жук", "Żuk", "Zhuk"],
    ["Гнат", "Hnat", "Gnat"],
    ["Ілля", "Илья", "Ilja", "Ilya"],
    ["Федоръ", "Ѳедор", "Fedor"],
    ["Семен", "Сѣменъ", "Semen"],
    ["Андрієвич", "Андреевич"],
  ])("folds %s and its spellings into one skeleton", (...spellings) => {
    expect(new Set(spellings.map(skel)).size).toBe(1);
  });

  it("keeps different names apart", () => {
    expect(skel("Ковальчук")).not.toBe(skel("Коваль"));
    expect(skel("Марія")).not.toBe(skel("Марина"));
    expect(skel("Хома")).not.toBe(skel("Гома"));
  });

  it("leaves digits as they are", () => {
    expect(skel("1862")).toBe("1862");
  });
});

describe("indexedText", () => {
  it("joins the words and skeletons of the non-empty parts", () => {
    expect(indexedText(["Іван", null, "Ковальчук"])).toEqual({
      words: "іван ковальчук",
      skeleton: "ivan kovalčuk",
    });
  });
});

describe("matchQuery", () => {
  it("asks for every word as a prefix of the word or of its skeleton", () => {
    expect(matchQuery("Іван Ковальчук")).toBe(
      '(words : "іван" * OR skeleton : "ivan" *) AND (words : "ковальчук" * OR skeleton : "kovalčuk" *)',
    );
  });

  it("drops a trailing i of the skeleton, which may start я, є or ю", () => {
    expect(matchQuery("Мари")).toBe('(words : "мари" * OR skeleton : "mar" *)');
  });

  it("lets no FTS5 syntax through", () => {
    expect(matchQuery('"Іван" OR (NEAR*) -x ^y')).toBe(
      '(words : "іван" * OR skeleton : "ivan" *) AND (words : "or" * OR skeleton : "or" *) AND ' +
        '(words : "near" * OR skeleton : "near" *) AND (words : "x" * OR skeleton : "ks" *) AND ' +
        'words : "y" *',
    );
    expect(matchQuery(' "*() ')).toBeUndefined();
  });
});
