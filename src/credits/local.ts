// Reads and writes the credit of the person who runs Imennyk for the command lines: the
// `contributor.credit` of the workspace when there is one, otherwise the operator file of this
// machine. The rules are in operator.ts and ../workspace/config.ts.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { setWorkspaceCredit, WORKSPACE_FILE } from "../workspace/config.ts";
import type { Workspace } from "../workspace/locate.ts";
import { formatOperator, missingOperatorMessage, operatorPath, parseOperator } from "./operator.ts";

/** The environment and home folder that say where the operator file is; the process's by default. */
export interface OperatorPlace {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly home: string;
}

function processOperatorPlace(): OperatorPlace {
  return { env: process.env, home: homedir() };
}

/** The path of the operator file for the current user. */
export function localOperatorPath(place: OperatorPlace = processOperatorPlace()): string {
  return operatorPath(place.env, place.home);
}

/** Where the credit is read from and written to: the workspace configuration or the operator file. */
export function creditPath(workspace?: Workspace, place?: OperatorPlace): string {
  return workspace === undefined ? localOperatorPath(place) : join(workspace.root, WORKSPACE_FILE);
}

/** The credit: the workspace's when it has one, otherwise the operator file's; undefined when neither. */
export function readOperator(workspace?: Workspace, place?: OperatorPlace): string | undefined {
  const own = workspace?.config.contributor?.credit;
  if (own !== undefined) return own;
  const path = localOperatorPath(place);
  return existsSync(path) ? parseOperator(readFileSync(path, "utf8")).credit : undefined;
}

/** The credit; throws with what to do when it is not set up. */
export function requireOperator(workspace?: Workspace, place?: OperatorPlace): string {
  const credit = readOperator(workspace, place);
  if (credit === undefined) throw new Error(missingOperatorMessage(creditPath(workspace, place)));
  return credit;
}

/** Writes the credit (into the workspace configuration when there is a workspace) and returns the file. */
export function writeOperator(
  credit: string,
  workspace?: Workspace,
  place?: OperatorPlace,
): string {
  const path = creditPath(workspace, place);
  if (workspace !== undefined) {
    writeFileSync(path, setWorkspaceCredit(readFileSync(path, "utf8"), credit));
    return path;
  }
  const text = formatOperator(credit);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}
