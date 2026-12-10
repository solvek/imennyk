import { describe, expect, it } from "vitest";
import {
  canonFileSchema,
  EMPTY_CANON,
  nameCanon,
  nameKey,
  normalizeName,
  sameName,
  type NameField,
} from "../../src/benchmark/names.ts";

const canon = nameCanon(
  canonFileSchema.parse({
    given: {
      Ѳеодоръ: "Ѳеодоръ",
      Феодор: "Федір",
      Матвѣй: "Матвій",
      Іван: "Іван",
      Иванъ: "Іван",
      Симеонъ: "Семен",
      Михайло: "Михайло",
      Михайл: "Михайл",
      Павло: "Павло",
      Павла: "Павлина",
      Яків: "Яків",
      Яковъ: "Яків",
    },
    surname: { Придуманъ: "Придуман" },
  }),
  [{ form: "Небувалець", variants: ["Небувалецъ"], n: 1, places: [] }],
);

function same(
  c: typeof canon,
  leftField: NameField,
  left: string,
  rightField: NameField,
  right: string,
): boolean {
  return sameName(nameKey(c, leftField, left), nameKey(c, rightField, right));
}

describe("benchmark names", () => {
  it("takes the old letters as the new ones", () => {
    expect(normalizeName("Небувалецъ")).toBe(normalizeName("Небувалец"));
    expect(normalizeName("Ѳеодосія")).toBe("феодосия");
    expect(normalizeName("Вѣра")).toBe("вера");
    expect(normalizeName("Коваль-Вигаданий")).toBe("ковальвигаданий");
    expect(same(EMPTY_CANON, "surname", "Небувалецъ", "surname", "Небувалец")).toBe(true);
  });

  it("keeps a name the canon does not know as its normalized spelling", () => {
    expect(nameKey(canon, "given", "Онисимъ")).toEqual({ keys: ["онисим"], known: false });
  });

  it("brings both sides to the canon; a pair leading to another name wins over a self-canon", () => {
    expect(same(canon, "given", "Ѳеодоръ", "given", "Федір")).toBe(true);
    expect(same(canon, "given", "Иванъ", "given", "Іван")).toBe(true);
    expect(same(canon, "surname", "Придуманъ", "surname", "Придуман")).toBe(true);
  });

  it("takes surname variants of the case snapshots", () => {
    expect(nameKey(canon, "surname", "Небувалецъ")).toEqual({ keys: ["небувалець"], known: true });
  });

  it("brings a patronymic to the father's given name", () => {
    expect(same(canon, "patronymic", "Матвѣевъ", "given", "Матвій")).toBe(true);
    expect(same(canon, "patronymic", "Матвій", "given", "Матвій")).toBe(true);
    expect(same(canon, "patronymic", "Иванова", "given", "Іван")).toBe(true);
    expect(same(canon, "patronymic", "Симеонів", "given", "Семен")).toBe(true);
    expect(nameKey(EMPTY_CANON, "patronymic", "Мироновъ").keys).toEqual(["мирон"]);
    expect(same(EMPTY_CANON, "patronymic", "Мироновъ", "patronymic", "Михайловъ")).toBe(false);
    expect(same(canon, "patronymic", "Михайловъ", "given", "Михайло")).toBe(true);
    expect(same(canon, "patronymic", "Павловъ", "given", "Павло")).toBe(true);
    expect(same(canon, "patronymic", "Яковлевъ", "patronymic", "Яків")).toBe(true);
    expect(same(canon, "patronymic", "Ивановъ", "given", "Іван")).toBe(true);
    expect(same(canon, "patronymic", "Ивановъ", "given", "Матвій")).toBe(false);
  });

  it("refuses a canon file of another shape", () => {
    expect(() => canonFileSchema.parse({ given: { Іван: 1 } })).toThrow();
    expect(() => canonFileSchema.parse({ names: {} })).toThrow();
  });
});
