## MODIFIED Requirements

### Requirement: Скрипти без збирання
Скрипти скіла MUST запускатися Node.js 24 без встановлення залежностей і без TypeScript: `indexing.mjs`, `gortach.mjs`, `familysearch-tree.mjs`, `imennyk.mjs` у `skills/imennyk/scripts/`, з міграціями банки поруч.

#### Scenario: Нова справа зі скіла
- **WHEN** у тимчасовій теці без `node_modules` виконати `node skills/imennyk/scripts/indexing.mjs init <тека справи>`
- **THEN** у теці справи з'являється `case.sqlite` з останньою версією схеми

#### Scenario: Довідка входу зі скіла
- **WHEN** у тимчасовій теці без `node_modules` виконати `node skills/imennyk/scripts/imennyk.mjs login --help`
- **THEN** команда друкує довідку й виходить з кодом 0, не звертаючись до мережі
