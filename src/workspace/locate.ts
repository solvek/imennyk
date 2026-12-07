// Where things are in a workspace: its top folder, the folders of its configuration, the key of a
// case and the files of a case. Pure functions: the file system, the environment and the home
// folder are passed in.
import { dirname, isAbsolute, join, resolve } from "node:path";
import { WORKSPACE_FILE, type WorkspaceConfig } from "./config.ts";

/** The bank of a case: the file name inside its folder. */
export const BANK_FILE = "bank.sqlite";

/** The name of the bank before it was `bank.sqlite`; such a bank is renamed when found (fs.ts). */
export const LEGACY_BANK_FILE = "case.sqlite";

export type Env = Readonly<Record<string, string | undefined>>;

/** A workspace found on disk: its top folder and its configuration. */
export interface Workspace {
  readonly root: string;
  readonly config: WorkspaceConfig;
  /** The folder of cases, absolute. */
  readonly cases: string;
  /** The folder of raw scans, absolute. */
  readonly raw: string;
}

/** A workspace was named (flag or environment) but has no configuration. */
export class WorkspaceNotFound extends Error {}

/**
 * The top folder of the workspace: `explicit` (the `--workspace` flag), then `IMENNYK_WORKSPACE`,
 * then the nearest folder at or above `start` holding `imennyk.yaml`. A named folder without the
 * file is an error, not a reason to look further. Undefined when nothing is found.
 */
export function findWorkspaceRoot(options: {
  readonly start: string;
  readonly env: Env;
  readonly explicit?: string | undefined;
  readonly exists: (path: string) => boolean;
}): string | undefined {
  const named = options.explicit ?? nonEmpty(options.env.IMENNYK_WORKSPACE);
  if (named !== undefined) {
    const root = resolve(options.start, named);
    if (!options.exists(join(root, WORKSPACE_FILE)))
      throw new WorkspaceNotFound(`${root} is not a workspace: it has no ${WORKSPACE_FILE}`);
    return root;
  }
  let dir = resolve(options.start);
  for (;;) {
    if (options.exists(join(dir, WORKSPACE_FILE))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === "" ? undefined : value;
}

/** A folder of the configuration as an absolute path: `~/` is the home folder, relative is from the workspace. */
export function resolveFolder(root: string, folder: string, home: string): string {
  if (folder === "~") return home;
  if (folder.startsWith("~/")) return join(home, folder.slice(2));
  return isAbsolute(folder) ? folder : resolve(root, folder);
}

/** The workspace at `root` with this configuration. */
export function workspaceAt(root: string, config: WorkspaceConfig, home: string): Workspace {
  return {
    root,
    config,
    cases: resolveFolder(root, config.cases, home),
    raw: resolveFolder(root, config.raw, home),
  };
}

const KEY = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u;

/** Whether `name` can be the key of a case (and so a folder name): no separators, no `..`, no leading dot or dash. */
export function isCaseKey(name: string): boolean {
  return KEY.test(name) && !name.includes("..");
}

/** Throws when `name` cannot be a case key. */
export function requireCaseKey(name: string): string {
  if (!isCaseKey(name))
    throw new Error(
      `not a case key: «${name}» (letters, digits, - _ . only; no leading dot or dash, no ..)`,
    );
  return name;
}

/** The key `<archive>-<call number>`: spaces and slashes become dashes, the archive stays as written. */
export function caseKey(archive: string, callno: string): string {
  const part = (text: string): string =>
    text
      .trim()
      .replace(/[\s/\\]+/gu, "-")
      .replace(/-+/gu, "-")
      .replace(/^-|-$/gu, "");
  return requireCaseKey(`${part(archive)}-${part(callno)}`);
}

/** Where the files of one case are. */
export interface CaseLocation {
  /** The name of the case folder. */
  readonly key: string;
  /** The case folder: the bank and the working files of reading. */
  readonly dir: string;
  /** The bank file. */
  readonly bank: string;
  /** The folder of raw scans. */
  readonly raw: string;
  /** `folder`: a case folder given by path, raw scans in its `raw/`; `workspace`: a case of a workspace. */
  readonly layout: "folder" | "workspace";
}

/** A case folder given by path, as before workspaces: the bank and `raw/` inside it. */
export function folderCase(dir: string): CaseLocation {
  const abs = resolve(dir);
  return {
    key: abs.split(/[/\\]/u).at(-1) ?? abs,
    dir: abs,
    bank: join(abs, BANK_FILE),
    raw: join(abs, "raw"),
    layout: "folder",
  };
}

/** A case of a workspace by its key. */
export function workspaceCase(workspace: Workspace, key: string): CaseLocation {
  requireCaseKey(key);
  const dir = join(workspace.cases, key);
  return {
    key,
    dir,
    bank: join(dir, BANK_FILE),
    raw: join(workspace.raw, key),
    layout: "workspace",
  };
}

/**
 * What a case argument means. It is a path when such a folder exists, when it has a path
 * separator, or when there is no workspace; otherwise it is the key of a case of the workspace.
 */
export function resolveCaseArg(options: {
  readonly arg: string;
  readonly cwd: string;
  readonly workspace: Workspace | undefined;
  readonly isDir: (path: string) => boolean;
}): CaseLocation {
  const { arg, workspace } = options;
  const path = resolve(options.cwd, arg);
  if (workspace === undefined || /[/\\]/u.test(arg) || options.isDir(path)) return folderCase(path);
  return workspaceCase(workspace, arg);
}
