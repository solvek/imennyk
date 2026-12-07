import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { imageSize } from "../read/image.ts";
import { isRawName, type RawStore } from "../workspace/store.ts";
import { inTransaction } from "./db.ts";

export const scanListSchema = z.array(
  z.strictObject({
    /** Name of the scan; becomes the page of the citation. */
    name: z.string().min(1),
    url: z.string().min(1),
    width: z.int().positive(),
    height: z.int().positive(),
    md5: z.string().length(32).optional(),
  }),
);

/** A scan as `scans.json` may give it: the size and MD5 may be left to the file of the scan. */
const scanDraftSchema = z.array(
  z.strictObject({
    name: z.string().min(1),
    url: z.string().min(1),
    width: z.int().positive().optional(),
    height: z.int().positive().optional(),
    md5: z.string().length(32).optional(),
  }),
);

/** The files of a scan among the raw files of a case, in the order they are looked for. */
const SCAN_FILES = ["jpg", "jpeg", "png"] as const;

/**
 * The scans of `scans.json` with the width, height and MD5 of each scan that does not give its
 * size taken from its file among the raw files of the case (`<name>.jpg`, `.jpeg` or `.png`; also
 * a folder of scans of the person). A scan with neither a size nor a file throws, naming it.
 */
export function completeScans(
  input: unknown,
  raw: RawStore,
  md5: (bytes: Uint8Array) => string,
): z.infer<typeof scanListSchema> {
  return scanDraftSchema.parse(input).map((scan) => {
    const { width, height } = scan;
    if (width !== undefined && height !== undefined) return { ...scan, width, height };
    const file = SCAN_FILES.map((ext) => `${scan.name}.${ext}`).find(
      (name) => isRawName(name) && raw.has(name),
    );
    if (file === undefined)
      throw new Error(
        `scan ${scan.name}: no width and height, and no file ${scan.name}.jpg or .png among the raw files of the case`,
      );
    const bytes = raw.read(file);
    const size = imageSize(bytes);
    return { ...scan, width: size.width, height: size.height, md5: scan.md5 ?? md5(bytes) };
  });
}

/** Adds the scans of a case; a scan that already exists (same name) is skipped. Returns how many were added. */
export function addScans(db: DatabaseSync, input: unknown): number {
  const scans = scanListSchema.parse(input);
  return inTransaction(db, () => {
    const insert = db.prepare(
      "insert or ignore into scan (name, url, width, height, md5) values (?, ?, ?, ?, ?)",
    );
    let added = 0;
    for (const scan of scans) {
      added += Number(
        insert.run(scan.name, scan.url, scan.width, scan.height, scan.md5 ?? null).changes,
      );
    }
    return added;
  });
}
