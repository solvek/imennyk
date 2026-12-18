# Soviet civil registry act books (ZAGS / RAGS, 1940s): deaths

Books of death acts kept by the district or city registry office («Бюро ЗАГС», later «відділ РАГС») of the Ukrainian SSR after 1939–1944: one printed form per act. A district book binds the acts of all its village councils for one or several years, council by council; a city book («Міське бюро ЗАГС») holds the acts of the town in one running series. Archive example: State Archive of Volyn Oblast, fond `Р-3247`, opys 2, scans on FamilySearch (`https://www.familysearch.org/search/film/<DGS>?i=<scan−1>`). Example cases: `Р-3247/2/806` (Volodymyr-Volynskyi city, deaths Sep 1945 – Jan 1946, acts 200–323) and `Р-3247/2/53` (Volodymyr district, deaths 1940–1946, ~20 village councils). The general rules of the family — the back of an act on the next scan, numbering per council, later marks — are in [civil-acts-ussr.md](civil-acts-ussr.md); this file gives what differs for deaths.

The person usually wants only the important fields (the person's word, 2026-12-18): the deceased, the date and number of the act, the date of death, age, nationality, residence, the cause of death and the informant. Occupation, place of work and documents are not read. Markup (segmentation) is required as everywhere.

## What a page looks like
- **One act per scan, split over two scans**, as for marriages: the **right** page of scan N is the **front** of act N, the **left** page of scan N is the **back of act N−1**. Data on the left page belongs to the act on the previous scan.
- **Front:** «Запис акта про смерть № …», the registration date «… числа … м-ця 194… р.», «(перший / другий примірник)», the council at top left (rows «область / район / сільрада / міськрада», or a stamp «… сільська рада», «Міське бюро ЗАГС»), then the table:
  1. «Прізвище»; 2. «Ім'я»; 3. «По батькові» (2 and 3 share one row);
  4. «Стать» (often left blank); 5. «Національність» (4 and 5 share one row);
  6. «Час смерті» — the date of death;
  7. «Вік» — «Минуло … років»; for children months and days, and for children under five the date of birth;
  8–9. means of living, occupation, place of work (not read);
  and in one printing row 9 «Де постійно жив померлий» («місто / село, район, вулиця») on the front.
- **Two printings** alternate in one book: in one the residence is on the front (row 9), in the other the residence is the first row of the **back**. Check which printing a scan has before deciding where the residence comes from.
- **Back** (left page of the next scan): residence (one printing), «Причина смерті», documents («Які лікарські документи…», often «свідки: …»), «Прізвище, ім'я та адреса заявника» (the informant), the informant's signature, special marks, the head of the bureau and the clerk.

## What it becomes in the bank
One act is one event `death` in `events[]`:
- `number` — the act number as written; `date` — the date of death; `reg_date` — the registration date of the act; `place` — the village council's village (a place of type `settlement`) or the town.
- Member: the deceased (`main: true`, `gender` from «Стать» or, when blank, from the name forms), `age` in whole years (an infant's months and days go into a `note`).
- Attributes of the deceased: `nationality` as written; `note` for the cause of death («причина смерті: …»), the residence when it is not the council's village, the date of birth of a child, corrections.
- The **informant** («заявник») is a person with the tie `informant` to the deceased: surname and given name as written, the address into a `note`. Their line is on the next scan: write it as a line without location (`{key, text}`, see workflow "Reading with markup").

## Pitfalls
- **The back is on the next scan**: cause of death and informant of act N are on the left page of scan N+1. In a district book the left page can belong to another council's act when the binding changes council.
- **Numbering restarts per council and per year**, and acts inside a council are often bound in **reverse order** (№ 5, 4, 3, 2, 1). An act is identified by council + year + number.
- **Late registrations:** a group of acts registered on one day may record deaths months earlier (wartime); keep both dates.
- **Second copies** («другий примірник», «Для ЦУНГО») are bound among first copies; the same act may appear twice — index it once and note the copy.
- **Sex left blank** on many forms: infer from the name forms (`-ович/-івна`, `-ий/-а`) only when unambiguous; otherwise leave `gender` out.
- **Abbreviations** of residence or informant (e.g. «Г.П.П.», a camp or hospital) — write as written; do not expand guesses.
- **The surname of the deceased** is often clearer in the informant's name on the back (a relative): use it to settle a doubtful reading, and say so in the doubt.

## Markup
The model cuts the printed form into lines, as for marriages: each handwritten cell is a line of its own.
- **Record** (`lines` of the event) — the lines of the **right page** only.
- **Person** — the line of the cell «Прізвище» (row 1) of the deceased; given name and patronymic are on their own lines of row 2.
- **Text** — the cells of surname, given name, patronymic, nationality, date of death and age; the other lines are attached to the record without text.
- Finding the cells without looking at every line is unreliable here (two printings, rows of different height): mark the ids of the surname, name, patronymic, nationality, death-date and age lines on an overlay with line ids, then build the readings from those ids.

## Example cases
- `Р-3247/2/806` — Volodymyr-Volynskyi city, deaths 1945 (126 acts).
- `Р-3247/2/53` — Volodymyr district, deaths 1940–1946 (~225 acts, ~20 councils, reverse order inside councils).
