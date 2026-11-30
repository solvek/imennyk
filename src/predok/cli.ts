// Thin command line over the Predok client: `imennyk login | logout | status`. Parses arguments,
// opens the browser, prints. With --json one JSON object goes to stdout and the human text to
// stderr; exit codes follow docs/changes/contracts/predok-api.md, section 5.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { parseArgs } from "node:util";
import { accessFresh, credentialsPath } from "./credentials.ts";
import { DEFAULT_MCP_URL } from "./discovery.ts";
import { PredokError } from "./errors.ts";
import { fileCredentialStore } from "./file-store.ts";
import { login } from "./login.ts";
import { startLoopback } from "./loopback.ts";
import { localWorkspace } from "../workspace/local.ts";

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

function output(json: boolean): Output {
  return {
    json,
    say: (line) => {
      (json ? process.stderr : process.stdout).write(`${line}\n`);
    },
    note: (line) => {
      process.stderr.write(`${line}\n`);
    },
    result: (value) => {
      if (json) process.stdout.write(`${JSON.stringify(value)}\n`);
    },
  };
}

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

async function main(argv: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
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
      process.stdout.write(`${USAGE}\n`);
      return 0;
    }
    throw new UsageError("no command");
  }
  const help = HELP[command];
  if (help === undefined) throw new UsageError(`unknown command: ${command}`);
  if (values.help === true) {
    process.stdout.write(`${help}\n`);
    return 0;
  }
  if (rest.length > 0) throw new UsageError(`unexpected argument: ${rest.join(" ")}`);
  if (command !== "login" && (values.mcp !== undefined || values["no-browser"] !== undefined)) {
    throw new UsageError(`${command} takes only --json`);
  }
  const out = output(values.json === true);
  const store = fileCredentialStore(credentialsPath(process.env, homedir()));

  if (command === "login") {
    const envMcp = process.env.IMENNYK_PREDOK_MCP;
    const mcp =
      values.mcp ??
      localWorkspace()?.config.predok?.mcp ??
      (envMcp !== undefined && envMcp !== "" ? envMcp : DEFAULT_MCP_URL);
    if (!URL.canParse(mcp)) throw new UsageError(`not an address: ${mcp}`);
    const browser = values["no-browser"] !== true;
    const done = await login(mcp, {
      fetch: (input, init) => fetch(input, init),
      store,
      startLoopback,
      openBrowser: (url) => {
        out.note(`Відкрийте в браузері: ${url}`);
        if (browser) openInBrowser(url);
      },
      randomBytes: (size) => randomBytes(size),
      now: () => new Date(),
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
    const fresh = accessFresh(stored.credentials, new Date(), 0);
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

const json = process.argv.includes("--json");
main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    if (error instanceof UsageError) {
      process.stderr.write(`${error.message}\n${USAGE}\n`);
      if (json)
        process.stdout.write(`${JSON.stringify({ error: "usage", message: error.message })}\n`);
      process.exitCode = 2;
      return;
    }
    const known =
      error instanceof PredokError
        ? error
        : new PredokError("failed", error instanceof Error ? error.message : "невідома помилка");
    process.stderr.write(`${known.message}\n`);
    if (json) {
      process.stdout.write(
        `${JSON.stringify({ error: known.code, message: known.message, ...known.details })}\n`,
      );
    }
    process.exitCode = known.exitCode;
  },
);
