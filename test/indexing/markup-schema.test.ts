// Rules of the markup the bank schema keeps itself (contract bank-v19, section 2).
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";

interface Shape {
  polygon: string | null;
  frame?: [number, number, number, number];
}

function setup(): { db: DatabaseSync; scan: number; other: number; layout: number; run: number } {
  const db = openCaseDb(":memory:");
  const scan = Number(
    db
      .prepare(
        "insert into scan (name, url, width, height) values ('n_1', 'https://example.org/1', 3000, 4000)",
      )
      .run().lastInsertRowid,
  );
  const other = Number(
    db
      .prepare(
        "insert into scan (name, url, width, height) values ('n_2', 'https://example.org/2', 3000, 4000)",
      )
      .run().lastInsertRowid,
  );
  const run = Number(
    db.prepare("insert into run (started_at, model) values ('2026-11-02T09:00:00Z', 'm')").run()
      .lastInsertRowid,
  );
  return { db, scan, other, layout: addLayout(db, scan, 1), run };
}

function addLayout(db: DatabaseSync, scan: number, version: number, origin = "reading"): number {
  return Number(
    db
      .prepare(
        "insert into layout (scan_id, version, origin, created_at) values (?, ?, ?, '2026-11-02T09:00:00Z')",
      )
      .run(scan, version, origin).lastInsertRowid,
  );
}

/** A rectangle polygon with its frame. */
function rect(x0: number, y0: number, x1: number, y1: number): Shape {
  return {
    polygon: `[[${String(x0)},${String(y0)}],[${String(x1)},${String(y0)}],[${String(x1)},${String(y1)}],[${String(x0)},${String(y1)}]]`,
    frame: [x0, y0, x1, y1],
  };
}

function addSegment(
  db: DatabaseSync,
  layout: number,
  kind: string,
  ord: number,
  shape: Shape,
  options: { parent?: number; text?: string } = {},
): number {
  const [x0, y0, x1, y1] = shape.frame ?? [null, null, null, null];
  return Number(
    db
      .prepare(
        `insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        layout,
        kind,
        options.parent ?? null,
        ord,
        shape.polygon,
        x0,
        y0,
        x1,
        y1,
        options.text ?? null,
      ).lastInsertRowid,
  );
}

describe("layout", () => {
  it("has one version number per scan", () => {
    const { db, scan } = setup();
    expect(() => addLayout(db, scan, 1)).toThrow(/UNIQUE/);
    addLayout(db, scan, 2);
  });

  it("takes only the known origins and a version from 1", () => {
    const { db, scan } = setup();
    expect(() => addLayout(db, scan, 2, "htr")).toThrow();
    expect(() => addLayout(db, scan, 0)).toThrow();
    addLayout(db, scan, 2, "model");
    addLayout(db, scan, 3, "manual");
  });

  it("keeps its scan once it has segments", () => {
    const { db, layout, other } = setup();
    addSegment(db, layout, "record", 1, rect(0.1, 0.2, 0.9, 0.3));
    expect(() =>
      db.prepare("update layout set scan_id = ? where id = ?").run(other, layout),
    ).toThrow(/does not change/);
  });
});

describe("segment shape", () => {
  it("needs a polygon or a text", () => {
    const { db, layout } = setup();
    expect(() => addSegment(db, layout, "line", 1, { polygon: null })).toThrow(/CHECK/);
    const id = addSegment(db, layout, "line", 1, { polygon: null }, { text: "Іванъ Вигаданий" });
    expect(
      selectRows(db, z.object({ x0: z.null() }), "select x0 from segment where id = ?", [id]),
    ).toEqual([{ x0: null }]);
  });

  it("rejects an unknown kind and an empty text", () => {
    const { db, layout } = setup();
    expect(() => addSegment(db, layout, "cell", 1, rect(0.1, 0.1, 0.2, 0.2))).toThrow();
    expect(() => addSegment(db, layout, "line", 1, { polygon: null }, { text: "" })).toThrow();
  });

  it("keeps every coordinate within 0–1", () => {
    const { db, layout } = setup();
    expect(() => addSegment(db, layout, "line", 1, rect(0.5, 0.1, 1.2, 0.2))).toThrow(/0–1|CHECK/);
    expect(() =>
      addSegment(db, layout, "line", 1, {
        polygon: "[[0.1,0.1],[0.2,-0.1],[0.2,0.2]]",
        frame: [0.1, 0.1, 0.2, 0.2],
      }),
    ).toThrow(/within 0–1/);
    addSegment(db, layout, "line", 1, rect(0, 0, 1, 1));
  });

  it("needs a frame equal to the bounds of the polygon", () => {
    const { db, layout } = setup();
    expect(() =>
      addSegment(db, layout, "line", 1, {
        polygon: rect(0.1, 0.2, 0.9, 0.3).polygon,
        frame: [0.05, 0.2, 0.9, 0.3],
      }),
    ).toThrow(/bounds of its polygon/);
    expect(() =>
      addSegment(db, layout, "line", 1, { polygon: rect(0.1, 0.2, 0.9, 0.3).polygon }),
    ).toThrow(/CHECK/);
    expect(() =>
      addSegment(db, layout, "line", 1, { polygon: null, frame: [0.1, 0.2, 0.9, 0.3] }),
    ).toThrow(/CHECK/);
  });

  it("needs a polygon of at least three [x, y] points", () => {
    const { db, layout } = setup();
    for (const polygon of [
      "[[0.1,0.1],[0.2,0.2]]",
      "{}",
      "[[0.1,0.1,0],[0.2,0.2],[0.1,0.2]]",
      "[0.1,0.2,0.3]",
      "nope",
    ]) {
      expect(() =>
        addSegment(db, layout, "line", 1, { polygon, frame: [0.1, 0.1, 0.2, 0.2] }),
      ).toThrow();
    }
    addSegment(db, layout, "line", 1, {
      polygon: "[[0.1,0.1],[0.2,0.1],[0.15,0.2]]",
      frame: [0.1, 0.1, 0.2, 0.2],
    });
  });

  it("takes only the canonical text of a polygon", () => {
    const { db, layout } = setup();
    const cases: [string, [number, number, number, number]][] = [
      ["[[0.1, 0.1],[0.2,0.1],[0.2,0.2]]", [0.1, 0.1, 0.2, 0.2]],
      ["[[0.10,0.1],[0.2,0.1],[0.2,0.2]]", [0.1, 0.1, 0.2, 0.2]],
      ["[[0.1,0.1],[0.2,0.1],[0.2,0.2000000]]", [0.1, 0.1, 0.2, 0.2]],
      ["[[0.1,0.1],[0.1234567,0.1],[0.1234567,0.2]]", [0.1, 0.1, 0.1234567, 0.2]],
      ["[[0.1,0.1],[1.0,0.1],[1.0,0.2]]", [0.1, 0.1, 1, 0.2]],
      ["[[0.0,0.1],[0.2,0.1],[0.2,0.2]]", [0, 0.1, 0.2, 0.2]],
    ];
    for (const [polygon, frame] of cases) {
      expect(() => addSegment(db, layout, "line", 1, { polygon, frame })).toThrow(/canonical/);
    }
    addSegment(db, layout, "line", 1, {
      polygon: "[[0.1,0.1],[0.123457,0.1],[0.123457,0.2]]",
      frame: [0.1, 0.1, 0.123457, 0.2],
    });
  });
});

describe("segment tree", () => {
  it("takes a parent of the same layout only", () => {
    const { db, scan, layout } = setup();
    const second = addLayout(db, scan, 2);
    const record = addSegment(db, layout, "record", 1, rect(0.1, 0.2, 0.9, 0.3));
    expect(() =>
      addSegment(db, second, "line", 1, rect(0.1, 0.2, 0.9, 0.25), { parent: record }),
    ).toThrow(/same layout/);
  });

  it("takes a parent of an older kind only", () => {
    const { db, layout } = setup();
    const record = addSegment(db, layout, "record", 1, rect(0.1, 0.2, 0.9, 0.3));
    const line = addSegment(db, layout, "line", 1, rect(0.1, 0.2, 0.9, 0.25), { parent: record });
    const word = addSegment(db, layout, "word", 1, rect(0.5, 0.2, 0.7, 0.25), { parent: line });
    addSegment(db, layout, "word", 2, rect(0.1, 0.25, 0.2, 0.3), { parent: record });
    expect(() =>
      addSegment(db, layout, "line", 2, rect(0.5, 0.2, 0.6, 0.25), { parent: word }),
    ).toThrow(/older kind/);
    expect(() =>
      addSegment(db, layout, "line", 2, rect(0.1, 0.25, 0.9, 0.3), { parent: line }),
    ).toThrow(/older kind/);
    expect(() =>
      addSegment(db, layout, "record", 2, rect(0.1, 0.2, 0.9, 0.3), { parent: record }),
    ).toThrow(/older kind|CHECK/);
  });

  it("keeps a child within the frame of its parent", () => {
    const { db, layout } = setup();
    const record = addSegment(db, layout, "record", 1, rect(0.1, 0.2, 0.9, 0.3));
    expect(() =>
      addSegment(db, layout, "line", 1, rect(0.1, 0.2, 0.9, 0.31), { parent: record }),
    ).toThrow(/within the frame of its parent/);
    const line = addSegment(db, layout, "line", 1, rect(0.1, 0.2, 0.9, 0.3), { parent: record });
    // A transcription without a place may sit in any parent.
    addSegment(db, layout, "word", 1, { polygon: null }, { parent: line, text: "Вигаданий" });
  });

  it("does not let a parent shrink away from its children", () => {
    const { db, layout } = setup();
    const record = addSegment(db, layout, "record", 1, rect(0.1, 0.2, 0.9, 0.3));
    addSegment(db, layout, "line", 1, rect(0.1, 0.25, 0.9, 0.3), { parent: record });
    const smaller = rect(0.1, 0.2, 0.9, 0.28);
    expect(() =>
      db
        .prepare("update segment set polygon = ?, y1 = ? where id = ?")
        .run(smaller.polygon, 0.28, record),
    ).toThrow(/within the frame of its parent/);
    expect(() => db.prepare("update segment set kind = 'word' where id = ?").run(record)).toThrow();
  });

  it("checks a child that came before its parent", () => {
    const { db, layout } = setup();
    db.exec("pragma foreign_keys = off");
    addSegment(db, layout, "line", 1, rect(0.1, 0.2, 0.9, 0.35), { parent: 99 });
    expect(() =>
      db
        .prepare(
          "insert into segment (id, layout_id, kind, ord, polygon, x0, y0, x1, y1) values (99, ?, 'record', 1, ?, 0.1, 0.2, 0.9, 0.3)",
        )
        .run(layout, rect(0.1, 0.2, 0.9, 0.3).polygon),
    ).toThrow(/within the frame of its parent/);
  });

  it("does not repeat the reading order in a group", () => {
    const { db, layout } = setup();
    const record = addSegment(db, layout, "record", 1, rect(0.1, 0.2, 0.9, 0.3));
    expect(() => addSegment(db, layout, "record", 1, rect(0.1, 0.4, 0.9, 0.5))).toThrow(/UNIQUE/);
    addSegment(db, layout, "line", 1, rect(0.1, 0.2, 0.9, 0.25), { parent: record });
    expect(() =>
      addSegment(db, layout, "line", 1, rect(0.1, 0.25, 0.9, 0.3), { parent: record }),
    ).toThrow(/UNIQUE/);
    addSegment(db, layout, "line", 2, rect(0.1, 0.25, 0.9, 0.3), { parent: record });
    expect(() => addSegment(db, layout, "line", 0, { polygon: null }, { text: "x" })).toThrow();
  });
});

describe("segment of an entity", () => {
  it("points at a layout of the entity's own scan", () => {
    const { db, scan, other, layout, run } = setup();
    const segment = addSegment(db, layout, "line", 1, rect(0.1, 0.2, 0.9, 0.25));
    expect(() =>
      db
        .prepare("insert into person (run_id, scan_id, segment_id) values (?, ?, ?)")
        .run(run, other, segment),
    ).toThrow(/another scan/);
    const person = Number(
      db
        .prepare("insert into person (run_id, scan_id, segment_id) values (?, ?, ?)")
        .run(run, scan, segment).lastInsertRowid,
    );
    expect(() =>
      db.prepare("update person set scan_id = ? where id = ?").run(other, person),
    ).toThrow(/another scan/);
    for (const sql of [
      "insert into event (run_id, scan_id, segment_id, type) values (?, ?, ?, 'birth')",
      "insert into place (run_id, scan_id, segment_id, name) values (?, ?, ?, 'Вигадане')",
      "insert into doubt (run_id, scan_id, segment_id, element) values (?, ?, ?, 'place')",
      "insert into attribute (run_id, scan_id, segment_id, type, on_scan, value) values (?, ?, ?, 'note', 1, 'x')",
    ]) {
      expect(() => db.prepare(sql).run(run, other, segment)).toThrow(/another scan/);
      db.prepare(sql).run(run, scan, segment);
    }
    expect(() =>
      db
        .prepare(
          "insert into name_mention (run_id, scan_id, segment_id, person_id, kind, text) values (?, ?, ?, ?, 'surname', 'Вигаданий')",
        )
        .run(run, other, segment, person),
    ).toThrow(/another scan/);
    const second = Number(
      db.prepare("insert into person (run_id, scan_id) values (?, ?)").run(run, scan)
        .lastInsertRowid,
    );
    expect(() =>
      db
        .prepare(
          "insert into tie (run_id, scan_id, segment_id, person_id, other_id, type) values (?, ?, ?, ?, ?, 'child')",
        )
        .run(run, other, segment, person, second),
    ).toThrow(/another scan/);
  });

  it("has no box, text line or their columns any more", () => {
    const { db } = setup();
    expect(
      selectRows(
        db,
        z.object({ name: z.string() }),
        "select name from sqlite_master where name in ('box', 'text_line')",
      ),
    ).toEqual([]);
    for (const table of ["person", "event", "tie", "place", "name_mention", "doubt", "attribute"]) {
      const columns = selectRows(
        db,
        z.object({ name: z.string() }),
        `select name from pragma_table_info('${table}')`,
      ).map((row) => row.name);
      expect(columns).toContain("segment_id");
      expect(columns).not.toContain("box_id");
      expect(columns).not.toContain("line_id");
    }
  });

  it("maps layouts and segments to the well", () => {
    const { db } = setup();
    db.prepare("insert into ddb_map values ('layout', 1, 500)").run();
    db.prepare("insert into ddb_map values ('segment', 3, 501)").run();
    expect(() => db.prepare("insert into ddb_map values ('box', 1, 502)").run()).toThrow();
  });
});
