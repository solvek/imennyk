import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { parseWorkspaceConfig } from "../../src/workspace/config.ts";
import { folderCatalog, folderRawStore, workspaceCatalog } from "../../src/workspace/fs.ts";
import { workspaceAt } from "../../src/workspace/locate.ts";
import { isRawName, wipeRaw } from "../../src/workspace/store.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "imennyk-store-"));
});

describe("folderRawStore", () => {
  it("writes, lists, reads and removes files, and keeps sub-folders out", () => {
    const store = folderRawStore(join(dir, "raw"));
    expect(store.list()).toEqual([]);
    store.write("2.jpg", "b");
    store.write("10.jpg", new Uint8Array([1, 2]));
    mkdirSync(join(dir, "raw", "keep-folder"));
    expect(store.list()).toEqual(["10.jpg", "2.jpg"]);
    expect(store.has("2.jpg")).toBe(true);
    expect([...store.read("10.jpg")]).toEqual([1, 2]);
    expect(wipeRaw(store)).toBe(2);
    expect(store.list()).toEqual([]);
    expect(store.has("2.jpg")).toBe(false);
  });

  it("refuses names that leave the folder", () => {
    writeFileSync(join(dir, "bank.sqlite"), "bank");
    const store = folderRawStore(join(dir, "raw"));
    expect(() => store.read("../bank.sqlite")).toThrow(/not a raw file name/);
    expect(() => store.has("/etc/passwd")).toThrow(/not a raw file name/);
    expect(() => {
      store.write(".hidden", "x");
    }).toThrow(/not a raw file name/);
    expect(() => {
      store.remove("a\\b");
    }).toThrow(/not a raw file name/);
    expect(readFileSync(join(dir, "bank.sqlite"), "utf8")).toBe("bank");
  });

  it("knows the names it accepts", () => {
    expect(isRawName("603.jpg")).toBe(true);
    expect(isRawName("tree-ABCD-123.json")).toBe(true);
    expect(isRawName("..")).toBe(false);
  });
});

describe("folderCatalog", () => {
  it("lists every sub-folder and keeps raw files inside the case folder", () => {
    mkdirSync(join(dir, "case-a", "raw"), { recursive: true });
    writeFileSync(join(dir, "case-a", "raw", "1.jpg"), "x");
    writeFileSync(join(dir, "case-a", "bank.sqlite"), "");
    mkdirSync(join(dir, "notes"));
    writeFileSync(join(dir, "readme.md"), "");
    const catalog = folderCatalog(dir);
    expect(catalog.list()).toEqual(["case-a", "notes"]);
    expect(catalog.hasBank("case-a")).toBe(true);
    expect(catalog.hasBank("notes")).toBe(false);
    expect(catalog.bankPath("case-a")).toBe(join(dir, "case-a", "bank.sqlite"));
    expect(catalog.raw("case-a").list()).toEqual(["1.jpg"]);
  });

  it("refuses names that are not cases", () => {
    const catalog = folderCatalog(dir);
    expect(() => catalog.bankPath("..")).toThrow(/no case/);
    expect(() => catalog.raw("missing")).toThrow(/no case/);
  });
});

describe("workspaceCatalog", () => {
  it("takes cases from the folder of cases and raw files from the raw folder", () => {
    const workspace = workspaceAt(
      dir,
      parseWorkspaceConfig("version: 1\nraw: scans\n"),
      "/home/jane",
    );
    mkdirSync(join(dir, "cases", "ДАЖО-1-74-406"), { recursive: true });
    mkdirSync(join(dir, "cases", ".git"), { recursive: true });
    mkdirSync(join(dir, "scans", "ДАЖО-1-74-406"), { recursive: true });
    writeFileSync(join(dir, "scans", "ДАЖО-1-74-406", "603.jpg"), "x");
    const catalog = workspaceCatalog(workspace);
    expect(catalog.list()).toEqual(["ДАЖО-1-74-406"]);
    expect(catalog.raw("ДАЖО-1-74-406").list()).toEqual(["603.jpg"]);
    expect(catalog.bankPath("ДАЖО-1-74-406")).toBe(
      join(dir, "cases", "ДАЖО-1-74-406", "bank.sqlite"),
    );
    expect(() => catalog.raw(".git")).toThrow(/no case/);
  });

  it("is empty when the folder of cases does not exist yet", () => {
    const workspace = workspaceAt(dir, parseWorkspaceConfig("version: 1\n"), "/home/jane");
    expect(workspaceCatalog(workspace).list()).toEqual([]);
  });
});
