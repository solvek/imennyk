# FamilySearch trees in a bank
How we bank pedigrees from FamilySearch Family Tree: the ancestors of one person (the root) that the signed-in user can see. This is not indexing of scans, but the path is the same: download → the case bank (a local sqlite) → loading into ddb (done by the database's own tools, not Imennyk). The sqlite structure is the same as in indexing ([workflow.md](workflow.md)), so the result can be reviewed the same way, and entry is just as reproducible.

The tool is `node <skill>/scripts/familysearch-tree.mjs` (`fetch`, `ingest`). Loading is done by the database itself with its own tools (in ddb: `enter` and `places`), not by Imennyk.

## The rule about the living: for all trees
**No living person is entered from any tree.** This applies to all pedigrees: FamilySearch, GEDCOM, Gramps, spreadsheets. There is one rule, it lives in the tool's code (horizon: 110 years), and every tree import uses it.

A person is entered only if they are known to be dead. Order of checks:
1. The source itself marked them living (`living` in FamilySearch, `_LIVING` / privacy in others): living.
2. The source records a death (a date or only a "deceased" mark): dead.
3. There is a birth year: born less than 110 years ago are living, earlier are dead.
4. No flag, no death, no birth year: **unknown**: not entered, but named in the report. The owner may allow such a person by id (`--allow`).

The living and the unknown leave only the id and the reason in the files (`excluded`): no name, no dates. Living relatives in family lists (children, spouses) get into the files neither as persons nor as ids in ties. Raw FamilySearch responses are not written to disk: in them a person's page lists living children with names in its family lists. Only cleaned records go to disk.

The spreadsheet import (`import:tree-sheet`) uses the same limit: an event no later than `current year − 110` or a known death. The `--cutoff` flag sets it by hand.

## Where we take it from
FamilySearch itself gives the data to the signed-in browser. The agent takes no cookies or tokens: in a Chrome tab on the host ([familysearch-scans.md](familysearch-scans.md)) it runs `fetch` of the same `/service/tree/…` addresses the site uses, and only JSON comes back. The addresses are not public and may change; without a token `/platform/…` gives 401, so we do not use it.

| What | Address (relative to `https://www.familysearch.org`) |
|---|---|
| pedigree: ancestors by generation | `/service/tree/tree-data/r9/portrait-pedigree/<id>?includeMarriages=true&numGenerations=8` |
| person: names, sex, birth, death, parent and marriage families | `/service/tree/tree-data/v8/person/<id>/details` |
| ids of attached sources | `/service/tree/tf/person/<id>/entityref?version=2` |
| the sources (title, link to the record, date) | `/service/tree/links/sources/<id>,<id>?readExternalData=true` |

Pedigree details:
- One call: **at most 8 generations** (9 passes but gives the same 8, 10 is an error). `ancestors[0]` is not the root's parents but the root with spouses; after that each generation is twice as large.
- Deeper branches are fetched separately: a person of the last generation who has parents (`parent1ParentIds` / `parent2ParentIds`) is taken as a new root.
- **The same id can be in several trees** (spouses share ancestors; the root of one tree is an ancestor in another). The walk keeps one card per id, and entry identifies a person by citation (see below), so a second tree only adds what is new.
- 120 ms pause between calls; the walk is sequential.

## Stages
```bash
node <skill>/scripts/familysearch-tree.mjs fetch <cases>/FamilySearch-tree --root GG22-75Z --root GG22-SQH
node <skill>/scripts/familysearch-tree.mjs ingest <cases>/FamilySearch-tree --model <model>   # needs an author: indexing.mjs operator
```
1. **fetch**: walks the ancestors of each root, filters the living, writes cleaned cards to `raw/tree-<root>.json`. Prints how many persons, how many were dropped as living and as unknown. `--allow <id>` allows an unknown person.
2. **ingest**: each `raw/tree-*.json` not yet read becomes a run (`run`) in `bank.sqlite`. A person already in the case (from another tree) is not written again.
Then the database itself loads the bank with its own tools; in ddb these are `enter` (a plan from the bank, one transaction) and `places` (places ddb does not have yet).

As in indexing: the intermediate database is the case's `bank.sqlite`, ids are local, `ddb_map` links them to ddb after entry.

## The case folder
One case holds all FamilySearch trees: `<cases>/FamilySearch-tree/` (a new tree is a new reading in the same folder, like a new parish in a case). Names of people from pedigrees do not go into git (`.gitignore`): only `places.json` (place matching without personal data) and the import log are committed.

| File | What |
|---|---|
| `raw/tree-<id>.json` | cleaned tree cards (`treeBundleSchema`); local |
| `bank.sqlite` | local database, indexing schema (the skill's migrations `scripts/migrations/`); local |
| `places.json` | `{"<FamilySearch place id>": <ddb place id>}`; in git |

## What goes where in sqlite
The tables are the same as in indexing; there are no doubts (`doubt`): the data is not read from scans but carried over.

| FamilySearch | sqlite | Note |
|---|---|---|
| person page | `scan`: `name` = person id (`GG22-75Z`), `url` = `…/tree/person/details/<id>`, size 1×1 | no image; the `scan` is the citation page |
| person | `person` + `name_mention` | sex; name in Ukrainian form (`uk`); birth date as years `birth_from/to`, `birth_qual` |
| name | `given`, `patronymic`, `surname` | FamilySearch puts «Іван Петрович» into the given name: a second word with a patronymic ending (`-ович`, `-івна` …) is the patronymic; otherwise the whole is the given name. No surname: empty |
| name in Latin script | attribute `note` «Latin: …» | |
| birth, death | `event` (`birth`, `death`) with `date_from/date_to/date_qual`, `place_id` | full dates (migration `0010`); a death without a date ("deceased") does not become an event |
| marriage | `event` `marriage` + `tie` `spouse` | one marriage per couple; a couple without a marriage event: only a `tie`, no event |
| parents | `tie` `child` (person = child, `other` = father or mother) | with `event_id` when there is a birth event of the child |
| event place | `place`; keyed by the FamilySearch place id | all spellings of one id (Cyrillic, Latin, Polish) are one place; the name is the most frequent Cyrillic one, the rest go to `dict_entry`; standard name, coordinates, id go to the place's `note` attribute |
| attached source | person's `url` attribute: `[title, date](link)` | usually a metric book record on FamilySearch |
| a date that was not parsed («до 1900») | event's `note` attribute «Date as written: …» | |

### Dates
- Formal date `+1946-06-28`: the day, `exact`; `+1911-05`: that month, `+1820`: that year (1 January to 31 December), both `exact`, like a document year in ddb.
- `A+1770` («прибл.»): year ±2, `about`, like `ABT` in `ddb.doc_bounds`.
- Ranges, "before", "after" are not turned into bounds: the date text goes into `note`.
- The calendar is not converted.

## Loading into ddb
The source, citations, matching persons and ddb places (by coordinates), id ranges: the job of the database's own loading tools, not Imennyk.

## What we do not enter yet
- Descendants and siblings of ancestors (can be added as a separate option: `details` has them in family lists).
- Notes, memories and photos of a person (these trees have none).
- The living and the unknown, per the rule above.

## Checking after loading (in the database)
1. Counts of persons, events, ties, citations match the plan (`enter --dry-run`); a repeated run gives `known` = all persons and writes nothing.
2. Cards of a few persons: name, dates, place, parents, citation with the right page.
3. A surname standing as a given name, or a two-word given name without a patronymic, signals a wrong name split.
4. A child is not born after the parents' death (`data-entry.md`, section 6).

## Pitfalls
- **Session lost**: `fetch` fails at once with an explanation (401/403). Sign in again through noVNC ([familysearch-scans.md](familysearch-scans.md)).
- Root and spouses: `ancestors[0]` is not the parents. The walk handles this; no need to check, only to know when reading raw JSON.
- FamilySearch names a place in Cyrillic, in Latin, or garbled («Жукув, миąкзин»): such names stay as they are; matching with ddb is manual.
- FamilySearch's `living` flag can be wrongly `false` for a recently deceased person without a death date; that is why we also count death and birth year.
