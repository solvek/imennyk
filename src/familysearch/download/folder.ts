// A folder of scans on disk. A frame is written beside its name first and then renamed, so that an
// interrupted download never leaves half a file under the name of a frame.
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ScanFolder } from "./download.ts";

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
