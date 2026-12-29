# Reading the scans of a case into a bank
A typical task: there are scans of an archival case (metric book, confession register, revision tale), sometimes with a machine transcription (HTR) too; each record must be read and everything it gives written into the **bank** («банка») — the case's local database `bank.sqlite`. This document is the agent's order of work. The commands below are `node <skill>/scripts/indexing.mjs <command> <case> …`, where `<skill>` is the folder of `SKILL.md` and `<case>` is a case key of the workspace (`ДАЖО-1-74-406`) or the path to a case folder.

A person reviews the bank first ([review.md](review.md)), and only then is it loaded into a database (for example, ddb) by that database's tools. Imennyk writes nothing into databases.

Before reading a new document type — the type's file in [document-types/](document-types/README.md).

## Input
- Scans of one case. FamilySearch scans — [familysearch-scans.md](familysearch-scans.md). A scan is named by its image number («603»); a prefix (`n_003`, `n_057-058`) only when the number is ambiguous. The scan name becomes the page of the citation.
- **Wikimedia Commons PDFs:** for a multi-page PDF on Wikimedia Commons (`https://commons.wikimedia.org/wiki/File:<name>.pdf`), each scan has its own page URL: `https://commons.wikimedia.org/w/index.php?title=File:<name>.pdf&page=<N>` (1-based page number). Put this per-page URL in `scans.json` (`url`) so every citation links directly to the scan.
- Facts about the case from the owner: repository, call number, title, link to the scans; for several parishes in a case, the first scan of each.
- Optional: an HTR transcription (`<scan>.txt`, `<scan>.lines.json`). It is only a hint at where a line is and which words to look for; we always read from the scan.

## The case folder
In the workspace ([workspace.md](workspace.md)) a case has the key `<archive>-<call-number>` (e.g. `ДАЖО-1-74-406`, `workspace.mjs key`):
- `<cases dir>/<key>/bank.sqlite` — the bank: scans, text lines, persons, households and events, ties, attributes, doubts, the case dictionary, runs (author, model, session, sha of the reading procedure, error rate);
- `<raw scans dir>/<key>/` — full-size scans `<scan name>.jpg`; they are not committed, Gortach shows the needed spot from them. `workspace.mjs case <key>` prints the paths.

Without a workspace a case is a folder at a path, as before: `bank.sqlite` and `raw/` inside it.

**One case — one folder and one database.** A new parish of the same case is a new run in the existing database ([below](#a-new-parish-of-the-same-case)). Banks and scans of real cases contain people's names: they do not go into public repositories.

## Commands
| Command | What it does |
|---|---|
| `operator [--set <credit>]` | no case: prints the indexing author or records it ([workspace.md](workspace.md#who-indexes)); in a workspace — into `imennyk.yaml` |
| `init` | creates the database; in a folder that already has one, changes nothing |
| `scans <scans.json>` | adds scans: `[{name, url, width, height, md5?}]`; `name` becomes the page of the citation |
| `run-start --model … [--session … --effort … --sha … --note …]` | creates a run with the indexing author, prints its number; `--note` names the parish; refuses without a configured author |
| `hints [--kind given\|patronymic\|surname]` | prints the case dictionary and the given names, patronymics and surnames already read in this database |
| `ingest <run> <reading.json>` | checks against the schema and writes the reading of one scan in one transaction; dictionary words already present with a different `canon` are not changed but named in `dictionarySkipped` |
| `compact <run> <file>` | a confession register reading in compact notation ([confession.md](document-types/confession.md)) |
| `run-report <run>` | what the database knows about a run: model, scans, doubts, error rate |
| `households` | gives a household to persons of an old database that lack one |
| `merge <other case>` | adds the bank of another case to this one (scans must differ) |
| `dump <file.sqlite>` | text dump for `git diff` (`git config diff.sqlite.textconv "node <skill>/scripts/indexing.mjs dump"`) |

Every command except `dump` has `--json` (one JSON object on stdout instead of text), and every one has `--help`. Any command that opens the database applies new schema migrations; an older script will not open a database of a newer version.

## Order of work
1. **Author.** `operator`; not set up — ask the person how to credit them and record it with `operator --set` ([workspace.md](workspace.md#who-indexes)).
2. **Case.** `init`. If the bank will go into a database you have access to — check against it ([below](#checking-against-ddb-before-reading-звірка-з-ддб-перед-читанням)). Build `scans.json` (name, link to the citation page, width, height, MD5) and add it with `scans`. Download full-size scans into the case's raw scans folder (`raw/` of the case folder or `<raw scans dir>/<key>/`). Scans already in the person's folder — download nothing: `scans.yaml` and links per [local-scans.md](local-scans.md), and `scans.json` then holds only names and links.
3. **Survey.** Look at the first scans whole: cover, title page, page layout, column headings; which scans are which part (births, marriages, deaths), which year; whether a page is a spread over two scans. The title page and cover are not turned into persons: their content goes into a scan attribute.
4. **Run.** `run-start --model <model> --note "<parish>, scans …"`. All scans of a parish are read in one run, even if in parts.
5. **Markup (required).** Indexing always includes segmentation (polygons of the model lines) and row text; skip either only when the person explicitly says so: before a scan is read, `node <skill>/scripts/markup.mjs run <case> <scan…>` finds its lines, and the reading is tied to them ([below](#reading-with-markup-читання-з-розміткою)). No packages — install them first ([markup.md](markup.md)); do not read a scan that has no model markup, whatever the reading route (subagent, web Gemini, agy, batch). Markup runs locally on CPU and costs no model limits. A case read earlier without markup: run `markup.mjs run` on its scans and write the same reading files again with `compact` as a new run, which ties persons to the model lines without rereading.
6. **Reading.** Each scan in enlarged fragments (below), then the reading JSON (or compact notation) → `ingest`. Temporary files go outside the case folder; after writing they are not needed.
7. **After reading.** `run-report <run>`; commit the database (into the private case repository, if there is one) at a checkpoint. Then the person reviews the doubts and checks people in Gortach ([review.md](review.md)): the run's error rate is computed from that.

## Reading («Читання»)
Read scans in enlarged fragments, not the whole page: small handwriting on a whole page cannot be read. With ImageMagick (`magick`):
```
# full-width strips, ~400 px high, overlapping, ×1.6
magick 603.jpg -crop 1240x400+0+300 -resize 160% <temp dir>/603_300.jpg
# one column, ×2.3
magick 603.jpg -crop 640x370+540+400 -resize 230% <temp dir>/603_c.png
# one word, ×4–5
magick 603.jpg -crop 300x60+880+530 -resize 400% <temp dir>/w.png
# compare two spots (the same hand, the same word)
magick a.png b.png -append cmp.png
```
For a confession register spread — `node <skill>/scripts/scan-crops/crops.mjs <scan.jpg> <dir>`: strips of the left and right page with a ruler in scan pixels. Crops are not kept.

Scans differ, even within one case:
- **A clean page scan** often reads as a whole image; only doubtful words are enlarged.
- **A photo of a book** (shadow, perspective, edge of the next page): first a reduced copy (`-resize 45%`) to find the page and column borders; then strips along the text column with a margin on the left — a cut-off line start loses the name.
- **File order is not always page order.** The left page may be in a later file, one file a spread, another a repeat or an enlarged fragment. The left–right pair is determined by the number of records and by the people. Repeats go into a scan attribute, not persons.
- **A record running past the batch** is finished from the next file.

Checks that catch reading errors:
- **Counters.** Running numbers (boys and girls in a metric book, men and women in a confession register) must be consecutive; a gap is a missed record or scan.
- **Totals** of a month, year, parish must match the counters.
- «—», «„» in date and number columns — "same as above".
- **The month** is written above its first date; a date with another month («31 д.» in January) is from the previous year.
- **Name and day.** A child is given the name of a saint commemorated near the baptism day: check a doubtful name against the calendar.
- **Repeats.** The priest, the sexton, godparents are often the same across many records: what is hard to read in one place reads in another.
- **The case dictionary** (`hints`): a dictionary word confirms what was read; a word not in the dictionary is a reason to reread, but not a replacement for what was read.
- **HTR** is a hint at where to look; do not take its word until you see it on the scan.
- Metric book abbreviations and formulas — [dictionaries/words-registers.tsv](dictionaries/words-registers.tsv). It is a reading reference; the tool does not read it.

## Reading into JSON («Читання в JSON»)
The agent does not write SQL: for each scan it composes a reading JSON and passes it to `ingest`. The schema rejects an invalid reading with an explanation. The database keeps text lines, places, households or events with persons (given name, patronymic, surname, gender, age, boxes), ties, attributes, doubts and new dictionary words. Boxes and reading lines become segments of a new scan markup (`layout` with origin `reading`, `segment` with a polygon in fractions of the scan and the line text), and every person, event, tie, place, name mention and doubt points to its segment. On a scan with model markup the markup lines give the location — ["Reading with markup"](#reading-with-markup-читання-з-розміткою). Rereading a scan in another run adds a new markup version and new lines; the old ones are not changed.

- **Household lists and records.** A confession household is read into `households[]` (event `confession`, head). A metric, marriage, notarial record is an event in `events[]`: `type` (`birth`, `marriage`, `death` …), `date` (`YYYY`, `YYYY-MM`, `YYYY-MM-DD`), `reg_date` (the day of the act when it differs, like baptism or burial), `number`, `place`; one person has `main: true`, each person may have their own `place` (village), ties are the same types. Age is counted from the year of `date`. Example — [metric-books-latin.md](document-types/metric-books-latin.md).
- **Everything the record gives.** Every named person is a person: child, parents, godparents, priest, witnesses; the head of household and all household members. Invent nothing: what is not in the record is not in the bank.
- **Spelling as in the document**, pre-reform («Вѣра», «Иванъ», «Никаноровъ»): modernisation and canonical forms are the job of loading into the database.
- **Names without doubt marks.** Given name, patronymic and surname fields hold the most likely full variant; the schema rejects `?` and `…`. Other variants and visible letters go into `doubts` (`variants`, `read`).
- **A word not made out at all is an empty field:** a given name without a surname or a surname without a given name, not a guess; a doubt about the visible letters goes into `doubts`. Not one word of a person made out — no person, and the spot goes into the run report. The same rule applies when a reading is joined with records already entered from another database.
- **A doubt is only about a read word:** given name, patronymic, surname or place name (`element`: `given`, `patronymic`, `surname`, `place`). A tie the line does not name is simply not written; a needed remark goes into a `note` attribute (in the person's language; document words as written). A doubt without its own box takes the person's box.
- **Facts without a column are attributes** (`occupation`, `status`, `marital`, `note`, `serial` …) of a person, household or scan (`scan_attributes`: blank page, title page, household continues). The schema rejects an unknown type.
- **Age** `X` in a list of year `N` gives birth `[N−X−1, N−X]`, marked as computed.
- **A box** is the rectangle of the crop the agent read from, in scan pixels; in the bank it becomes a segment: a household or record — segment `record`, a person with a line — `line`, a box of a name part — `word`. The schema rejects a box outside the scan. Before writing it helps to overlay the boxes on the scan and look. When a scan has model markup, the markup lines give the location of the record and persons, and boxes remain only for words ([below](#reading-with-markup-читання-з-розміткою)).
- **A household across a page or scan break:** in the next reading, the household with `continues: {scan, household}` and members without a head.
- Rules of a particular type (household number, a woman as head, roles in a metric record) — in the type's file in [document-types/](document-types/README.md).

## Reading with markup («Читання з розміткою»)
When a scan has model markup (`markup.mjs run`), the reading refers to the markup lines instead of drawing rectangles: an event points to a **record**, each person to their **line**, a name part with a box to a **word** in the line. The model finds only lines; the reading builds records from lines, and words from boxes.

1. **Scan lines:** `node <skill>/scripts/markup.mjs lines <case> <scan>` — segment id, reading order and frame in pixels (`x y w×h`), top to bottom (`--json` — an array). A line can be cropped: `markup.mjs crop <case> <id> <file>` or `magick` by pixels.
2. **`lines[]`:** each line the reading uses is `{key, segment: <id>, text?}`; the text is the line's transcription as in the document (desirable, not required). A line the model did not find is `{key, box, text?}`; a line not on this scan (the record continues on another scan) is `{key, text}` without a location.
3. **Record:** a household (`households[]`) or a register record (`events[]`) has `lines: [keys of its lines]` in reading order: all lines of the record, including the notes under it and the priest's line, if they belong to this very record. From them `ingest` builds a `record` segment; the record's `box` only extends it (for example, to a column the model did not find). Do not write `line` in a record.
4. **Person:** `line` is the key of the line holding their name; in a one-line record it may be omitted. Do not write a person's `box`.
5. **Words:** `given_box`, `patronymic_box`, `surname_box`, the `box` of a place, doubt, attribute or tie — the word's rectangle in pixels; at least half of it must lie on a line (first on its person's line), and `ingest` clips it to the line's frame. There are no words without a box: a mention without a box points to the person's line, a doubt about a name to that name's word or the person's line.

```json
{
  "scan": "0007", "year": 1885,
  "lines": [
    {"key": "a", "segment": 41, "text": "Марта 2 3 Іоаннъ"},
    {"key": "b", "segment": 42, "text": "Села Вигаданого крестьянинъ Петръ Ивановъ Вигаданий"},
    {"key": "c", "segment": 43}
  ],
  "events": [{
    "key": "e1", "type": "birth", "date": "1885-03-02", "lines": ["a", "b", "c"],
    "members": [
      {"key": "k", "main": true, "gender": "male", "given": "Іоаннъ", "line": "a"},
      {"key": "f", "gender": "male", "given": "Петръ", "surname": "Вигаданий", "line": "b",
       "surname_box": {"x": 1510, "y": 818, "w": 260, "h": 60}}
    ],
    "ties": [{"person": "k", "other": "f", "type": "child"}]
  }]
}
```

Rules `ingest` checks (the reading is rejected whole, the error names the key):
- a segment is a markup line of **this** scan with an outline; one model line — one reading line;
- a line is in at most one record; every record that gives an event has `lines`;
- a person without `line` only in a one-line record;
- a word box lies at least half on a reading line.

The reading is written as a new `reading` markup of the scan: the record, copies of the model lines with the read text, the words. The model markup does not change; rereading in another run is one more `reading` markup. A reading without `segment` and without `lines` in records is written the old way, even on a scan with markup. Confession registers can also be read as a batch through the model API ([batch-reading.md](batch-reading.md)): the request shows the ids of the model lines, the answer is compact notation. The compact confession notation ties persons' lines to model lines by itself, and puts a person's line text (`=`) and lines outside households (`line`: village heading, total, signature) on those lines ([confession.md](document-types/confession.md), "Row text"). What to tie to what in each document type — the type's file in [document-types/](document-types/README.md).

## Checking against ddb before reading («Звірка з ддб перед читанням»)
If the bank will go into a database you have access to (ddb), before reading take the records it already knows, so that loading reuses them instead of creating copies. No access — skip the step.

**Predok snapshots** ([dictionaries.md](dictionaries.md); without sign-in and network there are none, and that is fine too). When the person has signed in to Predok (`imennyk.mjs login`) and knows the id of the parish or place (`P…` from the address of its page on Predok), before reading: `node <skill>/scripts/imennyk.mjs dictionary pull <case> <P…>`. Snapshots of surnames, places and cases land in the case folder (`dictionaries/`) and become the base under the case dictionary: `hints` shows them (note `Predok`), the reading aligns surnames to Predok's forms, `ingest` gives a read place its Predok id in `ddb_map` when the name (and type, if read) matches a snapshot place unambiguously. A Predok case is added to the bank by `node <skill>/scripts/indexing.mjs source <case> <S…>` (prints the local id for the reading's `source` field). The same pair is not asked twice on one day; exit code 5 is the daily snapshot limit, then work without them. Without snapshots everything works as before.

1. **Repository and source.** `pack` requires a source in the bank — a case with a repository. A case Predok already knows (in the cases snapshot, `imennyk.mjs dictionary pull`) is taken by `node <skill>/scripts/indexing.mjs source <case> <S…>` — with its Predok id. A case Predok does not know yet the person enters themselves: `node <skill>/scripts/indexing.mjs source-add <case> --repository "<full name or abbreviation of the repository>" --callno <fond/opys/sprava> --title "<case title>" --type <type> --period <year or range>`. The person or the case's title page gives the fields; the agent does not invent them and does not write SQL. The call number uses `/` (`1/77/1234`), the type is `register` (metric books), `confession` (confession registers), `census` (revisions, censuses) or another from the command's help, the period `1850`, `1850-03` or `1850..1852`. Better write the repository name as in Predok: loading recognizes it by the exact name or abbreviation. A case the snapshot already has is not written by `source-add`, which points to `source <S…>`. A reading refers to the source with the `source` field (the local id the command prints). Without `source`, `ingest` ties a scan to the case by itself only when the bank has exactly one (and says so with `sourceFrom: "only"`); if there are several cases or none, the scan stays without a case and `ingest` warns (`warnings`) — then add the case or `source` and read the scan again.
2. **Places.** The parish, church, villages of the parish and neighbouring settlements go into the case dictionary (the reading's `dictionary`, kind `place`): `word` — the spelling on the scan, `canon` — the name in the database, `note` — `ddb:<place id>`.
3. **Given names, patronymics and surnames of the area** go into the same dictionary (kinds `given`, `patronymic`, `surname`).

The dictionary is extended by a reading that has `dictionary` and no households. A word already in the case dictionary with a different `canon` is not overwritten. Dictionaries are only the case's own, in this case's bank: there are no hints from other cases.

## A new parish of the same case
No separate folder is created. In the folder that already has `bank.sqlite`:
- `init` changes nothing; `scans` adds the new parish's scans (names do not repeat);
- `run-start --note "<parish>, scans …"` creates a new run; existing runs are not changed;
- the check against the database is for the places and people of this parish; `hints` gives the dictionary and names from earlier runs of this database;
- `run-report` and the error rate are per run; in Gortach the run is chosen at the top.

## After review
The run's error rate is in the bank (table `run`). The bank is loaded into a database by that database's own tools; Imennyk does not do it.

Before the bank goes to loading, check the place of every village: a place matched by name (a snapshot, a hint) can be a namesake elsewhere (DAZhO 1/74/407 r85: «Мокре» went to a namesake about 100 km away and the parish had to be reversed and loaded again). Each village of a parish lies within a few kilometres of the others: look its place up in Predok (`place`, `nearby`) and fix a far one in the bank before loading. Predok's loader stops at a village more than 25 km from the other places of the case, and its dry run lists the place and that distance for every village: read those lines before the real load. A reload changes the ids of the persons in the database, so a small error found after loading (a village, a name) is fixed there in place, not by reloading.
