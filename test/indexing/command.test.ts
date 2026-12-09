// The command `indexing` run in the test process: --help and --json of the commands, the operator.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runIndexing } from "../../src/indexing/command.ts";

function run(argv: string[], home: string): { code: number; stdout: string; stderr: string } {
  const out: string[] = [];
  const err: string[] = [];
  const code = runIndexing(argv, {
    cwd: home,
    env: { IMENNYK_OPERATOR: join(home, "operator.yaml") },
    home,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
    now: () => "2026-12-01T00:00:00.000Z",
    procedureSha: () => undefined,
  });
  return { code, stdout: out.join(""), stderr: err.join("") };
}

describe("indexing command", () => {
  it("prints the help of the command, and the usage without one", () => {
    const home = mkdtempSync(join(tmpdir(), "imennyk-indexing-"));
    expect(run(["run-report", "--help"], home).stdout).toContain("usage: indexing run-report");
    const help = run(["--help"], home).stdout;
    expect(help).toContain("usage: indexing <command>");
    // The fixed sample is gone (bank v21): the error rate comes from the review in Gortach.
    expect(help).not.toMatch(/^\s+sample\b/m);
    expect(run([], home).code).toBe(1);
  });

  it("creates a bank and starts a run, with text or with --json", () => {
    const home = mkdtempSync(join(tmpdir(), "imennyk-indexing-"));
    const dir = join(home, "case");
    const init = run(["init", dir, "--json"], home);
    expect(init.code).toBe(0);
    expect(JSON.parse(init.stdout)).toEqual({ bank: join(dir, "bank.sqlite") });
    expect(run(["operator"], home).code).toBe(3);
    const noOperator = run(["run-start", dir, "--model", "fake"], home);
    expect(noOperator.code).toBe(1);
    expect(run(["operator", "--set", "Олена Вигадана"], home).code).toBe(0);
    expect(run(["operator", "--json"], home).stdout).toBe('{"credit":"Олена Вигадана"}\n');
    expect(run(["run-start", dir, "--model", "fake"], home).stdout).toBe("1\n");
    expect(JSON.parse(run(["run-start", dir, "--model", "fake", "--json"], home).stdout)).toEqual({
      run: 2,
    });
    expect(JSON.parse(run(["run-report", dir, "1", "--json"], home).stdout)).toBeTypeOf("object");
  });

  it("refuses --json for dump and reports a failure as JSON", () => {
    const home = mkdtempSync(join(tmpdir(), "imennyk-indexing-"));
    const dump = run(["dump", join(home, "x.sqlite"), "--json"], home);
    expect(dump.code).toBe(1);
    expect(JSON.parse(dump.stdout)).toMatchObject({ error: "failed" });
  });

  it("says when ingest leaves a scan without a case, in the text and with --json", () => {
    const home = mkdtempSync(join(tmpdir(), "imennyk-indexing-"));
    const dir = join(home, "case");
    expect(run(["init", dir], home).code).toBe(0);
    writeFileSync(
      join(home, "scans.json"),
      JSON.stringify([{ name: "0007", url: "u", width: 1000, height: 800 }]),
    );
    expect(run(["scans", dir, join(home, "scans.json")], home).code).toBe(0);
    expect(run(["operator", "--set", "Олена Вигадана"], home).code).toBe(0);
    expect(run(["run-start", dir, "--model", "fake"], home).code).toBe(0);
    const reading = join(home, "reading.json");
    writeFileSync(reading, JSON.stringify({ scan: "0007", year: 1885 }));
    const text = run(["ingest", dir, "1", reading], home);
    expect(text.code).toBe(0);
    expect(text.stderr).toBe(
      "warning: scan «0007» is not bound to a case: the bank has none; add it with `indexing source` or `indexing source-add` and give the reading `source`\n",
    );
    const json = run(["ingest", dir, "1", reading, "--json"], home);
    expect(json.stderr).toBe("");
    const written = z
      .object({ source: z.null(), sourceFrom: z.string(), warnings: z.array(z.string()) })
      .parse(JSON.parse(json.stdout));
    expect(written.sourceFrom).toBe("none");
    expect(written.warnings).toHaveLength(1);
  });
});
