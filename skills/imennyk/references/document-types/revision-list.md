# Revision lists («ревизскія сказки», «ревізькі казки»)

A list of the taxed people of one estate or community, drawn up for a revision: every man and woman of each family, with ages, and what became of the men since the previous revision. This file covers the printed form of the 10th revision (1857–1858) for landowners' peasants, seen in `ДАЖО` f. 118, op. 14 (Volodymyr county). The form of the women's page is described from the standard printed form and has not been checked on many scans yet: compare the first scans of a case with it.

## What a page looks like
- **Title page of a village:** «Ревизская Сказка. Тысяча восемсотъ … года … дня, … губерніи … уѣзда деревни … помѣщика … о состоящихъ мужескаго и женскаго пола крестьянахъ». It gives the date of the list, the village and the owner. A case holds many villages, each with its own title, date and family numbers from 1.
- **Table over a spread:** the left page is men («Мужескій полъ»), the right page women («Женскій полъ») **of the same families**. A family is matched across the pages by its number, not by height.
- **Men:** family number at the 9th revision and at the 10th; names; age at the last revision (1850), or a word for those who came after it («новорожденный»); «Изъ того числа выбыло» — when and how he left (died, recruited, moved, fled); «Нынѣ на лицо» — age now.
- **Women:** family number; names; absence, when noted; age now.
- **Footer:** «Итого мужескаго пола на лицо», «Итого женскаго пола на лицо» — men and women present on the page. The end of the village has the grand total and signatures.

## What becomes of it in the bank
- **Family = `census` event** in `events[]`: `number` — the number at the 10th revision, `date` — the day of the title (`1857-12-28`), `place` — the village. The number at the 9th revision and the owner go into `note` attributes of the event.
- **Main person** (`main: true`) — the man the family is written under, the first of the family, even when he died after 1850: the ties of the others are named from him.
- **Age now** — `age`. **A man who left** has only the age of the previous revision: `age` with `age_year: 1850`, and a `note` with the words of the column («умеръ 1853», «въ рекруты 1854»). A man with both ages gets the present one; the age of 1850 goes into a `note` only when the two disagree by more than a year or two.
- **Ties** — only those the row names, counted as in a confession household ([confession.md](confession.md)): «жена» `spouse`, «сынъ», «дочь» `child`, «братъ», «внукъ», «племянникъ» `kin` with `relation`, `up`, `down`. «Его», «ихъ» refer to the last named adult. A woman's row names whose wife or daughter she is («Ивана Петрова жена Марія»): the tie goes to that man of the men's page. When two men of the family fit, there is no tie but a `note`.
- **A family over a page break** — on the next scan an event with `continues: {scan, household}` (the scan and the key of the family), without a main person; ties may use `@head` and `@spouse`.
- Names — letter for letter, in the document's spelling. A surname written only with the head is not copied to the others in the reading.

## Pitfalls
- A blank age now means the man is not present; it is not an unread cell. A person present has no entry in the column of those who left.
- The ages of 1850 and of the list stand in different columns: do not swap them. The difference is about 7–8 years.
- «1-й», «2-й» after a name tell brothers of the same name apart: they are part of the document's text and go into a `note`.
- Ages of infants are in months or weeks («½», «3 мѣс.»): kept as a string.

## Checks before writing
- Men with an age now on the page = the footer of the men's page; women = the footer of the women's page. The sum of the pages = the total of the village. A difference is looked up on the scan and written down; the reading is never fitted to the total.
- Family numbers of the 10th revision run without gaps within a village.
- Every family number of the women's page is on the men's page, or the family has a note (a family of women only).

## Markup
The record of a family is the lines of its members on both pages; a person's line is the line in the name column. How the model cuts this form is not measured: check it on the first scans of a case.
