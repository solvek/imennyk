import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { mergeBanks } from "../../src/indexing/merge.ts";
import { startRun } from "../../src/indexing/run.ts";

function bank(path: string, scan: string, surnames: string[]): void {
  const db = openCaseDb(path);
  db.prepare("insert into scan (name, url, width, height) values (?, 'u', 2000, 2000)").run(scan);
  const run = startRun(db, { startedAt: "2026-10-22T10:00:00Z", model: "m", note: scan });
  ingestReading(db, run, {
    scan,
    year: 1912,
    households: [
      {
        key: "h",
        members: surnames.map((surname, i) => ({
          key: `p${String(i)}`,
          head: i === 0,
          surname,
          box: { x: 10, y: 10 + i * 20, w: 100, h: 15 },
        })),
      },
    ],
  });
  db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('person', 1, 500)").run();
  db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('citation', 1, 900)").run();
  db.prepare("insert into dict_entry (kind, word) values ('surname', 'Шевчук')").run();
  db.close();
}

const count = z.object({ n: z.number() });

describe("mergeBanks", () => {
  it("adds the source with shifted ids and keeps the references", () => {
    const dir = mkdtempSync(join(tmpdir(), "merge-"));
    bank(join(dir, "a.sqlite"), "a_1", ["Іваненко", "Петренко"]);
    bank(join(dir, "b.sqlite"), "b_1", ["Коваль", "Мельник", "Бойко"]);
    const target = openCaseDb(join(dir, "a.sqlite"));
    const result = mergeBanks(target, join(dir, "b.sqlite"));

    expect(result.added.person).toBe(3);
    expect(result.added.run).toBe(1);
    expect(result.skipped.dict_entry).toBe(1);
    const persons = selectRows(target, count, "select count(*) as n from person")[0];
    expect(persons?.n).toBe(5);
    expect(target.prepare("pragma foreign_key_check").all()).toEqual([]);
    // The third person of b was person 3 there; its map entry moved with it.
    const map = selectRows(
      target,
      z.object({ local_id: z.number(), ddb_id: z.number() }),
      "select local_id, ddb_id from ddb_map where kind = 'person' order by local_id",
    );
    expect(map).toEqual([
      { local_id: 1, ddb_id: 500 },
      { local_id: 3, ddb_id: 500 },
    ]);
    const surname = selectRows(
      target,
      z.object({ surname: z.string() }),
      "select p.surname from person p join scan s on s.id = p.scan_id where s.name = 'b_1' order by p.id",
    );
    expect(surname.map((r) => r.surname)).toEqual(["Коваль", "Мельник", "Бойко"]);
  });

  it("moves the marks «checked by a human» with their persons", () => {
    const dir = mkdtempSync(join(tmpdir(), "merge-"));
    bank(join(dir, "a.sqlite"), "a_1", ["Іваненко", "Петренко"]);
    bank(join(dir, "b.sqlite"), "b_1", ["Коваль", "Мельник"]);
    for (const [file, id] of [
      ["a.sqlite", 1],
      ["b.sqlite", 2],
    ] as const) {
      const db = openCaseDb(join(dir, file));
      db.prepare(
        "insert into verification (kind, entity_id, checked_at) values ('person', ?, '2026-12-04T10:00:00Z')",
      ).run(id);
      db.close();
    }
    const target = openCaseDb(join(dir, "a.sqlite"));
    expect(mergeBanks(target, join(dir, "b.sqlite")).added.verification).toBe(1);
    const checked = selectRows(
      target,
      z.object({ surname: z.string() }),
      "select p.surname from verification v join person p on p.id = v.entity_id order by p.id",
    );
    expect(checked.map((r) => r.surname)).toEqual(["Іваненко", "Мельник"]);
  });

  it("moves the marks «corrected by a human» with their persons", () => {
    const dir = mkdtempSync(join(tmpdir(), "merge-"));
    bank(join(dir, "a.sqlite"), "a_1", ["Іваненко", "Петренко"]);
    bank(join(dir, "b.sqlite"), "b_1", ["Коваль", "Мельник"]);
    const source = openCaseDb(join(dir, "b.sqlite"));
    source.exec(
      "insert into correction (kind, entity_id, corrected_at) values ('person', 2, '2026-12-04T10:00:00Z')",
    );
    source.close();
    const target = openCaseDb(join(dir, "a.sqlite"));
    expect(mergeBanks(target, join(dir, "b.sqlite")).added.correction).toBe(1);
    const corrected = selectRows(
      target,
      z.object({ surname: z.string() }),
      "select p.surname from correction c join person p on p.id = c.entity_id order by p.id",
    );
    expect(corrected.map((r) => r.surname)).toEqual(["Мельник"]);
  });

  it("refuses scans that are in the target already", () => {
    const dir = mkdtempSync(join(tmpdir(), "merge-"));
    bank(join(dir, "a.sqlite"), "same", ["Іваненко"]);
    bank(join(dir, "b.sqlite"), "same", ["Коваль"]);
    const target = openCaseDb(join(dir, "a.sqlite"));
    expect(() => mergeBanks(target, join(dir, "b.sqlite"))).toThrow(/already in the target/);
    expect(selectRows(target, count, "select count(*) as n from person")[0]?.n).toBe(1);
  });
});

describe("mergeBanks with markup", () => {
  it("shifts layouts and segments with every reference to them", () => {
    const dir = mkdtempSync(join(tmpdir(), "merge-"));
    bank(join(dir, "a.sqlite"), "a_1", ["Іваненко", "Петренко"]);
    bank(join(dir, "b.sqlite"), "b_1", ["Коваль", "Мельник"]);
    // b gets a markup with a tree: a record and a line in it, mapped to the well.
    const b = openCaseDb(join(dir, "b.sqlite"));
    b.exec(`
      insert into layout (id, scan_id, version, origin, tool, created_at)
        values (2, 1, 2, 'model', 'kraken-blla-onnx 1.0', '2026-11-30T00:00:00Z');
      insert into segment (id, layout_id, kind, ord, polygon, x0, y0, x1, y1)
        values (10, 2, 'record', 1, '[[0,0],[0.5,0],[0.5,0.5],[0,0.5]]', 0, 0, 0.5, 0.5);
      insert into segment (id, layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text)
        values (11, 2, 'line', 10, 1, '[[0,0],[0.5,0],[0.5,0.1],[0,0.1]]', 0, 0, 0.5, 0.1, 'Коваль');
      update person set segment_id = 11 where id = 1;
      insert into ddb_map values ('layout', 2, 700), ('segment', 11, 701);`);
    b.close();
    const target = openCaseDb(join(dir, "a.sqlite"));
    const before = selectRows(target, count, "select max(id) as n from segment")[0]?.n ?? 0;
    mergeBanks(target, join(dir, "b.sqlite"));
    expect(target.prepare("pragma foreign_key_check").all()).toEqual([]);
    const tree = selectRows(
      target,
      z.object({
        id: z.number(),
        parent_id: z.number().nullable(),
        scan: z.string(),
        version: z.number(),
      }),
      `select g.id, g.parent_id, s.name as scan, l.version from segment g
         join layout l on l.id = g.layout_id join scan s on s.id = l.scan_id
        where g.text = 'Коваль' and g.parent_id is not null`,
    );
    expect(tree).toEqual([{ id: before + 11, parent_id: before + 10, scan: "b_1", version: 2 }]);
    expect(
      selectRows(
        target,
        z.object({ segment_id: z.number() }),
        "select p.segment_id from person p join scan s on s.id = p.scan_id where s.name = 'b_1' and p.surname = 'Коваль'",
      ),
    ).toEqual([{ segment_id: before + 11 }]);
    const layouts = selectRows(target, count, "select count(*) as n from layout")[0]?.n ?? 0;
    expect(
      selectRows(
        target,
        z.object({ kind: z.string(), local_id: z.number(), ddb_id: z.number() }),
        "select kind, local_id, ddb_id from ddb_map where kind in ('layout', 'segment') order by kind",
      ),
    ).toEqual([
      { kind: "layout", local_id: layouts, ddb_id: 700 },
      { kind: "segment", local_id: before + 11, ddb_id: 701 },
    ]);
  });
});
