// pnpm familysearch:tree <command> <case> …   (a case folder, or the key of a case of the workspace)
//   fetch  --root ID [--root ID …] [--allow ID …]   ancestors of the roots → raw/tree-<ID>.json
//   ingest --model M                                 every raw/tree-*.json not yet read → case.sqlite
// Loading the case into a database is the job of that database's own tools (Grapa: `familysearch:tree enter`).
// Thin: parses arguments, reads and writes files, prints. The logic is in the modules beside.
import { parseArgs } from "node:util";
import { z } from "zod";
import { requireOperator } from "../../credits/local.ts";
import { openCaseDb, selectRows } from "../../indexing/db.ts";
import { startRun } from "../../indexing/run.ts";
import { withFamilySearch } from "./browser.ts";
import { crawlTrees } from "./crawl.ts";
import { ingestTree } from "./ingest.ts";
import { treeBundleSchema } from "./model.ts";
import { folderRawStore } from "../../workspace/fs.ts";
import { localCase, localWorkspace } from "../../workspace/local.ts";

const USAGE = `usage: pnpm familysearch:tree <fetch|ingest> <case> [--workspace DIR] [options]
  fetch  --root ID [--root ID …] [--allow ID …]
  ingest --model M`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    root: { type: "string", multiple: true, default: [] },
    allow: { type: "string", multiple: true, default: [] },
    model: { type: "string" },
    workspace: { type: "string" },
  },
});
const [command, caseDir] = positionals;
if (command === undefined || caseDir === undefined) {
  console.error(USAGE);
  process.exit(2);
}
const workspace = localWorkspace(values.workspace);
const location = localCase(caseDir, workspace);
const raw = folderRawStore(location.raw);

switch (command) {
  case "fetch": {
    const [first] = values.root;
    if (first === undefined) throw new Error("--root is required");
    const now = new Date();
    const bundles = await withFamilySearch(first, (fetcher) =>
      crawlTrees(fetcher, values.root, {
        referenceYear: now.getUTCFullYear(),
        fetchedAt: now.toISOString(),
        allow: new Set(values.allow),
      }),
    );
    for (const bundle of bundles) {
      raw.write(`tree-${bundle.root}.json`, JSON.stringify(bundle, null, 1));
      const reasons = Object.groupBy(bundle.excluded, (e) => e.reason);
      console.log(
        `${bundle.root}: ${String(bundle.persons.length)} persons, kept out: ` +
          `${String(reasons.living?.length ?? 0)} living, ${String(reasons.unknown?.length ?? 0)} unknown`,
      );
    }
    break;
  }
  case "ingest": {
    if (values.model === undefined) throw new Error("--model is required");
    const operator = requireOperator(workspace);
    const db = openCaseDb(location.bank);
    db.prepare(
      "insert or ignore into meta (key, value) values ('kind', 'familysearch-tree')",
    ).run();
    const done = new Set(
      selectRows(
        db,
        z.object({ note: z.string() }),
        "select note from run where note is not null",
      ).map((r) => r.note),
    );
    const files = raw.list().filter((f) => /^tree-.+\.json$/.test(f));
    for (const file of files) {
      const bundle = treeBundleSchema.parse(JSON.parse(new TextDecoder().decode(raw.read(file))));
      const note = `FamilySearch tree of ${bundle.root}, fetched ${bundle.fetchedAt}`;
      if (done.has(note)) {
        console.log(`${file}: already read`);
        continue;
      }
      const run = startRun(db, {
        startedAt: new Date().toISOString(),
        model: values.model,
        operator,
        note,
      });
      console.log(`${file}: run ${String(run)} ${JSON.stringify(ingestTree(db, run, bundle))}`);
    }
    break;
  }
  default:
    console.error(USAGE);
    process.exit(2);
}
