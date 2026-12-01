// The disk implementation of SnapshotStore: a folder `dictionaries/` in the case folder with the
// snapshot files and `pulls.json`. Only the command lines use it; the core gets a SnapshotStore.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isSnapshotFile, type PullIndex, type SnapshotStore } from "./store.ts";

export const DICTIONARIES_DIR = "dictionaries";
const INDEX_FILE = "pulls.json";

/** The snapshot folder of the case folder `caseDir`; created on the first write. */
export function caseSnapshotStore(caseDir: string): SnapshotStore {
  return folderSnapshotStore(join(caseDir, DICTIONARIES_DIR));
}

export function folderSnapshotStore(dir: string): SnapshotStore {
  const path = (file: string): string => {
    if (!isSnapshotFile(file)) throw new Error(`not a snapshot file name: ${file}`);
    return join(dir, file);
  };
  const writeAtomic = (target: string, bytes: Uint8Array | string): void => {
    mkdirSync(dir, { recursive: true });
    const temporary = `${target}.tmp`;
    writeFileSync(temporary, bytes);
    renameSync(temporary, target);
  };
  return {
    readIndex(): unknown {
      const file = join(dir, INDEX_FILE);
      if (!existsSync(file)) return undefined;
      try {
        return JSON.parse(readFileSync(file, "utf8")) as unknown;
      } catch {
        throw new Error(`${file} is not JSON`);
      }
    },
    writeIndex(index: PullIndex): void {
      writeAtomic(join(dir, INDEX_FILE), `${JSON.stringify(index, null, 2)}\n`);
    },
    has: (file) => existsSync(path(file)),
    read: (file) => new Uint8Array(readFileSync(path(file))),
    write: (file, bytes) => {
      writeAtomic(path(file), bytes);
    },
  };
}
