// A folder of scans on disk. A frame is written beside its name first and then renamed, so that an
// interrupted download never leaves half a file under the name of a frame.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ScanFolder } from "./download.ts";
import { FRESH_PACE, paceStateSchema, type PaceMemory } from "./pace.ts";

export function localFolder(dir: string): ScanFolder {
  return {
    has: (file) => {
      const path = join(dir, file);
      return existsSync(path) && statSync(path).size > 0;
    },
    save: (file, bytes) => {
      mkdirSync(dir, { recursive: true });
      const path = join(dir, file);
      writeFileSync(`${path}.part`, bytes);
      renameSync(`${path}.part`, path);
    },
  };
}

/** The memory of the pace in a JSON file that several downloads share, one after another. */
export function paceFile(path: string): PaceMemory {
  return {
    load: () =>
      existsSync(path) ? paceStateSchema.parse(JSON.parse(readFileSync(path, "utf8"))) : FRESH_PACE,
    save: (state) => {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(`${path}.part`, `${JSON.stringify(state)}\n`);
      renameSync(`${path}.part`, path);
    },
  };
}
