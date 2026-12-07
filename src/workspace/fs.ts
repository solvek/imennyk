// The disk implementation of the storage: folders and files. Only the command lines use it; the
// core gets a RawStore or a CaseCatalog.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import {
  creditFromOperator,
  formatWorkspaceConfig,
  parseWorkspaceConfig,
  WORKSPACE_FILE,
} from "./config.ts";
import { BANK_FILE, isCaseKey, LEGACY_BANK_FILE, workspaceAt, type Workspace } from "./locate.ts";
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

/** The files SQLite keeps beside a database, the database itself last. */
const BANK_FILES = ["-wal", "-shm", "-journal", ""] as const;

/**
 * A bank under its old name (`case.sqlite`) in the case folder `dir` becomes `bank.sqlite`, with
 * the files SQLite keeps beside it; only when there is no `bank.sqlite` yet. The database itself is
 * renamed last, so a rename stopped half way is finished by the next call. Returns whether a bank
 * was renamed.
 */
export function adoptLegacyBank(dir: string): boolean {
  const bank = join(dir, BANK_FILE);
  const legacy = join(dir, LEGACY_BANK_FILE);
  if (existsSync(bank) || !existsSync(legacy)) return false;
  for (const side of BANK_FILES)
    if (existsSync(legacy + side)) renameSync(legacy + side, bank + side);
  return true;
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
    hasBank: (key) => {
      const dir = join(root, known(key));
      adoptLegacyBank(dir);
      return existsSync(join(dir, BANK_FILE));
    },
    bankPath: (key) => {
      const dir = join(root, known(key));
      adoptLegacyBank(dir);
      return join(dir, BANK_FILE);
    },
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

export interface CreateWorkspace {
  /** The credit; when missing, it is moved from the operator file (`operatorText`). */
  readonly credit?: string | undefined;
  /** The text of the operator file of this machine, when it exists. */
  readonly operatorText?: string | undefined;
  readonly cases?: string | undefined;
  readonly raw?: string | undefined;
  readonly mcp?: string | undefined;
}

export interface CreatedWorkspace {
  readonly workspace: Workspace;
  /** Where the credit came from. */
  readonly creditFrom: "flag" | "operator" | null;
  /** Whether a line for the raw folder was added to `.gitignore`. */
  readonly gitignored: boolean;
}

/** A workspace is already there. */
export class WorkspaceExists extends Error {}

/**
 * Creates a workspace at `root`: `imennyk.yaml`, the folder of cases and the folder of raw scans,
 * and a `.gitignore` line for the raw folder when it is inside the workspace. The operator credit
 * is moved word for word; the operator file is not touched. An existing `imennyk.yaml` stays.
 */
export function createWorkspace(
  root: string,
  options: CreateWorkspace,
  home: string = homedir(),
): CreatedWorkspace {
  const file = join(root, WORKSPACE_FILE);
  if (existsSync(file)) throw new WorkspaceExists(`${file} already exists`);
  const moved =
    options.credit === undefined && options.operatorText !== undefined
      ? creditFromOperator(options.operatorText)
      : undefined;
  const credit = options.credit ?? moved;
  const text = formatWorkspaceConfig({
    ...(credit === undefined ? {} : { credit }),
    ...(options.cases === undefined ? {} : { cases: options.cases }),
    ...(options.raw === undefined ? {} : { raw: options.raw }),
    ...(options.mcp === undefined ? {} : { mcp: options.mcp }),
  });
  const workspace = workspaceAt(root, parseWorkspaceConfig(text), home);
  mkdirSync(root, { recursive: true });
  writeFileSync(file, text);
  mkdirSync(workspace.cases, { recursive: true });
  mkdirSync(workspace.raw, { recursive: true });
  const inside = relative(root, workspace.raw);
  let gitignored = false;
  if (inside !== "" && !inside.startsWith("..") && !isAbsolute(inside)) {
    const ignore = join(root, ".gitignore");
    const line = `/${inside.split(sep).join("/")}/`;
    const old = existsSync(ignore) ? readFileSync(ignore, "utf8") : "";
    if (!old.split("\n").includes(line)) {
      const head = old === "" || old.endsWith("\n") ? old : `${old}\n`;
      writeFileSync(
        ignore,
        `${head}# Raw scans of the cases: large, and they hold names of people.\n${line}\n`,
      );
      gitignored = true;
    }
  }
  return {
    workspace,
    creditFrom: options.credit !== undefined ? "flag" : moved !== undefined ? "operator" : null,
    gitignored,
  };
}
