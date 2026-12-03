# Tasks

## 1. Тести спершу

- [x] 1.1 `test/indexing/compact-run.test.ts`: `cont -`, `place -`, `section -` з банки; помилки без попереднього; дружина продовженого голови з банки
- [x] 1.2 `test/read/confession-batch.test.ts`: план вирізок (смуги, колонка з перекриттям, межі зображення, рядки моделі), лінійка й id, `custom_id`, інструкції, об'єкт запиту
- [x] 1.3 `test/read/batch-accept.test.ts`: порядок сканів, зупинка й продовження, виправлений файл, `--overwrite`, відмова, обрізана відповідь, прострочений і невідомий, чужий `scan`, токени й вартість
- [x] 1.4 `test/read/batch-command.test.ts`: `prepare` зі вставною вирізалкою і з `sharp`, `accept` у теку, помилки аргументів
- [x] 1.5 `test/skill/commands.test.ts`: `read-batch prepare` і `accept`

## 2. Код

- [x] 2.1 `src/indexing/compact.ts`: `-` у `cont`, `place`, `section`; `src/indexing/compact-run.ts` і `indexing compact` через нього
- [x] 2.2 `src/read/confession-batch.ts`, `prices.ts`, `batch-accept.ts`, `batch-node.ts`, `batch-command.ts`, `batch-cli.ts`
- [x] 2.3 `src/skill/build.ts`, `package.json` (`read-batch`, `@anthropic-ai/sdk`), `pnpm build:skill`

## 3. Документи

- [x] 3.1 `docs/batch-reading.md`: хід роботи, контракт файлів, запит, відповідь, прийом, вартість
- [x] 3.2 `skills/imennyk/references/batch-reading.md`, `SKILL.md`, `references/workflow.md`, `document-types/confession.md` (`-`)
- [x] 3.3 `docs/markup.md` («Чого ще немає»), `docs/skill.md`, `docs/overview.md`

## 4. Перевірка

- [x] 4.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`
