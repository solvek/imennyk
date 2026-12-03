// A compact text notation for reading a confession list: one line per person, turned into the
// JSON of `reading.ts`. The agent writes less, and boxes, serial numbers, household numbers and
// ties follow the rules of skills/imennyk/references/document-types/confession.md instead of being typed per person.
//
// Lines (blank lines and «#» comments are ignored):
//   scan 435                      the scan name (required, first)
//   year 1912
//   place Владимиръ settlement    the place of the households that follow (name and optional type); a later `place` line starts another place
//   cols L 1068 1955              x range (scan px) of the name column of page L; R likewise
//   page L                        the page the following rows are on
//   section Духовные              status attribute of the households that begin from here on
//   house 12                      the number written at the head of the next household (without it the number is derived)
//   cont 434 h27 [spouse]         the first rows continue household h27 of scan 434 (no head)
//   cont - [spouse]               the same for the last household before this scan (`previous`)
//   place - / section -           the place / the section the previous scan ended with
//   printed 24 20                 check: the counters of men and women after the previous row
//   snote text                    attribute `note` of the scan
//   1850;H;m;Иванъ;Петровъ;Сидоровъ;44;;note     person: y;role;gender;given;patronymic;surname;age;serial;note
//   1850-1940;…                   y may be a range for a name on two lines
//   ! surname;read;variants;note  doubt about a word of the last person
//   = text                        the text of the row of the last person, as written (after its doubts)
//   line 1100[@x0-x1] text        a line of the page outside the households (a header, a total, a signature)
//   line #5123 text               the same on the line 5123 of the model's markup
//   1203#5123;H;…                 the row of a person on the line 5123 of the model's markup
// Roles: H head; W wife (spouse of the head); S/D/C child of the head and of his first wife (son,
// daughter, child — the gender field says which); s/d/c child of the head only; K:relation:up:down
// another kin of the head (when the member is of the older line, down greater than up, the tie is written
// from the head); P a parent of the head; N a member whose kinship the row does not name (no tie).
// W, S, D, C, s, d, c, P take «@y» to tie the person to another member of the
// household instead of the head, the row that begins at that y: W@1200 the wife of that man, S@1200 a
// child of that person and of the spouse, s@1200 a child of that person only. Gender is m or f. `serial` is empty (counted) or the printed number. A serial of `-` means the person has no number in the counters (not counted). The last field: `occ:<occupation>`, `rel:<religion>` and/or notes, separated by «|».
import { type Reading, readingSchema } from "./reading.ts";
import type { MarkupLine } from "./reading-segments.ts";

/** Where the scans before this one stopped: what `cont -`, `place -` and `section -` continue. */
export interface CompactTail {
  /** The scan and the key of the last household read (a household that began there). */
  readonly scan: string;
  readonly household: string;
  /** Its head has a wife: the children of a continuation are hers too. */
  readonly spouse: boolean;
  /** The place of that household. */
  readonly place?: { readonly name: string; readonly type?: string };
  /** Its section (the `status` of the household). */
  readonly section?: string;
}

export interface CompactOptions {
  /** Counters of men and women printed before the first row (the last of the previous scan). */
  readonly start: { readonly m: number; readonly f: number };
  /** The household, place and section before this scan; without it `-` is refused. */
  readonly previous?: CompactTail;
  /**
   * The lines of the model's markup of a scan (empty when it has none). With lines, the row of
   * every person is bound to the line of the model it lies on, and a household is a record of
   * its lines (docs/markup.md, «Читання з розміткою»).
   */
  readonly markup?: (scan: string) => readonly MarkupLine[];
}

export interface CompactSummary {
  readonly persons: number;
  readonly males: number;
  readonly females: number;
  readonly households: number;
  readonly lastHousehold: string;
  readonly lastHeadHasSpouse: boolean;
  readonly counters: { readonly m: number; readonly f: number };
}

type Gender = "male" | "female";
interface Member {
  key: string;
  head: boolean;
  given?: string;
  patronymic?: string;
  surname?: string;
  gender: Gender;
  age?: number | string;
  box?: Rect;
  line?: string;
  attributes: { type: string; value: string }[];
}
interface Tie {
  person: string;
  other: string;
  type: "child" | "spouse" | "kin";
  relation?: string;
  up?: number;
  down?: number;
}
interface Household {
  key: string;
  number?: string;
  place?: string;
  attributes: { type: string; value: string }[];
  members: Member[];
  ties: Tie[];
  continues?: { scan: string; household: string };
  box?: Rect;
  lines?: string[];
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  origin: "crop";
}
interface ReadLine {
  key: string;
  segment?: number;
  box?: Rect;
  text?: string;
}

/** The text and the place of a row, kept beside the reading (the schema has no room for them). */
interface RowExtra {
  /** Line of the file the row is on (errors and reading order). */
  readonly at: number;
  /** The line of the model the row names with «#». */
  segment?: number;
  /** The text of the row as written (`=`). */
  text?: string;
}

/** A `line` directive: a line of the page outside the households. */
interface TextLine {
  readonly at: number;
  readonly box?: Rect;
  readonly segment?: number;
  readonly text: string;
}

/** Joins the texts of rows the model's markup put on one line. */
const JOIN = " / ";

/** A row is on a line of the model when they share at least half of the smaller of the two. */
const ON_LINE = 0.5;

function overlap(a: Omit<Rect, "origin">, b: Omit<Rect, "origin">): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Binds the rows of the households to the lines of the model: every person gets the line its row
 * names («#») or lies on (the one with the largest overlap, a line of another household is not
 * taken), or its row as a line of the reading; a household gets its lines. Boxes of persons,
 * households and doubts go: the place of each is its line. The lines of `line` directives then
 * take lines of the model no household has. Texts of rows go onto their lines.
 */
function bindToMarkup(
  households: Household[],
  doubts: Record<string, unknown>[],
  model: readonly MarkupLine[],
  extras: ReadonlyMap<Member, RowExtra>,
  textLines: readonly TextLine[],
): ReadLine[] {
  const byId = new Map(model.map((line) => [line.id, line]));
  const named = (id: number, at: number): MarkupLine => {
    const line = byId.get(id);
    if (line === undefined) fail(at, `the model's markup of the scan has no line #${String(id)}`);
    return line;
  };
  const lines: (ReadLine & { at: number })[] = [];
  const pushed = new Map<string, ReadLine & { at: number }>();
  const taken = new Map<number, string>();
  // Lines named with «#» belong to their households before any row is matched by overlap.
  for (const household of households) {
    for (const member of household.members) {
      const extra = extras.get(member);
      if (extra?.segment === undefined) continue;
      named(extra.segment, extra.at);
      const owner = taken.get(extra.segment);
      if (owner !== undefined && owner !== household.key) {
        fail(extra.at, `line #${String(extra.segment)} is already a line of another household`);
      }
      taken.set(extra.segment, household.key);
    }
  }
  const push = (line: ReadLine, at: number, text: string | undefined): void => {
    const known = pushed.get(line.key);
    if (known === undefined) {
      const added = { ...line, at, ...(text === undefined ? {} : { text }) };
      pushed.set(line.key, added);
      lines.push(added);
    } else if (text !== undefined) {
      known.text = known.text === undefined ? text : `${known.text}${JOIN}${text}`;
    }
  };
  for (const household of households) {
    const own: string[] = [];
    for (const member of household.members) {
      const row = member.box;
      if (row === undefined) continue;
      const extra = extras.get(member);
      let best: MarkupLine | undefined =
        extra?.segment === undefined ? undefined : named(extra.segment, extra.at);
      if (best === undefined) {
        let bestArea = 0;
        for (const line of model) {
          const owner = taken.get(line.id);
          if (owner !== undefined && owner !== household.key) continue;
          const area = overlap(row, line);
          if (area > bestArea && area >= ON_LINE * Math.min(row.w * row.h, line.w * line.h)) {
            best = line;
            bestArea = area;
          }
        }
      }
      let key: string;
      if (best === undefined) {
        key = `r-${member.key}`;
        push({ key, box: row }, extra?.at ?? 0, extra?.text);
      } else {
        key = `m${String(best.id)}`;
        taken.set(best.id, household.key);
        push({ key, segment: best.id }, extra?.at ?? 0, extra?.text);
      }
      if (!own.includes(key)) own.push(key);
      member.line = key;
      delete member.box;
    }
    if (own.length > 0) household.lines = own;
    delete household.box;
  }
  for (const doubt of doubts) delete doubt.box;
  textLines.forEach((textLine, index) => {
    let best: MarkupLine | undefined;
    if (textLine.segment !== undefined) {
      best = named(textLine.segment, textLine.at);
      if (taken.has(best.id)) {
        fail(textLine.at, `line #${String(best.id)} is a line of a household`);
      }
    } else if (textLine.box !== undefined) {
      const row = textLine.box;
      let bestArea = 0;
      for (const line of model) {
        if (taken.has(line.id)) continue;
        const area = overlap(row, line);
        if (area > bestArea && area >= ON_LINE * Math.min(row.w * row.h, line.w * line.h)) {
          best = line;
          bestArea = area;
        }
      }
    }
    if (best === undefined) {
      push(
        {
          key: `t${String(index + 1)}`,
          ...(textLine.box === undefined ? {} : { box: textLine.box }),
        },
        textLine.at,
        textLine.text,
      );
    } else {
      push({ key: `m${String(best.id)}`, segment: best.id }, textLine.at, textLine.text);
    }
  });
  return order(lines);
}

/**
 * Lines of a reading without the model's markup: a person with a text gets the line of its row
 * (the box stays, so the person and its names are on that line); a `line` directive is a line
 * with its box.
 */
function plainLines(
  households: readonly Household[],
  extras: ReadonlyMap<Member, RowExtra>,
  textLines: readonly TextLine[],
): ReadLine[] {
  const lines: (ReadLine & { at: number })[] = [];
  for (const household of households) {
    for (const member of household.members) {
      const extra = extras.get(member);
      if (extra?.segment !== undefined) {
        fail(extra.at, `«#${String(extra.segment)}»: the scan has no markup of the model to name`);
      }
      if (extra?.text === undefined || member.box === undefined) continue;
      const key = `r-${member.key}`;
      lines.push({ key, box: member.box, text: extra.text, at: extra.at });
      member.line = key;
    }
  }
  textLines.forEach((textLine, index) => {
    if (textLine.segment !== undefined) {
      fail(
        textLine.at,
        `«#${String(textLine.segment)}»: the scan has no markup of the model to name`,
      );
    }
    lines.push({
      key: `t${String(index + 1)}`,
      ...(textLine.box === undefined ? {} : { box: textLine.box }),
      text: textLine.text,
      at: textLine.at,
    });
  });
  return order(lines);
}

/** The lines in the order of the file (the reading order of the bank follows it). */
function order(lines: readonly (ReadLine & { at: number })[]): ReadLine[] {
  return lines
    .toSorted((a, b) => a.at - b.at)
    .map((line) => {
      const { key, segment, box, text } = line;
      return {
        key,
        ...(segment === undefined ? {} : { segment }),
        ...(box === undefined ? {} : { box }),
        ...(text === undefined ? {} : { text }),
      };
    });
}

const ROW_HEIGHT = 92;

function fail(line: number, message: string): never {
  throw new Error(`line ${String(line)}: ${message}`);
}

function opt(value: string | undefined): string | undefined {
  const text = value?.trim();
  return text === undefined || text === "" ? undefined : text;
}

/** Turns the compact notation of one scan into a reading; throws a message with the line number. */
export function compactToReading(
  text: string,
  options: CompactOptions,
): { reading: Reading; summary: CompactSummary } {
  let scan: string | undefined;
  let year: number | undefined;
  const places: { key: string; name: string; type?: string }[] = [];
  let currentPlace: string | undefined;
  const cols = new Map<string, readonly [number, number]>();
  let page: string | undefined;
  let section: string | undefined;
  let pendingCont: { scan: string; household: string; spouse: boolean } | undefined;
  let pendingHouse: string | undefined;
  const scanNotes: string[] = [];
  const households: Household[] = [];
  const doubts: Record<string, unknown>[] = [];
  const counters = { m: options.start.m, f: options.start.f };
  let last: Member | undefined;
  // The rows map finds a member by the y of its row; partners holds the spouse of a member, both ways.
  let current:
    | {
        household: Household;
        head?: Member;
        wife?: Member;
        rows: Map<number, Member>;
        partners: Map<string, Member>;
      }
    | undefined;
  let continued = false;
  let persons = 0;
  const extras = new Map<Member, RowExtra>();
  const textLines: TextLine[] = [];
  // The person whose row a `=` may still give the text of: the last row, with only doubts after it.
  let awaiting: Member | undefined;

  /** The box of a row of the current page: x from `@x0-x1` or the name column, y around the row. */
  const rowBox = (n: number, yFrom: number, yTo: number, xs?: readonly [number, number]): Rect => {
    if (page === undefined || !cols.has(page)) fail(n, "a row needs `cols` and `page` before it");
    const [x0, x1] = xs ?? cols.get(page) ?? [0, 0];
    const centre = (yFrom + yTo) / 2;
    const half = Math.max(ROW_HEIGHT / 2, (yTo - yFrom) / 2 + 10);
    return {
      x: x0,
      y: Math.max(0, Math.round(centre - half)),
      w: x1 - x0,
      h: Math.round(half * 2),
      origin: "crop",
    };
  };

  text.split("\n").forEach((raw, index) => {
    const n = index + 1;
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) return;
    if (line.startsWith("=")) {
      const said = line.slice(1).trim();
      if (awaiting === undefined) fail(n, "a `=` needs the row of a person right before it");
      if (said === "") fail(n, "a `=` needs the text of the row");
      const extra = extras.get(awaiting);
      if (extra === undefined) fail(n, "a `=` needs the row of a person right before it");
      if (extra.text !== undefined) fail(n, "the row of this person already has its text");
      extra.text = said;
      return;
    }
    const [word = "", ...restParts] = line.split(/\s+/);
    const rest = restParts.join(" ");
    if (word !== "!") awaiting = undefined;
    if (/^\d/.test(word)) {
      if (page === undefined || !cols.has(page)) fail(n, "a row needs `cols` and `page` before it");
      const [yField = "", role = "", g = "", given, patronymic, surname, age, serial, note] = line
        .split(";")
        .map((part) => part.trim());
      const [yRaw = "", segmentRaw] = yField.split("#");
      const segment = segmentRaw === undefined ? undefined : Number(segmentRaw);
      if (segment !== undefined && !(Number.isInteger(segment) && segment > 0)) {
        fail(n, `bad line of the model «#${segmentRaw ?? ""}»`);
      }
      const yParts = yRaw.split("-").map(Number);
      const yFrom = yParts[0];
      const yTo = yParts[1] ?? yParts[0];
      if (
        yFrom === undefined ||
        yTo === undefined ||
        !Number.isFinite(yFrom) ||
        !Number.isFinite(yTo)
      ) {
        fail(n, `bad y «${yRaw}»`);
      }
      const at = role.indexOf("@");
      const roleName = at === -1 ? role : role.slice(0, at);
      const refY = at === -1 ? undefined : Number(role.slice(at + 1));
      const gender: Gender | undefined = g === "m" ? "male" : g === "f" ? "female" : undefined;
      if (gender === undefined) fail(n, `gender must be m or f, not «${g}»`);
      const box = rowBox(n, yFrom, yTo);
      const printedSerial = opt(serial);
      const counted = printedSerial !== "-";
      if (counted) {
        if (gender === "male") counters.m += 1;
        else counters.f += 1;
      }
      if (printedSerial !== undefined && counted) {
        const value = Number(printedSerial);
        if (!Number.isInteger(value)) fail(n, `bad serial «${printedSerial}»`);
        if (gender === "male") counters.m = value;
        else counters.f = value;
      }
      const ageValue = opt(age);
      const member: Member = {
        key: `p${String(persons)}`,
        head: role === "H",
        gender,
        box,
        attributes: counted
          ? [{ type: "serial", value: String(gender === "male" ? counters.m : counters.f) }]
          : [],
      };
      for (const part of [given, patronymic, surname]) {
        if (part !== undefined && /[A-Za-z]/.test(part))
          fail(n, `Latin letters in a name: «${part}»`);
      }
      const g1 = opt(given);
      const p1 = opt(patronymic);
      const s1 = opt(surname);
      if (g1 !== undefined) member.given = g1;
      if (p1 !== undefined) member.patronymic = p1;
      if (s1 !== undefined) member.surname = s1;
      if (ageValue !== undefined) member.age = /^\d+$/.test(ageValue) ? Number(ageValue) : ageValue;
      // The last field holds `occ:<occupation>` and/or notes, separated by «|».
      for (const part of (note ?? "").split("|")) {
        const piece = part.trim();
        if (piece === "") continue;
        if (piece.startsWith("occ:")) {
          member.attributes.push({ type: "occupation", value: piece.slice(4).trim() });
        } else if (piece.startsWith("rel:")) {
          member.attributes.push({ type: "religion", value: piece.slice(4).trim() });
        } else member.attributes.push({ type: "note", value: piece });
      }
      persons += 1;
      last = member;
      awaiting = member;
      extras.set(member, { at: n, ...(segment === undefined ? {} : { segment }) });

      if (role === "H") {
        const number = Math.max(1, Math.ceil(counters.m / 4));
        const household: Household = {
          key: `h${String(households.length + 1)}`,
          number: pendingHouse ?? String(number),
          attributes:
            pendingHouse === undefined
              ? [{ type: "note", value: "Номер двору виведено: біля двору не надруковано" }]
              : [],
          members: [member],
          ties: [],
          box,
          ...(currentPlace === undefined ? {} : { place: currentPlace }),
        };
        if (section !== undefined) household.attributes.push({ type: "status", value: section });
        households.push(household);
        current = {
          household,
          head: member,
          rows: new Map([[yFrom, member]]),
          partners: new Map(),
        };
        pendingHouse = undefined;
        continued = false;
      } else {
        if (current === undefined) {
          if (pendingCont === undefined) fail(n, "a row without head needs `cont` before it");
          const target = pendingCont;
          const household: Household = {
            key: `h${String(households.length + 1)}`,
            attributes: [],
            members: [],
            ties: [],
            continues: { scan: target.scan, household: target.household },
            box,
          };
          households.push(household);
          current = { household, rows: new Map(), partners: new Map() };
          continued = true;
        }
        const { household, rows, partners } = current;
        let target: Member | undefined;
        if (refY !== undefined) {
          if (!/^[WSDCsdcP]$/.test(roleName)) fail(n, `«@» does not go with the role «${role}»`);
          target = rows.get(refY);
          if (target === undefined) fail(n, `no row at y ${String(refY)} in this household`);
        }
        household.members.push(member);
        rows.set(yFrom, member);
        if (household.box !== undefined) {
          const top = Math.min(household.box.y, box.y);
          const bottom = Math.max(household.box.y + household.box.h, box.y + box.h);
          household.box = { ...household.box, y: top, h: bottom - top };
        }
        const headRef = continued ? "@head" : current.head?.key;
        if (headRef === undefined) fail(n, "household without head");
        const add = (tie: Tie): void => {
          household.ties.push(tie);
        };
        const spouseRef = continued
          ? pendingCont?.spouse === true && current.wife === undefined
            ? "@spouse"
            : current.wife?.key
          : current.wife?.key;
        if (target !== undefined) {
          if (roleName === "W") {
            add({ person: member.key, other: target.key, type: "spouse" });
            if (!partners.has(target.key)) partners.set(target.key, member);
            partners.set(member.key, target);
          } else if (roleName === "P") {
            add({ person: target.key, other: member.key, type: "child" });
          } else {
            add({ person: member.key, other: target.key, type: "child" });
            const partner = partners.get(target.key);
            if (/^[SDC]$/.test(roleName) && partner !== undefined) {
              add({ person: member.key, other: partner.key, type: "child" });
            }
          }
        } else if (role === "W") {
          add({ person: member.key, other: headRef, type: "spouse" });
          current.wife ??= member;
          if (current.head !== undefined && !partners.has(current.head.key)) {
            partners.set(current.head.key, member);
            partners.set(member.key, current.head);
          }
        } else if (role === "S" || role === "D" || role === "C") {
          add({ person: member.key, other: headRef, type: "child" });
          if (spouseRef !== undefined) add({ person: member.key, other: spouseRef, type: "child" });
        } else if (role === "s" || role === "d" || role === "c") {
          add({ person: member.key, other: headRef, type: "child" });
        } else if (role === "P") {
          add({ person: headRef, other: member.key, type: "child" });
        } else if (role === "N") {
          // The row names no kinship: the person is a member of the household without a tie.
        } else if (role.startsWith("K:")) {
          const [, relation = "", up = "", down = ""] = role.split(":");
          // A tie of kin is counted from the younger line: steps up to the common ancestor, then down.
          const older = up !== "" && down !== "" && Number(up) < Number(down);
          const tie: Tie = older
            ? { person: headRef, other: member.key, type: "kin" }
            : { person: member.key, other: headRef, type: "kin" };
          if (relation !== "") tie.relation = relation;
          if (up !== "") tie[older ? "down" : "up"] = Number(up);
          if (down !== "") tie[older ? "up" : "down"] = Number(down);
          add(tie);
        } else {
          fail(n, `unknown role «${role}»`);
        }
      }
      return;
    }
    switch (word) {
      case "scan":
        scan = rest;
        return;
      case "year":
        year = Number(rest);
        return;
      case "place": {
        // A new `place` line starts a new place; households that begin after it belong to it.
        const key = `v${String(places.length + 1)}`;
        if (rest === "-") {
          const carried = options.previous?.place;
          if (carried === undefined) fail(n, "«place -»: no place before this scan to continue");
          places.push({
            key,
            name: carried.name,
            ...(carried.type === undefined ? {} : { type: carried.type }),
          });
          currentPlace = key;
          return;
        }
        const [name, type] = [rest.split(/\s+/).slice(0, -1).join(" "), rest.split(/\s+/).at(-1)];
        const typed = type !== undefined && /^[a-z]+$/.test(type) && name !== "";
        places.push({ key, name: typed ? name : rest, ...(typed ? { type } : {}) });
        currentPlace = key;
        return;
      }
      case "cols": {
        const [p = "", a = "", b = ""] = rest.split(/\s+/);
        cols.set(p, [Number(a), Number(b)]);
        return;
      }
      case "page":
        page = rest;
        return;
      case "section":
        section = rest === "-" ? options.previous?.section : rest === "" ? undefined : rest;
        return;
      case "house":
        if (rest === "") fail(n, "«house» needs the number");
        pendingHouse = rest;
        return;
      case "cont": {
        const parts = rest.split(/\s+/);
        if (parts[0] === "-") {
          const before = options.previous;
          if (before === undefined) fail(n, "«cont -»: no household before this scan to continue");
          pendingCont = {
            scan: before.scan,
            household: before.household,
            spouse: parts[1] === "spouse" || before.spouse,
          };
          current = undefined;
          return;
        }
        const [s = "", h = "", flag] = parts;
        pendingCont = { scan: s, household: h, spouse: flag === "spouse" };
        current = undefined;
        return;
      }
      case "printed": {
        const [m = "", f = ""] = rest.split(/\s+/);
        if (Number(m) !== counters.m || Number(f) !== counters.f) {
          fail(
            n,
            `printed counters ${m}/${f} but the rows give ${String(counters.m)}/${String(counters.f)}`,
          );
        }
        return;
      }
      case "snote":
        scanNotes.push(rest);
        return;
      case "line": {
        const [where = "", ...words] = restParts;
        const said = words.join(" ").trim();
        if (said === "") fail(n, "a `line` needs its place and its text");
        const named = /^#(\d+)$/.exec(where);
        if (named !== null) {
          textLines.push({ at: n, segment: Number(named[1]), text: said });
          return;
        }
        const placed = /^(\d+)(?:-(\d+))?(?:@(\d+)-(\d+))?$/.exec(where);
        if (placed === null) fail(n, `bad place of a line «${where}»: y, y0-y1, y@x0-x1 or #id`);
        const [, a = "", b, x0, x1] = placed;
        const xs =
          x0 === undefined || x1 === undefined ? undefined : ([Number(x0), Number(x1)] as const);
        if (xs !== undefined && xs[1] <= xs[0]) fail(n, `bad x range «${where}»`);
        textLines.push({
          at: n,
          box: rowBox(n, Number(a), Number(b ?? a), xs),
          text: said,
        });
        return;
      }
      case "!": {
        if (last === undefined) fail(n, "a doubt needs a person before it");
        const [element = "", read, variants, note] = rest.split(";").map((part) => part.trim());
        const doubt: Record<string, unknown> = { element, person: last.key, box: last.box };
        const r1 = opt(read);
        const v1 = opt(variants);
        const n1 = opt(note);
        if (r1 !== undefined) doubt.read = r1;
        if (v1 !== undefined) doubt.variants = v1;
        if (n1 !== undefined) doubt.note = n1;
        doubts.push(doubt);
        return;
      }
      default:
        fail(n, `unknown directive «${word}»`);
    }
  });

  if (scan === undefined || year === undefined) throw new Error("`scan` and `year` are required");
  const model = options.markup?.(scan) ?? [];
  const lines =
    model.length === 0
      ? plainLines(households, extras, textLines)
      : bindToMarkup(households, doubts, model, extras, textLines);
  const reading: Record<string, unknown> = {
    scan,
    year,
    ...(lines.length === 0 ? {} : { lines }),
    places,
    households,
    doubts,
    scan_attributes: scanNotes.map((value) => ({ type: "note", value })),
  };
  const lastHousehold = households.at(-1);
  const lastHead = lastHousehold?.members.find((member) => member.head)?.key;
  const headWife =
    lastHousehold?.ties.some((tie) => tie.type === "spouse" && tie.other === lastHead) ?? false;
  return {
    reading: readingSchema.parse(reading),
    summary: {
      persons,
      males: counters.m - options.start.m,
      females: counters.f - options.start.f,
      households: households.length,
      lastHousehold: lastHousehold?.key ?? "",
      lastHeadHasSpouse: headWife,
      counters,
    },
  };
}
