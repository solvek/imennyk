// The arguments of the command `gortach` as a function, so tests read them in their own process.
// Exit codes: 0 help printed (or the server stopped), 2 wrong arguments.
import { parseArgs } from "node:util";

export const DEFAULT_PORT = 8090;

export const GORTACH_HELP = `usage: gortach [--root DIR] [--workspace DIR] [--port N] [--ssh USER@HOST]
  A local web application to look through the banks of the cases: scans with their markup,
  people, events (households and records), ties, places, search over all cases, and the review
  of doubts with the error rate of a run. It listens on 127.0.0.1 only and has no sign-in; from another
  machine reach it through an SSH tunnel (the command is printed on start).
  --root DIR        a folder whose sub-folders are cases (bank.sqlite and raw/ in each)
  --workspace DIR   the workspace (imennyk.yaml) when there is no --root; default: the one the
                    command runs in, else the current folder as --root
  --port N          the port, 0–65535 (default ${String(DEFAULT_PORT)}; 0 picks a free one)
  --ssh USER@HOST   the address for the tunnel command (default: this user and machine)
  --help            this text
  Opening a case applies new migrations to its bank. Search keeps an index beside each bank
  (<case folder>/.index/) and builds it again when the bank has changed.
  Exit codes: 0 help, 2 wrong arguments.`;

export type GortachArgs =
  | { readonly kind: "help" }
  | { readonly kind: "error"; readonly message: string }
  | {
      readonly kind: "run";
      readonly root: string | undefined;
      readonly workspace: string | undefined;
      readonly port: number;
      readonly ssh: string | undefined;
    };

export function parseGortachArgs(argv: readonly string[]): GortachArgs {
  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        root: { type: "string" },
        workspace: { type: "string" },
        port: { type: "string" },
        ssh: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: false,
    }));
  } catch (error) {
    return { kind: "error", message: error instanceof Error ? error.message : String(error) };
  }
  if (values.help === true) return { kind: "help" };
  const portText = values.port ?? String(DEFAULT_PORT);
  const port = /^\d+$/.test(portText) ? Number(portText) : Number.NaN;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return { kind: "error", message: `--port must be an integer from 0 to 65535, got ${portText}` };
  }
  return { kind: "run", root: values.root, workspace: values.workspace, port, ssh: values.ssh };
}
