## ADDED Requirements

### Requirement: Умови приймання без входу
`pack` і `submit` MUST читати `GET <submissions>/consent` без токена. «Не звірено» MUST лишатися лише за браку мережі, відсутності відповіді сервера або з `--offline`.

#### Scenario: Без входу
- **WHEN** входу немає, а сервер відповідає
- **THEN** `pack` звіряє версію й пороги з відповіддю сервера

### Requirement: Версію банки, якої сервер не приймає, `pack` відхиляє кодом 5
`pack` на версію банки, якої немає в `accept.bank_versions`, MUST виходити з кодом 5, а `--json` MUST мати `error: rejected` і `reason: version`.

#### Scenario: Версія не приймається
- **WHEN** банка v19, а `bank_versions = [18]`
- **THEN** код виходу 5, `reason: version`

### Requirement: `submit` звіряє розмір банки
`submit` MUST відмовляти кодом 5 з `reason: too_large`, коли `bank.size` маніфесту більший за `accept.max_unpacked_bytes`, до створення внеску.

#### Scenario: Банка завелика
- **WHEN** `bank.size` більший за `max_unpacked_bytes`
- **THEN** код 5, внесок не створено

### Requirement: `units` показує причину внеску
`units` MUST друкувати `reason_text` (за браку — `reason`) внеску, а стан і вид — словами; `--json` MUST віддавати коди й обидва поля, якщо вони є.

#### Scenario: Повернутий внесок
- **WHEN** внесок має `state: returned` і `reason_text`
- **THEN** текст каже «повернуто» і причину; `--json` лишає `returned`
