// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  DEFAULT_LIMIT,
  ENTRY_KINDS,
  INDEX_DIR,
  INDEX_FILE,
  buildCase,
  caseState,
  diskIndexStore,
  searchCases
} from "./chunk-4MYKYVJS.mjs";
import "./chunk-IEUFTG5W.mjs";
import {
  adoptLegacyBank,
  localWorkspace,
  processPlace,
  resolveCaseArg,
  workspaceCase,
  workspaceCatalog
} from "./chunk-BKV6X7B2.mjs";
import "./chunk-IVKJXUEN.mjs";

// src/search/cli.ts
import { performance } from "node:perf_hooks";

// src/search/command.ts
import { existsSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
var HELP = {
  "": `usage: search <command> [options]
  build [case\u2026]       build the search indexes of the cases anew
  status [case\u2026]      say whether each index is fresh, stale or missing
  find <words\u2026>       search the cases: people, places, events, lines of transcription
  remove [case\u2026]      delete the search indexes of the cases

  A case is a case folder (path) or the key of a case of the workspace; without cases, every
  case of the workspace that has a bank. The index of a case is <case folder>/${INDEX_DIR}/${INDEX_FILE}:
  rebuilt from the bank, never the source of truth, and the folder keeps itself out of git.
  Every command takes --help, --json and --workspace <dir>.
  Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  build: `usage: search build [case\u2026] [--workspace DIR] [--json]
  Builds the index of each case from its bank, dropping what the index held. Prints what went in
  and how long it took. Writes nothing to the bank.`,
  status: `usage: search status [case\u2026] [--workspace DIR] [--json]
  For each case: fresh (built from the bank as it is), stale (the bank changed, or the index was
  built by another version) or missing.`,
  find: `usage: search find <words\u2026> [--case CASE]\u2026 [--kind KIND]\u2026 [--limit N] [--no-build]
                   [--workspace DIR] [--json]
  Finds records with all the words, each as the start of a word. Case, stress marks and the
  spelling in Cyrillic or Latin letters do not matter (\u041A\u043E\u0432\u0430\u043B\u044C\u0447\u0443\u043A = \u041A\u043E\u0432\u0430\u043B\u0447\u0443\u043A = Kowalczuk); the
  spelling as typed comes first.
  --case CASE   only this case (repeat for more); default: every case of the workspace
  --kind KIND   only person, place, event or segment (repeat for more)
  --limit N     at most N hits (default ${String(DEFAULT_LIMIT)})
  --no-build    do not build missing or stale indexes: name those cases and leave them out
                (by default they are built first, so no hit comes from an old index)`,
  remove: `usage: search remove [case\u2026] [--workspace DIR] [--json]
  Deletes the index folder (${INDEX_DIR}/) of each case. The bank stays as it is.`
};
var UsageError = class extends Error {
};
function locate(args, explicit, io) {
  const workspace = localWorkspace(explicit, io);
  if (args.length === 0) {
    if (workspace === void 0)
      throw new Error("no workspace here: name the cases or pass --workspace <dir>");
    const catalog = workspaceCatalog(workspace);
    return catalog.list().filter((key) => catalog.hasBank(key)).map((key) => workspaceCase(workspace, key));
  }
  const isDir = (path) => {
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
  if (twin !== void 0) throw new Error(`two cases have the folder name \xAB${twin}\xBB`);
  return locations;
}
function searchCasesOf(locations) {
  const byKey = new Map(locations.map((location) => [location.key, location]));
  const where = (key) => {
    const location = byKey.get(key);
    if (location === void 0) throw new Error(`no case \xAB${key}\xBB`);
    return location;
  };
  return {
    keys: locations.map((location) => location.key),
    openBank: (key) => new DatabaseSync(where(key).bank, { readOnly: true }),
    indexes: diskIndexStore((key) => where(key).dir)
  };
}
function formatCounts(counts) {
  if (counts === null) return "";
  return `${String(counts.person)} persons, ${String(counts.place)} places, ${String(counts.event)} events, ${String(counts.segment)} lines`;
}
function formatState(state) {
  const why = state.reason === "bank" ? " (the bank changed)" : state.reason === "format" ? " (built by another version)" : "";
  const counts = state.state === "fresh" ? `  ${formatCounts(state.counts)}` : "";
  return `${state.case}  ${state.state}${why}${counts}
`;
}
function formatHit(hit) {
  const segment = hit.segment === null ? "" : `, segment ${String(hit.segment)}`;
  return `[${hit.kind}] ${hit.case}  ${hit.label}  (scan ${hit.scan.name}${segment})
`;
}
function parseKinds(values) {
  return (values ?? []).map((value) => {
    const kind = ENTRY_KINDS.find((k) => k === value);
    if (kind === void 0)
      throw new UsageError(`--kind must be one of ${ENTRY_KINDS.join(", ")}, got \xAB${value}\xBB`);
    return kind;
  });
}
function main(argv, io) {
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
        "no-build": { type: "boolean" }
      }
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, ...args] = positionals;
  const json = values.json === true;
  const print = (text, data) => {
    io.stdout(json ? `${JSON.stringify(data)}
` : text);
  };
  if (command === void 0 || !(command in HELP) || command === "") {
    if (values.help === true && command === void 0) {
      io.stdout(`${HELP[""] ?? ""}
`);
      return;
    }
    throw new UsageError(command === void 0 ? "no command" : `unknown command \xAB${command}\xBB`);
  }
  if (values.help === true) {
    io.stdout(`${HELP[command] ?? ""}
`);
    return;
  }
  if (command !== "find" && (values.case ?? values.kind ?? values.limit) !== void 0)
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
        built.map((b) => `${b.case}  built: ${formatCounts(b.counts)} in ${String(b.ms)} ms
`).join("") || "no cases with a bank\n",
        { cases: built }
      );
      return;
    }
    case "remove": {
      const cases = searchCasesOf(locate(args, values.workspace, io));
      const removed = cases.keys.filter((key) => cases.indexes.has(key));
      for (const key of cases.keys) cases.indexes.remove(key);
      print(removed.map((key) => `${key}  removed
`).join("") || "no indexes to remove\n", {
        removed
      });
      return;
    }
    case "find": {
      const query = args.join(" ");
      if (query.trim() === "") throw new UsageError("find needs words to look for");
      const limit = values.limit === void 0 ? DEFAULT_LIMIT : Number(values.limit);
      if (!Number.isInteger(limit) || limit < 1)
        throw new UsageError(`--limit must be a positive integer, got ${values.limit ?? ""}`);
      const cases = searchCasesOf(locate(values.case ?? [], values.workspace, io));
      const result = searchCases(cases, query, {
        kinds: parseKinds(values.kind),
        limit,
        build: values["no-build"] === true ? "never" : "missing-or-stale"
      });
      const lines = [
        ...result.built.map((key) => `${key}  index built
`),
        ...result.skipped.map((state) => `${state.case}  left out: index ${state.state}
`),
        ...result.hits.length === 0 ? ["nothing found\n"] : result.hits.map(formatHit)
      ];
      print(lines.join(""), { query, ...result });
      return;
    }
    default:
      throw new UsageError(`unknown command \xAB${command}\xBB`);
  }
}
function runSearch(argv, io) {
  try {
    main(argv, io);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    if (argv.includes("--json"))
      io.stdout(`${JSON.stringify({ error: usage ? "usage" : "failed", message })}
`);
    io.stderr(usage ? `${message}
${HELP[""] ?? ""}
` : `${message}
`);
    return usage ? 2 : 1;
  }
}

// src/search/cli.ts
process.exitCode = runSearch(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => performance.now()
});
