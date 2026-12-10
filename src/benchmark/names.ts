// The names of the reading benchmark: how two spellings of a given name, a patronymic or a surname
// are found to be one name. Both sides are brought to the canon of a name dictionary given from
// outside (Predok makes it from its table of names) and of the surname snapshots of the case;
// without a canon, spellings are compared with the old letters taken as the new ones.
import { z } from "zod";
import type { SnapshotSurname } from "../dictionary/snapshot.ts";
import { distance } from "../read/dictionary.ts";

/** The canon file: spelling → canon, for given names and for surnames. */
export const canonFileSchema = z.strictObject({
  given: z.record(z.string().min(1), z.string().min(1)).default({}),
  surname: z.record(z.string().min(1), z.string().min(1)).default({}),
});
export type CanonFile = z.infer<typeof canonFileSchema>;

export type NameField = "given" | "patronymic" | "surname";
export const NAME_FIELDS: readonly NameField[] = ["given", "patronymic", "surname"];

export function isNameField(value: string): value is NameField {
  return value === "given" || value === "patronymic" || value === "surname";
}

const LETTERS: Readonly<Record<string, string>> = {
  ѣ: "е",
  і: "и",
  ї: "и",
  ѳ: "ф",
  ѵ: "и",
};

/**
 * The spelling with the old letters as the new ones: lower case, ѣ=е, і=и, ї=и, ѳ=ф, ѵ=и, a final
 * ъ dropped, apostrophes, hyphens and spaces left out.
 */
export function normalizeName(spelling: string): string {
  return spelling
    .toLowerCase()
    .replace(/['’ʼ`\-\s]/gu, "")
    .replace(/[ѣіїѳѵ]/gu, (letter) => LETTERS[letter] ?? letter)
    .replace(/ъ$/u, "");
}

/** A canon of one kind of names: by the normalized spelling, the normalized canon. */
type CanonMap = ReadonlyMap<string, string>;

/** The canons of given names and surnames, ready for lookups. */
export interface NameCanon {
  readonly given: CanonMap;
  readonly surname: CanonMap;
}

/**
 * The lookup of one kind. Two spellings may meet under one normalized form (Ѳеодоръ and Феодор);
 * a pair that leads to another name wins over one that points at itself, and canons of canons are
 * followed to the end.
 */
function canonMap(pairs: readonly (readonly [string, string])[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const [spelling, canon] of pairs) {
    const from = normalizeName(spelling);
    const to = normalizeName(canon);
    const known = map.get(from);
    if (known === undefined || (known === from && to !== from)) map.set(from, to);
  }
  // A canon is a known name too.
  for (const to of [...map.values()]) if (!map.has(to)) map.set(to, to);
  for (const [from, to] of map) {
    let end = to;
    const seen = new Set([from]);
    while (!seen.has(end)) {
      seen.add(end);
      const next = map.get(end);
      if (next === undefined || next === end) break;
      end = next;
    }
    map.set(from, end);
  }
  return map;
}

/** The canon from the canon file and the surname snapshots of the case (variants → form). */
export function nameCanon(
  file: CanonFile | undefined,
  surnames: readonly SnapshotSurname[] = [],
): NameCanon {
  const givenPairs = Object.entries(file?.given ?? {});
  const surnamePairs: (readonly [string, string])[] = [
    ...Object.entries(file?.surname ?? {}),
    ...surnames.flatMap((s) => [
      [s.form, s.form] as const,
      ...s.variants.map((v) => [v, s.form] as const),
    ]),
  ];
  return {
    given: canonMap(givenPairs),
    surname: canonMap(surnamePairs),
  };
}

export const EMPTY_CANON: NameCanon = nameCanon(undefined);

/** Endings of a patronymic, longest first, in normalized letters. */
const PATRONYMIC_ENDINGS = [
  "овичъ",
  "евичъ",
  "ович",
  "евич",
  "овна",
  "евна",
  "ивна",
  "ова",
  "ева",
  "ов",
  "ев",
  "ив",
].map(normalizeName);

/**
 * A name as compared: the canon keys it may stand for (one, except a patronymic, which may lead to
 * several given names of the father), and whether the canon knew it.
 */
export interface NameKey {
  readonly keys: readonly string[];
  readonly known: boolean;
}

function lookup(map: CanonMap, normalized: string): NameKey {
  const canon = map.get(normalized);
  return canon === undefined
    ? { keys: [normalized], known: false }
    : { keys: [canon], known: true };
}

/** The given names a root of a patronymic may come from: Матве → матвей, Павл → павло, Яковл → яков. */
function rootForms(root: string): string[] {
  const forms = [root, `${root}о`, `${root}й`, `${root}ий`, `${root}а`];
  if (root.endsWith("л")) forms.push(root.slice(0, -1));
  if (root.endsWith("ь")) forms.push(`${root.slice(0, -1)}ий`);
  return forms;
}

/**
 * The father's given names of a patronymic: the given names of the canon its root may come from
 * (Матвѣевъ → матве → Матвѣй), and the whole word when the canon knows it as a given name (Предок
 * gives «Матвій» or «Яків» for a patronymic). Without an ending the word is a given name itself.
 */
function fatherName(canon: NameCanon, normalized: string): NameKey {
  const ending = PATRONYMIC_ENDINGS.find(
    (end) => normalized.endsWith(end) && normalized.length > end.length + 1,
  );
  if (ending === undefined) return lookup(canon.given, normalized);
  const root = normalized.slice(0, -ending.length);
  const forms = [...rootForms(root), normalized].filter((form) => canon.given.has(form));
  if (forms.length === 0) return { keys: [root], known: false };
  const keys = new Set(forms.flatMap((form) => lookup(canon.given, form).keys));
  return { keys: [...keys].toSorted(), known: true };
}

/** The keys a name part is compared by. */
export function nameKey(canon: NameCanon, field: NameField, spelling: string): NameKey {
  const normalized = normalizeName(spelling);
  switch (field) {
    case "given":
      return lookup(canon.given, normalized);
    case "surname":
      return lookup(canon.surname, normalized);
    case "patronymic":
      return fatherName(canon, normalized);
  }
}

/** Whether two spellings are one name: they share a canon key. */
export function sameName(left: NameKey, right: NameKey): boolean {
  return left.keys.some((key) => right.keys.includes(key));
}

/** How alike two keys are: 1 − Levenshtein distance / the longer length. */
export function likeness(left: string, right: string): number {
  const longest = Math.max(left.length, right.length);
  if (longest === 0) return 1;
  return 1 - distance(left, right, longest) / longest;
}

/** How alike two names are: their most alike keys. */
export function nameLikeness(left: NameKey, right: NameKey): number {
  return Math.max(...left.keys.flatMap((a) => right.keys.map((b) => likeness(a, b))));
}
