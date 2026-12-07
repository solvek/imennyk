# skill-package Delta

## MODIFIED Requirements

### Requirement: Скрипти без збирання
Скрипти скіла MUST запускатися Node.js 24 без встановлення залежностей і без TypeScript: `indexing.mjs`, `gortach.mjs`, `familysearch-tree.mjs`, `workspace.mjs`, `imennyk.mjs`, `markup.mjs`, `read-batch.mjs`, `search.mjs` у `skills/imennyk/scripts/`, з міграціями банки поруч. Виняток — сама розмітка в `markup.mjs` і вирізки `read-batch.mjs prepare`: їм потрібні `onnxruntime-node` і `sharp` (вирізкам — лише `sharp`), які скрипт бере з окремої теки середовища (`--runtime`, `$IMENNYK_RUNTIME` або типова тека в кеші користувача); без них довідка й `read-batch.mjs accept` MUST працювати, а розмітка й `prepare` MUST відмовляти з командою встановлення.

#### Scenario: Нова справа зі скіла
- **WHEN** у тимчасовій теці без `node_modules` виконати `node skills/imennyk/scripts/indexing.mjs init <тека справи>`
- **THEN** у теці справи з'являється `bank.sqlite` з останньою версією схеми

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

