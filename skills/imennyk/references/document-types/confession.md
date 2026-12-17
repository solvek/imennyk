# Confession registers («сповідні відомості», «сповідні розписи»)

A yearly list of parishioners drawn up by the priest: who is in the parish, how old each is, who came to confession and communion, who did not. For genealogy it is a **census by household**: each record holds the head of household and everyone living with him, with age and kinship. Examples: `ДАЖО` f. 1, op. 74, spr. 406–411 (Volodymyr county, 1912–1913).

## What a page looks like
A spread of the book is one image (scan). The right page is a printed form; the left is often empty or continues the table.
- **Title page of the parish** («Ведомость … церкви … приходѣ … за 1912 годъ», in the margin — the village name and the case call number): names of the priests, name of the church, year. It has no list. The year is the base of ages. Some parishes have no title: the list starts right with the table.
- **Table** (the same on every page):
  1. «Номеръ дворовъ» — household number; not printed next to every row, see below;
  2. «Число людей» — two running counters, **men and women separately**: next to a man the left one grows, next to a woman the right one;
  3. wide name column: given name, patronymic, surname of the head; for household members — kinship formula and given name;
  4. «Лѣта отъ рожденія» — age, in the men's or the women's column (sex shows both from the age column and from the counter);
  5. «Показанія дѣйствія»: who came to confession and communion; who did not confess, for valid reasons; who did not come to confession — marks, not names. They go into the `note` attribute.
- **Section headings** inside the table: «Духовные», «Военные», «Статские», «Крестьяне», «Временно проживающіе»; they change the village («Городa Владимира…», then a sloboda or a village of the parish). The section is written as the household's `status` attribute, the village as the household's place.
- **Total** of the parish — on the last scan («Итого …»: men, women, together, households). The counters are checked against it.
The scan is labelled in the margin (folio number, parish name) — a numbering different from the image number; the page of a citation is the image number.

## What becomes of it in the bank
- **Household = `confession` event** with the head (`head: true`). Household members are persons of the same event, in `households[].members` of the reading.
- **The head is the one whose row has given name, patronymic and surname and no kinship formula.** The head may be a woman (a widow); then «сынъ ея», «дочь ея» belong to her household.
- **Kinship to the head** (the head of the family is the base of all ties of the household) is written as `tie` ties:

| In the document | Tie (`type`) | Note |
|---|---|---|
| «жена его» | `spouse` with the head (for later women — with the man whose wife she is) | a second and third wife — also `spouse` |
| «сынъ его/ихъ», «дочь», «дѣти ихъ: …» | `child` with the head (and with his wife, when «ихъ») | stepson, adopted — `note` |
| «мать его», «отецъ», «братъ», «сестра», «невѣстка», «зять», «внукъ» … | `kin` with `relation` — the document's word, `up`/`down` — the degree | `up`/`down` are required for `kin` |
| «сынъ ея», «дочь ея» (a woman's household) | `child` with the woman head | |
| «— — —», «тоже» | repeat of the formula above: read as the same word | |

  A tie the row does not name is **not written**, even when it is obvious; a needed remark goes into the `note` attribute.
- **A son's family in his father's household.** After a married son come «жена его» and «дѣти ихъ»: these are the son's wife and children, not the head's. «Его», «ея», «ихъ» refer to the last named adult (or couple), not always to the head; the row's indent and age hint whose children they are (a 5-year-old is not a child of a 57-year-old head and his 18-year-old daughter). The son's wife — `spouse` with the son, their children — `child` with the son and with his wife (in the compact notation — `W@y`, `C@y`). The same for the head's brother with wife and children, a son-in-law with the head's daughter. When it is unclear whose wife or child it is — a tie to the head as `kin` with the document's word and a `note`.
- **Sex** of each — from the age column and the counter; check that they agree with the name.
- **Age** — a number: «44» → birth `[year−44−1, year−44]` (`date_qual = calculated`); fractions and words («1/2», «новорожд.») stay an `age` string as written; no age — a person without `age`, marked with a `note`.
- **Household number** — a landmark for the person. In some parishes the scribe puts it next to every head (column «Номеръ дворовъ», 1, 2, 3 …): then the number is taken as written (`house` in the compact notation). In others it stands next to every fourth man (by the counter) and equals ⌈men's counter ÷ 4⌉ within a section and village: then the number is derived, and a derived one is marked with a `note` of the household. Which of the two systems a parish uses shows on the first pages: written numbers run consecutively and stand only next to heads. A household does not always match a real homestead.
- **Serial number of a person** (counter) — attribute `serial`; the scribe skips or repeats numbers — mark a repeat with a `note`.
- **Occupation, estate, remarks** («въ военной службѣ», «по малолѣтству не былъ») — attributes (`occupation`, `status`, `marital`, `note`) carried into ddb. Names — in the document's spelling (pre-reform).

## Pitfalls
- **A household across a page or scan break:** the next reading is a household with `continues: {scan, household}` and members without a head; ties `@head`, `@spouse`.
- **Right and left page** of a spread are not always a pair: check the order of the counters at the start and end of each page.
- **Temporary residents** («Временно проживающіе») — often without age.
- **Same surnames in different villages:** the household's place is the village the reading is on now; village boundaries — by the headings on the pages and by the confession table.
- **The total does not match the counters** — normal (the scribe counts by the last number); the difference goes into the tracker, the reading is not "corrected".
- Doubts are only about words: given name, patronymic, surname, place name. Age and ties — `note`, not a doubt.
- **Modernising what is written** (the most frequent reading error, measured on sample readings): «-ьев-» instead of «-іев-» in patronymics from names in «-ій», «ф» instead of «Ѳ», «Я» instead of «Іа», a full name instead of a short one («Стефанида» for «Стефана»), a more familiar name instead of a similar rare one. Write letter for letter, as in the row; look at every patronymic from a name in «-ій» and every word you hesitate over in a 300–400 % crop.
- **Household number:** the scribe puts it either next to every head (then `house`) or once per four men (then the household number is derived from the men's counter, `house` is not written): this shows on the first spread of the parish.
- **A man's or woman's number doubled, skipped or put in the wrong column** by the scribe — an explicit number and a note; the reading is not fitted to the count; the parish total then differs from the reading by a few persons.
- **A household member whose husband or father is referred to as «его»/«ея» but is not recorded in the household:** `N` with a note about the absent one; the tie is not invented.
- **One person in two rows** (a son in his father's household and separately as a head; a head written twice with separate numbers): keep both rows if the counter counts both; merging is the database's job after loading.
- **A hand that writes «л» and «м» like «си»:** an unfamiliar given name or surname with «си» — first reread it with «л»/«м» in place of «си», rather than picking the closest by letters; check whether the same word is written clearly elsewhere in the case.

## Checks before writing
The men's and women's counters at the start and end of each page match the printed ones; at the end of the parish — the total; the number of households does not contradict the largest printed number.

## Where this is in the work
Reading rules and the JSON format — [workflow.md](../workflow.md), "Reading into JSON". Before reading, if there is access to ddb, the parish places (village, church, villages of the parish, neighbours), repository, source and the given names and surnames of this area are taken from there with the same ids — ["Checking against ddb before reading"](../workflow.md#checking-against-ddb-before-reading-звірка-з-ддб-перед-читанням).

## Markup
When a scan is marked up by the model (`markup.mjs run`; [workflow.md](../workflow.md#reading-with-markup-читання-з-розміткою)):
- **Household** — a record (`record`) of the lines of its members, from the head to the last member; the `confession` event points to it.
- **Person** — the model line in the name column holding their name.
- **The compact notation** does this itself: for each person it takes the model line that overlaps the person's row in the name column (`cols`, `y`) by at least half of the smaller of the two areas, and does not take a line already taken by another household; a person without such a line keeps the rectangle of their row. Doubts then point to the person's line. A model line can also be named directly when its id is known (`1203#5123;H;…`). Row text — ["Row text"](#row-text-текст-рядків).
- **Unreliable:** how the model cuts the confession table on real pages is not measured. If it drags a line across all columns (number, counters, name, age, marks), the attaching works; if it gives separate lines per column, the person is attached to the line in the name column, and age and marks stay outside the record; if it merges two name rows into one, the second row goes to the same person or household, and the next household gets a rectangle. Check on the first scans of a parish: `markup.mjs lines` and `run-report`.

## Compact reading notation («Компактна нотація читання», `indexing.mjs compact`)
Instead of JSON the agent writes a text file: one line — one person; the rest (boxes, `serial`, household number, ties) the tool computes by the rules of this document. The command `node <skill>/scripts/indexing.mjs compact <dir> <run> <file>` checks the schema and writes the scan into the bank, and continues the men's and women's counter from the previous scan of the run.

```
scan 435                          scan name
year 1912
place Владимиръ-Волынскъ settlement   place of the following households; a new `place` — a new place
cols L 740 1560                   x bounds of the page's name column (scan pixels); R — right
page L                            the page the rows are on
section Крестьяне                 `status` attribute of the following households
house 12                          household number written next to the head of the next household; without it the number is derived
cont 434 h27 [spouse]             first rows without a head — continuation of household h27 of scan 434
cont - [spouse]                   the same for the last household written by the run (scan read alone, without the previous one)
place - / section -               village / section the previous scan of the run ended with
y;role;sex;given name;patronymic;surname;age;serial;notes
printed 24 20                     check: printed m/f counters after the previous row
! surname;read;variants;comment   doubt about a word of the last person
snote text                        note of the scan
= row text                        text of the last person's row, as written (after their doubts)
line 1100 text                    a line outside households: village heading, total, signature; 1100@2400-4600 — with x bounds, #5123 — a model line
```
Roles: `H` head; `W` wife of the head; `S/D/C` son/daughter/child of the head and his wife; `s/d/c` — of the head only (a woman's household); `P` — father or mother of the head («мать его», «отецъ его»: the head becomes their child); `N` — a household member whose kinship the row does not name (worker, servant, «без указанія родства»): no tie, the document's word goes into a note; `K:брат его:1:1` — another relative with `relation`, `up`, `down`. `up` and `down` are counted from this person to the head: steps up to the common ancestor and steps down from it (brother, sister — 1:1; grandson — 2:0; nephew — 2:1; first cousin — 2:2; uncle — 1:2; grandfather — 0:2); when the person is from an older line (`down` greater than `up`), the tool writes the tie from the head itself. A child of the head is not written `K:…:1:0`, nor parents `K:…:0:1`: they have `S/D/C/s/d/c` and `P`. A son's wife, son-in-law, daughter-in-law, mother-in-law are in-laws, not blood: a son's wife — `W@y`, a son-in-law — a daughter's husband (`N` with the note «зять, мужъ <name>», since there is no husband role), mother-in-law — `P@y` from the wife. Roles `W`, `S`, `D`, `C`, `s`, `d`, `c`, `P` take `@y` — a tie not to the head but to another member of the same household whose row starts at that height: `W@1200` — wife of the man of row 1200; `C@1200` — child of that person and their spouse; `c@1200` — child of that person only; `P@1200` — father or mother of that person. The row must be above, in the same household, on this scan; for a person from the previous scan (`cont`) there are only the head and the head's wife, the rest — `K:` with the document's word and a note whose wife or child it is. `y` — the row's height in scan pixels (taken from the ruler drawn by `scripts/scan-crops/crops.mjs`); `serial` empty — counted, `-` — a person without a number in the counters (Catholics, no age given), a number — the printed number. Notes: `occ:occupation`, `rel:religion`, the rest — `note`, separated by «|».

### Row text («Текст рядків»)
A reading with markup carries text too: without it the bank and ddb keep line outlines without words.
- **`= text`** — right after the person's row (only their doubts `!` may stand between): **the name column of this row letter for letter**, as written, left to right: kinship formula, given name, patronymic, surname, abbreviations and repeat marks («Жена его Татіана Иванова», «Дѣти ихъ: Александръ», «— „ — Наталія», «Иван. Петровъ»). Do not expand abbreviations, modernise or correct; the person's fields (given name, patronymic, surname) stay expanded and normalised, as before. Counters, age and marks are not in the text: they are in the fields. An illegible word — `…` in its place; the person's fields cannot hold `…`, the row text can.
- **`line <y> text`** — a page line outside households, as written: a village or section heading («Село Блудовъ. Крестьяне и ихъ домашніе»), a total («Итого мужескаго пола 245, женскаго 251»), signatures, margin notes. x bounds — the page's `cols`; a line outside the name column — with bounds: `line 4300@2400-4600 Священникъ Іоаннъ Вигаданий`. If you know the model line's id — `line #5123 text`.
- With markup the text goes onto a copy of the model line holding the person or the `line`; two texts on one model line (the model merged rows) are joined with « / ». A model line already taken by a household is not taken by a `line`: then the `line` is a rectangle. Without markup the text becomes a reading line with the row's rectangle.
- Text is **required**: every person row gets `= text` and every line outside households gets `line`, unless the person explicitly says to skip transcription. A file without them is accepted only for old readings.

### A scan without the previous one
When a scan is read apart from its neighbours (a batch — [batch-reading.md](../batch-reading.md)), the reader does not know the household key, village and section the previous scan ended with. Then they write `-`, and `compact` takes the values from the bank, from the last household the run wrote: `cont -` — continuation of that household (the head's wife comes from the bank, `spouse` may be omitted), `place -` — its village, `section -` — its section. `cont -` or `place -` with no household in the run is an error. Explicit `cont <scan> <household>`, `place <name>` and `section <name>` work as before.

Work cycle per scan: `crops.mjs` (6 strips: left and right page, three each) → reading → file `<scan>.txt` → `printed` at the end of each page → `compact`. A counter mismatch is fixed now, before writing. If the scan is marked up by the model, `compact` itself attaches persons' rows to model lines, and the household to a record of those lines (["Markup"](#markup)).

### Derived names («Виведені імена»)
The scribe writes the full name of the head only; a member gets what the row says («Герасимъ», «жена его Марія»). Write in the fields **only what is written**: leave a patronymic or surname the row does not have empty, never fill it in yourself. After each scan `compact` fills the empty parts from the household (the ties of the bank, not the text); for a bank read earlier run `node <skill>/scripts/indexing.mjs derive-names <dir> <run>`. Rules, only where the part is empty:
- **Child of a father** (`S`, `D`, `C`, `s`, `d`, `c`, `S@y`… whose father is in the household): his surname in the child's gender form (adjectives «-скій» → «-ская», «-цкій» → «-цкая», «-ый», «-ой» → «-ая»; every other surname as is) and the patronymic from his given name in the register's possessive style: son «Гордѣевъ», daughter «Гордѣева» («Иванъ» → «Ивановъ», «Василій» → «Василіевъ», «Лука» → «Лукинъ», «Илія» → «Ильинъ», «Павелъ» → «Павловъ», «Яковъ» → «Яковлевъ», «Михаилъ» → «Михайловъ»). Where the read patronymics of the run are mostly the formal «-вичъ», «-вна» (an anketa, a list of the 20th century), the patronymic is built in that style: «Ивановичъ», «Ивановна» («Илья» → «Ильичъ», «Ильинична»; «Яковъ» → «Яковлевичъ»). No patronymic when the father's given name is empty or the form cannot be built safely.
- **Child of a mother only** (a widow's household, «дѣти ея»): her surname as read, in the child's gender form («Вигадинская» → son «Вигадинскій»); no patronymic. A female form without a safe male one («-ова», «-ая» other than «-кая») is left.
- **Wife** (`W`, `W@y`): her husband's surname in the female form. A woman with a husband in the household takes his surname, not her father's. Her patronymic is her father's and is never derived.
- **Brother or sister of the head** (`K:братъ:1:1`, `K:сестра:1:1`; in the bank a `kin` tie 1:1 with or without the word, or `relative` «брат», «сестра»): of a male head — his surname in the gender form and his patronymic («Лукинъ» → «Лукина»); of a female head — her patronymic only («Ильинична» → «Ильичъ»), since her surname may be her husband's. A sister with a husband or children of her own gets the patronymic only. Other kin get nothing.
- A woman with children and no husband in the household (a widowed daughter) gets her father's patronymic but no surname.
- A part that was read is never changed; running the command again changes nothing.
- Every derived part is marked: it has no `name_mention`, and the person gets the `note` «Прізвище й по батькові виведено з запису батька; у документі не записано» (the parts and the source named as derived: «батька», «матері», «чоловіка», «голови двору (брата чи сестри)»). The note reaches the person's card in ddb. `hints` does not count derived parts among the names read.
