// HTML of Gortach's browsing: the lists and cards of a case and the search (the scan is in
// scan-page.ts).
// Pure functions of the data of browse.ts and find.ts.
import type { Hit } from "../search/index.ts";
import type {
  Attribute,
  EventCard,
  EventRef,
  EventRow,
  Page,
  PersonCard,
  PersonRef,
  PersonRow,
  PlaceCard,
  PlaceRef,
  PlaceRow,
  ScanRow,
  SegmentRef,
  TieCard,
  TieRow,
} from "./browse.ts";
import type { FindResult } from "./find.ts";
import { esc } from "./html.ts";
import { caseHeader, scanHref, sectionHref, type BrowseSection } from "./nav.ts";
import { shell } from "./pages.ts";

const STYLE = `<style>
  .g-table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 15px; }
  .g-table th, .g-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--soft); vertical-align: top; }
  .g-table th { color: var(--muted); font-weight: 500; font-size: 13px; }
  .g-table td.n { color: var(--muted); font-variant-numeric: tabular-nums; }
  .g-pager { display: flex; gap: 16px; align-items: center; margin: 12px 0; }
  .g-facts { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 8px 0 16px; }
  .g-facts dt { color: var(--muted); }
  .g-facts dd { margin: 0; }
  .g-line { font: 500 19px var(--serif); margin: 4px 0 12px; }
  .g-list { margin: 4px 0 12px; padding-left: 1.2rem; }
  .g-note { color: var(--muted); font-style: italic; }
  .g-hits li { padding: 6px 0; border-bottom: 1px solid var(--soft); list-style: none; }
  .g-hits { padding: 0; }
  .g-hits .kind { display: inline-block; min-width: 5.5em; color: var(--muted); font-size: 13px; }
  .g-hits .case { color: var(--muted); font-size: 13px; margin-left: 8px; }
</style>`;

// --- Words --------------------------------------------------------------------------------------

const EVENT_LABELS: Readonly<Record<string, string>> = {
  birth: "народження",
  baptism: "хрещення",
  marriage: "шлюб",
  banns: "оголошення",
  divorce: "розлучення",
  death: "смерть",
  burial: "поховання",
  census: "перепис",
  confession: "сповідь",
  residence: "проживання",
  occupation: "заняття",
  military: "військова служба",
  emigration: "еміграція",
  education: "освіта",
  property: "майно",
};

/** Names of tie types: [a man, a woman, gender unknown]. */
const TIE_LABELS: Readonly<Record<string, readonly [string, string, string]>> = {
  child: ["дитина", "дитина", "дитина"],
  spouse: ["подружжя", "подружжя", "подружжя"],
  godparent: ["хрещений", "хрещена", "хрещений чи хрещена"],
  friend: ["друг", "подруга", "друг чи подруга"],
  witness: ["свідок", "свідок", "свідок"],
  officiant: ["священник", "священник", "священник"],
  midwife: ["повитуха", "повитуха", "повитуха"],
  informant: ["повідомив", "повідомила", "повідомив чи повідомила"],
  mentioned: ["згаданий", "згадана", "згаданий чи згадана"],
  kin: ["родич", "родичка", "родич чи родичка"],
  relative: ["родич", "родичка", "родич чи родичка"],
};

const QUAL_LABELS: Readonly<Record<string, string>> = {
  calculated: "обчислено",
  estimated: "за оцінкою",
  about: "близько",
};

/** The last day of the month of an ISO date `YYYY-MM-DD`. */
function lastDay(date: string): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${date.slice(0, 7)}-${String(day).padStart(2, "0")}`;
}

/**
 * A date as it was written: a year (`1874-01-01`–`1874-12-31` → «1874»), a month, a day or a span
 * of days; a qualifier in words, none for an exact date.
 */
export function datePhrase(
  from: string | null,
  to: string | null,
  qual: string | null,
): string | null {
  if (from === null) return null;
  const end = to ?? from;
  let text: string;
  if (end === from) text = from;
  else if (from.endsWith("-01-01") && end === `${from.slice(0, 4)}-12-31`) text = from.slice(0, 4);
  else if (from.endsWith("-01") && end === lastDay(from)) text = from.slice(0, 7);
  else text = `${from} – ${end}`;
  const how = qual === null || qual === "exact" ? "" : ` (${QUAL_LABELS[qual] ?? qual})`;
  return `${text}${how}`;
}

const PLACE_LABELS: Readonly<Record<string, string>> = {
  country: "країна",
  region: "губернія",
  district: "повіт",
  volost: "волость",
  parish: "парафія",
  settlement: "село",
  colony: "колонія",
  hamlet: "хутір",
  church: "церква",
  cemetery: "цвинтар",
  street: "вулиця",
  building: "будинок",
};

const GENDER_LABELS: Readonly<Record<string, string>> = { male: "чоловік", female: "жінка" };

const NAME_PART_LABELS: Readonly<Record<string, string>> = {
  given: "ім'я",
  patronymic: "по батькові",
  surname: "прізвище",
  place: "місце",
};

export const SEGMENT_LABELS: Readonly<Record<string, string>> = {
  record: "запис",
  line: "рядок",
  word: "слово",
};

export const ORIGIN_LABELS: Readonly<Record<string, string>> = {
  model: "модель",
  reading: "читання",
  manual: "вручну",
};

const KIND_LABELS: Readonly<Record<Hit["kind"], string>> = {
  person: "людина",
  place: "місце",
  event: "подія",
  segment: "текст",
};

const STATUS_LABELS: Readonly<Record<string, string>> = {
  open: "відкритий",
  confirmed: "правильно",
  fixed: "виправлено",
  unknown: "не читається",
};

export function word(labels: Readonly<Record<string, string>>, value: string | null): string {
  return value === null ? "—" : (labels[value] ?? value);
}

/** «двір № 7, 1870» for a household (confession, census), else «хрещення № 14, 1862». */
export function eventTitle(event: Pick<EventRef, "type" | "year" | "number">): string {
  const household = event.type === "confession" || event.type === "census";
  const head = household
    ? `двір (${word(EVENT_LABELS, event.type)})`
    : word(EVENT_LABELS, event.type);
  const number = event.number === null ? "" : ` № ${event.number}`;
  const year = event.year === null ? "" : `, ${String(event.year)}`;
  return `${head}${number}${year}`;
}

// --- Pieces -------------------------------------------------------------------------------------

function link(href: string, text: string): string {
  return `<a href="${esc(href)}">${esc(text)}</a>`;
}

function personLink(caseName: string, person: PersonRef): string {
  return link(sectionHref(caseName, "persons", person.id), person.label);
}

function eventLink(caseName: string, event: EventRef): string {
  return link(sectionHref(caseName, "events", event.id), eventTitle(event));
}

function placeLink(caseName: string, place: PlaceRef): string {
  return link(sectionHref(caseName, "places", place.id), place.name);
}

function scanLink(
  caseName: string,
  scan: { readonly id: number; readonly name: string },
  segment?: number | null,
): string {
  return link(scanHref(caseName, scan.name, segment), `скан ${scan.name}`);
}

/** The frame of a page of a case: the header with the sections, then `body`. */
export function frame(
  caseName: string,
  title: string,
  active: BrowseSection,
  body: string,
  head = "",
): string {
  return shell(`${title} · ${caseName}`, `${caseHeader(caseName, active)}${body}`, STYLE + head);
}

function pager(caseName: string, section: BrowseSection, page: Page<unknown>): string {
  if (page.pages <= 1) return `<p class="fine">усього ${String(page.total)}</p>`;
  const prev =
    page.page > 1
      ? link(sectionHref(caseName, section, undefined, page.page - 1), "← попередня")
      : "";
  const next =
    page.page < page.pages
      ? link(sectionHref(caseName, section, undefined, page.page + 1), "наступна →")
      : "";
  return `<div class="g-pager">${prev}<span>сторінка ${String(page.page)} з ${String(page.pages)} · усього ${String(page.total)}</span>${next}</div>`;
}

/** A table; `numbered` greys its first column, the number of the row. */
function table(head: readonly string[], rows: readonly string[][], numbered = true): string {
  if (rows.length === 0) return `<p class="g-note">Нічого немає.</p>`;
  return `<table class="g-table"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows
    .map(
      (cells) =>
        `<tr>${cells.map((cell, i) => `<td${numbered && i === 0 ? ' class="n"' : ""}>${cell}</td>`).join("")}</tr>`,
    )
    .join("")}</tbody></table>`;
}

function facts(rows: readonly (readonly [string, string | null])[]): string {
  const shown = rows.filter(
    (row): row is readonly [string, string] => row[1] !== null && row[1] !== "",
  );
  return `<dl class="g-facts">${shown.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
}

function segmentBlock(
  caseName: string,
  scan: { readonly name: string },
  segment: SegmentRef | null,
): string {
  if (segment === null) return `<p class="g-note">Місця на скані немає.</p>`;
  const text = segment.text === null ? "" : `<div class="g-line">${esc(segment.text)}</div>`;
  return `${text}<p>${link(scanHref(caseName, scan.name, segment.id), `на скані: ${word(SEGMENT_LABELS, segment.kind)}, розмітка v${String(segment.layout.version)} (${word(ORIGIN_LABELS, segment.layout.origin)})`)}</p>`;
}

function attributeList(list: readonly Attribute[]): string {
  if (list.length === 0) return "";
  return `<h2>Атрибути</h2><ul class="g-list">${list.map((a) => `<li>${esc(a.type)}: ${esc(a.value)}</li>`).join("")}</ul>`;
}

const num = (n: number): string => String(n);

// --- Lists --------------------------------------------------------------------------------------

export function scansListPage(caseName: string, page: Page<ScanRow>): string {
  const rows = page.items.map((s) => [
    link(scanHref(caseName, s.name), s.name),
    `${num(s.width)} × ${num(s.height)}`,
    num(s.persons),
    num(s.events),
    s.layouts === 0 ? "—" : num(s.layouts),
  ]);
  return frame(
    caseName,
    "Скани",
    "scans",
    `<h2>Скани</h2>${table(["скан", "розмір", "людей", "подій", "розміток"], rows, false)}${pager(caseName, "scans", page)}`,
  );
}

export function personsListPage(caseName: string, page: Page<PersonRow>): string {
  const rows = page.items.map((p) => [
    num(p.id),
    personLink(caseName, p),
    esc(word(GENDER_LABELS, p.gender)),
    esc(p.age ?? "—"),
    p.event === null ? "—" : eventLink(caseName, p.event),
    scanLink(caseName, p.scan),
  ]);
  return frame(
    caseName,
    "Люди",
    "persons",
    `<h2>Люди</h2>${table(["#", "ім'я", "стать", "вік", "подія", "скан"], rows)}${pager(caseName, "persons", page)}`,
  );
}

export function eventsListPage(caseName: string, page: Page<EventRow>): string {
  const rows = page.items.map((e) => [
    num(e.id),
    eventLink(caseName, e),
    esc(datePhrase(e.dateFrom, e.dateTo, e.dateQual) ?? "—"),
    esc(e.place ?? "—"),
    e.main === null ? "—" : personLink(caseName, e.main),
    num(e.members),
    scanLink(caseName, e.scan),
  ]);
  return frame(
    caseName,
    "Події",
    "events",
    `<h2>Події</h2><p class="fine">Двори й записи — це події з учасниками.</p>${table(["#", "подія", "дата", "місце", "головна особа", "учасників", "скан"], rows)}${pager(caseName, "events", page)}`,
  );
}

/** The type of a tie in the words for the person it is said of: «хрещена» for a woman. */
export function tieWords(tie: {
  readonly type: string;
  readonly relation: string | null;
  readonly personGender: string | null;
}): string {
  const names = TIE_LABELS[tie.type];
  const index = tie.personGender === "male" ? 0 : tie.personGender === "female" ? 1 : 2;
  const name = names === undefined ? tie.type : names[index];
  return `${name}${tie.relation === null ? "" : ` (${tie.relation})`}`;
}

export function tiesListPage(caseName: string, page: Page<TieRow>): string {
  const rows = page.items.map((t) => [
    link(sectionHref(caseName, "ties", t.id), num(t.id)),
    personLink(caseName, t.person),
    esc(tieWords(t)),
    personLink(caseName, t.other),
    scanLink(caseName, t.scan),
  ]);
  return frame(
    caseName,
    "Зв'язки",
    "ties",
    `<h2>Зв'язки</h2><p class="fine">«Людина — дитина іншої», «людина — хрещений іншої» тощо.</p>${table(["#", "людина", "зв'язок", "з ким", "скан"], rows)}${pager(caseName, "ties", page)}`,
  );
}

export function placesListPage(caseName: string, page: Page<PlaceRow>): string {
  const rows = page.items.map((p) => [
    num(p.id),
    placeLink(caseName, p),
    esc(word(PLACE_LABELS, p.type)),
    num(p.persons),
    num(p.events),
    scanLink(caseName, p.scan),
  ]);
  return frame(
    caseName,
    "Місця",
    "places",
    `<h2>Місця</h2>${table(["#", "назва", "вид", "людей", "подій", "скан"], rows)}${pager(caseName, "places", page)}`,
  );
}

// --- Cards --------------------------------------------------------------------------------------

export function personCardPage(caseName: string, card: PersonCard): string {
  const birth =
    card.birth.from === null && card.birth.to === null
      ? null
      : `${card.birth.from === card.birth.to ? String(card.birth.from) : `${String(card.birth.from ?? "?")}–${String(card.birth.to ?? "?")}`}${card.birth.qual === null || card.birth.qual === "exact" ? "" : ` (${esc(QUAL_LABELS[card.birth.qual] ?? card.birth.qual)})`}`;
  const ties =
    card.ties.length === 0
      ? `<p class="g-note">Зв'язків немає.</p>`
      : `<ul class="g-list">${card.ties
          .map((t) => {
            // «людина — вид — інша людина» in the order of the tie: no name needs a case ending.
            const self = esc(card.label);
            const kind = link(sectionHref(caseName, "ties", t.id), tieWords(t));
            const other = personLink(caseName, t.other);
            return `<li>${t.side === "person" ? `${self} — ${kind} — ${other}` : `${other} — ${kind} — ${self}`}</li>`;
          })
          .join("")}</ul>`;
  const mentions =
    card.mentions.length === 0
      ? ""
      : `<h2>Прочитані згадки</h2><ul class="g-list">${card.mentions
          .map(
            (m) =>
              `<li>${esc(word(NAME_PART_LABELS, m.kind))}: <strong>${esc(m.text)}</strong>${m.segment === null ? "" : ` · ${link(scanHref(caseName, card.scan.name, m.segment.id), "на скані")}`}</li>`,
          )
          .join("")}</ul>`;
  const doubts =
    card.doubts.length === 0
      ? ""
      : `<h2>Сумніви</h2><ul class="g-list">${card.doubts
          .map(
            (d) =>
              `<li>${link(`/c/${encodeURIComponent(caseName)}/doubts?run=${String(d.run)}#i${String(d.id)}`, `сумнів ${String(d.id)}`)} · ${esc(word(NAME_PART_LABELS, d.element))}: ${esc(d.readText ?? "—")}${d.variants === null ? "" : ` (варіанти: ${esc(d.variants)})`} · ${esc(word(STATUS_LABELS, d.status))}</li>`,
          )
          .join("")}</ul>`;
  const body = `<h2>${esc(card.label)}</h2>
    ${segmentBlock(caseName, card.scan, card.segment)}
    ${facts([
      ["ім'я", card.given === null ? null : esc(card.given)],
      ["по батькові", card.patronymic === null ? null : esc(card.patronymic)],
      ["прізвище", card.surname === null ? null : esc(card.surname)],
      ["стать", card.gender === null ? null : esc(word(GENDER_LABELS, card.gender))],
      ["вік", card.age === null ? null : esc(card.age)],
      ["народження", birth],
      ["подія", card.event === null ? null : eventLink(caseName, card.event)],
      ["звідки", card.place === null ? null : placeLink(caseName, card.place)],
      ["скан", scanLink(caseName, card.scan, card.segment?.id)],
      ["прогін", num(card.run)],
    ])}
    <h2>Зв'язки</h2>${ties}${mentions}${doubts}${attributeList(card.attributes)}`;
  return frame(caseName, card.label, "persons", body);
}

export function eventCardPage(caseName: string, card: EventCard): string {
  const written = datePhrase(card.dateFrom, card.dateTo, card.dateQual);
  const date = written === null ? null : esc(written);
  const members =
    card.members.length === 0
      ? `<p class="g-note">Учасників немає.</p>`
      : `<ul class="g-list">${card.members.map((p) => `<li>${personLink(caseName, p)}${card.main?.id === p.id ? " · головна особа" : ""}</li>`).join("")}</ul>`;
  const ties =
    card.ties.length === 0
      ? ""
      : `<h2>Зв'язки</h2><ul class="g-list">${card.ties
          .map(
            (t) =>
              `<li>${personLink(caseName, t.person)} — ${link(sectionHref(caseName, "ties", t.id), tieWords(t))} — ${personLink(caseName, t.other)}</li>`,
          )
          .join("")}</ul>`;
  const title = eventTitle(card);
  const body = `<h2>${esc(title)}</h2>
    ${segmentBlock(caseName, card.scan, card.segment)}
    ${facts([
      ["вид", esc(word(EVENT_LABELS, card.type))],
      ["дата", date],
      ["дата запису", card.regDate === null ? null : esc(card.regDate)],
      ["рік", card.year === null ? null : num(card.year)],
      ["номер", card.number === null ? null : esc(card.number)],
      ["місце", card.place === null ? null : placeLink(caseName, card.place)],
      ["головна особа", card.main === null ? null : personLink(caseName, card.main)],
      ["скан", scanLink(caseName, card.scan, card.segment?.id)],
      ["прогін", num(card.run)],
    ])}
    <h2>Учасники</h2>${members}${ties}${attributeList(card.attributes)}`;
  return frame(caseName, title, "events", body);
}

export function tieCardPage(caseName: string, card: TieCard): string {
  const body = `<h2>${esc(card.person.label)} — ${esc(tieWords(card))} — ${esc(card.other.label)}</h2>
    ${segmentBlock(caseName, card.scan, card.segment)}
    ${facts([
      ["людина", personLink(caseName, card.person)],
      ["зв'язок", esc(tieWords(card))],
      ["з ким", personLink(caseName, card.other)],
      ["поколінь угору", card.up === null ? null : num(card.up)],
      ["поколінь униз", card.down === null ? null : num(card.down)],
      ["подія", card.eventRef === null ? null : eventLink(caseName, card.eventRef)],
      ["скан", scanLink(caseName, card.scan, card.segment?.id)],
    ])}${attributeList(card.attributes)}`;
  return frame(caseName, `зв'язок ${num(card.id)}`, "ties", body);
}

export function placeCardPage(caseName: string, card: PlaceCard): string {
  const more = (shown: number, total: number): string =>
    total > shown ? `<p class="fine">показано ${num(shown)} з ${num(total)}</p>` : "";
  const persons =
    card.persons.items.length === 0
      ? `<p class="g-note">Людей з цього місця немає.</p>`
      : `<ul class="g-list">${card.persons.items.map((p) => `<li>${personLink(caseName, p)}</li>`).join("")}</ul>${more(card.persons.items.length, card.persons.total)}`;
  const events =
    card.events.items.length === 0
      ? `<p class="g-note">Подій у цьому місці немає.</p>`
      : `<ul class="g-list">${card.events.items.map((e) => `<li>${eventLink(caseName, e)}</li>`).join("")}</ul>${more(card.events.items.length, card.events.total)}`;
  const body = `<h2>${esc(card.name)}</h2>
    ${segmentBlock(caseName, card.scan, card.segment)}
    ${facts([
      ["вид", card.type === null ? null : esc(word(PLACE_LABELS, card.type))],
      ["скан", scanLink(caseName, card.scan, card.segment?.id)],
    ])}
    <h2>Події</h2>${events}<h2>Люди звідси</h2>${persons}${attributeList(card.attributes)}`;
  return frame(caseName, card.name, "places", body);
}

// --- Search -------------------------------------------------------------------------------------

export interface SearchPageData {
  readonly text: string;
  readonly kind: Hit["kind"] | undefined;
  /** The one case searched, or all. */
  readonly caseName: string | undefined;
  /** Null before anything is asked. */
  readonly result: FindResult | null;
}

function hitHref(hit: Hit): string {
  switch (hit.kind) {
    case "person":
      return sectionHref(hit.case, "persons", hit.id);
    case "place":
      return sectionHref(hit.case, "places", hit.id);
    case "event":
      return sectionHref(hit.case, "events", hit.id);
    case "segment":
      return scanHref(hit.case, hit.scan.name, hit.id);
  }
}

export function searchPage(data: SearchPageData): string {
  const kinds = (["person", "place", "event", "segment"] as const)
    .map(
      (k) => `<option value="${k}"${data.kind === k ? " selected" : ""}>${KIND_LABELS[k]}</option>`,
    )
    .join("");
  const scope =
    data.caseName === undefined
      ? `<p class="fine">Шукаємо в усіх справах.</p>`
      : `<p class="fine">Шукаємо у справі <a href="${esc(`/c/${encodeURIComponent(data.caseName)}/scans`)}">${esc(data.caseName)}</a> · <a href="${esc(`/search?q=${encodeURIComponent(data.text)}`)}">в усіх справах</a></p>`;
  const form = `<form class="g-search" method="get" action="/search">${data.caseName === undefined ? "" : `<input type="hidden" name="case" value="${esc(data.caseName)}">`}<input type="search" name="q" value="${esc(data.text)}" aria-label="запит" autofocus><select name="kind"><option value="">усе</option>${kinds}</select><button>знайти</button></form>`;
  let results = "";
  if (data.result !== null) {
    const rebuilt =
      data.result.rebuilt.length === 0
        ? ""
        : `<p class="fine">Пошуковий індекс відбудовано (банка змінилась або індексу не було): ${data.result.rebuilt.map(esc).join(", ")}</p>`;
    const hits =
      data.result.hits.length === 0
        ? `<p class="g-note">Нічого не знайдено.</p>`
        : `<ul class="g-hits">${data.result.hits
            .map((hit) => {
              const where =
                hit.kind === "segment"
                  ? ""
                  : ` · ${link(scanHref(hit.case, hit.scan.name, hit.segment), `на скані ${hit.scan.name}`)}`;
              return `<li><span class="kind">${KIND_LABELS[hit.kind]}</span>${link(hitHref(hit), hit.label)}${where}<span class="case">${esc(hit.case)}</span></li>`;
            })
            .join("")}</ul>`;
    results = `${rebuilt}${hits}`;
  }
  return shell(
    data.text === "" ? "Пошук" : `${data.text} · пошук`,
    `${data.caseName === undefined ? "" : caseHeader(data.caseName, null)}<h1>Пошук</h1>${scope}${form}${results}<p><a href="/">← до справ</a></p>`,
    STYLE,
  );
}
