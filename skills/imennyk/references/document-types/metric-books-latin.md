# Galician metric books: marriages (Latin form «Sponsus — Sponsa — Testes»)

The form has two blanks: the bilingual one of the 1870s and later (described first) and the old Latin one of the 1780s – 1860s ([below](#the-old-form-1780s--1860s)). How to read a record, which letters get confused and how to check what was read: sections "Order of reading a record", "Letters that get confused", "Checking against other records of the parish"; abbreviations and formulas in Latin, Polish and Cyrillic: [words-registers.tsv](../dictionaries/words-registers.tsv), section on Galician Greek Catholic metric books.

Greek Catholic metric book of 19th-century Galicia (Przemyśl eparchy, Austria-Hungary): a printed blank, records in Latin, sometimes a copy of the book that the parish made every year for the consistory. Example: AGAD 1/298/148, parish of Kamionka Lasova («Камінка Лісова»), 1875–1886 (scans from the AGAD gallery). General rules for metric books: [metric-books.md](metric-books.md); here: what is specific to this form, and how to write **records, not households** (events with a date).

## What a page looks like
A spread is one scan; each of the two pages has its own table, 2–6 records each. Single pages and half-pages also occur.
- **Table header** (bilingual: «Женихъ Sponsus / Невѣста Sponsa / Свидѣтели Testes»): month («Місяць»), house number («Число дому»; two numbers: **groom's and bride's**, each with an abbreviated village name: Perat, Bobr, Bisz/Bisz., Kryw, Mila, Budy), «Имя Nomen», religion (almost always «1»: Greek Catholic), age, marital state columns («Холост» / «Вдовец»; «Незамужня» / «Вдова»), witnesses («Свідки») and witnesses' state («Стан свідків»).
- **Record row**: on the left the date (day above the month word), house number, name; the year stands by the first record of the page or in the heading («Annus 1883»). A ditto mark («„») in the date column means the same date as above.
- **Name column of groom and bride** holds a whole sequence: «Nicolaus Kutaj, filius Lucae Kutaj et def. Parasceviae n. Lucyk, agricolarum»: name, father, mother **by maiden surname after «n.» / «nata»**, parents' estate. «def.» (defuncti) means deceased, separately for father and for mother. For a widow/widower: «vidua post def. Nicolaum Kutynycz».
- **State column (age)**: the age figure with «1» next to it. «1» to the left of the age means unmarried, to the right widower/widow; the printed column lines are the guide.
- **Witnesses**: two names in the column, each with «+» (signature cross), not part of the name; state «agricolae» (peasant estate is not entered).
- **Below the record**: notes: «In matrimonium hoc dedit consensum pater minorennis sponsae coram citatis testibus» (the father of the minor bride gave consent), guardianship court consents with numbers («instantia pupillaris dato Rava die … n. 2438»), dispensations from impediments («dispensatio ab impedimento consanguinitatis in gradu 3. linea laterali», consistory, apostolic nunciature in Vienna, starosty), «Sponsus produxit testimonium baptismi/bannorum» (certificate from another parish).
- **Line «Copulavit …»**: who married them: parish priest («g.c. parochus in Kamionka Lasova») and/or cooperator («Coop. par.»). It is **not under every record**: it stands under a record, and the last line of the page is the parish priest's signature; in records with two «Copulavit» under the rows, the cooperator married them and the parish priest signed the page.
- **Certification sheet** at the end of the year («Ex originali quoad verbum descriptum … die …», parish priest's signature, seal, dean's signature): not a record but a scan attribute (`scan_attributes`, `note`).
- **Title** of the copy («Copia e libro metricali copulatorum … tomo V a pag. 54 ad pag. 58 pro anno 1883 depromta»): also a scan attribute; the year from it is the basis for dates and ages.

## The old form (1780s – 1860s)
From the Josephine reform of 1784 to the bilingual blank of the 1870s, marriages were written into a printed Latin blank without a Cyrillic header. Examples: `ЦДІАЛ 201/4а/2361` (1786–1822), `201/4а/2366` (1823–1843) and `201/4а/2368` (1834–1859), FamilySearch microfilms; AGAD 1/298/326 (1843–1874); a consistory copy of a parish's metric books for 1785–1846 (APP 56/142/0/-/7620, 539 scans on Drive, marriages on 95 scans). Everything said above about the new form applies, except the following.
- **Header**: year at top left («18» printed, two digits by hand) | Mensis | Nrus Domus | SPONSUS: NOMEN, Religio (Catholica, Aut alia), Aetas, Caelebs, Viduus | SPONSA: NOMEN, Religio, Aetas, Caelebs, Vidua | TESTES: NOMEN, CONDITIO. The blank has no record number within the year; numbers in the margins appear in the 1840s and not in every parish.
- **Language of the record** changes with the scribe within the same blank: Latin, Polish (1820s: «syn», «córka», «wdowa po»), Church Slavonic or bookish Ukrainian in Cyrillic (from 1849–1850: «сынъ неб. …», «дочка …», «Дня 27 Мая»). Determine language and hand for each page: on one spread the left page may be Polish and the right one Latin.
- **Date.** The Mensis cell holds the day («6ta», «13tia») or day with month («15ta Novemb.»). In early hands the month stands **once under the column header** («8bris») and holds until the next month named in a cell, including at the start of the next page. The year is at the top of the page; a new year mid-page comes as a line «Anno 1836» or under the date of the first record («14ta Februar. 836»). The year in the header may lag behind the record dates. In Cyrillic records of 1849–1855 the date may be double, Old and New Style («3/15 Лютого»): write the later one (New Style) in `date`, both in a note.
- **House.** Two numbers stacked with a line between: groom's house (upper) and bride's (lower); one number is the groom's. Three numbers: the two lower ones, the upper in a note. The village is not written before the 1850s; later its abbreviation stands under the number and belongs to whoever's number it stands under. House numbering is large (hundreds, up to 900+): these are community numbers, not street numbers.
- **Parents**: in the NOMEN cell under the name, without «n.»: «Elias Testenko filius Pauli Testenko et Mariae Wyhadanicha», «filia Stefani Prykład et Annae Zrazkowna»; in Polish «Tymko syn Wasyla … i Maryi …»; in Cyrillic «сынъ Теодора … и Екатерины …». The mother is named by a surname in feminine form: -owa, -owna, -icha, -ycha, -yna, -anka, `-ової`, `-ихи`. The blank does not say whether it is her maiden or her husband's surname: treat as maiden the one that differs from the father's surname.
- **Names in folk form**: Leśko, Hryć, Hryń, Tymko, Jędrko, Jacko, Fedko, Senko, Iwan, Wasyl, Marya, Kaśka. In the bank: as in the document; the full name is a matter for loading. A short form may come from two names (Leśko: «Олександр» or «Олексій»): another record of the same person decides.
- **State**: only by the position of «1»: in Caelebs or in Viduus (Vidua), a dash in the neighbouring one. Some scribes put no dashes and write «1» right after the age: then unmarried and widowed are told apart by the distance from the age figure (adjacent: Caelebs, after a gap: Viduus), compared with neighbouring records on the same page.
- **A widow** is written either by her own surname with «1mo voto …», «vidua post …», «wdowa po …», «вдова по неб. …», or straight by her late husband's surname («Марія Вигаданова дочка Андрея …»: the maiden surname is the father's). Write the husband as a person only when his given name is stated. «1o voto …», «post maritum …» after the **mother's** name is about the mother, not the bride.
- **Witnesses**: two names, each with «+» (mark of an illiterate); CONDITIO: «Laboriosi», «Agricolae», «Agr.», «rustici», «rolnicy», «селяне» (not entered), «figuli», «Cantor», «Corporal»: occupations. The signature of a father or guardian under the consent line («Cum orali consensu patris sponsae … +») is not a witness.
- **Priest's signature**: below the page, as a strip across both («Copulavit N. N. parochus …», «Administrator localis», «Cooperator», in Cyrillic «Благословилъ …»); a record married by someone else has its own «Copulavit …» in its row. A signature with an unread surname does not become a person: its words go into a note.
- **Not records**: a line of a decanal or episcopal visitation across the whole table («Librum Metrices Copulatorum … tempore Visitationis Decanalis die … inveni», dean's signature), a German certification of the book on the first or last sheet, crossed-out and empty rows. These are scan attributes (`scan_attributes`, `note`).
- **The oldest books (1786–1820s).** NOMEN holds only "Given Surname" or "Given filius/filia Father Surname": no mother, and in hands of the 1790s often no father either. Checking against the parish then rests on the couple's children and the house number, not on the groom's own birth. The record pattern may change mid-book without a change of blank (from 1821 "Given Surname, Father's-given Surname et Mother's-given-owna filius" in one cell: «filius/filia» at the end refers to both parents). A year may begin mid-page without a year line, only with a note in the margin by one record («812»): check the year of the following records by weekdays.
- **Abbreviations in this form**: «Labl.», «Lab.», «Labor.»: Laboriosus (peasant; written both in CONDITIO and after the surname: neither a surname nor a village); «Abszytowany»: discharged soldier (occupation); «ej.»/«ejusdem» in Mensis: of the same month; «a. c.»: anni currentis; «S. P.», «ob. mortui», «p. m.» before a name: deceased; «po S. P. Andruchu …»: widow of …; «Per errorem alio loco adscripta»: crossed-out duplicate, the correct record is elsewhere.
- **Lines across the whole table, not records**: decanal visitations («Sub actu annuae Visitationis … die …», dean's signature), military «Revisio militaris facta die …» (signed by a Lieutenant), «Conscription Revision», «In Evidentiam …».
- **Map of the book.** At the top of the right page in ink «N° k» (sheet number), in pencil the archive numbering; book page = 2k − 1 (right) and 2(k − 1) (left). An inserted German certification of the district office at the end states the number of sheets and pages: a check that the book is complete. A sheet of other origin (a military census) is sometimes pasted on the flyleaf: not marriages.
- **Nickname instead of surname** («Stefan Zasmużny», a witness of the same record «Łuszczyk Zasmużny»): the surname from the index does not match the letters; find the family by the house and the couple's given names, and read the second word of the witnesses and of neighbouring records as the key.
- **Traps of hands of 1790–1810s**: the end of a surname runs over the column line into the next one: look there before putting «?»; «-ka», «-owa», «-icha» for an unmarried woman (with «1» in Caelebs) is not a sign of a widow; «ij [blot]de et m.» is «eodem et mense», not a month name; «4» with a loop looks like «ч», «7» with a stroke and «8» with a loop like «0», «±» is «1» with a stroke (state unclear); S as Ł, T as K, «sl» as «la»; in a Polish hand of the 1810s «cz» looks like «r» and «wr»; 3/5 in the age and in the last digits of a house are often overwritten: without support keep the first reading with a note.
- **Consistory copy of several decades** («Copia Librorum Metrices Natorum, Copulatorum et Mortuorum de Parochia …»): booklets by period, each with births, marriages and deaths; marriages in blocks of 3–20 scans, one page per scan, a strip of the neighbouring page visible at the edge (do not read it). Booklets may be out of chronological order (1836 between 1790 and 1791): take the year from the page, not from the previous scan. Within one case three blanks change together with the hand: (1) Mensis column, no parents (until ≈ 1810); (2) «Dies et Mensis»: day and month in the cell, «d°» the same, year as a line «Anno 18..» mid-page, father from ≈ 1811, mother from ≈ 1818; (3) Mensis, printed «183» + a digit by hand, long records with «nata», «de parentibus» and a second house. A line «Anno …» does not always close the previous year: a November record may follow a January of the next year. At the end of a booklet: the dean's certification «Collatum et cum suo Originali … concordare testor» with a seal; at the bottom of the page (from 1839) totals «Transl. / Summa Lat. / Summa Anni» (useful to check the number of records); at top right in pencil a page number not from the book. Not records: the booklet heading above the blank, «Pag. …» in the margin, certifications, totals, visitations. A page photographed twice gives two scans with the same first record: read one. Below a record: consent, permits, dispensations, «Copulavit …» of another priest: a note, not a witness. A signature «Benedixit Matrim. … Par. loci» on a page is the priest of all its records.
- **Traps of hands of 1790–1840s in the copy**: long s reads as p, capital S as T or J, F as J or S, O as Ch, R and B as D, K as U, M as Kh, Z as Ł; «1» with a hook looks like «7». Weddings were mostly on Sundays and feast days: a date on a weekday is a reason to reread the digit, not to correct it without the letters. Folk form of a name and a nickname may appear for the same person in different records: compare by house and the couple's children.
- **Microfilm**: a frame is a spread. A frame marked «ПЕРЕСНЯТО НАМЕРЕННО / INTENTIONALLY REFILMED» is a reshoot of the neighbouring spread: read one of the pair (the clearer), keep the other as a spare for unclear words. Marks «SMEARED INK», «FADED DOCUMENT» warn about the ink. The scan number is the film frame or image number, not the book page.

## What becomes of it in the bank
A record = a `marriage` event in the reading's `events[]` (not `households`): the main person is the groom, `date` is the wedding day, `number` the record number when there is one (this form has none).

| In the record | In the bank |
|---|---|
| groom (given name, surname, age, state, house, village) | main person (`main: true`), `age`, attributes `marital` («caelebs»/«viduus»), `place`: village, house number: `note: house N` |
| bride | person with `spouse` to the groom, her `place`: her village |
| groom's father, mother | `child` from the groom to them; mother: the maiden surname after «n.» as surname, the husband's (the father's) added second |
| bride's father, mother | `child` from the bride to them |
| deceased | attribute `note` («покійний на час запису») |
| witnesses | `witness` to the groom |
| «vidua post def. X» | person X with `spouse` to the bride (late husband); a widower's late wife with `spouse` to the groom |
| «Copulavit …» | `officiant` to the groom (from the priest); two «Copulavit» under a record: two priests |
| consents, permits, certificates | event attribute `note` (`attributes`), in full with number and date |
| non-peasant occupation («ludimagister», «miles ad tempus dimissus») | person attribute `occupation` |

**Surname** is written in the masculine and in the local spelling (check against the case dictionary); for women «Стадницька» → «Стадницький». Given names in the Ukrainian form of the Latin one («Joannes» → «Іван», «Gregorius» → «Григорій»).

**Age** counts from the year of the event: 23 in 1882 → birth [1858, 1859] (`calculated`). If the reading has no `date`, the reading's `year` remains the basis for age.

## Reading example (fictional people)
```json
{
  "scan": "203",
  "year": 1882,
  "places": [
    { "key": "pyr", "name": "Пирятин", "type": "settlement" },
    { "key": "bish", "name": "Бишків", "type": "settlement" }
  ],
  "events": [
    {
      "key": "r1",
      "type": "marriage",
      "date": "1882-02-05",
      "attributes": [{ "type": "note", "value": "In matrimonium hoc dederunt consensum patres minorennium sponsorum coram citatis testibus" }],
      "members": [
        { "key": "g", "main": true, "given": "Іван", "surname": "Тестенко", "gender": "male", "age": 23, "place": "pyr",
          "attributes": [{ "type": "marital", "value": "caelebs" }, { "type": "note", "value": "house: 104" }] },
        { "key": "b", "given": "Євдокія", "surname": "Вигадана", "gender": "female", "age": 19, "place": "bish",
          "attributes": [{ "type": "marital", "value": "caelebs" }] },
        { "key": "gf", "given": "Григорій", "surname": "Тестенко", "gender": "male" },
        { "key": "gm", "given": "Анастасія", "surname": "Кудрик Тестенко", "gender": "female",
          "attributes": [{ "type": "note", "value": "покійна на час запису" }] },
        { "key": "w1", "given": "Андрій", "surname": "Свідок", "gender": "male" },
        { "key": "pr", "given": "Григорій", "surname": "Священик", "gender": "male",
          "attributes": [{ "type": "occupation", "value": "кооператор парафії" }] }
      ],
      "ties": [
        { "person": "b", "other": "g", "type": "spouse" },
        { "person": "g", "other": "gf", "type": "child" },
        { "person": "g", "other": "gm", "type": "child" },
        { "person": "gf", "other": "gm", "type": "spouse" },
        { "person": "w1", "other": "g", "type": "witness" },
        { "person": "pr", "other": "g", "type": "officiant" }
      ]
    }
  ]
}
```
A priest in several records is each time a separate `members` element with its own key (person keys are unique within a scan's reading); the bank keeps mentions, merging the priest into one person is a matter for loading.

## Pitfalls
- **Date column**: the day stands above the month word, the year only by the first record; a ditto mark means the same date. A month without a day: `date: "1882-05"`.
- **Two house numbers**: groom's and bride's; the village may be written by only one number (then it belongs to that one, and the other is not guessed).
- **«def.»** stands before the name of the deceased **separately for father and mother**: «filius def. Joannis et def. Annae»: both deceased; «filius def. Joannis et Annae»: only the father.
- **Cursive and surnames:** «Bilecki» and «Blyznak», «Brunec» and «Brunet», «Hudec» and «Huder» read alike; check against the locality's surname dictionary (`hints`). A surname absent from the locality but similar to one present is a reading error.
- **Duplicate scans** and half-pages: check whether a scan repeats the neighbouring one (the same spread) before reading.
- **Copy pages:** marriages of one year stand as a block inside the book, between blocks of births and deaths; the block's bounds come from the copy's title and the certification sheet.
- **Cyrillic form (1875):** the first years in the same book: the blank is bilingual, but records are in Cyrillic and Russian («дочка ум. Даніла Демчина и Анны з д. Оришин», «Венчал Иоанн Гавришкевичъ»); reads worse, more doubts.
- **The folk form of a female or male name has several meanings and differs between scribes** («Juśka»: «Євдокія», «Feśka»: «Феодосія», «Pańko»: «Павло» or «Пантелеймон», «Kostia»: «Констянтин»; «Xaveria» and «Xenia» the same scribe writes differently for different people). Only another record of the same person decides (birth, the couple's children, a second marriage), not a single record.
- **Month once under the column header** (1820s): «g» in «gbr» may be 8 or 9; the weekdays of all records under the header (Sundays) and the month of the next page decide. The year at the top of the page is often written over an old digit: the row dates decide. Feast days (21.11) also give a weekday wedding.
- **Page numbering changes**: first every page is numbered, later only the right one; the reliable counter is the sheet. A priest's signature may stand mid-table between groups of records of different priests.
- **A family shows through the house**: when the surname is blurred but the house is clear, look for who was born in that house in those years; the bride's house often matches the house of the couple's children.
- **A hand that writes «Maćko» and «Marko»** tells them apart only by the shape of the second letter: read a surname «Ma?ko» with a 300 % crop and check against the house.
- **Small «l» and «t»** are identical in a hand of the 1840s (Kutynycz = Kulynycz): a surname in «Kut-», «Lit-» not in the dictionary, check by swapping t ↔ l. **Capital H** looks like A («Hnidec» as «Anidec»): check by swapping A → H. In a Polish hand of the 1820s **P** looks like M, **D** with a loop and «m» like «Jgn», «2» with a faint top like «1» (age 16 = 26): without checking against the parish's families, blind reading of such a hand was wrong in half the records (of a Latin hand of the 1830s: in 13 %).
- **Grandparents in the NOMEN cell** (hand of 1838+: «natus de Patre N filio X et Y, et Matre M filia Z et W»): the mother's surname is her father Z's surname; grandparents go only into a note. A woman's surname with «1» in Vidua, different from her father's surname, is her late husband's surname without his given name: the maiden surname is the father's; do not use post.
- **Repeated records of the same couple in the same book** (a later record repeats an earlier one with other witnesses, age or house) occur: do not merge while reading, mark them as a pair of rows with notes; merging is a matter for loading.

## Order of reading a record
One careful reading while the scan is in front of you; no separate "check later" passes. Measured on the Kamionka books (2026-11): fast reading of whole pages gave an error in a given name or surname of the couple or parents in over half the records, and four passes over the same book cost twice as much as one careful reading.
1. **Map of the book before reading.** A montage of reduced frames: service frames, title, spreads with records, reshoots, empty pages; year and page number of each spread; where the hand and language change. Column bounds of the blank in pixels for one typical frame of each hand (overview with a grid), with a margin for frame shift.
2. **Page.** Count the records by the blank's horizontal lines and dates; after reading the number of records must match. A line across the whole table between records is a note of the record above it (consent, permit) or a visitation, not a record.
3. **Record: a 150–200 % crop** of the full page width. Given name, surname, parents from the NOMEN cell top to bottom; where a line wraps, syllables are written with a hyphen («Zrazkow-na»).
4. **Date: a separate 300–400 % crop of the Mensis column**: day, month (in the cell or under the header), year. «7bris, 8bris, 9bris, Xbris»: September, October, November, December; «9» with a flourish looks like «g» («gbris»), «8» like «9». Weddings were almost always on Sunday or a feast day: a date on a weekday is a reason to reread the digit. Record order is not always chronological: a discrepancy goes into a note, without correction.
5. **Age and state: a narrow strip of the Aetas, Caelebs, Viduus columns together with the blank's header**; without the header the state columns get confused. Read the age as is: brides of 14–16 and grooms over 50 occur.
6. **Each surname straight into the locality dictionary** (`hints`, the parish's surnames from the database). If it is absent or rare, and a frequent one is one or two letters away, reread the word with a 300–400 % crop. If the letters allow the dictionary form, write it, with the document spelling in a doubt or note; if they do not, write it as read, with a doubt. Do not force it to fit the dictionary: the dictionary has errors from earlier readings.
7. **Each record straight against other records of the parish** (next section), while the crop is open.
8. **After the page**: number of records, priest's signature, new spellings and traps of the hand into the case notes, so the next page is read with them.

## Letters that get confused
Latin script, cursive of the 1820–1860s:
- capital **B / K** («Buczma» reads as «Kuczma»), **T / K / F**, **J / T / I**, **Ż / Ł / Z**, **P / L** («Punio» as «Lunio»), **S / L**, **H / St** («Hasiuk»: Stasiuk);
- small **a / o** («Wawk»: Wowk), **m / n** and **in / m** («Hrymiszyn»: Hrynyszyn), **u / n**, **ł / t** («Zatużny»: Załużny), **c / e / i**, **cz / ez / w** («Kwozan»: Koczan), **ch** = `х`, not «ч» («Sechna»: «Сехна»), **sz / ss**, **y / ij**, **d / cl / el**;
- feminine endings hide the stem: drop «-icha», «-owna», «-czycha» and look up the masculine form in the dictionary.
Cyrillic, cursive of the 1850s: **`п` / `т`**, **`ш` / `щ`**, **`г` / `ч`**, **`и` / `н`**, **`в` / `б`**, **`з`** with a tail / **`й`**, **`Г`** with a loop / **`Є`**, **`Іо` / `Га`**, **`ѣ`** = `і`, **`ѳ`** = `ф`, «неб.» before a name: deceased.
Rule for all pairs: a word read that is not in the locality dictionary is checked by swapping one of these letters before putting a doubt.

## Checking against other records of the parish
A marriage record names six people, and almost all of them appear in other records of the same parish. If the database the bank will go to already has the parish's births or deaths (or another of its books), check each record against them right during reading. This is evidence independent of the reader: in `201/4а/2368` this check found errors that neither of two readings saw.
- **The couple's children**: births where the father has the groom's given name and the mother the bride's, from the year of the marriage to 30 years after. The father's surname and the mother's maiden surname must match what was read, the house must match the groom's.
- **Own birth** of groom and bride: a child with the same given name, year = marriage year − age (± 2), parents with the names from the record, the same house.
- **House**: who was born and died in the house with this number in the same years.
- **Widows and widowers**: the death of the named husband or wife, children of the previous marriage.
- **The same people in the same book**: witnesses, parents, couples recur a few pages later; a word unclear in one record reads in another.
What to do with the result:
- a match: the record is confirmed;
- the database gives a spelling one or two letters from what was read: a fresh 300–400 % crop of the word; if the letters allow it, write the database spelling and a note «у документі …»; if not, keep it as in the document and put the pair up for the person's decision;
- **the letters decide, not the database**: indexes have errors too, and the mother in a birth record may be named differently than at the marriage; what is not in the record (parents, age, house) is not added from the database;
- no match: not an error (a bride from another parish, a gap in the database), but exactly these records are worth a second look with fresh crops: reading errors concentrate in them.
The check tool is the database's job, not Imennyk's (in Predok's ddb: checking marriage couples against the parish's births).

## How much to check
A full second reading of the book is not always needed. The order that gives the most for its cost: (1) one careful reading with each record checked against other records of the parish; (2) a second look with fresh crops only at records with no match at all; (3) a sample blind reading of one or two spreads by another session, counting discrepancies by kind: given name or surname, date, the rest; (4) a full second reading of a hand only when the sample showed an error in a given name or surname in over 10 % of records or at least one date error. A weaker reader as checker of a stronger one does not work: it gives many discrepancies and few corrections.

## Checks before writing
The number of records on the scan matches the number of «Copulavit» lines or signatures; the age of minors (under the Austrian Civil Code of 1811: under 24, both groom and bride) matches the note on consent of the father or guardianship court; widows have the late husband named.

## Markup
When the scan has been marked up by the model (`markup.mjs run`; [workflow.md](../workflow.md#reading-with-markup-читання-з-розміткою)):
- **Record** (`lines` of the `marriage` event): the record's lines in all columns: date, house, the NOMEN cell of groom and bride with parents, age and state, witnesses, and also the notes under the record and its own «Copulavit» if it stands under this record. The parish priest's signature at the bottom of the page, visitations, certifications and headings are lines without a record.
- **Person**: the line in the NOMEN cell or in the witnesses column where their name stands; the groom's parents are often on the same line as him («… filius Lucae … et Parasceviae n. …»): point to the same line, and their given names and surnames can be given as word boxes. The mother's maiden surname after «n.» is a separate word.
- **Unreliable:** the NOMEN cell is several short lines in a narrow column, next to the age and state columns with single digits; the model may give them as separate lines or merge them with the neighbouring column. Age digits and the state «1» are not names: take them into the record only if the model gave them their own line. Not measured on real books.
