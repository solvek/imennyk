// The commands of `familysearch-tree` as a function: arguments in, an exit code out. The output,
// the clock and the place are passed in, so tests run it in their own process.
// Loading the case into a database is the job of that database's own tools.
// Exit codes: 0 done, 1 error, 2 wrong arguments. With --json one JSON object goes to stdout.
import { parseArgs } from "node:util";
import { z } from "zod";
import { requireOperator } from "../../credits/local.ts";
import { openCaseDb, selectRows } from "../../indexing/db.ts";
import { startRun } from "../../indexing/run.ts";
import { withFamilySearch } from "./browser.ts";
import { crawlTrees } from "./crawl.ts";
import { ingestTree } from "./ingest.ts";
import { treeBundleSchema } from "./model.ts";
import { caseRaw } from "../../workspace/fs.ts";
import { localCase, localWorkspace, type Place } from "../../workspace/local.ts";

const HELP: Readonly<Record<string, string>> = {
  "": `usage: familysearch-tree <command> <case> [--workspace DIR] [options]
  <case> is a case folder, or the key of a case of the workspace.
  fetch <case>    --root ID [--root ID …] [--allow ID …]: ancestors of the roots → raw/tree-<ID>.json
  ingest <case>   --model M: every raw/tree-*.json not yet read → bank.sqlite
  Every command takes --help and --json. Chrome of the host must be up for fetch
  (references/familysearch-scans.md). Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  fetch: `usage: familysearch-tree fetch <case> --root ID [--root ID …] [--allow ID …] [--workspace DIR] [--json]
  Fetches the ancestors of the roots from the logged-in Chrome of the host and writes
  raw/tree-<ID>.json. Living persons and persons of unknown state are kept out and counted.
  --allow names persons the owner has confirmed as dead.`,
  ingest: `usage: familysearch-tree ingest <case> --model M [--workspace DIR] [--json]
  Reads every raw/tree-*.json not yet read into the bank, one run each. Needs the operator
  (see \`indexing operator\`).`,
};

/** What the command needs from outside its process. */
export interface TreeIo extends Place {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The current time. */
  readonly now: () => Date;
}

class UsageError extends Error {}

async function main(argv: readonly string[], io: TreeIo): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        root: { type: "string", multiple: true, default: [] },
        allow: { type: "string", multiple: true, default: [] },
        model: { type: "string" },
        workspace: { type: "string" },
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, caseDir] = positionals;
  if (values.help === true) {
    io.stdout(`${HELP[command ?? ""] ?? HELP[""] ?? ""}\n`);
    return 0;
  }
  if (command !== "fetch" && command !== "ingest") {
    throw new UsageError(command === undefined ? "no command" : `unknown command: ${command}`);
  }
  if (caseDir === undefined) throw new UsageError(`${command} needs a case`);
  const json = values.json === true;
  const workspace = localWorkspace(values.workspace, io);
  const location = localCase(caseDir, workspace, io.cwd);
  const raw = caseRaw(location.dir, location.raw);
  if (command === "fetch") {
    const [first] = values.root;
    if (first === undefined) throw new UsageError("--root is required");
    const now = io.now();
    const bundles = await withFamilySearch(first, (fetcher) =>
      crawlTrees(fetcher, values.root, {
        referenceYear: now.getUTCFullYear(),
        fetchedAt: now.toISOString(),
        allow: new Set(values.allow),
      }),
    );
    const trees = bundles.map((bundle) => {
      raw.write(`tree-${bundle.root}.json`, JSON.stringify(bundle, null, 1));
      const reasons = Object.groupBy(bundle.excluded, (e) => e.reason);
      return {
        root: bundle.root,
        persons: bundle.persons.length,
        living: reasons.living?.length ?? 0,
        unknown: reasons.unknown?.length ?? 0,
      };
    });
    if (json) io.stdout(`${JSON.stringify({ trees })}\n`);
    else {
      for (const t of trees) {
        io.stdout(
          `${t.root}: ${String(t.persons)} persons, kept out: ` +
            `${String(t.living)} living, ${String(t.unknown)} unknown\n`,
        );
      }
    }
    return 0;
  }
  if (values.model === undefined) throw new UsageError("--model is required");
  const operator = requireOperator(workspace, io);
  const db = openCaseDb(location.bank);
  db.prepare("insert or ignore into meta (key, value) values ('kind', 'familysearch-tree')").run();
  const done = new Set(
    selectRows(
      db,
      z.object({ note: z.string() }),
      "select note from run where note is not null",
    ).map((r) => r.note),
  );
  const files = raw.list().filter((f) => /^tree-.+\.json$/.test(f));
  const results: { file: string; run?: number; result?: unknown }[] = [];
  for (const file of files) {
    const bundle = treeBundleSchema.parse(JSON.parse(new TextDecoder().decode(raw.read(file))));
    const note = `FamilySearch tree of ${bundle.root}, fetched ${bundle.fetchedAt}`;
    if (done.has(note)) {
      results.push({ file });
      continue;
    }
    const run = startRun(db, {
      startedAt: io.now().toISOString(),
      model: values.model,
      operator,
      note,
    });
    results.push({ file, run, result: ingestTree(db, run, bundle) });
  }
  if (json) io.stdout(`${JSON.stringify({ files: results })}\n`);
  else {
    for (const r of results) {
      io.stdout(
        r.run === undefined
          ? `${r.file}: already read\n`
          : `${r.file}: run ${String(r.run)} ${JSON.stringify(r.result)}\n`,
      );
    }
  }
  return 0;
}

/** Runs one command line; never throws: a failure becomes a message and an exit code. */
export async function runTree(argv: readonly string[], io: TreeIo): Promise<number> {
  try {
    return await main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    io.stderr(`${message}\n`);
    if (usage) io.stderr(`${HELP[""] ?? ""}\n`);
    if (argv.includes("--json")) {
      io.stdout(`${JSON.stringify({ error: usage ? "usage" : "failed", message })}\n`);
    }
    return usage ? 2 : 1;
  }
}
