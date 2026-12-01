# submission-package Specification

## Purpose
Пакет внеску: zip із банкою й маніфестом, який Іменник збирає командою `pack` після тих самих перевірок, що їх робить Предок (контракт `docs/changes/contracts/submission-package.md`).

## Requirements

### Requirement: Пакет внеску
`pack` MUST збирати zip з рівно двома записами в корені — `manifest.json` і `case.sqlite` — за контрактом `submission-package.md`. `case.sqlite` — чистий знімок банки (`VACUUM INTO`, не WAL), маніфест несе `format`, `format_version`, `created_at`, `tool`, `bank` (`file`, `user_version`, `size`, `sha256`), `case`, `contributor`, `counts`, `run`.

#### Scenario: Склад і суми
- **WHEN** `pack` пакує справну банку
- **THEN** у zip два записи без тек, `bank.sha256` і `bank.size` збігаються з розпакованим `case.sqlite`, `bank.user_version` дорівнює `pragma user_version` банки

#### Scenario: Банку не змінено
- **WHEN** `pack` пакує банку v18
- **THEN** вихідний файл банки лишається v18 і побайтно тим самим

### Requirement: Локальна перевірка банки
Перед пакуванням `pack` MUST робити перевірки розділу 4 контракту: заголовок SQLite, версія з дозволених, перелік об'єктів `sqlite_master` рівно такий, як у версії, `integrity_check` і `foreign_key_check` чисті, є прогін, останній прогін виміряний, кожна людина має подію, кожен скан із читанням має публічну адресу `http(s)` і джерело, банка не є банкою дерева FamilySearch. Невідповідність — відмова з кодом причини, а не виправлення.

#### Scenario: Зайвий об'єкт у схемі
- **WHEN** у банці є таблиця чи тригер поза переліком версії
- **THEN** `pack` не пакує й називає причину `schema`

#### Scenario: Скан без публічної адреси
- **WHEN** скан із прочитаним має `url` не `http(s)`
- **THEN** `pack` не пакує й називає причину `content`

### Requirement: Умови сервера й поріг вибірки
`pack` MUST брати дозволені версії банки, `max_bytes`, `min_sample` і `max_wer` з відповіді `GET <submissions>/consent` (блок `accept`). Банку, версії якої немає в `bank_versions`, не пакують без винятків. Банку з вибіркою меншою за `min_sample` або з часткою помилок понад `max_wer` `pack` не пакує без явного прапорця `--allow-weak-sample`. Без входу, мережі чи числа в відповіді `pack` перевіряє решту й каже, що саме не звірено.

#### Scenario: Вибірка гірша за поріг
- **WHEN** `run.wer` = 7 при `max_wer` = 5
- **THEN** без прапорця пакета немає, вихід 1 з причиною `quality`; з прапорцем пакет є

#### Scenario: Версію банки сервер не приймає
- **WHEN** банка v19, а `accept.bank_versions = [18]`
- **THEN** `pack` не пакує, каже людині, що сервер поки не приймає цю версію, пониження немає

#### Scenario: Без мережі
- **WHEN** входу немає чи сервер недоступний
- **THEN** пакет збирається, а у виводі й `--json` названо, що вимір і версію не звірено
