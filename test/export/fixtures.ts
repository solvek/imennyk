// A fictional case for the export: invented people, places and scans, nothing real. It uses every
// table of the bank at least once, so the tests can tell what the export covers.
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../../src/indexing/db.ts";

function insert(db: DatabaseSync, sql: string, ...values: (string | number | null)[]): number {
  return Number(db.prepare(sql).run(...values).lastInsertRowid);
}

/** A bank in memory with a small fictional case. */
export function fictionalBank(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("pragma foreign_keys = on");
  migrate(db);
  const repo = insert(
    db,
    "insert into repository (type, name, abbr, url) values ('archive', 'Вигадане архівне сховище', 'ВАС', 'https://example.org/archive')",
  );
  const source = insert(
    db,
    "insert into source (repo_id, type, title, callno, period_from, period_to) values (?, 'book', 'Метрична книга вигаданого села, 1862', '1-1-1', '1862', '1862')",
    repo,
  );
  const scan = insert(
    db,
    "insert into scan (name, url, width, height, md5, source_id) values ('n_1', 'https://example.org/n_1.jpg', 3000, 4000, 'd41d8cd98f00b204e9800998ecf8427e', ?)",
    source,
  );
  const loose = insert(
    db,
    "insert into scan (name, url, width, height) values ('x_1', 'https://example.org/x_1.jpg', 1000, 1500)",
  );
  const run = insert(
    db,
    "insert into run (started_at, model, effort, note, sample_size, sample_errors, wer, session, procedure_sha, operator) values ('2026-11-02T09:00:00Z', 'fictional-model', 'high', 'перший прогін', 50, 2, 4, 's1', 'abc', 'Вигадана Особа')",
  );
  const layout = insert(
    db,
    "insert into layout (scan_id, version, origin, tool, created_at) values (?, 1, 'model', 'fictional-segmenter 1.0', '2026-11-02T09:00:00Z')",
    scan,
  );
  const record = insert(
    db,
    "insert into segment (layout_id, kind, ord, polygon, x0, y0, x1, y1, run_id) values (?, 'record', 1, '[[0.1,0.2],[0.9,0.2],[0.9,0.4],[0.1,0.4]]', 0.1, 0.2, 0.9, 0.4, ?)",
    layout,
    run,
  );
  const line = insert(
    db,
    "insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text, run_id) values (?, 'line', ?, 1, '[[0.1,0.2],[0.9,0.2],[0.9,0.25],[0.1,0.25]]', 0.1, 0.2, 0.9, 0.25, 'Родилась Марія дочь Івана Ковальчука', ?)",
    layout,
    record,
    run,
  );
  insert(
    db,
    "insert into segment (layout_id, kind, ord, text, run_id) values (?, 'line', 2, 'Восприемники селяне', ?)",
    layout,
    run,
  );
  const word = insert(
    db,
    "insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, run_id) values (?, 'word', ?, 1, '[[0.3,0.2],[0.4,0.2],[0.4,0.25]]', 0.3, 0.2, 0.4, 0.25, ?)",
    layout,
    line,
    run,
  );
  const place = insert(
    db,
    "insert into place (run_id, scan_id, segment_id, name, type) values (?, ?, ?, 'Хворостів', 'settlement')",
    run,
    scan,
    word,
  );
  const baptism = insert(
    db,
    "insert into event (run_id, scan_id, segment_id, type, year, place_id, number, date_from, date_to, date_qual, reg_date, source_id) values (?, ?, ?, 'baptism', 1862, ?, '14', '1862-03-04', '1862-03-04', 'exact', '1862-03-05', ?)",
    run,
    scan,
    record,
    place,
    source,
  );
  const person = (
    given: string | null,
    patronymic: string | null,
    surname: string | null,
    gender: string | null,
    event: number | null,
    segment: number | null,
    scanId = scan,
  ): number =>
    insert(
      db,
      "insert into person (run_id, scan_id, segment_id, gender, given, patronymic, surname, event_id, age, birth_from, birth_to, birth_qual) values (?, ?, ?, ?, ?, ?, ?, ?, '30', 1831, 1832, 'calculated')",
      run,
      scanId,
      segment,
      gender,
      given,
      patronymic,
      surname,
      event,
    );
  const maria = person("Марія", "Іванівна", "Ковальчук", "female", baptism, line);
  const ivan = person("Іван", "Петрович", "Ковальчук", "male", baptism, line);
  const hanna = person("Ганна", null, null, "female", baptism, null);
  const koval = person("Гнат", null, "Коваль", "male", baptism, null);
  const midwife = person("Параска", null, null, "female", baptism, null);
  const stranger = person(null, null, null, null, null, null, loose);
  db.prepare("update event set main_person_id = ? where id = ?").run(maria, baptism);
  db.prepare("update person set place_id = ? where id = ?").run(place, ivan);
  const tie = (a: number, b: number, type: string, event: number | null, extra = ""): number =>
    insert(
      db,
      `insert into tie (run_id, scan_id, person_id, other_id, type, event_id${extra === "" ? "" : ", relation, up, down"}) values (?, ?, ?, ?, ?, ?${extra === "" ? "" : ", 'двоюрідний брат', 1, 2"})`,
      run,
      scan,
      a,
      b,
      type,
      event,
    );
  tie(maria, ivan, "child", baptism);
  tie(maria, hanna, "godparent", baptism);
  tie(maria, koval, "godparent", null);
  tie(maria, midwife, "midwife", baptism);
  tie(ivan, hanna, "spouse", null);
  tie(ivan, koval, "kin", null, "x");
  tie(koval, stranger, "friend", null);
  insert(
    db,
    "insert into name_mention (run_id, scan_id, person_id, kind, text) values (?, ?, ?, 'surname', 'Ковалів')",
    run,
    scan,
    koval,
  );
  insert(
    db,
    "insert into doubt (run_id, scan_id, segment_id, element, person_id, read_text, variants, note, status) values (?, ?, ?, 'surname', ?, 'Ковальчук', 'Ковальчик', 'нечітко', 'open')",
    run,
    scan,
    line,
    ivan,
  );
  insert(
    db,
    "insert into doubt (run_id, scan_id, element, place_id, read_text, unreadable, status) values (?, ?, 'place', ?, 'Хв...', 1, 'fixed')",
    run,
    scan,
    place,
  );
  insert(
    db,
    "insert into doubt (run_id, scan_id, element, read_text, status) values (?, ?, 'given', 'Ян', 'open')",
    run,
    scan,
  );
  insert(db, "insert into dict_entry (kind, word, canon) values ('given', 'Игнатий', 'Гнат')");
  insert(
    db,
    "insert into attribute (run_id, scan_id, segment_id, type, person_id, value) values (?, ?, ?, 'occupation', ?, 'коваль-ремісник')",
    run,
    scan,
    line,
    ivan,
  );
  insert(
    db,
    "insert into attribute (run_id, scan_id, type, event_id, value) values (?, ?, 'cause', ?, 'пропасниця')",
    run,
    scan,
    baptism,
  );
  insert(
    db,
    "insert into attribute (run_id, scan_id, type, on_scan, value) values (?, ?, 'note', 1, 'сторінка підклеєна')",
    run,
    scan,
  );
  insert(
    db,
    "insert into correction (kind, entity_id, corrected_at) values ('person', ?, '2026-12-04T10:00:00Z')",
    ivan,
  );
  insert(
    db,
    "insert into ddb_map (kind, local_id, ddb_id) values ('person', ?, 700), ('place', ?, 800), ('event', ?, 900), ('segment', ?, 950), ('layout', ?, 960)",
    ivan,
    place,
    baptism,
    line,
    layout,
  );
  insert(
    db,
    "insert into verification (kind, entity_id, checked_at) values ('person', ?, '2026-11-03T09:00:00Z')",
    ivan,
  );
  return db;
}
