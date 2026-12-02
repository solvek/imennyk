import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { runExport } from "../../src/export/command.ts";
import { BANK_FILE } from "../../src/workspace/locate.ts";
import { fictionalBank } from "./fixtures.ts";

function run(args: string[], cwd: string): { code: number; out: string; err: string } {
  let out = "";
  let err = "";
  const code = runExport(args, {
    cwd,
    env: {},
    home: cwd,
    stdout: (t) => (out += t),
    stderr: (t) => (err += t),
  });
  return { code, out, err };
}

function caseFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), "imennyk-export-"));
  const bank = fictionalBank();
  bank.exec(`vacuum into '${join(dir, BANK_FILE).replaceAll("'", "''")}'`);
  bank.close();
  return dir;
}

describe("export glx", () => {
  it("writes the archive into a new folder and says how many files", () => {
    const dir = caseFolder();
    const { code, out } = run(["glx", dir, join(dir, "out"), "--json"], dir);
    expect(code).toBe(0);
    const files = readdirSync(join(dir, "out"), { recursive: true }).filter((f) =>
      String(f).endsWith(".glx"),
    );
    expect(JSON.parse(out)).toMatchObject({ files: files.length });
    expect(existsSync(join(dir, "out", "persons", "person-1.glx"))).toBe(true);
  });

  it("refuses a folder that is not empty and a bank of another version", () => {
    const dir = caseFolder();
    writeFileSync(join(dir, "taken"), "x");
    expect(run(["glx", dir, join(dir, "taken")], dir).code).toBe(1);
    const db = new DatabaseSync(join(dir, BANK_FILE));
    db.exec("pragma user_version = 18");
    db.close();
    const result = run(["glx", dir, join(dir, "out")], dir);
    expect(result.code).toBe(1);
    expect(result.err).toMatch(/version 18/u);
    expect(
      new DatabaseSync(join(dir, BANK_FILE), { readOnly: true })
        .prepare("pragma user_version")
        .get(),
    ).toEqual({ user_version: 18 });
  });

  it("answers --help and a wrong call", () => {
    expect(run(["glx", "--help"], tmpdir()).out).toContain("PROBE");
    expect(run([], tmpdir()).code).toBe(2);
    expect(run(["gedcom", "a", "b"], tmpdir()).code).toBe(2);
    expect(run(["glx", "a"], tmpdir()).code).toBe(2);
    expect(readFileSync(new URL("../../package.json", import.meta.url), "utf8")).toContain(
      '"export"',
    );
  });
});
