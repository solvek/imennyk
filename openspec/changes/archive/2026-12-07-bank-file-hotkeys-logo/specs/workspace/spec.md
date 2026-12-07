# workspace Delta

## MODIFIED Requirements

### Requirement: Розміщення справи
Банка справи робочої теки MUST лежати в `<тека справ>/<ключ>/bank.sqlite`, робочі файли читання — у `<тека справ>/<ключ>/`, сирі скани — у `<тека сирих сканів>/<ключ>/`.

#### Scenario: Шляхи справи
- **WHEN** виконано `workspace case ДАЖО-1-74-406 --json`
- **THEN** вивід має `bank` = `<тека справ>/ДАЖО-1-74-406/bank.sqlite` і `raw` = `<тека сирих сканів>/ДАЖО-1-74-406`

## ADDED Requirements

### Requirement: Стара назва банки
Коли в теці справи немає `bank.sqlite`, але є `case.sqlite` (назва банки до цієї зміни), команда, що звертається до справи, MUST перейменувати `case.sqlite` на `bank.sqlite` разом із його файлами `-wal`, `-shm` і `-journal` і працювати з ним далі. Коли є обидва файли, MUST NOT нічого перейменовуватись. Дані банки при цьому MUST NOT змінюватись. Запис банки в пакеті внеску (`submission-package`) лишається `case.sqlite`.

#### Scenario: Стара справа
- **WHEN** у теці справи лише `case.sqlite` і `case.sqlite-wal`, і виконано команду над цією справою
- **THEN** у теці `bank.sqlite` і `bank.sqlite-wal` з тим самим вмістом, `case.sqlite` немає

#### Scenario: Обидві назви
- **WHEN** у теці справи є і `bank.sqlite`, і `case.sqlite`
- **THEN** команда бере `bank.sqlite`, `case.sqlite` лишається як був

#### Scenario: Гортач над старою справою
- **WHEN** Гортач відкриває справу, у теці якої лише `case.sqlite`
- **THEN** справу показано з банкою, а файл банки — `bank.sqlite`
