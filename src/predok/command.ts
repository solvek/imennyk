// The commands of `imennyk` as a function: arguments in, an exit code out. Everything outside the
// process (output, environment, network, terminal, loopback, browser, clock, randomness, the
// workspace) is passed in as CommandIo, so tests run it in their own process. With --json one JSON
// object goes to stdout and the human text to stderr; exit codes follow
// docs/changes/contracts/predok-api.md, section 5.
//
// A new command is one entry in COMMANDS: its help, the options and arguments it takes, and a
// function that gets a CommandContext and returns the exit code.
import { credentialsPath } from "./credentials.ts";
import { PredokError } from "./errors.ts";
import { fileCredentialStore } from "./file-store.ts";
import { DEFAULT_MCP_URL } from "./discovery.ts";
import { dictionaryCommand } from "./commands/dictionary.ts";
import { packCommand } from "./commands/pack.ts";
import { loginCommand, logoutCommand, statusCommand } from "./commands/session.ts";
import { submitCommand } from "./commands/submit.ts";
import { unitsCommand } from "./commands/units.ts";
import {
  type CommandContext,
  type CommandIo,
  type CommandSpec,
  makeClient,
  output,
  parseArguments,
  UsageError,
} from "./io.ts";

export type { CommandIo } from "./io.ts";

const COMMANDS: Readonly<Record<string, CommandSpec>> = {
  login: loginCommand,
  logout: logoutCommand,
  status: statusCommand,
  pack: packCommand,
  submit: submitCommand,
  units: unitsCommand,
  dictionary: dictionaryCommand,
};

const USAGE = `usage: imennyk <command> [options]
  login [--mcp URL] [--no-browser]   log in to Predok in the browser (OAuth with PKCE); the token
                                     goes to ~/.config/imennyk/predok.json (mode 0600)
  logout                             revoke the grant at Predok when it can, forget the login here
  status                             say whether there is a login, without going to the network
  pack <case>                        check a bank at home and build the package for Predok
  submit <package>                   send a package: the terms, the file, the confirmation
  units                              the state of units, the chart rows, your submissions
  dictionary pull <case> <place>     take the dictionary snapshots of a place of Predok for a case
  dictionary list <case>             the dictionary snapshots of a case
options for every command:
  --json        one JSON object on stdout, the human text on stderr
  -h, --help    this help
The MCP address is --mcp, else predok.mcp of the workspace (imennyk.yaml), else
$IMENNYK_PREDOK_MCP, else ${DEFAULT_MCP_URL}.
Exit codes: 0 done, 1 error, 2 wrong arguments, 3 login needed, 4 refused for units,
5 Predok did not accept the request.`;

async function main(argv: readonly string[], io: CommandIo): Promise<number> {
  const { positionals, values } = parseArguments(argv);
  const [command, ...rest] = positionals;
  if (command === undefined) {
    if (values.help === true) {
      io.stdout(`${USAGE}\n`);
      return 0;
    }
    throw new UsageError("no command");
  }
  const spec = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : undefined;
  if (spec === undefined) throw new UsageError(`unknown command: ${command}`);
  if (values.help === true) {
    io.stdout(`${spec.help}\n`);
    return 0;
  }
  if (rest.length < spec.args.min) throw new UsageError(`${command} needs more arguments`);
  if (rest.length > spec.args.max) {
    throw new UsageError(`unexpected argument: ${rest.slice(spec.args.max).join(" ")}`);
  }
  const allowed = new Set<string>(["help", "json", ...spec.options]);
  const stray = Object.keys(values).find((name) => !allowed.has(name));
  if (stray !== undefined) {
    throw new UsageError(
      spec.options.length === 0
        ? `${command} takes only --json`
        : `${command} does not take --${stray}`,
    );
  }
  const store = fileCredentialStore(credentialsPath(io.env, io.home));
  let client: ReturnType<typeof makeClient> | undefined;
  const context: CommandContext = {
    io,
    out: output(values.json === true, io),
    values,
    args: rest,
    store,
    client: () => (client ??= makeClient(values, io, store)),
  };
  return spec.run(context);
}

/** Runs one command line; never throws: failures become an exit code and a message. */
export async function runImennyk(argv: readonly string[], io: CommandIo): Promise<number> {
  const json = argv.includes("--json");
  try {
    return await main(argv, io);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`${error.message}\n${USAGE}\n`);
      if (json) io.stdout(`${JSON.stringify({ error: "usage", message: error.message })}\n`);
      return 2;
    }
    const known =
      error instanceof PredokError
        ? error
        : new PredokError("failed", error instanceof Error ? error.message : "невідома помилка");
    io.stderr(`${known.message}\n`);
    if (json) {
      io.stdout(
        `${JSON.stringify({ error: known.code, message: known.message, ...known.details })}\n`,
      );
    }
    return known.exitCode;
  }
}
