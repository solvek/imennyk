# Tasks

## 1. Тести, що падають

- [ ] 1.1 `test/indexing/source.test.ts`: період, шифр, типи, нова справа, повтор, конфлікт, сховище зі знімка, справа зі знімка, `pack`-перевірка джерела
- [ ] 1.2 `test/dictionary/base.test.ts`: `adoptSource` пише період повними днями й `archive` для сховища без типу
- [ ] 1.3 `test/skill/commands.test.ts`: `indexing source-add` у переліку

## 2. Реалізація

- [ ] 2.1 `src/indexing/source.ts` (`parsePeriod`, `normalizeCallno`, переліки типів, `addSource`)
- [ ] 2.2 `adoptSource`: період і тип сховища
- [ ] 2.3 Команда `source-add` у `src/indexing/command.ts` (`--help`, `--json`)

## 3. Документи й скіл

- [ ] 3.1 `skills/imennyk/references/workflow.md` («Звірка з криницею»), `references/submit.md`, `SKILL.md`
- [ ] 3.2 `pnpm build:skill`

## 4. Перевірка

- [ ] 4.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`
