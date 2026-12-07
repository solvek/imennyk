// The command `workspace` as a function: arguments in, an exit code out. The output, the folder,
// the environment and the home folder are passed in, so tests run it in their own process.
// Exit codes: 0 done, 1 error, 2 wrong arguments. With --json one JSON object goes to stdout.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { localOperatorPath } from "../credits/local.ts";
import { adoptLegacyBank, caseScans, createWorkspace, workspaceCatalog } from "./fs.ts";
import { localWorkspace, type Place } from "./local.ts";
import { caseKey, workspaceCase, type Workspace } from "./locate.ts";
import { formatCaseLocation, formatWorkspaceSummary, summarizeWorkspace } from "./summary.ts";

const HELP: Record<string, string> = {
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
  Prints the case key: spaces and slashes become dashes, the archive stays as written.`,
};

class UsageError extends Error {}

interface Output {
  readonly json: boolean;
}

/** What the command needs from outside its process. */
export interface WorkspaceIo extends Place {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

function requireWorkspace(explicit: string | undefined, place: Place): Workspace {
  const workspace = localWorkspace(explicit, place);
  if (workspace === undefined)
    throw new Error("no workspace here: run `workspace init` or pass --workspace <dir>");
  return workspace;
}

function main(argv: readonly string[], io: WorkspaceIo): void {
  const print = (output: Output, text: string, data: object): void => {
    io.stdout(output.json ? `${JSON.stringify(data)}\n` : text);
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
        create: { type: "boolean" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, ...args] = positionals;
  const output: Output = { json: values.json === true };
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
  switch (command) {
    case "init": {
      if (args.length > 1) throw new UsageError("init takes one folder");
      const root = resolve(io.cwd, args[0] ?? values.workspace ?? ".");
      const operator = localOperatorPath(io);
      const created = createWorkspace(
        root,
        {
          credit: values.credit,
          operatorText: existsSync(operator) ? readFileSync(operator, "utf8") : undefined,
          cases: values.cases,
          raw: values.raw,
          mcp: values.mcp,
        },
        io.home,
      );
      const from =
        created.creditFrom === "operator"
          ? `contributor moved from ${operator} (the file stays)`
          : created.creditFrom === "flag"
            ? "contributor set from --credit"
            : "no contributor yet: run `indexing operator --set …` inside the workspace";
      print(
        output,
        `workspace ready: ${root}\ncases: ${created.workspace.cases}\nraw scans: ${created.workspace.raw}\n${from}\n`,
        {
          root,
          cases: created.workspace.cases,
          raw: created.workspace.raw,
          contributor: created.workspace.config.contributor?.credit ?? null,
          contributor_from: created.creditFrom,
          gitignored: created.gitignored,
        },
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
      if (key === undefined || extra.length > 0) throw new UsageError("case takes one key");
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
        scans === undefined ? location : { ...location, scans },
      );
      return;
    }
    case "key": {
      const [archive, callno, ...extra] = args;
      if (archive === undefined || callno === undefined || extra.length > 0)
        throw new UsageError("key takes an archive and a call number");
      const key = caseKey(archive, callno);
      print(output, `${key}\n`, { key });
      return;
    }
    default:
      throw new UsageError(`unknown command «${command}»`);
  }
}

/** Runs `workspace <argv>`; returns the exit code. */
export function runWorkspace(argv: readonly string[], io: WorkspaceIo): number {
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
