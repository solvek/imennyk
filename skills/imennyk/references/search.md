# Searching cases

Local search for persons, places, events and transcription lines across the banks of the workspace. Works without sign-in and network. The index is the file `<case dir>/.index/search.sqlite` (FTS5): it is **always rebuilt from the bank** and is never the source of truth; the index folder excludes itself from git. Search does not migrate a v18 bank, it refuses.

## Commands
`node <skill>/scripts/search.mjs <build|status|find|remove> …`; all have `--help`, `--json` and `--workspace`; exit codes 0, 1, 2.

| Command | What |
|---|---|
| `search.mjs find <words…> [--case CASE]… [--kind person\|place\|event\|segment]… [--limit N] [--no-build]` | find records with all the words (each is a word prefix). Case, accents and Cyrillic vs Latin do not matter (`Ковальчук` = `Ковалчук` = `Kowalczuk`); the spelling as typed comes first. Without `--case` it searches all cases of the workspace and first rebuilds stale indexes; `--no-build` does not build them but names and excludes them |
| `search.mjs build [case…]` | rebuild the indexes of cases (without arguments, of all cases of the workspace that have a bank) |
| `search.mjs status [case…]` | each index: `fresh` (built from the bank as it is), `stale` (the bank changed or another version built the index), `missing` |
| `search.mjs remove [case…]` | delete the index folder; the bank stays |

After a write to the bank (reading, a correction in Gortach) the index becomes `stale`: `find` rebuilds it itself. Ranking across cases is approximate, and an exact word is not distinguished from a prefix.
