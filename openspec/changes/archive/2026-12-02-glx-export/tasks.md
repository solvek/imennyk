# Tasks

## 1. Ядро

- [x] 1.1 `src/export/glx.ts`: `exportGlx`, `exportGlxReport`, `BANK_COVERAGE`
- [x] 1.2 Тести `test/export/glx.test.ts` на вигаданій справі: детермінованість, цілі посилання, перелік таблиць, ролі, сумніви, прямокутники, дати, пропущені події

## 2. Команда

- [x] 2.1 `src/export/command.ts`, `src/export/cli.ts`, скрипт `export` у `package.json` і `src/skill/build.ts`, `pnpm build:skill`
- [x] 2.2 Тести `test/export/command.test.ts`: запис у нову теку, відмова для непорожньої теки й банки іншої версії, довідка

## 3. Документація й перевірка

- [x] 3.1 Звіт `docs/changes/g3-glx-export.md`; рядки для `SKILL.md` і `docs/overview.md` — у звіті сесії (їх вносить K2)
- [x] 3.2 `glx validate` на експорті вигаданої справи (руками, не в тестах)
- [x] 3.3 `pnpm typecheck`, `pnpm lint`, `pnpm test`
