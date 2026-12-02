// Thin command line over the export library: wires the process to runExport (command.ts).
import { processPlace } from "../workspace/local.ts";
import { runExport } from "./command.ts";

process.exitCode = runExport(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
});
