# Exporting a case

## Record sheet (spreadsheet)

`node <skill>/scripts/export.mjs sheet <case> <dir> [--json]` writes the bank as **record sheets**: one CSV file per source (`source-<id>.csv`) into a new or empty folder. It is the table Predok imports (Predok's `docs/indexing/record-sheet.md`, template «Predok Template» in Google Sheets): a header of «name, value» pairs (`Джерело` is `S<id>` when the bank knows the source's ddb id), an empty row, the row of column names, then each event as a record row with the rows of its persons below it. Works without sign-in and network; only reads the bank (refuses a bank of another version).
- Paste a file into one tab of a spreadsheet: one tab is one source.
- Every person has the key `п<id in the bank>` in «Особа». «Відносно» names the keys of the persons a role is told to: the main person of the record, or other persons of the same record (a son's wife, a grandchild, a child of two parents), so every person row links to someone. A person with two roles (a godmother who is also the wife of the father) gets two rows with the same key.
- The parents of the main person as a couple are not a row: Predok's import makes them spouses with its option `parentCouples`.
- Ages become ages of the sheet (`37р`, `6м`, `2т`, `4д`; a fraction of a year — months); an age the sheet cannot hold stays in «Примітка» as «вік у документі …».
- Not carried over: the markup of scans (only the text of its lines, in «Текст»), runs, review marks, doubts already fixed, the dictionary of the case.

## GLX (trial)

`node <skill>/scripts/export.mjs glx <case> <dir> [--biological-parents] [--json]` writes the case's bank as a **GLX** (GenealogiX) archive into a new or empty folder. This is a **trial**: the format and field mapping may change. SQLite stays the basis; GLX is a one-way window so the person can look at the case in research tools. Works without sign-in and network; only reads the bank (does not migrate: refuses a bank of another version).

- Checking the result: `glx validate <dir>` (a separate GLX program).
- `--biological-parents` writes the «дитина» (child) tie as `biological_parent_child`; the register does not assert this, so the flag is off by default. Predok's diagram (`from-glx.mjs`, predok skill from 0.5.0) reads both `parent_child` and `biological_parent_child`, so it does not need the flag; the flag stays for older versions of the Predok skill.
- A claim about a «дитина» tie has `status: disputed` and `confidence: low` only when the bank has an unresolved doubt about the child or the father/mother; otherwise there is no status or confidence level. The export does not invent a `medium`/`high` level: a human sets it.
- **Not for a FamilySearch tree bank.** Persons from an archival document are all exported.
- **Not carried over:** image region (GLX keeps only a pixel rectangle; the polygon goes into the citation notes), the segment tree, runs, error rate, the «перевірено» and «виправлено людиною» marks, the case dictionary, the place hierarchy.
- The same bank gives the same files.

Details and field mapping — `docs/changes/g3-glx-export.md` in the Imennyk repository (outside the skill).
