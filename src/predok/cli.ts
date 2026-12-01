// Thin command line over the Predok client: `imennyk <command>`. It only passes the
// process (arguments, output, environment, browser) to runImennyk in command.ts.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { createInterface } from "node:readline/promises";
import { localWorkspace } from "../workspace/local.ts";
import { runImennyk } from "./command.ts";
import { startLoopback } from "./loopback.ts";

/** Opens a URL in the default browser; a failure is ignored, since the address is printed too. */
function openInBrowser(url: string): void {
  const [command, args]: [string, string[]] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
        : ["xdg-open", [url]];
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.on("error", () => undefined);
    child.unref();
  } catch {
    // The address is already printed.
  }
}

/** Asks one question on the terminal; the question goes to stderr so that stdout stays clean. */
async function ask(question: string): Promise<string> {
  const lines = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return await lines.question(question);
  } finally {
    lines.close();
  }
}

runImennyk(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
  home: homedir(),
  cwd: process.cwd(),
  workspaceMcp: () => localWorkspace()?.config.predok?.mcp,
  workspace: (explicit) => localWorkspace(explicit),
  interactive: process.stdin.isTTY && process.stderr.isTTY,
  ask,
  fetch: (input, init) => fetch(input, init),
  startLoopback,
  openBrowser: openInBrowser,
  randomBytes: (size) => randomBytes(size),
  now: () => new Date(),
}).then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    process.exitCode = 1;
  },
);
