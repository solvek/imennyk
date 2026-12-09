// Migration 0020: the mark «checked by a human» of an entity, kept by the rules of the schema.
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SCHEMA_VERSION, migrate, openCaseDb, selectRows } from "../../src/indexing/db.ts";

const MIGRATIONS = join(import.meta.dirname, "../../src/indexing/migrations");
const AT = "2026-12-04T10:00:00Z";

const markRow = z.object({ kind: z.string(), entity_id: z.number(), checked_at: z.string() });

function marks(db: DatabaseSync): z.infer<typeof markRow>[] {
  return selectRows(db, markRow, "select * from verification order by kind, entity_id");
}

function seeded(db: DatabaseSync): void {
  db.exec(`
    insert into scan (id, name, url, width, height) values (1, 'n_1', 'u', 1000, 1000);
    insert into run (id, started_at, model) values (1, '2026-01-01T00:00:00Z', 'm');
    insert into person (id, run_id, scan_id, given, surname) values (1, 1, 1, 'Іван', 'Вигаданий');
    insert into person (id, run_id, scan_id, given) values (2, 1, 1, 'Марія');
  `);
}

function refuses(db: DatabaseSync, sql: string): boolean {
  try {
    db.exec(sql);
    return false;
  } catch {
    return true;
  }
}

describe("migration 0020: verification", () => {
  it("carries a bank of version 19 over with its data, every person unchecked", () => {
    const dir = mkdtempSync(join(tmpdir(), "indexing-v19-"));
    for (const file of readdirSync(MIGRATIONS).filter((name) => name < "0020"))
      copyFileSync(join(MIGRATIONS, file), join(dir, file));
    const db = new DatabaseSync(":memory:");
    db.exec("pragma foreign_keys = on");
    migrate(db, dir);
    rmSync(dir, { recursive: true });
    seeded(db);
    const persons = db.prepare("select * from person order by id").all();
    migrate(db);
    expect(
      selectRows(db, z.object({ user_version: z.number() }), "pragma user_version")[0],
    ).toEqual({ user_version: SCHEMA_VERSION });
    expect(SCHEMA_VERSION).toBe(21);
    expect(db.prepare("select * from person order by id").all()).toEqual(persons);
    expect(marks(db)).toEqual([]);
  });

  it("keeps one mark per entity, with the time it was set", () => {
    const db = openCaseDb(":memory:");
    seeded(db);
    db.exec(`insert into verification (kind, entity_id, checked_at) values ('person', 1, '${AT}')`);
    expect(
      refuses(
        db,
        `insert into verification (kind, entity_id, checked_at) values ('person', 1, '${AT}')`,
      ),
    ).toBe(true);
    db.exec(
      `insert into verification (kind, entity_id, checked_at) values ('person', 1, '${AT}') on conflict do nothing`,
    );
    expect(marks(db)).toEqual([{ kind: "person", entity_id: 1, checked_at: AT }]);
    expect(
      refuses(
        db,
        "insert into verification (kind, entity_id, checked_at) values ('person', 2, '')",
      ),
    ).toBe(true);
    expect(refuses(db, "insert into verification (kind, entity_id) values ('person', 2)")).toBe(
      true,
    );
  });

  it("refuses a mark of a person that is not in the bank", () => {
    const db = openCaseDb(":memory:");
    seeded(db);
    expect(
      refuses(
        db,
        `insert into verification (kind, entity_id, checked_at) values ('person', 99, '${AT}')`,
      ),
    ).toBe(true);
    db.exec(`insert into verification (kind, entity_id, checked_at) values ('person', 1, '${AT}')`);
    expect(refuses(db, "update verification set entity_id = 99")).toBe(true);
    expect(marks(db)).toEqual([{ kind: "person", entity_id: 1, checked_at: AT }]);
  });

  it("refuses a kind of entity the schema does not know", () => {
    const db = openCaseDb(":memory:");
    seeded(db);
    for (const kind of ["event", "tie", "place", ""])
      expect(
        refuses(
          db,
          `insert into verification (kind, entity_id, checked_at) values ('${kind}', 1, '${AT}')`,
        ),
      ).toBe(true);
    expect(marks(db)).toEqual([]);
  });

  it("drops the mark of a person who is deleted, and only it", () => {
    const db = openCaseDb(":memory:");
    seeded(db);
    db.exec(`insert into verification (kind, entity_id, checked_at) values ('person', 1, '${AT}')`);
    db.exec(`insert into verification (kind, entity_id, checked_at) values ('person', 2, '${AT}')`);
    db.exec("delete from person where id = 1");
    expect(marks(db)).toEqual([{ kind: "person", entity_id: 2, checked_at: AT }]);
  });
});
