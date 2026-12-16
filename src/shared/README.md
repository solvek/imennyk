# predok-shared

Small, universal modules that Predok (`solvek`'s site and database), the Predok skill plugin
(`solvek/predok`) and Imennyk (`solvek/imennyk`) use in common. **Source of truth: the `packages/shared`
folder of the Predok site repository.** This file travels with every copy.

**A copy is generated. Do not edit it.** A change made in a copy is overwritten by the next copy and never
reaches the other places. Change the module in `packages/shared` of the site repository; the workflow
`shared-copy.yml` there commits the new copy into every target repository on each push to `main`
(`pnpm predok shared:copy <target> <repository dir>` does the same by hand, `--check` only compares).

## Rules for a module

- Plain ESM (`.mjs`, or `.js` for a script that runs in a browser), **no dependencies** besides Node's own
  `node:` modules, and runs unchanged under Node 20 from a copied folder and when imported by a server.
- For TypeScript users, a hand-written declaration file `<module>.d.mts` sits next to it; targets that are
  TypeScript get it in the copy, plain-script targets do not.
- Pure functions of their arguments: no clock, no randomness, no network without being passed in. Tests live
  in the site repository (`packages/tests/`), not here.
- A thing belongs here only when it is the same thing in two or more places and moving it changes no
  behaviour. A one-off belongs to its repository.

## Modules

| Module | What it is for | Used by |
|--------|----------------|---------|
| `living.mjs` | The rule of tree imports: only a person known to be dead is entered (`livingState`, `mayEnter`, 110-year horizon). | Predok (`packages/model/src/living.ts`), Imennyk |
| `attribute-types.mjs` | The vocabulary of attribute types with their fixed ids (`ATTRIBUTE_TYPES`, `attributeTypeId` …). | Predok (`packages/model/src/attribute-types.ts`), Imennyk |
| `html.mjs` | `esc`: escape text for an HTML text node or a double-quoted attribute. | Predok site, Imennyk (Gortach) |
| `reports/kit/` | HTML reports: embedding data in a page (`embed.mjs`), the bridge of an MCP App (`app-bridge.js`), the registry of report kinds (`registry.mjs`). | Predok server, plugin scripts |
| `reports/fan-chart/` | The report kind «confidence fan chart»: template, strings, data check, summary, `render.mjs` / `from-glx.mjs` / `weigh.mjs` of the skill. | Predok server, plugin scripts |

## How to add a module

1. Write `src/<name>.mjs` (or a folder) and `src/<name>.d.mts`; add a row to the table above.
2. If a target should take it, add an entry `{ "from": "src/<name>.mjs", "to": "<path in the target>" }` to that
   target in `targets.json`. Without an entry nobody gets it; a folder entry carries every file in it and removes
   files of it that were deleted here.
3. Add tests in the site repository, then run `pnpm test`; `packages/tests/shared/` checks that every target's
   copy equals the source.
4. To add a target repository, add it to `targets.json` (`name`, `repo`, `tokenSecret`, `types`, `readme`, `copy`)
   and give the secret named in `tokenSecret` a token with write access to that repository.

## Manifest `targets.json`

```json
{ "targets": [ {
  "name": "predok-plugin",            // short name on the command line
  "repo": "solvek/predok",            // repository the workflow commits into
  "tokenSecret": "PREDOK_SKILL_TOKEN",// Actions secret of the site repository with a write token for it
  "types": false,                     // copy the .d.mts declarations too (TypeScript targets: true)
  "readme": "skills/predok/scripts/kit/README.md", // where this file goes in the target
  "copy": [ { "from": "src/reports/kit", "to": "skills/predok/scripts/kit" } ]
} ] }
```
