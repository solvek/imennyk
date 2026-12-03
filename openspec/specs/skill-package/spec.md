# skill-package Specification

## Purpose
Як Іменник поставляється агентам ШІ: тека скіла, яку ставлять з GitHub і яка працює без збирання, з документами для агента й скриптами, узгодженими з кодом репозиторію.

## Requirements

### Requirement: Тека скіла
Репозиторій MUST мати теку `skills/imennyk/` з `SKILL.md`, у шапці якого є `name: imennyk` і `description`. Усе, на що посилається `SKILL.md` (документи, скрипти, зразки), MUST лежати в цій теці.

#### Scenario: Посилання не виходять за теку
- **WHEN** `SKILL.md` чи документ у `references/` посилається на відносний шлях
- **THEN** цей шлях веде до наявного файла всередині `skills/imennyk/`

### Requirement: Плугін Claude Code
Репозиторій MUST мати `.claude-plugin/plugin.json` і `.claude-plugin/marketplace.json`, щоб його можна було додати як маркетплейс і поставити плугін `imennyk`, що містить скіл.

#### Scenario: Маркетплейс з одним плугіном
- **WHEN** читають `.claude-plugin/marketplace.json`
- **THEN** у ньому плугін `imennyk` з джерелом — корінь репозиторію, а `plugin.json` має ту саму назву

### Requirement: Скрипти без збирання
Скрипти скіла MUST запускатися Node.js 24 без встановлення залежностей і без TypeScript: `indexing.mjs`, `gortach.mjs`, `familysearch-tree.mjs`, `workspace.mjs`, `imennyk.mjs`, `markup.mjs`, `read-batch.mjs`, `search.mjs` у `skills/imennyk/scripts/`, з міграціями банки поруч. Виняток — сама розмітка в `markup.mjs` і вирізки `read-batch.mjs prepare`: їм потрібні `onnxruntime-node` і `sharp` (вирізкам — лише `sharp`), які скрипт бере з окремої теки середовища (`--runtime`, `$IMENNYK_RUNTIME` або типова тека в кеші користувача); без них довідка й `read-batch.mjs accept` MUST працювати, а розмітка й `prepare` MUST відмовляти з командою встановлення.

#### Scenario: Нова справа зі скіла
- **WHEN** у тимчасовій теці без `node_modules` виконати `node skills/imennyk/scripts/indexing.mjs init <тека справи>`
- **THEN** у теці справи з'являється `case.sqlite` з останньою версією схеми

#### Scenario: Довідка входу зі скіла
- **WHEN** у тимчасовій теці без `node_modules` виконати `node skills/imennyk/scripts/imennyk.mjs login --help`
- **THEN** команда друкує довідку й виходить з кодом 0, не звертаючись до мережі

#### Scenario: Довідка розмітки без залежностей
- **WHEN** у тимчасовій теці без `node_modules` виконати `node skills/imennyk/scripts/markup.mjs --help`
- **THEN** команда друкує довідку й виходить з кодом 0

#### Scenario: Розмітка без середовища
- **WHEN** у теці без `node_modules` і з порожньою текою середовища виконати `markup.mjs run <справа>`
- **THEN** команда виходить з кодом 1 і друкує команду `npm install`, що ставить `onnxruntime-node` і `sharp` у теку середовища

#### Scenario: Пошук зі скіла
- **WHEN** у тимчасовій теці без `node_modules` виконати `node skills/imennyk/scripts/search.mjs find --help`
- **THEN** команда друкує довідку й виходить з кодом 0

#### Scenario: Пакетне читання зі скіла
- **WHEN** у тимчасовій теці без `node_modules` виконати `node skills/imennyk/scripts/read-batch.mjs accept --help`
- **THEN** команда друкує довідку й виходить з кодом 0

### Requirement: Зібрані скрипти збігаються з кодом
Зібрані скрипти в `skills/imennyk/scripts/` MUST бути тим, що дає збірка з поточного `src/`; перевірка (`pnpm test`) MUST падати, коли вони розійшлися.

#### Scenario: Код змінено, скрипт не перезібрано
- **WHEN** у `src/indexing/` змінено код, а `pnpm build:skill` не запущено
- **THEN** `pnpm test` падає й називає файл скіла, що застарів

### Requirement: Скіл без персональних даних і без даних однієї справи
Тека скіла MUST NOT містити банок, сканів і словників, прив'язаних до однієї парафії чи справи; словники справи живуть у її банці.

#### Scenario: Пошук словників парафії
- **WHEN** перелічити файли `skills/imennyk/`
- **THEN** немає файлів `*.sqlite`, зображень сканів і словників з назвою парафії чи справи

### Requirement: Кожна можливість — команда зі `--help` і `--json`
Кожна команда й підкоманда CLI (`indexing`, `gortach`, `workspace`, `markup`, `search`, `imennyk`, `familysearch-tree`, `read`) MUST мати `--help`; кожна, що друкує результат, — `--json` (один об'єкт JSON на stdout). Винятки (довготривалі `gortach`, `read`; `indexing dump`, чий дамп і є результат) названі в тесті з причиною. Скрипт, що йде зі скілом, MUST мати кожну команду названою в `SKILL.md` чи `references/`, а скіл MUST NOT називати команд, яких немає.

#### Scenario: Нова команда без `--help`
- **WHEN** у CLI з'являється команда без `--help`
- **THEN** тест переліку команд падає

#### Scenario: Скіл називає неіснуючу команду
- **WHEN** `references/` містить `node <скіл>/scripts/imennyk.mjs foo`, а команди `foo` немає
- **THEN** тест падає

### Requirement: Скіл не несе чисел і правил Предка
Тексти скіла MUST NOT містити слова «бали», чисел юнітів і меж Предка (версій банки, порогів вибірки, добових меж словників): агент бере їх з відповіді команди чи сервера. Відмову за юнітами (код 4) і межу словників (код 5) скіл велить пояснити за відповіддю сервера, не повторювати й не обходити.

#### Scenario: Число юнітів у тексті
- **WHEN** у `references/` з'являється «20 юнітів»
- **THEN** тест падає

### Requirement: Робота без Предка описана окремо
Скіл MUST мати розділ `references/offline.md`: що працює без входу й мережі, що потребує входу, і що справа індексується без жодного знімка словника.

#### Scenario: Розділ є
- **WHEN** агент відкриває `SKILL.md`
- **THEN** він посилається на `references/offline.md`

### Requirement: CLI відповідає англійською
Кожен текст, який команди скіла друкують чи віддають (stdout, stderr, довідка, помилки, попередження, тексти в `--json`), MUST бути англійською; коди виходу й машинні поля MUST NOT залежати від мови. Тексти Предка CLI передає як є. `SKILL.md` MUST казати моделі, що CLI відповідає англійською, а з людиною модель говорить мовою людини. Сторінки Гортача й дані банки під цю вимогу не підпадають.

#### Scenario: Помилка англійською
- **WHEN** `imennyk pack` отримує теку справи без банки
- **THEN** stderr і `message` у `--json` — англійське речення, код виходу 1

#### Scenario: Скіл каже про мову
- **WHEN** агент читає `SKILL.md`
- **THEN** там сказано, що CLI відповідає англійською, а людині агент відповідає її мовою
