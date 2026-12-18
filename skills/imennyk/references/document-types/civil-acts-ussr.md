# Soviet civil registry act books (ZAGS / RAGS, 1940s): marriages

Books of acts of civil status kept by the district registry office («Бюро ЗАГС», later «відділ РАГС», today «ДРАЦС») of the Ukrainian SSR after 1939–1944: one printed form per act, the acts of all village councils of a district for one year bound into one book. Archive example: State Archive of Volyn Oblast, fond `Р-3247`, opys 2 (RAGS of Volyn oblast), scans on FamilySearch (`https://www.familysearch.org/search/film/<DGS>?i=<scan−1>`). Example case: `Р-3247/2/94`, Volodymyr district, marriages 1947, councils «Р–Я» (171 scans, DGS 120813669). Only marriage books have been indexed so far; birth and death books of the same years use forms of the same plan (front page with the act, back page with documents and signatures) and are read by the same rules once their rows are checked.

The person usually wants only the important fields of these books: the persons, the date and number of the act, the village council. Full transcription is not required for this type (the person's word, 2026-12-18): text goes only to the lines of names, nationality and age. Markup (segmentation) is required as everywhere.

## What a page looks like
- **One act per scan, but split over two scans.** The book is a stack of forms printed on both sides. A spread shows, **on the right**, the **front** of act N (number, date, council, groom and bride) and, **on the left**, the **back of the previous act** (N−1): occupation, place of work, address, documents shown, the couple's statement, signatures (pre-marriage surnames), special marks, the head of the bureau and the clerk. So the occupation and address on the left page of scan N belong to the act on the right page of scan **N−1**; never give them to the act on the same scan. With «only important fields» the back is not read at all.
- **Two printings** occur side by side in one book: «Народний комісаріат внутрішніх справ УРСР. Відділ актів громадянського стану» (NKVD, before 1946) and «Українська Радянська Соціалістична Республіка» (after). The front of both: «Запис акта про шлюб № …», «… числа … м-ця 194… р.» (the day is often lost in the gutter), «(перший / другий примірник)», then a table with the columns «Він» and «Вона» and nine rows:
  1. «Прізвище після шлюбу» (surname after the marriage)
  2. «Прізвище до шлюбу» (surname before)
  3. «Ім'я» (given name)
  4. «По батькові» (patronymic)
  5. «Національність» (nationality)
  6. «Вік» — «Минуло … років» (age)
  7. «Сімейний стан» — «В шлюбі не перебуває, удовець (удова), розведений (розведена)», the right word underlined
  8. «Чи має дітей» — «Має … дітей» (a dash or «нема» means none)
  9. «Котрий раз вступає в шлюб» — «перший», «другий», «первой»
- **Village council.** Top left of the front: a stamp or handwriting «… сільська рада», «с/р …»; on the older printing also the rows «область / район / сільрада / міськрада». The book is bound **council by council** in alphabetical order, and **numbering starts from 1 in every council**: an act is identified by council + number, not by the number alone.
- **Contents page** («Зміст») at the start: councils with act numbers and sheet numbers (sheet = scan minus the cover and title pages). Read it first: it gives the councils' full names («Черниківська», «Яковичівська») and finds misbound acts.
- **Later marks:** blue pencil sheet numbers (top right); stamps «Внесено в ДРАЦС № … від … 2016 р.» (entered into the modern register, not part of the act); «Видано свідоцтво …» (a certificate issued later); notes of divorce («Шлюб розірвано …»); corrections of a name (the old form crossed out, the new one above it). The correction is the reading; the crossed-out form goes into a `note`.
- **Third printing (1949 and later):** row 6 «Вік» is replaced by «Рік народження» and «Місце народження»; the clerk often pencils the age beside the year. Read the year of birth; it goes into a `note` («рік народження 1925»), and the age is counted from the year of the act.
- **City books** («Міське бюро ЗАГС», e.g. `Р-3247/2/802`, Volodymyr-Volynskyi 1944) run one series of numbers for the whole town; the place of every act is the town.
- **Second copies** («другий примірник», stamp «Для ЦУНГО») were bound into books of their own. Such a book can repeat the acts of another case of the same office and year (e.g. `Р-3247/2/2510` repeats acts 92–298 of `1958` and `1959`): compare the title page (act range, dates) with the other cases before indexing, index one copy, and use the other to settle doubtful readings.
- **Title pages and end:** cover with the archive stamp (fond / opys / case), «Книга реєстрації актів про шлюб за … рік» with first and last dates and act numbers, the contents, and at the end «В книзі пронумеровано та прошнуровано … аркушів». Misbound acts may follow that page.

## What it becomes in the bank
One act is one event `marriage` in `events[]`:
- `number` — the act number as written; `date` — the date of the act (`YYYY-MM` when the day is lost); `place` — the village council (a place of type `settlement`, named by the council's village as the contents page gives it).
- Members: the groom (`main: true`, `gender: male`) and the bride (`gender: female`), tie `spouse`.
- **Surname:** a person whose surname changed gets both surnames in one field, the one before the marriage first: «Іваненко Петренко» (loading takes the first as the surname from birth, the second as a changed one). A person whose surname did not change has one.
- `age` — the number of «Минуло … років» (whole years; loading turns it into a birth range).
- Attributes: `nationality` as written («українець», «українка», «руський», «поляк»); `marital` when the status is not «не перебуває» («удова», «розведена»); `note` for a second marriage, the number of children, a divorce mark, a crossed-out name.
- Not read with «only important fields»: occupation, address, documents, signatures (all on the back, i.e. on the next scan).

## Pitfalls
- **The back of an act is on the next scan** (see above): the classic error gives act N the occupation of act N−1.
- **Misbinding:** an act of one council inside another, the same act twice, acts after the end page. Check the number sequence of every council against the contents page; a gap often turns up as an act bound elsewhere.
- **Russian forms** inside the Ukrainian form («Алексей», «Николай», «Екатерина», «Ивановна»): write as written.
- **The groom's surname after the marriage** sometimes differs from the one before by a clerk's slip of one letter: take the form of the signatures on the back (left page of the next scan) and put the other into `doubts`.
- **Brides of 17** occur; do not correct the age.
- **The day in the gutter:** read it on a full-resolution crop; if it is not visible at all, give `YYYY-MM`.

## Markup
The model cuts the printed form well: every handwritten cell is a line of its own, the printed row labels are separate lines, the left page (back of the previous act) gives its own lines.
- **Record** (`lines` of the event) — the lines of the **right page** only: number and date, council, labels and both columns. The lines of the left page belong to the previous act and stay without a record (a reading cannot give its lines to another scan's record).
- **Person** — the line of the cell «Ім'я» in the person's column («Він» or «Вона»).
- **Text** — the cells of both surnames, given name, patronymic, nationality and age; other lines are attached to the record without text.
- **Finding the cells** without looking at every line: the printed labels form a column at the left edge of the right page; the cells of «Він» (middle of the page) and «Вона» (right third) are matched to the nearest label by height. Overlay the result on a few scans of each printing before writing all readings, and look at every scan where a column has fewer than five cells.

## Example cases
- `Р-3247/2/94` — Volodymyr district, marriages 1947 (17 councils, 165 acts).
