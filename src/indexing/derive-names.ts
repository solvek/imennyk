// Name parts a confession register does not write, derived from the household: the scribe writes
// the full name of the head only, a member gets what the row says («Герасимъ», «жена его Марія»).
// A child of a father takes his surname (in the gender form) and the patronymic from his given
// name in the possessive style of the register («Гордѣевъ», «Гордѣева»); a child of a mother only
// (a widow's household) takes her surname as read and no patronymic; a wife takes the surname of
// her husband; a brother or an unmarried sister of a male head takes his surname and patronymic,
// a sibling of a female head her patronymic only. Where the read patronymics of the run are mostly
// the formal «-вичъ», «-вна» (an anketa, a list of the 20th century), a patronymic is built in that
// style: «Иванъ» → «Ивановичъ», «Ивановна».
// Works on a run already in the bank (the ties of its households, not the text), fills only empty
// parts and marks every derived part with a `note` of the person; a derived part has no
// `name_mention`, since nothing was read. Running it again changes nothing.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { inTransaction, selectRows } from "./db.ts";

type Gender = "male" | "female";
type Part = "surname" | "patronymic";

/** Where a derived part comes from; the counts of the result are by it. */
export type DeriveRule = "father" | "mother" | "husband" | "sibling";
export const DERIVE_RULES: readonly DeriveRule[] = ["father", "mother", "husband", "sibling"];

/** Whose record a note names, by rule (Ukrainian: the note is for the person). */
const SOURCE: Readonly<Record<DeriveRule, string>> = {
  father: "з запису батька",
  mother: "з запису матері",
  husband: "з запису чоловіка",
  sibling: "з запису голови двору (брата чи сестри)",
};

const TAIL = "; у документі не записано";

/** The note of a person whose parts were derived by the rule. */
export function derivedNote(parts: ReadonlySet<Part>, rule: DeriveRule): string {
  const what =
    parts.has("surname") && parts.has("patronymic")
      ? "Прізвище й по батькові"
      : parts.has("surname")
        ? "Прізвище"
        : "По батькові";
  return `${what} виведено ${SOURCE[rule]}${TAIL}`;
}

const NOTE =
  /^(Прізвище й по батькові|Прізвище|По батькові) виведено з запису .+; у документі не записано$/u;

/** The parts a note of `derivedNote` says were derived; empty for any other note. */
export function derivedPartsOf(note: string): Part[] {
  const what = NOTE.exec(note)?.[1];
  if (what === undefined) return [];
  if (what === "Прізвище") return ["surname"];
  if (what === "По батькові") return ["patronymic"];
  return ["surname", "patronymic"];
}

/** SQL: the note of a derived part of `kind` on the person `p` exists (for queries that count read words). */
export function derivedPartSql(kind: string, person = "p"): string {
  const values =
    kind === "surname"
      ? ["Прізвище", "Прізвище й по батькові"]
      : kind === "patronymic"
        ? ["По батькові", "Прізвище й по батькові"]
        : [];
  if (values.length === 0) return "0";
  const likes = values.map((v) => `a.value like '${v} виведено з запису %${TAIL}'`).join(" or ");
  return `exists (select 1 from attribute a where a.person_id = ${person}.id and a.type = 'note' and (${likes}))`;
}

const KIN_SIBLING = new Set(["брат", "сестра", "брат/сестра"]);

/** Lower case, without a final hard sign: «Братъ» → «брат». */
function plain(word: string): string {
  return word.trim().toLowerCase().replace(/ъ$/u, "");
}

/**
 * The surname in the form of the other gender, or undefined when the form cannot be told safely.
 * Male → female: adjectives «-скій» → «-ская», «-цкій» → «-цкая» (any «-кій», «-гій», «-хій»),
 * «-ый», «-ой» → «-ая»; every other surname stays as it is. Female → male: «-кая» etc. back to
 * «-кій»; another «-ая» and the female forms «-ова», «-ева», «-ина», «-ска», «-цка» have no safe
 * male form.
 */
export function surnameFor(surname: string, from: Gender, to: Gender): string | undefined {
  if (from === to) return surname;
  if (to === "female") {
    const adjective = /^(.*[кгх])(ій|ий)$/u.exec(surname);
    if (adjective?.[1] !== undefined) return `${adjective[1]}ая`;
    const hard = /^(.*)(ый|ой)$/u.exec(surname);
    if (hard?.[1] !== undefined && hard[1] !== "") return `${hard[1]}ая`;
    return surname;
  }
  const adjective = /^(.*[кгх])ая$/u.exec(surname);
  if (adjective?.[1] !== undefined) return `${adjective[1]}ій`;
  if (/(ая|ова|ева|ёва|ина|ына|ска|цка)$/u.test(surname)) return undefined;
  return surname;
}

/** Given names whose possessive form does not follow the rule (as the registers write them). */
const POSSESSIVE_STEM: Readonly<Record<string, string>> = {
  павелъ: "Павлов",
  павел: "Павлов",
  левъ: "Львов",
  лев: "Львов",
  михаилъ: "Михайлов",
  михаил: "Михайлов",
  яковъ: "Яковлев",
  яков: "Яковлев",
  іаковъ: "Іаковлев",
  иаковъ: "Иаковлев",
  илія: "Ильин",
  ілія: "Ільин",
  илья: "Ильин",
};

/**
 * The male possessive patronymic of a father's given name in the register's style: «Иванъ» →
 * «Ивановъ», «Василій» → «Василіевъ», «Гордѣй» → «Гордѣевъ», «Лука» → «Лукинъ», «Илія» →
 * «Ильинъ». `hard` adds the final hard sign of the old spelling. Undefined when no form can be
 * built safely (a name in «-о», «-ія» and the like).
 */
export function possessiveOf(given: string, hard: boolean): string | undefined {
  const name = given.trim();
  if (name === "" || /\s/u.test(name)) return undefined;
  const sign = hard ? "ъ" : "";
  const special = POSSESSIVE_STEM[name.toLowerCase()];
  if (special !== undefined) return `${special}${sign}`;
  let m = /^(.+[жшчщц])ъ?$/u.exec(name);
  if (m?.[1] !== undefined) return `${m[1]}ев${sign}`;
  m = /^(.+[бвгдзклмнпрстфхѳө])ъ?$/u.exec(name);
  if (m?.[1] !== undefined) return `${m[1]}ов${sign}`;
  m = /^(.+)ь$/u.exec(name);
  if (m?.[1] !== undefined && /[бвгдзклмнпрстфх]$/u.test(m[1])) return `${m[1]}ев${sign}`;
  m = /^(.+[аеѣиіоуыэюя])й$/u.exec(name);
  if (m?.[1] !== undefined) return `${m[1]}ев${sign}`;
  m = /^(.+[бвгдзклмнпрстфхѳө])а$/u.exec(name);
  if (m?.[1] !== undefined) return `${m[1]}ин${sign}`;
  return undefined;
}

/** Given names whose formal patronymic does not follow the rule: the male form without «ъ». */
const FORMAL_STEM: Readonly<Record<string, string>> = {
  павелъ: "Павлович",
  павел: "Павлович",
  левъ: "Львович",
  лев: "Львович",
  михаилъ: "Михайлович",
  михаил: "Михайлович",
  яковъ: "Яковлевич",
  яков: "Яковлевич",
  дмитрий: "Дмитриевич",
  илія: "Ильич",
  ілія: "Ільич",
  илья: "Ильич",
  лука: "Лукич",
  ѳома: "Ѳомич",
  фома: "Фомич",
  кузьма: "Кузьмич",
  никита: "Никитич",
  савва: "Саввич",
};

/** Female forms of the formal patronymics in «-ич» that are not «-вич». */
const FORMAL_FEMALE: Readonly<Record<string, string>> = {
  ильич: "Ильинична",
  ільич: "Ільинична",
  лукич: "Лукинична",
  ѳомич: "Ѳоминична",
  фомич: "Фоминична",
  кузьмич: "Кузьминична",
  никитич: "Никитична",
  саввич: "Саввична",
};

/**
 * The male formal patronymic of a father's given name: «Иванъ» → «Ивановичъ», «Андрей» →
 * «Андреевич», «Василий» → «Васильевич», «Василій» → «Василіевичъ», «Лука» → «Лукич».
 * `hard` adds the final hard sign of the old spelling. Undefined when no form can be built safely.
 */
export function formalOf(given: string, hard: boolean): string | undefined {
  const name = given.trim();
  if (name === "" || /\s/u.test(name)) return undefined;
  const sign = hard ? "ъ" : "";
  const special = FORMAL_STEM[name.toLowerCase()];
  if (special !== undefined) return `${special}${sign}`;
  let m = /^(.+[жшчщц])ъ?$/u.exec(name);
  if (m?.[1] !== undefined) return `${m[1]}евич${sign}`;
  m = /^(.+[бвгдзклмнпрстфхѳө])ъ?$/u.exec(name);
  if (m?.[1] !== undefined) return `${m[1]}ович${sign}`;
  m = /^(.+)ь$/u.exec(name);
  if (m?.[1] !== undefined && /[бвгдзклмнпрстфх]$/u.test(m[1])) return `${m[1]}евич${sign}`;
  m = /^(.+)ий$/u.exec(name);
  if (m?.[1] !== undefined) return `${m[1]}ьевич${sign}`;
  m = /^(.+[аеѣиіоуыэюя])й$/u.exec(name);
  if (m?.[1] !== undefined) return `${m[1]}евич${sign}`;
  return undefined;
}

/**
 * A patronymic in the form of a gender, in the style it is written in: possessive «Гордѣевъ» ↔
 * «Гордѣева», formal «Ивановичъ» ↔ «Ивановна», «Ильичъ» ↔ «Ильинична». Undefined when the form
 * cannot be told safely.
 */
export function patronymicFor(patronymic: string, to: Gender): string | undefined {
  const word = patronymic.trim();
  const formalMale = /^(.+в)ичъ?$/u.exec(word);
  if (formalMale?.[1] !== undefined) return to === "female" ? `${formalMale[1]}на` : word;
  const formalFemale = /^(.+в)на$/u.exec(word);
  if (formalFemale?.[1] !== undefined) {
    if (to === "female") return word;
    return `${formalFemale[1]}ич${word.includes("ъ") ? "ъ" : ""}`;
  }
  const shortMale = /^(.+ич)ъ?$/u.exec(word);
  if (shortMale?.[1] !== undefined) {
    if (to === "male") return word;
    return FORMAL_FEMALE[shortMale[1].toLowerCase()];
  }
  const shortFemale = Object.entries(FORMAL_FEMALE).find(
    ([, f]) => f.toLowerCase() === word.toLowerCase(),
  );
  if (shortFemale !== undefined) {
    if (to === "female") return word;
    const male = shortFemale[0];
    return `${male.charAt(0).toUpperCase()}${male.slice(1)}`;
  }
  const possessive = /^(.+(?:ов|ев|ёв|ин|ын))[ъа]?$/u.exec(word);
  if (possessive?.[1] === undefined) return undefined;
  if (to === "female") return `${possessive[1]}а`;
  // A female possessive form does not tell whether the male one ends in «ъ».
  return word.endsWith("а") ? undefined : word;
}

const personRow = z.object({
  id: z.number(),
  scan_id: z.number(),
  event_id: z.number().nullable(),
  gender: z.enum(["male", "female"]).nullable(),
  given: z.string().nullable(),
  patronymic: z.string().nullable(),
  surname: z.string().nullable(),
});
const tieRow = z.object({
  person_id: z.number(),
  other_id: z.number(),
  type: z.string(),
  relation: z.string().nullable(),
  up: z.number().nullable(),
  down: z.number().nullable(),
});
const noteRow = z.object({ person_id: z.number(), value: z.string() });

type Row = z.infer<typeof personRow>;

/** What `deriveNames` wrote: how many parts of each kind by rule, and the persons touched. */
export interface DerivedNames {
  readonly persons: number;
  readonly surnames: Readonly<Record<DeriveRule, number>>;
  readonly patronymics: Readonly<Record<DeriveRule, number>>;
}

function filled(value: string | null): value is string {
  return value !== null && value.trim() !== "";
}

/** Possessive patronymics are the style of the register unless the read ones are mostly «-вичъ», «-вна». */
function possessiveStyle(rows: readonly Row[], derived: ReadonlyMap<number, Set<Part>>): boolean {
  let possessive = 0;
  let formal = 0;
  for (const row of rows) {
    if (!filled(row.patronymic) || derived.get(row.id)?.has("patronymic") === true) continue;
    if (/(ов|ев|ёв|ин|ын)[ъа]?$/u.test(row.patronymic)) possessive += 1;
    else if (/(ичъ|ич|вна|ична|чна)$/u.test(row.patronymic)) formal += 1;
  }
  return possessive >= formal;
}

/**
 * Fills the empty surnames and patronymics of the persons of run `runId` from their households;
 * see the head of this file. Idempotent: a part once filled is never written again.
 */
export function deriveNames(db: DatabaseSync, runId: number): DerivedNames {
  const rows = selectRows(
    db,
    personRow,
    `select id, scan_id, event_id, gender, given, patronymic, surname from person
      where run_id = ? order by id`,
    [runId],
  );
  const persons = new Map(rows.map((row) => [row.id, { ...row }]));
  const ties = selectRows(
    db,
    tieRow,
    "select person_id, other_id, type, relation, up, down from tie where run_id = ? order by id",
    [runId],
  );
  const heads = new Set(
    selectRows(
      db,
      z.object({ head: z.number() }),
      "select main_person_id as head from event where run_id = ? and main_person_id is not null",
      [runId],
    ).map((row) => row.head),
  );
  // Parts derived before: they are not read, so a mother's derived surname is not passed on.
  const derived = new Map<number, Set<Part>>();
  for (const note of selectRows(
    db,
    noteRow,
    `select a.person_id, a.value from attribute a join person p on p.id = a.person_id
      where p.run_id = ? and a.type = 'note'`,
    [runId],
  )) {
    for (const part of derivedPartsOf(note.value)) {
      const set = derived.get(note.person_id) ?? new Set<Part>();
      set.add(part);
      derived.set(note.person_id, set);
    }
  }
  const hard = rows.some((row) =>
    [row.given, row.surname, row.patronymic].some((w) => w?.trim().endsWith("ъ") === true),
  );
  const possessive = possessiveStyle(rows, derived);

  const parents = new Map<number, number[]>();
  const spouses = new Map<number, number[]>();
  const isParent = new Set<number>();
  const siblingOf = new Map<number, number>();
  const add = (map: Map<number, number[]>, key: number, value: number): void => {
    map.set(key, [...(map.get(key) ?? []), value]);
  };
  for (const tie of ties) {
    if (tie.type === "child") {
      add(parents, tie.person_id, tie.other_id);
      isParent.add(tie.other_id);
    } else if (tie.type === "spouse") {
      add(spouses, tie.person_id, tie.other_id);
      add(spouses, tie.other_id, tie.person_id);
    } else if (
      // A sibling: `kin` 1:1 (the relation word, if any, says brother or sister), or a
      // `relative` written «брат», «сестра».
      (tie.type === "kin" &&
        tie.up === 1 &&
        tie.down === 1 &&
        (tie.relation === null || KIN_SIBLING.has(plain(tie.relation)))) ||
      (tie.type === "relative" && tie.relation !== null && KIN_SIBLING.has(plain(tie.relation)))
    ) {
      if (heads.has(tie.other_id)) siblingOf.set(tie.person_id, tie.other_id);
      else if (heads.has(tie.person_id)) siblingOf.set(tie.other_id, tie.person_id);
    }
  }

  // What this call derives: per person, the rule of each part.
  const done = new Map<number, Map<Part, DeriveRule>>();
  const count = {
    surnames: { father: 0, mother: 0, husband: 0, sibling: 0 },
    patronymics: { father: 0, mother: 0, husband: 0, sibling: 0 },
  };
  /** Sets the part when it is empty; true when it was written. */
  const fill = (person: Row, part: Part, value: string | undefined, rule: DeriveRule): boolean => {
    if (value === undefined || value.trim() === "" || filled(person[part])) return false;
    person[part] = value;
    const entry = done.get(person.id) ?? new Map<Part, DeriveRule>();
    entry.set(part, rule);
    done.set(person.id, entry);
    const set = derived.get(person.id) ?? new Set<Part>();
    set.add(part);
    derived.set(person.id, set);
    count[part === "surname" ? "surnames" : "patronymics"][rule] += 1;
    return true;
  };
  const gendered = (p: Row | undefined, gender: Gender): Row | undefined =>
    p?.gender === gender ? p : undefined;

  /** The head whose brother or sister the person is. */
  const siblingHead = (person: Row): Row | undefined => {
    const id = siblingOf.get(person.id);
    return id === undefined ? undefined : persons.get(id);
  };
  /** The male head whose brother or sister the person is: a woman's surname may be her husband's. */
  const sibling = (person: Row): Row | undefined => gendered(siblingHead(person), "male");
  /** The surname of a person and its rule, or undefined. */
  const surnameOf = (person: Row, gender: Gender): [string | undefined, DeriveRule] | undefined => {
    const own = (parents.get(person.id) ?? []).map((id) => persons.get(id));
    const father = own.map((p) => gendered(p, "male")).find((p) => p !== undefined);
    const mother = own.map((p) => gendered(p, "female")).find((p) => p !== undefined);
    const husband =
      gender === "female"
        ? (spouses.get(person.id) ?? [])
            .map((id) => gendered(persons.get(id), "male"))
            .find((p) => p !== undefined)
        : undefined;
    // A married woman carries her husband's surname, not her father's.
    if (husband !== undefined) {
      return filled(husband.surname)
        ? [surnameFor(husband.surname, "male", "female"), "husband"]
        : undefined;
    }
    // A woman with children and no husband here may be a widow with a married surname.
    if (gender === "female" && isParent.has(person.id)) return undefined;
    if (father !== undefined) {
      return filled(father.surname)
        ? [surnameFor(father.surname, "male", gender), "father"]
        : undefined;
    }
    if (mother !== undefined) {
      // Her surname as read: a derived one (her father's) may not be her married name.
      return filled(mother.surname) && derived.get(mother.id)?.has("surname") !== true
        ? [surnameFor(mother.surname, "female", gender), "mother"]
        : undefined;
    }
    const head = sibling(person);
    return head !== undefined && filled(head.surname)
      ? [surnameFor(head.surname, "male", gender), "sibling"]
      : undefined;
  };
  /** The patronymic of a person and its rule, or undefined. */
  const patronymicOf = (
    person: Row,
    gender: Gender,
  ): [string | undefined, DeriveRule] | undefined => {
    const father = (parents.get(person.id) ?? [])
      .map((id) => gendered(persons.get(id), "male"))
      .find((p) => p !== undefined);
    if (father !== undefined) {
      if (!filled(father.given)) return undefined;
      const male = possessive ? possessiveOf(father.given, hard) : formalOf(father.given, hard);
      return [male === undefined ? undefined : patronymicFor(male, gender), "father"];
    }
    // A child of a mother only: the father is not known.
    if ((parents.get(person.id)?.length ?? 0) > 0) return undefined;
    // The patronymic is the same for a brother or sister of a head of either gender.
    const head = siblingHead(person);
    return head !== undefined &&
      filled(head.patronymic) &&
      derived.get(head.id)?.has("patronymic") !== true
      ? [patronymicFor(head.patronymic, gender), "sibling"]
      : undefined;
  };

  // Passes until nothing changes: a son's surname, once derived, gives his wife and children theirs.
  for (let changed = true; changed;) {
    changed = false;
    for (const person of persons.values()) {
      const gender = person.gender;
      if (gender === null) continue;
      if (!filled(person.surname)) {
        const found = surnameOf(person, gender);
        if (found !== undefined) changed = fill(person, "surname", ...found) || changed;
      }
      if (!filled(person.patronymic)) {
        const found = patronymicOf(person, gender);
        if (found !== undefined) changed = fill(person, "patronymic", ...found) || changed;
      }
    }
  }

  inTransaction(db, () => {
    const setSurname = db.prepare(
      "update person set surname = ? where id = ? and (surname is null or trim(surname) = '')",
    );
    const setPatronymic = db.prepare(
      "update person set patronymic = ? where id = ? and (patronymic is null or trim(patronymic) = '')",
    );
    const note = db.prepare(
      "insert into attribute (run_id, scan_id, type, person_id, value) values (?, ?, 'note', ?, ?)",
    );
    for (const [id, entry] of done) {
      const person = persons.get(id);
      if (person === undefined) continue;
      if (entry.has("surname")) setSurname.run(person.surname, id);
      if (entry.has("patronymic")) setPatronymic.run(person.patronymic, id);
      // One note per source: «Прізвище й по батькові виведено з запису батька; …».
      for (const rule of DERIVE_RULES) {
        const parts = new Set([...entry].filter(([, r]) => r === rule).map(([part]) => part));
        if (parts.size > 0) note.run(runId, person.scan_id, id, derivedNote(parts, rule));
      }
    }
  });
  return { persons: done.size, ...count };
}
