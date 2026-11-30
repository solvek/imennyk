import { describe, expect, it } from "vitest";
import { parseWorkspaceConfig } from "../../src/workspace/config.ts";
import {
  caseKey,
  findWorkspaceRoot,
  folderCase,
  isCaseKey,
  resolveCaseArg,
  resolveFolder,
  workspaceAt,
  workspaceCase,
  WorkspaceNotFound,
} from "../../src/workspace/locate.ts";

const has =
  (...files: string[]) =>
  (path: string): boolean =>
    files.includes(path);

describe("findWorkspaceRoot", () => {
  it("finds the nearest folder above with imennyk.yaml", () => {
    expect(
      findWorkspaceRoot({
        start: "/w/cases/ДАЖО-1-74-406",
        env: {},
        exists: has("/w/imennyk.yaml", "/imennyk.yaml"),
      }),
    ).toBe("/w");
  });

  it("is undefined when no folder above has one", () => {
    expect(findWorkspaceRoot({ start: "/a/b", env: {}, exists: has() })).toBeUndefined();
  });

  it("takes the flag first, then IMENNYK_WORKSPACE", () => {
    const exists = has("/flag/imennyk.yaml", "/env/imennyk.yaml", "/a/imennyk.yaml");
    expect(
      findWorkspaceRoot({
        start: "/a",
        env: { IMENNYK_WORKSPACE: "/env" },
        explicit: "/flag",
        exists,
      }),
    ).toBe("/flag");
    expect(findWorkspaceRoot({ start: "/a", env: { IMENNYK_WORKSPACE: "/env" }, exists })).toBe(
      "/env",
    );
  });

  it("refuses a named folder without the file instead of looking further", () => {
    expect(() =>
      findWorkspaceRoot({
        start: "/a",
        env: { IMENNYK_WORKSPACE: "/nowhere" },
        exists: has("/a/imennyk.yaml"),
      }),
    ).toThrow(WorkspaceNotFound);
  });

  it("resolves a relative flag from the start folder", () => {
    expect(
      findWorkspaceRoot({
        start: "/a",
        env: {},
        explicit: "ws",
        exists: has("/a/ws/imennyk.yaml"),
      }),
    ).toBe("/a/ws");
  });
});

describe("resolveFolder", () => {
  it("reads relative, absolute and home folders", () => {
    expect(resolveFolder("/w", "cases", "/home/jane")).toBe("/w/cases");
    expect(resolveFolder("/w", "../raw", "/home/jane")).toBe("/raw");
    expect(resolveFolder("/w", "/data/raw", "/home/jane")).toBe("/data/raw");
    expect(resolveFolder("/w", "~/raw", "/home/jane")).toBe("/home/jane/raw");
  });
});

describe("case keys", () => {
  it("builds the key from the archive and the call number", () => {
    expect(caseKey("ДАЖО", "1/74 406")).toBe("ДАЖО-1-74-406");
    expect(caseKey(" ЦДІАК ", "127-1012-1234")).toBe("ЦДІАК-127-1012-1234");
  });

  it("accepts plain keys and refuses keys that leave the folder", () => {
    expect(isCaseKey("ДАЖО-1-74-406")).toBe(true);
    expect(isCaseKey("dazho_1.77")).toBe(true);
    for (const bad of ["../x", ".hidden", "-x", "a/b", "a\\b", "a..b", "", ".."])
      expect(isCaseKey(bad)).toBe(false);
  });

  it("refuses a key built from nothing", () => {
    expect(() => caseKey("/", " ")).toThrow(/not a case key/);
  });
});

describe("where a case is", () => {
  const workspace = workspaceAt(
    "/w",
    parseWorkspaceConfig("version: 1\nraw: ~/raw\n"),
    "/home/jane",
  );

  it("puts the bank in the folder of cases and the raw scans in the raw folder", () => {
    expect(workspaceCase(workspace, "ДАЖО-1-74-406")).toEqual({
      key: "ДАЖО-1-74-406",
      dir: "/w/cases/ДАЖО-1-74-406",
      bank: "/w/cases/ДАЖО-1-74-406/case.sqlite",
      raw: "/home/jane/raw/ДАЖО-1-74-406",
      layout: "workspace",
    });
  });

  it("keeps a case folder given by path as before", () => {
    expect(folderCase("/old/ДАЖО-1-74-406")).toEqual({
      key: "ДАЖО-1-74-406",
      dir: "/old/ДАЖО-1-74-406",
      bank: "/old/ДАЖО-1-74-406/case.sqlite",
      raw: "/old/ДАЖО-1-74-406/raw",
      layout: "folder",
    });
  });

  it("reads an argument as a path or as a key", () => {
    const isDir = (path: string): boolean => path === "/here/existing";
    const resolve = (arg: string, ws: typeof workspace | undefined): string =>
      resolveCaseArg({ arg, cwd: "/here", workspace: ws, isDir }).bank;
    expect(resolve("existing", workspace)).toBe("/here/existing/case.sqlite");
    expect(resolve("./new", workspace)).toBe("/here/new/case.sqlite");
    expect(resolve("new", undefined)).toBe("/here/new/case.sqlite");
    expect(resolve("new", workspace)).toBe("/w/cases/new/case.sqlite");
  });

  it("refuses a key that leaves the folder of cases", () => {
    expect(() => workspaceCase(workspace, "..")).toThrow(/not a case key/);
  });
});
