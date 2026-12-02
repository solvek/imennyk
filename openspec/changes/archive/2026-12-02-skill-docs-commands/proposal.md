# Пропозиція: скіл і документація як одне ціле, кожна можливість — команда

## Why
Хвилі 1–3 плану 2026-11-30 додали робочу теку, вхід у Предок, словники, розмітку, пошук, `pack | submit | units`; кожна сесія дописала свій шматок документації окремо (сесія K2, розділ 5.6 плану). Агент, що вперше бачить Іменник, мусить пройти шлях без здогадок і чесно знати, що працює без Предка.

## What Changes
- `SKILL.md` — короткий вхід: що прочитати на якому кроці, таблиця скриптів, правила. Нові `references/`: `workspace.md`, `predok-login.md`, `dictionaries.md`, `markup.md`, `search.md`, `offline.md` (робота без Предка); `submit.md` — правдивий стан (Предок ще не приймає v19), без чисел і правил юнітів.
- `indexing`, `familysearch-tree` — функції `runIndexing`, `runTree` (`command.ts`) з `--help` і `--json`; `read` — `--help`.
- Тест переліку команд і тести змісту скіла (`test/skill/commands.test.ts`).

Поза межами: Гортач і `review.md` (G2), експорт у GLX (G3), `--help` у `gortach` (файл G2).

## Capabilities
### Modified Capabilities
- `skill-package`: перелік команд, тексти без застарілих чисел, розділ про роботу без Предка.

## Impact
`skills/imennyk/`, `src/indexing/`, `src/familysearch/tree/`, `src/read/cli.ts`, `docs/`, `test/skill/`, `test/indexing/`. Поведінка команд без `--help`/`--json` не змінилась (повідомлення про помилку іде в stderr замість трасування).
