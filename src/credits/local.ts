// Reads and writes the credit of the person who runs Imennyk for the command lines: the
// `contributor.credit` of the workspace when there is one, otherwise the operator file of this
// machine. The rules are in operator.ts and ../workspace/config.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setWorkspaceCredit, WORKSPACE_FILE } from "../workspace/config.ts";
import type { Workspace } from "../workspace/locate.ts";
import { formatOperator, missingOperatorMessage, operatorPath, parseOperator } from "./operator.ts";

/** The path of the operator file for the current user. */
export function localOperatorPath(): string {
  return operatorPath(process.env, homedir());
}

/** Where the credit is read from and written to: the workspace configuration or the operator file. */
export function creditPath(workspace?: Workspace): string {
  return workspace === undefined ? localOperatorPath() : join(workspace.root, WORKSPACE_FILE);
}

/** The credit: the workspace's when it has one, otherwise the operator file's; undefined when neither. */
export function readOperator(workspace?: Workspace): string | undefined {
  const own = workspace?.config.contributor?.credit;
  if (own !== undefined) return own;
  const path = localOperatorPath();
  return existsSync(path) ? parseOperator(readFileSync(path, "utf8")).credit : undefined;
}

/** The credit; throws with what to do when it is not set up. */
export function requireOperator(workspace?: Workspace): string {
  const credit = readOperator(workspace);
  if (credit === undefined) throw new Error(missingOperatorMessage(creditPath(workspace)));
  return credit;
}

/** Writes the credit (into the workspace configuration when there is a workspace) and returns the file. */
export function writeOperator(credit: string, workspace?: Workspace): string {
  const path = creditPath(workspace);
  if (workspace !== undefined) {
    writeFileSync(path, setWorkspaceCredit(readFileSync(path, "utf8"), credit));
    return path;
  }
  const text = formatOperator(credit);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}
