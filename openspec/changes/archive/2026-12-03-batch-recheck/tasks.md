# Tasks

## 1. Тести спершу

- [x] 1.1 `test/read/recheck.test.ts`: розбір файла, позначення (словник, частоти, імена, сумніви, двір, сусідні двори, вік), кандидати, групи й плитки, запит, план
- [x] 1.2 `test/read/recheck-accept.test.ts`: виправлення полів, тексту й сумнівів, `pass1/`, конфлікт, «уже», ключ без відповіді, зламаний рядок, вартість
- [x] 1.3 `test/read/batch-accept.test.ts`: `filesOnly`
- [x] 1.4 `test/read/batch-command.test.ts`: `recheck prepare` і `recheck accept` у теці, `accept --files-only`

## 2. Код

- [x] 2.1 `src/read/recheck.ts` (розбір, позначення, кандидати, групи, плитки, запит, план)
- [x] 2.2 `src/read/recheck-accept.ts` (прийом у файли, звіт)
- [x] 2.3 `src/read/batch-node.ts` (вирізки з мітками ключів), `batch-accept.ts` (`filesOnly`), `batch-command.ts` (`recheck`), `pnpm build:skill`

## 3. Документи

- [x] 3.1 `docs/batch-reading.md`: хід роботи з другим проходом, контракт, вимір на 98–101 і 336
- [x] 3.2 `skills/imennyk/references/batch-reading.md`, `docs/overview.md`

## 4. Перевірка

- [x] 4.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`
