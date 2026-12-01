// What a command of the `imennyk` command line shares: the ports it gets from outside the process
// (output, environment, network, terminal, clock), the parsed arguments, the output rules, and the
// shape of a command. Every command is one entry in the table of command.ts.
import { parseArgs } from "node:util";
import type { Workspace } from "../workspace/locate.ts";
import { type CredentialStore } from "./credentials.ts";
import { DEFAULT_MCP_URL } from "./discovery.ts";
import { createPredokClient, type PredokClient } from "./client.ts";
import type { Fetch } from "./http.ts";
import type { StartLoopback } from "./loopback.ts";
import type { RandomBytes } from "./pkce.ts";

export interface CommandIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  /** The folder the command runs in; relative paths of the arguments are from here. */
  readonly cwd: string;
  /** `predok.mcp` of the workspace the command runs in, if any. */
  readonly workspaceMcp: () => string | undefined;
  /** The workspace (`--workspace`, `IMENNYK_WORKSPACE`, or a folder above), if there is one. */
  readonly workspace: (explicit?: string) => Workspace | undefined;
  readonly fetch: Fetch;
  readonly startLoopback: StartLoopback;
  /** Opens the authorization address in a browser (not called with --no-browser). */
  readonly openBrowser: (url: string) => void | Promise<void>;
  readonly randomBytes: RandomBytes;
  readonly now: () => Date;
  /** Whether a person can answer a question now (a terminal on input and on stderr). */
  readonly interactive: boolean;
  /** Asks a person a question and returns the answer line; only called when `interactive`. */
  readonly ask: (question: string) => Promise<string>;
  /** Pauses; a test passes one that does not wait. 3 s of real time by default. */
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Wrong arguments: exit code 2. */
export class UsageError extends Error {}

export interface Output {
  readonly json: boolean;
  /** A line for a person: stdout normally, stderr with --json. */
  say(line: string): void;
  /** A line that always goes to stderr (prompts, the authorization address). */
  note(line: string): void;
  result(value: Record<string, unknown>): void;
}

export function output(json: boolean, io: CommandIo): Output {
  return {
    json,
    say: (line) => {
      (json ? io.stderr : io.stdout)(`${line}\n`);
    },
    note: (line) => {
      io.stderr(`${line}\n`);
    },
    result: (value) => {
      if (json) io.stdout(`${JSON.stringify(value)}\n`);
    },
  };
}

/** Every option any command takes; a command lists the ones it allows. */
const OPTIONS = {
  help: { type: "boolean", short: "h" },
  json: { type: "boolean" },
  mcp: { type: "string" },
  workspace: { type: "string" },
  "no-browser": { type: "boolean" },
  out: { type: "string" },
  force: { type: "boolean" },
  offline: { type: "boolean" },
  "allow-weak-sample": { type: "boolean" },
  "accept-terms": { type: "string" },
  lang: { type: "string" },
  days: { type: "boolean" },
  kind: { type: "string" },
} as const;

export type OptionName = keyof typeof OPTIONS;

export function parseArguments(argv: readonly string[]) {
  try {
    return parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: OPTIONS });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
}

export type Values = ReturnType<typeof parseArguments>["values"];

export interface CommandContext {
  readonly io: CommandIo;
  readonly out: Output;
  readonly values: Values;
  /** The positional arguments after the command name. */
  readonly args: readonly string[];
  readonly store: CredentialStore;
  /** The client of Predok for this command line (made once). */
  client(): PredokClient;
}

export interface CommandSpec {
  readonly help: string;
  /** The options besides `--help` and `--json` the command takes. */
  readonly options: readonly OptionName[];
  /** How many positional arguments: at least `min`, at most `max`. */
  readonly args: { readonly min: number; readonly max: number };
  run(context: CommandContext): Promise<number>;
}

/** The MCP address the person asked for, without the default: flag, workspace, environment. */
export function requestedMcp(values: Values, io: CommandIo): string | undefined {
  const env = io.env.IMENNYK_PREDOK_MCP;
  return values.mcp ?? io.workspaceMcp() ?? (env !== undefined && env !== "" ? env : undefined);
}

/** The MCP address to log in to: the one asked for, or the default. */
export function loginMcp(values: Values, io: CommandIo): string {
  return requestedMcp(values, io) ?? DEFAULT_MCP_URL;
}

export function makeClient(values: Values, io: CommandIo, store: CredentialStore): PredokClient {
  const mcp = requestedMcp(values, io);
  return createPredokClient({
    fetch: io.fetch,
    store,
    now: io.now,
    sleep: io.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
    ...(mcp === undefined ? {} : { mcp }),
  });
}
