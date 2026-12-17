## 1. Виведення імен

- [x] 1.1 `deriveNames` у `src/indexing/derive-names.ts`: діти батька, діти лише матері, дружина, брат і незаміжня сестра голови; нотатка `note`, без `name_mention`; повторний запуск нічого не змінює.
- [x] 1.2 `compactIntoRun` виводить імена прогону після кожного скана; команда `indexing derive-names`.
- [x] 1.3 `caseHints` не рахує виведених частин.
- [x] 1.4 Тести з вигаданими людьми: кожне правило, вдова, незмінність прочитаного, повторний запуск, `compact` і продовжений двір.

## 2. Документи

- [x] 2.1 `skills/imennyk/references/document-types/confession.md`, `SKILL.md`, `docs/derived-names.md`, `docs/batch-reading.md`.

## 3. Перевірка

- [x] 3.1 `pnpm build:skill`; `pnpm typecheck`, `pnpm lint`, `pnpm test`.
