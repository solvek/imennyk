// Migration 0021: the fixed sample goes, «corrected by a human» comes, and the error rate of every
// run is counted from the checked persons.
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { migrate, openCaseDb, selectRows } from "../../src/indexing/db.ts";

const MIGRATIONS = join(import.meta.dirname, "../../src/indexing/migrations");
const AT = "2026-12-04T10:00:00Z";

/** A bank of version 20: two runs, a sample, doubts, checks; all names invented. */
function bankV20(): DatabaseSync {
  const dir = mkdtempSync(join(tmpdir(), "indexing-v20-"));
  for (const file of readdirSync(MIGRATIONS).filter((name) => name < "0021"))
    copyFileSync(join(MIGRATIONS, file), join(dir, file));
  const db = new DatabaseSync(":memory:");
  db.exec("pragma foreign_keys = on");
  migrate(db, dir);
  rmSync(dir, { recursive: true });
  db.exec(`
    insert into meta (key, value) values ('sample_seed', 'case'), ('other', 'kept');
    insert into scan (id, name, url, width, height) values (1, 'n_1', 'u', 1000, 1000);
    insert into run (id, started_at, model, sample_size, sample_errors, wer)
      values (1, '2026-01-01T00:00:00Z', 'm', 20, 2, 10);
    insert into run (id, started_at, model, sample_size, sample_errors, wer)
      values (2, '2026-01-02T00:00:00Z', 'm', 20, 1, 5);
    insert into person (id, run_id, scan_id, surname) values
      (1, 1, 1, 'Перший'), (2, 1, 1, 'Другий'), (3, 1, 1, 'Третій'), (4, 1, 1, 'Четвертий'),
      (5, 2, 1, 'Пʼятий');
    insert into name_mention (id, run_id, scan_id, person_id, kind, text) values
      (1, 1, 1, 2, 'surname', 'Другий'), (2, 1, 1, 4, 'surname', 'Четвертий');
    -- 1: a fixed doubt, checked; 2: a fixed sample place, checked; 3: checked only;
    -- 4: a fixed sample place, the check taken away; 5: run 2, nothing checked.
    insert into doubt (id, run_id, scan_id, person_id, element, status)
      values (1, 1, 1, 1, 'surname', 'fixed'), (2, 2, 1, 5, 'surname', 'confirmed');
    insert into sample (id, run_id, name_mention_id, rank, status, read_text)
      values (1, 1, 1, 1, 'fixed', 'Друггий'), (2, 1, 2, 2, 'fixed', 'Четверт');
    insert into verification (kind, entity_id, checked_at) values
      ('person', 1, '2026-12-01T00:00:00Z'), ('person', 2, '2026-12-02T00:00:00Z'),
      ('person', 3, '2026-12-03T00:00:00Z');
  `);
  return db;
}

const tableRow = z.object({ name: z.string() });
const rateRow = z.object({
  id: z.number(),
  sample_size: z.number().nullable(),
  sample_errors: z.number().nullable(),
  wer: z.number().nullable(),
});

function refuses(db: DatabaseSync, sql: string): boolean {
  try {
    db.exec(sql);
    return false;
  } catch {
    return true;
  }
}

describe("migration 0021: correction instead of the sample", () => {
  it("marks corrected the persons whose doubt or sample place was fixed", () => {
    const db = bankV20();
    migrate(db);
    const rows = selectRows(
      db,
      z.object({ entity_id: z.number(), corrected_at: z.string() }),
      "select entity_id, corrected_at from correction where kind = 'person' order by entity_id",
    );
    expect(rows.map((row) => row.entity_id)).toEqual([1, 2, 4]);
    // The time of the check where there is one; the time of the migration otherwise.
    expect(rows[0]?.corrected_at).toBe("2026-12-01T00:00:00Z");
    expect(rows[1]?.corrected_at).toBe("2026-12-02T00:00:00Z");
    expect(rows[2]?.corrected_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  });

  it("drops the sample, its index and its seed, and keeps the rest of meta", () => {
    const db = bankV20();
    migrate(db);
    const names = selectRows(
      db,
      tableRow,
      "select name from sqlite_master where name in ('sample', 'name_mention_id_run', 'sample_read_text_kept')",
    );
    expect(names).toEqual([]);
    expect(
      selectRows(db, z.object({ key: z.string() }), "select key from meta order by key"),
    ).toEqual([{ key: "other" }]);
  });

  it("counts the rate of every run again from the checked persons", () => {
    const db = bankV20();
    migrate(db);
    expect(
      selectRows(db, rateRow, "select id, sample_size, sample_errors, wer from run order by id"),
    ).toEqual([
      { id: 1, sample_size: 3, sample_errors: 2, wer: 66.7 },
      { id: 2, sample_size: null, sample_errors: null, wer: null },
    ]);
  });

  it("leaves a consistent database", () => {
    const db = bankV20();
    migrate(db);
    expect(db.prepare("pragma foreign_key_check").all()).toEqual([]);
  });
});

describe("correction rules", () => {
  function seeded(): DatabaseSync {
    const db = openCaseDb(":memory:");
    db.exec(`
      insert into scan (id, name, url, width, height) values (1, 'n_1', 'u', 1000, 1000);
      insert into run (id, started_at, model) values (1, '2026-01-01T00:00:00Z', 'm');
      insert into person (id, run_id, scan_id, given) values (1, 1, 1, 'Іван'), (2, 1, 1, 'Марія');
    `);
    return db;
  }

  it("needs an existing person, a time and one mark per entity", () => {
    const db = seeded();
    expect(
      refuses(
        db,
        `insert into correction (kind, entity_id, corrected_at) values ('person', 9, '${AT}')`,
      ),
    ).toBe(true);
    expect(
      refuses(
        db,
        `insert into correction (kind, entity_id, corrected_at) values ('event', 1, '${AT}')`,
      ),
    ).toBe(true);
    expect(
      refuses(
        db,
        "insert into correction (kind, entity_id, corrected_at) values ('person', 1, ' ')",
      ),
    ).toBe(true);
    db.exec(`insert into correction (kind, entity_id, corrected_at) values ('person', 1, '${AT}')`);
    expect(
      refuses(
        db,
        `insert into correction (kind, entity_id, corrected_at) values ('person', 1, '${AT}')`,
      ),
    ).toBe(true);
    expect(refuses(db, "update correction set entity_id = 9 where entity_id = 1")).toBe(true);
  });

  it("goes with the person", () => {
    const db = seeded();
    db.exec(`insert into correction (kind, entity_id, corrected_at) values ('person', 2, '${AT}')`);
    db.exec("delete from person where id = 2");
    expect(db.prepare("select count(*) as n from correction").get()?.n).toBe(0);
  });
});
