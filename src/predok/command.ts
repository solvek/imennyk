// The commands `imennyk login | logout | status` as a function: arguments in, an exit code out.
// Everything outside the process (output, environment, network, loopback, browser, clock,
// randomness, the workspace) is passed in, so tests run it in their own process. With --json one
// JSON object goes to stdout and the human text to stderr; exit codes follow
// docs/changes/contracts/predok-api.md, section 5.
import { parseArgs } from "node:util";
import { accessFresh, credentialsPath } from "./credentials.ts";
import { DEFAULT_MCP_URL } from "./discovery.ts";
import { PredokError } from "./errors.ts";
import { fileCredentialStore } from "./file-store.ts";
import type { Fetch } from "./http.ts";
import { login } from "./login.ts";
import type { StartLoopback } from "./loopback.ts";
import type { RandomBytes } from "./pkce.ts";

export interface CommandIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
  /** `predok.mcp` of the workspace the command runs in, if any. */
  readonly workspaceMcp: () => string | undefined;
  readonly fetch: Fetch;
  readonly startLoopback: StartLoopback;
  /** Opens the authorization address in a browser (not called with --no-browser). */
  readonly openBrowser: (url: string) => void | Promise<void>;
  readonly randomBytes: RandomBytes;
  readonly now: () => Date;
}

const USAGE = `usage: imennyk <command> [options]
  login [--mcp URL] [--no-browser]   log in to Predok in the browser (OAuth with PKCE); the token
                                     goes to ~/.config/imennyk/predok.json (mode 0600)
  logout                             forget the login on this machine (removes the file)
  status                             say whether there is a login, without going to the network
options for every command:
  --json        one JSON object on stdout, the human text on stderr
  -h, --help    this help
The MCP address is --mcp, else predok.mcp of the workspace (imennyk.yaml), else
$IMENNYK_PREDOK_MCP, else ${DEFAULT_MCP_URL}.
Exit codes: 0 done, 1 error, 2 wrong arguments, 3 login needed.`;

const HELP: Readonly<Record<string, string>> = {
  login: `usage: imennyk login [--mcp URL] [--no-browser] [--json]
Opens the Predok login page in the browser and waits for it on 127.0.0.1. With --no-browser the
address is only printed (to stderr): open it on this computer. The token is written to
$XDG_CONFIG_HOME/imennyk/predok.json (by default ~/.config/imennyk/), mode 0600.`,
  logout: `usage: imennyk logout [--json]
Removes the credentials file. Predok has no address to revoke the grant, so it stays valid on the
server until its refresh token expires.`,
  status: `usage: imennyk status [--json]
Says whether there is a login, for which MCP address, and until when the access token is valid.
Does not go to the network and does not know the account name.`,
};

class UsageError extends Error {}

interface Output {
  readonly json: boolean;
  /** A line for a person: stdout normally, stderr with --json. */
  say(line: string): void;
  /** A line that always goes to stderr (prompts, the authorization address). */
  note(line: string): void;
  result(value: Record<string, unknown>): void;
}

function output(json: boolean, io: CommandIo): Output {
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

async function main(argv: readonly string[], io: CommandIo): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
        mcp: { type: "string" },
        "no-browser": { type: "boolean" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, ...rest] = positionals;
  if (command === undefined) {
    if (values.help === true) {
      io.stdout(`${USAGE}\n`);
      return 0;
    }
    throw new UsageError("no command");
  }
  const help = HELP[command];
  if (help === undefined) throw new UsageError(`unknown command: ${command}`);
  if (values.help === true) {
    io.stdout(`${help}\n`);
    return 0;
  }
  if (rest.length > 0) throw new UsageError(`unexpected argument: ${rest.join(" ")}`);
  if (command !== "login" && (values.mcp !== undefined || values["no-browser"] !== undefined)) {
    throw new UsageError(`${command} takes only --json`);
  }
  const out = output(values.json === true, io);
  const store = fileCredentialStore(credentialsPath(io.env, io.home));

  if (command === "login") {
    const envMcp = io.env.IMENNYK_PREDOK_MCP;
    const mcp =
      values.mcp ??
      io.workspaceMcp() ??
      (envMcp !== undefined && envMcp !== "" ? envMcp : DEFAULT_MCP_URL);
    if (!URL.canParse(mcp)) throw new UsageError(`not an address: ${mcp}`);
    const browser = values["no-browser"] !== true;
    const done = await login(mcp, {
      fetch: io.fetch,
      store,
      startLoopback: io.startLoopback,
      openBrowser: async (url) => {
        out.note(`Відкрийте в браузері: ${url}`);
        if (browser) await io.openBrowser(url);
      },
      randomBytes: io.randomBytes,
      now: io.now,
    });
    out.say(`Вхід виконано. Токен збережено в ${done.location}`);
    out.result({
      logged_in: true,
      mcp: done.mcp,
      access_expires_at: done.accessExpiresAt,
      credentials: done.location,
    });
    return 0;
  }

  if (command === "logout") {
    const removed = await store.withLock(() => store.remove());
    out.say(
      removed
        ? `Вхід забуто: ${store.location} видалено. Дозвіл на сервері Предка діє до кінця строку ` +
            `refresh-токена — відкликати його з Іменника не можна.`
        : `Входу не було: ${store.location} немає.`,
    );
    out.result({ logged_out: true, removed, credentials: store.location });
    return 0;
  }

  const stored = await store.read();
  if (stored.kind === "ok") {
    const { mcp, access_expires_at: expires } = stored.credentials;
    const fresh = accessFresh(stored.credentials, io.now(), 0);
    out.say(
      `Вхід виконано для ${mcp}. Токен доступу ${fresh ? `дійсний до ${expires}` : "прострочений"}` +
        ` (оновиться сам за наступного звернення).`,
    );
    out.result({
      logged_in: true,
      mcp,
      access_expires_at: expires,
      access_valid: fresh,
      credentials: store.location,
    });
  } else {
    out.say(
      stored.kind === "invalid"
        ? `Файл ${store.location} пошкоджено: увійдіть знову: \`imennyk login\``
        : "Вхід у Предок не виконано: `imennyk login`",
    );
    out.result({
      logged_in: false,
      invalid: stored.kind === "invalid",
      credentials: store.location,
    });
  }
  return 0;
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
