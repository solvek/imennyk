# Exporting a case to GLX (trial)

`node <skill>/scripts/export.mjs glx <case> <dir> [--biological-parents] [--json]` writes the case's bank as a **GLX** (GenealogiX) archive into a new or empty folder. This is a **trial**: the format and field mapping may change. SQLite stays the basis; GLX is a one-way window so the person can look at the case in research tools. Works without sign-in and network; only reads the bank (does not migrate: refuses a bank of another version).

- Checking the result: `glx validate <dir>` (a separate GLX program).
- `--biological-parents` writes the «дитина» (child) tie as `biological_parent_child`; the register does not assert this, so the flag is off by default. Predok's diagram (`from-glx.mjs`, predok skill from 0.5.0) reads both `parent_child` and `biological_parent_child`, so it does not need the flag; the flag stays for older versions of the Predok skill.
- A claim about a «дитина» tie has `status: disputed` and `confidence: low` only when the bank has an unresolved doubt about the child or the father/mother; otherwise there is no status or confidence level. The export does not invent a `medium`/`high` level: a human sets it.
- **Not for a FamilySearch tree bank.** Persons from an archival document are all exported.
- **Not carried over:** image region (GLX keeps only a pixel rectangle; the polygon goes into the citation notes), the segment tree, runs, error rate, the «перевірено» and «виправлено людиною» marks, the case dictionary, the place hierarchy.
- The same bank gives the same files.

Details and field mapping — `docs/changes/g3-glx-export.md` in the Imennyk repository (outside the skill).
