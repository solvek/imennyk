// Thin command line over the FamilySearch tree library: wires the process to runTree (command.ts).
//   fetch  --root ID [--root ID …] [--allow ID …]   ancestors of the roots → raw/tree-<ID>.json
//   ingest --model M                                 every raw/tree-*.json not yet read → case.sqlite
import { processPlace } from "../../workspace/local.ts";
import { runTree } from "./command.ts";

process.exitCode = await runTree(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => new Date(),
});
