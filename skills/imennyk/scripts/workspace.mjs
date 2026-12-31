// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  localOperatorPath
} from "./chunk-QU2PD5ZN.mjs";
import {
  WORKSPACE_FILE,
  adoptLegacyBank,
  caseKey,
  caseScans,
  createWorkspace,
  localWorkspace,
  processPlace,
  workspaceCase,
  workspaceCatalog
} from "./chunk-BKV6X7B2.mjs";
import "./chunk-IVKJXUEN.mjs";

// src/workspace/command.ts
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";

// src/workspace/summary.ts
import { join } from "node:path";
function summarizeWorkspace(workspace, catalog) {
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
      raw: catalog.raw(key).list().length
    }))
  };
}
function formatWorkspaceSummary(summary) {
  const lines = [
    `workspace:   ${summary.root}`,
    `cases:       ${summary.cases}`,
    `raw scans:   ${summary.raw}`,
    `contributor: ${summary.contributor ?? "(not set: indexing operator --set \u2026)"}`,
    `predok mcp:  ${summary.predok_mcp ?? "(default)"}`,
    `${String(summary.case_list.length)} cases`,
    ...summary.case_list.map(
      (c) => `  ${c.key}	${c.bank ? "bank" : "no bank"}	${String(c.raw)} raw files`
    )
  ];
  return `${lines.join("\n")}
`;
}
function formatCaseLocation(location, scans) {
  const base = `key:  ${location.key}
bank: ${location.bank}
dir:  ${location.dir}
raw:  ${location.raw}
`;
  return scans === void 0 ? base : `${base}scans: ${scans} (scans.yaml: the raw files of the case are read from here)
`;
}

// src/workspace/command.ts
var HELP = {
  "": `usage: workspace <command> [options]
  init [dir]          create a workspace (imennyk.yaml, cases/, raw/) in dir or here
  show                print the workspace, its folders, the contributor and the cases
  case <key>          print where the files of a case are (--create makes its folders)
  key <archive> <callno>   print the key <archive>-<call number> of a case

  Every command takes --help and --json. The workspace is --workspace <dir>, then
  IMENNYK_WORKSPACE, then the nearest folder above with imennyk.yaml.
  Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  init: `usage: workspace init [dir] [--credit CREDIT] [--cases DIR] [--raw DIR] [--mcp URL] [--json]
  Creates imennyk.yaml, the folder of cases and the folder of raw scans in dir (default: here),
  and adds the raw folder to .gitignore when it is inside the workspace. Without --credit the
  credit is moved word for word from the operator file ($IMENNYK_OPERATOR or
  ~/.config/imennyk/operator.yaml), which stays as it is. An existing imennyk.yaml is not
  overwritten. No tokens go here: the sign-in lives in ~/.config/imennyk/.`,
  show: `usage: workspace show [--workspace DIR] [--json]
  Prints the workspace, the folder of cases, the folder of raw scans, the contributor, the
  Predok address and every case with whether it has a bank and how many raw files.`,
  case: `usage: workspace case <key> [--create] [--workspace DIR] [--json]
  Prints the bank, the case folder and the raw folder of the case <key> of the workspace, and the
  folder of scans of the person when the case has scans.yaml (raw files are read from there).
  --create makes the case folder and the raw folder.`,
  key: `usage: workspace key <archive> <callno> [--json]
  Prints the case key: spaces and slashes become dashes, the archive stays as written.`
};
var UsageError = class extends Error {
};
function requireWorkspace(explicit, place) {
  const workspace = localWorkspace(explicit, place);
  if (workspace === void 0)
    throw new Error("no workspace here: run `workspace init` or pass --workspace <dir>");
  return workspace;
}
function main(argv, io) {
  const print = (output2, text, data) => {
    io.stdout(output2.json ? `${JSON.stringify(data)}
` : text);
  };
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
        credit: { type: "string" },
        cases: { type: "string" },
        raw: { type: "string" },
        mcp: { type: "string" },
        create: { type: "boolean" }
      }
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, ...args] = positionals;
  const output = { json: values.json === true };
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
  switch (command) {
    case "init": {
      if (args.length > 1) throw new UsageError("init takes one folder");
      const root = resolve(io.cwd, args[0] ?? values.workspace ?? ".");
      const operator = localOperatorPath(io);
      const created = createWorkspace(
        root,
        {
          credit: values.credit,
          operatorText: existsSync(operator) ? readFileSync(operator, "utf8") : void 0,
          cases: values.cases,
          raw: values.raw,
          mcp: values.mcp
        },
        io.home
      );
      const from = created.creditFrom === "operator" ? `contributor moved from ${operator} (the file stays)` : created.creditFrom === "flag" ? "contributor set from --credit" : "no contributor yet: run `indexing operator --set \u2026` inside the workspace";
      print(
        output,
        `workspace ready: ${root}
cases: ${created.workspace.cases}
raw scans: ${created.workspace.raw}
${from}
`,
        {
          root,
          cases: created.workspace.cases,
          raw: created.workspace.raw,
          contributor: created.workspace.config.contributor?.credit ?? null,
          contributor_from: created.creditFrom,
          gitignored: created.gitignored
        }
      );
      return;
    }
    case "show": {
      if (args.length > 0) throw new UsageError("show takes no arguments");
      const workspace = requireWorkspace(values.workspace, io);
      const summary = summarizeWorkspace(workspace, workspaceCatalog(workspace));
      print(output, formatWorkspaceSummary(summary), summary);
      return;
    }
    case "case": {
      const [key, ...extra] = args;
      if (key === void 0 || extra.length > 0) throw new UsageError("case takes one key");
      const location = workspaceCase(requireWorkspace(values.workspace, io), key);
      adoptLegacyBank(location.dir);
      if (values.create === true) {
        mkdirSync(location.dir, { recursive: true });
        mkdirSync(location.raw, { recursive: true });
      }
      const scans = caseScans(location.dir, io.home)?.dir;
      print(
        output,
        formatCaseLocation(location, scans),
        scans === void 0 ? location : { ...location, scans }
      );
      return;
    }
    case "key": {
      const [archive, callno, ...extra] = args;
      if (archive === void 0 || callno === void 0 || extra.length > 0)
        throw new UsageError("key takes an archive and a call number");
      const key = caseKey(archive, callno);
      print(output, `${key}
`, { key });
      return;
    }
    default:
      throw new UsageError(`unknown command \xAB${command}\xBB`);
  }
}
function runWorkspace(argv, io) {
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

// src/workspace/cli.ts
process.exitCode = runWorkspace(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text)
});
