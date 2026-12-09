## 1. Банка

- [x] 1.1 Міграція `0021_correction.sql`: таблиця `correction` з тригерами, перенесення виправлених сумнівів і місць вибірки, видалення `sample`, індексу `name_mention_id_run` і `meta.sample_seed`, перерахунок відсотка прогонів. Перевірка: тести міграції (виправлені перенесено, відсоток перераховано, прогін без перевірених — без відсотка), тести цілісності `correction`.
- [x] 1.2 Прибрати `src/indexing/sample.ts`, `SAMPLE_SIZE`, команду `indexing sample` і seed у `init`; `merge` переносить `correction` замість рангів вибірки; `pack` очищає `correction`; `export glx` — покриття таблиці `correction`. Перевірка: наявні тести, оновлені під нову схему.

## 2. Відсоток помилок

- [x] 2.1 `review.ts`: `ReviewSet = "doubt"`, без гілок вибірки; `markCorrected` у `fixPersonNames`; `runErrorRate`/`refreshRunErrorRate` у транзакціях `checkPerson` і `fixPersonNames`. Перевірка: тести (правка → виправлена й перевірена; галочка без правки; зняти й поставити знову; два прогони; нуль перевірених).

## 3. Гортач

- [x] 3.1 Без розділу «Вибірка», мітки й стрілок «вибірка», маршруту `sample/rate`; відсоток на сторінці «Сумніви». Перевірка: тести сервера й сторінок.
- [x] 3.2 Ctrl+←/→ — сумнівні блоки, зі скана на скан. Перевірка: тест `hotkeyAction`, тест `doubtScans` панелі, тест HTML (адреси в сторінці).
- [x] 3.3 ↑/↓ на крайньому блоці — сусідній скан на першому / останньому блоці. Перевірка: тест HTML скрипту; перевірка в headless Chrome (звичайний режим і на весь екран).

## 4. Документація

- [x] 4.1 `docs/gortach.md`, `docs/overview.md`, контракт `docs/changes/contracts/bank-v21.md`, `skills/imennyk/SKILL.md` і `references/`; `pnpm build:skill`.

## 5. Перевірка

- [x] 5.1 `pnpm typecheck`, `pnpm lint`, `pnpm test`.
