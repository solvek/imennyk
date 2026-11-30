// The markup of a segmenter in the bank (contract bank-v19): a new layout of the scan with origin
// `model` and the tool's name, its segments without text and run, and the md5 of the scan file.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { selectRows } from "../indexing/db.ts";
import { fractionText } from "../indexing/markup.ts";
import { type Point, type SegmentationResult, millionths } from "./segmenter.ts";

/** A scan of the bank as the markup needs it. */
export interface BankScan {
  readonly id: number;
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly md5: string | null;
}

const scanRow = z.object({
  id: z.number(),
  name: z.string(),
  width: z.number(),
  height: z.number(),
  md5: z.string().nullable(),
});

/** Every scan of the bank, by id. */
export function listScans(db: DatabaseSync): BankScan[] {
  return selectRows(db, scanRow, "select id, name, width, height, md5 from scan order by id");
}

/** The version of the model layout of the scan made by `tool`, if there is one. */
export function modelLayoutVersion(
  db: DatabaseSync,
  scanId: number,
  tool: string,
): number | undefined {
  return selectRows(
    db,
    z.object({ version: z.number() }),
    "select version from layout where scan_id = ? and origin = 'model' and tool = ? order by version limit 1",
    [scanId, tool],
  )[0]?.version;
}

export interface ModelLayoutInput {
  readonly scanId: number;
  /** md5 of the scan file, 32 hex digits. */
  readonly md5: string;
  /** Size of the decoded image the segments were found on. */
  readonly width: number;
  readonly height: number;
  readonly result: SegmentationResult;
  /** ISO 8601 time in UTC, given from outside. */
  readonly createdAt: string;
}

export type ModelLayoutOutcome =
  | {
      readonly status: "written";
      readonly layoutId: number;
      readonly version: number;
      readonly segments: number;
    }
  | { readonly status: "skipped"; readonly version: number };

/** The canonical polygon text of bank v19 and the frame derived from it. */
export function polygonShape(polygon: readonly Point[]): {
  readonly polygon: string;
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
} {
  const m = polygon.map((p) => [millionths(p.x), millionths(p.y)] as const);
  const xs = m.map(([x]) => x);
  const ys = m.map(([, y]) => y);
  return {
    polygon: `[${m.map(([x, y]) => `[${fractionText(x)},${fractionText(y)}]`).join(",")}]`,
    x0: Math.min(...xs) / 1_000_000,
    y0: Math.min(...ys) / 1_000_000,
    x1: Math.max(...xs) / 1_000_000,
    y1: Math.max(...ys) / 1_000_000,
  };
}

/**
 * Writes the result of a segmenter as a new model layout of the scan, in one transaction. Refuses
 * when the image is not the size the bank has for the scan or the bank already has another md5;
 * skips when the scan already has a model layout of the same tool.
 */
export function writeModelLayout(db: DatabaseSync, input: ModelLayoutInput): ModelLayoutOutcome {
  const md5 = input.md5.toLowerCase();
  if (!/^[0-9a-f]{32}$/u.test(md5)) throw new Error(`not an md5: «${input.md5}»`);
  const scan = selectRows(
    db,
    scanRow,
    "select id, name, width, height, md5 from scan where id = ?",
    [input.scanId],
  )[0];
  if (scan === undefined) throw new Error(`unknown scan ${String(input.scanId)}`);
  if (scan.width !== input.width || scan.height !== input.height)
    throw new Error(
      `scan ${scan.name}: the image is ${String(input.width)}×${String(input.height)}, the bank has ${String(scan.width)}×${String(scan.height)}`,
    );
  if (scan.md5 !== null && scan.md5.toLowerCase() !== md5)
    throw new Error(
      `scan ${scan.name}: the file has md5 ${md5}, the bank has ${scan.md5}: the scan changed`,
    );
  const tool = input.result.tool;
  const known = modelLayoutVersion(db, scan.id, tool);
  if (known !== undefined) return { status: "skipped", version: known };
  db.exec("savepoint model_layout");
  try {
    if (scan.md5 === null) db.prepare("update scan set md5 = ? where id = ?").run(md5, scan.id);
    const version =
      (selectRows(
        db,
        z.object({ v: z.number() }),
        "select coalesce(max(version), 0) as v from layout where scan_id = ?",
        [scan.id],
      )[0]?.v ?? 0) + 1;
    const layoutId = Number(
      db
        .prepare(
          "insert into layout (scan_id, version, origin, tool, created_at) values (?, ?, 'model', ?, ?)",
        )
        .run(scan.id, version, tool, input.createdAt).lastInsertRowid,
    );
    const insert = db.prepare(
      `insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text, run_id)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, null, null)`,
    );
    const ids = new Map<string, number>();
    for (const s of input.result.segments) {
      const parent = s.parentKey === null ? null : ids.get(s.parentKey);
      if (parent === undefined)
        throw new Error(
          `segment ${s.key}: its parent ${String(s.parentKey)} comes later or is missing`,
        );
      const shape = polygonShape(s.polygon);
      const id = Number(
        insert.run(
          layoutId,
          s.kind,
          parent,
          s.ord,
          shape.polygon,
          shape.x0,
          shape.y0,
          shape.x1,
          shape.y1,
        ).lastInsertRowid,
      );
      ids.set(s.key, id);
    }
    db.exec("release model_layout");
    return { status: "written", layoutId, version, segments: ids.size };
  } catch (error) {
    db.exec("rollback to model_layout");
    db.exec("release model_layout");
    throw error;
  }
}

/** Where a segment is: its scan and its frame in fractions; undefined for an unknown id. */
export function segmentPlace(
  db: DatabaseSync,
  segmentId: number,
):
  | {
      readonly scan: BankScan;
      readonly frame: {
        readonly x0: number;
        readonly y0: number;
        readonly x1: number;
        readonly y1: number;
      } | null;
    }
  | undefined {
  const row = selectRows(
    db,
    z.object({
      scan_id: z.number(),
      x0: z.number().nullable(),
      y0: z.number().nullable(),
      x1: z.number().nullable(),
      y1: z.number().nullable(),
    }),
    "select l.scan_id, s.x0, s.y0, s.x1, s.y1 from segment s join layout l on l.id = s.layout_id where s.id = ?",
    [segmentId],
  )[0];
  if (row === undefined) return undefined;
  const scan = listScans(db).find((s) => s.id === row.scan_id);
  if (scan === undefined) return undefined;
  const { x0, y0, x1, y1 } = row;
  return {
    scan,
    frame: x0 === null || y0 === null || x1 === null || y1 === null ? null : { x0, y0, x1, y1 },
  };
}
