# Submitting a bank to Predok, and units

How to pack an indexed case, submit it to Predok and see the state of units. Everything here needs sign-in ([predok-login.md](predok-login.md)); without it a case is indexed and reviewed as usual ([offline.md](offline.md)). All commands have `--help` and `--json` (one JSON object on stdout, text for the human on stderr).

## The main rule: numbers and rules come from the server, not the skill
This document names no bank versions, quality thresholds, size limits or units: they change on the server. The agent takes all of it from the answer of `pack`, `submit`, `units` or the server and relays it as is. The skill itself promises nothing about units for contributions: what the server said is the truth.

## State today (December 2026)
- Predok accepts banks only of the version it names itself, and for now that is **not** the version Imennyk keeps (the new bank version is v20: markup and the «перевірено людиною» mark). So **`pack` of a v20 bank refuses with exit code 5 and reason `version`** (`--json`: `error: rejected`, `reason: version`) — no need to wait or work around it.
- The agent tells the person plainly: "Predok does not accept this bank version yet; the package will be built once the server allows it. The bank itself is fine: it can be read, reviewed in Gortach and searched." Imennyk does not downgrade the bank version, and `pack` does not migrate it. Learn the current state from the answer of `pack` (`--json`: the field with allowed versions), not from this text.
- Once the server allows the bank version, this section on the state will go stale before the rest: rely on the commands' answers.

- **A case Predok already knows.** If the bank's case was taken from a dictionary snapshot (`indexing.mjs source <case> <S…>`), `pack` (and `submit`, when the package was made earlier) **warns**: pages already loaded into Predok are not accepted a second time — neither records read further nor new markup, and a contribution with no new scans is rejected by Predok as a duplicate. This is a warning, not a refusal (`--json`: `known_source`, `notices`). Imennyk does not know which pages exactly are already loaded — do not invent a list; relay the warning to the person as is. For a case entered with `source-add` there is no warning.

## Before packing
- Signed in to Predok (`imennyk.mjs status`).
- The bank has a source (a case with a repository): a case Predok knows is taken by `indexing.mjs source <case> <S…>` from a dictionary snapshot; a case Predok does not know yet is entered by the person with `indexing.mjs source-add <case> --repository … --callno … --title … --type … --period …` ([workflow.md](workflow.md#checking-against-ddb-before-reading-звірка-з-ддб-перед-читанням)); the agent writes no SQL.
- The bank is indexed, and the **error rate is measured**: the person checked the persons of the run in Gortach ([review.md](review.md)), and `run-report` shows the rate. Without a measurement `pack` will not pack. Checked persons must be no fewer than the server's acceptance minimum: **`pack` takes that number from Predok's answer** — not from memory. If `pack` says the measurement is too small, explain it to the person from its answer (with the numbers from the answer): the measurement grows as they check more persons in Gortach.
- A scan in the bank has a public `http(s)` address: the curator takes scans from it. A bank where a read scan lies only on the author's disk is not accepted.

## Packing
`node <skill>/scripts/imennyk.mjs pack <case>` — checks the bank the same way the server does and builds `<case key>.imennyk.zip` (containing `manifest.json` and the bank named `case.sqlite`, as Predok wants). `pack` only reads the bank: it does not migrate or change it.
- Text fields (lengths, control characters, addressing the reader) are checked only by the server, which may reject the bank with reason `content`. The server takes the measurement (checked persons and corrected among them) over all runs that left data — `pack` does the same and prints exactly this measurement; a run without data does not count, and the manifest describes the last run with data.
- `pack` takes allowed bank versions, the size limit and quality thresholds from Predok. No sign-in is needed for this (Predok gives the acceptance terms to everyone). Without network, when Predok did not answer, or with `--offline`, it checks the rest and **says what exactly was not checked** (lines `? not checked: …`, in `--json` — `unverified`) — do not treat such a package as checked.
- A mismatch is a refusal with a reason (`version`, `schema`, `quality`, `content`, `format`); fix the bank, not the package.
- Measurement smaller or worse than the threshold: the package is not built without `--allow-weak-sample`. This is not a way through acceptance: the server will reject such a bank. Only a person who understands this sets the flag; the agent does not offer it as a way out.
- Do not work around or "downgrade" the bank version: explain it to the person (see "State today") and stop.

## Submitting
`node <skill>/scripts/imennyk.mjs submit <batch>`.
- First the command **shows the text of the submission terms** and asks the person. **The agent does not answer `yes` for the person.** Without a terminal the command refuses until `--accept-terms <version>` is given; set this flag only after the person has read the terms text (the same command prints it) and said "yes", and the version in the flag must be current.
- The file goes straight to storage. The command prints what Predok answered; add nothing of your own about units.
- Exit codes: 0 submitted; 1 error; 2 wrong arguments; 3 sign-in needed; 4 refused over units; 5 Predok did not accept the request.

## Server refusals: do not repeat or work around
- **Code 4 (units).** Today none of these commands gives it in practice (`units` and `dictionary` are free), but the rule stays in case the server ever refuses: do not repeat or work around. Explain to the person in your own words what the server said: what is exhausted and when it renews, and give the link from the answer. Name no numbers or rules from memory.
- **Code 5.** Predok did not accept the request: submission disabled, file too large, terms changed, bank version not accepted, daily dictionary limit exhausted. Read `message` and `reason` in `--json`, explain to the person from the answer, and do not repeat blindly.
- **Code 3.** Sign-in needed — [predok-login.md](predok-login.md).

## Units
`node <skill>/scripts/imennyk.mjs units [--days]` — the state of units, when the limit renews, contributions, their states and the server's text next to a contribution: `Reason:` — the reason for rejection, return or withdrawal, `Note:` — a note on another contribution (for an accepted one the server writes there which scans were skipped as already loaded; this is not a reason or a refusal) (`--days` — 30 more days). Free, and works when the limit is exhausted. Text about units is the server's words. Crediting units for banks is turned on by the server with a separate switch: the skill promises no units for contributions — it only relays the answer of `units` and `submit`.

## Exit
`node <skill>/scripts/imennyk.mjs logout` — [predok-login.md](predok-login.md).
