# Predok dictionaries

Predok can give a case **dictionary snapshots** — surnames, places and the cases of a place that its database already uses. They go into the case folder and become a **base layer under the case dictionary**: `indexing.mjs hints` shows them, reading aligns surnames to Predok's forms, and `ingest` gives a read place Predok's id. The case dictionary (in the bank) is always stronger: a word of the case overrides a word of a snapshot.

**This is optional.** A case is indexed without any snapshot — with only the case dictionary, which reading itself fills ([workflow.md](workflow.md#checking-against-ddb-before-reading-звірка-з-ддб-перед-читанням)). Snapshots are needed only by someone who wants reading checked against Predok's database; they need sign-in ([predok-login.md](predok-login.md)) and network.

## Commands
`node <skill>/scripts/imennyk.mjs dictionary <pull|list> <case> …`; all have `--help` and `--json`.

| Command | What |
|---|---|
| `imennyk.mjs dictionary pull <case> <P…> [--kind …] [--force]` | take snapshots of surnames, places and cases for the parish or place `P…` (the id from the address of its page on Predok) into `<case dir>/dictionaries/` |
| `imennyk.mjs dictionary list <case>` | what is already in the case folder |
| `indexing.mjs source <case> <S…>` | add a Predok case from a snapshot to the bank (the source); prints the local id for the reading's `source` field |

## How it works
- A snapshot is checked against its checksum and size before writing; a mismatch is exit code 1, `reason: checksum`: the snapshot is not written.
- The same pair (case and snapshot kind) is not taken a second time on the same day: the command skips it if the version has not changed (`--force` forces it).
- Snapshots lie in the case folder, not shared: two cases of one parish each take their own snapshot.
- A place from reading gets Predok's id only on an unambiguous match of the name (and type, if read) with a snapshot place; places that were in the bank before `pull` are not matched.

## Several sessions on one case
When several sessions or threads index one case (one parish after another), take a parish's dictionary from Predok once (`dictionary pull`, or the Predok connector) and keep it where every session sees it: the case folder, or the project's shared folder (e.g. `<case>/dict/<parish>.md`). A session looks there first and asks Predok only when the file is missing; a reading subagent gets the file's path, not pasted text. This saves repeated Predok calls and units; the reader still sees the words it needs.

## Limits and refusals: do not work around them
- Predok limits how many new snapshots can be taken per day. When the limit is exhausted, `pull` ends with code **5** and `reason: dictionary_limit`. Do not remember or name the limit's numbers: read `message` and the answer's fields in `--json` and explain to the person in your own words what is exhausted. Do not repeat the command blindly and do not look for a way around (another sign-in, another address): work without snapshots — they are optional.
- Code 3 — sign-in needed ([predok-login.md](predok-login.md)); code 1 — error or checksum mismatch.
