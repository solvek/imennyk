// The second pass of the batch reading of a confession list: code marks the rows of persons that
// the first pass probably misread (a surname the case does not know, or a rare one beside a frequent
// one, or one few persons of the parish carry; a given name or patronymic not in the lists of
// spellings, rare there or in a modern spelling of an older one; a doubt; a household whose
// surnames disagree; ages that break the household), and each group of neighbouring marked rows
// is read again from an enlarged crop of its lines of the model's markup, with candidates found by
// code. The answer is a small strict format: the four fields, the text of the row and its doubts
// (recheck-accept.ts puts them into the files). Pure: the images are cut by the caller.
import type { BatchCreateParams } from "@anthropic-ai/sdk/resources/messages/batches";
import type { ContentBlockParam } from "@anthropic-ai/sdk/resources/messages/messages";
import type { MarkupLine } from "../indexing/reading-segments.ts";
import {
  type BatchCrop,
  type BatchEffort,
  type CutImage,
  type PageBounds,
  customIdOf,
} from "./confession-batch.ts";
import { distance } from "./dictionary.ts";
import { ANSWER_LANGUAGE } from "./language.ts";

/** A surname known fewer times than this is rare … */
export const RARE_BELOW = 20;
/** … when a surname within two letters of it is known more times than this. */
export const FREQUENT_ABOVE = 100;
/** A surname carried by at most this many persons of the parish (the files read together) is read again. */
export const PARISH_RARE_AT_MOST = 2;
/** A spelling of a given name or patronymic known fewer times than this is read again. */
export const SPELLING_RARE_BELOW = 3;
/** Modern spellings of old letters: the batch writes the left one where the scribe wrote the right. */
const MODERN: readonly (readonly [RegExp, string])[] = [
  [/ф/gu, "ѳ"],
  [/Ф/gu, "Ѳ"],
  [/ьев/gu, "іев"],
  [/Я/gu, "Іа"],
];
/** A child is at least this much younger than a parent; a wife is at least this old. */
const PARENT_GAP = 13;
const WIFE_AGE = 14;
/** Candidates shown for a field. */
const CANDIDATES = 5;

/** The largest image the model takes without shrinking it, and how many images a request has. */
const MAX_EDGE = 2576;
const MAX_PIXELS = 3_600_000;
export const MAX_IMAGES = 20;
/** Margins of a crop: the ruler on the left, the keys of the rows on the right. */
const RULER = 90;
const KEYS = 80;
/** Scan pixels around the name column (as the first pass) and shared by neighbouring tiles. */
const PAD_LEFT = 200;
const PAD_RIGHT = 80;
const TILE_OVERLAP = 120;
/** Rows read again together, at most. */
const GROUP_ROWS = 3;

/** A person of a compact file, with where it is in the file. */
export interface NotationRow {
  /** Index of the person line among the lines of the file. */
  readonly line: number;
  readonly raw: string;
  readonly page: string;
  readonly y: number;
  readonly yEnd?: number;
  readonly segment?: number;
  readonly role: string;
  readonly gender: string;
  readonly given: string;
  readonly patronymic: string;
  readonly surname: string;
  readonly age: string;
  /** Index of the household in the file (a continuation is a household without a head). */
  readonly household: number;
  readonly text?: string;
  readonly doubts: readonly string[];
  /** Lines of the block of the person: the person line and its `=` and `!` lines after it. */
  readonly blockEnd: number;
}

export interface NotationFile {
  readonly scan: string;
  readonly cols: Readonly<Record<string, readonly [number, number]>>;
  readonly rows: readonly NotationRow[];
}

const PERSON = /^(\d+)(?:-(\d+))?(?:#(\d+))?$/u;

/** The persons of a compact file, with their pages, households, texts and doubts. */
export function parseNotation(text: string): NotationFile {
  const lines = text.split("\n");
  let scan = "";
  const cols: Record<string, [number, number]> = {};
  const rows: NotationRow[] = [];
  let page = "";
  let household = -1;
  let pendingCont = false;
  let current: { row: NotationRow; text?: string; doubts: string[]; end: number } | undefined;
  const flush = (): void => {
    if (current === undefined) return;
    rows.push({
      ...current.row,
      ...(current.text === undefined ? {} : { text: current.text }),
      doubts: current.doubts,
      blockEnd: current.end,
    });
    current = undefined;
  };
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (current !== undefined && (line.startsWith("=") || line.startsWith("!"))) {
      if (line.startsWith("=")) current.text = line.slice(1).trim();
      else current.doubts.push(line.slice(1).trim());
      current.end = index;
      return;
    }
    flush();
    const word = /^(\S+)\s*(.*)$/u.exec(line);
    const head = word?.[1] ?? "";
    const rest = word?.[2] ?? "";
    if (head === "scan") scan = rest.trim();
    else if (head === "page") page = rest.trim();
    else if (head === "cols") {
      const m = /^(\S+)\s+(\d+)\s+(\d+)/u.exec(rest);
      if (m !== null) cols[m[1] ?? ""] = [Number(m[2]), Number(m[3])];
    } else if (head === "cont") pendingCont = true;
    if (!/^\d/u.test(line)) return;
    const parts = line.split(";").map((part) => part.trim());
    const at = PERSON.exec(parts[0] ?? "");
    if (at === null) return;
    const role = parts[1] ?? "";
    if (role === "H") {
      household += 1;
      pendingCont = false;
    } else if (pendingCont || household === -1) {
      household += 1;
      pendingCont = false;
    }
    current = {
      row: {
        line: index,
        raw,
        page,
        y: Number(at[1]),
        ...(at[2] === undefined ? {} : { yEnd: Number(at[2]) }),
        ...(at[3] === undefined ? {} : { segment: Number(at[3]) }),
        role,
        gender: parts[2] ?? "",
        given: parts[3] ?? "",
        patronymic: parts[4] ?? "",
        surname: parts[5] ?? "",
        age: parts[6] ?? "",
        household,
        doubts: [],
        blockEnd: index,
      },
      doubts: [],
      end: index,
    };
  });
  flush();
  return { scan, cols, rows };
}

/** Letters the old spelling writes in two ways count as one; the hard sign at the end goes. */
export function foldOld(word: string): string {
  return word
    .toLowerCase()
    .replace(/[.'’ʼ\s-]/gu, "")
    .replace(/ъ$/u, "")
    .replace(/ѣ/gu, "е")
    .replace(/[іїѵ]/gu, "и")
    .replace(/ѳ/gu, "ф");
}

/** A word and how many times it is known. */
export interface WordCount {
  readonly form: string;
  readonly n: number;
}

/** Words by their folded form, with the sum of their counts. */
export interface Lexicon {
  readonly byFold: ReadonlyMap<string, { readonly forms: readonly string[]; readonly n: number }>;
  /** Counts of the exact spellings, to tell an old spelling from its modern form. */
  readonly byForm: ReadonlyMap<string, number>;
}

export function lexicon(words: readonly WordCount[]): Lexicon {
  const byFold = new Map<string, { forms: string[]; n: number }>();
  const byForm = new Map<string, number>();
  for (const { form, n } of words) {
    byForm.set(form, (byForm.get(form) ?? 0) + n);
    const key = foldOld(form);
    if (key === "") continue;
    const known = byFold.get(key);
    if (known === undefined) byFold.set(key, { forms: [form], n });
    else {
      if (!known.forms.includes(form)) known.forms.push(form);
      known.n += n;
    }
  }
  return { byFold, byForm };
}

function limitOf(length: number): number {
  return length < 5 ? 1 : 2;
}

/** A word of a lexicon within one or two letters of another, with its distance. */
export interface Candidate {
  readonly form: string;
  /** Times known in the case (bank, Predok, lists). */
  readonly known: number;
  /** Times the first pass read it in these files. */
  readonly read: number;
  readonly distance: number;
}

/** The words of the lexicons near `word`, closest and most frequent first. */
export function candidatesOf(
  word: string,
  known: Lexicon,
  read: Lexicon,
  max = CANDIDATES,
): Candidate[] {
  const folded = foldOld(word);
  if (folded === "") return [];
  const limit = limitOf(folded.length);
  const found = new Map<string, { form: string; known: number; read: number; distance: number }>();
  const visit = (lex: Lexicon, which: "known" | "read"): void => {
    for (const [key, entry] of lex.byFold) {
      const d = key === folded ? 0 : distance(folded, key, limit);
      if (d > limit) continue;
      const item = found.get(key) ?? {
        form: entry.forms[0] ?? key,
        known: 0,
        read: 0,
        distance: d,
      };
      item[which] += entry.n;
      if (which === "known") item.form = entry.forms[0] ?? item.form;
      found.set(key, item);
    }
  };
  visit(known, "known");
  visit(read, "read");
  return [...found.values()]
    .toSorted(
      (a, b) =>
        a.distance - b.distance ||
        b.known - a.known ||
        b.read - a.read ||
        (a.form < b.form ? -1 : 1),
    )
    .slice(0, max);
}

/** Why a row is read again. */
export interface RecheckReason {
  readonly kind:
    | "surname"
    | "given"
    | "patronymic"
    | "doubt"
    | "household-surname"
    | "neighbour-surname"
    | "age";
  readonly text: string;
}

export interface RecheckDictionaries {
  /** Surnames known to the case: the bank, the snapshots of Predok, the lists given. */
  readonly surnames: readonly WordCount[];
  readonly given: readonly WordCount[];
  readonly patronymic: readonly WordCount[];
}

/** The lexicons of a set of files: what the case knows and what the first pass read. */
export interface Lexicons {
  readonly known: {
    readonly surname: Lexicon;
    readonly given: Lexicon;
    readonly patronymic: Lexicon;
  };
  readonly read: {
    readonly surname: Lexicon;
    readonly given: Lexicon;
    readonly patronymic: Lexicon;
  };
}

export function lexiconsOf(
  dictionaries: RecheckDictionaries,
  files: readonly NotationFile[],
): Lexicons {
  const count = (field: "surname" | "given" | "patronymic"): WordCount[] => {
    const counts = new Map<string, number>();
    for (const file of files) {
      for (const row of file.rows) {
        const value = row[field];
        if (value !== "") counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    }
    return [...counts].map(([form, n]) => ({ form, n }));
  };
  return {
    known: {
      surname: lexicon(dictionaries.surnames),
      given: lexicon(dictionaries.given),
      patronymic: lexicon(dictionaries.patronymic),
    },
    read: {
      surname: lexicon(count("surname")),
      given: lexicon(count("given")),
      patronymic: lexicon(count("patronymic")),
    },
  };
}

const FIELD_TITLE = { surname: "прізвище", given: "ім'я", patronymic: "по батькові" } as const;

/** The old spelling of a modern one that the lexicon knows more often, or none. */
function olderSpelling(word: string, known: Lexicon): string | undefined {
  const own = known.byForm.get(word) ?? 0;
  let older: string | undefined;
  for (const [pattern, old] of MODERN) {
    const candidate = word.replace(pattern, old);
    if (candidate !== word && (known.byForm.get(candidate) ?? 0) > own) older = candidate;
  }
  return older;
}

/**
 * The word is not known; a surname few persons of the parish carry; a spelling of a name the lists
 * have fewer than three times or in its older form more often; a word rare beside a frequent one:
 * the reason, or none.
 */
function wordReason(
  field: "surname" | "given" | "patronymic",
  word: string,
  known: Lexicon,
  read: Lexicon,
): RecheckReason | undefined {
  if (word === "") return undefined;
  const folded = foldOld(word);
  const entry = known.byFold.get(folded);
  const title = FIELD_TITLE[field];
  if (entry === undefined) {
    return { kind: field, text: `${title} «${word}» не відоме справі` };
  }
  if (field === "surname") {
    const inParish = read.byFold.get(folded)?.n ?? 0;
    if (inParish <= PARISH_RARE_AT_MOST) {
      return { kind: field, text: `прізвище «${word}» у парафії лише в ${String(inParish)}` };
    }
  } else {
    const older = olderSpelling(word, known);
    if (older !== undefined) {
      return { kind: field, text: `${title} «${word}» осучаснене? у списках частіше «${older}»` };
    }
    const spelled = known.byForm.get(word) ?? 0;
    if (spelled < SPELLING_RARE_BELOW) {
      return { kind: field, text: `${title} «${word}» у списках лише ${String(spelled)}` };
    }
  }
  if (entry.n >= RARE_BELOW) return undefined;
  const limit = limitOf(folded.length);
  for (const [key, other] of known.byFold) {
    if (other.n <= FREQUENT_ABOVE || key === folded) continue;
    if (distance(folded, key, limit) <= limit) {
      return {
        kind: field,
        text: `${title} «${word}» рідкісне (${String(entry.n)}), поруч частотне «${other.forms[0] ?? key}» (${String(other.n)})`,
      };
    }
  }
  return undefined;
}

function baseRole(role: string): string {
  return role.split("@")[0]?.split(":")[0] ?? "";
}

function ageOf(row: NotationRow): number | undefined {
  return /^\d+$/u.test(row.age) ? Number(row.age) : undefined;
}

/** The reasons of every row of a file, by the index of the row. */
export function flagRows(file: NotationFile, lexicons: Lexicons): Map<number, RecheckReason[]> {
  const flags = new Map<number, RecheckReason[]>();
  const add = (index: number, reason: RecheckReason): void => {
    const list = flags.get(index) ?? [];
    if (!list.some((r) => r.kind === reason.kind && r.text === reason.text)) list.push(reason);
    flags.set(index, list);
  };
  const rows = file.rows;
  const heads = new Map<number, number>();
  rows.forEach((row, index) => {
    if (row.role === "H") heads.set(row.household, index);
  });
  rows.forEach((row, index) => {
    for (const field of ["surname", "given", "patronymic"] as const) {
      const reason = wordReason(field, row[field], lexicons.known[field], lexicons.read[field]);
      if (reason !== undefined) add(index, reason);
    }
    if (row.doubts.length > 0) {
      add(index, { kind: "doubt", text: `сумнів першого проходу: ${row.doubts.join(" | ")}` });
    }
    const headIndex = heads.get(row.household);
    const head = headIndex === undefined ? undefined : rows[headIndex];
    if (
      head !== undefined &&
      head !== row &&
      row.surname !== "" &&
      head.surname !== "" &&
      foldOld(row.surname) !== foldOld(head.surname) &&
      distance(foldOld(row.surname), foldOld(head.surname), 2) <= 2
    ) {
      const text = `прізвище «${row.surname}» не таке, як у голови «${head.surname}»`;
      add(index, { kind: "household-surname", text });
      if (headIndex !== undefined) add(headIndex, { kind: "household-surname", text });
    }
    // Ages: a child and its parent, a parent of the head, a wife.
    const age = ageOf(row);
    if (age === undefined) return;
    const role = baseRole(row.role);
    const at = /@(\d+)/u.exec(row.role)?.[1];
    const parent =
      at === undefined
        ? head
        : rows.find((other) => other.household === row.household && other.y === Number(at));
    const parentAge = parent === undefined ? undefined : ageOf(parent);
    if ("SDCsdc".includes(role) && role !== "" && parentAge !== undefined) {
      if (parentAge - age < PARENT_GAP) {
        add(index, {
          kind: "age",
          text: `дитина ${String(age)} р., батько чи мати ${String(parentAge)} р.`,
        });
      }
    }
    const headAge = head === undefined ? undefined : ageOf(head);
    if (role === "P" && headAge !== undefined && age - headAge < PARENT_GAP) {
      add(index, {
        kind: "age",
        text: `батько чи мати ${String(age)} р., голова ${String(headAge)} р.`,
      });
    }
    if (role === "W" && age < WIFE_AGE) {
      add(index, { kind: "age", text: `дружина ${String(age)} р.` });
    }
  });
  // Heads of neighbouring households whose surnames differ by a letter or two.
  const headRows = [...heads.values()].toSorted((a, b) => a - b);
  for (let i = 1; i < headRows.length; i += 1) {
    const a = rows[headRows[i - 1] ?? -1];
    const b = rows[headRows[i] ?? -1];
    if (a === undefined || b === undefined || a.surname === "" || b.surname === "") continue;
    const fa = foldOld(a.surname);
    const fb = foldOld(b.surname);
    if (fa === fb || distance(fa, fb, 2) > 2 || Math.min(fa.length, fb.length) < 5) continue;
    const text = `голови сусідніх дворів «${a.surname}» і «${b.surname}»`;
    add(headRows[i - 1] ?? 0, { kind: "neighbour-surname", text });
    add(headRows[i] ?? 0, { kind: "neighbour-surname", text });
  }
  return flags;
}

/** A rectangle of the scan in its pixels. */
interface Band {
  readonly y0: number;
  readonly y1: number;
}

/** The lines of the model in the name column of a page, top to bottom. */
function columnLines(lines: readonly MarkupLine[], col: readonly [number, number]): MarkupLine[] {
  return lines
    .filter((line) => {
      const overlap = Math.min(line.x + line.w, col[1]) - Math.max(line.x, col[0]);
      return overlap >= Math.min(150, line.w / 2) && line.h >= 20 && line.h <= 500;
    })
    .toSorted((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));
}

/** The line of the model a row stands on: its `#id`, else the column line around its y. */
function lineOf(
  row: NotationRow,
  lines: readonly MarkupLine[],
  column: readonly MarkupLine[],
): Band {
  const byId = row.segment === undefined ? undefined : lines.find((l) => l.id === row.segment);
  const line = byId ?? column.find((l) => l.y <= row.y + 20 && l.y + l.h >= row.y + 20);
  if (line !== undefined) return { y0: line.y, y1: line.y + line.h };
  return { y0: row.y - 60, y1: (row.yEnd ?? row.y) + 90 };
}

/** The band of a group: from the line of the model above the first row to the one below the last. */
function bandOf(first: Band, last: Band, column: readonly MarkupLine[]): Band {
  const h = Math.max(60, first.y1 - first.y0);
  const above = column.filter((l) => l.y + l.h / 2 < first.y0).at(-1);
  const below = column.find((l) => l.y + l.h / 2 > last.y1);
  const top = above === undefined ? first.y0 - h : Math.max(above.y, first.y0 - 1.6 * h);
  const bottom = below === undefined ? last.y1 + h : Math.min(below.y + below.h, last.y1 + 1.6 * h);
  return { y0: Math.round(top), y1: Math.round(bottom) };
}

/** A row read again: its key in the request, where it is, why, and its candidates. */
export interface RecheckRow {
  readonly key: string;
  readonly scan: string;
  readonly line: number;
  readonly raw: string;
  readonly y: number;
  readonly page: string;
  readonly reasons: readonly RecheckReason[];
  readonly candidates: Readonly<
    Partial<Record<"surname" | "given" | "patronymic", readonly Candidate[]>>
  >;
}

/** A group of neighbouring rows read from the same crops. */
export interface RecheckGroup {
  readonly scan: string;
  readonly page: string;
  readonly rows: readonly RecheckRow[];
  readonly crops: readonly BatchCrop[];
}

export interface GroupOptions {
  readonly width: number;
  readonly height: number;
  readonly pages: readonly PageBounds[];
  readonly lines: readonly MarkupLine[];
  /** Enlargement of the name column (default 3). */
  readonly zoom: number;
}

/** The tiles of a band of the name column: as few as fit the largest image at `zoom`. */
export function tilePlan(
  x0: number,
  x1: number,
  band: Band,
  zoom: number,
  marks: readonly { readonly y: number; readonly text: string }[],
  page: string,
): BatchCrop[] {
  const bandH = Math.max(1, band.y1 - band.y0);
  const width = Math.max(1, x1 - x0);
  const scale = Math.min(zoom, MAX_EDGE / bandH);
  const outH = Math.max(1, Math.round(bandH * scale));
  let count = 1;
  let tileW = width;
  for (; count < 12; count += 1) {
    tileW = Math.ceil((width + (count - 1) * TILE_OVERLAP) / count);
    const outW = Math.round(tileW * scale) + RULER + KEYS;
    if (outW <= MAX_EDGE && outW * outH <= MAX_PIXELS) break;
  }
  const step = count === 1 ? 0 : (width - tileW) / (count - 1);
  return Array.from({ length: count }, (_, index) => {
    const x = x0 + Math.round(index * step);
    const w = Math.min(tileW, x0 + width - x);
    return {
      name: `${page}${String(index + 1)}`,
      kind: "recheck" as const,
      page,
      x,
      y: band.y0,
      w,
      h: bandH,
      scale,
      outW: Math.max(1, Math.round(w * scale)),
      outH,
      left: RULER,
      right: KEYS,
      lines: [],
      marks,
    };
  });
}

/** The whole row of the page for the band, small: counters, ages and marks of the row. */
function rowStrip(page: PageBounds, band: Band, marks: RecheckGroup["rows"]): BatchCrop {
  const w = page.x1 - page.x0;
  const h = Math.max(1, band.y1 - band.y0);
  const scale = Math.min(1, (MAX_EDGE - RULER - KEYS) / w, Math.sqrt(MAX_PIXELS / (w * h)) * 0.95);
  return {
    name: `${page.name}-row`,
    kind: "row",
    page: page.name,
    x: page.x0,
    y: band.y0,
    w,
    h,
    scale,
    outW: Math.max(1, Math.round(w * scale)),
    outH: Math.max(1, Math.round(h * scale)),
    left: RULER,
    right: KEYS,
    lines: [],
    marks: marks.map((row) => ({ y: row.y, text: row.key })),
  };
}

/**
 * The groups of a file: neighbouring flagged rows of the same page (at most three, no unflagged
 * row between), each with the tiles of its band and, when an age is in doubt, the row of the page.
 */
export function groupRows(
  file: NotationFile,
  flags: ReadonlyMap<number, readonly RecheckReason[]>,
  lexicons: Lexicons,
  options: GroupOptions,
): RecheckGroup[] {
  const groups: RecheckGroup[] = [];
  let pending: { index: number; row: NotationRow }[] = [];
  const close = (): void => {
    const members = pending;
    pending = [];
    const first = members[0];
    const last = members.at(-1);
    if (first === undefined || last === undefined) return;
    const page = first.row.page;
    const bounds = options.pages.find((p) => p.name === page);
    const col = file.cols[page] ?? (bounds === undefined ? undefined : [bounds.x0, bounds.x1]);
    if (col === undefined) return;
    const column = columnLines(options.lines, col);
    const loose = bandOf(
      lineOf(first.row, options.lines, column),
      lineOf(last.row, options.lines, column),
      column,
    );
    const band = { y0: Math.max(0, loose.y0), y1: Math.min(options.height, loose.y1) };
    const rows: RecheckRow[] = members.map(({ index, row }) => {
      const line = lineOf(row, options.lines, column);
      const candidates: Partial<Record<"surname" | "given" | "patronymic", Candidate[]>> = {};
      const reasons = flags.get(index) ?? [];
      for (const field of ["surname", "given", "patronymic"] as const) {
        const asks =
          reasons.some((r) => r.kind === field) ||
          (field === "surname" &&
            reasons.some(
              (r) => r.kind === "household-surname" || r.kind === "neighbour-surname",
            )) ||
          (reasons.some((r) => r.kind === "doubt") &&
            row.doubts.some((d) => d.startsWith(`${field};`)));
        if (!asks || row[field] === "") continue;
        candidates[field] = candidatesOf(row[field], lexicons.known[field], lexicons.read[field]);
      }
      return {
        key: "",
        scan: file.scan,
        line: row.line,
        raw: row.raw,
        y: Math.round((line.y0 + line.y1) / 2),
        page,
        reasons,
        candidates,
      };
    });
    const marks = rows.map((row, i) => ({ y: row.y, text: `#${String(i + 1)}` }));
    const x0 = Math.max(0, col[0] - PAD_LEFT);
    const x1 = Math.min(options.width, Math.max(x0 + 1, col[1] + PAD_RIGHT));
    const crops = tilePlan(x0, x1, band, options.zoom, marks, page);
    if (bounds !== undefined && rows.some((r) => r.reasons.some((x) => x.kind === "age"))) {
      crops.push(
        rowStrip(
          bounds,
          band,
          rows.map((r, i) => ({ ...r, key: `#${String(i + 1)}` })),
        ),
      );
    }
    groups.push({ scan: file.scan, page, rows, crops });
  };
  file.rows.forEach((row, index) => {
    if (!flags.has(index)) {
      close();
      return;
    }
    const first = pending[0];
    if (first !== undefined && (first.row.page !== row.page || pending.length >= GROUP_ROWS)) {
      close();
    }
    pending.push({ index, row });
  });
  close();
  return groups;
}

/** A request of the second pass: groups of one scan, with keys `r1`, `r2` … over its rows. */
export interface RecheckRequest {
  readonly customId: string;
  readonly scan: string;
  readonly groups: readonly RecheckGroup[];
}

function fnv(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

/** The `custom_id` of the `k`-th request of a scan. */
export function recheckId(scan: string, k: number): string {
  const id = `${customIdOf(scan)}-r${String(k)}`;
  return id.length <= 64 && /^[A-Za-z0-9_-]+$/u.test(id)
    ? id
    : `q_${fnv(`${scan}\u0000${String(k)}`)}`;
}

/** The groups of a scan into requests of at most MAX_IMAGES images, rows keyed in each. */
export function packRequests(scan: string, groups: readonly RecheckGroup[]): RecheckRequest[] {
  const requests: RecheckRequest[] = [];
  let batch: RecheckGroup[] = [];
  let images = 0;
  const close = (): void => {
    if (batch.length === 0) return;
    let n = 0;
    const keyed = batch.map((group) => ({
      ...group,
      rows: group.rows.map((row) => {
        n += 1;
        return { ...row, key: `r${String(n)}` };
      }),
    }));
    requests.push({ customId: recheckId(scan, requests.length + 1), scan, groups: keyed });
    batch = [];
    images = 0;
  };
  for (const group of groups) {
    if (images + group.crops.length > MAX_IMAGES) close();
    batch.push(group);
    images += group.crops.length;
  }
  close();
  return requests;
}

/** What the reader of the second pass is told: the same in every request. */
export const RECHECK_PREFACE = `You read again single rows of a confession register of 1912: the rows where the code found a suspicious word. You have no tools: everything you need is in the request. The first reading is withheld on purpose: read only from the crops.

${ANSWER_LANGUAGE}

Every group of rows has enlarged crops of the name column (tiles left to right with overlap; the red ruler on the left is y in pixels of the scan; the green #1, #2 … on the right mark the heights of the group's rows in the order of their keys r…), and when an age must be checked, a strip of the whole page row with counters, age and marks. The rows above and below are there to compare the hand and the repeat marks «—„—».

For every row you get: its key, its label on the crops, who it is in the household and the sex (from counters and structure; these are reliable), what to check, and candidates: words the case already knows, with how many times. All candidates may be wrong.

How to read:
- Before answering, for every row work out each word of the name column letter by letter in your thinking: which letter follows which, where the word begins and ends, whether there are superscript letters and titlos. This scribe often writes the surname first and earlier than the start of the column.
- Spelling letter for letter, pre-reform («ѣ», «і», «ѳ», «ъ»); do not modernise («Маланія» not «Меланія», «Матѳей» not «Матвей», «-іевъ» not «-ьевъ») and do not put a more familiar name in place of a similar rare one.
- A candidate is a hint, not an answer: when the letters of the crop allow a candidate the case knows often, write it and put what you saw otherwise into a doubt; when they do not, write what you see.
- Fields are expanded: an abbreviated patronymic («Григор.», «Игнат.») in its full form when the hand shows it; the «=» text as written, with abbreviations and the kinship formula («Жена его Татіана Иванова», «дѣти ихъ: Никандръ»), without counters, age and marks.
- A surname only when the row has one. A given name, patronymic or surname the row does not have (a child without a patronymic, a wife without a surname) is an empty field. Age only when asked to check the age (the number from the age column, as written); otherwise the age field is empty.

The answer is only lines in this format, no explanations, no markdown, exactly one block for every key of the request:
rN;given;patronymic;surname;age
= the text of this row's name column, letter for letter
! field;read;variants separated by commas;comment   (zero or more: field is given, patronymic or surname; only when you hesitate)

An empty field is nothing between the semicolons. There is no semicolon inside a word.`;

/** The system text of the requests of the second pass. */
export function recheckInstructions(notes?: string): string {
  return notes === undefined || notes.trim() === ""
    ? RECHECK_PREFACE
    : `${RECHECK_PREFACE}\n\n# Rules of this case\n\n${notes.trim()}`;
}

/** The words of the case only: what the first pass read is not shown, so it does not lead. */
function candidateText(list: readonly Candidate[]): string | undefined {
  const known = list.filter((c) => c.known > 0);
  if (known.length === 0) return undefined;
  return known.map((c) => `${c.form} (${String(c.known)})`).join("; ");
}

const ROLE_TITLE: Readonly<Record<string, string>> = {
  H: "head of household",
  W: "wife",
  S: "child",
  D: "child",
  C: "child",
  s: "child",
  d: "child",
  c: "child",
  P: "parent of the head",
  K: "relative of the head",
  N: "household member",
};

/** The fields as the reader of the second pass is told them. */
const PROMPT_FIELD = { surname: "surname", given: "given name", patronymic: "patronymic" } as const;

const CHECK_TITLE: Readonly<Record<RecheckReason["kind"], string>> = {
  surname: "surname",
  given: "given name",
  patronymic: "patronymic",
  doubt: "doubtful word",
  "household-surname": "surname",
  "neighbour-surname": "surname",
  age: "age",
};

/**
 * The user message of a request: per group its rows (key, who, what to check, candidates of the
 * case), then its images. The words of the first pass are left out: shown, they lead the reader
 * back to the same misreading (measured on 408, 2026-12-03).
 */
export function recheckContent(input: {
  readonly request: RecheckRequest;
  readonly file: NotationFile;
  readonly images: readonly (readonly CutImage[])[];
}): ContentBlockParam[] {
  const { request, file } = input;
  const content: ContentBlockParam[] = [
    {
      type: "text",
      text: `Scan «${request.scan}». Rows to read again: ${String(request.groups.reduce((n, g) => n + g.rows.length, 0))}.`,
    },
  ];
  request.groups.forEach((group, g) => {
    const lines: string[] = [`Group ${String(g + 1)}, page ${group.page}.`];
    group.rows.forEach((row, i) => {
      const source = file.rows.find((r) => r.line === row.line);
      const who = [
        ROLE_TITLE[baseRole(source?.role ?? "")] ?? "person",
        source?.gender === "f" ? "woman" : source?.gender === "m" ? "man" : undefined,
        source === undefined
          ? undefined
          : source.surname === ""
            ? "no surname in the row"
            : "the row has a surname",
      ]
        .filter((w) => w !== undefined)
        .join(", ");
      const doubted = (source?.doubts ?? []).flatMap((d) => {
        const field = d.split(";")[0] ?? "";
        return field === "surname" || field === "given" || field === "patronymic"
          ? [PROMPT_FIELD[field]]
          : [];
      });
      const checks = [
        ...new Set(
          row.reasons.flatMap((r) =>
            r.kind === "doubt" && doubted.length > 0 ? doubted : [CHECK_TITLE[r.kind]],
          ),
        ),
      ];
      lines.push(
        `${row.key}: #${String(i + 1)} on the crops, y ${String(row.y)}: ${who}. Check: ${checks.join(", ")}.`,
      );
      for (const field of ["surname", "given", "patronymic"] as const) {
        const list = row.candidates[field];
        const text = list === undefined ? undefined : candidateText(list);
        if (text !== undefined)
          lines.push(`  candidates of the case (${PROMPT_FIELD[field]}): ${text}`);
      }
    });
    content.push({ type: "text", text: lines.join("\n") });
    for (const { crop, bytes } of input.images[g] ?? []) {
      const where = `x ${String(crop.x)}–${String(crop.x + crop.w)}, y ${String(crop.y)}–${String(crop.y + crop.h)}, scale ${String(Math.round(crop.scale * 100))} %`;
      content.push(
        {
          type: "text",
          text:
            crop.kind === "row"
              ? `Group ${String(g + 1)}: the whole row of page ${crop.page}, ${where}.`
              : `Group ${String(g + 1)}: tile ${crop.name} of the name column, ${where}.`,
        },
        {
          type: "image",
          source: {
            type: "base64",
            media_type: "image/jpeg",
            data: Buffer.from(bytes).toString("base64"),
          },
        },
      );
    }
  });
  const keys = request.groups.flatMap((g) => g.rows.map((r) => r.key));
  content.push({
    type: "text",
    text: `Return the blocks for keys ${keys.join(", ")} in the format of the instructions and nothing else.`,
  });
  return content;
}

/** One line of the requests file of the second pass. */
export function recheckRequest(input: {
  readonly customId: string;
  readonly model: string;
  readonly effort: BatchEffort;
  readonly maxTokens: number;
  readonly system: string;
  readonly content: ContentBlockParam[];
}): BatchCreateParams.Request {
  return {
    custom_id: input.customId,
    params: {
      model: input.model,
      max_tokens: input.maxTokens,
      thinking: { type: "adaptive" },
      output_config: { effort: input.effort },
      system: [
        { type: "text", text: input.system, cache_control: { type: "ephemeral", ttl: "1h" } },
      ],
      messages: [{ role: "user", content: input.content }],
    },
  };
}

/** The plan of a second pass: for every request its scan and rows, as the acceptance needs them. */
export interface RecheckPlan {
  readonly version: 1;
  readonly requests: readonly {
    readonly customId: string;
    readonly scan: string;
    readonly rows: readonly {
      readonly key: string;
      readonly line: number;
      readonly raw: string;
      readonly y: number;
      readonly page: string;
      readonly reasons: readonly RecheckReason[];
    }[];
  }[];
}

export function planOf(requests: readonly RecheckRequest[]): RecheckPlan {
  return {
    version: 1,
    requests: requests.map((request) => ({
      customId: request.customId,
      scan: request.scan,
      rows: request.groups.flatMap((group) =>
        group.rows.map((row) => ({
          key: row.key,
          line: row.line,
          raw: row.raw,
          y: row.y,
          page: row.page,
          reasons: row.reasons,
        })),
      ),
    })),
  };
}
