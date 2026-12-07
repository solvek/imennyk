// The command `search` as a function: arguments in, an exit code out. The output, the folder,
// the environment and the home folder are passed in, so tests run it in their own process.
// Exit codes: 0 done, 1 error, 2 wrong arguments. With --json one JSON object goes to stdout.
import { existsSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { adoptLegacyBank, workspaceCatalog } from "../workspace/fs.ts";
import { localWorkspace, type Place } from "../workspace/local.ts";
import { resolveCaseArg, workspaceCase, type CaseLocation } from "../workspace/locate.ts";
import { buildCase, caseState, searchCases, type CaseState, type SearchCases } from "./cases.ts";
import { diskIndexStore, INDEX_DIR, INDEX_FILE } from "./fs.ts";
import { DEFAULT_LIMIT, ENTRY_KINDS, type EntryKind, type Hit, type IndexCounts } from "./index.ts";

const HELP: Record<string, string> = {
  "": `usage: search <command> [options]
  build [case…]       build the search indexes of the cases anew
  status [case…]      say whether each index is fresh, stale or missing
  find <words…>       search the cases: people, places, events, lines of transcription
  remove [case…]      delete the search indexes of the cases

  A case is a case folder (path) or the key of a case of the workspace; without cases, every
  case of the workspace that has a bank. The index of a case is <case folder>/${INDEX_DIR}/${INDEX_FILE}:
  rebuilt from the bank, never the source of truth, and the folder keeps itself out of git.
  Every command takes --help, --json and --workspace <dir>.
  Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  build: `usage: search build [case…] [--workspace DIR] [--json]
  Builds the index of each case from its bank, dropping what the index held. Prints what went in
  and how long it took. Writes nothing to the bank.`,
  status: `usage: search status [case…] [--workspace DIR] [--json]
  For each case: fresh (built from the bank as it is), stale (the bank changed, or the index was
  built by another version) or missing.`,
  find: `usage: search find <words…> [--case CASE]… [--kind KIND]… [--limit N] [--no-build]
                   [--workspace DIR] [--json]
  Finds records with all the words, each as the start of a word. Case, stress marks and the
  spelling in Cyrillic or Latin letters do not matter (Ковальчук = Ковалчук = Kowalczuk); the
  spelling as typed comes first.
  --case CASE   only this case (repeat for more); default: every case of the workspace
  --kind KIND   only person, place, event or segment (repeat for more)
  --limit N     at most N hits (default ${String(DEFAULT_LIMIT)})
  --no-build    do not build missing or stale indexes: name those cases and leave them out
                (by default they are built first, so no hit comes from an old index)`,
  remove: `usage: search remove [case…] [--workspace DIR] [--json]
  Deletes the index folder (${INDEX_DIR}/) of each case. The bank stays as it is.`,
};

class UsageError extends Error {}

/** What the command needs from outside its process. */
export interface SearchIo extends Place {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** Milliseconds from some fixed point, to say how long a build took. */
  readonly now: () => number;
}

/** The cases named on the command line, or every case of the workspace that has a bank. */
function locate(
  args: readonly string[],
  explicit: string | undefined,
  io: SearchIo,
): CaseLocation[] {
  const workspace = localWorkspace(explicit, io);
  if (args.length === 0) {
    if (workspace === undefined)
      throw new Error("no workspace here: name the cases or pass --workspace <dir>");
    const catalog = workspaceCatalog(workspace);
    return catalog
      .list()
      .filter((key) => catalog.hasBank(key))
      .map((key) => workspaceCase(workspace, key));
  }
  const isDir = (path: string): boolean => {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const locations = args.map((arg) => resolveCaseArg({ arg, cwd: io.cwd, workspace, isDir }));
  for (const location of locations) adoptLegacyBank(location.dir);
  for (const location of locations)
    if (!existsSync(location.bank)) throw new Error(`no bank in ${location.dir}`);
  const keys = locations.map((location) => location.key);
  const twin = keys.find((key, i) => keys.indexOf(key) !== i);
  if (twin !== undefined) throw new Error(`two cases have the folder name «${twin}»`);
  return locations;
}

/** The cases as the core sees them: banks opened read-only, indexes in their folders. */
function searchCasesOf(locations: readonly CaseLocation[]): SearchCases {
  const byKey = new Map(locations.map((location) => [location.key, location]));
  const where = (key: string): CaseLocation => {
    const location = byKey.get(key);
    if (location === undefined) throw new Error(`no case «${key}»`);
    return location;
  };
  return {
    keys: locations.map((location) => location.key),
    openBank: (key) => new DatabaseSync(where(key).bank, { readOnly: true }),
    indexes: diskIndexStore((key) => where(key).dir),
  };
}

function formatCounts(counts: IndexCounts | null): string {
  if (counts === null) return "";
  return `${String(counts.person)} persons, ${String(counts.place)} places, ${String(counts.event)} events, ${String(counts.segment)} lines`;
}

function formatState(state: CaseState): string {
  const why =
    state.reason === "bank"
      ? " (the bank changed)"
      : state.reason === "format"
        ? " (built by another version)"
        : "";
  const counts = state.state === "fresh" ? `  ${formatCounts(state.counts)}` : "";
  return `${state.case}  ${state.state}${why}${counts}\n`;
}

function formatHit(hit: Hit): string {
  const segment = hit.segment === null ? "" : `, segment ${String(hit.segment)}`;
  return `[${hit.kind}] ${hit.case}  ${hit.label}  (scan ${hit.scan.name}${segment})\n`;
}

function parseKinds(values: readonly string[] | undefined): EntryKind[] {
  return (values ?? []).map((value) => {
    const kind = ENTRY_KINDS.find((k) => k === value);
    if (kind === undefined)
      throw new UsageError(`--kind must be one of ${ENTRY_KINDS.join(", ")}, got «${value}»`);
    return kind;
  });
}

function main(argv: readonly string[], io: SearchIo): void {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
        workspace: { type: "string" },
        case: { type: "string", multiple: true },
        kind: { type: "string", multiple: true },
        limit: { type: "string" },
        "no-build": { type: "boolean" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, ...args] = positionals;
  const json = values.json === true;
  const print = (text: string, data: object): void => {
    io.stdout(json ? `${JSON.stringify(data)}\n` : text);
  };
  if (command === undefined || !(command in HELP) || command === "") {
    if (values.help === true && command === undefined) {
      io.stdout(`${HELP[""] ?? ""}\n`);
      return;
    }
    throw new UsageError(command === undefined ? "no command" : `unknown command «${command}»`);
  }
  if (values.help === true) {
    io.stdout(`${HELP[command] ?? ""}\n`);
    return;
  }
  if (command !== "find" && (values.case ?? values.kind ?? values.limit) !== undefined)
    throw new UsageError(`--case, --kind and --limit go with find only`);
  if (command !== "find" && values["no-build"] === true)
    throw new UsageError(`--no-build goes with find only`);
  switch (command) {
    case "status": {
      const cases = searchCasesOf(locate(args, values.workspace, io));
      const states = cases.keys.map((key) => caseState(cases, key));
      print(states.map(formatState).join("") || "no cases with a bank\n", { cases: states });
      return;
    }
    case "build": {
      const cases = searchCasesOf(locate(args, values.workspace, io));
      const built = cases.keys.map((key) => {
        const start = io.now();
        const summary = buildCase(cases, key);
        return { ...summary, ms: Math.round(io.now() - start) };
      });
      print(
        built
          .map((b) => `${b.case}  built: ${formatCounts(b.counts)} in ${String(b.ms)} ms\n`)
          .join("") || "no cases with a bank\n",
        { cases: built },
      );
      return;
    }
    case "remove": {
      const cases = searchCasesOf(locate(args, values.workspace, io));
      const removed = cases.keys.filter((key) => cases.indexes.has(key));
      for (const key of cases.keys) cases.indexes.remove(key);
      print(removed.map((key) => `${key}  removed\n`).join("") || "no indexes to remove\n", {
        removed,
      });
      return;
    }
    case "find": {
      const query = args.join(" ");
      if (query.trim() === "") throw new UsageError("find needs words to look for");
      const limit = values.limit === undefined ? DEFAULT_LIMIT : Number(values.limit);
      if (!Number.isInteger(limit) || limit < 1)
        throw new UsageError(`--limit must be a positive integer, got ${values.limit ?? ""}`);
      const cases = searchCasesOf(locate(values.case ?? [], values.workspace, io));
      const result = searchCases(cases, query, {
        kinds: parseKinds(values.kind),
        limit,
        build: values["no-build"] === true ? "never" : "missing-or-stale",
      });
      const lines = [
        ...result.built.map((key) => `${key}  index built\n`),
        ...result.skipped.map((state) => `${state.case}  left out: index ${state.state}\n`),
        ...(result.hits.length === 0 ? ["nothing found\n"] : result.hits.map(formatHit)),
      ];
      print(lines.join(""), { query, ...result });
      return;
    }
    default:
      throw new UsageError(`unknown command «${command}»`);
  }
}

/** Runs `search <argv>`; returns the exit code. */
export function runSearch(argv: readonly string[], io: SearchIo): number {
  try {
    main(argv, io);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    if (argv.includes("--json"))
      io.stdout(`${JSON.stringify({ error: usage ? "usage" : "failed", message })}\n`);
    io.stderr(usage ? `${message}\n${HELP[""] ?? ""}\n` : `${message}\n`);
    return usage ? 2 : 1;
  }
}
