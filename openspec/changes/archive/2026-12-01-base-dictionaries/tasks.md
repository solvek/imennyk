# Tasks

## 1. Знімок і сховище

- [x] 1.1 `src/dictionary/snapshot.ts`: розбір gzip-файла знімка (заголовок, `surname`, `place`, `repository`, `source`; невідомі `t` і поля пропускаються) і `ddbNumber` за правилом публічних id; тести на вигаданих знімках
- [x] 1.2 `src/dictionary/store.ts` (інтерфейс `SnapshotStore`, покажчик `pulls.json` зі схемою) і `src/dictionary/fs.ts` (дискова реалізація в `<справа>/dictionaries/`)
- [x] 1.3 `src/dictionary/base.ts`: `loadBase(store)` — останній знімок кожної пари; порожня база без знімків

## 2. Витягування

- [x] 2.1 Клієнт Предка: відмова з `dictionary_limit` → `PredokError("rejected", …, {reason: "dictionary_limit"})`; тест клієнта
- [x] 2.2 `src/dictionary/pull.ts`: доба за Києвом, виклик інструмента, пропуск тієї самої версії, `GET`, звірка `size` і `sha256`, запис лише після звірки
- [x] 2.3 `src/predok/commands/dictionary.ts` (`pull`, `list`, `--kind`, `--force`, `--json`, `--help`) і рядок у `COMMANDS`, `OPTIONS`, `USAGE`
- [x] 2.4 Підставний Предок віддає файли; тести CLI: успіх, повтор за добу без виклику, розбіжність суми, межа з кодом 5, втрачений вхід, `list`, неправильне місце

## 3. Шар під словником справи

- [x] 3.1 `caseHints(db, {kind, base})`: базові записи під записами справи; тести «без знімка як раніше» і «запис справи перекриває»
- [x] 3.2 `ingestReading(db, runId, reading, {base})`: відповідність місць у `ddb_map`; тести однозначного й неоднозначного збігу
- [x] 3.3 `adoptSource(db, base, id)` і команда індексування `source <справа> <S…>`; тест повтору без двійника
- [x] 3.4 CLI індексування (`hints`, `ingest`, `compact`) і читання (`read`) беруть базу з теки справи; тест вирівнювання прізвища за знімком

## 4. Документи й скіл

- [x] 4.1 `skills/imennyk/SKILL.md` і `references/` (робочий процес): `dictionary pull`, `source`
- [x] 4.2 `docs/overview.md`: стан етапу словників
- [x] 4.3 `pnpm build:skill`

## 5. Перевірка

- [x] 5.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`
