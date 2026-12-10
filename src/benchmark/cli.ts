// Thin command line over the benchmark library: wires the process to runBenchmark (command.ts).
import { runBenchmark } from "./command.ts";

process.exitCode = runBenchmark(process.argv.slice(2), {
  cwd: process.cwd(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => new Date().toISOString(),
});
