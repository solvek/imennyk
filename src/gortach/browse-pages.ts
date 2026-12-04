// HTML of Gortach's browsing: the lists and cards of a case, a scan with its markup, the search.
// Pure functions of the data of browse.ts and find.ts.
import type { Hit } from "../search/index.ts";
import type {
  Attribute,
  EventCard,
  EventRef,
  EventRow,
  LayoutSummary,
  Page,
  PersonCard,
  PersonRef,
  PersonRow,
  PlaceCard,
  PlaceRef,
  PlaceRow,
  ScanImage,
  ScanRow,
  ScanView,
  SegmentRef,
  SegmentView,
  TieCard,
  TieRow,
} from "./browse.ts";
import { defaultLayouts } from "./browse.ts";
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
  .g-layouts { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; align-items: center; }
  .g-layouts a { padding: 3px 10px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); font-size: 14px; }
  .g-layouts a[aria-current="page"] { border-color: var(--grape); font-weight: 600; }
  .g-scan { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(260px, 1fr); gap: 16px; align-items: start; }
  @media (max-width: 860px) { .g-scan { grid-template-columns: 1fr; } }
  .g-scan .vp { height: clamp(360px, 76vh, 1000px); margin-top: 0; }
  .g-scan-side { max-height: 80vh; overflow: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--card); padding: 4px 12px 12px; }
  .g-scan-side h2 { font-size: 17px; margin: 14px 0 6px; }
  .g-layers { display: flex; gap: 12px; font-size: 14px; color: var(--muted); }
  .g-tr { list-style: none; margin: 0; padding: 0; }
  .g-tr li, .g-ents li { padding: 3px 6px; border-radius: 6px; cursor: pointer; }
  .g-tr li.g-tr-run { margin-top: 12px; color: var(--grape); font-size: 13px; font-weight: 600; cursor: default; }
  .g-tr li.k-record { margin-top: 8px; color: var(--muted); font-size: 13px; }
  .g-tr li.k-line { font: 17px var(--serif); }
  .g-tr li.k-word { font-size: 14px; color: var(--muted); }
  .g-tr li .who { display: block; font: 13px var(--sans); color: var(--muted); }
  .g-tr li.sel, .g-ents li.sel { background: var(--tint); outline: 1px solid var(--grape); }
  .g-ents { list-style: none; margin: 0; padding: 0; }
  .g-ents .other { color: var(--muted); font-size: 13px; }
  .g-mk { position: absolute; left: 0; top: 0; overflow: visible; }
  .g-mk polygon { fill: transparent; stroke-width: 1.5; vector-effect: non-scaling-stroke; pointer-events: all; cursor: pointer; }
  .g-mk .k-record { stroke: var(--grape); stroke-dasharray: 6 4; }
  .g-mk .k-line { stroke: #2f7fb5; }
  .g-mk .k-word { stroke: #c27c0e; }
  .g-mk polygon.sel { stroke: var(--danger); stroke-width: 3; fill: rgb(163 53 43 / 0.12); }
  .vp.hide-record .k-record, .vp.hide-line .k-line, .vp.hide-word .k-word { display: none; }
  .g-note { color: var(--muted); font-style: italic; }
  .g-imgfail { display: none; }
  .img-failed .g-imgfail { display: block; }
  .g-hits li { padding: 6px 0; border-bottom: 1px solid var(--soft); list-style: none; }
  .g-hits { padding: 0; }
  .g-hits .kind { display: inline-block; min-width: 5.5em; color: var(--muted); font-size: 13px; }
  .g-hits .case { color: var(--muted); font-size: 13px; margin-left: 8px; }
</style>`;

const SCAN_SCRIPT = `<script>
document.addEventListener("DOMContentLoaded", () => {
  const vp = document.querySelector(".g-scan .vp");
  if (!vp) return;
  const select = (id, focus) => {
    for (const el of document.querySelectorAll(".sel")) el.classList.remove("sel");
    if (!id) return;
    for (const el of document.querySelectorAll('[data-seg="' + id + '"]')) el.classList.add("sel");
    for (const el of document.querySelectorAll("[data-segs]"))
      if (el.dataset.segs.split(" ").includes(id)) el.classList.add("sel");
    const poly = vp.querySelector('polygon[data-seg="' + id + '"]');
    if (focus && poly && vp.gFocus) {
      const b = poly.getBBox();
      vp.gFocus(b.x, b.y, b.width, b.height);
    }
    const item = document.querySelector('.g-tr [data-seg="' + id + '"]');
    if (!focus && item) item.scrollIntoView({ block: "nearest" });
    const url = new URL(location.href);
    url.searchParams.set("seg", id);
    history.replaceState(null, "", url);
  };
  // A click on a segment, not a drag of the scan: the pointer moved less than a few pixels.
  let down = null;
  vp.addEventListener("pointerdown", (e) => {
    const poly = e.target.closest && e.target.closest("polygon");
    down = poly ? [poly.dataset.seg, e.clientX, e.clientY] : null;
  }, true);
  vp.addEventListener("pointerup", (e) => {
    if (down && Math.abs(e.clientX - down[1]) + Math.abs(e.clientY - down[2]) < 5) select(down[0], false);
    down = null;
  });
  for (const el of document.querySelectorAll(".g-tr [data-seg], .g-ents [data-own]")) {
    el.addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      select(el.dataset.seg || el.dataset.own, true);
    });
  }
  for (const box of document.querySelectorAll("[data-layer]")) {
    box.addEventListener("change", () => vp.classList.toggle("hide-" + box.dataset.layer, !box.checked));
  }
  if (vp.dataset.sel) select(vp.dataset.sel, false);
});
</script>`;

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

const SEGMENT_LABELS: Readonly<Record<string, string>> = {
  record: "запис",
  line: "рядок",
  word: "слово",
};

const ORIGIN_LABELS: Readonly<Record<string, string>> = {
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

function word(labels: Readonly<Record<string, string>>, value: string | null): string {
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
  return link(scanHref(caseName, scan.id, segment), `скан ${scan.name}`);
}

function frame(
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
  scan: { readonly id: number },
  segment: SegmentRef | null,
): string {
  if (segment === null) return `<p class="g-note">Місця на скані немає.</p>`;
  const text = segment.text === null ? "" : `<div class="g-line">${esc(segment.text)}</div>`;
  return `${text}<p>${link(scanHref(caseName, scan.id, segment.id), `на скані: ${word(SEGMENT_LABELS, segment.kind)}, розмітка v${String(segment.layout.version)} (${word(ORIGIN_LABELS, segment.layout.origin)})`)}</p>`;
}

function attributeList(list: readonly Attribute[]): string {
  if (list.length === 0) return "";
  return `<h2>Атрибути</h2><ul class="g-list">${list.map((a) => `<li>${esc(a.type)}: ${esc(a.value)}</li>`).join("")}</ul>`;
}

const num = (n: number): string => String(n);

// --- Lists --------------------------------------------------------------------------------------

export function scansListPage(caseName: string, page: Page<ScanRow>): string {
  const rows = page.items.map((s) => [
    link(sectionHref(caseName, "scans", s.id), s.name),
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
              `<li>${esc(word(NAME_PART_LABELS, m.kind))}: <strong>${esc(m.text)}</strong>${m.segment === null ? "" : ` · ${link(scanHref(caseName, card.scan.id, m.segment.id), "на скані")}`}</li>`,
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

// --- A scan with its markup ---------------------------------------------------------------------

const KIND_ORDER: Readonly<Record<string, number>> = { record: 0, line: 1, word: 2 };

function points(segment: SegmentView, width: number, height: number): string {
  return (segment.polygon ?? [])
    .map(
      ([x, y]) =>
        `${String(Math.round(x * width * 10) / 10)},${String(Math.round(y * height * 10) / 10)}`,
    )
    .join(" ");
}

/**
 * Every layout of the scan; with two readings or more, «усе прочитане» comes first and is the
 * default, otherwise the one default layout is marked so.
 */
function layoutPicker(caseName: string, view: ScanView): string {
  if (view.layouts.length === 0) return `<p class="g-note">Розмітки в цього скана немає.</p>`;
  const defaults = defaultLayouts(view.layouts);
  const together =
    defaults.length < 2
      ? ""
      : `<a href="${esc(scanHref(caseName, view.scan.id))}"${view.combined ? ' aria-current="page"' : ""}>${esc(`усе прочитане (${defaults.map((l) => `v${num(l.version)}`).join(" + ")}) · типова`)}</a>`;
  const links = view.layouts
    .map((l: LayoutSummary) => {
      const isDefault = defaults.length === 1 && defaults[0]?.id === l.id;
      const current = view.shown.length === 1 && view.shown[0]?.id === l.id;
      const label = `v${num(l.version)} ${word(ORIGIN_LABELS, l.origin)}${l.tool === null ? "" : ` (${l.tool})`} · ${num(l.segments)}${isDefault ? " · типова" : ""}`;
      return `<a href="${esc(scanHref(caseName, view.scan.id, null, l.version))}"${current ? ' aria-current="page"' : ""} title="${esc(l.createdAt)}">${esc(label)}</a>`;
    })
    .join("");
  return `<div class="g-layouts"><span class="fine">Розмітки:</span>${together}${links}</div>`;
}

/** Ids of the segments that point to each person and event, for highlighting from both sides. */
function linkedSegments(view: ScanView): {
  persons: Map<number, number[]>;
  events: Map<number, number[]>;
} {
  const persons = new Map<number, number[]>();
  const events = new Map<number, number[]>();
  const add = (map: Map<number, number[]>, key: number, segment: number): void => {
    const list = map.get(key) ?? [];
    if (!list.includes(segment)) list.push(segment);
    map.set(key, list);
  };
  for (const segment of view.segments) {
    for (const l of segment.links) {
      if (l.kind === "event") add(events, l.id, segment.id);
      else if (l.person !== null && l.kind !== "tie" && l.kind !== "place")
        add(persons, l.person, segment.id);
    }
  }
  return { persons, events };
}

function transcription(
  caseName: string,
  view: ScanView,
  names: ReadonlyMap<number, string>,
): string {
  if (view.shown.length === 0)
    return `<p class="g-note">Транскрипції в розмітці немає: розмітки немає.</p>`;
  const headed = view.shown.length > 1;
  const anyText = view.segments.some((s) => s.text !== null);
  const note = anyText
    ? ""
    : `<p class="g-note">У цій розмітці тексту немає (лише місця рядків).</p>`;
  const items = view.segments
    .map((s, i) => {
      const previous = view.segments[i - 1];
      const head =
        headed && previous?.layoutVersion !== s.layoutVersion
          ? `<li class="g-tr-run">читання v${num(s.layoutVersion)}</li>`
          : "";
      const persons = [...new Set(s.links.filter((l) => l.kind === "person").map((l) => l.id))];
      const who =
        persons.length === 0
          ? ""
          : `<span class="who">${persons
              .map((id) =>
                link(sectionHref(caseName, "persons", id), names.get(id) ?? `людина ${num(id)}`),
              )
              .join(", ")}</span>`;
      const text =
        s.text !== null
          ? esc(s.text)
          : `<span class="g-note">${esc(word(SEGMENT_LABELS, s.kind))} ${num(s.ord)}</span>`;
      const place = s.polygon === null ? ' <span class="fine">(без місця на скані)</span>' : "";
      return `${head}<li class="k-${s.kind}" data-seg="${num(s.id)}" style="margin-left:${num(s.depth * 12)}px">${text}${place}${who}</li>`;
    })
    .join("");
  return `${note}<ol class="g-tr">${items}</ol>`;
}

function entityList(
  items: readonly {
    readonly id: number;
    readonly segment: number | null;
    readonly layoutVersion: number | null;
  }[],
  label: (id: number) => string,
  linked: ReadonlyMap<number, number[]>,
  shownVersions: readonly number[],
  otherHref: (segment: number) => string,
  empty: string,
): string {
  if (items.length === 0) return `<p class="g-note">${esc(empty)}</p>`;
  return `<ul class="g-ents">${items
    .map((item) => {
      const shown = item.layoutVersion !== null && shownVersions.includes(item.layoutVersion);
      const own = item.segment !== null && shown ? item.segment : null;
      const segs = [...new Set([...(own === null ? [] : [own]), ...(linked.get(item.id) ?? [])])];
      const other =
        item.segment !== null && !shown
          ? ` <a class="other" href="${esc(otherHref(item.segment))}">розмітка v${String(item.layoutVersion)}</a>`
          : "";
      const attrs = `${own === null ? "" : ` data-own="${num(own)}"`}${segs.length === 0 ? "" : ` data-segs="${segs.join(" ")}"`}`;
      return `<li${attrs}>${label(item.id)}${other}</li>`;
    })
    .join("")}</ul>`;
}

export interface ScanPageData {
  readonly caseName: string;
  readonly view: ScanView;
  readonly image: ScanImage;
}

/** The address the browser loads the image from: Gortach's route to the raw store, or the scan's. */
function imageSrc(caseName: string, image: ScanImage): string | null {
  if (image === null) return null;
  return image.kind === "raw"
    ? `/c/${encodeURIComponent(caseName)}/raw/${encodeURIComponent(image.file)}`
    : image.url;
}

export function scanPage(data: ScanPageData): string {
  const { caseName, view } = data;
  const { width, height } = view.scan;
  const src = imageSrc(caseName, data.image);
  const shape = view.segments
    .filter((s) => s.polygon !== null)
    .toSorted((a, b) => (KIND_ORDER[a.kind] ?? 0) - (KIND_ORDER[b.kind] ?? 0))
    .map(
      (s) =>
        `<polygon class="k-${s.kind}" data-seg="${num(s.id)}" points="${points(s, width, height)}"><title>${esc(`${word(SEGMENT_LABELS, s.kind)} ${num(s.ord)}${s.text === null ? "" : `: ${s.text}`}`)}</title></polygon>`,
    )
    .join("");
  const selected = view.segments.find((s) => s.id === view.selected);
  const place =
    selected?.frame === undefined || selected.frame === null
      ? ""
      : ` data-x="${num(Math.round(selected.frame.x0 * width))}" data-y="${num(Math.round(selected.frame.y0 * height))}" data-w="${num(Math.round((selected.frame.x1 - selected.frame.x0) * width))}" data-h="${num(Math.round((selected.frame.y1 - selected.frame.y0) * height))}"`;
  const img =
    src === null
      ? ""
      : `<img data-src="${esc(src)}" width="${num(width)}" height="${num(height)}" alt="скан ${esc(view.scan.name)}" draggable="false" onerror="this.closest('.g-scan').classList.add('img-failed')">`;
  const noImage =
    src === null
      ? `<p class="g-note">Зображення скана немає: файла ${esc(view.scan.name)}.jpg немає в сховищі сирих сканів, а адреса скана не http(s). Розмітку й транскрипцію показано без нього.</p>`
      : "";
  const failed = `<p class="g-note g-imgfail">Зображення не завантажилось${data.image?.kind === "url" ? " за адресою скана (можливо, це сторінка переглядача, а не зображення)" : ""}. Розмітку й транскрипцію показано без нього.</p>`;
  const sel = view.selected === null ? "" : ` data-sel="${num(view.selected)}"`;
  const viewport = `<div class="vp" data-sw="${num(width)}" data-sh="${num(height)}"${place}${sel}>
      <div class="vp-in" style="width:${num(width)}px;height:${num(height)}px">${img}<svg class="g-mk" viewBox="0 0 ${num(width)} ${num(height)}" width="${num(width)}" height="${num(height)}">${shape}</svg></div>
      <div class="vp-zoom"><button type="button" data-act="out" title="менше">−</button><button type="button" data-act="home" title="до місця">◎</button><button type="button" data-act="in" title="більше">+</button></div>
    </div>
    <div class="vp-tools">${src === null ? "" : `<a href="${esc(src)}" target="_blank" rel="noopener">відкрити скан повністю</a>`}<span class="fine">тягніть, щоб посунути; Ctrl + колесо — масштаб; клік по сегменту — вибір</span></div>`;
  const names = new Map(view.persons.map((p) => [p.id, p.label]));
  const linked = linkedSegments(view);
  const shownVersions = view.shown.map((l) => l.version);
  const otherHref = (segment: number): string => scanHref(caseName, view.scan.id, segment);
  const persons = entityList(
    view.persons,
    (id) => personLink(caseName, { id, label: names.get(id) ?? `людина ${num(id)}` }),
    linked.persons,
    shownVersions,
    otherHref,
    "Людей на цьому скані не прочитано.",
  );
  const eventsById = new Map(view.events.map((e) => [e.id, e]));
  const events = entityList(
    view.events,
    (id) => {
      const event = eventsById.get(id);
      return event === undefined ? num(id) : eventLink(caseName, event);
    },
    linked.events,
    shownVersions,
    otherHref,
    "Подій на цьому скані не прочитано.",
  );
  const layers = (["record", "line", "word"] as const)
    .map(
      (k) =>
        `<label><input type="checkbox" data-layer="${k}" checked> ${word(SEGMENT_LABELS, k)}</label>`,
    )
    .join("");
  const original = /^https?:\/\//iu.test(view.scan.url)
    ? ` · <a href="${esc(view.scan.url)}" target="_blank" rel="noopener">оригінал ↗</a>`
    : "";
  const body = `<h2>Скан ${esc(view.scan.name)}</h2>
    <p class="fine">${num(width)} × ${num(height)}${original}</p>
    ${layoutPicker(caseName, view)}${noImage}
    <div class="g-scan">
      <div>${failed}${viewport}</div>
      <aside class="g-scan-side">
        ${view.shown.length === 0 ? "" : `<div class="g-layers">${layers}</div>`}
        <h2>Транскрипція</h2>${transcription(caseName, view, names)}
        <h2>Люди</h2>${persons}
        <h2>Події</h2>${events}
      </aside>
    </div>`;
  return frame(caseName, `скан ${view.scan.name}`, "scans", body, SCAN_SCRIPT);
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
      return scanHref(hit.case, hit.scan.id, hit.id);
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
                  : ` · ${link(scanHref(hit.case, hit.scan.id, hit.segment), `на скані ${hit.scan.name}`)}`;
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
