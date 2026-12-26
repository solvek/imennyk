// A segment polygon with six-decimal fractions is canonical and is accepted by the bank (migration 0022).
// Before 0022 the bank refused some of them: SQLite 3.46 (Node 22) reads 279 of the million fractions
// with a last-bit error, 0.002877 among them; SQLite 3.54 (Node 24) reads all of them exactly.
import { describe, expect, it } from "vitest";
import { openCaseDb } from "../../src/indexing/db.ts";
import { polygonShape, writeModelLayout } from "../../src/markup/bank.ts";
import type { SegmentationResult } from "../../src/markup/segmenter.ts";

const MD5 = "0123456789abcdef0123456789abcdef";
const AT = "2026-12-26T10:00:00Z";

function bank(): { db: ReturnType<typeof openCaseDb>; scan: number } {
  const db = openCaseDb(":memory:");
  const scan = Number(
    db
      .prepare(
        "insert into scan (name, url, width, height, md5) values ('p1', 'raw:p1.jpg', 600, 800, ?)",
      )
      .run(MD5).lastInsertRowid,
  );
  return { db, scan };
}

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const result = (polygon: ReturnType<typeof box>, tool = "test-seg 1"): SegmentationResult => ({
  tool,
  segments: [{ key: "l1", kind: "line", parentKey: null, ord: 1, polygon }],
});

describe("canonical polygons with six decimals", () => {
  it("writes the polygon with 0.002877 and 0.005754 and keeps its frame", () => {
    const { db, scan } = bank();
    const shape = polygonShape(box(0.002877, 0.005754, 0.022454, 0.5));
    expect(shape.polygon).toContain("0.002877");
    const out = writeModelLayout(db, {
      scanId: scan,
      md5: MD5,
      width: 600,
      height: 800,
      result: result(box(0.002877, 0.005754, 0.022454, 0.5)),
      createdAt: AT,
    });
    expect(out).toMatchObject({ status: "written", segments: 1 });
  });

  it("writes polygons all over the scan, with the fractions SQLite 3.46 misreads", () => {
    const { db, scan } = bank();
    const misread = [2877, 5754, 11227, 11508, 22454];
    const spread = Array.from({ length: 195 }, (_, i) => (i * 104729) % 999_983);
    const starts = [...misread, ...spread];
    const written = starts.map((x, i) => {
      const y = starts[(i + 7) % starts.length] ?? 0;
      const polygon = box(x / 1e6, y / 1e6, (x + 17) / 1e6, (y + 13) / 1e6);
      return writeModelLayout(db, {
        scanId: scan,
        md5: MD5,
        width: 600,
        height: 800,
        result: result(polygon, `spread-seg ${String(i)}`),
        createdAt: AT,
      }).status;
    });
    expect(new Set(written)).toEqual(new Set(["written"]));
  });
});
