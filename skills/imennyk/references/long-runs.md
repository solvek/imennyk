# A large case: short sessions through Ordo

A case of dozens or hundreds of scans does not fit into one conversation with an agent: the context overflows, a limit cuts the session, and what was already done is lost with it. Such cases are easier to run as an **order** ([Ordo](https://github.com/solvek/ordo), MIT): a queue of short model sessions where the memory of the work lives in files, not in the conversation. Each session takes one task (a few scans), reads them, writes into the bank and hands in a short report; the dispatcher watches time, limits and questions to the person. Ordo is optional: everything below except the `ordo` commands also works for running a case by hand in sessions.

## Installation and commands
Needs Node.js 24+, pnpm, and for the models a sign-in to Claude Code (`claude`) and/or Google Antigravity CLI (`agy`) on `PATH`.

```bash
git clone https://github.com/solvek/ordo.git
cd ordo && pnpm install && pnpm link --global
```

| Command | What |
|---|---|
| `ordo check <order>.yaml` | check the order, model plugins and notifications |
| `ordo start <order>.yaml` | start in the background (the first time splits the order into three files) |
| `ordo status`, `ordo logs -n 100` | state, what is in progress, open questions; log |
| `ordo answer <id> "<text>"` | answer a session's question |
| `ordo pause [--drain]`, `ordo resume`, `ordo stop` | pause, resume, stop |

The order format is [docs/order-file.md](https://github.com/solvek/ordo/blob/main/docs/order-file.md) in Ordo; a sample for an Imennyk case is [ordo-order.sample.yaml](../assets/ordo-order.sample.yaml). Run `ordo start` from the workspace ([workspace.md](workspace.md)): sessions work in the folder where it was called.

**Consider.** `claude-code` sessions work without permission prompts, with all of the user's rights; `antigravity` sessions only with the permissions the order gives (below). Sessions are charged to the subscription (Claude or Google AI Pro), not to an API key; batch reading of confession registers through the `claude-batch` plugin is charged to the API key ([batch-reading.md](batch-reading.md)).

## The reading model
As of December 2026 the best value for reading handwritten scans is **Gemini 4 Neon, effort high, through Antigravity** (`{ plugin: antigravity, name: gemini-4-neon, effort: high }`, in the run `run-start --model antigravity:gemini-4-neon --effort high`). Measured on metric books of 1863–1864 (Cyrillic; births, marriages, deaths; reading without a human, human review in Gortach):

| Model | Error in given name, patronymic or surname | Price of a scan (spread) | Time |
|---|---|---|---|
| Gemini 4 Neon high | 7 % of checked persons (11 % without the clergy, who repeat in every record); 416 of 955 persons checked, mostly whole scans | ≈ 2.5 % of the weekly Gemini limit of Google AI Pro, check included | ≈ 14 min |
| Gemini 4 Carbon high | not measured (sample too small) | ≈ 10 % of the weekly limit — four times dearer | — |

- Most errors are in surnames (over half), then patronymics and female given names. These measurements do not cover dates, ages or roles.
- **Neon's doubts are on target:** persons with a doubt have 23 % errors, persons without one 3 %. Start the review in Gortach ([review.md](review.md)) with the doubts.
- Without Antigravity: Claude Opus medium through Claude Code. Sonnet medium does not read handwritten scans: it errs in most records.
- Models change fast: on a new kind of document (print, typescript, another language) read one scan with two models and compare before handing the case to the cheaper one.

## Order rules
Tested on cases that have already gone through an order. Each rule cost someone a redone case.

- **The unit of work is a scan.** After each scan: a reading file (JSON or compact notation) in the case folder, `indexing.mjs ingest` passed, a line in the journal, `last` (the last written scan) in the state. A break or a limit takes only the unwritten scan; the next session continues from `last`.
- **One careful reading instead of several passes.** A quick first reading (≈ 1 min per scan) had an error in the name of the spouses or parents in more than half the records, and the book had to be gone through three more times. Careful means a crop for each record, a separate 300–400 % crop for each doubtful word before writing it, and each surname checked at once against the case dictionary ([dictionaries.md](dictionaries.md)) while the scan is in front of you.
- **The reading recipe lives in the skill, not in the order.** The order points to the document type file ([document-types/](document-types/README.md)) and does not teach the form anew. What the case taught, the last task of the order writes into the case notes, section "For the Imennyk recipe", from where it can be moved into the skill (an issue or a pull request).
- **No minutes in the order text.** Neither "no more than 45 minutes" nor "do not start after the 40th": Ordo keeps time with its reminders. A model measures time in steps and is off many times over: executors handed in a task at minute 6–15 of 55.
- **Pool 1 for images.** Crops and montages are heavy on memory: on an 8 GB machine parallel sessions with images killed the dispatcher. A larger pool only for tasks without images, with `after` between dependent ones.
- **Case notes are two files.** The case rules (structure of the book, column bounds, accepted spellings, "For the owner", "For later tasks") are read by every session; the task journal is only appended to and never read in full. One shared file grows to hundreds of kilobytes.
- **Large state goes to a file.** Keep the scan map and the like in a case file, and in the order state only short keys (`last`, counters) and the path to the file: the state goes into every session.
- **`proposal` is only for changing tasks.** Notes for later tasks go into the case rules; a non-empty `proposal` calls the planner.
- **Orders are in English.** Context, task titles, task prompts and notes for executors are English; what the owner reads is in the owner's language (Ukrainian): a question to the owner, a Telegram notice, notes and doubt comments in the bank.
- **Questions to the person before submission.** What does not block reading goes into the case rules, section "For the owner". Before `pack`/`submit` ([submit.md](submit.md)), a task gathers everything under "For the owner" into one question; the bank goes on only after the answer. Answers that come after loading have to be entered into the database by hand, and the bank stays with the old spellings.
- **Control without a human.** Check against the book's own totals (record numbering, monthly and yearly totals, numbers of men and women in confession registers), `indexing.mjs run-report` and, optionally, a blind reading of 1–2 scans by another session in a separate run with the discrepancies worked through.
- **Nothing in the background.** A session ends with a report; a long command is waited for with one command that does not return until the end.

## Antigravity in an order
An `antigravity` session is one run of `agy` without a human: it cannot ask for permission, so everything the order did not allow is refused.

- **Permissions**: `settings.antigravity.allow` (sample in [ordo-order.sample.yaml](../assets/ordo-order.sample.yaml)): `command(<first words of the command>)` for each Imennyk command the reading uses (`markup.mjs lines`, `markup.mjs crop`, `indexing.mjs ingest`, `indexing.mjs hints`, `indexing.mjs run-report`), and `magick`, `grep`, `ls`. A rule matches the first words of a command as a whole; a part of a path does not match.
- **A skill outside the workspace** needs `read_file(<skill dir>)`: without it `agy` cannot read the recipe, and the session ends with no result.
- **Commands one at a time.** No `&&`, `;`, `|`, `cd`, variables or redirections: a chain is refused whole, and the session ends without a report. In the case rules write out the commands verbatim, with full paths, as they must be run; the session reads and writes files with its own tools, not `cat`.
- **Time reminders do not reach** an `agy` session: it is simply closed at minute 55. So a task is a few scans, not a book, and `last` after each one.
- **The two limit pools** of Google AI Pro, Gemini and «Claude and GPT», are independent. The planner can run on Opus through `agy` (`planner: { plugin: antigravity, name: claude-opus-5-5, effort: medium }`) with `plannerFallback` to Claude Code; the decider has no fallback, so leave it on Claude Code.
- **Price**: the difference of the weekly percentages of `agy usage` before and after; these readings and the commits are done by a task on Claude Code, not by the reading executor.
