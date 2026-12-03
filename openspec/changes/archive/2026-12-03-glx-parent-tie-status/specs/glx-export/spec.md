## ADDED Requirements

### Requirement: Стан батьківського зв'язку лише з банки
Твердження `type` зв'язку «дитина» MUST мати `status: disputed` і `confidence: low`, коли в банці є невирішений сумнів (стан не `confirmed` і не `fixed`) про дитину чи батька/матір цього зв'язку; інакше MUST NOT мати ні `status`, ні `confidence`. Рівні `medium` і `high` експорт MUST NOT писати.

#### Scenario: Відкритий сумнів про батька
- **WHEN** у банці відкритий сумнів про прізвище батька зв'язку «дитина»
- **THEN** твердження `type` цього зв'язку має `status: disputed` і `confidence: low`

#### Scenario: Сумнів вирішено
- **WHEN** людина підтвердила чи виправила цей сумнів
- **THEN** твердження `type` зв'язку без `status` і `confidence`

#### Scenario: Інший зв'язок
- **WHEN** відкритий сумнів про особу, що є в зв'язку «шлюб»
- **THEN** твердження цього зв'язку без `status` і `confidence`
