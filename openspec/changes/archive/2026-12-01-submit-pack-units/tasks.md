# Tasks

## 1. Ядро пакета

- [x] 1.1 `src/submit/zip.ts`: запис і читання zip без залежностей — тести обігу, детермінізму, відмов
- [x] 1.2 `src/indexing/db.ts` (`schemaObjects`), `src/submit/check.ts`: перевірки розділу 4 контракту — тести кожної причини
- [x] 1.3 `src/submit/pack.ts`, `manifest.ts`, `package.ts`: знімок `VACUUM INTO`, маніфест, суми, читання пакета — тести складу, v18 без міграції, версії, порога вибірки, роботи без чисел сервера

## 2. Команди

- [x] 2.1 `src/predok/io.ts`, `command.ts`: таблиця команд (місце для `dictionary pull` D2), порти терміналу й робочої теки
- [x] 2.2 `pack`, `submit`, `units` у `src/predok/commands/` і `submissions.ts`: згода, внесок, вивантаження без токена, підтвердження, помилки з кодом 5, відмова за юнітами з кодом 4 — тести проти підставного сервера
- [x] 2.3 Відкликання в `logout` (`oauth.ts`, `discovery.ts`) — тести: адреса є, адреси немає, сервер відповів помилкою, сервер недоступний
- [x] 2.4 Тест «токен не виходить назовні» для нових команд

## 3. Скіл і документи

- [x] 3.1 `skills/imennyk/references/submit.md`, рядки в `SKILL.md`; `pnpm build:skill`
- [x] 3.2 `docs/overview.md`
- [x] 3.3 `pnpm typecheck`, `pnpm lint`, `pnpm test` проходять
