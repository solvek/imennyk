// HTML of Gortach: the frame, the list of cases and the two review lists of a case (doubts and the
// sample). The lists only show and lead to the scan, where items are reviewed. Pure functions.
import { IMENNYK_MARK, IMENNYK_URL, PREDOK_MARK, PREDOK_URL } from "./brand.ts";
import { esc, page } from "./html.ts";
import { BACK_TO_CASES, caseHeader, caseNav, scanHref, searchForm } from "./nav.ts";
import { REVIEW_STATUSES } from "../indexing/enums.ts";
import {
  reviewTone,
  type ItemFilter,
  type Progress,
  type ReviewItem,
  type ReviewSet,
  type ReviewStatus,
  type RunSummary,
} from "../indexing/review.ts";

const STYLE = `<style>
  :root { --danger-tint: #f8e6e3; }
  html[data-theme="night"] { --danger-tint: #3a2220; }
  .g-bar { display: flex; align-items: baseline; gap: 16px; padding: 16px 0 4px; }
  .g-bar a.brand { font: 500 22px var(--serif); color: inherit; text-decoration: none; white-space: nowrap; }
  .g-bar .mark { width: 32px; height: 32px; display: inline-block; vertical-align: -9px; margin-right: 10px; }
  .g-bar a.by { color: var(--muted); text-decoration: none; font-size: 13px; white-space: nowrap; }
  .g-bar a.by .mark { width: 20px; height: 20px; vertical-align: -5px; margin: 0 4px 0 2px; }
  .g-bar a.by b { font: 700 15px var(--sans); letter-spacing: -0.02em; color: var(--ink); }
  .g-bar a.by b i { color: var(--green); font-style: normal; }
  .g-runs { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
  .g-runs a { padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); }
  .g-runs a[aria-current="page"] { border-color: var(--grape); font-weight: 600; }
  .g-tabs { display: flex; gap: 20px; margin: 8px 0 16px; border-bottom: 1px solid var(--line); }
  .g-tabs a { padding: 8px 2px; color: inherit; text-decoration: none; }
  .g-tabs a[aria-current="page"] { border-bottom: 2px solid var(--grape); font-weight: 600; }
  .g-meter { display: flex; align-items: center; gap: 10px; margin: 6px 0; }
  .g-meter .bar { flex: 1; max-width: 320px; height: 8px; background: var(--soft); border-radius: 4px; overflow: hidden; }
  .g-meter .bar i { display: block; height: 100%; background: var(--leaf); }
  .g-filter { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 12px 0; }
  .g-filter select, .g-filter button { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); }
  .g-meter .pc { color: var(--muted); }
  .g-items { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 15px; }
  .g-items th, .g-items td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--soft); }
  .g-items th { color: var(--muted); font-weight: 500; font-size: 13px; }
  .g-items td.n { color: var(--muted); font-variant-numeric: tabular-nums; }
  .g-items td.read a { font: 500 17px var(--serif); color: inherit; }
  .g-items .now { color: var(--muted); }
  .g-items tr[data-href] { cursor: pointer; }
  .g-items tr[data-href]:hover { background: var(--soft); }
  .g-items tr.tone-ok { background: var(--leaf-tint); box-shadow: inset 4px 0 var(--leaf); }
  .g-items tr.tone-error { background: var(--danger-tint); box-shadow: inset 4px 0 var(--danger); }
  .g-record button { font: inherit; padding: 5px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; }
  .g-record { margin: 12px 0; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
  .g-record button { background: var(--grape); color: var(--on-grape); border-color: var(--grape); }
  .g-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 20px; }
  .g-back { font-size: 28px; line-height: 1; color: inherit; text-decoration: none; }
  .g-back:hover { color: var(--blue-d); }
  .g-wipe { margin: 0; }
  .g-wipe button { font: inherit; padding: 5px 12px; border: 1px solid var(--danger); border-radius: 6px; background: var(--card); color: var(--danger); cursor: pointer; }
  .g-cases a { display: block; padding: 8px 0; }
  .g-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; margin: 4px 0 8px; }
  .g-sections { display: flex; flex-wrap: wrap; gap: 4px 14px; }
  .g-sections a { color: inherit; text-decoration: none; padding: 2px 0; }
  .g-sections a[aria-current="page"] { border-bottom: 2px solid var(--grape); font-weight: 600; }
  .g-search { display: flex; gap: 6px; margin: 0; }
  .g-search input, .g-search select, .g-search button { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); }
  .g-search input[type="search"] { min-width: 16em; }
</style>
`;

const ELEMENT_LABELS: Record<string, string> = {
  surname: "прізвище",
  given: "ім'я",
  patronymic: "по батькові",
  place: "місце",
};

const STATUS_FILTER_LABELS: Record<ReviewStatus, string> = {
  open: "відкриті",
  confirmed: "правильно",
  fixed: "виправлено",
  unknown: "не читається",
};

export const STATUS_LABELS: Readonly<Record<ReviewStatus, string>> = {
  open: "відкритий",
  confirmed: "правильно",
  fixed: "виправлено",
  unknown: "не читається",
};

export function elementLabel(element: string): string {
  return ELEMENT_LABELS[element] ?? element;
}

export function routeOf(set: ReviewSet): "doubts" | "sample" {
  return set === "doubt" ? "doubts" : "sample";
}

export function caseHref(caseName: string, set: ReviewSet, query = ""): string {
  return `/c/${encodeURIComponent(caseName)}/${routeOf(set)}${query}`;
}

/** The frame of every page of Gortach; `head` adds styles or scripts of one kind of page. */
export function shell(title: string, body: string, head = ""): string {
  const bar = `<div class="g-bar"><a class="brand" href="${IMENNYK_URL}">${IMENNYK_MARK}Гортач-Виправляч</a><a class="by" href="${PREDOK_URL}">by ${PREDOK_MARK}<b>predok<i>.ai</i></b></a></div>`;
  return page(
    "uk",
    `${title} · Гортач-Виправляч`,
    `<div class="wrap">${bar}${body}</div>`,
    STYLE + head,
  );
}

export function casesPage(cases: readonly string[]): string {
  const list =
    cases.length === 0
      ? `<p>У корені немає тек справ.</p>`
      : `<div class="g-cases">${cases
          .map((name) => `<a href="/c/${encodeURIComponent(name)}/doubts">${esc(name)}</a>`)
          .join("")}</div>`;
  return shell("Справи", `<h1>Справи</h1>${searchForm()}${list}`);
}

export function noDatabasePage(caseName: string): string {
  return shell(
    caseName,
    `${caseHeader(caseName, null)}<p>У цій теці немає бази справи (<code>case.sqlite</code>), тож переглядати нічого. Базу створює індексування.</p><p><a href="/">← до справ</a></p>`,
  );
}

export function errorPage(message: string, backHref: string): string {
  return shell(
    "Помилка",
    `<h1>Не вдалося</h1><p class="error">${esc(message)}</p><p>Нічого не змінено. <a href="${esc(backHref)}">← назад</a></p>`,
  );
}

function meter(reviewed: number, total: number): string {
  const percent = total === 0 ? 0 : Math.round((reviewed / total) * 100);
  return `<span class="bar"><i style="width:${String(percent)}%"></i></span><span>${String(reviewed)} / ${String(total)}</span><span class="pc">${String(percent)} %</span>`;
}

/** `?run=N` for the links of a case that shows several runs; nothing when it has one. */
export function runQuery(run: number | null): string {
  return run === null ? "" : `?run=${String(run)}`;
}

export interface ListContext {
  readonly caseName: string;
  readonly filter: ItemFilter;
  /** The run the page shows, or null when the case has a single run and the page does not name it. */
  readonly run: number | null;
}

function hidden(name: string, value: string): string {
  return `<input type="hidden" name="${name}" value="${esc(value)}">`;
}

/** The scan of an item with its segment selected and its block in view; no segment, no selection. */
export function itemHref(ctx: ListContext, item: ReviewItem): string {
  const href = scanHref(ctx.caseName, item.scanId, item.segmentId, undefined, ctx.run);
  return item.segmentId === null ? href : `${href}#s${String(item.segmentId)}`;
}

/** One row of the list: the value, the scan and the state; a click opens the scan at the item. */
function row(ctx: ListContext, item: ReviewItem): string {
  const tone = reviewTone(item.status);
  const href = itemHref(ctx, item);
  const now =
    item.currentValue !== null && item.currentValue !== item.readText
      ? ` <span class="now">→ ${esc(item.currentValue)}</span>`
      : "";
  const label = item.set === "doubt" ? String(item.id) : String(item.rank ?? item.id);
  const note = item.note === null ? "" : ` <span class="fine">· ${esc(item.note)}</span>`;
  return `<tr id="i${String(item.id)}"${tone === null ? "" : ` class="tone-${tone}"`} data-href="${esc(href)}"><td class="n">${esc(label)}</td><td>${esc(elementLabel(item.element))}</td><td class="read"><a href="${esc(href)}">${esc(item.readText ?? "—")}</a>${now}</td><td><a href="${esc(href)}">скан ${esc(item.scan)}</a></td><td>${esc(STATUS_LABELS[item.status])}${note}</td></tr>`;
}

/** The list of items, open ones first (as `listItems` gives them). */
function itemList(ctx: ListContext, items: readonly ReviewItem[]): string {
  if (items.length === 0) return `<p class="fine">Записів немає.</p>`;
  return `<table class="g-items"><thead><tr><th>#</th><th>що</th><th>прочитано</th><th>скан</th><th>стан</th></tr></thead><tbody>${items
    .map((item) => row(ctx, item))
    .join("")}</tbody></table>`;
}

const ROW_SCRIPT = `<script>
document.addEventListener("click", (e) => {
  const tr = e.target.closest && e.target.closest("tr[data-href]");
  if (!tr || e.target.closest("a") || e.button !== 0) return;
  if (String(getSelection()) !== "") return;
  location.href = tr.dataset.href;
});
</script>`;

export interface CasePage {
  readonly caseName: string;
  readonly set: ReviewSet;
  /** Runs of the case; the picker is shown when there are several. */
  readonly runs: readonly RunSummary[];
  /** The run shown; null for a case without runs. */
  readonly run: number | null;
  readonly items: readonly ReviewItem[];
  readonly doubts: Progress;
  readonly sample: Progress;
  readonly filter: ItemFilter;
  /** Files in `raw/`. */
  readonly rawCount: number;
  readonly recorded: {
    readonly percent: number;
    readonly errors: number;
    readonly size: number;
  } | null;
  readonly context: ListContext;
}

function filterForm(data: CasePage): string {
  const elements = data.doubts.byElement
    .map(
      (row) =>
        `<option value="${esc(row.element)}"${data.filter.element === row.element ? " selected" : ""}>${esc(elementLabel(row.element))} ${String(row.reviewed)} / ${String(row.total)}</option>`,
    )
    .join("");
  const statuses = REVIEW_STATUSES.map(
    (status) =>
      `<option value="${status}"${data.filter.status === status ? " selected" : ""}>${STATUS_FILTER_LABELS[status]}</option>`,
  ).join("");
  return `<form class="g-filter" method="get" action="${esc(caseHref(data.caseName, "doubt"))}">
    ${data.context.run === null ? "" : hidden("run", String(data.context.run))}
    <select name="element"><option value="">усі типи</option>${elements}</select>
    <select name="status"><option value="">усі стани</option>${statuses}</select>
    <button>показати</button></form>`;
}

function sampleHead(data: CasePage): string {
  if (data.sample.total === 0) return `<p>Вибірку будують після завершення прогону.</p>`;
  const recorded =
    data.recorded === null
      ? "відсоток ще не записано"
      : `записано: ${String(data.recorded.percent)} % (${String(data.recorded.errors)} з ${String(data.recorded.size)})`;
  return `<form class="g-record" method="post" action="/c/${encodeURIComponent(data.caseName)}/sample/rate">
      ${data.context.run === null ? "" : hidden("run", String(data.context.run))}<button>Записати</button><span>робить відкриті місця «правильно» й записує відсоток помилок у <code>run-*.yaml</code></span>
      <span>${esc(recorded)}</span></form>`;
}

function runPicker(data: CasePage): string {
  if (data.runs.length < 2) return "";
  const links = data.runs
    .map((run) => {
      const label = [`Прогін ${String(run.id)}`, run.model, run.note ?? ""]
        .filter(Boolean)
        .join(" · ");
      return `<a href="${esc(caseHref(data.caseName, data.set, runQuery(run.id)))}"${run.id === data.run ? ' aria-current="page"' : ""} title="${esc(run.startedAt)}">${esc(label)}</a>`;
    })
    .join("");
  return `<nav class="g-runs" aria-label="Прогони">${links}</nav>`;
}

export function casePage(data: CasePage): string {
  const active = data.set === "doubt" ? data.doubts : data.sample;
  const head = data.set === "doubt" ? filterForm(data) : sampleHead(data);
  const wipe =
    data.rawCount === 0
      ? ""
      : `<form class="g-wipe" method="post" action="/c/${encodeURIComponent(data.caseName)}/raw/wipe" onsubmit="return confirm('Витерти всі скани (${String(data.rawCount)}) з raw/ цієї справи? Скачати їх знову можна, але це довго.')"><button class="bad">Витерти скани (${String(data.rawCount)})</button></form>`;
  const counts = {
    doubts: data.doubts,
    sample: data.sample,
    query: runQuery(data.context.run),
  };
  const body = `<div class="g-title">${BACK_TO_CASES}<h1>${esc(data.caseName)}</h1>${wipe}</div>
    ${caseNav(data.caseName, routeOf(data.set), counts)}
    ${runPicker(data)}
    <h2>${data.set === "doubt" ? "Сумніви" : "Вибірка"}</h2>
    <div class="g-meter">${meter(active.reviewed, active.total)}</div>
    ${head}
    <p class="fine">Переглядають і виправляють на скані: клік по рядку відкриває скан із виділеним місцем.</p>
    ${itemList(data.context, data.items)}`;
  return shell(data.caseName, body, ROW_SCRIPT);
}
