// A segment polygon with six-decimal fractions is canonical and is accepted by the bank (migration 0022).
// Before 0022 the bank refused some of them (SQLite parses 0.002877 and similar with a last-bit error).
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

  it("writes random polygons with six-decimal coordinates", () => {
    const { db, scan } = bank();
    let written = 0;
    for (let t = 0; t < 200; t++) {
      const a = Math.floor(Math.random() * 1000000) / 1e6;
      const b = Math.floor(Math.random() * 1000000) / 1e6;
      const c = Math.floor(Math.random() * 1000000) / 1e6;
      const d = Math.floor(Math.random() * 1000000) / 1e6;
      const x0 = Math.min(a, c);
      const y0 = Math.min(b, d);
      const x1 = Math.max(a, c) + 1e-6;
      const y1 = Math.max(b, d) + 1e-6;
      const out = writeModelLayout(db, {
        scanId: scan,
        md5: MD5,
        width: 600,
        height: 800,
        result: result(box(x0, y0, Math.min(x1, 1), Math.min(y1, 1)), `rand-seg ${t}`),
        createdAt: AT,
      });
      if (out.status === "written") written++;
    }
    expect(written).toBe(200);
  });
});
