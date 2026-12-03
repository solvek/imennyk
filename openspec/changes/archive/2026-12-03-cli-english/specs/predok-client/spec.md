## MODIFIED Requirements

### Requirement: Умови приймання без входу
`pack` і `submit` MUST читати `GET <submissions>/consent` без токена. Рядки `not checked` MUST лишатися лише за браку мережі, відсутності відповіді сервера або з `--offline`.

#### Scenario: Без входу
- **WHEN** входу немає, а сервер відповідає
- **THEN** `pack` звіряє версію й пороги з відповіддю сервера

### Requirement: `units` показує причину внеску
`units` MUST друкувати `reason_text` (за браку — `reason`) внеску, а стан і вид — словами англійською; для стану `returned` чи `rejected` цей текст MUST мати мітку `Reason:`, для решти станів (зокрема `accepted`, де сервер пише примітку про пропущені скани) — `Note:`. `--json` MUST віддавати коди й обидва поля, якщо вони є.

#### Scenario: Повернутий внесок
- **WHEN** внесок має `state: returned` і `reason_text`
- **THEN** текст каже `returned` і `Reason:` з причиною; `--json` лишає `returned`

#### Scenario: Прийнятий внесок із приміткою
- **WHEN** внесок має `state: accepted` і `reason_text` про скани, пропущені як уже залиті
- **THEN** текст каже `accepted` і `Note:` з цим текстом, а не `Reason:`
