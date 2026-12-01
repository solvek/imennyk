// The disk implementation of the store of search indexes: `<case folder>/.index/search.sqlite`.
// The folder ignores itself in git (`.index/.gitignore` is `*`): an index is rebuilt from the bank
// and holds names of people. Only the command lines use this; the core gets an IndexStore.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { IndexStore } from "./cases.ts";

/** The folder of the index inside a case folder. */
export const INDEX_DIR = ".index";
/** The index file inside {@link INDEX_DIR}. */
export const INDEX_FILE = "search.sqlite";

/** The indexes of cases, each in the folder `caseDir(key)` gives. */
export function diskIndexStore(caseDir: (key: string) => string): IndexStore {
  const dir = (key: string): string => join(caseDir(key), INDEX_DIR);
  const file = (key: string): string => join(dir(key), INDEX_FILE);
  return {
    has: (key) => existsSync(file(key)),
    open(key) {
      const folder = dir(key);
      mkdirSync(folder, { recursive: true });
      const ignore = join(folder, ".gitignore");
      if (!existsSync(ignore))
        writeFileSync(ignore, "# Search index: rebuilt from the bank, never in git.\n*\n");
      return new DatabaseSync(file(key));
    },
    remove(key) {
      rmSync(dir(key), { recursive: true, force: true });
    },
  };
}
