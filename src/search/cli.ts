// Thin command line over the search index library: wires the process to runSearch (command.ts).
import { performance } from "node:perf_hooks";
import { processPlace } from "../workspace/local.ts";
import { runSearch } from "./command.ts";

process.exitCode = runSearch(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => performance.now(),
});
