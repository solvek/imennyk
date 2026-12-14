// The bank as a record sheet: the table Predok imports (its docs/indexing/record-sheet.md). One sheet
// per source of the bank: a header of «name, value» pairs, an empty row, the row of column names,
// then each event as a record row with the rows of its persons below it. A person's role is told to
// the main person of the record, or, in the column «Відносно», to the persons of the record named by
// their keys («Особа»), so a household keeps its inner ties (a son's wife, a grandchild).
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { SCHEMA_VERSION, selectRows } from "../indexing/db.ts";

export const SHEET_COLUMNS = [
  "Скан",
  "Запис",
  "Подія",
  "Прізвище",
  "Ім'я",
  "По батькові",
  "Роль",
  "Відносно",
  "Дата",
  "Дата акту",
  "Стать",
  "Місце",
  "Стан",
  "Сімейний стан",
  "Посилання",
  "Примітка",
  "Особа",
  "Сумнів",
  "Текст",
] as const;
type Column = (typeof SHEET_COLUMNS)[number];
type Row = Partial<Record<Column, string>>;

const EVENTS: Readonly<Record<string, string>> = {
  birth: "Народження",
  baptism: "Хрещення",
  banns: "Шлюбні оголошення",
  marriage: "Шлюб",
  divorce: "Розлучення",
  death: "Смерть",
  burial: "Поховання",
  census: "Перепис",
  confession: "Сповідь",
  military: "Військова служба",
  property: "Власність",
  residence: "Проживання",
  occupation: "Заняття",
  education: "Освіта",
  emigration: "Еміграція",
};

const SOURCE_TYPES: Readonly<Record<string, string>> = {
  register: "Метричні книги",
  census: "Переписи, ревізькі казки",
  confession: "Сповідні відомості",
  military: "Військові документи",
  notarial: "Нотаріальні акти",
  book: "Книга",
  periodical: "Періодика",
  gravestone: "Надгробок",
  website: "Вебсайт",
  other: "Інше",
};

/** Roles of a tie whose holder is the person of the tie, told to the other one. */
const HELD: Readonly<Record<string, string>> = {
  godparent: "Хресний батько чи мати",
  officiant: "Офіціант",
  midwife: "Акушерка",
  witness: "Свідок",
  informant: "Повідомник",
  mentioned: "Згаданий",
  friend: "Згаданий",
};

const DOUBT_ELEMENTS: Readonly<Record<string, string>> = {
  surname: "прізвище",
  given: "ім'я",
  patronymic: "по батькові",
  place: "місце",
};

const int = z.number().int();
const text = z.string().nullable();
const Meta = z.object({ user_version: int });
const Source = z.object({
  id: int,
  type: z.string(),
  period_from: text,
  period_to: text,
  title: z.string(),
  callno: text,
  url: text,
  repo: text,
  ddb: int.nullable(),
});
const Event = z.object({
  id: int,
  type: z.string(),
  main_person_id: int.nullable(),
  year: int.nullable(),
  number: text,
  date_from: text,
  date_to: text,
  date_qual: text,
  reg_date: text,
  place: text,
  scan: z.string(),
  url: z.string(),
  segment_id: int.nullable(),
  source_id: int.nullable(),
});
const Person = z.object({
  id: int,
  gender: text,
  given: text,
  patronymic: text,
  surname: text,
  age: text,
  birth_from: int.nullable(),
  birth_to: int.nullable(),
  birth_qual: text,
  place: text,
  scan: z.string(),
  url: z.string(),
  segment_id: int.nullable(),
});
const Tie = z.object({
  person_id: int,
  other_id: int,
  type: z.string(),
  relation: text,
  up: int.nullable(),
  down: int.nullable(),
});
const Attribute = z.object({ owner: int, type: z.string(), value: z.string() });
const Doubt = z.object({
  person_id: int,
  element: z.string(),
  read_text: text,
  variants: text,
  unreadable: int,
  note: text,
});
const Line = z.object({ owner: int, text: z.string() });

export interface SheetReport {
  /** One CSV text per source of the bank that has events, by the source's id in the bank. */
  readonly sheets: ReadonlyMap<number, string>;
  readonly records: number;
  readonly persons: number;
}

/** A date of the bank as a flexible date of the sheet: a day, a month, a year, a range. */
function flexDate(from: string | null, to: string | null, qual: string | null): string {
  if (from === null && to === null) return "";
  let body: string;
  if (from !== null && to !== null) {
    if (from === to) body = from;
    else if (from.endsWith("-01-01") && to.endsWith("-12-31")) {
      const a = from.slice(0, 4);
      const b = to.slice(0, 4);
      body = a === b ? a : `${a}–${b}`;
    } else if (from.slice(0, 7) === to.slice(0, 7) && from.endsWith("-01")) body = from.slice(0, 7);
    else body = `${from}–${to}`;
  } else if (from !== null) return `після ${from}`;
  else return `до ${to ?? ""}`;
  if (qual === "about") return `бл. ${body}`;
  if (qual === "estimated") return `оц. ${body}`;
  if (qual === "calculated") return `обч. ${body}`;
  return body;
}

/** An age as written in a bank → the age of the sheet (`37р`, `6м`, `3т`, `7д`), or null. */
export function sheetAge(age: string): string | null {
  const t = age.trim().replace(/\s+/gu, " ");
  if (/^\d{1,3}$/u.test(t)) return `${t}р`;
  const unit = /^(\d{1,3}) ?(р|м|т|д)\.?$/u.exec(t);
  if (unit?.[1] !== undefined && unit[2] !== undefined) return `${unit[1]}${unit[2]}`;
  const fraction = /^(\d+)\/(\d+)$/u.exec(t);
  if (fraction?.[1] !== undefined && fraction[2] !== undefined) {
    const [n, d] = [Number(fraction[1]), Number(fraction[2])];
    if (d === 52) return `${String(n)}т`;
    if (d === 30 || d === 31) return `${String(n)}д`;
    if (d > 0 && d <= 12) return `${String(Math.round((12 * n) / d))}м`;
    return null;
  }
  const yearsMonths = /^(\d{1,3}) ?(?:г|р)\.? (\d{1,2}) ?м\.?$/u.exec(t);
  if (yearsMonths?.[1] !== undefined && yearsMonths[2] !== undefined)
    return `${String(Number(yearsMonths[1]) * 12 + Number(yearsMonths[2]))}м`;
  return null;
}

function csvCell(value: string): string {
  return /[",\n\r]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function csvLine(cells: readonly string[]): string {
  return cells.map(csvCell).join(",");
}

const key = (id: number): string => `п${String(id)}`;

function doubtText(d: z.infer<typeof Doubt>): string {
  const what = DOUBT_ELEMENTS[d.element] ?? d.element;
  const read =
    d.unreadable === 1 ? `не прочитано (видно: ${d.read_text ?? ""})` : `${d.read_text ?? ""}?`;
  const variants = d.variants === null || d.variants === "" ? "" : ` (${d.variants})`;
  const note = d.note === null || d.note === "" ? "" : ` — ${d.note}`;
  return `${what}: ${read}${variants}${note}`;
}

/** A role of the sheet for one tie, told from the side of `holder`. */
function roleOf(
  tie: z.infer<typeof Tie>,
  holder: number,
  gender: (id: number) => string | null,
): { role: string; anchor: number; relation: string | null } {
  const other = tie.person_id === holder ? tie.other_id : tie.person_id;
  const held = HELD[tie.type];
  if (held !== undefined) return { role: held, anchor: other, relation: null };
  switch (tie.type) {
    case "child":
      return tie.person_id === holder
        ? { role: "Дитина", anchor: other, relation: null }
        : {
            role: gender(holder) === "female" ? "Мати" : "Батько",
            anchor: other,
            relation: null,
          };
    case "spouse":
      return { role: "Чоловік чи дружина", anchor: other, relation: null };
    case "kin":
      if (tie.up === 1 && tie.down === 1)
        return { role: "Брат чи сестра", anchor: other, relation: null };
      if (tie.up === 2 && tie.down === 0)
        return tie.person_id === holder
          ? { role: "Онук чи онука", anchor: other, relation: null }
          : { role: gender(holder) === "female" ? "Баба" : "Дід", anchor: other, relation: null };
      return {
        role: "Родич",
        anchor: other,
        relation: tie.relation ?? `kin ${String(tie.up ?? "?")}/${String(tie.down ?? "?")}`,
      };
    default:
      return { role: "Родич", anchor: other, relation: tie.relation };
  }
}

/**
 * The bank as record sheets, one per source. The bank must be of the current version and is only
 * read. Persons of an event come in the order of the bank; each has the key `п<id in the bank>`.
 */
export function exportSheets(db: DatabaseSync): SheetReport {
  const [{ user_version: version } = { user_version: 0 }] = selectRows(
    db,
    Meta,
    "pragma user_version",
  );
  if (version !== SCHEMA_VERSION)
    throw new Error(
      `the bank is of version ${String(version)}, the export reads version ${String(SCHEMA_VERSION)}`,
    );
  const sources = selectRows(
    db,
    Source,
    `select s.id, s.type, s.period_from, s.period_to, s.title, s.callno, s.url, r.name as repo,
            (select m.ddb_id from ddb_map m where m.kind = 'source' and m.local_id = s.id) as ddb
       from source s left join repository r on r.id = s.repo_id order by s.id`,
  );
  const events = selectRows(
    db,
    Event,
    `select e.id, e.type, e.main_person_id, e.year, e.number, e.date_from, e.date_to, e.date_qual,
            e.reg_date, p.name as place, s.name as scan, s.url, e.segment_id,
            coalesce(e.source_id, s.source_id) as source_id
       from event e join scan s on s.id = e.scan_id left join place p on p.id = e.place_id
      order by e.scan_id, e.id`,
  );
  const persons = selectRows(
    db,
    Person.extend({ event_id: int }),
    `select p.id, p.gender, p.given, p.patronymic, p.surname, p.age, p.birth_from, p.birth_to,
            p.birth_qual, pl.name as place, s.name as scan, s.url, p.segment_id, p.event_id
       from person p join scan s on s.id = p.scan_id left join place pl on pl.id = p.place_id
      where p.event_id is not null order by p.event_id, p.id`,
  );
  const byEvent = new Map<number, z.infer<typeof Person>[]>();
  for (const p of persons) byEvent.set(p.event_id, [...(byEvent.get(p.event_id) ?? []), p]);
  const ties = selectRows(
    db,
    Tie,
    "select person_id, other_id, type, relation, up, down from tie order by id",
  );
  const attributes = selectRows(
    db,
    Attribute,
    "select person_id as owner, type, value from attribute where person_id is not null order by id",
  );
  const eventAttributes = selectRows(
    db,
    Attribute,
    "select event_id as owner, type, value from attribute where event_id is not null order by id",
  );
  const doubts = selectRows(
    db,
    Doubt,
    "select person_id, element, read_text, variants, unreadable, note from doubt where person_id is not null and status <> 'fixed' order by id",
  );
  // The text of a record: the lines of its record segment, or the lines its persons stand on.
  const recordLines = selectRows(
    db,
    Line,
    "select parent_id as owner, text from segment where kind = 'line' and parent_id is not null and text is not null order by parent_id, ord",
  );
  const segmentText = new Map(
    selectRows(
      db,
      Line,
      "select id as owner, text from segment where text is not null and kind = 'line'",
    ).map((l) => [l.owner, l.text]),
  );
  const group = <T extends { owner: number }>(rows: readonly T[]): Map<number, T[]> => {
    const m = new Map<number, T[]>();
    for (const r of rows) m.set(r.owner, [...(m.get(r.owner) ?? []), r]);
    return m;
  };
  const attrsOf = group(attributes);
  const eventAttrsOf = group(eventAttributes);
  const linesOf = group(recordLines);
  const doubtsOf = new Map<number, z.infer<typeof Doubt>[]>();
  for (const d of doubts) doubtsOf.set(d.person_id, [...(doubtsOf.get(d.person_id) ?? []), d]);
  const genders = new Map(persons.map((p) => [p.id, p.gender]));
  const gender = (id: number) => genders.get(id) ?? null;

  const rowsOf = new Map<number, Row[]>();
  let records = 0;
  let personRows = 0;
  for (const e of events) {
    const members = byEvent.get(e.id) ?? [];
    if (members.length === 0) continue;
    const main = members.find((p) => p.id === e.main_person_id) ?? members[0];
    if (main === undefined) continue;
    const ordered = [main, ...members.filter((p) => p !== main)];
    const at = new Map(ordered.map((p, i) => [p.id, i]));
    const all = ties.filter((t) => at.has(t.person_id) && at.has(t.other_id));
    // The parents of one child as a couple are the option parentCouples of the import, not rows:
    // a spouse tie between them would give the mother a second row.
    const parentsOf = (id: number) =>
      new Set(all.filter((t) => t.type === "child" && t.other_id === id).map((t) => t.person_id));
    const inner = all.filter((t) => {
      if (t.type !== "spouse") return true;
      const a = parentsOf(t.person_id);
      const b = parentsOf(t.other_id);
      return ![...a].some((child) => b.has(child) && child === main.id);
    });
    // Each tie is told on the row of one of its two persons: the holder of a role (godparent …),
    // else the one who comes later; the main person tells none.
    const owned = new Map<number, z.infer<typeof Tie>[]>();
    const own = (holder: number, t: z.infer<typeof Tie>) =>
      owned.set(holder, [...(owned.get(holder) ?? []), t]);
    for (const t of inner) {
      const a = at.get(t.person_id) ?? 0;
      const b = at.get(t.other_id) ?? 0;
      if (HELD[t.type] !== undefined && a !== 0) own(t.person_id, t);
      else own(a > b ? t.person_id : t.other_id, t);
    }
    // A person who tells no tie takes over one told by the other side, so every row has a role.
    for (const p of ordered.slice(1)) {
      if ((owned.get(p.id) ?? []).length > 0) continue;
      const t = inner.find((x) => x.person_id === p.id || x.other_id === p.id);
      if (t === undefined) continue;
      const other = t.person_id === p.id ? t.other_id : t.person_id;
      if (other === main.id && HELD[t.type] === undefined) continue;
      owned.set(
        other,
        (owned.get(other) ?? []).filter((x) => x !== t),
      );
      own(p.id, t);
    }
    const out: Row[] = [];
    const lines = e.segment_id === null ? [] : (linesOf.get(e.segment_id) ?? []).map((l) => l.text);
    if (lines.length === 0) {
      for (const p of ordered) {
        const t = p.segment_id === null ? undefined : segmentText.get(p.segment_id);
        if (t !== undefined && !lines.includes(t)) lines.push(t);
      }
    }
    const eventNotes = (eventAttrsOf.get(e.id) ?? []).map((a) => `${a.type}: ${a.value}`);
    out.push({
      Скан: e.scan,
      Запис: e.number ?? "",
      Подія: EVENTS[e.type] ?? e.type,
      Дата:
        flexDate(e.date_from, e.date_to, e.date_qual) || (e.year === null ? "" : String(e.year)),
      "Дата акту": e.reg_date ?? "",
      Місце: e.place ?? "",
      Посилання: e.url,
      Примітка: eventNotes.join("; "),
      Текст: lines.join(" | "),
    });
    records++;
    for (const p of ordered) {
      const attrs = attrsOf.get(p.id) ?? [];
      const of = (type: string) =>
        attrs
          .filter((a) => a.type === type)
          .map((a) => a.value)
          .join(", ");
      const notes = attrs
        .filter((a) => a.type !== "status" && a.type !== "marital")
        .map((a) => `${a.type}: ${a.value}`);
      const age = p.age === null ? null : sheetAge(p.age);
      if (p.age !== null && age === null) notes.push(`note: вік у документі «${p.age}»`);
      const date =
        age ??
        (p.birth_from === null && p.birth_to === null
          ? ""
          : flexDate(
              p.birth_from === null ? null : `${String(p.birth_from)}-01-01`,
              p.birth_to === null ? null : `${String(p.birth_to)}-12-31`,
              p.birth_qual,
            ));
      const base: Row = {
        Скан: p.scan,
        Прізвище: p.surname ?? "",
        "Ім'я": p.given ?? "",
        "По батькові": p.patronymic ?? "",
        Дата: date,
        Стать: p.gender === "male" ? "Ч" : p.gender === "female" ? "Ж" : "",
        Місце: p.place ?? "",
        Стан: of("status"),
        "Сімейний стан": of("marital"),
        Посилання: p.url,
        Примітка: notes.join("; "),
        Особа: key(p.id),
        Сумнів: (doubtsOf.get(p.id) ?? []).map(doubtText).join("; "),
      };
      if (p === main) {
        out.push({ ...base, Роль: "Основна" });
        personRows++;
        continue;
      }
      // One row per role; a role told to several persons names them all in «Відносно».
      const roles = new Map<string, { anchors: number[]; relation: string | null }>();
      for (const t of owned.get(p.id) ?? []) {
        const r = roleOf(t, p.id, gender);
        const name = r.relation === null ? r.role : `${r.role}\u0000${r.relation}`;
        const entry = roles.get(name) ?? { anchors: [], relation: r.relation };
        if (!entry.anchors.includes(r.anchor)) entry.anchors.push(r.anchor);
        roles.set(name, entry);
      }
      if (roles.size === 0) roles.set("Згаданий", { anchors: [main.id], relation: null });
      let first = true;
      for (const [name, { anchors, relation }] of roles) {
        const role = name.split("\u0000")[0] ?? name;
        const toMain = anchors.length === 1 && anchors[0] === main.id;
        const relationNote = relation === null ? [] : [`relation: ${relation}`];
        out.push({
          ...base,
          ...(first ? {} : { Примітка: "", Сумнів: "", Стан: "", "Сімейний стан": "" }),
          Роль: role,
          Відносно: toMain ? "" : anchors.map(key).join(" "),
          Примітка: [...relationNote, ...(first ? notes : [])].join("; "),
        });
        first = false;
        personRows++;
      }
    }
    // An event without a source of its own or of its scan belongs to the only source of the bank,
    // else to a sheet without a header (id 0).
    const source = e.source_id ?? (sources.length === 1 ? (sources[0]?.id ?? 0) : 0);
    rowsOf.set(source, [...(rowsOf.get(source) ?? []), ...out]);
  }

  const sheets = new Map<number, string>();
  const sheetOf = (rows: readonly Row[], header: readonly (readonly [string, string])[]) => {
    const lines = [
      ...header.filter(([, v]) => v !== "").map(([n, v]) => csvLine([n, v])),
      "",
      csvLine(SHEET_COLUMNS),
      ...rows.map((r) => csvLine(SHEET_COLUMNS.map((c) => r[c] ?? ""))),
    ];
    return `${lines.join("\n")}\n`;
  };
  const loose = rowsOf.get(0);
  if (loose !== undefined) sheets.set(0, sheetOf(loose, []));
  for (const s of sources) {
    const rows = rowsOf.get(s.id);
    if (rows === undefined) continue;
    const header: [string, string][] = [
      ["Джерело", s.ddb === null ? "" : `S${String(s.ddb)}`],
      ["Тип", SOURCE_TYPES[s.type] ?? s.type],
      ["Репозиторій", s.repo ?? ""],
      ["Сигнатура справи", s.callno ?? ""],
      ["Назва справи", s.title],
      ["Період від", s.period_from?.slice(0, 4) ?? ""],
      ["Період до", s.period_to?.slice(0, 4) ?? ""],
      ["Посилання на скани", s.url ?? ""],
    ];
    sheets.set(s.id, sheetOf(rows, header));
  }
  return { sheets, records, persons: personRows };
}
