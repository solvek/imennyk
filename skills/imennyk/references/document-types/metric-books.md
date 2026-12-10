# Metric books (births, marriages, deaths)

A Russian Empire metric book: three parts per year — births and baptisms (part 1), marriages (part 2), deaths and burials (part 3). Each record is a separate event with a principal person and roles. Example: the Khvorostiv metric book of 1885. General order of work — [workflow.md](../workflow.md). A metric record is read into `events[]` (an event with `type`, `date`, `number`, people and ties), not into `households[]`; the Latin Galician marriage form — [metric-books-latin.md](metric-books-latin.md).

## Kinds of records
| Kind | Form columns | Event, principal | Roles |
|---|---|---|---|
| Births (Russian Empire metric book, part 1) | counter m/f; month and day of birth and baptism; name; parents, estate, religion; godparents; who baptised; witnesses of the record | `birth`, the child; «Дата» — birth, «Дата акту» — baptism | «Батько», «Мати», «Хресний батько чи мати», «Офіціант», «Акушерка» (`midwife`; «Obstetrix», in metric books after 1833), «Свідок» |
| Marriages (part 2) | left page: number; month and day; groom — estate, name, religion, which marriage; his age; bride — the same; her age; who married them. Right: sureties «по жениху» and «по невѣстѣ», signatures of witnesses | `marriage`, the groom | «Наречений», «Наречена» (age — the person's «Дата», `24р`; which marriage — «Сімейний стан»), «Офіціант»; sureties — «Свідок» with note «поручитель по жениху / по невесте», from the scan of the right page; parents, if named |
| Deaths (part 3) | number; dates of death and burial; who died, estate; age; cause; who confessed and buried; where buried | `death`, the deceased; «Дата» — death, «Дата акту» — burial; the record's «Місце» — where buried, when stated | «Офіціант»; relatives, if named (`Чоловік чи дружина`, `Батько`, …) |

Deaths (part 3, Russian Empire): left page — counters m/f, month and day of death and burial, «званіе, имя, отчество и фамилія умершаго», age m/f, the line of the priest and the sexton; right — «отъ чего умеръ», «кто исповѣдывалъ», «кто совершалъ погребеніе и гдѣ погребены». Event `death`: «Дата» — death, «Дата акту» — burial; age — the «Дата» of the deceased's row with a unit (fractions: «1/12» — `1м`, «7/30» — `7д`, «2/52» — `2т`); cause — `cause`. A child is written «крест. [father in the genitive] — [name]»: a «Батько» row, and the child's surname from him. Infants from the birth records of the same year are worth marking in a note — it is the same person.

Check that the left and right pages really are a pair: in photos of a book the right page is sometimes shot as a separate file, and the pair shows only on the photo of the spread (in Khvorostiv, o_185_1 showed that o_184 holds the sureties of marriages 7–12, not 1–6). Identical files (same MD5) are read once.

## Markup
When a scan is marked up by the model (`markup.mjs run`; [workflow.md](../workflow.md#reading-with-markup-читання-з-розміткою)):
- **Record** (`lines` of the event) — all lines of this record on the scan: number and dates, name, parents, godparents, who baptised, witnesses. A line standing between two records and belonging to both (a shared date, a line across the whole table) goes into the record it starts; lines across the whole table that are not a record (totals, signature) are lines without a record.
- **Person** — the line holding their name; father and mother are often on one line — both point to it, and each one's surname can be given as a word box.
- **Right page of the spread on another scan** (marriage sureties, causes of death): lines of another scan are not named in this scan's reading — such persons get a line without a position, with text (`{key, text}`), in the same record.
- **Unreliable:** the model may cut a form with columns into separate lines by column, or may drag a line across several columns and across the boundary of two records. Then one model line cannot be given to two records: put it in the record that owns most of it, and give the other record a record `box` or a reading line with `box`. Not yet measured on real metric books.
