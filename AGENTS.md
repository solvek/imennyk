# AGENTS.md

Instructions for coding agents (Claude Code, Cursor, Codex, …) working on Imennyk.

The human owner does not review code. **Types, linters and tests are the reviewer.** Treat every rule below as mandatory.

## No branches: work only in `main` (strict rule)

**Never create a branch or a pull request in this repository, not even a temporary one.** Work, commit and push only in
`main`. If your session, tool or harness assigns its own branch (e.g. `claude/...`) or tells you to push there, this
rule wins: switch to `main` before the first commit. It applies to subagents too. If a push to `main` is rejected, bring
in `origin/main` (rebase or merge) and push again; never push to another branch instead.

## Project
Imennyk (Ukrainian «Іменник») is the open-source repository that prepares data for loading into the well (криниця, the database of Predok), above all by indexing people in archival documents: an agent or a person reads the scans of a case, and the result is a **bank** — a local SQLite database of persons, events, ties, places and doubts, ready to be loaded into a genealogy database. It is open source (Apache 2.0). Read before working:
- `docs/overview.md` — goals, boundaries, stages
- `docs/skill.md` — how the skill is laid out, built and installed
- `skills/imennyk/` — the skill itself: `SKILL.md` and `references/` (the reading procedure, `document-types/` with one file per document type); read before indexing a new type
- `openspec/specs/` — behaviour the tool guarantees

Imennyk was split out of Predok, a genealogical research platform; Predok loads banks into its database (the well) and stays a separate project. Imennyk knows nothing about the database of Predok: it does not import its code, its schema or its connection. Loading a bank into a database is the job of that database's own tools.

Documentation in `docs/` and OpenSpec artifacts are written in Ukrainian. Code, identifiers, comments and commit messages are in English. Everything only a model reads is English; whatever a person sees is in that person's language: see «English for models» below.

Glossary (as in Predok):
- **банка** (bank) — a local SQL database with data prepared for loading: persons, events, ties, places, the source. One archival case — one bank (`bank.sqlite`).
- **банкувати** — prepare a bank for a task; when the task needs scans, this includes getting, reading and indexing them.
- **індексування** — reading scans and writing what is read into the bank: persons, events, ties, doubts.
- **прогін** (run) — one reading pass in a bank: one model, one part of a case.
- **Гортач** — a local web app to review a bank after indexing: doubts, persons checked and corrected by a human, error rate.
- **скан** — an image of a page or a spread of a case; in the bank, a row of `scan`.

## Rules
- **A library module, not a script.** Logic lives in `src/…`: functions take typed input and return typed results; no `process.argv`, `console` or file paths inside the logic.
- **A thin CLI on top** (`src/<tool>/cli.ts`, run by a `pnpm` script) only parses arguments, reads files and prints. The MCP server and the web app call the same functions.
- **The core does not depend on local programs or paths** (ImageMagick, Chrome, fixed folders): storage of scans and banks and the AI model are passed in from outside, so that a hosted web version can run the same core later.
- **The bank schema is numbered SQL migrations** in `src/indexing/migrations/`; data rules live in the schema (CHECK, foreign keys) as far as SQLite allows.
- **Source-specific choices are input, not code.** Decisions about one particular source go into an options object or a file passed to the tool.
- **People from family trees:** no living person is ever written into a bank from a family tree (FamilySearch, GEDCOM, …); a person whose state is unknown is left out and named in the report. People named in archival documents may all be written.
- **No personal data in the repository.** Tests, examples and demos use fictional people and fictional scans. Banks and scans of real cases are kept outside the repository.

## The skill
- `skills/imennyk/` holds only what the skill needs at work: `SKILL.md`, `references/` (docs for the agent), `scripts/`, `assets/`. Everything for development stays outside it (`docs/`, `src/`, `test/`, `openspec/`).
- `skills/imennyk/scripts/*.mjs` and `scripts/migrations/` are built from `src/`: never edit them by hand; run `pnpm build:skill` after every change in `src/` and commit the result with it (a test fails when they differ).
- Links in the skill stay inside `skills/imennyk/`; commands there are `node <скіл>/scripts/…`, not `pnpm`.

## Repository skills
`.claude/skills/prd-stack/` (`/prd-stack <set of cases>`; a symlink in `.cursor/skills/`) brings up the indexing stack of the owner and indexes a set of cases into banks kept on Google Drive. It is for work in this repository, not part of the published skill.

## Shared library
The code Imennyk shares with Predok lives in the public repository github.com/solvek/predok-commons and comes in as the dependency `@predok/commons`, pinned to a version tag in `package.json`. Never copy its modules into this repository: a change goes into predok-commons, which tags a new version by itself after a green CI run there, and the hourly workflow `.github/workflows/commons.yml` here raises the pin to the newest tag, rebuilds the skill scripts, runs the checks and commits (owner's decision, 2026-12-19); to take a tag at once, start that workflow by hand. `src/living.ts`, `src/indexing/attribute-types.ts`, `esc` of `src/gortach/html.ts` and the keys and look of `src/gortach/scan-hotkeys.ts` re-export from it, and the page of a scan in Gortach is built on its scan viewer (`scan-viewer/`, shared with the read-only viewer of Predok; Gortach adds only its editing), so the rest of the code and the tests keep their imports; `pnpm build:skill` bundles it into the skill scripts.

## Version
All Predok projects carry one version number, held by predok-commons (owner's decision, 2026-12-17; rules in its `README.md`, «One version for all Predok projects»). Imennyk's version is the `version` of `package.json` and of `.claude-plugin/plugin.json`, always the same. A new release of Imennyk takes the current version of predok-commons (its newest tag `v<X.Y.Z>`) when that is greater than its own; otherwise the version is raised in predok-commons first (new tag there), then taken here. Raise the last part by default; the middle or first part only with the owner's confirmation. After the change run `pnpm build:skill`: the skill scripts carry the version.

## English for models
Hard rule (owner, 2026-12-10): Cyrillic costs 2–3x the tokens of English, and every reading session loads the skill and the prompts again and again. Shorter is cheaper. The line runs between the model and the person: what only a model reads (the skill, prompts, orders, the recognition process) is English; what a person sees (the agent's answers and questions, notes and doubt comments in a bank, which the Gortach shows) is in the person's language.
1. **The skill's own documents are English:** `skills/imennyk/SKILL.md`, everything under `references/` (including `document-types/`) and the notes in `assets/`, plus every help or usage text the skill's scripts print. Words of a document (Cyrillic, pre-reform spelling, Latin, abbreviations), notation examples and literal values for the bank stay verbatim inside «», `code` or a fenced block. Ukrainian terms of art stay as terms with a gloss on first use (банка = bank, прогін = run, Гортач = Gortach, сповідний розпис = confession register). Ukrainian trigger words stay in the `description` of the `SKILL.md` front matter, next to the English text.
2. **Imennyk talks to recognition models in English:** every system prompt, instruction and template sent to a model (`src/read/`) is English. The reading the model returns keeps the person's side: words of the document stay verbatim, notes and doubt comments in the model's own words are Ukrainian (the language of the people who review banks), and field names, enum values and notation keywords of JSON and the compact notation do not change (they are contracts with the bank schema and Predok's loader). A literal value a prompt tells the model to write into the bank stays verbatim in «».
3. **Ordo orders are English:** order templates, sample orders and docs the skill ships give executors English context, task prompts and notes. What the owner reads (a question to the owner, a Telegram notice, notes in the bank) is Ukrainian.

What stays Ukrainian: `docs/`, OpenSpec artifacts, the Gortach pages the owner reads, dictionaries as data (`references/dictionaries/`), texts the code itself writes into a bank. `test/skill/language.test.ts` fails on Cyrillic prose in the skill's documents and in the prompts; do not weaken it, wrap document words in «» or `code` instead.

## Specs and changes (OpenSpec)
Behaviour the tool guarantees is described in `openspec/specs/`; every non-trivial change goes through OpenSpec (`openspec/config.yaml` has the project rules).
- Propose with `/opsx:propose`, implement with `/opsx:apply`, finish with `/opsx:archive`.
- The skills and commands in `.claude/` and `.cursor/` are generated by `openspec init`/`openspec update`: do not hand-edit them.
- OpenSpec does not replace `docs/`: design and stages stay there.

## Language and tooling
- **TypeScript** in strict mode for all code. No Python, except an optional line segmenter run as a separate process (`docs/overview.md`).
- Runtime: current Node.js LTS. Package manager: pnpm.
- `tsconfig`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`.
- Linting: ESLint with `typescript-eslint` `strict-type-checked` + `stylistic-type-checked`. Formatting: Prettier.
- Tests: Vitest.
- Bank: SQLite through `node:sqlite`.

## Type safety
- No `any`. No `as` casts, except right after runtime validation at a boundary.
- Validate all external input (files, LLM output, rows from untyped queries) with schemas at the boundary.
- No non-null assertions (`!`). Handle `undefined` explicitly.
- Never use `@ts-ignore` / `@ts-expect-error` or disable lint rules to get a green build. If it is truly unavoidable, add a comment explaining why and mention it in the commit message.

## Tests
- Every rule of the bank and of reading has tests.
- Every bug fix starts with a failing test that reproduces it.
- Tests must be deterministic: no reliance on wall-clock time, randomness or network without control.
- Do not delete, skip or weaken an existing test to make a change pass.

## Definition of done
Before every commit, all of these must pass:
```
pnpm typecheck
pnpm lint
pnpm test
```
If a check cannot pass, do not commit; report what fails and why.

## Commits
- Small, focused commits; one logical change per commit.
- Message: imperative summary line, then a short body explaining *why* when it is not obvious.
- Work on `main` unless the owner asks for a branch or pull request.
