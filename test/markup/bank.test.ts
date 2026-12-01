// The markup of a segmenter in the bank: a model layout with the tool's name, segments without text
// that pass the rules of bank v19, the md5 of the scan, and what is refused or skipped.
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { listScans, polygonShape, segmentPlace, writeModelLayout } from "../../src/markup/bank.ts";
import { createBllaSegmenter } from "../../src/markup/blla.ts";
import type { SegmentationResult } from "../../src/markup/segmenter.ts";
import { FINGERPRINT, fakeNet, fakePage } from "./fixtures.ts";

const MD5 = "0123456789abcdef0123456789abcdef";
const AT = "2026-11-30T10:00:00Z";

function bank(md5: string | null = null): { db: DatabaseSync; scan: number } {
  const db = openCaseDb(":memory:");
  const scan = Number(
    db
      .prepare(
        "insert into scan (name, url, width, height, md5) values ('p1', 'raw:p1.jpg', 600, 800, ?)",
      )
      .run(md5).lastInsertRowid,
  );
  return { db, scan };
}

const result = (
  segments: SegmentationResult["segments"],
  tool = "test-seg 1",
): SegmentationResult => ({
  tool,
  segments,
});

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const rows = (db: DatabaseSync) => ({
  layouts: selectRows(
    db,
    z.object({
      version: z.number(),
      origin: z.string(),
      tool: z.string().nullable(),
      created_at: z.string(),
    }),
    "select version, origin, tool, created_at from layout order by id",
  ),
  segments: selectRows(
    db,
    z.object({
      kind: z.string(),
      parent_id: z.number().nullable(),
      ord: z.number(),
      polygon: z.string().nullable(),
      x0: z.number().nullable(),
      text: z.string().nullable(),
      run_id: z.number().nullable(),
    }),
    "select kind, parent_id, ord, polygon, x0, text, run_id from segment order by id",
  ),
  md5: listScans(db)[0]?.md5,
});

describe("writeModelLayout", () => {
  it(
    "writes the segments of the stand-in network on a fictional page as layout 1 of origin model",
    { timeout: 30_000 },
    async () => {
      const { db, scan } = bank();
      const found = await createBllaSegmenter(fakeNet(), FINGERPRINT, { inputHeight: 300 }).segment(
        fakePage(),
      );
      const out = writeModelLayout(db, {
        scanId: scan,
        md5: MD5.toUpperCase(),
        width: 600,
        height: 800,
        result: found,
        createdAt: AT,
      });
      expect(out).toEqual({ status: "written", layoutId: 1, version: 1, segments: 3 });
      const r = rows(db);
      expect(r.layouts).toEqual([
        { version: 1, origin: "model", tool: found.tool, created_at: AT },
      ]);
      expect(r.segments.map((s) => [s.kind, s.ord, s.text, s.run_id])).toEqual([
        ["line", 1, null, null],
        ["line", 2, null, null],
        ["line", 3, null, null],
      ]);
      expect(r.md5).toBe(MD5);
    },
  );

  it("keeps records and their lines as parents and children within the parent's frame", () => {
    const { db, scan } = bank();
    writeModelLayout(db, {
      scanId: scan,
      md5: MD5,
      width: 600,
      height: 800,
      createdAt: AT,
      result: result([
        { key: "r", kind: "record", parentKey: null, ord: 1, polygon: box(0.1, 0.2, 0.9, 0.3) },
        { key: "l1", kind: "line", parentKey: "r", ord: 1, polygon: box(0.1, 0.2, 0.9, 0.25) },
        { key: "l2", kind: "line", parentKey: "r", ord: 2, polygon: box(0.1, 0.25, 0.9, 0.3) },
      ]),
    });
    expect(rows(db).segments.map((s) => [s.kind, s.parent_id, s.ord, s.polygon])).toEqual([
      ["record", null, 1, "[[0.1,0.2],[0.9,0.2],[0.9,0.3],[0.1,0.3]]"],
      ["line", 1, 1, "[[0.1,0.2],[0.9,0.2],[0.9,0.25],[0.1,0.25]]"],
      ["line", 1, 2, "[[0.1,0.25],[0.9,0.25],[0.9,0.3],[0.1,0.3]]"],
    ]);
  });

  it("puts a model layout after the reading layout of the scan, leaving its segments alone", () => {
    const { db, scan } = bank();
    db.prepare(
      "insert into layout (scan_id, version, origin, created_at) values (?, 1, 'reading', ?)",
    ).run(scan, AT);
    db.prepare(
      "insert into segment (layout_id, kind, ord, polygon, x0, y0, x1, y1, text) values (1, 'line', 1, null, null, null, null, null, 'Іванъ Вигаданий')",
    ).run();
    const out = writeModelLayout(db, {
      scanId: scan,
      md5: MD5,
      width: 600,
      height: 800,
      createdAt: AT,
      result: result([
        { key: "a", kind: "line", parentKey: null, ord: 1, polygon: box(0.1, 0.1, 0.5, 0.2) },
      ]),
    });
    expect(out).toMatchObject({ status: "written", version: 2 });
    expect(rows(db).segments[0]?.text).toBe("Іванъ Вигаданий");
  });

  it("skips a scan already marked up by the same tool", () => {
    const { db, scan } = bank();
    const input = {
      scanId: scan,
      md5: MD5,
      width: 600,
      height: 800,
      createdAt: AT,
      result: result([
        {
          key: "a",
          kind: "line" as const,
          parentKey: null,
          ord: 1,
          polygon: box(0.1, 0.1, 0.5, 0.2),
        },
      ]),
    };
    writeModelLayout(db, input);
    expect(writeModelLayout(db, input)).toEqual({ status: "skipped", version: 1 });
    expect(
      writeModelLayout(db, { ...input, result: { ...input.result, tool: "test-seg 2" } }),
    ).toMatchObject({
      status: "written",
      version: 2,
    });
    expect(rows(db).layouts).toHaveLength(2);
  });

  it("refuses a scan whose file has another md5 than the bank", () => {
    const { db, scan } = bank("ffffffffffffffffffffffffffffffff");
    expect(() =>
      writeModelLayout(db, {
        scanId: scan,
        md5: MD5,
        width: 600,
        height: 800,
        createdAt: AT,
        result: result([]),
      }),
    ).toThrow(/p1.*md5.*changed/);
    expect(rows(db).layouts).toEqual([]);
  });

  it("refuses an image of another size than the bank has, naming both", () => {
    const { db, scan } = bank();
    expect(() =>
      writeModelLayout(db, {
        scanId: scan,
        md5: MD5,
        width: 601,
        height: 800,
        createdAt: AT,
        result: result([]),
      }),
    ).toThrow(/601×800.*600×800/);
  });

  it("writes nothing when a segment breaks a rule of the schema", () => {
    const { db, scan } = bank();
    expect(() =>
      writeModelLayout(db, {
        scanId: scan,
        md5: MD5,
        width: 600,
        height: 800,
        createdAt: AT,
        result: result([
          { key: "r", kind: "record", parentKey: null, ord: 1, polygon: box(0.1, 0.2, 0.9, 0.3) },
          { key: "l", kind: "line", parentKey: "r", ord: 1, polygon: box(0.1, 0.2, 0.9, 0.31) },
        ]),
      }),
    ).toThrow(/within the frame of its parent/);
    const r = rows(db);
    expect(r.layouts).toEqual([]);
    expect(r.segments).toEqual([]);
    expect(r.md5).toBeNull();
  });

  it("refuses an md5 that is not 32 hex digits", () => {
    const { db, scan } = bank();
    expect(() =>
      writeModelLayout(db, {
        scanId: scan,
        md5: "abc",
        width: 600,
        height: 800,
        createdAt: AT,
        result: result([]),
      }),
    ).toThrow(/md5/);
  });
});

describe("polygonShape and segmentPlace", () => {
  it("writes the canonical polygon of v19 and its frame", () => {
    expect(polygonShape(box(0, 0.5, 1, 0.1234565))).toEqual({
      polygon: "[[0,0.5],[1,0.5],[1,0.123457],[0,0.123457]]",
      x0: 0,
      y0: 0.123457,
      x1: 1,
      y1: 0.5,
    });
  });

  it("finds the scan and frame of a segment", () => {
    const { db, scan } = bank();
    writeModelLayout(db, {
      scanId: scan,
      md5: MD5,
      width: 600,
      height: 800,
      createdAt: AT,
      result: result([
        { key: "a", kind: "line", parentKey: null, ord: 1, polygon: box(0.1, 0.1, 0.5, 0.2) },
      ]),
    });
    expect(segmentPlace(db, 1)).toEqual({
      scan: { id: scan, name: "p1", width: 600, height: 800, md5: MD5 },
      frame: { x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.2 },
    });
    expect(segmentPlace(db, 99)).toBeUndefined();
  });
});
