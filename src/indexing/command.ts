// The commands of `indexing` as a function: arguments in, an exit code out. The output, the clock,
// the folder and the environment are passed in, so tests run it in their own process.
// Exit codes: 0 done, 1 error or wrong command, 2 wrong options, 3 (operator) not set up yet.
// Every command but `dump` takes --json: one JSON object on stdout instead of the text.
import { parseArgs } from "node:util";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { stringify as stringifyYaml } from "yaml";
import { creditPath, readOperator, requireOperator, writeOperator } from "../credits/local.ts";
import { caseRaw } from "../workspace/fs.ts";
import { localCase, localWorkspace, type Place } from "../workspace/local.ts";
import { adoptSource } from "../dictionary/bank.ts";
import { loadBase } from "../dictionary/base.ts";
import { caseSnapshotStore } from "../dictionary/fs.ts";
import { dumpCaseDb } from "./dump.ts";
import { caseHints, formatHints, parseNameKind } from "./hints.ts";
import { openCaseDb } from "./db.ts";
import { compactIntoRun } from "./compact-run.ts";
import { deriveNames } from "./derive-names.ts";
import { fillHouseholds } from "./households.ts";
import { ingestReading } from "./ingest.ts";
import { mergeBanks } from "./merge.ts";
import { runSummary, startRun } from "./run.ts";
import { addScans, completeScans } from "./scans.ts";
import { addSource, REPOSITORY_TYPES, SOURCE_TYPES } from "./source.ts";

const USAGE = `usage: indexing <command> <case> [options]
  <case> is a case folder, or the key <archive>-<call number> of a case of the workspace
  (--workspace DIR, IMENNYK_WORKSPACE, or the nearest folder above with imennyk.yaml)
  operator [--set CREDIT]             print who runs the indexing, or set it (no case): one line of
                                      Markdown, e.g. "[Name](mailto:name@example.org)"; run-start needs it;
                                      inside a workspace it is contributor.credit of imennyk.yaml
  init                                create the case database
  scans <scans.json>                  add scans: [{name, url, width?, height?, md5?}]; without a size,
                                      the size and MD5 come from the file of the scan (raw/, scans.yaml)
  run-start --model M [--session S] [--effort E] [--sha SHA] [--note N]   print the run id
  ingest <run id> <reading.json>      write the reading of one scan
  hints [--kind given|patronymic|surname]   print the dictionary and the names already read in this case
                                      (under it the snapshots of Predok in <case>/dictionaries/, if any)
  source <S…>                         add a source of the dictionary snapshots of the case (and its
                                      repository) to the bank with its id of Predok; print its local id
  source-add --repository R --callno C --title T --type K [--period P]   write a case Predok does
                                      not know yet (and its repository) into the bank by hand
  run-report <run id>                 print what the bank says about the run (counts, error rate)
  households                          give a household to persons of an old bank that has none (the loading into a database needs it)
  compact <run id> <file>             read a scan from the compact notation (references/document-types/confession.md) and ingest it
  derive-names <run id>               fill the surnames and patronymics a confession register does not write
                                      (children, wives, siblings of the head) from the households of the run
  merge <source case>                 add the bank of another case to this one (scans must differ)
  dump <file.sqlite>                  text dump for git diff (the first argument is the file)
every command takes -h, --help; every command but dump takes --json (one JSON object on stdout)
exit codes: 0 done, 1 error or unknown command, 3 operator not set up yet (operator)`;

/** One command: its first line of help and whether it prints a result that --json can wrap. */
const COMMAND_HELP: Readonly<Record<string, string>> = {
  operator: `usage: indexing operator [--set CREDIT] [--workspace DIR] [--json]
  Prints who runs the indexing; exit code 3 when it is not set up yet. --set writes the credit:
  one line of Markdown, in a workspace into contributor.credit of imennyk.yaml.`,
  init: `usage: indexing init <case> [--workspace DIR] [--json]
  Creates the case database (bank.sqlite), or brings an existing one to the current schema.`,
  scans: `usage: indexing scans <case> <scans.json> [--workspace DIR] [--json]
  Adds scans from a file: [{name, url, width?, height?, md5?}]. A scan without width and height
  gets them, and its MD5, from its file among the raw files of the case (<name>.jpg or .png in
  raw/, or in the folder of scans of the person named by scans.yaml in the case folder).`,
  "run-start": `usage: indexing run-start <case> --model M [--session S] [--effort E] [--sha SHA] [--note N] [--json]
  Starts a run and prints its id. Needs the operator (see \`indexing operator\`).`,
  ingest: `usage: indexing ingest <case> <run id> <reading.json> [--json]
  Validates and writes the reading of one scan; prints what was written (JSON).`,
  hints: `usage: indexing hints <case> [--kind given|patronymic|surname] [--json]
  Prints the dictionary and the names already read in the case (with --json: {"hints": text}).`,
  source: `usage: indexing source <case> <S…> [--json]
  Adds a source of the dictionary snapshots of the case to the bank; prints its local id (JSON).`,
  "source-add": `usage: indexing source-add <case> --repository NAME --callno FOND/OPYS/SPRAVA --title TITLE
                  --type KIND [--period PERIOD] [--abbr ABBR] [--repository-type KIND]
                  [--repository-url URL] [--url URL] [--json]
  Writes a case Predok does not know yet, and its repository, into the bank; prints their local
  ids ({source, repository, added}). A case a dictionary snapshot of the case has is refused: take it
  with \`indexing source <case> <S…>\`, so that the bank names it by its id of Predok.
  --repository  the full official name of the repository or its abbreviation (ДАЖО); a repository
                the snapshots know is taken from them, one of the bank with that name is reused
  --callno      as in ddb: fond/opys/sprava with slashes, e.g. 1/77/1234, Р-6129/15/138, 5//12
  --title       the title of the case without the call number and the archive
  --type        ${SOURCE_TYPES.join(", ")}
  --period      1850, 1850-03, 1850-03-05, or a span 1850..1852 (1850-1852); written in full days
  --repository-type  ${REPOSITORY_TYPES.join(", ")} (default archive)
  --url, --repository-url  http(s) addresses: the scans of the case, the site of the repository
  The same case (repository and call number) again gives the same ids with added: false; with
  another title, type or period it is refused.`,
  "run-report": `usage: indexing run-report <case> <run id> [--json]
  Prints what the bank says about the run: counts, error rate (YAML; with --json, JSON).`,
  households: `usage: indexing households <case> [--json]
  Gives a household to the persons of an old bank that has none.`,
  compact: `usage: indexing compact <case> <run id> <file> [--json]
  Reads a scan from the compact notation and ingests it; prints {summary, result} (JSON).`,
  "derive-names": `usage: indexing derive-names <case> <run id> [--json]
  Fills the empty surnames and patronymics of the run's persons from their households: a child of a
  father takes his surname and the possessive patronymic of his given name, a child of a mother only
  her surname, a wife her husband's surname, a brother or unmarried sister of the head his surname
  and patronymic. A read part is never changed; every derived part gets a note of the person and no
  name mention. Running it again changes nothing. Prints the counts by source.`,
  merge: `usage: indexing merge <case> <source case> [--json]
  Adds the bank of another case to this one (scans must differ).`,
  dump: `usage: indexing dump <file.sqlite> [--help]
  Prints the text dump of a bank for git diff. It has no --json: the dump is the output.`,
};

/** What the command needs from outside its process. */
export interface IndexingIo extends Place {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The current time as an ISO string. */
  readonly now: () => string;
  /** The version of the reading procedure, when the tool runs inside its git repository. */
  readonly procedureSha: () => string | undefined;
}

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

function requireArg(value: string | undefined, name: string): string {
  if (value === undefined) throw new Error(`missing ${name}`);
  return value;
}

function main(argv: readonly string[], io: IndexingIo): number {
  const { positionals, values } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      model: { type: "string" },
      session: { type: "string" },
      effort: { type: "string" },
      sha: { type: "string" },
      note: { type: "string" },
      kind: { type: "string" },
      set: { type: "string" },
      repository: { type: "string" },
      abbr: { type: "string" },
      "repository-type": { type: "string" },
      "repository-url": { type: "string" },
      callno: { type: "string" },
      title: { type: "string" },
      type: { type: "string" },
      period: { type: "string" },
      url: { type: "string" },
      workspace: { type: "string" },
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" },
    },
  });
  const [command, caseDir, arg] = positionals;
  if (values.help === true) {
    const help = command === undefined ? undefined : COMMAND_HELP[command];
    io.stdout(`${help ?? USAGE}\n`);
    return 0;
  }
  const json = values.json === true;
  /** Prints the text, or with --json the object. */
  const print = (text: string, data: object): void => {
    io.stdout(json ? `${JSON.stringify(data)}\n` : text);
  };
  /** Warnings go to stderr in the text; with --json they are in the object. */
  const warn = (warnings: readonly string[]): void => {
    if (!json) for (const warning of warnings) io.stderr(`warning: ${warning}\n`);
  };
  const workspace = (): ReturnType<typeof localWorkspace> => localWorkspace(values.workspace, io);
  if (command === "operator") {
    const here = workspace();
    if (values.set !== undefined) {
      const path = writeOperator(values.set, here, io);
      print(`operator written to ${path}\n`, { written: path });
      return 0;
    }
    const credit = readOperator(here, io);
    if (credit === undefined) {
      const path = creditPath(here, io);
      print(`not set up: ${path}\n`, { credit: null, path });
      return 3;
    }
    print(`${credit}\n`, { credit });
    return 0;
  }
  if (command === undefined || caseDir === undefined) {
    io.stdout(`${USAGE}\n`);
    return 1;
  }
  if (command === "dump") {
    if (json) throw new Error("dump has no --json: the dump is the output");
    io.stdout(dumpCaseDb(caseDir));
    return 0;
  }
  const here = workspace();
  const location = localCase(caseDir, here, io.cwd);
  const db = openCaseDb(location.bank);
  // The base dictionary: the snapshots of Predok kept in the case folder (`imennyk dictionary pull`).
  const base = (): ReturnType<typeof loadBase> => loadBase(caseSnapshotStore(location.dir));
  switch (command) {
    case "init":
      print(`case database ready: ${location.bank}\n`, { bank: location.bank });
      return 0;
    case "scans": {
      const scans = completeScans(
        readJson(requireArg(arg, "scans.json")),
        caseRaw(location.dir, location.raw),
        (bytes) => createHash("md5").update(bytes).digest("hex"),
      );
      const added = addScans(db, scans);
      print(`added ${String(added)} scans\n`, { added });
      return 0;
    }
    case "run-start": {
      if (values.model === undefined) throw new Error("--model is required");
      const operator = requireOperator(here, io);
      const sha = values.sha ?? io.procedureSha();
      const id = startRun(db, {
        startedAt: io.now(),
        model: values.model,
        operator,
        ...(values.session === undefined ? {} : { session: values.session }),
        ...(values.effort === undefined ? {} : { effort: values.effort }),
        ...(sha === undefined ? {} : { procedureSha: sha }),
        ...(values.note === undefined ? {} : { note: values.note }),
      });
      print(`${String(id)}\n`, { run: id });
      return 0;
    }
    case "ingest": {
      const file = positionals[3];
      const result = ingestReading(
        db,
        Number(requireArg(arg, "run id")),
        readJson(requireArg(file, "reading.json")),
        { base: base() },
      );
      io.stdout(`${JSON.stringify(result)}\n`);
      warn(result.warnings);
      return 0;
    }
    case "compact": {
      const runId = Number(requireArg(arg, "run id"));
      const file = requireArg(positionals[3], "compact file");
      // Counters, `cont -`, `place -` and `section -` continue from what this run has written.
      const { summary, result, derived } = compactIntoRun(db, runId, readFileSync(file, "utf8"), {
        base: base(),
      });
      io.stdout(`${JSON.stringify({ summary, result, derived })}\n`);
      warn(result.warnings);
      return 0;
    }
    case "derive-names": {
      const derived = deriveNames(db, Number(requireArg(arg, "run id")));
      print(
        `${String(derived.persons)} persons: surnames ${JSON.stringify(derived.surnames)}, patronymics ${JSON.stringify(derived.patronymics)}\n`,
        derived,
      );
      return 0;
    }
    case "merge": {
      const source = localCase(requireArg(arg, "source case"), here, io.cwd).bank;
      openCaseDb(source).close(); // brings the source to the current schema
      io.stdout(`${JSON.stringify(mergeBanks(db, source))}\n`);
      return 0;
    }
    case "hints": {
      const kind = parseNameKind(values.kind);
      const text = formatHints(
        caseHints(db, kind === undefined ? { base: base() } : { kind, base: base() }),
      );
      print(text, { hints: text });
      return 0;
    }
    case "source": {
      io.stdout(`${JSON.stringify(adoptSource(db, base(), requireArg(arg, "source id (S…)")))}\n`);
      return 0;
    }
    case "source-add": {
      const missing = (["repository", "callno", "title", "type"] as const).filter(
        (name) => values[name] === undefined,
      );
      if (missing.length > 0) {
        throw new Error(`source-add needs ${missing.map((name) => `--${name}`).join(", ")}`);
      }
      const added = addSource(db, base(), {
        repository: values.repository ?? "",
        callno: values.callno ?? "",
        title: values.title ?? "",
        type: values.type ?? "",
        ...(values.abbr === undefined ? {} : { abbr: values.abbr }),
        ...(values["repository-type"] === undefined
          ? {}
          : { repositoryType: values["repository-type"] }),
        ...(values["repository-url"] === undefined
          ? {}
          : { repositoryUrl: values["repository-url"] }),
        ...(values.period === undefined ? {} : { period: values.period }),
        ...(values.url === undefined ? {} : { url: values.url }),
      });
      print(
        added.added
          ? `source ${String(added.source)} written (repository ${String(added.repository)})\n`
          : `source ${String(added.source)} is already in the bank with the same fields\n`,
        added,
      );
      return 0;
    }
    case "households": {
      const persons = fillHouseholds(db);
      print(`${String(persons)} persons got a household\n`, { persons });
      return 0;
    }
    case "run-report": {
      const summary = runSummary(db, Number(requireArg(arg, "run id")));
      print(stringifyYaml(summary), summary);
      return 0;
    }
    default:
      io.stdout(`${USAGE}\n`);
      return 1;
  }
}

/** Runs one command line; never throws: a failure becomes a message on stderr and an exit code. */
export function runIndexing(argv: readonly string[], io: IndexingIo): number {
  try {
    return main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    io.stderr(`${message}\n`);
    if (argv.includes("--json")) {
      io.stdout(`${JSON.stringify({ error: "failed", message })}\n`);
    }
    return 1;
  }
}
