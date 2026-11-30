// What the commands that take a case do with it, run in this process: a case folder by path, as
// before, and the key of a case of the workspace; the credit of the run from the workspace first.
// Starting the built scripts as processes is covered by test/skill/skill.test.ts.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { readOperator, requireOperator, writeOperator } from "../../src/credits/local.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import { storeSource } from "../../src/read/sources.ts";
import { formatWorkspaceConfig, parseWorkspaceConfig } from "../../src/workspace/config.ts";
import { folderRawStore } from "../../src/workspace/fs.ts";
import { localCase, localWorkspace, type Place } from "../../src/workspace/local.ts";

const KEY = "ДАЖО-1-74-406";
let dir: string;
let place: Place;
const operatorFile = (): string => join(dir, "home", "operator.yaml");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "imennyk-cmd-"));
  mkdirSync(join(dir, "home"));
  place = { cwd: dir, env: { IMENNYK_OPERATOR: operatorFile() }, home: join(dir, "home") };
});

function makeWorkspace(credit?: string): string {
  const root = join(dir, "ws");
  mkdirSync(root);
  writeFileSync(
    join(root, "imennyk.yaml"),
    formatWorkspaceConfig(credit === undefined ? {} : { credit }),
  );
  return root;
}

/** The case a command gets for `arg` when it runs in `cwd`. */
function caseIn(cwd: string, arg: string, explicit?: string) {
  const workspace = localWorkspace(explicit, { ...place, cwd });
  return { workspace, location: localCase(arg, workspace, cwd) };
}

describe("a case folder by path", () => {
  it("keeps the bank in the folder as before, outside any workspace", () => {
    const { workspace, location } = caseIn(dir, "old-case");
    expect(workspace).toBeUndefined();
    openCaseDb(location.bank).close();
    expect(existsSync(join(dir, "old-case", "case.sqlite"))).toBe(true);
    expect(location.raw).toBe(join(dir, "old-case", "raw"));
  });

  it("takes an existing folder by path even inside a workspace", () => {
    const root = makeWorkspace();
    mkdirSync(join(root, "here"));
    expect(caseIn(root, "here").location.bank).toBe(join(root, "here", "case.sqlite"));
  });

  it("credits the run from operator.yaml outside a workspace", () => {
    writeFileSync(operatorFile(), 'credit: "From Operator"\n');
    expect(requireOperator(undefined, place)).toBe("From Operator");
  });
});

describe("the key of a case of the workspace", () => {
  it("puts the bank in the folder of cases, found from a folder below", () => {
    const root = makeWorkspace();
    mkdirSync(join(root, "deep", "er"), { recursive: true });
    const { location } = caseIn(join(root, "deep", "er"), KEY);
    expect(location.bank).toBe(join(root, "cases", KEY, "case.sqlite"));
    expect(location.raw).toBe(join(root, "raw", KEY));
  });

  it("finds the workspace by --workspace from anywhere", () => {
    const root = makeWorkspace();
    expect(caseIn(dir, KEY, root).location.bank).toBe(join(root, "cases", KEY, "case.sqlite"));
  });

  it("credits the run from the workspace before operator.yaml", () => {
    writeFileSync(operatorFile(), 'credit: "From Operator"\n');
    const root = makeWorkspace("From Workspace");
    const { workspace } = caseIn(root, KEY);
    expect(requireOperator(workspace, place)).toBe("From Workspace");
  });

  it("falls back to operator.yaml when the workspace has no contributor", () => {
    writeFileSync(operatorFile(), 'credit: "From Operator"\n');
    const { workspace } = caseIn(makeWorkspace(), KEY);
    expect(readOperator(workspace, place)).toBe("From Operator");
  });

  it("writes the credit into the workspace with operator --set and leaves operator.yaml alone", () => {
    const root = makeWorkspace();
    const { workspace } = caseIn(root, KEY);
    const path = writeOperator("[Jane Doe](mailto:jane@example.org)", workspace, place);
    expect(path).toBe(join(root, "imennyk.yaml"));
    expect(existsSync(operatorFile())).toBe(false);
    const config = parseWorkspaceConfig(readFileSync(path, "utf8"));
    expect(config.contributor?.credit).toBe("[Jane Doe](mailto:jane@example.org)");
  });

  it("asks for the credit when there is none anywhere", () => {
    const { workspace } = caseIn(makeWorkspace(), KEY);
    expect(() => requireOperator(workspace, place)).toThrow(/Ask the person/);
  });
});

describe("read --from raw", () => {
  it("lists the images among the raw files of the case in page order and opens them", async () => {
    const raw = join(dir, "raw");
    const store = folderRawStore(raw);
    for (const name of ["10.jpg", "2.jpg", "tree-X.json"]) store.write(name, "x");
    const source = storeSource(
      store,
      (file) => join(raw, file),
      () => ({ width: 3, height: 4 }),
    );
    const refs = await source.list();
    expect(refs).toEqual([
      { name: "2", url: join(raw, "2.jpg") },
      { name: "10", url: join(raw, "10.jpg") },
    ]);
    const first = refs[0];
    if (first === undefined) throw new Error("no scan");
    expect(await source.open(first)).toMatchObject({ name: "2", width: 3, height: 4 });
  });
});
