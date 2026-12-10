import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runBenchmark } from "../../src/benchmark/command.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import { member, readInto, referenceBank, scansCopy } from "./fixtures.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function run(cwd: string, ...argv: string[]): { code: number; out: string; err: string } {
  let out = "";
  let err = "";
  const code = runBenchmark(argv, {
    cwd,
    stdout: (t) => (out += t),
    stderr: (t) => (err += t),
    now: () => "2026-12-10T12:00:00Z",
  });
  return { code, out, err };
}

describe("benchmark command", () => {
  it("prepares a case, scores its run and appends the result line", () => {
    const dir = mkdtempSync(join(tmpdir(), "benchmark-cmd-"));
    dirs.push(dir);
    referenceBank(join(dir, "ref", "bank.sqlite")).close();
    const before = readFileSync(join(dir, "ref", "bank.sqlite"));

    const prepared = run(dir, "prepare", "ref", "try");
    expect(prepared.code).toBe(0);
    expect(prepared.out).toContain("сканів 2");
    expect(run(dir, "prepare", "ref", "try").code).toBe(1);

    const db = openCaseDb(join(dir, "try", "bank.sqlite"));
    const scans = scansCopy();
    member(scans, "p1", "b1", "f").surname = "Вигадинський";
    readInto(db, scans);
    db.close();

    const first = run(
      dir,
      "score",
      "ref",
      "try",
      "--cost",
      "0.5",
      "--append",
      "results.jsonl",
      "--details",
    );
    expect(first.code).toBe(0);
    expect(first.out).toContain("тихі помилки 1");
    expect(first.out).toContain("Вартість: $0.5");
    expect(first.out).toContain("«Вигаданий» → «Вигадинський»");
    const second = run(dir, "score", "ref", "try", "--append", "results.jsonl", "--json");
    expect(second.code).toBe(0);
    const lines = readFileSync(join(dir, "results.jsonl"), "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      cost: 0.5,
      total: { silent: 1, mentions: 11 },
    });
    expect(lines[1]).toBe(second.out.trim());
    expect(lines.join("\n")).not.toContain("Вигад");
    expect(readFileSync(join(dir, "ref", "bank.sqlite")).equals(before)).toBe(true);
  });

  it("answers wrong arguments with exit code 2 and the help", () => {
    const dir = mkdtempSync(join(tmpdir(), "benchmark-cmd-"));
    dirs.push(dir);
    expect(run(dir, "score", "ref").code).toBe(2);
    const bad = run(dir, "score", "ref", "try", "--cost", "lots");
    expect(bad.code).toBe(2);
    expect(bad.err).toContain("usage: benchmark score");
    expect(run(dir, "unknown").code).toBe(2);
    expect(run(dir, "score", "missing", "try").code).toBe(1);
  });
});
