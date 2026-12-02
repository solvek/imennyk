// A person's machine for the tests of the commands: a home, a configuration folder, a workspace,
// the fake Predok, and a way to run one command line in the test process.
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runImennyk } from "../../src/predok/command.ts";
import { startLoopback } from "../../src/predok/loopback.ts";
import { loadWorkspace } from "../../src/workspace/fs.ts";
import { findWorkspaceRoot } from "../../src/workspace/locate.ts";
import { fakeBrowser, type FakePredok, startFakePredok } from "./fake-predok.ts";
import { counterBytes, loginTo, T0 } from "./helpers.ts";
import { fileCredentialStore } from "../../src/predok/file-store.ts";

export interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

export interface Machine {
  readonly predok: FakePredok;
  readonly home: string;
  readonly config: string;
  readonly workspace: string;
  /** The questions the command asked a person. */
  readonly asked: string[];
  /** What the person answers; empty means there is no terminal. */
  answers: string[];
  login(): Promise<void>;
  run(args: string[], options?: { envMcp?: string; unreachable?: boolean }): Promise<Run>;
  close(): Promise<void>;
}

export async function startMachine(): Promise<Machine> {
  const predok = await startFakePredok();
  const home = mkdtempSync(join(tmpdir(), "imennyk-machine-"));
  const config = join(home, "config");
  const workspace = join(home, "workspace");
  mkdirSync(workspace);
  writeFileSync(
    join(workspace, "imennyk.yaml"),
    "version: 1\ncontributor:\n  credit: '[Олена Вигадана](mailto:olena@example.org)'\n",
  );
  mkdirSync(join(workspace, "cases"));
  const asked: string[] = [];
  const machine: Machine = {
    predok,
    home,
    config,
    workspace,
    asked,
    answers: [],
    async login() {
      await loginTo(predok, fileCredentialStore(join(config, "imennyk", "predok.json")));
    },
    async run(args, options = {}) {
      let stdout = "";
      let stderr = "";
      const code = await runImennyk(args, {
        stdout: (text) => {
          stdout += text;
        },
        stderr: (text) => {
          stderr += text;
        },
        env: {
          HOME: home,
          XDG_CONFIG_HOME: config,
          IMENNYK_PREDOK_MCP: options.envMcp ?? predok.mcp,
        },
        home,
        cwd: workspace,
        interactive: machine.answers.length > 0,
        ask: (question) => {
          asked.push(question);
          return Promise.resolve(machine.answers.shift() ?? "");
        },
        workspace: (explicit) => {
          const root = findWorkspaceRoot({
            start: workspace,
            env: {},
            explicit,
            exists: existsSync,
          });
          return root === undefined ? undefined : loadWorkspace(root, home);
        },
        workspaceMcp: () => undefined,
        fetch: (input, init) =>
          options.unreachable === true
            ? Promise.reject(new TypeError("fetch failed"))
            : fetch(input, init),
        startLoopback,
        openBrowser: fakeBrowser,
        randomBytes: counterBytes(),
        now: () => T0,
        sleep: () => Promise.resolve(),
      });
      return { code, stdout, stderr };
    },
    close: () => predok.close(),
  };
  return machine;
}

/** The one JSON object of a --json run. */
export function jsonOf(output: string): Record<string, unknown> {
  const lines = output.trim().split("\n");
  if (lines.length !== 1) throw new Error(`expected one line of JSON, got: ${output}`);
  const value: unknown = JSON.parse(lines[0] ?? "");
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("not an object");
  }
  return Object.fromEntries(Object.entries(value));
}
