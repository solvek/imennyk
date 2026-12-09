// A v18 bank (boxes and text lines) carried over into the markup of v19 (contract bank-v19,
// section 4). Fictional people and scans only.
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { migrate, selectRows } from "../../src/indexing/db.ts";
import { dumpCaseDb } from "../../src/indexing/dump.ts";

const MIGRATIONS = join(import.meta.dirname, "../../src/indexing/migrations");
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
  dirs.push(dir);
  return dir;
}

/** A folder with the migrations up to `version`. */
function migrationsUpTo(version: number): string {
  const migrations = tempDir();
  for (const file of readdirSync(MIGRATIONS)) {
    if (/^\d{4}_.+\.sql$/.test(file) && Number(file.slice(0, 4)) <= version) {
      copyFileSync(join(MIGRATIONS, file), join(migrations, file));
    }
  }
  return migrations;
}

/** A bank file at schema version 18. */
function bankV18(): { db: DatabaseSync; path: string } {
  const migrations = migrationsUpTo(18);
  const path = join(tempDir(), "bank.sqlite");
  const db = new DatabaseSync(path);
  db.exec("pragma foreign_keys = on");
  migrate(db, migrations);
  expect(version(db)).toBe(18);
  return { db, path };
}

function version(db: DatabaseSync): number {
  return z
    .object({ user_version: z.number() })
    .parse({ ...db.prepare("pragma user_version").get() }).user_version;
}

function run(db: DatabaseSync, sql: string, ...params: (string | number | null)[]): number {
  return Number(db.prepare(sql).run(...params).lastInsertRowid);
}

/** The example of the contract: a household, a person with a line, a surname in a box. */
function contractExample(db: DatabaseSync): void {
  run(
    db,
    "insert into scan (id, name, url, width, height) values (7, '0007', 'https://example.org/7', 3000, 4000)",
  );
  run(db, "insert into run (id, started_at, model) values (1, '2026-11-02T09:00:00Z', 'm')");
  run(db, "insert into run (id, started_at, model) values (2, '2026-11-05T09:00:00Z', 'm')");
  run(
    db,
    "insert into box (id, scan_id, x, y, w, h, origin) values (1, 7, 300, 800, 2400, 400, 'crop')",
  );
  run(
    db,
    "insert into box (id, scan_id, x, y, w, h, origin) values (2, 7, 300, 800, 2400, 100, 'crop')",
  );
  run(
    db,
    "insert into box (id, scan_id, x, y, w, h, origin) values (3, 7, 1500, 810, 600, 80, 'crop')",
  );
  run(
    db,
    "insert into text_line (id, run_id, scan_id, box_id, text) values (1, 1, 7, null, 'Іванъ Петровъ Вигаданий 45')",
  );
  run(
    db,
    "insert into person (id, run_id, scan_id, box_id, line_id, gender, given, surname) values (1, 1, 7, 2, 1, 'male', 'Іванъ', 'Вигаданий')",
  );
  run(
    db,
    "insert into event (id, run_id, scan_id, box_id, type, main_person_id, key) values (1, 1, 7, 1, 'confession', 1, 'h1')",
  );
  run(db, "update person set event_id = 1 where id = 1");
  run(
    db,
    "insert into name_mention (id, run_id, scan_id, box_id, person_id, kind, text) values (1, 1, 7, 3, 1, 'surname', 'Вигаданий')",
  );
}

function section(dump: string, table: string): string[] {
  const lines = dump.split("\n");
  const start = lines.indexOf(`-- ${table}`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("-- "));
  return end === -1 ? rest.filter((line) => line !== "") : rest.slice(0, end);
}

function migrated(db: DatabaseSync, path: string): string {
  migrate(db, migrationsUpTo(19));
  expect(version(db)).toBe(19);
  db.close();
  return dumpCaseDb(path);
}

describe("migration of a v18 bank", () => {
  it("gives the segments of the contract example", () => {
    const { db, path } = bankV18();
    contractExample(db);
    const dump = migrated(db, path);
    expect(section(dump, "layout")).toEqual([
      '{"id":1,"scan_id":7,"version":1,"origin":"reading","tool":null,"created_at":"2026-11-02T09:00:00Z"}',
    ]);
    expect(section(dump, "segment")).toEqual([
      '{"id":1,"layout_id":1,"kind":"record","parent_id":null,"ord":1,"polygon":"[[0.1,0.2],[0.9,0.2],[0.9,0.3],[0.1,0.3]]","x0":0.1,"y0":0.2,"x1":0.9,"y1":0.3,"text":null,"run_id":null}',
      '{"id":2,"layout_id":1,"kind":"line","parent_id":null,"ord":2,"polygon":"[[0.1,0.2],[0.9,0.2],[0.9,0.225],[0.1,0.225]]","x0":0.1,"y0":0.2,"x1":0.9,"y1":0.225,"text":"Іванъ Петровъ Вигаданий 45","run_id":1}',
      '{"id":3,"layout_id":1,"kind":"word","parent_id":null,"ord":3,"polygon":"[[0.5,0.2025],[0.7,0.2025],[0.7,0.2225],[0.5,0.2225]]","x0":0.5,"y0":0.2025,"x1":0.7,"y1":0.2225,"text":null,"run_id":null}',
      '{"id":4,"layout_id":1,"kind":"line","parent_id":null,"ord":4,"polygon":null,"x0":null,"y0":null,"x1":null,"y1":null,"text":"Іванъ Петровъ Вигаданий 45","run_id":1}',
    ]);
    const db19 = new DatabaseSync(path, { readOnly: true });
    const pointer = (table: string): number | null =>
      z
        .object({ segment_id: z.number().nullable() })
        .parse({ ...db19.prepare(`select segment_id from ${table} where id = 1`).get() })
        .segment_id;
    expect([pointer("event"), pointer("person"), pointer("name_mention")]).toEqual([1, 2, 3]);
    db19.close();
  });

  it("leaves no box, no text line and none of their columns", () => {
    const { db, path } = bankV18();
    contractExample(db);
    const dump = migrated(db, path);
    expect(dump).not.toMatch(/^-- (box|text_line)$/m);
    expect(dump).not.toMatch(/"(box_id|line_id)"/);
  });

  it("gives the same bank from two copies of one v18 bank", () => {
    const first = bankV18();
    const second = bankV18();
    for (const { db } of [first, second]) {
      contractExample(db);
      run(
        db,
        "insert into box (id, scan_id, x, y, w, h, origin) values (4, 7, 0, 0, 3000, 4000, 'htr_line')",
      );
      run(
        db,
        "insert into text_line (id, run_id, scan_id, box_id, text) values (2, 2, 7, 4, 'Петро Вигаданий')",
      );
    }
    expect(migrated(first.db, first.path)).toBe(migrated(second.db, second.path));
  });

  it("keeps every text line, box and id, with layouts per origin", () => {
    const { db } = bankV18();
    contractExample(db);
    run(
      db,
      "insert into scan (id, name, url, width, height) values (8, '0008', 'https://example.org/8', 1000, 1000)",
    );
    // A line with a box of its own that no one points at; a person points at it without a box.
    run(
      db,
      "insert into box (id, scan_id, x, y, w, h, origin) values (10, 8, 100, 500, 800, 50, 'crop')",
    );
    run(
      db,
      "insert into text_line (id, run_id, scan_id, box_id, text) values (2, 2, 8, 10, 'Марія Вигадана')",
    );
    run(
      db,
      "insert into person (id, run_id, scan_id, line_id, gender, given) values (2, 2, 8, 2, 'female', 'Марія')",
    );
    // A box no one points at, an HTR line and a manual box: three layouts on scan 8.
    run(
      db,
      "insert into box (id, scan_id, x, y, w, h, origin) values (11, 8, 0, 0, 10, 10, 'crop')",
    );
    run(
      db,
      "insert into box (id, scan_id, x, y, w, h, origin) values (12, 8, 0, 900, 1000, 100, 'htr_line')",
    );
    run(
      db,
      "insert into text_line (id, run_id, scan_id, box_id, text) values (3, 2, 8, 12, 'Вигаданий рядокъ')",
    );
    run(
      db,
      "insert into box (id, scan_id, x, y, w, h, origin) values (13, 8, 0, 700, 1000, 100, 'manual')",
    );
    run(
      db,
      "insert into doubt (id, run_id, scan_id, box_id, element, person_id, read_text) values (1, 2, 8, 13, 'given', 2, 'Марія')",
    );
    run(
      db,
      "insert into attribute (id, run_id, scan_id, box_id, type, person_id, value) values (1, 2, 8, 10, 'note', 2, 'вигадана примітка')",
    );
    run(db, "insert into ddb_map values ('person', 2, 9002)");
    run(db, "insert into sample (id, run_id, name_mention_id, rank) values (1, 1, 1, 1)");

    migrate(db, migrationsUpTo(20));
    const rows = <T extends z.ZodType>(schema: T, sql: string): z.infer<T>[] =>
      selectRows(db, schema, sql);
    expect(
      rows(
        z.object({
          scan_id: z.number(),
          version: z.number(),
          origin: z.string(),
          tool: z.string().nullable(),
        }),
        "select scan_id, version, origin, tool from layout order by id",
      ),
    ).toEqual([
      { scan_id: 7, version: 1, origin: "reading", tool: null },
      { scan_id: 8, version: 1, origin: "reading", tool: null },
      { scan_id: 8, version: 2, origin: "model", tool: "htr" },
      { scan_id: 8, version: 3, origin: "manual", tool: null },
    ]);
    expect(
      rows(
        z.object({ text: z.string() }),
        "select text from segment where text is not null order by id",
      ).map((row) => row.text),
    ).toEqual([
      "Іванъ Петровъ Вигаданий 45",
      "Іванъ Петровъ Вигаданий 45",
      "Марія Вигадана",
      "Вигаданий рядокъ",
    ]);
    // Every box became a placed segment; box 10 twice: with its line and alone.
    expect(
      rows(
        z.object({ n: z.number() }),
        "select count(*) as n from segment where polygon is not null",
      )[0]?.n,
    ).toBe(8);
    // The person without a box of her own points at her line, with the line's box.
    expect(
      rows(
        z.object({ text: z.string(), polygon: z.string(), kind: z.string() }),
        "select s.text, s.polygon, s.kind from person p join segment s on s.id = p.segment_id where p.id = 2",
      ),
    ).toEqual([
      {
        text: "Марія Вигадана",
        polygon: "[[0.1,0.5],[0.9,0.5],[0.9,0.55],[0.1,0.55]]",
        kind: "line",
      },
    ]);
    // Her attribute points at the box alone: another segment, on the same place, without text.
    expect(
      rows(
        z.object({ text: z.null(), polygon: z.string() }),
        "select s.text, s.polygon from attribute a join segment s on s.id = a.segment_id where a.id = 1",
      ),
    ).toEqual([{ text: null, polygon: "[[0.1,0.5],[0.9,0.5],[0.9,0.55],[0.1,0.55]]" }]);
    expect(
      rows(
        z.object({ kind: z.string(), origin: z.string() }),
        "select s.kind, l.origin from doubt d join segment s on s.id = d.segment_id join layout l on l.id = s.layout_id",
      ),
    ).toEqual([{ kind: "word", origin: "manual" }]);
    expect(rows(z.object({ ddb_id: z.number() }), "select ddb_id from ddb_map")).toEqual([
      { ddb_id: 9002 },
    ]);
    expect(
      rows(z.object({ name_mention_id: z.number() }), "select name_mention_id from sample"),
    ).toEqual([{ name_mention_id: 1 }]);
    expect(rows(z.object({ id: z.number() }), "select id from person order by id")).toEqual([
      { id: 1 },
      { id: 2 },
    ]);
    // Reading order on scan 8 (layout 2): top to bottom; on one place the box alone first.
    expect(
      rows(
        z.object({ ord: z.number(), y0: z.number().nullable() }),
        "select ord, y0 from segment where layout_id = 2 order by ord",
      ),
    ).toEqual([
      { ord: 1, y0: 0 },
      { ord: 2, y0: 0.5 },
      { ord: 3, y0: 0.5 },
    ]);
  });

  it("stops on a box marked wrong and leaves the bank at v18", () => {
    const { db } = bankV18();
    contractExample(db);
    db.exec("update box set wrong = 1 where id = 3");
    expect(() => {
      migrate(db);
    }).toThrow(/box\.wrong = 1/);
    expect(version(db)).toBe(18);
    expect(selectRows(db, z.object({ n: z.number() }), "select count(*) as n from box")[0]?.n).toBe(
      3,
    );
  });

  it("takes the pixels back exactly from the fractions", () => {
    const { db, path } = bankV18();
    run(
      db,
      "insert into scan (id, name, url, width, height) values (1, 'odd', 'https://example.org/o', 4999, 3001)",
    );
    run(db, "insert into run (id, started_at, model) values (1, '2026-11-02T09:00:00Z', 'm')");
    const rects = [
      [0, 0, 1, 1],
      [17, 23, 4982, 2978],
      [2499, 1500, 1, 1],
      [1234, 567, 891, 1011],
    ];
    rects.forEach(([x, y, w, h], i) => {
      run(
        db,
        "insert into box (id, scan_id, x, y, w, h, origin) values (?, 1, ?, ?, ?, ?, 'crop')",
        i + 1,
        x ?? 0,
        y ?? 0,
        w ?? 1,
        h ?? 1,
      );
    });
    migrate(db);
    const back = selectRows(
      db,
      z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }),
      `select cast(round(x0 * 4999) as integer) as x, cast(round(y0 * 3001) as integer) as y,
              cast(round(x1 * 4999) as integer) - cast(round(x0 * 4999) as integer) as w,
              cast(round(y1 * 3001) as integer) - cast(round(y0 * 3001) as integer) as h
         from segment order by y0, x0, id`,
    ).map(({ x, y, w, h }) => [x, y, w, h]);
    expect(back.toSorted()).toEqual(rects.toSorted());
    db.close();
    expect(dumpCaseDb(path)).toContain('"polygon":"[[0,0],');
  });
});
