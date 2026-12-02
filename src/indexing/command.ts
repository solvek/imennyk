// The commands of `indexing` as a function: arguments in, an exit code out. The output, the clock,
// the folder and the environment are passed in, so tests run it in their own process.
// Exit codes: 0 done, 1 error or wrong command, 2 wrong options, 3 (operator) not set up yet.
// Every command but `dump` takes --json: one JSON object on stdout instead of the text.
import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";
import { stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import { creditPath, readOperator, requireOperator, writeOperator } from "../credits/local.ts";
import { localCase, localWorkspace, type Place } from "../workspace/local.ts";
import { adoptSource } from "../dictionary/bank.ts";
import { loadBase } from "../dictionary/base.ts";
import { caseSnapshotStore } from "../dictionary/fs.ts";
import { dumpCaseDb } from "./dump.ts";
import { caseHints, formatHints, parseNameKind } from "./hints.ts";
import { openCaseDb, selectRows } from "./db.ts";
import { compactToReading } from "./compact.ts";
import { fillHouseholds } from "./households.ts";
import { ingestReading } from "./ingest.ts";
import { modelLines } from "./reading-segments.ts";
import { mergeBanks } from "./merge.ts";
import { runSummary, startRun } from "./run.ts";
import { buildSample } from "./sample.ts";
import { addScans } from "./scans.ts";

const USAGE = `usage: indexing <command> <case> [options]
  <case> is a case folder, or the key <archive>-<call number> of a case of the workspace
  (--workspace DIR, IMENNYK_WORKSPACE, or the nearest folder above with imennyk.yaml)
  operator [--set CREDIT]             print who runs the indexing, or set it (no case): one line of
                                      Markdown, e.g. "[Name](mailto:name@example.org)"; run-start needs it;
                                      inside a workspace it is contributor.credit of imennyk.yaml
  init                                create the case database
  scans <scans.json>                  add scans: [{name, url, width, height, md5?}]
  run-start --model M [--session S] [--effort E] [--sha SHA] [--note N]   print the run id
  ingest <run id> <reading.json>      write the reading of one scan
  sample <run id>                     build (once per run) and print the sample of its surname places
  hints [--kind given|patronymic|surname]   print the dictionary and the names already read in this case
                                      (under it the snapshots of Predok in <case>/dictionaries/, if any)
  source <S…>                         add a source of the dictionary snapshots of the case (and its
                                      repository) to the bank with its id of Predok; print its local id
  run-report <run id>                 print what the bank says about the run (counts, error rate)
  households                          give a household to persons of an old bank that has none (the loading into a database needs it)
  compact <run id> <file>             read a scan from the compact notation (references/document-types/confession.md) and ingest it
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
  Creates the case database (case.sqlite), or brings an existing one to the current schema.`,
  scans: `usage: indexing scans <case> <scans.json> [--workspace DIR] [--json]
  Adds scans from a file: [{name, url, width, height, md5?}].`,
  "run-start": `usage: indexing run-start <case> --model M [--session S] [--effort E] [--sha SHA] [--note N] [--json]
  Starts a run and prints its id. Needs the operator (see \`indexing operator\`).`,
  ingest: `usage: indexing ingest <case> <run id> <reading.json> [--json]
  Validates and writes the reading of one scan; prints what was written (JSON).`,
  sample: `usage: indexing sample <case> <run id> [--json]
  Builds, once per run, the sample of its surname places.`,
  hints: `usage: indexing hints <case> [--kind given|patronymic|surname] [--json]
  Prints the dictionary and the names already read in the case (with --json: {"hints": text}).`,
  source: `usage: indexing source <case> <S…> [--json]
  Adds a source of the dictionary snapshots of the case to the bank; prints its local id (JSON).`,
  "run-report": `usage: indexing run-report <case> <run id> [--json]
  Prints what the bank says about the run: counts, sample, error rate (YAML; with --json, JSON).`,
  households: `usage: indexing households <case> [--json]
  Gives a household to the persons of an old bank that has none.`,
  compact: `usage: indexing compact <case> <run id> <file> [--json]
  Reads a scan from the compact notation and ingests it; prints {summary, result} (JSON).`,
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

function runIdOf(value: string | undefined): number {
  const id = Number(requireArg(value, "run id"));
  if (!Number.isInteger(id) || id < 1)
    throw new Error(`run id must be a whole number: ${String(value)}`);
  return id;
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
  const seed = location.key;
  // The base dictionary: the snapshots of Predok kept in the case folder (`imennyk dictionary pull`).
  const base = (): ReturnType<typeof loadBase> => loadBase(caseSnapshotStore(location.dir));
  switch (command) {
    case "init":
      db.prepare("insert or ignore into meta (key, value) values ('sample_seed', ?)").run(seed);
      print(`case database ready: ${location.bank}\n`, { bank: location.bank });
      return 0;
    case "scans": {
      const added = addScans(db, readJson(requireArg(arg, "scans.json")));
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
      return 0;
    }
    case "sample": {
      const stored = selectRows(
        db,
        z.object({ value: z.string() }),
        "select value from meta where key = 'sample_seed'",
      )[0];
      const ids = buildSample(db, stored?.value ?? seed, runIdOf(arg));
      print(`sample: ${String(ids.length)} places\n`, { places: ids.length });
      return 0;
    }
    case "compact": {
      const runId = Number(requireArg(arg, "run id"));
      const file = requireArg(positionals[3], "compact file");
      // Counters continue from the last serial numbers this run has written.
      const counter = (gender: string): number =>
        selectRows(
          db,
          z.object({ n: z.number() }),
          `select coalesce(max(cast(a.value as integer)), 0) as n from attribute a
             join person p on p.id = a.person_id
            where a.type = 'serial' and p.run_id = ? and p.gender = ?`,
          [runId, gender],
        )[0]?.n ?? 0;
      const { reading, summary } = compactToReading(readFileSync(file, "utf8"), {
        start: { m: counter("male"), f: counter("female") },
        // A scan marked up by the model: the rows of the persons go onto its lines.
        markup: (scan) => modelLines(db, scan),
      });
      const result = ingestReading(db, runId, reading, { base: base() });
      io.stdout(`${JSON.stringify({ summary, result })}\n`);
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
