// The command `indexing` run in the test process: --help and --json of the commands, the operator.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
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
    expect(run(["sample", "--help"], home).stdout).toContain("usage: indexing sample");
    expect(run(["--help"], home).stdout).toContain("usage: indexing <command>");
    expect(run([], home).code).toBe(1);
  });

  it("creates a bank and starts a run, with text or with --json", () => {
    const home = mkdtempSync(join(tmpdir(), "imennyk-indexing-"));
    const dir = join(home, "case");
    const init = run(["init", dir, "--json"], home);
    expect(init.code).toBe(0);
    expect(JSON.parse(init.stdout)).toEqual({ bank: join(dir, "case.sqlite") });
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
});
