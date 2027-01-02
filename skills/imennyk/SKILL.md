---
name: imennyk
description: Index people in archival documents (metric books, confession lists, revision tales) from scans into a bank — a local SQLite database of persons, events, ties, places and doubts — and review it. Also turns FamilySearch family trees into a bank without living people. Use for «індексувати справу», «прочитати скани», «метрична книга», «сповідний розпис», «ревізька казка», «банка», «банкувати», «Гортач», FamilySearch scans or trees.
license: Apache-2.0
---

# Imennyk

Imennyk prepares data for loading into a genealogy database: the agent reads the scans of an archival case and writes everything read into a **bank** («банка») — the case's local SQLite database (`bank.sqlite`). A person reviews the bank; that database's own tools load it (for example, into ddb).

`<skill>` below is the folder of this file. All scripts need only Node.js 24 or newer; model markup (`markup.mjs`) also needs two packages (see "Scripts").

## Terms
- **bank** («банка») — `bank.sqlite` of one archival case: scans, persons, events, ties, attributes, places, doubts, the case dictionary, runs.
- **bank** (verb, «банкувати») — prepare a bank for a task: get the scans, read, write.
- **run** («прогін») — one reading in a bank: one model, one part of a case (a parish).
- **doubt** («сумнів») — a read word (given name, patronymic, surname, place) the agent is not sure of; a person reviews it.
- **Gortach** («Гортач») — a local web app to browse and search banks: scans with markup and transcription, people, events, ties, places, doubts, checking of people and the error rate.
- **ddb** — Predok's genealogy database, where banks are loaded; Imennyk does not write to it.

## From case to bank: what to read at each step
| Step | Document |
|---|---|
| 0. Where we work, who indexes (the author in every run) | [references/workspace.md](references/workspace.md) |
| 1. Scans: download from FamilySearch (if needed; in the person's own Chrome the download is often disabled: tiles in an overlay) | [references/familysearch-scans.md](references/familysearch-scans.md) |
| — or the scans are already in the person's folder: index from it, determine and check the links | [references/local-scans.md](references/local-scans.md) |
| 2. Line markup by the model (**required** before reading: a scan is not read without it, unless the person says to skip it) | [references/markup.md](references/markup.md) |
| 3. Predok dictionaries for the case (optional, sign-in needed) | [references/dictionaries.md](references/dictionaries.md) |
| 4. Reading and writing into the bank (the main part) | [references/workflow.md](references/workflow.md) |
| — scans seen only in the person's own Chrome: a compact one-line prompt; web Gemini (needs the person at hand) or a Claude subagent reading saved strips | [references/web-gemini.md](references/web-gemini.md) |
| — a large case in short sessions ([Ordo](https://github.com/solvek/ordo)): the reading model, order rules | [references/long-runs.md](references/long-runs.md) |
| — document type: page layout, columns, pitfalls — **before** reading a new type | [references/document-types/](references/document-types/README.md) |
| — a FamilySearch tree in a bank (instead of scans) | [references/familysearch-tree.md](references/familysearch-tree.md) |
| — metric book abbreviations | [references/dictionaries/](references/dictionaries/README.md) |
| 5. Review by a person: doubts, checking people, error rate | [references/review.md](references/review.md) |
| 6. Searching cases; exporting a case to GLX (trial) | [references/search.md](references/search.md), [references/export.md](references/export.md) |
| 7. Signing in to Predok, submitting a bank, units | [references/predok-login.md](references/predok-login.md), [references/submit.md](references/submit.md) |
| What works without Predok and what does not | [references/offline.md](references/offline.md) |

**Predok is optional.** Without sign-in and network, steps 0–6 work (Gortach with search and GLX export too): a case is indexed, reviewed and searched without any dictionary snapshot. Predok is needed only for dictionaries, submission and units — [references/offline.md](references/offline.md).

## Scripts
**The CLI answers in English** (messages, errors, warnings, texts in `--json`); speak to the person in their language and retell the command's answer in your own words. Every ability is a command with `--help`; every command that prints a result has `--json` (one JSON object on stdout). A script with no arguments or with `--help` prints its usage. `<case>` is a case key of the workspace or a case folder. All scripts need only Node.js 24 or newer; markup also needs two packages ([references/markup.md](references/markup.md)).

| Script | What | Document |
|---|---|---|
| `node <skill>/scripts/workspace.mjs <init\|show\|case\|key>` | workspace, paths and case keys | [workspace.md](references/workspace.md) |
| `node <skill>/scripts/indexing.mjs <command> <case> …` | bank: `operator`, `init`, `scans`, `run-start`, `ingest`, `compact`, `derive-names`, `hints`, `source`, `source-add`, `run-report`, `households`, `merge`, `dump` (`dump` has no `--json`: the dump is the result) | [workflow.md](references/workflow.md) |
| `node <skill>/scripts/markup.mjs <run\|lines\|crop> <case> …` | scan lines by the model; a scan's lines with ids for reading; a crop of a segment | [markup.md](references/markup.md) |
| `node <skill>/scripts/read-batch.mjs <prepare\|accept> <case> …`, `read-batch.mjs recheck <prepare\|accept> …` | confession registers as a Message Batches API batch: `prepare` — a file of scan requests, `accept` — batch results into a run (`--files-only` — files only); `recheck prepare` and `recheck accept` — second pass: suspicious rows reread from crops by markup lines, corrections into the files; a separate executor sends the batches; needs `sharp`, like markup | [batch-reading.md](references/batch-reading.md) |
| `node <skill>/scripts/gortach.mjs [--root <cases root>]` | Gortach (reference — `references/review.md`) — browsing and search of all bank data of the workspace: scans with markup and transcription overlaid, people, events, ties, places; plus doubts and error rate. `--help` prints the options. A long-running server, no `--json` | [review.md](references/review.md) |
| `node <skill>/scripts/export.mjs sheet <case> <dir>` | writes the case's bank as record sheets (CSV, one per source) — the spreadsheet Predok imports; paste into a tab of Google Sheets or Excel; only reads the bank; `--json` | [export.md](references/export.md) |
| `node <skill>/scripts/export.mjs glx <case> <dir>` | TRIAL: writes the case's bank as a GLX (GenealogiX) archive into a new folder; only reads the bank; `--json`, `--biological-parents`; not for a FamilySearch tree bank | [export.md](references/export.md) |
| `node <skill>/scripts/search.mjs <build\|status\|find\|remove> …` | searching cases | [search.md](references/search.md) |
| `node <skill>/scripts/imennyk.mjs <login\|logout\|status> [--json]` | signing in to Predok; `login` opens a browser, and the person signs in there themselves | [predok-login.md](references/predok-login.md) |
| `node <skill>/scripts/imennyk.mjs dictionary <pull\|list> <case> …` | Predok dictionary snapshots for the case | [dictionaries.md](references/dictionaries.md) |
| `node <skill>/scripts/imennyk.mjs <pack\|submit\|units> …` | bank batch, submission to Predok, units | [submit.md](references/submit.md) |
| `node <skill>/scripts/familysearch-tree.mjs <fetch\|ingest> <case>` | a FamilySearch tree into a bank | [familysearch-tree.md](references/familysearch-tree.md) |
| `node <skill>/scripts/scan-crops/crops.mjs <scan.jpg> <dir>` | strips of a spread with a ruler; needs ImageMagick (`magick`) | [workflow.md](references/workflow.md) |
| `node <skill>/scripts/familysearch-download.mjs download <group> --out <dir>` | full-size scans of a FamilySearch image group, one by one with rests; needs Chrome on `127.0.0.1:9222`; `--json` | [familysearch-scans.md](references/familysearch-scans.md) |
| `node <skill>/scripts/familysearch-scan/*.mjs` | FamilySearch scans by tiles (older route); needs Chrome on `127.0.0.1:9222` and ImageMagick | [familysearch-scans.md](references/familysearch-scans.md) |

## Rules
- **The agent does not write SQL.** A scan reading is JSON (or the compact confession notation), which `indexing.mjs ingest` checks and writes. A schema error is fixed in the reading, not worked around.
- **Read from the scan**, in enlarged fragments; invent nothing; spelling as in the document.
- **A doubt is only about a word**, with variants; name fields hold the most likely full variant, without `?` and `…`.
- **A scan with markup — reading with markup:** an event points to a record made of model lines, a person to their line, a name with a box to the word ([workflow.md](references/workflow.md#reading-with-markup-читання-з-розміткою)).
- **Language:** everything only a model reads (these documents, prompts, orders, working notes for executors) is English; whatever the person sees is in their language — your answers and questions, and the notes and doubt comments written into the bank, which the person reads in Gortach. Document words stay exactly as written; a literal value the recipe prescribes stays verbatim.
- **Dictionaries — only the case's own.** The case dictionary is in the bank; under it, Predok snapshots in the case folder, if taken ([dictionaries.md](references/dictionaries.md)); there are no global dictionaries. A case word overrides a snapshot word.
- **An author in every run.** `indexing.mjs operator` not yet set up (code 3) — ask the person how to credit them; do not invent ([workspace.md](references/workspace.md#who-indexes)).
- **No living people from trees.** A person of whom it is not known whether they are alive does not go into the bank and is named in the report.
- **Banks and scans of real cases** contain people's names: they live in the user's folders, not in public repositories.
- **Predok: the server's word, not the skill's memory.** Bank versions, quality thresholds, dictionary limits and units come from the command's or server's answer. A units refusal (code 4) and the dictionary limit (code 5): do not repeat or work around them — explain to the person from the answer. The skill promises no units for contributions. Do not read or ask for tokens and passwords: the person signs in.
- **Predok does not yet accept Imennyk banks of this version** (`pack` refuses with reason `version`): explain this to the person and keep working with the bank without submitting — [submit.md](references/submit.md).
