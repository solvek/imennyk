// Thin command line over the workspace library: wires the process to runWorkspace (command.ts).
import { runWorkspace } from "./command.ts";
import { processPlace } from "./local.ts";

process.exitCode = runWorkspace(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
});
