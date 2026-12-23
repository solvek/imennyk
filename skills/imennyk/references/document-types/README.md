# Document types

Each type of archival document Imennyk indexes has its own file here: what a page looks like, what to read on it, what it becomes in the bank (event, persons, ties, attributes) and the known pitfalls. An agent taking on a case of a type new to it reads the type's file **before** [workflow.md](../workflow.md) (the general order of work and the commands, the same for all types).

| Type | File | Event in the bank | People in a record |
|---|---|---|---|
| Confession registers (Russian Empire, Orthodox) | [confession.md](confession.md) | `confession` — one household | the head of household and every household member, with ties |
| Revision lists of the 10th revision (Russian Empire, 1857–1858), peasants of an estate | [revision-list.md](revision-list.md) | `census` — one family, in `events[]` | every man and woman of the family, those who left since the previous revision too |
| Metric books (births, marriages, deaths) | [metric-books.md](metric-books.md) | `birth`, `marriage`, `death` — in `events[]` of the reading | child, parents, godparents, priest, witnesses… |
| Galician metric books: marriages, Latin form «Sponsus — Sponsa — Testes» (the old form of the 1780s – 1860s and the bilingual one of the 1870s and later; order of reading a record, letters that get confused, checking against other records of the parish) | [metric-books-latin.md](metric-books-latin.md) | `marriage` — in `events[]` | groom, bride, their parents, witnesses, priest |
| Soviet civil registry act books (ZAGS / RAGS, 1940s): marriages; one act per scan, its back on the next scan, numbering per village council | [civil-acts-ussr.md](civil-acts-ussr.md) | `marriage` — in `events[]` | groom, bride (only the important fields) |
| Soviet civil registry act books (ZAGS / RAGS, 1940s): deaths; the same layout as marriages, two printings, councils bound in reverse order | [civil-acts-ussr-deaths.md](civil-acts-ussr-deaths.md) | `death` — in `events[]` | the deceased, the informant (only the important fields) |

A confession household is a `confession` event, read as `households[]`. All other documents are records (metric entries, marriage banns, notarial deeds): an event with a date and place in `events[]`, people with role ties; format — [workflow.md](../workflow.md), "Reading into JSON".

## Markup: what to attach to what
When a scan is marked up by the model, the reading attaches entities to markup lines ([workflow.md](../workflow.md), "Reading with markup"). The model gives only lines; the reading builds the record.

| Type | Record (`record`, the event points to it) | Person's line (`line`) | Words (`word`) | Reliability |
|---|---|---|---|---|
| Confession register | the lines of the household members, from the head to the last member | the line in the name column holding the person's name | name boxes, if the agent gives them; the compact notation gives no words | the compact notation does the attaching itself; how the model cuts the table on real pages is not measured ([confession.md](confession.md#markup)) |
| Revision list | the lines of the family's members on both pages | the line in the name column holding the name | none needed | not measured ([revision-list.md](revision-list.md#markup)) |
| Metric book | the record's lines on this scan: date, name, parents, godparents, priest | the line holding the name | boxes of given names and surnames | lines on a form with columns may be cut by column ([metric-books.md](metric-books.md#markup)) |
| Galician marriages (Latin form) | the record's lines in all columns together with the notes and «Copulavit» under it | the line holding the name | name boxes; «n.» of the mother's surname is a separate word | as in metric books ([metric-books-latin.md](metric-books-latin.md#markup)) |
| Civil registry acts (ZAGS / RAGS) | the lines of the right page (the front of the act) | the cell «Ім'я» of the person's column | none needed | the model cuts each cell into its own line ([civil-acts-ussr.md](civil-acts-ussr.md#markup)) |

A new type: a file on the same plan — appearance, columns, event and roles, ties, reading rules, pitfalls, markup (what is a record and a person's line), example cases — and a row in this table.
