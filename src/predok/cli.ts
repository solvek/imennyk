// Thin command line over the Predok client: `imennyk login | logout | status`. It only passes the
// process (arguments, output, environment, browser) to runImennyk in command.ts.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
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

runImennyk(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  env: process.env,
  home: homedir(),
  workspaceMcp: () => localWorkspace()?.config.predok?.mcp,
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
