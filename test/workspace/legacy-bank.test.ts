// A bank under its old name (case.sqlite) becomes bank.sqlite the first time a command reaches it.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { adoptLegacyBank, folderCatalog } from "../../src/workspace/fs.ts";
import { localCase } from "../../src/workspace/local.ts";
import { BANK_FILE, LEGACY_BANK_FILE } from "../../src/workspace/locate.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "imennyk-legacy-"));
});

describe("adoptLegacyBank", () => {
  it("names the bank bank.sqlite and the old one case.sqlite", () => {
    expect(BANK_FILE).toBe("bank.sqlite");
    expect(LEGACY_BANK_FILE).toBe("case.sqlite");
  });

  it("renames case.sqlite with its side files", () => {
    writeFileSync(join(dir, "case.sqlite"), "main");
    writeFileSync(join(dir, "case.sqlite-wal"), "wal");
    writeFileSync(join(dir, "case.sqlite-shm"), "shm");
    expect(adoptLegacyBank(dir)).toBe(true);
    expect(readdirSync(dir).toSorted()).toEqual([
      "bank.sqlite",
      "bank.sqlite-shm",
      "bank.sqlite-wal",
    ]);
    expect(readFileSync(join(dir, "bank.sqlite"), "utf8")).toBe("main");
    expect(readFileSync(join(dir, "bank.sqlite-wal"), "utf8")).toBe("wal");
  });

  it("renames nothing when bank.sqlite is there", () => {
    writeFileSync(join(dir, "bank.sqlite"), "new");
    writeFileSync(join(dir, "case.sqlite"), "old");
    expect(adoptLegacyBank(dir)).toBe(false);
    expect(readFileSync(join(dir, "bank.sqlite"), "utf8")).toBe("new");
    expect(readFileSync(join(dir, "case.sqlite"), "utf8")).toBe("old");
  });

  it("does nothing in a folder without a bank, or without the folder", () => {
    expect(adoptLegacyBank(dir)).toBe(false);
    expect(adoptLegacyBank(join(dir, "missing"))).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("finishes a rename stopped after the side files", () => {
    writeFileSync(join(dir, "case.sqlite"), "main");
    writeFileSync(join(dir, "bank.sqlite-wal"), "wal");
    expect(adoptLegacyBank(dir)).toBe(true);
    expect(readdirSync(dir).toSorted()).toEqual(["bank.sqlite", "bank.sqlite-wal"]);
  });
});

describe("old banks reached by commands", () => {
  it("a case folder given by path", () => {
    const folder = join(dir, "ДАЖО-1-1-1");
    mkdirSync(folder);
    writeFileSync(join(folder, "case.sqlite"), "main");
    const location = localCase(folder, undefined, dir);
    expect(location.bank).toBe(join(folder, "bank.sqlite"));
    expect(existsSync(location.bank)).toBe(true);
    expect(existsSync(join(folder, "case.sqlite"))).toBe(false);
  });

  it("a case of a catalog (Gortach)", () => {
    mkdirSync(join(dir, "case-a"));
    writeFileSync(join(dir, "case-a", "case.sqlite"), "main");
    const catalog = folderCatalog(dir);
    expect(catalog.hasBank("case-a")).toBe(true);
    expect(catalog.bankPath("case-a")).toBe(join(dir, "case-a", "bank.sqlite"));
    expect(readdirSync(join(dir, "case-a"))).toEqual(["bank.sqlite"]);
  });
});
