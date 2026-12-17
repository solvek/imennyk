// Hints for reading a scan: what the case database already knows. Only this database is looked at:
// a case keeps its dictionary and its names apart from every other case.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { BaseDictionary } from "../dictionary/base.ts";
import { selectRows } from "./db.ts";
import { derivedPartSql } from "./derive-names.ts";

export const NAME_KINDS = ["given", "patronymic", "surname"] as const;
export type NameKind = (typeof NAME_KINDS)[number];

/** The kind named on the command line; undefined when none is named, an error for any other. */
export function parseNameKind(value: string | undefined): NameKind | undefined {
  if (value === undefined) return undefined;
  const kind = NAME_KINDS.find((candidate) => candidate === value);
  if (kind === undefined) {
    throw new Error(`kind must be given, patronymic or surname: ${value}`);
  }
  return kind;
}

export interface DictionaryHint {
  readonly kind: string;
  readonly word: string;
  readonly canon: string | null;
  readonly note: string | null;
  /** Set on a word of the base dictionary (a snapshot of Predok), not of the case. */
  readonly origin?: "predok";
}

export interface NameHint {
  readonly kind: NameKind;
  readonly text: string;
  /** How many persons of the case carry it, in all runs. */
  readonly count: number;
}

export interface CaseHints {
  readonly dictionary: readonly DictionaryHint[];
  /** By kind, then the most frequent first. */
  readonly names: readonly NameHint[];
}

const dictionaryRow = z.object({
  kind: z.string(),
  word: z.string(),
  canon: z.string().nullable(),
  note: z.string().nullable(),
});
const nameRow = z.object({ text: z.string(), count: z.number() });

/**
 * The words of the base dictionary (the snapshots of Predok) as dictionary hints: a surname or a
 * place by its form, and every other spelling with the form as its canon. A place names its id at
 * Predok and its type in the note.
 */
export function baseHints(base: BaseDictionary, kind?: NameKind): DictionaryHint[] {
  const hints: DictionaryHint[] = [];
  const add = (
    hintKind: string,
    form: string,
    variants: readonly string[],
    note: string | null,
  ) => {
    hints.push({ kind: hintKind, word: form, canon: null, note, origin: "predok" });
    for (const variant of variants) {
      if (variant !== form) {
        hints.push({ kind: hintKind, word: variant, canon: form, note, origin: "predok" });
      }
    }
  };
  if (kind === undefined || kind === "surname") {
    for (const surname of base.surnames) add("surname", surname.form, surname.variants, "Predok");
  }
  if (kind === undefined) {
    for (const place of base.places) {
      add("place", place.form, place.variants, `Predok ${place.id} ${place.type ?? ""}`.trim());
    }
  }
  return hints;
}

/**
 * The dictionary of the case and the distinct given names, patronymics and surnames of its persons
 * (as they stand now, with the fixes of the review), with how often each occurs; a part derived
 * from the household (`deriveNames`) was not read and is not counted. `kind` narrows
 * both to one kind of word. `base` (the snapshots of Predok) lies under the dictionary of the case:
 * its words come after those of the case, and a word the case has is not repeated from the base.
 */
export function caseHints(
  db: DatabaseSync,
  options: { readonly kind?: NameKind; readonly base?: BaseDictionary } = {},
): CaseHints {
  const kinds = options.kind === undefined ? NAME_KINDS : [options.kind];
  const own = selectRows(
    db,
    dictionaryRow,
    `select kind, word, canon, note from dict_entry
      ${options.kind === undefined ? "" : "where kind = ?"} order by kind, word`,
    options.kind === undefined ? [] : [options.kind],
  );
  const names = kinds.flatMap((kind) =>
    // `kind` is one of the three column names of `person`, never user text.
    selectRows(
      db,
      nameRow,
      `select ${kind} as text, count(*) as count from person p where ${kind} is not null
          and not ${derivedPartSql(kind)}
        group by ${kind} order by count(*) desc, ${kind}`,
    ).map((row) => ({ kind, text: row.text, count: row.count })),
  );
  const taken = new Set(own.map((entry) => `${entry.kind}\t${entry.word}`));
  const below = options.base === undefined ? [] : baseHints(options.base, options.kind);
  const seen = new Set<string>();
  const dictionary = [...own];
  for (const entry of below) {
    const key = `${entry.kind}\t${entry.word}`;
    if (taken.has(key) || seen.has(key)) continue;
    seen.add(key);
    dictionary.push(entry);
  }
  return { dictionary, names };
}

const KIND_TITLES: Readonly<Record<NameKind, string>> = {
  given: "Given names",
  patronymic: "Patronymics",
  surname: "Surnames",
};

/** The hints as text for the agent: the dictionary first, then every kind of name. */
export function formatHints(hints: CaseHints): string {
  const lines: string[] = [`# Case dictionary (${String(hints.dictionary.length)})`];
  for (const entry of hints.dictionary) {
    lines.push([entry.kind, entry.word, entry.canon ?? "", entry.note ?? ""].join("\t"));
  }
  for (const kind of NAME_KINDS) {
    const names = hints.names.filter((name) => name.kind === kind);
    // A kind that was not asked for, or has nothing read yet, gets no empty section.
    if (names.length === 0) continue;
    lines.push("", `# ${KIND_TITLES[kind]}, distinct: ${String(names.length)}`);
    for (const name of names) lines.push(`${String(name.count)}\t${name.text}`);
  }
  return `${lines.join("\n")}\n`;
}
