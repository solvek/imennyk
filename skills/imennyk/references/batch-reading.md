# Batch reading of confession registers (Message Batches API)

Scans of a confession register can be read not by an agent session but by a batch of requests to an Anthropic model (Message Batches API: half the price, answer within a day). Imennyk prepares the request file and accepts the result file; a separate executor sends the batch (the `claude-batch` plugin of [Ordo](https://github.com/solvek/ordo), see [long-runs.md](long-runs.md), or a person with an API tool). A batch is not sent without the person's permission to spend.

## Before the batch
- The parish's scans are in the bank (`indexing.mjs scans`) and marked up by the model (`markup.mjs run`, [markup.md](markup.md)); the run is started: `indexing.mjs run-start <case> --model anthropic:claude-opus-5-5 --effort medium --note <parish>`.
- The bounds of the name column of each page (`cols`) come from looking at a scan; they go into every request and every file. A shifted scan goes separately through `--cols-file`.
- Case rules beyond the recipe (order of fields, sections, household numbering system) go as a file for `--notes`; surnames and the local spellings of given names as files for `--surnames` and `--names`.

## Requests
`node <skill>/scripts/read-batch.mjs prepare <case> --range <first>-<last> --out requests.jsonl --year 1912 --cols L:1150-2050,R:3700-4650 [--notes rules.md] [--surnames surnames.txt] [--names names.txt] [--model M] [--effort E]`

One line of the file is one scan, exactly a Message Batches API request object (`custom_id` is `s_<scan>`, `params`). The request holds: six strips of the spread with a y ruler in scan pixels, enlarged crops of the name column with the blue ids of the model's markup lines, instructions (the recipe [confession.md](document-types/confession.md), the case rules, dictionaries). Needs `sharp`, as for markup (the environment folder, [markup.md](markup.md)). The command prints the file size and the largest line: the executor splits a file over 256 MB into several batches by lines.

## The answer
The model returns a compact notation file of the scan ([confession.md](document-types/confession.md), "Compact reading notation" and "Row text"): with row text (`=`, `line`), with model line ids (`#`), with explicit counters of the first man and the first woman of each page. A scan is read apart from its neighbours, so what carries over from the previous scan the model writes as `-` (`cont -`, `place -`, `section -`), and the bank supplies the value.

## Acceptance
`node <skill>/scripts/read-batch.mjs accept <case> <run> results.jsonl --dir <files dir> [--overwrite]`

- `results.jsonl`: the batch result lines as the API returns them (`custom_id`, `result`), in any order; several batches of a parish go into one file.
- Each answer becomes `<dir>/<scan>.txt` (an existing file stays; a truncated answer goes to `<dir>/failed/`). Then the files are written into the run in scan order with the same check as `indexing.mjs compact`: schema, counters across scans, `printed`, `cont`.
- The first scan with no file (API error, model refusal, truncated answer) or with a check error stops the writing; the scans after it wait. Fix that scan's file (or read the scan yourself and write the file) and run `accept` again with the same result file: written scans are skipped, fixed files are not overwritten.
- The report names the result of each scan, the reason for stopping, the tokens and the cost at batch prices.

## Second pass: rereading suspicious rows
The first pass gets structure, counters, markup and row text right, but errs in names more often than a session that enlarges each doubtful word. The second pass is also a batch, and it goes **before** writing into the run, so that persons are written once. **It is not part of the normal course:** a measurement on 408 (Imennyk's `docs/batch-reading.md`) showed that rereading by batch does not reduce name errors (17 % of persons before, 19 % after). What is useful is the flagging: ≈ a quarter of the rows, holding ≈ 80 % of the name errors, and a plan with reasons and candidates, a list for a person or a session. The steps, when it is tried:

1. `node <skill>/scripts/read-batch.mjs accept <case> <run> results.jsonl --dir <dir> --files-only`: only the notation files, nothing into the run.
2. `node <skill>/scripts/read-batch.mjs recheck prepare <case> --dir <dir> --out recheck.jsonl [--surnames surnames.txt] [--given given.txt] [--patronymic patronymics.txt] [--notes rules.md] [--zoom 3]`: code flags rows: a surname not among those known to the case (the bank, Predok snapshots, `--surnames` as `form|count`) or rare (< 20) with a frequent (> 100) neighbour one or two letters away; a surname held by no more than two persons in the folder (parish); a given name or patronymic outside the lists (`spelling|sex|count`), this exact spelling there fewer than three times, modernised (`ф`/`ѳ`, `-ьев-`/`-іев-`, `Я`/`Іа`) when the old one is more frequent, or rare with a frequent neighbour; a `!` doubt; surnames disagreeing within a household or between neighbouring heads; an age that breaks the household. Each group of adjacent flagged rows becomes a crop by markup lines (one line above and below), the whole name column with a 200 px margin on the left, 300 %, in tiles; with a doubt about age, also a strip of the whole row. The request has no words of the first pass (they pull the model back to the same error): only who this is in the household, sex, what to check and the case's candidates. The plan is `<dir>/recheck-plan.json`.
3. The executor sends `recheck.jsonl` and writes `recheck-results.jsonl`.
4. `node <skill>/scripts/read-batch.mjs recheck accept recheck-results.jsonl --dir <dir>`: the answer (`rN;given;patronymic;surname;age`, `= text`, `!` doubts) goes into the files: fields, row text, doubts; an empty answer field keeps the first-pass word, the age changes only when it was checked. The first pass goes to `<dir>/pass1/`, the report to `<dir>/recheck-report.tsv`; a row someone changed after `prepare` is not touched.
5. `read-batch.mjs accept <case> <run> results.jsonl --dir <dir>`, now without `--files-only`: the fixed files go into the run.

After acceptance, as after reading by session: spot-check reading, `indexing.mjs run-report`, Gortach ([review.md](review.md)).
