// The workspace of the current process for the command lines: reads the environment, the current
// folder and the home folder, and passes them to the pure functions of locate.ts.
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { adoptLegacyBank, loadWorkspace } from "./fs.ts";
import {
  findWorkspaceRoot,
  resolveCaseArg,
  type CaseLocation,
  type Env,
  type Workspace,
} from "./locate.ts";

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Where a command runs: its folder, its environment and the home folder. */
export interface Place {
  readonly cwd: string;
  readonly env: Env;
  readonly home: string;
}

/** The place of the current process. */
export function processPlace(): Place {
  return { cwd: process.cwd(), env: process.env, home: homedir() };
}

/** The workspace the command runs in (`--workspace`, `IMENNYK_WORKSPACE`, or a folder above), if any. */
export function localWorkspace(
  explicit?: string,
  place: Place = processPlace(),
): Workspace | undefined {
  const root = findWorkspaceRoot({
    start: place.cwd,
    env: place.env,
    explicit,
    exists: existsSync,
  });
  return root === undefined ? undefined : loadWorkspace(root, place.home);
}

/**
 * A case argument of a command: a case folder by path, or the key of a case of the workspace. A
 * bank there under its old name is renamed to the current one (`adoptLegacyBank`).
 */
export function localCase(
  arg: string,
  workspace: Workspace | undefined,
  cwd: string = process.cwd(),
): CaseLocation {
  const location = resolveCaseArg({ arg, cwd, workspace, isDir });
  adoptLegacyBank(location.dir);
  return location;
}
