// The commands that take a case work both ways: a case folder by path, as before, and the key of
// a case of the workspace.
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { formatWorkspaceConfig } from "../../src/workspace/config.ts";
import { runCli } from "./run-cli.ts";

const KEY = "ДАЖО-1-74-406";
let dir: string;
let env: Record<string, string>;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "imennyk-cmd-"));
  mkdirSync(join(dir, "home"));
  env = { HOME: join(dir, "home"), IMENNYK_OPERATOR: join(dir, "home", "operator.yaml") };
});

const indexing = (cwd: string, ...args: string[]) => runCli("indexing/cli.ts", args, cwd, env);

function makeWorkspace(credit?: string): string {
  const root = join(dir, "ws");
  mkdirSync(root);
  writeFileSync(
    join(root, "imennyk.yaml"),
    formatWorkspaceConfig(credit === undefined ? {} : { credit }),
  );
  return root;
}

function operators(bank: string): unknown[] {
  const db = new DatabaseSync(bank);
  try {
    return db
      .prepare("select operator from run order by id")
      .all()
      .map((row) => row.operator);
  } finally {
    db.close();
  }
}

describe("indexing with a case folder by path", () => {
  it("creates the bank in the folder as before, outside any workspace", () => {
    const result = indexing(dir, "init", "old-case");
    expect(result.status).toBe(0);
    expect(existsSync(join(dir, "old-case", "case.sqlite"))).toBe(true);
  });

  it("takes an existing folder by path even inside a workspace", () => {
    const root = makeWorkspace();
    mkdirSync(join(root, "here"));
    expect(indexing(root, "init", "here").status).toBe(0);
    expect(existsSync(join(root, "here", "case.sqlite"))).toBe(true);
    expect(existsSync(join(root, "cases", "here"))).toBe(false);
  });

  it("credits the run from operator.yaml outside a workspace", () => {
    writeFileSync(join(dir, "home", "operator.yaml"), 'credit: "From Operator"\n');
    expect(indexing(dir, "run-start", "old-case", "--model", "m").status).toBe(0);
    expect(operators(join(dir, "old-case", "case.sqlite"))).toEqual(["From Operator"]);
  });
});

describe("indexing with the key of a case of the workspace", () => {
  it("creates the bank in the folder of cases", () => {
    const root = makeWorkspace();
    mkdirSync(join(root, "deep", "er"), { recursive: true });
    const result = indexing(join(root, "deep", "er"), "init", KEY);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(join(root, "cases", KEY, "case.sqlite"));
    expect(existsSync(join(root, "cases", KEY, "case.sqlite"))).toBe(true);
  });

  it("credits the run from the workspace before operator.yaml", () => {
    writeFileSync(join(dir, "home", "operator.yaml"), 'credit: "From Operator"\n');
    const root = makeWorkspace("From Workspace");
    expect(indexing(root, "run-start", KEY, "--model", "m").status).toBe(0);
    expect(operators(join(root, "cases", KEY, "case.sqlite"))).toEqual(["From Workspace"]);
  });

  it("writes the credit into the workspace with operator --set", () => {
    const root = makeWorkspace();
    const set = indexing(root, "operator", "--set", "[Jane Doe](mailto:jane@example.org)");
    expect(set.status).toBe(0);
    expect(set.stdout).toContain(join(root, "imennyk.yaml"));
    expect(existsSync(join(dir, "home", "operator.yaml"))).toBe(false);
    expect(indexing(root, "operator").stdout.trim()).toBe("[Jane Doe](mailto:jane@example.org)");
  });

  it("finds the workspace by --workspace from anywhere", () => {
    const root = makeWorkspace();
    expect(indexing(dir, "init", KEY, "--workspace", root).status).toBe(0);
    expect(existsSync(join(root, "cases", KEY, "case.sqlite"))).toBe(true);
  });
});

describe("read from the raw scans of a workspace case", () => {
  it("lists the images of the raw folder of the case", () => {
    const root = makeWorkspace("Jane Doe");
    mkdirSync(join(root, "raw", KEY), { recursive: true });
    for (const name of ["10.jpg", "2.jpg", "tree-X.json"])
      writeFileSync(join(root, "raw", KEY, name), "x");
    const result = runCli("read/cli.ts", ["--case", KEY, "--from", "raw", "--dry-run"], root, env);
    expect(result.status).toBe(0);
    expect(result.stdout.split("\n").filter((line) => line.startsWith("read"))).toEqual([
      "read\t2",
      "read\t10",
    ]);
  });
});
