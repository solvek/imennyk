## 1. Копія

- [x] 1.1 `src/shared/` записано командою `pnpm predok shared:copy imennyk <каталог>` сайту
- [x] 1.2 Реекспорти в `src/living.ts`, `src/indexing/attribute-types.ts`, `src/gortach/html.ts`
- [x] 1.3 ESLint і Prettier виключають `src/shared/`; `AGENTS.md`
- [x] 1.4 `pnpm build:skill`, перезібрані скрипти скіла

## 2. Перевірка

- [x] 2.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`
- [x] 2.2 Скасовано 2026-12-16: бібліотека переїхала в публічний `solvek/predok-commons`; замість копії `src/shared/` — залежність `@predok/commons` за тегом, секрет `IMENNYK_SHARED_TOKEN` не потрібен
