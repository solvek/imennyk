// Scans in a folder of the person: scans.yaml, the names of scans from the names of files, the
// store that only reads, and indexing scans that takes the size and MD5 from the files.
// Fictional files only.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { completeScans } from "../../src/indexing/scans.ts";
import { runIndexing } from "../../src/indexing/command.ts";
import { caseRaw, folderRawStore, localScansStore, ReadOnlyScans } from "../../src/workspace/fs.ts";
import {
  LOCAL_SCANS_FILE,
  LocalScansError,
  parseLocalScans,
  scanFileName,
} from "../../src/workspace/local-scans.ts";
import { wipeRaw } from "../../src/workspace/store.ts";

/** The first bytes of a PNG of this size: enough for its size to be read. */
function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
}

const md5 = (bytes: Uint8Array): string => createHash("md5").update(bytes).digest("hex");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "imennyk-local-scans-"));
});

describe("scans.yaml", () => {
  it("names the folder and, if it likes, the pattern of the names", () => {
    expect(parseLocalScans("folder: ~/fs/004567890\nname: '_(\\d+)$'\n")).toEqual({
      folder: "~/fs/004567890",
      name: "_(\\d+)$",
    });
    expect(parseLocalScans("folder: scans\n")).toEqual({ folder: "scans" });
  });

  it("refuses a file without a folder, a pattern that is not one and unknown fields", () => {
    expect(() => parseLocalScans("name: x\n")).toThrow(LocalScansError);
    expect(() => parseLocalScans("folder: a\nname: '(['\n")).toThrow(
      /name: not a regular expression/u,
    );
    expect(() => parseLocalScans("folder: a\nurl: b\n")).toThrow(/url/u);
  });
});

describe("scanFileName", () => {
  it("reads the number of the scan from a file of FamilySearch", () => {
    expect(scanFileName("004567890_00603.jpg", "_(\\d+)$")).toBe("603.jpg");
    expect(scanFileName("004567890_00603.JPEG", "_(\\d+)$")).toBe("603.jpg");
    expect(scanFileName("004567890_00000.jpg", "_(\\d+)$")).toBe("0.jpg");
    expect(scanFileName("004567890_00603.txt", "_(\\d+)$")).toBe("603.txt");
  });

  it("takes the whole match without a group, and the whole name without a pattern", () => {
    expect(scanFileName("scan-12.png", "\\d+$")).toBe("12.png");
    expect(scanFileName("n_057-058.jpg", undefined)).toBe("n_057-058.jpg");
    expect(scanFileName("0603.jpg", undefined)).toBe("603.jpg");
  });

  it("leaves out what the pattern does not match, files without an extension and hidden files", () => {
    expect(scanFileName("cover.jpg", "_(\\d+)$")).toBeUndefined();
    expect(scanFileName("README", undefined)).toBeUndefined();
    expect(scanFileName(".DS_Store", undefined)).toBeUndefined();
    expect(scanFileName("x.", undefined)).toBeUndefined();
  });
});

describe("the store of a folder of the person", () => {
  it("lists and reads the files under the names of the scans, and leaves sub-folders out", () => {
    writeFileSync(join(dir, "004567890_00602.jpg"), "a");
    writeFileSync(join(dir, "004567890_00603.jpg"), "b");
    writeFileSync(join(dir, "notes.txt"), "not a scan");
    mkdirSync(join(dir, "004567890_00604.jpg"));
    const store = localScansStore(dir, "_(\\d+)$");
    expect(store.readOnly).toBe(true);
    expect(store.list()).toEqual(["602.jpg", "603.jpg"]);
    expect(store.has("603.jpg")).toBe(true);
    expect(store.has("604.jpg")).toBe(false);
    expect(new TextDecoder().decode(store.read("603.jpg"))).toBe("b");
    expect(store.pathOf("603.jpg")).toBe(join(dir, "004567890_00603.jpg"));
    expect(() => store.read("../x.jpg")).toThrow(/not a raw file name/u);
  });

  it("writes nothing and removes nothing", () => {
    writeFileSync(join(dir, "004567890_00603.jpg"), "b");
    const store = localScansStore(dir, "_(\\d+)$");
    expect(() => {
      store.write("tree-1.json", "{}");
    }).toThrow(ReadOnlyScans);
    expect(() => wipeRaw(store)).toThrow(ReadOnlyScans);
    expect(readdirSync(dir)).toEqual(["004567890_00603.jpg"]);
  });

  it("refuses two files with the name of one scan, naming both", () => {
    writeFileSync(join(dir, "x_00603.jpg"), "a");
    writeFileSync(join(dir, "x_603.jpg"), "b");
    expect(() => localScansStore(dir, "_(\\d+)$").list()).toThrow(/x_00603\.jpg and x_603\.jpg/u);
  });

  it("says when the folder is not there", () => {
    expect(() => localScansStore(join(dir, "gone"), undefined).list()).toThrow(/is not there/u);
  });
});

describe("caseRaw", () => {
  it("is raw/ of the case without scans.yaml", () => {
    const raw = join(dir, "case", "raw");
    mkdirSync(raw, { recursive: true });
    writeFileSync(join(raw, "603.jpg"), "x");
    const store = caseRaw(join(dir, "case"), raw);
    expect(store.readOnly).toBeUndefined();
    expect(store.list()).toEqual(folderRawStore(raw).list());
  });

  it("is the folder of the person with scans.yaml: relative to the case, or from ~/", () => {
    const home = join(dir, "home");
    mkdirSync(join(home, "fs"), { recursive: true });
    writeFileSync(join(home, "fs", "004567890_00603.jpg"), "x");
    mkdirSync(join(dir, "case", "mine"), { recursive: true });
    writeFileSync(join(dir, "case", "mine", "7.jpg"), "y");
    writeFileSync(join(dir, "case", LOCAL_SCANS_FILE), "folder: ~/fs\nname: '_(\\d+)$'\n");
    expect(caseRaw(join(dir, "case"), join(dir, "unused"), home).list()).toEqual(["603.jpg"]);
    writeFileSync(join(dir, "case", LOCAL_SCANS_FILE), "folder: mine\n");
    expect(caseRaw(join(dir, "case"), join(dir, "unused"), home).list()).toEqual(["7.jpg"]);
  });
});

describe("completeScans", () => {
  it("takes the size and MD5 of a scan without a size from its file", () => {
    writeFileSync(join(dir, "004567890_00603.png"), png(5943, 4667));
    const store = localScansStore(dir, "_(\\d+)$");
    const bytes = store.read("603.png");
    expect(completeScans([{ name: "603", url: "https://example.org/603" }], store, md5)).toEqual([
      { name: "603", url: "https://example.org/603", width: 5943, height: 4667, md5: md5(bytes) },
    ]);
  });

  it("keeps a scan that gives its size, and refuses one with neither a size nor a file", () => {
    const store = localScansStore(dir, undefined);
    const given = { name: "1", url: "https://example.org/1", width: 10, height: 20 };
    expect(completeScans([given], store, md5)).toEqual([given]);
    expect(() =>
      completeScans([given, { name: "604", url: "https://example.org/604" }], store, md5),
    ).toThrow(/scan 604/u);
  });
});

describe("indexing scans from a folder of the person", () => {
  it("adds the scans with the size and MD5 of the files, and adds none when one has no file", () => {
    const home = join(dir, "home");
    const person = join(dir, "person");
    const caseDir = join(home, "case");
    mkdirSync(person, { recursive: true });
    mkdirSync(caseDir, { recursive: true });
    writeFileSync(join(person, "004567890_00603.png"), png(600, 400));
    writeFileSync(join(caseDir, LOCAL_SCANS_FILE), `folder: ${person}\nname: '_(\\d+)$'\n`);
    const io = (out: string[]) => ({
      cwd: home,
      env: { IMENNYK_OPERATOR: join(home, "operator.yaml") },
      home,
      stdout: (t: string) => out.push(t),
      stderr: (t: string) => out.push(t),
      now: () => "2026-12-07T00:00:00.000Z",
      procedureSha: () => undefined,
    });
    const out: string[] = [];
    expect(runIndexing(["init", caseDir], io(out))).toBe(0);
    writeFileSync(
      join(home, "bad.json"),
      JSON.stringify([
        { name: "603", url: "https://example.org/603" },
        { name: "604", url: "https://example.org/604" },
      ]),
    );
    expect(runIndexing(["scans", caseDir, join(home, "bad.json")], io(out))).toBe(1);
    writeFileSync(
      join(home, "scans.json"),
      JSON.stringify([{ name: "603", url: "https://example.org/603" }]),
    );
    const added: string[] = [];
    expect(runIndexing(["scans", caseDir, join(home, "scans.json"), "--json"], io(added))).toBe(0);
    expect(JSON.parse(added.join(""))).toEqual({ added: 1 });
    const db = new DatabaseSync(join(caseDir, "bank.sqlite"), { readOnly: true });
    expect(db.prepare("select name, url, width, height, md5 from scan").all()).toEqual([
      {
        name: "603",
        url: "https://example.org/603",
        width: 600,
        height: 400,
        md5: md5(png(600, 400)),
      },
    ]);
    db.close();
    expect(readdirSync(person)).toEqual(["004567890_00603.png"]);
  });
});
