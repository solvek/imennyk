// What `workspace show` and `workspace case` print: plain data, with no secrets (the workspace has
// none).
import { WORKSPACE_FILE } from "./config.ts";
import type { CaseLocation, Workspace } from "./locate.ts";
import type { CaseCatalog } from "./store.ts";
import { join } from "node:path";

export interface CaseSummary {
  readonly key: string;
  readonly bank: boolean;
  readonly raw: number;
}

export interface WorkspaceSummary {
  readonly root: string;
  readonly config: string;
  readonly cases: string;
  readonly raw: string;
  readonly contributor: string | null;
  readonly predok_mcp: string | null;
  readonly case_list: readonly CaseSummary[];
}

/** The workspace, its folders and its cases with whether they have a bank and how many raw files. */
export function summarizeWorkspace(workspace: Workspace, catalog: CaseCatalog): WorkspaceSummary {
  return {
    root: workspace.root,
    config: join(workspace.root, WORKSPACE_FILE),
    cases: workspace.cases,
    raw: workspace.raw,
    contributor: workspace.config.contributor?.credit ?? null,
    predok_mcp: workspace.config.predok?.mcp ?? null,
    case_list: catalog.list().map((key) => ({
      key,
      bank: catalog.hasBank(key),
      raw: catalog.raw(key).list().length,
    })),
  };
}

/** The text of `workspace show`. */
export function formatWorkspaceSummary(summary: WorkspaceSummary): string {
  const lines = [
    `workspace:   ${summary.root}`,
    `cases:       ${summary.cases}`,
    `raw scans:   ${summary.raw}`,
    `contributor: ${summary.contributor ?? "(not set: indexing operator --set …)"}`,
    `predok mcp:  ${summary.predok_mcp ?? "(default)"}`,
    `${String(summary.case_list.length)} cases`,
    ...summary.case_list.map(
      (c) => `  ${c.key}\t${c.bank ? "bank" : "no bank"}\t${String(c.raw)} raw files`,
    ),
  ];
  return `${lines.join("\n")}\n`;
}

/**
 * The text of `workspace case`; `scans` is the folder of scans of the person when the case has
 * `scans.yaml`: the raw files of the case are read from there and not from `raw`.
 */
export function formatCaseLocation(location: CaseLocation, scans?: string): string {
  const base = `key:  ${location.key}\nbank: ${location.bank}\ndir:  ${location.dir}\nraw:  ${location.raw}\n`;
  return scans === undefined
    ? base
    : `${base}scans: ${scans} (scans.yaml: the raw files of the case are read from here)\n`;
}
