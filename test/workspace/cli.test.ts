import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { parseWorkspaceConfig } from "../../src/workspace/config.ts";
import { runWorkspace } from "../../src/workspace/command.ts";

interface Result {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs the command in this process, in `cwd`, with an environment of its own. */
function run(cwd: string, args: readonly string[]): Result {
  let stdout = "";
  let stderr = "";
  const status = runWorkspace(args, {
    cwd,
    env,
    home: join(dir, "home"),
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
  });
  return { status, stdout, stderr };
}

let dir: string;
let env: Record<string, string>;
const operatorFile = (): string => join(dir, "home", "operator.yaml");

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "imennyk-ws-cli-"));
  mkdirSync(join(dir, "home"));
  env = { HOME: join(dir, "home"), IMENNYK_OPERATOR: operatorFile() };
});

const workspace = (...args: string[]): Result => run(dir, args);

describe("workspace --help", () => {
  it.each(["", "init", "show", "case", "key"])("prints the help of «%s» and exits 0", (cmd) => {
    const result = workspace(...(cmd === "" ? [] : [cmd]), "--help");
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`usage: workspace ${cmd}`.trim());
  });

  it("exits 2 with the help on an unknown command or option", () => {
    const unknown = workspace("frobnicate");
    expect(unknown.status).toBe(2);
    expect(unknown.stderr).toContain("usage: workspace");
    expect(workspace("show", "--nope").status).toBe(2);
    expect(workspace().status).toBe(2);
  });
});

describe("workspace init", () => {
  it("moves the credit from operator.yaml word for word and leaves the file", () => {
    const credit = "[Олена Вигадана](mailto:olena@example.org) — «редактор»";
    const operator = `# mine\ncredit: ${JSON.stringify(credit)}\n`;
    writeFileSync(operatorFile(), operator);
    const result = workspace("init", "ws", "--json");
    expect(result.status).toBe(0);
    const out = z
      .object({ contributor: z.string(), contributor_from: z.string(), gitignored: z.boolean() })
      .parse(JSON.parse(result.stdout));
    expect(out).toEqual({ contributor: credit, contributor_from: "operator", gitignored: true });
    const config = parseWorkspaceConfig(readFileSync(join(dir, "ws", "imennyk.yaml"), "utf8"));
    expect(config.contributor?.credit).toBe(credit);
    expect(readFileSync(operatorFile(), "utf8")).toBe(operator);
    expect(existsSync(join(dir, "ws", "cases"))).toBe(true);
    expect(existsSync(join(dir, "ws", "raw"))).toBe(true);
    expect(readFileSync(join(dir, "ws", ".gitignore"), "utf8")).toContain("/raw/\n");
  });

  it("refuses to drop fields of operator.yaml and writes nothing", () => {
    writeFileSync(operatorFile(), 'credit: "X"\norcid: "0000-0001"\n');
    const result = workspace("init", "ws");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("orcid");
    expect(existsSync(join(dir, "ws", "imennyk.yaml"))).toBe(false);
  });

  it("does not overwrite a workspace", () => {
    expect(workspace("init", "ws", "--credit", "A").status).toBe(0);
    const before = readFileSync(join(dir, "ws", "imennyk.yaml"), "utf8");
    const again = workspace("init", "ws", "--credit", "B", "--json");
    expect(again.status).toBe(1);
    expect(JSON.parse(again.stdout)).toMatchObject({ error: "failed" });
    expect(readFileSync(join(dir, "ws", "imennyk.yaml"), "utf8")).toBe(before);
  });

  it("does not touch .gitignore for a raw folder outside the workspace", () => {
    const result = workspace("init", "ws", "--raw", join(dir, "outside"), "--json");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ gitignored: false, contributor: null });
    expect(existsSync(join(dir, "ws", ".gitignore"))).toBe(false);
  });
});

describe("workspace show, case and key", () => {
  it("shows the workspace found above the current folder", () => {
    workspace("init", "ws", "--credit", "Jane Doe");
    mkdirSync(join(dir, "ws", "cases", "ДАЖО-1-74-406"), { recursive: true });
    const result = run(join(dir, "ws", "cases"), ["show", "--json"]);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      root: join(dir, "ws"),
      contributor: "Jane Doe",
      predok_mcp: null,
      case_list: [{ key: "ДАЖО-1-74-406", bank: false, raw: 0 }],
    });
  });

  it("fails outside a workspace and with a workspace named by the environment that is not one", () => {
    expect(workspace("show").status).toBe(1);
    env.IMENNYK_WORKSPACE = join(dir, "nowhere");
    const result = workspace("show");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("not a workspace");
  });

  it("prints and creates the folders of a case", () => {
    workspace("init", "ws");
    const result = workspace("case", "ДАЖО-1-74-406", "--create", "--workspace", "ws", "--json");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      key: "ДАЖО-1-74-406",
      dir: join(dir, "ws", "cases", "ДАЖО-1-74-406"),
      bank: join(dir, "ws", "cases", "ДАЖО-1-74-406", "bank.sqlite"),
      raw: join(dir, "ws", "raw", "ДАЖО-1-74-406"),
      layout: "workspace",
    });
    expect(existsSync(join(dir, "ws", "raw", "ДАЖО-1-74-406"))).toBe(true);
    expect(workspace("case", "../x", "--workspace", "ws").status).toBe(1);
  });

  it("prints the folder of scans of the person when the case has scans.yaml", () => {
    workspace("init", "ws");
    const caseDir = join(dir, "ws", "cases", "ДАЖО-1-74-406");
    mkdirSync(caseDir, { recursive: true });
    writeFileSync(join(caseDir, "scans.yaml"), "folder: ../../../mine\n");
    const result = workspace("case", "ДАЖО-1-74-406", "--workspace", "ws", "--json");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ scans: join(dir, "mine") });
    expect(workspace("case", "ДАЖО-1-74-406", "--workspace", "ws").stdout).toContain(
      `scans: ${join(dir, "mine")} (scans.yaml`,
    );
  });

  it("builds a key", () => {
    const result = workspace("key", "ДАЖО", "1/74 406", "--json");
    expect(JSON.parse(result.stdout)).toEqual({ key: "ДАЖО-1-74-406" });
    expect(workspace("key", "ДАЖО").status).toBe(2);
  });
});
