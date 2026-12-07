// Scans the person keeps in a folder of their own: `scans.yaml` in the case folder says where the
// folder is and how the name of a scan is read from the name of a file. Pure functions; the disk
// store that uses them is in fs.ts.
import { parse } from "yaml";
import { z } from "zod";

/** The file in a case folder that points the case at a folder of scans of the person. */
export const LOCAL_SCANS_FILE = "scans.yaml";

const Pattern = z
  .string()
  .min(1)
  .refine(
    (text) => {
      try {
        new RegExp(text, "u");
        return true;
      } catch {
        return false;
      }
    },
    { message: "not a regular expression" },
  );

const LocalScansSchema = z.strictObject({
  /** The folder of the scans: absolute, from `~/`, or relative to the case folder. */
  folder: z.string().trim().min(1),
  /**
   * A regular expression on the file name without its extension: group 1 (or the whole match) is
   * the name of the scan. Without it the whole file name is the name of the scan.
   */
  name: Pattern.optional(),
});

export type LocalScans = z.infer<typeof LocalScansSchema>;

/** A `scans.yaml` that does not pass the schema; the message names each wrong field. */
export class LocalScansError extends Error {}

/** Parses the text of `scans.yaml`; throws `LocalScansError` naming the wrong fields. */
export function parseLocalScans(text: string): LocalScans {
  const result = LocalScansSchema.safeParse(parse(text));
  if (result.success) return result.data;
  const fields = result.error.issues
    .map((issue) => {
      const unknown = issue.code === "unrecognized_keys" ? issue.keys.join(", ") : "";
      return `${issue.path.map(String).join(".") || unknown || "(top)"}: ${issue.message}`;
    })
    .join("; ");
  throw new LocalScansError(`${LOCAL_SCANS_FILE}: ${fields}`);
}

/**
 * The name a file of the folder of the person has among the raw files of the case: the name of
 * the scan and the extension in lower case (`jpeg` as `jpg`), e.g. `004567890_00603.JPG` with
 * `_(\d+)$` is `603.jpg`. A whole number loses its leading zeros. Undefined for a file the
 * pattern does not match, a file without an extension, or a hidden file.
 */
export function scanFileName(file: string, pattern: string | undefined): string | undefined {
  const dot = file.lastIndexOf(".");
  if (dot <= 0 || dot === file.length - 1) return undefined;
  const stem = file.slice(0, dot);
  const lower = file.slice(dot + 1).toLowerCase();
  const ext = lower === "jpeg" ? "jpg" : lower;
  let name = stem;
  if (pattern !== undefined) {
    const match = new RegExp(pattern, "u").exec(stem);
    if (match === null) return undefined;
    name = match[1] ?? match[0];
  }
  if (/^\d+$/u.test(name)) name = name.replace(/^0+(?=\d)/u, "");
  if (name === "" || name.startsWith(".") || /[/\\]/u.test(name)) return undefined;
  return `${name}.${ext}`;
}
