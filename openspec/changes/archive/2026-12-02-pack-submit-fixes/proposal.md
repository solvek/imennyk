# Пропозиція: шість правок `pack`, `submit`, `units` за знахідками Z1

## Why

Приймання Z1 (`docs/changes/z1-acceptance.md`) знайшло дрібні розбіжності: Z1-05 глухий кут з порожнім невиміряним останнім прогоном, Z1-04 причини повернення не видно, Z1-07 `pack` друкує вимір останнього прогону замість банки, Z1-08 відмову за версією `pack` дає кодом 1, Z1-16 умови приймання `pack` бере лише після входу, Z1-15 `submit` не звіряє `max_unpacked_bytes`.

## What Changes

- Маніфест описує останній прогін із даними; прогін без даних не вимагає виміру (Z1-05).
- `units` друкує `reason_text` (чи `reason`) внеску, стан і вид словами; `--json` лишає коди й обидва поля (Z1-04).
- `pack` друкує вимір банки: суму вибірок і помилок прогонів із даними (Z1-07).
- `pack` на версію, якої сервер не приймає, виходить із кодом 5 і `reason: version` (Z1-08).
- `pack` і `submit` читають відкритий `GET /submissions/consent` без токена; «не звірено» лишається за браку мережі чи відповіді або з `--offline` (Z1-16).
- `submit` звіряє `max_unpacked_bytes` з розміром банки перед вивантаженням (Z1-15).

Поза межами: Z1-02, Z1-06, `TOOL.version`.

## Capabilities

### Modified Capabilities
- `submission-package`, `predok-client`.

## Impact

`src/submit/`, `src/predok/` (клієнт, `pack`, `submit`, `units`), тести, `skills/imennyk/references/submit.md`.
