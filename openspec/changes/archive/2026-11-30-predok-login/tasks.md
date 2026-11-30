# Tasks

## 1. Бібліотека

- [x] 1.1 `src/predok/errors.ts`, `pkce.ts`, `discovery.ts`, `oauth.ts`: адреси, PKCE S256, реєстрація, адреса авторизації, обмін і оновлення — тести проти підставного сервера (`test/predok/`) зелені
- [x] 1.2 `src/predok/credentials.ts` і `file-store.ts`: схема, шлях у `$XDG_CONFIG_HOME/imennyk/predok.json`, атомарний запис 0600, блокування — тест прав файла й пошкодженого файла
- [x] 1.3 `src/predok/loopback.ts` і `login.ts`: потік входу — тести успіху, відмови людини, чужого state, `invalid_grant`, сервера без S256
- [x] 1.4 `src/predok/client.ts`: токен доступу, оновлення під блокуванням, MCP `initialize`/`tools/call`, відмова за балами, «забагато одночасних», адреса вивантаження — тести простроченого й відкликаного токена, одночасного оновлення, `401` з повтором

## 2. CLI і скіл

- [x] 2.1 `src/predok/cli.ts` з `login`, `logout`, `status`, `--help`, `--json`, кодами виходу; скрипт `imennyk` у `package.json` — тест CLI підпроцесом проти підставного сервера
- [x] 2.2 Тест «токен не виходить назовні»: stdout, stderr і файли робочої теки після `login`/`status`/`logout` і невдалого входу не містять жодного виданого токена
- [x] 2.3 Точка входу `imennyk` у `src/skill/build.ts`, `pnpm build:skill` — тест збігу скриптів і тест `imennyk.mjs login --help` у теці без `node_modules`

## 3. Документи й перевірки

- [x] 3.1 `docs/overview.md`: рядок про вхід і файл `predok.json`; `docs/skill.md` — новий скрипт `imennyk.mjs`
- [x] 3.2 `pnpm typecheck`, `pnpm lint`, `pnpm test` проходять

## Workflow follow-up

- `/opsx:archive` після виконання завдань
