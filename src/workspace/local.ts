// The workspace of the current process for the command lines: reads the environment, the current
// folder and the home folder, and passes them to the pure functions of locate.ts.
import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { loadWorkspace } from "./fs.ts";
import { findWorkspaceRoot, resolveCaseArg, type CaseLocation, type Workspace } from "./locate.ts";

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The workspace the command runs in (`--workspace`, `IMENNYK_WORKSPACE`, or a folder above), if any. */
export function localWorkspace(explicit?: string): Workspace | undefined {
  const root = findWorkspaceRoot({
    start: process.cwd(),
    env: process.env,
    explicit,
    exists: existsSync,
  });
  return root === undefined ? undefined : loadWorkspace(root, homedir());
}

/** A case argument of a command: a case folder by path, or the key of a case of the workspace. */
export function localCase(arg: string, workspace: Workspace | undefined): CaseLocation {
  return resolveCaseArg({ arg, cwd: process.cwd(), workspace, isDir });
}
