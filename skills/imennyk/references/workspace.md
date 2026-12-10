# The workspace and the indexing author

Imennyk is run from a **workspace** — a folder with `imennyk.yaml` ([sample](../assets/workspace.sample.yaml)). It gathers in one place everything the person's cases need: the author of contributions, the bank folder and the raw scan folder. It works the same without Predok, without sign-in and without network.

## What is in it
- `imennyk.yaml` — `version: 1`, `contributor.credit` (the author's credit), `cases` (the cases folder, default `cases/`), `raw` (the raw scan folder, default `raw/`, outside git), optionally `predok.mcp` (Predok's MCP address). Paths are relative to the workspace, absolute or from `~/`. An unknown field is an error: this way no token gets into the config.
- `<cases>/<key>/bank.sqlite` — the case's bank (the first command on a case renames an old `case.sqlite` to `bank.sqlite`); next to it `dictionaries/` (Predok dictionary snapshots, if taken — [dictionaries.md](dictionaries.md)) and `.index/` (search — [search.md](search.md)).
- `<raw>/<key>/` — the case's full-size scans; Gortach and markup take them from here. They are not committed. When the case folder has `scans.yaml`, scans are taken from the person's folder it names ([local-scans.md](local-scans.md)).
- There are no tokens or passwords in the workspace: the Predok sign-in lives in `~/.config/imennyk/` ([predok-login.md](predok-login.md)).

**Case key** — `<archive>-<call-number>` (letters, digits, `-`, `_`, `.`), e.g. `ДАЖО-1-74-406`. The `<case>` argument of all commands is a key or a path to a case folder (`./ДАЖО-1-74-406`): a path when such a folder exists, when the argument contains `/`, or when there is no workspace.

## How it is found
`--workspace <dir>`, then `$IMENNYK_WORKSPACE`, then the nearest folder upward with `imennyk.yaml`. A named folder without the file is an error.

## Commands
`node <skill>/scripts/workspace.mjs <command>`; all have `--help` and `--json`, exit codes 0, 1 (error), 2 (wrong arguments).

| Command | What |
|---|---|
| `workspace.mjs init [dir] [--credit …]` | create a workspace: `imennyk.yaml`, the cases and raw scan folders, a line in `.gitignore`; does not overwrite an existing `imennyk.yaml`. Without `--credit` the credit is carried over from `operator.yaml` verbatim (the file itself stays) |
| `workspace.mjs show` | folders, author, Predok address and cases (bank present? how many raw files?) |
| `workspace.mjs case <key> [--create]` | paths of the bank, the case folder and the raw scan folder (and the person's `scans:` folder when there is `scans.yaml`); `--create` creates the folders |
| `workspace.mjs key <archive> <call-number>` | the case key: spaces and slashes become hyphens |

No workspace — offer the person to create one (`workspace.mjs init`), but a case given by path works without it: `bank.sqlite` and `raw/` inside the case folder.

## Who indexes
Every run records the author — whoever runs Imennyk. In a workspace this is `contributor.credit` from `imennyk.yaml`; without one, the person's local file (`$IMENNYK_OPERATOR`, or `$XDG_CONFIG_HOME/imennyk/operator.yaml`, or `~/.config/imennyk/operator.yaml`; sample — [operator.sample.yaml](../assets/operator.sample.yaml)).
1. `node <skill>/scripts/indexing.mjs operator` prints the author; exit code 3 — not set up yet.
2. Not set up — **ask the person** how to credit them: a name and, optionally, a link or email. Do not invent it or take it from git or an account.
3. Write the answer as one line of Markdown: `node <skill>/scripts/indexing.mjs operator --set "[Name Surname](mailto:email)"` (or just a name, or `[Name](https://…)`). In a workspace the credit goes into `imennyk.yaml`.

`indexing.mjs run-start` and `familysearch-tree.mjs ingest` refuse without an author with this same explanation.
