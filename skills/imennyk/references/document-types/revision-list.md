# Revision lists («ревизскія сказки», «ревізькі казки»)

A list of the taxed people of one estate or community, drawn up for a revision: every man and woman of each family, with ages, and what became of the men since the previous revision. This file covers the printed form of the 10th revision (1857–1858) for landowners' peasants, seen in `ДАЖО` f. 118, op. 14 (Volodymyr county). Described from about seventy lists of file 302, by some thirty clerks; compare the first scans of another case with it.

## What a page looks like
- **Title page of a village:** «Ревизская Сказка. Тысяча восемсотъ … года … дня, … губерніи … уѣзда деревни … помѣщика … о состоящихъ мужескаго и женскаго пола крестьянахъ». It gives the date of the list, the village and the owner. A case holds many villages, each with its own title, date and family numbers from 1.
- **Table over a spread:** the left page is men («Мужескій полъ»), the right page women («Женскій полъ») **of the same families**. A family is matched across the pages by its number, not by height.
- **Men:** family number at the 9th revision and at the 10th; names; age at the last revision (1850), or words for those who came after it («новорожденный», «переведенъ изъ села … въ 1856 году»); «Изъ того числа выбыло» — when and how he left (died, recruited, moved, fled); «Нынѣ на лицо» — age now.
- **Women:** both family numbers; names; «Во временной отлучкѣ» — since when; age now. Women who left or died since 1850 are not listed.
- Ruled lines across both pages separate the families.
- **Footer:** «Итого мужескаго пола на лицо», «Итого женскаго пола на лицо» — men and women present on the page. The last page has «Итого на лицо» of the page, «Всего наличныхъ … душъ» of the village and a certificate of the owner or his attorney across both pages.
- A blank form crossed out may stand between the title and the list.

## What becomes of it in the bank
- **Family = `census` event** in `events[]`: `number` — the number at the 10th revision, `date` — the day of the title (`1857-12-28`), `place` — the village. The number at the 9th revision and the owner go into `note` attributes of the event.
- **Main person** (`main: true`) — the man the family is written under, the first of the family, even when he died after 1850: the ties of the others are named from him.
- **Age now** — `age`. **A man who left** has only the age of the previous revision: `age` with `age_year: 1850`, and a `note` with the words of the column («умеръ 1853», «въ рекруты 1854»). A man with both ages gets the present one; the age of 1850 goes into a `note` only when the two disagree by more than a year or two.
- **Ties** — only those the row names, counted as in a confession household ([confession.md](confession.md)): «жена» `spouse`, «сынъ», «дочь» `child`, «братъ», «внукъ», «племянникъ» `kin` with `relation`, `up`, `down`. «Его», «ихъ» refer to the last named adult. A woman's row names whose wife or daughter she is («Ивана Петрова жена Марія»): the tie goes to that man of the men's page. When two men of the family fit, there is no tie but a `note`.
- **A family over a page break** — on the next scan an event with `continues: {scan, household}` (the scan and the key of the family), without a main person; ties may use `@head`, `@spouse` and `@<n>` — the n-th member of the family in the order the earlier scans wrote them (a stepson of the head's son begun on the previous scan).
- Names — letter for letter, in the document's spelling. A surname written only with the head is not copied to the others in the reading.

## Pitfalls
- **A heading row is not a person:** «Луки Демянова сыновья:» gives the father to the numbered rows under it.
- **A man with another 9th number and a dash for the 10th** inside a family («42 | —», «пасынокъ», «пріимышъ») belongs to that family: he was moved from another estate. His number at the 9th revision goes into a `note`.
- **Words written down the column** in syllables beside several men («пере- / ведены / изъ села / …») belong to each of them.
- **Men with their own surname and no numbers** at the end of a family, all gone since 1850: members of the family as the form places them, without a tie.
- **«Его же отъ первой жены дочь»:** the daughter is tied to the man only; the wife listed above her is not her mother.
- **The men's «now» column runs into the fold:** a digit may be hidden; the age of 1850 plus 7 is a check, not a source.
- A blank age now means the man is not present; it is not an unread cell. A person present has no entry in the column of those who left.
- The ages of 1850 and of the list stand in different columns: do not swap them. The difference is about 7 years.
- «1-й», «2-й» after a name tell brothers of the same name apart: they are part of the document's text and go into a `note`.
- Ages with a fraction («1/2», «40 1/2») are written as they stand, with `age_year` even for the age now (`1857`): then the birth is counted from the whole years. Months and weeks stay a string without a birth year.
- A man born after 1850 («новорожденный») who also left has no age at all: only the notes.

- **Matching totals do not prove the names.** In the trial (13 pages, Gemini 4 Neon, low effort) every page total matched, yet 29 of 106 persons had a wrong letter or a wrong name. The model puts a familiar name in place of a local one: «Павелъ» for «Панасъ», «Олена» for «Оксеня», «Филиповъ» for «Фоминовъ», «Дорофей» for «Дарофей», «Тимоѳей» for «Тымофей». Check every name on the scan.
- **«6» like a tall «b»** is read as 1 or 15; the last digit of a year (1851 / 1857, 1855 / 1856) is misread too. The age of 1850 plus 7 shows such errors for men; nothing shows them for women and for those who came after 1850.
- **A bar over a letter** marks both «п» and «т»; a final «к» looks like «н»: surnames with them get a doubt.

- **One village, several lists.** Each owner's part has its own list, title and numbers; household people («дворовые») come before the peasants and number their families from 1 again, sometimes on the same page, where the footer counts only one of the two groups. Short supplements of a few weeks later («дополнительная») hold one to three families with numbers of the main list.
- **The name of the village is not its identity.** Several villages of the county share a name, and the title writes a case form («Мельниковъ» — «Мовники»). Compare the surnames with a later confession list of each candidate.
- **A leaf may be missing on the film or bound in the wrong place:** a gap in the numbers of the 10th revision shows it. A sheet put into another family is moved by its 9th number and by the men its rows name.
- **The clerk's own slips stay:** a 9th number that differs between the pages, an age that does not add up to 7 years, a total one off. They are written down as they are, with a remark.
- **«X онъ же Y», «X или Y»** (a surname or a given name): the first in the field, the second in a `note`.
- **Letters of these hands that mislead a model:** «к» in the middle of a word like «н» or «п» (endings «-укъ», «-ичъ» read as «-унъ», «-инъ»); «ст», «т» like «ф» («Анафасія» for «Анастасія», «Марфа» for «Марта»); «л» with a bar over it like «т» («Войтощукъ» for «Волощукъ», «Буксато» for «Буксало»); a capital «Р» with a loop like «Д» («Доманюкъ» for «Романюкъ»); a final «ъ» like «а» («Мысюка» for «Мысюкъ»); «ы» like «ви» («Хотвинія» for «Хотынія»); «ч» like «г» («Ангарукъ» for «Анчарукъ»). The same surname elsewhere in the list, and the surnames of a later list of the village, settle most of them.

## Order of reading
1. One page — one request, the left page first; the women's page is read with the men's reading at hand, since women are named by their men («Іова Лукова жена Анна»).
2. The pages of a village are put together by the family number, then the checks below.
3. Every row is compared with the scan, names first. Then the bank, and `indexing derive-names`: it fills the surnames and patronymics that the list does not write.

## Checks before writing
- A tie to a person absent from the list (a widow's husband, the mother of an illegitimate child) finds nobody: that is a remark, not an error.
- Men with an age now on the page = the footer of the men's page; women = the footer of the women's page. The sum of the pages = the total of the village. A difference is looked up on the scan and written down; the reading is never fitted to the total.
- Family numbers of the 10th revision run without gaps within a village.
- Every family number of the women's page is on the men's page, or the family has a note (a family of women only).

## Markup
The record of a family is the lines of its members on both pages; a person's line is the line in the name column. The model finds nearly every line; one or two persons in a hundred need a box of their own. Mark up all the scans of a list before its readings are linked and loaded.
