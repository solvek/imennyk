---
name: imennyk
description: Index people in archival documents (metric books, confession lists, revision tales) from scans into a bank — a local SQLite database of persons, events, ties, places and doubts — and review it. Also turns FamilySearch family trees into a bank without living people. Use for «індексувати справу», «прочитати скани», «метрична книга», «сповідний розпис», «ревізька казка», «банка», «банкувати», «Гортач», FamilySearch scans or trees.
license: Apache-2.0
---

# Іменник

Іменник готує дані для заливки в генеалогічну базу: агент читає скани архівної справи і пише все прочитане в **банку** — локальну базу SQLite справи (`bank.sqlite`). Банку переглядає людина, а заливають її в базу (наприклад, у ддб) інструменти тієї бази.

`<скіл>` нижче — тека цього файла. Усі скрипти потребують лише Node.js 24 або новішого; розмітці моделлю (`markup.mjs`) потрібні ще два пакети (див. «Скрипти»).

## Терміни
- **банка** — `bank.sqlite` однієї архівної справи: скани, особи, події, зв'язки, атрибути, місця, сумніви, словник справи, прогони.
- **банкувати** — підготувати банку для задачі: отримати скани, прочитати, записати.
- **прогін** — одне читання в банці: одна модель, одна частина справи (парафія).
- **сумнів** — прочитане слово (ім'я, по батькові, прізвище, місце), у якому агент не певен; його переглядає людина.
- **Гортач** — локальний веб для перегляду й пошуку в банках: скани з розміткою й транскрипцією, люди, події, зв'язки, місця, сумніви, перевірка людей і відсоток помилок.
- **ддб** — генеалогічна база даних Предка, куди заливають банки; Іменник у неї не пише.

## Шлях від справи до банки: що прочитати на якому кроці
| Крок | Документ |
|---|---|
| 0. Де працюємо, хто індексує (автор у кожному прогоні) | [references/workspace.md](references/workspace.md) |
| 1. Скани: скачати з FamilySearch (за потреби) | [references/familysearch-scans.md](references/familysearch-scans.md) |
| — або скани вже в теці людини: індексувати з неї, посилання визначити й перевірити | [references/local-scans.md](references/local-scans.md) |
| 2. Розмітка рядків моделлю (необов'язково) | [references/markup.md](references/markup.md) |
| 3. Словники Предка для справи (необов'язково, потрібен вхід) | [references/dictionaries.md](references/dictionaries.md) |
| 4. Читання й запис у банку (головне) | [references/workflow.md](references/workflow.md) |
| — велика справа короткими сесіями ([Ordo](https://github.com/solvek/ordo)): модель для читання, правила наряду | [references/long-runs.md](references/long-runs.md) |
| — тип документа: будова сторінки, колонки, пастки — **перед** читанням нового типу | [references/document-types/](references/document-types/README.md) |
| — дерево FamilySearch у банку (замість сканів) | [references/familysearch-tree.md](references/familysearch-tree.md) |
| — скорочення метрик | [references/dictionaries/](references/dictionaries/README.md) |
| 5. Перегляд людиною: сумніви, перевірка людей, відсоток помилок | [references/review.md](references/review.md) |
| 6. Пошук у справах; експорт справи в GLX (проба) | [references/search.md](references/search.md), [references/export.md](references/export.md) |
| 7. Вхід у Предок, надсилання банки, юніти | [references/predok-login.md](references/predok-login.md), [references/submit.md](references/submit.md) |
| Що працює без Предка, а що ні | [references/offline.md](references/offline.md) |

**Предок необов'язковий.** Без входу й мережі працюють кроки 0–6 (Гортач із пошуком і експорт у GLX теж): справа індексується, переглядається й шукається без жодного знімка словника. Предок потрібен лише для словників, надсилання й юнітів — [references/offline.md](references/offline.md).

## Скрипти
**CLI відповідає англійською** (повідомлення, помилки, попередження, тексти в `--json`); з людиною говори її мовою й переказуй відповідь команди своїми словами. Кожна можливість — команда зі `--help`; усі, що друкують результат, мають `--json` (один об'єкт JSON на stdout). Скрипт без аргументів чи з `--help` друкує, як ним користуватися. `<справа>` — ключ справи робочої теки або тека справи. Усі скрипти потребують лише Node.js 24 або новішого; розмітці потрібні ще два пакети ([references/markup.md](references/markup.md)).

| Скрипт | Що | Документ |
|---|---|---|
| `node <скіл>/scripts/workspace.mjs <init\|show\|case\|key>` | робоча тека, шляхи й ключі справ | [workspace.md](references/workspace.md) |
| `node <скіл>/scripts/indexing.mjs <команда> <справа> …` | банка: `operator`, `init`, `scans`, `run-start`, `ingest`, `compact`, `hints`, `source`, `source-add`, `run-report`, `households`, `merge`, `dump` (`dump` без `--json`: дамп і є результат) | [workflow.md](references/workflow.md) |
| `node <скіл>/scripts/markup.mjs <run\|lines\|crop> <справа> …` | рядки сканів моделлю; рядки скана з id для читання; вирізка сегмента | [markup.md](references/markup.md) |
| `node <скіл>/scripts/read-batch.mjs <prepare\|accept> <справа> …`, `read-batch.mjs recheck <prepare\|accept> …` | сповідки пакетом Message Batches API: `prepare` — файл запитів сканів, `accept` — результати пакета в прогін (`--files-only` — лише файли); `recheck prepare` і `recheck accept` — другий прохід: підозрілі рядки наново з вирізок за рядками розмітки, виправлення у файли; надсилає пакети окремий виконавець; потрібен `sharp`, як розмітці | [batch-reading.md](references/batch-reading.md) |
| `node <скіл>/scripts/gortach.mjs [--root <корінь справ>]` | Гортач (довідка — `references/review.md`) — перегляд і пошук усіх даних банок робочої теки: скани з накладеною розміткою й транскрипцією, люди, події, зв'язки, місця; плюс сумніви й відсоток помилок. `--help` друкує параметри. Довготривалий сервер, `--json` не має | [review.md](references/review.md) |
| `node <скіл>/scripts/export.mjs glx <справа> <тека>` | ПРОБА: пише банку справи як архів GLX (GenealogiX) у нову теку; лише читає банку; `--json`, `--biological-parents`; не для банки дерева FamilySearch | [export.md](references/export.md) |
| `node <скіл>/scripts/search.mjs <build\|status\|find\|remove> …` | пошук у справах | [search.md](references/search.md) |
| `node <скіл>/scripts/imennyk.mjs <login\|logout\|status> [--json]` | вхід у Предок; `login` відкриває браузер, і входить у ньому сама людина | [predok-login.md](references/predok-login.md) |
| `node <скіл>/scripts/imennyk.mjs dictionary <pull\|list> <справа> …` | знімки словників Предка для справи | [dictionaries.md](references/dictionaries.md) |
| `node <скіл>/scripts/imennyk.mjs <pack\|submit\|units> …` | пакет банки, надсилання в Предок, юніти | [submit.md](references/submit.md) |
| `node <скіл>/scripts/familysearch-tree.mjs <fetch\|ingest> <справа>` | дерево FamilySearch у банку | [familysearch-tree.md](references/familysearch-tree.md) |
| `node <скіл>/scripts/scan-crops/crops.mjs <скан.jpg> <тека>` | смуги розвороту з лінійкою; потрібен ImageMagick (`magick`) | [workflow.md](references/workflow.md) |
| `node <скіл>/scripts/familysearch-scan/*.mjs` | скани FamilySearch; потрібні Chrome на `127.0.0.1:9222` і ImageMagick | [familysearch-scans.md](references/familysearch-scans.md) |

## Правила
- **Агент не пише SQL.** Читання скана — JSON (або компактна нотація сповідки), який перевіряє й пише `indexing.mjs ingest`. Помилку схеми виправляють у читанні, а не обходять.
- **Читати зі скана**, збільшеними фрагментами; нічого не домислювати; написання — як у документі.
- **Сумнів — лише про слово**, з варіантами; у полях імен — найімовірніший повний варіант, без `?` і `…`.
- **Розмічений скан — читання з розміткою:** подія вказує на запис із рядків моделі, особа — на свій рядок, ім'я з боксом — на слово ([workflow.md](references/workflow.md#читання-з-розміткою)).
- **Словники — лише свої для справи.** Словник справи — у банці; під ним — знімки Предка в теці справи, якщо їх узяли ([dictionaries.md](references/dictionaries.md)); глобальних словників немає. Слово справи перекриває слово знімка.
- **Автор у кожному прогоні.** `indexing.mjs operator` ще не налаштовано (код 3) — спитай людину, як її підписати; не вигадуй ([workspace.md](references/workspace.md#хто-індексує)).
- **З дерев живих не пишемо.** Особа, про яку невідомо, чи вона жива, у банку не потрапляє й називається у звіті.
- **Банки й скани справжніх справ** містять імена людей: вони лежать у теках користувача, а не в публічних репозиторіях.
- **Предок: слова сервера, не пам'ять скіла.** Версії банки, пороги якості, межі словників і юніти агент бере з відповіді команди чи сервера. Відмову за юнітами (код 4) і межу словників (код 5) не повторюй і не обходь — поясни людині за відповіддю. Юнітів за внески скіл не обіцяє. Токени й паролі не читай і не проси: вхід робить людина.
- **Предок ще не приймає банки Іменника цієї версії** (`pack` відмовляє з причиною `version`): поясни це людині й продовжуй працювати з банкою без надсилання — [submit.md](references/submit.md).
