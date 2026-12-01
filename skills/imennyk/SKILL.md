---
name: imennyk
description: Index people in archival documents (metric books, confession lists, revision tales) from scans into a bank — a local SQLite database of persons, events, ties, places and doubts — and review it. Also turns FamilySearch family trees into a bank without living people. Use for «індексувати справу», «прочитати скани», «метрична книга», «сповідний розпис», «ревізька казка», «банка», «банкувати», «Гортач», FamilySearch scans or trees.
license: Apache-2.0
---

# Іменник

Іменник готує дані для заливки в генеалогічну базу: агент читає скани архівної справи і пише все прочитане в **банку** — локальну базу SQLite справи (`case.sqlite`). Банку переглядає людина, а заливають її в базу (наприклад, у криницю Grapa) інструменти тієї бази.

`<скіл>` нижче — тека цього файла. Усі скрипти потребують лише Node.js 24 або новішого; розмітці моделлю (`markup.mjs`) потрібні ще два пакети (див. «Скрипти»).

## Терміни
- **банка** — `case.sqlite` однієї архівної справи: скани, особи, події, зв'язки, атрибути, місця, сумніви, словник справи, прогони.
- **банкувати** — підготувати банку для задачі: отримати скани, прочитати, записати.
- **прогін** — одне читання в банці: одна модель, одна частина справи (парафія).
- **сумнів** — прочитане слово (ім'я, по батькові, прізвище, місце), у якому агент не певен; його переглядає людина.
- **Гортач** — локальний веб для перегляду банки: сумніви, вибірка, відсоток помилок.
- **криниця** — база Grapa, куди банки заливають; Іменник у неї не пише.

## Що прочитати
| Задача | Документ |
|---|---|
| прочитати скани справи в банку (головне) | [references/workflow.md](references/workflow.md) |
| тип документа: будова сторінки, колонки, пастки — **перед** читанням нового типу | [references/document-types/](references/document-types/README.md) |
| переглянути банку, виміряти помилки | [references/review.md](references/review.md) |
| скачати скани з FamilySearch | [references/familysearch-scans.md](references/familysearch-scans.md) |
| дерево FamilySearch у банку | [references/familysearch-tree.md](references/familysearch-tree.md) |
| запакувати банку, надіслати її в Предок, подивитись юніти | [references/submit.md](references/submit.md) |
| скорочення метрик | [references/dictionaries/](references/dictionaries/README.md) |

## Робоча тека
Іменник запускають із **робочої теки** — теки з `imennyk.yaml` ([зразок](assets/workspace.sample.yaml)): автор внеску, тека справ (`cases/`, у ній `<архів>-<шифр>/case.sqlite`) і тека сирих сканів поза git (`raw/<архів>-<шифр>/`). Інструменти знаходять її самі (найближча тека вгору з `imennyk.yaml`, або `--workspace <тека>`, або `$IMENNYK_WORKSPACE`), і тоді справу задають ключем: `indexing.mjs init ДАЖО-1-74-406`. Шлях до теки справи (`./ДАЖО-1-74-406`) працює, як раніше.
- Немає робочої теки — запропонувати людині створити: `node <скіл>/scripts/workspace.mjs init [тека]`; підпис автора переноситься з `operator.yaml` дослівно.
- `workspace.mjs show` — теки, автор і справи; `workspace.mjs case <ключ> --create` — шляхи справи; `workspace.mjs key <архів> <шифр>` — ключ. Усі команди мають `--help` і `--json`.
- Токенів і паролів у робочій теці немає.

## Перед першим прогоном: хто індексує
Кожен прогін записує автора індексування — того, хто запускає Іменник. У робочій теці це `contributor.credit` з `imennyk.yaml`; без неї — локальний файл, один на людину (`~/.config/imennyk/operator.yaml`, або `$XDG_CONFIG_HOME/imennyk/`, або файл з `$IMENNYK_OPERATOR`).
1. `node <скіл>/scripts/indexing.mjs operator` — друкує автора; код виходу 3 — ще не налаштовано.
2. Не налаштовано — **спитати людину**, як її підписати: ім'я і, за бажанням, посилання чи пошту. Не вигадувати й не брати з git чи облікового запису.
3. Записати відповідь одним рядком Markdown: `node <скіл>/scripts/indexing.mjs operator --set "[Ім'я Прізвище](mailto:пошта)"` (або просто ім'я, або `[Ім'я](https://…)`). У робочій теці підпис іде в `imennyk.yaml`.

`run-start` і `familysearch-tree.mjs ingest` без автора відмовляють з цим самим поясненням.

## Скрипти
| Скрипт | Що |
|---|---|
| `node <скіл>/scripts/workspace.mjs <init\|show\|case\|key>` | робоча тека |
| `node <скіл>/scripts/indexing.mjs <команда> <справа> …` | банка: `operator`, `init`, `scans`, `run-start`, `hints`, `ingest`, `compact`, `source`, `sample`, `run-report`, `merge`, `dump`; `<справа>` — тека справи або ключ справи робочої теки |
| `node <скіл>/scripts/gortach.mjs [--root <корінь справ>]` | Гортач; без `--root` — справи робочої теки |
| `node <скіл>/scripts/familysearch-tree.mjs <fetch\|ingest> <справа>` | дерево FamilySearch у банку |
| `node <скіл>/scripts/imennyk.mjs <login\|logout\|status> [--json]` | вхід у Предок; `login` відкриває браузер, і входить у ньому сама людина; `logout` відкликає дозвіл на сервері, коли може |
| `node <скіл>/scripts/imennyk.mjs <pack\|submit\|units> …` | `pack <справа>` — перевірити банку й зібрати пакет; `submit <пакет>` — надіслати в Предок (умови показує людині); `units` — стан юнітів і внески; [references/submit.md](references/submit.md) |
| `node <скіл>/scripts/imennyk.mjs dictionary <pull\|list> <справа> …` | знімки словників Предка для справи: `pull <справа> <P…>` — прізвища, місця й справи місця (безкоштовно, але не більше 20 нових пар на добу, далі код 5); `list` — що є; [references/workflow.md](references/workflow.md#звірка-з-криницею-перед-читанням) |
| `node <скіл>/scripts/markup.mjs <run\|lines\|crop> <справа> …` | розмітка моделлю: рядки сканів справи в банку (`run`), рядки скана з id для читання (`lines`, без пакетів), вирізка сегмента в JPEG (`crop`); модель іде зі скілом (`assets/blla.onnx`); потрібні ще `onnxruntime-node` і `sharp` у теці середовища — без них скрипт друкує, яку команду виконати |
| `node <скіл>/scripts/scan-crops/crops.mjs <скан.jpg> <тека>` | смуги розвороту з лінійкою; потрібен ImageMagick (`magick`) |
| `node <скіл>/scripts/familysearch-scan/*.mjs` | скани FamilySearch; потрібні Chrome на `127.0.0.1:9222` і ImageMagick |

Скрипт без аргументів друкує, як ним користуватися.

## Правила
- **Агент не пише SQL.** Читання скана — JSON (або компактна нотація сповідки), який перевіряє й пише `indexing.mjs ingest`. Помилку схеми виправляють у читанні, а не обходять.
- **Читати зі скана**, збільшеними фрагментами; нічого не домислювати; написання — як у документі.
- **Сумнів — лише про слово**, з варіантами; у полях імен — найімовірніший повний варіант, без `?` і `…`.
- **Розмічений скан — читання з розміткою:** подія вказує на запис із рядків моделі, особа — на свій рядок, ім'я з боксом — на слово ([workflow.md](references/workflow.md#читання-з-розміткою)).
- **Словники — лише свої для справи.** Словник справи — у банці; під ним — знімки Предка в теці справи (`dictionaries/`), якщо їх узяли; глобальних словників немає. Підказки — `indexing.mjs hints`; слово справи перекриває слово знімка.
- **З дерев живих не пишемо.** Особа, про яку невідомо, чи вона жива, у банку не потрапляє й називається у звіті.
- **Банки й скани справжніх справ** містять імена людей: вони лежать у теці справ користувача, а не в публічних репозиторіях.
- **Автор у кожному прогоні.** Зразки — [assets/workspace.sample.yaml](assets/workspace.sample.yaml) (робоча тека) і [assets/operator.sample.yaml](assets/operator.sample.yaml) (файл автора без робочої теки).
