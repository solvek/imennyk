# Скіл Іменника: будова, збирання, встановлення

Іменник поставляється агентам як скіл `skills/imennyk/`: тека, яку інсталятор скілів бере з GitHub як є і яка працює лише з Node.js 24, без `pnpm install` і без TypeScript. Усе, що потрібно для розробки, лишається поза нею.

## Що де
| Де | Для кого | Що |
|---|---|---|
| `skills/imennyk/SKILL.md` | агент | короткий вхід: терміни, що прочитати на якому кроці, таблиця скриптів, правила |
| `skills/imennyk/references/` | агент | по файлу на тему: `workspace.md`, `predok-login.md`, `dictionaries.md`, `markup.md`, `workflow.md` (читання), `review.md` (Гортач), `search.md`, `export.md` (експорт у GLX), `submit.md` (надсилання й юніти), `offline.md` (робота без Предка), `long-runs.md` (велика справа нарядом Ordo, модель для читання), FamilySearch, типи документів, довідка для читання |
| `skills/imennyk/scripts/*.mjs`, `migrations/` | агент | **зібрані** з `src/` CLI (`indexing`, `gortach`, `familysearch-tree`, `workspace`, `imennyk`, `markup`, `read-batch`, `search`, `export`) і спільні chunk-и; міграції банки поруч |
| `skills/imennyk/scripts/familysearch-scan/`, `scan-crops/` | агент | помічники, перенесені з Предка як є (Chrome по CDP, ImageMagick); переписуються на етапі 3 |
| `skills/imennyk/assets/` | людина, `markup.mjs` | зразки `imennyk.yaml` (робоча тека) і `operator.yaml`; модель розмітки `blla.onnx` з описом походження (`blla.onnx.md`) |
| `.claude-plugin/` | Claude Code | `plugin.json` і `marketplace.json`: репозиторій — маркетплейс з одним плугіном `imennyk` |
| `src/`, `test/`, `openspec/`, `docs/` | розробник | код, тести, специфікації, мета й етапи |

## Збирання
```bash
pnpm build:skill
```
`src/skill/build.ts` збирає esbuild-ом вісім CLI в ES-модулі з `zod` і `yaml` усередині (спільне — у `chunk-*.mjs`) і копіює міграції. Без мінімізації й часу збирання, тож той самий код дає той самий текст. Зібрані файли комітимо разом зі зміною в `src/`: `pnpm test` падає, коли вони розійшлися з кодом, і називає застарілий файл.

`sharp` і `onnxruntime-node` у збірку не входять (нативний код однієї платформи, десятки мегабайтів): їх потребує лише розмітка, і `markup.mjs` бере їх із теки середовища, яку людина ставить однією командою `npm install --prefix …` ([markup.md](markup.md)); `read-batch.mjs prepare` бере звідти ж `sharp` для вирізок ([batch-reading.md](batch-reading.md)). Решта скриптів і довідки обох команд працюють без них. `@anthropic-ai/sdk` — лише типи запитів і результатів пакета: у збірці його коду немає, Іменник API не викликає.

## Робоча тека
Тека з `imennyk.yaml`, з якої запускають Іменник: `version: 1`, `contributor.credit`, `cases` (тека справ, типово `cases`), `raw` (тека сирих сканів, типово `raw`, поза git), необов'язково `predok.mcp` (адреса MCP Предка, `docs/changes/contracts/predok-api.md`). Шляхи — відносні до робочої теки, абсолютні або від `~/`. Невідоме поле — помилка: так у конфіг не потрапить токен (вхід живе в `~/.config/imennyk/`).

- **Пошук:** `--workspace <тека>`, далі `$IMENNYK_WORKSPACE`, далі найближча тека вгору з `imennyk.yaml`; названа тека без файла — помилка.
- **Справа:** ключ `<архів>-<шифр>` (літери, цифри, `-`, `_`, `.`); банка — `<cases>/<ключ>/bank.sqlite` (стару `case.sqlite` перша команда над справою перейменовує), а `scans.yaml` поруч направляє сирі файли справи в теку людини (`references/local-scans.md`), сирі скани — `<raw>/<ключ>/`. Аргумент справи команд — шлях, коли така тека є, коли в ньому є `/` або коли робочої теки немає; інакше ключ.
- **Сховище як інтерфейс:** Гортач, `read --from raw` і дерево FamilySearch працюють через `RawStore` і `CaseCatalog` (`src/workspace/store.ts`); дискова реалізація — `src/workspace/fs.ts`, її передає CLI. Банка лишається локальним файлом, бо так її відкриває `node:sqlite`.
- **Команда** `workspace` (`pnpm workspace`, `workspace.mjs` скіла): `init`, `show`, `case`, `key`; `--help`, `--json`, коди виходу 0/1/2. `init` переносить підпис з `operator.yaml` дослівно, не чіпає сам файл і відмовляє, якщо в ньому є інші поля.

## Автор індексування
Кожен прогін пише в банку автора (`run.operator`): у робочій теці — `contributor.credit` з `imennyk.yaml`, інакше рядок Markdown з `operator.yaml` людини, що запускає Іменник. Файл локальний, поза справами: `$IMENNYK_OPERATOR`, інакше `$XDG_CONFIG_HOME/imennyk/operator.yaml`, інакше `~/.config/imennyk/operator.yaml`. Коли підпису немає ніде, `run-start` і `familysearch-tree ingest` відмовляють з поясненням, а агент питає людину й пише відповідь `indexing operator --set "<підпис>"` (у робочій теці — в `imennyk.yaml`). Правила — `src/credits/operator.ts`.

## Кожна можливість — команда
Власного MCP-сервера в Іменнику немає: кожна можливість — команда CLI з `--help`, `--json` (на stdout один об'єкт JSON) і кодами виходу; скіл — один зі споживачів. Нову команду додають як функцію `run<Назва>(argv, io)` у `src/<модуль>/command.ts`, а `cli.ts` лише передає їй процес. Тест `test/skill/commands.test.ts` обходить команди всіх CLI в одному процесі й перевіряє: `--help` є в кожної, `--json` — у кожної, що друкує результат (виняток — довготривалі `gortach` і `read`, причина записана в тесті), кожну команду скрипта, що йде зі скілом, названо в `SKILL.md` чи `references/`, а скіл не називає команд, яких немає. Окремі тести скіла: посилання не виходять за теку скіла, у тексті немає слова «бали» й чисел юнітів чи меж Предка (їх бере з відповіді сервера агент, не з пам'яті скіла).

## Встановлення
Claude Code:
```
/plugin marketplace add solvek/imennyk
/plugin install imennyk@imennyk
```
Інші агенти, що ставлять скіли з GitHub, беруть теку `skills/imennyk/` (наприклад, `npx skills add solvek/imennyk`). Можна й скопіювати її в теку скілів агента (`~/.claude/skills/imennyk/`).

## Версії
Версія Іменника — одне число в `package.json`, те саме в `.claude-plugin/plugin.json` (тест стежить, щоб вони збігались; у `.claude-plugin/marketplace.json` версії немає). Її несе маніфест пакета (`tool.version`) і зібрані скрипти скіла (`src/version.ts`). Піднімають, коли змінюється поведінка скіла чи схема банки; перша спільна версія — 0.3.0.
