// The disk implementation of the storage: folders and files. Only the command lines use it; the
// core gets a RawStore or a CaseCatalog.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseWorkspaceConfig, WORKSPACE_FILE } from "./config.ts";
import { BANK_FILE, isCaseKey, workspaceAt, type Workspace } from "./locate.ts";
import { requireRawName, type CaseCatalog, type RawStore } from "./store.ts";

/** The raw files in a folder; the folder is created on the first write. */
export function folderRawStore(dir: string): RawStore {
  const path = (name: string): string => join(dir, requireRawName(name));
  return {
    list(): readonly string[] {
      if (!existsSync(dir)) return [];
      return readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .toSorted();
    },
    has(name: string): boolean {
      return existsSync(path(name));
    },
    read(name: string): Uint8Array {
      return new Uint8Array(readFileSync(path(name)));
    },
    write(name: string, bytes: Uint8Array | string): void {
      const file = path(name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, bytes);
    },
    remove(name: string): void {
      rmSync(path(name));
    },
  };
}

function subfolders(root: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .toSorted();
}

function catalog(
  root: string,
  rawDir: (key: string) => string,
  accepts: (name: string) => boolean,
): CaseCatalog {
  const known = (key: string): string => {
    // Only a sub-folder of the root is a case: `..`, `/` and unknown names stop here.
    if (!subfolders(root).includes(key) || !accepts(key)) throw new Error(`no case «${key}»`);
    return key;
  };
  return {
    list: () => subfolders(root).filter(accepts),
    hasBank: (key) => existsSync(join(root, known(key), BANK_FILE)),
    bankPath: (key) => join(root, known(key), BANK_FILE),
    raw: (key) => folderRawStore(rawDir(known(key))),
  };
}

/** The cases of a root folder as before workspaces: every sub-folder, raw files in its `raw/`. */
export function folderCatalog(root: string): CaseCatalog {
  return catalog(
    root,
    (key) => join(root, key, "raw"),
    () => true,
  );
}

/** The cases of a workspace: sub-folders of its folder of cases, raw files in `<raw>/<key>/`. */
export function workspaceCatalog(workspace: Workspace): CaseCatalog {
  return catalog(workspace.cases, (key) => join(workspace.raw, key), isCaseKey);
}

/** Reads the workspace whose top folder is `root`. */
export function loadWorkspace(root: string, home: string = homedir()): Workspace {
  const config = parseWorkspaceConfig(readFileSync(join(root, WORKSPACE_FILE), "utf8"));
  return workspaceAt(root, config, home);
}
