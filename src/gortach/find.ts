// Search in Gortach: the indexes of G1 over the cases with banks. An index that is missing or not
// built from the bank as it is now (Gortach itself makes it so by writing a fix) is built again
// before searching, and the cases whose index was built are named: nothing is found in a stale one.
import { searchCases, type SearchCases } from "../search/cases.ts";
import type { EntryKind, Hit } from "../search/index.ts";
import { shownSegments } from "./browse.ts";

/** Hits on one page of search results. */
export const FIND_LIMIT = 50;

export interface FindQuery {
  readonly text: string;
  /** One kind, or all when missing. */
  readonly kind?: EntryKind | undefined;
  /** One case (a key of `cases.keys`), or all when missing. */
  readonly case?: string | undefined;
}

export interface FindResult {
  readonly hits: readonly Hit[];
  /** Cases whose index was missing or stale and was built before searching. */
  readonly rebuilt: readonly string[];
}

/**
 * Searches the cases. Segments of a layout other than the one their scan shows by default are
 * left out: they repeat the text of a newer reading of the same scan.
 */
export function findInCases(cases: SearchCases, query: FindQuery): FindResult {
  if (query.text.trim() === "") return { hits: [], rebuilt: [] };
  const result = searchCases(cases, query.text, {
    build: "missing-or-stale",
    kinds: query.kind === undefined ? undefined : [query.kind],
    limit: FIND_LIMIT,
    only: query.case === undefined ? undefined : [query.case],
  });
  const segmentsByCase = new Map<string, number[]>();
  for (const hit of result.hits) {
    if (hit.kind !== "segment") continue;
    const list = segmentsByCase.get(hit.case) ?? [];
    list.push(hit.id);
    segmentsByCase.set(hit.case, list);
  }
  const shown = new Map<string, Set<number>>();
  for (const [key, ids] of segmentsByCase) {
    const bank = cases.openBank(key);
    try {
      shown.set(key, shownSegments(bank, ids));
    } finally {
      bank.close();
    }
  }
  return {
    hits: result.hits.filter(
      (hit) => hit.kind !== "segment" || (shown.get(hit.case)?.has(hit.id) ?? false),
    ),
    rebuilt: result.built,
  };
}
