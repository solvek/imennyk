## 1. Сховище теки людини

- [x] 1.1 `src/workspace/local-scans.ts`: схема `scans.yaml` (`folder`, `name`), `parseLocalScans`, `scanFileName`. Перевірка: тести — FamilySearch-ім'я з виразом, без виразу, провідні нулі, `jpeg`, хибний вираз, невідоме поле.
- [x] 1.2 `fs.ts`: `localScansStore` (лише читання, дублікати — помилка), `caseRaw` (вибір за `scans.yaml`, тека відносно теки справи чи `~/`), `readOnly` у `RawStore`; каталог справ через `caseRaw`. Перевірка: тести — перелік, читання, відмова запису й видалення, дублікати, вибір сховища.
- [x] 1.3 Команди через `caseRaw`: розмітка, `read` (і `pathOf`), пакетне читання, перевірка, дерево FamilySearch. Перевірка: наявні тести зелені; тест розмітки чи читання на справі з `scans.yaml`.

## 2. `indexing scans` з файлів

- [x] 2.1 `completeScans` і виклик у `indexing scans`. Перевірка: тести — `{name, url}` отримує розмір і MD5 з файла теки людини; запис без файла й розміру відмовляє; повний запис не змінюється.

## 3. Гортач

- [x] 3.1 Кнопка «Витерти скани» лише для сховища, що не `readOnly`; POST витирання відмовляє для теки людини. Перевірка: тест — зображення з теки людини віддається, кнопки немає, файли після запиту на місці.

## 4. Документація

- [x] 4.1 `skills/imennyk/references/local-scans.md`; посилання з `workflow.md`, `workspace.md`, `SKILL.md`; `docs/skill.md`. `pnpm build:skill`.

- [x] 4.2 `workspace case` друкує теку людини (`scans:`, у `--json` — поле `scans`), коли є `scans.yaml`. Перевірка: тест CLI.

## 5. Перевірка

- [x] 5.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`.
