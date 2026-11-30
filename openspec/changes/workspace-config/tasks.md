# Tasks

## 1. Конфіг і розміщення

- [x] 1.1 `src/workspace/config.ts`: схема `imennyk.yaml`, розбір, новий конфіг, запис підпису, перенесення з `operator.yaml`; тести (типові теки, невідоме поле, `predok.token`, дослівне перенесення, зайве поле) проходять
- [x] 1.2 `src/workspace/locate.ts`: пошук кореня, шляхи конфігу (`~/`, відносні, абсолютні), ключ справи, розміщення справи, «шлях чи ключ»; тести проходять

## 2. Сховище

- [x] 2.1 `src/workspace/store.ts` і `src/workspace/fs.ts`: `RawStore`, `CaseCatalog`, дискові реалізації, `wipeRaw`; тести на назви поза сховищем і на обидва каталоги проходять
- [x] 2.2 Гортач на `CaseCatalog` (`src/gortach/server.ts`, `cli.ts`), видалити `src/indexing/raw.ts`; наявні тести Гортача проходять, новий тест — Гортач над робочою текою

## 3. Команди

- [x] 3.1 `src/workspace/local.ts` і `src/credits/local.ts`: робоча тека для CLI, автор із робочої теки; тест на перевагу підпису робочої теки
- [x] 3.2 `src/workspace/cli.ts` (`init`, `show`, `case`, `key`, `--help`, `--json`, коди 0/1/2), скрипт `pnpm workspace`; тест CLI через дочірній процес проходить
- [x] 3.3 `indexing`, `read` (`--from raw`), `familysearch:tree` приймають шлях або ключ і `--workspace`; тест CLI `indexing init` за шляхом і за ключем проходить
- [x] 3.4 Скіл: точка входу `workspace` у `src/skill/build.ts`, `pnpm build:skill`; тест скіла проходить

## 4. Документація

- [ ] 4.1 `docs/overview.md`, `docs/skill.md`, `skills/imennyk/SKILL.md`, `references/workflow.md`, зразок `assets/workspace.sample.yaml`; тест, що зразок розбирається

## 5. Перевірка

- [ ] 5.1 `pnpm typecheck`, `pnpm lint`, `pnpm test` проходять

## Workflow follow-up

- `/opsx:archive` після перевірок; звіт координаторові з трьома рядками для `log.md`.
