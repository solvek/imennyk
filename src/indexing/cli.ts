// Thin command line over the indexing library: wires the process to runIndexing (command.ts).
import { execFileSync } from "node:child_process";
import { processPlace } from "../workspace/local.ts";
import { runIndexing } from "./command.ts";

function procedureSha(): string | undefined {
  try {
    // The procedure is in this repository, whatever folder the tool runs in: src/indexing/ or the
    // built skills/imennyk/scripts/. `:/` makes the path relative to the top of the repository.
    // Outside git (a copy of the skill made by an installer) there is no version.
    const sha = execFileSync(
      "git",
      ["log", "-1", "--format=%H", "--", ":/skills/imennyk/references/workflow.md"],
      { encoding: "utf8", cwd: import.meta.dirname, stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    return sha === "" ? undefined : sha;
  } catch {
    return undefined;
  }
}

process.exitCode = runIndexing(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => new Date().toISOString(),
  procedureSha,
});
