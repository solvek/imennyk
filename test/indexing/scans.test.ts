import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dumpCaseDb } from "../../src/indexing/dump.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import { addScans } from "../../src/indexing/scans.ts";

describe("addScans", () => {
  const scan = { name: "n_603", url: "https://example.org/603", width: 6200, height: 5000 };

  it("adds scans once", () => {
    const db = openCaseDb(":memory:");
    expect(addScans(db, [scan])).toBe(1);
    expect(addScans(db, [scan])).toBe(0);
  });

  it("rejects a scan without size and writes nothing", () => {
    const db = openCaseDb(":memory:");
    expect(() => addScans(db, [scan, { name: "n_604", url: "u" }])).toThrow();
    expect(addScans(db, [scan])).toBe(1);
  });
});

describe("dumpCaseDb", () => {
  it("lists the rows of every table as text", () => {
    const dir = mkdtempSync(join(tmpdir(), "indexing-dump-"));
    const path = join(dir, "bank.sqlite");
    const db = openCaseDb(path);
    addScans(db, [{ name: "n_1", url: "u", width: 10, height: 20 }]);
    db.close();
    const text = dumpCaseDb(path);
    expect(text).toContain("-- scan\n");
    expect(text).toContain('"name":"n_1"');
  });

  it("lists the markup and no box or text line", () => {
    const dir = mkdtempSync(join(tmpdir(), "indexing-dump-"));
    const path = join(dir, "bank.sqlite");
    const db = openCaseDb(path);
    addScans(db, [{ name: "n_1", url: "u", width: 10, height: 20 }]);
    db.exec(`
      insert into layout (scan_id, version, origin, created_at) values (1, 1, 'manual', '2026-11-30T00:00:00Z');
      insert into segment (layout_id, kind, ord, polygon, x0, y0, x1, y1)
        values (1, 'line', 1, '[[0.1,0.1],[0.9,0.1],[0.9,0.25],[0.1,0.25]]', 0.1, 0.1, 0.9, 0.25);`);
    db.close();
    const text = dumpCaseDb(path);
    expect(text).toContain("-- layout\n");
    expect(text).toContain(
      '"polygon":"[[0.1,0.1],[0.9,0.1],[0.9,0.25],[0.1,0.25]]","x0":0.1,"y0":0.1,"x1":0.9,"y1":0.25',
    );
    expect(text).not.toMatch(/^-- (box|text_line)$/m);
  });
});
