# Signing in to Predok

Predok is the platform that accepts finished banks (`references/submit.md`) and gives dictionaries for reading (`references/dictionaries.md`). Imennyk talks to it as an ordinary client of its MCP. **Sign-in is needed only for this**; everything else works without it ([offline.md](offline.md)).

## Commands
`node <skill>/scripts/imennyk.mjs <login|logout|status> [--json]`; exit codes: 0 done, 1 error, 2 wrong arguments, 3 sign-in needed, 4 refused over units, 5 Predok did not accept the request.

| Command | What |
|---|---|
| `imennyk.mjs status` | says whether there is a sign-in; does not go to the network |
| `imennyk.mjs login [--mcp URL] [--no-browser]` | opens a browser on a Predok page; **the person signs in there themselves**, the agent neither enters nor asks for the password. Without a browser it prints the address for the person |
| `imennyk.mjs logout` | revokes the grant on the server when it can, and deletes the token from this computer. If revoking failed, it says the grant stays valid until it expires |

## What lives where
- The token is in `~/.config/imennyk/predok.json` (mode 0600, or `$XDG_CONFIG_HOME/imennyk/`); not in the workspace, not in the repository, not in the bank. The agent does not read it or copy it anywhere.
- Predok's address: `--mcp`, then `predok.mcp` of the workspace, then `$IMENNYK_PREDOK_MCP`, then the default address.

## Rules
- Do not sign in for the person and do not ask them to give their password or token into the conversation: `login` does everything in their browser.
- A command that needs sign-in says so with code 3. Then offer `imennyk.mjs login` — or continue without Predok if the task allows.
- Relay the server's answers (refusal reasons, units) as they are; do not add your own guesses.
