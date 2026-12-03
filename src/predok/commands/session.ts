// `imennyk login | logout | status`: the login to Predok and what is kept of it on this machine.
import { UsageError, type CommandContext, type CommandSpec, loginMcp } from "../io.ts";
import { accessFresh } from "../credentials.ts";
import { discover } from "../discovery.ts";
import { login } from "../login.ts";
import { revokeRefreshToken } from "../oauth.ts";

const LOGIN_HELP = `usage: imennyk login [--mcp URL] [--no-browser] [--json]
Opens the Predok login page in the browser and waits for it on 127.0.0.1. With --no-browser the
address is only printed (to stderr): open it on this computer. The token is written to
$XDG_CONFIG_HOME/imennyk/predok.json (by default ~/.config/imennyk/), mode 0600.`;

const LOGOUT_HELP = `usage: imennyk logout [--json]
Revokes the grant on the server when Predok has an address for that (RFC 7009), then removes the
credentials file in any case. When the grant cannot be revoked (no address, no network, an
error), it says so: the grant then stays valid on the server until its refresh token expires.
Exit code 0 either way, since the login on this machine is gone.`;

const STATUS_HELP = `usage: imennyk status [--json]
Says whether there is a login, for which MCP address, and until when the access token is valid.
Does not go to the network and does not know the account name.`;

async function login_(context: CommandContext): Promise<number> {
  const { io, out, values, store } = context;
  const mcp = loginMcp(values, io);
  if (!URL.canParse(mcp)) throw new UsageError(`not an address: ${mcp}`);
  const browser = values["no-browser"] !== true;
  const done = await login(mcp, {
    fetch: io.fetch,
    store,
    startLoopback: io.startLoopback,
    openBrowser: async (url) => {
      out.note(`Open in the browser: ${url}`);
      if (browser) await io.openBrowser(url);
    },
    randomBytes: io.randomBytes,
    now: io.now,
  });
  out.say(`Logged in. The token is saved in ${done.location}`);
  out.result({
    logged_in: true,
    mcp: done.mcp,
    access_expires_at: done.accessExpiresAt,
    credentials: done.location,
  });
  return 0;
}

/** Asks the server to revoke the grant; the reason it could not is returned, never thrown. */
async function revoke(context: CommandContext): Promise<{ revoked: boolean; why?: string }> {
  const stored = await context.store.read();
  if (stored.kind !== "ok") return { revoked: false };
  const { credentials } = stored;
  try {
    const endpoints = await discover(credentials.mcp, context.io.fetch);
    if (endpoints.revocationEndpoint === undefined) {
      return { revoked: false, why: "Predok has no revocation address" };
    }
    await revokeRefreshToken(
      context.io.fetch,
      endpoints.revocationEndpoint,
      credentials.refresh_token,
      credentials.client_id,
    );
    return { revoked: true };
  } catch (error) {
    return {
      revoked: false,
      why: error instanceof Error ? error.message : "could not reach Predok",
    };
  }
}

async function logout(context: CommandContext): Promise<number> {
  const { out, store } = context;
  const { removed, revoked, why } = await store.withLock(async () => {
    const result = await revoke(context);
    return { ...result, removed: await store.remove() };
  });
  if (!removed) {
    out.say(`There was no login: ${store.location} does not exist.`);
  } else if (revoked) {
    out.say(
      `Login forgotten: ${store.location} removed, the grant on the server of Predok revoked.`,
    );
  } else {
    out.say(
      `Login forgotten: ${store.location} removed. ` +
        (why === undefined ? "" : `The grant on the server is not revoked (${why}). `) +
        "The grant on the server stays valid until the refresh token expires (now up to 30 days from the last refresh).",
    );
  }
  out.result({
    logged_out: true,
    removed,
    revoked,
    ...(why === undefined ? {} : { revoke_failed: why }),
    credentials: store.location,
  });
  return 0;
}

async function status(context: CommandContext): Promise<number> {
  const { io, out, store } = context;
  const stored = await store.read();
  if (stored.kind === "ok") {
    const { mcp, access_expires_at: expires } = stored.credentials;
    const fresh = accessFresh(stored.credentials, io.now(), 0);
    out.say(
      `Logged in to ${mcp}. The access token ${fresh ? `is valid until ${expires}` : "has expired"}` +
        ` (it refreshes itself on the next call).`,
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
        ? `The file ${store.location} is damaged: log in again: \`imennyk login\``
        : "Not logged in to Predok: `imennyk login`",
    );
    out.result({
      logged_in: false,
      invalid: stored.kind === "invalid",
      credentials: store.location,
    });
  }
  return 0;
}

export const loginCommand: CommandSpec = {
  help: LOGIN_HELP,
  options: ["mcp", "no-browser"],
  args: { min: 0, max: 0 },
  run: login_,
};
export const logoutCommand: CommandSpec = {
  help: LOGOUT_HELP,
  options: [],
  args: { min: 0, max: 0 },
  run: logout,
};
export const statusCommand: CommandSpec = {
  help: STATUS_HELP,
  options: [],
  args: { min: 0, max: 0 },
  run: status,
};
