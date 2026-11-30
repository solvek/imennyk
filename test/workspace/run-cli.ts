// Runs a command line of src/ in a child process, in a folder of its own and with an environment
// of its own (no real home, no real operator file).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const TSX = fileURLToPath(new URL("../../node_modules/tsx/dist/esm/index.mjs", import.meta.url));

export interface CliResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs `src/<script>` with `args` in `cwd`; `env` is the whole environment besides PATH. */
export function runCli(
  script: string,
  args: readonly string[],
  cwd: string,
  env: Readonly<Record<string, string>>,
): CliResult {
  const file = fileURLToPath(new URL(`../../src/${script}`, import.meta.url));
  const result = spawnSync(process.execPath, ["--import", TSX, file, ...args], {
    cwd,
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", ...env },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
