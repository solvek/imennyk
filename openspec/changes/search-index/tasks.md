# Tasks

## 1. Нормалізація тексту

- [x] 1.1 `src/search/text.ts`: `words(text)`, `skeleton(word)`, `matchQuery(query)`; тести `test/search/text.test.ts` на регістр, наголоси, апострофи, `Ковальчук`/`Ковалчук`/`Kowalczuk`/`Kovalchuk`, `Марія`/`Maria`/`Marja`, старі літери (`ѣ`, `ъ`), відсутність синтаксису FTS5 у запиті

## 2. Ядро індексу

- [x] 2.1 `src/search/source.ts`: запити до банки (люди, місця, події, сегменти) у визначеному порядку й відбиток SHA-256; тест: відбиток стійкий і міняється з виправленням прізвища, але не з `run.note`
- [x] 2.2 `src/search/index.ts`: `buildIndex`, `indexState`, `searchIndex`, `searchCase`, `IndexNotFresh`; тести на вигаданій справі: людина за варіантом, місце, подія, рядок транскрипції, лише один вид, точний збіг вище, банка не змінилась, видалити й побудувати знову — ті самі результати, застарілий індекс відмовляє
- [x] 2.3 `src/search/cases.ts`: `IndexStore`, `SearchCases`, `searchCases` з `build: 'missing-or-stale' | 'never'`; тести: дві справи, пропущена застаріла справа, відбудова, справа без банки

## 3. Сховище на диску й CLI

- [x] 3.1 `src/search/fs.ts`: `diskIndexStore` (`.index/search.sqlite`, `.index/.gitignore`); тест у тимчасовій теці
- [x] 3.2 `src/search/command.ts` і `src/search/cli.ts`: `build`, `status`, `find`, `remove`, `--help`, `--json`, коди 0/1/2; скрипт `search` у `package.json`; тести команди в процесі тесту
- [x] 3.3 Точка входу `search` у `src/skill/build.ts`, `pnpm build:skill`; тест скіла `search.mjs find --help`

## 4. Документація й вимір

- [x] 4.1 `docs/search.md` (де індекс, що шукається, застарілість, CLI, інтерфейс для G2), рядок в `docs/overview.md`, довідник скіла (`skills/imennyk/references/` — коротко про `search.mjs`)
- [x] 4.2 Вимір на вигаданій справі з кількома тисячами людей: час побудови, час перевірки стану, розмір файла (скрипт поза `src/`, результат — у звіті й нотатці)
- [x] 4.3 `pnpm typecheck`, `pnpm lint`, `pnpm test` — зелені

## Workflow follow-up

- Заархівувати зміну (`/opsx:archive`) і закомітити.
- Нотатка для G2 у теці нотаток сесій.
