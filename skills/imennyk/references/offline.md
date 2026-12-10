# Working without Predok

Predok is needed for only three things: **dictionaries, submitting a bank, and units**. Imennyk does everything else itself, without sign-in and without network. If the person has not signed in to Predok, does not want to or cannot, that does not stop indexing a case.

## What works without sign-in and network
| What | Where |
|---|---|
| workspace, case keys, indexing author | [workspace.md](workspace.md) |
| scan markup (`markup.mjs`; needs only the local model and two packages) | [markup.md](markup.md) |
| reading, `ingest`, `compact`, `hints`, `run-report`, `merge`, `dump` | [workflow.md](workflow.md) |
| Gortach — browsing and search in banks, markup on the scan, doubts, checking persons, error rate | [review.md](review.md) |
| search across cases | [search.md](search.md) |
| exporting a case to GLX (trial) | [export.md](export.md) |
| FamilySearch scans and trees (need Chrome and ImageMagick, not Predok) | [familysearch-scans.md](familysearch-scans.md), [familysearch-tree.md](familysearch-tree.md) |

## What needs sign-in to Predok
| What | Command | Without sign-in |
|---|---|---|
| dictionaries | `imennyk.mjs dictionary pull` | not needed: reading fills the case dictionary; `hints` works without snapshots |
| checking thresholds before packing | `imennyk.mjs pack` | builds the package and **says what exactly was not checked** (allowed versions, size limit, quality thresholds); do not treat such a package as checked |
| submission | `imennyk.mjs submit` | impossible: without sign-in code 3, without network code 1 ("could not connect") |
| state of units | `imennyk.mjs units` | impossible: without sign-in code 3, without network code 1 |

Sign-in — [predok-login.md](predok-login.md); submission state and rules — [submit.md](submit.md).

## What it means for the agent
- A case is indexed **without any dictionary snapshot**: the case dictionary is in the bank and reading fills it; snapshots only add a base layer.
- Do not demand sign-in until it is really needed (dictionaries, submission, units), and do not refuse the person indexing because it is missing.
- The result without Predok is the same bank. It can be reviewed in Gortach, searched for persons, saved and submitted later.
