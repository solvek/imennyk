// The search indexes of many cases: where they are kept is given from outside (an IndexStore),
// and so is the way to open a bank. Used by the command line and by Gortach.
import type { DatabaseSync } from "node:sqlite";
import {
  buildIndex,
  indexState,
  searchIndex,
  type BuildSummary,
  type Hit,
  type IndexState,
  type SearchOptions,
  DEFAULT_LIMIT,
} from "./index.ts";

/** Where the indexes of cases are kept. The disk one is in fs.ts; tests and a hosted version pass their own. */
export interface IndexStore {
  /** Whether the case has an index. */
  has(key: string): boolean;
  /** Opens the index of the case, creating an empty one when it has none; the caller closes it. */
  open(key: string): DatabaseSync;
  /** Deletes the index of the case; nothing happens when it has none. */
  remove(key: string): void;
}

/** The cases to work on: their keys, how to open their banks, where their indexes are. */
export interface SearchCases {
  /** Keys of cases that have a bank. */
  readonly keys: readonly string[];
  /** Opens the bank of the case; the caller (this module) closes it. */
  openBank(key: string): DatabaseSync;
  readonly indexes: IndexStore;
}

export interface CaseState extends IndexState {
  readonly case: string;
}

function withBank<T>(cases: SearchCases, key: string, fn: (bank: DatabaseSync) => T): T {
  const bank = cases.openBank(key);
  try {
    return fn(bank);
  } finally {
    bank.close();
  }
}

function withIndex<T>(store: IndexStore, key: string, fn: (index: DatabaseSync) => T): T {
  const index = store.open(key);
  try {
    return fn(index);
  } finally {
    index.close();
  }
}

/** The state of the index of one case. */
export function caseState(cases: SearchCases, key: string): CaseState {
  return withBank(cases, key, (bank) => ({
    case: key,
    ...(cases.indexes.has(key)
      ? withIndex(cases.indexes, key, (index) => indexState(bank, index))
      : indexState(bank, undefined)),
  }));
}

/** Builds the index of one case anew. */
export function buildCase(
  cases: SearchCases,
  key: string,
): BuildSummary & { readonly case: string } {
  return withBank(cases, key, (bank) => ({
    case: key,
    ...withIndex(cases.indexes, key, (index) => buildIndex(bank, index)),
  }));
}

export interface CasesSearchOptions extends SearchOptions {
  /** `missing-or-stale`: build such indexes first; `never`: skip such cases and name them. */
  readonly build: "missing-or-stale" | "never";
  /** Only these cases (keys of `cases.keys`); all when missing. */
  readonly only?: readonly string[] | undefined;
}

export interface CasesSearchResult {
  readonly hits: readonly Hit[];
  /** Cases whose index was built before searching. */
  readonly built: readonly string[];
  /** Cases left out because their index is not fresh (with `build: "never"`). */
  readonly skipped: readonly CaseState[];
}

/**
 * Searches the indexes of the cases. A case whose index is not built from its bank as it is now
 * is built first or left out and named, never searched. Hits come best first, then by case key
 * and the order of the index.
 */
export function searchCases(
  cases: SearchCases,
  query: string,
  options: CasesSearchOptions,
): CasesSearchResult {
  const keys = (options.only ?? cases.keys).toSorted();
  for (const key of keys)
    if (!cases.keys.includes(key)) throw new Error(`no case with a bank «${key}»`);
  const built: string[] = [];
  const skipped: CaseState[] = [];
  const found: { hit: Hit; order: number }[] = [];
  for (const key of keys) {
    withBank(cases, key, (bank) => {
      const has = cases.indexes.has(key);
      const state = has
        ? withIndex(cases.indexes, key, (index) => indexState(bank, index))
        : indexState(bank, undefined);
      if (state.state !== "fresh") {
        if (options.build === "never") {
          skipped.push({ case: key, ...state });
          return;
        }
        withIndex(cases.indexes, key, (index) => buildIndex(bank, index));
        built.push(key);
      }
      withIndex(cases.indexes, key, (index) => {
        searchIndex(index, key, query, options).forEach((hit, order) => {
          found.push({ hit, order });
        });
      });
    });
  }
  const hits = found
    .toSorted(
      (a, b) =>
        a.hit.rank - b.hit.rank ||
        (a.hit.case < b.hit.case ? -1 : a.hit.case > b.hit.case ? 1 : 0) ||
        a.order - b.order,
    )
    .slice(0, options.limit ?? DEFAULT_LIMIT)
    .map((entry) => entry.hit);
  return { hits, built, skipped };
}
