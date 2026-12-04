// Addresses of Gortach's pages and the navigation of a case: shared by the review and the browsing.
import { esc } from "./html.ts";

/** Sections of a case that list what the bank holds. */
export const BROWSE_SECTIONS = ["scans", "persons", "events", "ties", "places"] as const;
export type BrowseSection = (typeof BROWSE_SECTIONS)[number];

export function isBrowseSection(value: string | undefined): value is BrowseSection {
  return BROWSE_SECTIONS.some((section) => section === value);
}

const SECTION_LABELS: Readonly<Record<BrowseSection | "doubts" | "sample", string>> = {
  scans: "Скани",
  persons: "Люди",
  events: "Події",
  ties: "Зв'язки",
  places: "Місця",
  doubts: "Сумніви",
  sample: "Вибірка",
};

function casePath(caseName: string): string {
  return `/c/${encodeURIComponent(caseName)}`;
}

/** A list of a section (`page` > 1 adds `?page=`), or the card of `id`. */
export function sectionHref(
  caseName: string,
  section: BrowseSection,
  id?: number,
  page = 1,
): string {
  const base = `${casePath(caseName)}/${section}`;
  if (id !== undefined) return `${base}/${String(id)}`;
  return page > 1 ? `${base}?page=${String(page)}` : base;
}

/** The address of a scan: by its name, which is unique in a bank, not by the id of its row. */
export function scanPath(caseName: string, scanName: string): string {
  return `${casePath(caseName)}/scans/${encodeURIComponent(scanName)}`;
}

/**
 * The page of a scan; with a segment, its layout is shown and the segment selected. `run` names
 * the run whose review items the page shows, when the case has several.
 */
export function scanHref(
  caseName: string,
  scanName: string,
  segment?: number | null,
  version?: number,
  run?: number | null,
): string {
  const params = new URLSearchParams();
  if (version !== undefined) params.set("layout", String(version));
  if (segment !== undefined && segment !== null) params.set("seg", String(segment));
  if (run !== undefined && run !== null) params.set("run", String(run));
  const query = params.toString();
  return `${scanPath(caseName, scanName)}${query === "" ? "" : `?${query}`}`;
}

/** The search page; `caseName` limits it to one case. */
export function searchHref(text: string, caseName?: string): string {
  const params = new URLSearchParams({ q: text });
  if (caseName !== undefined) params.set("case", caseName);
  return `/search?${params.toString()}`;
}

/** The form that searches all cases, or one when `caseName` is given. */
export function searchForm(caseName?: string, text = ""): string {
  const scope =
    caseName === undefined ? "" : `<input type="hidden" name="case" value="${esc(caseName)}">`;
  const placeholder = caseName === undefined ? "шукати в усіх справах" : "шукати в цій справі";
  return `<form class="g-search" method="get" action="/search">${scope}<input type="search" name="q" value="${esc(text)}" placeholder="${placeholder}" aria-label="${placeholder}"><button>знайти</button></form>`;
}

/** The sections of a case in the order of the menu. */
export const CASE_SECTIONS = [...BROWSE_SECTIONS, "doubts", "sample"] as const;
export type CaseSection = (typeof CASE_SECTIONS)[number];

/** How much of the review is done, shown beside «Сумніви» and «Вибірка» on the review pages. */
export interface ReviewCounts {
  readonly doubts: { readonly reviewed: number; readonly total: number };
  readonly sample: { readonly reviewed: number; readonly total: number };
  /** `?run=` of the links, when the case has several runs. */
  readonly query: string;
}

/** The sections of a case and its search; on the review pages, the review ones carry progress. */
export function caseNav(
  caseName: string,
  active: CaseSection | null,
  review?: ReviewCounts,
): string {
  const links = CASE_SECTIONS.map((section) => {
    const href = isBrowseSection(section)
      ? sectionHref(caseName, section)
      : `${casePath(caseName)}/${section}${review?.query ?? ""}`;
    const done = isBrowseSection(section) || review === undefined ? undefined : review[section];
    const count = done === undefined ? "" : ` ${String(done.reviewed)} / ${String(done.total)}`;
    return `<a href="${esc(href)}"${section === active ? ' aria-current="page"' : ""}>${SECTION_LABELS[section]}${count}</a>`;
  }).join("");
  return `<div class="g-nav"><nav class="g-sections" aria-label="Розділи справи">${links}</nav>${searchForm(caseName)}</div>`;
}

/** The arrow back to the list of all cases. */
export const BACK_TO_CASES = `<a class="g-back" href="/" title="до всіх справ" aria-label="до всіх справ">←</a>`;

/** The title of a case with the arrow back to the list of cases, and the sections with search. */
export function caseHeader(caseName: string, active: CaseSection | null): string {
  return `<div class="g-title">${BACK_TO_CASES}<h1>${esc(caseName)}</h1></div>${caseNav(caseName, active)}`;
}
