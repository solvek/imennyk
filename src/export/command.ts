// The command `export` as a function: arguments in, an exit code out. The output and the place
// (folder, environment, home) are passed in, so tests run it in their own process.
// Exit codes: 0 done, 1 error, 2 wrong arguments. With --json one JSON object goes to stdout.
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { localCase, localWorkspace, type Place } from "../workspace/local.ts";
import { exportGlxReport } from "./glx.ts";
import { exportSheets } from "./sheet.ts";

const HELP: Record<string, string> = {
  "": `usage: export <format> <case> <folder> [options]
  glx <case> <folder>   write the case as a GLX archive (GenealogiX) into <folder>   [PROBE]
  sheet <case> <folder> write the case as record sheets (CSV, one per source) into <folder>

  Every format takes --help and --json. Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  glx: `usage: export glx <case> <folder> [--workspace DIR] [--biological-parents] [--json]
  PROBE: the format and the mapping may change; see docs/changes/g3-glx-export.md.
  Writes the bank of <case> (a case folder, or the key of a case of the workspace) as the files of
  a GLX archive (a multi-file archive, like \`glx init\` makes) into <folder>, which must be missing
  or empty. The bank is opened read-only and never migrated: a bank of another version is refused.
  The same bank gives the same files. Check the result with \`glx validate <folder>\`.
  --biological-parents   write a tie «child» as biological_parent_child (a register does not say
                         it, so it is not the default); the fan chart of Predok reads both types
                         from its skill 0.5.0 on, older ones read only this one
  What is not carried over: the dictionary of the case, the review sample, settings of the bank,
  the hierarchy of places (the bank has none), the shape of a region (GLX keeps a rectangle in
  pixels; the polygon is in the notes of the citation).
  Not for the bank of a family tree (FamilySearch): it is a tree of other people's data, not a case.
  People written in an archival document are all exported, the dead and the living alike.`,
  sheet: `usage: export sheet <case> <folder> [--workspace DIR] [--json]
  Writes the bank of <case> as record sheets, the table Predok imports (its
  docs/indexing/record-sheet.md): one CSV file per source of the bank, named source-<id>.csv
  (the id of the source in the bank), into <folder>, which must be missing or empty. A sheet is a
  header of «name, value» pairs, an empty row, the row of column names, then each event as a record
  row with the rows of its persons. Every person has the key п<id in the bank> in «Особа»; a role
  told to other persons of the record than the main one names their keys in «Відносно». Paste a
  file into one tab of a spreadsheet (Google Sheets, Excel) to review or edit it. The bank is opened
  read-only and never migrated: a bank of another version is refused.
  Not carried over: the markup of scans (only the text of its lines, in «Текст»), runs, review
  marks, doubts already fixed, the dictionary of the case.`,
};

class UsageError extends Error {}

/** What the command needs from outside its process. */
export interface ExportIo extends Place {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

function main(argv: readonly string[], io: ExportIo): void {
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
        "biological-parents": { type: "boolean" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [format, ...args] = positionals;
  if (format === undefined || !(format in HELP) || format === "") {
    if (values.help === true && format === undefined) {
      io.stdout(`${HELP[""] ?? ""}\n`);
      return;
    }
    throw new UsageError(format === undefined ? "no format" : `unknown format «${format}»`);
  }
  if (values.help === true) {
    io.stdout(`${HELP[format] ?? ""}\n`);
    return;
  }
  const [caseArg, folder, ...rest] = args;
  if (caseArg === undefined || folder === undefined || rest.length > 0)
    throw new UsageError(`export ${format} needs a case and a folder`);
  const location = localCase(caseArg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank)) throw new Error(`no bank in ${location.dir}`);
  const target = resolve(io.cwd, folder);
  if (existsSync(target) && (!statSync(target).isDirectory() || readdirSync(target).length > 0))
    throw new Error(`${target} is not empty: export into a new folder`);
  if (format === "sheet") {
    if (values["biological-parents"] === true)
      throw new UsageError("--biological-parents is an option of glx");
    const db = new DatabaseSync(location.bank, { readOnly: true });
    let sheets;
    try {
      sheets = exportSheets(db);
    } finally {
      db.close();
    }
    mkdirSync(target, { recursive: true });
    const files: string[] = [];
    for (const [id, csv] of sheets.sheets) {
      const name = `source-${String(id)}.csv`;
      writeFileSync(join(target, name), csv);
      files.push(name);
    }
    const result = {
      case: location.key,
      folder: target,
      files,
      records: sheets.records,
      persons: sheets.persons,
    };
    io.stdout(
      values.json === true
        ? `${JSON.stringify(result)}\n`
        : `${location.key}  ${String(files.length)} sheets, ${String(sheets.records)} records, ${String(sheets.persons)} person rows in ${target}\n`,
    );
    return;
  }
  const db = new DatabaseSync(location.bank, { readOnly: true });
  let report;
  try {
    report = exportGlxReport(db, {
      ...(values["biological-parents"] === true
        ? { parentChildType: "biological_parent_child" }
        : {}),
    });
  } finally {
    db.close();
  }
  const { files, skippedEvents } = report;
  for (const [path, content] of files) {
    const file = join(target, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  mkdirSync(target, { recursive: true });
  const result = { case: location.key, folder: target, files: files.size, skippedEvents };
  io.stdout(
    values.json === true
      ? `${JSON.stringify(result)}\n`
      : `${location.key}  ${String(files.size)} files in ${target}${skippedEvents.length === 0 ? "" : `; left out ${String(skippedEvents.length)} events with nobody in them`}\n`,
  );
}

/** Runs `export <argv>`; returns the exit code. */
export function runExport(argv: readonly string[], io: ExportIo): number {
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
