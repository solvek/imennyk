# Tasks

## 1. Тести, що падають

- [x] 1.1 `test/indexing/source.test.ts`: період, шифр, типи, нова справа, повтор, конфлікт, сховище зі знімка, справа зі знімка, `pack`-перевірка джерела
- [x] 1.2 `test/dictionary/base.test.ts`: `adoptSource` пише період повними днями й `archive` для сховища без типу
- [x] 1.3 `test/skill/commands.test.ts`: `indexing source-add` у переліку

## 2. Реалізація

- [x] 2.1 `src/indexing/source.ts` (`parsePeriod`, `normalizeCallno`, переліки типів, `addSource`)
- [x] 2.2 `adoptSource`: період і тип сховища
- [x] 2.3 Команда `source-add` у `src/indexing/command.ts` (`--help`, `--json`)

## 3. Документи й скіл

- [x] 3.1 `skills/imennyk/references/workflow.md` («Звірка з криницею»), `references/submit.md`, `SKILL.md`
- [x] 3.2 `pnpm build:skill`

## 4. Перевірка

- [x] 4.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`
