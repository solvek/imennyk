// A fictional case for the search index: invented people, places and lines, nothing real.
import type { DatabaseSync } from "node:sqlite";

function insert(db: DatabaseSync, sql: string, ...values: (string | number | null)[]): number {
  return Number(db.prepare(sql).run(...values).lastInsertRowid);
}

export interface FictionalIds {
  readonly scan: number;
  readonly run: number;
  readonly line: number;
  readonly ivan: number;
  readonly maria: number;
  readonly petro: number;
  readonly koval: number;
  readonly place: number;
  readonly baptism: number;
}

/** Fills an empty bank with a small fictional case. */
export function fillFictionalBank(db: DatabaseSync): FictionalIds {
  const scan = insert(
    db,
    "insert into scan (name, url, width, height) values ('n_1', 'https://example.org/n_1.jpg', 3000, 4000)",
  );
  const run = insert(
    db,
    "insert into run (started_at, model) values ('2026-11-02T09:00:00Z', 'fictional-model')",
  );
  const layout = insert(
    db,
    "insert into layout (scan_id, version, origin, created_at) values (?, 1, 'reading', '2026-11-02T09:00:00Z')",
    scan,
  );
  const line = insert(
    db,
    `insert into segment (layout_id, kind, ord, polygon, x0, y0, x1, y1, text, run_id)
     values (?, 'line', 1, '[[0.1,0.2],[0.9,0.2],[0.9,0.25],[0.1,0.25]]', 0.1, 0.2, 0.9, 0.25,
             'Родилась Марія дочь Івана Ковальчука', ?)`,
    layout,
    run,
  );
  insert(
    db,
    "insert into segment (layout_id, kind, ord, text, run_id) values (?, 'line', 2, 'Восприемники селяне села Хворостова', ?)",
    layout,
    run,
  );
  const place = insert(
    db,
    "insert into place (run_id, scan_id, name, type) values (?, ?, 'Хворостів', 'settlement')",
    run,
    scan,
  );
  const baptism = insert(
    db,
    "insert into event (run_id, scan_id, segment_id, type, year, place_id, number, date_from) values (?, ?, ?, 'baptism', 1862, ?, '14', '1862-03-04')",
    run,
    scan,
    line,
    place,
  );
  const person = (
    given: string,
    patronymic: string | null,
    surname: string,
    gender: string,
    event: number | null,
    segment: number | null,
  ): number =>
    insert(
      db,
      "insert into person (run_id, scan_id, segment_id, gender, given, patronymic, surname, event_id) values (?, ?, ?, ?, ?, ?, ?, ?)",
      run,
      scan,
      segment,
      gender,
      given,
      patronymic,
      surname,
      event,
    );
  const maria = person("Марія", "Іванівна", "Ковальчук", "female", baptism, line);
  const ivan = person("Іван", "Петрович", "Ковальчук", "male", baptism, line);
  const petro = person("Петро", null, "Ковалчук", "male", null, null);
  const koval = person("Гнат", null, "Коваль", "male", null, null);
  db.prepare("update event set main_person_id = ? where id = ?").run(maria, baptism);
  insert(
    db,
    "insert into name_mention (run_id, scan_id, person_id, kind, text) values (?, ?, ?, 'surname', 'Ковалів')",
    run,
    scan,
    koval,
  );
  insert(
    db,
    "insert into doubt (run_id, scan_id, element, person_id, read_text, variants) values (?, ?, 'surname', ?, 'Ковальчук', 'Ковальчик')",
    run,
    scan,
    ivan,
  );
  insert(db, "insert into dict_entry (kind, word, canon) values ('given', 'Игнатий', 'Гнат')");
  insert(
    db,
    "insert into attribute (run_id, scan_id, type, person_id, value) values (?, ?, 'occupation', ?, 'коваль-ремісник')",
    run,
    scan,
    ivan,
  );
  return { scan, run, line, ivan, maria, petro, koval, place, baptism };
}
