// The command line against the fake Predok, run as a separate process the way a person runs it.
import { spawn } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { fakeBrowser, type FakePredok, startFakePredok } from "./fake-predok.ts";

const ROOT = join(import.meta.dirname, "../..");
const CLI = join(ROOT, "src/predok/cli.ts");
// tsx is resolved from the repository, since the CLI runs in a working folder outside it.
const TSX = import.meta.resolve("tsx");

interface Run {
  code: number | null;
  stdout: string;
  stderr: string;
}

let predok: FakePredok;
let home: string;
let config: string;
let workspace: string;

beforeEach(async () => {
  predok = await startFakePredok();
  home = mkdtempSync(join(tmpdir(), "imennyk-cli-"));
  config = join(home, "config");
  workspace = join(home, "workspace");
  mkdirSync(workspace);
});
afterEach(async () => {
  await predok.close();
});

/** Runs the CLI; when it prints the authorization address, a fake browser opens it. */
function run(args: string[], options: { browse?: boolean; envMcp?: string } = {}): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", TSX, CLI, ...args], {
      cwd: workspace,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        XDG_CONFIG_HOME: config,
        IMENNYK_PREDOK_MCP: options.envMcp ?? predok.mcp,
      },
    });
    let stdout = "";
    let stderr = "";
    let browsed = false;
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
      const url = /Відкрийте в браузері: (\S+)/.exec(stderr)?.[1];
      if (options.browse === true && !browsed && url !== undefined) {
        browsed = true;
        fakeBrowser(url).catch(reject);
      }
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

function json(output: string): unknown {
  const lines = output.trim().split("\n");
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0] ?? "");
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

describe("imennyk CLI", () => {
  it("logs in, says the status and logs out, with --json", async () => {
    const login = await run(["login", "--no-browser", "--json"], { browse: true });
    expect(login.code).toBe(0);
    const credentials = join(config, "imennyk", "predok.json");
    expect(json(login.stdout)).toMatchObject({ logged_in: true, mcp: predok.mcp, credentials });
    expect(statSync(credentials).mode & 0o777).toBe(0o600);

    const status = await run(["status", "--json"]);
    expect(status.code).toBe(0);
    expect(json(status.stdout)).toMatchObject({
      logged_in: true,
      access_valid: true,
      mcp: predok.mcp,
    });

    const logout = await run(["logout", "--json"]);
    expect(json(logout.stdout)).toEqual({ logged_out: true, removed: true, credentials });
    expect(logout.stderr).toContain("refresh-токена");

    const after = await run(["status", "--json"]);
    expect(json(after.stdout)).toEqual({ logged_in: false, invalid: false, credentials });
  });

  it("takes the MCP address of the workspace before the environment", async () => {
    writeFileSync(join(workspace, "imennyk.yaml"), `version: 1\npredok:\n  mcp: ${predok.mcp}\n`);
    const login = await run(["login", "--no-browser", "--json"], {
      browse: true,
      envMcp: "http://127.0.0.1:9/mcp",
    });
    expect(login.code).toBe(0);
    expect(json(login.stdout)).toMatchObject({ logged_in: true, mcp: predok.mcp });
  });

  it("prints human text without --json", async () => {
    const login = await run(["login", "--no-browser"], { browse: true });
    expect(login.code).toBe(0);
    expect(login.stdout).toContain("Вхід виконано");
    expect((await run(["status"])).stdout).toContain(`Вхід виконано для ${predok.mcp}`);
  });

  it("exits with 1 and an error object when the person refuses", async () => {
    predok.authorizeMode = "deny";
    const login = await run(["login", "--no-browser", "--json"], { browse: true });
    expect(login.code).toBe(1);
    expect(
      z.object({ error: z.literal("failed"), message: z.string() }).parse(json(login.stdout))
        .message,
    ).toContain("доступ не надано");
  });

  it("has --help for every command, without the network", async () => {
    for (const args of [["--help"], ["login", "--help"], ["logout", "--help"], ["status", "-h"]]) {
      const help = await run(args);
      expect(help.code).toBe(0);
      expect(help.stdout).toContain("usage: imennyk");
    }
    expect(predok.requests).toEqual([]);
  });

  it("exits with 2 on wrong arguments", async () => {
    for (const args of [
      [],
      ["login", "--bogus"],
      ["fly"],
      ["status", "extra"],
      ["logout", "--mcp", "x"],
    ]) {
      expect((await run(args)).code).toBe(2);
    }
    expect(json((await run(["login", "--bogus", "--json"])).stdout)).toMatchObject({
      error: "usage",
    });
  });

  it("never lets a token out: not to the output, not to the working folder", async () => {
    const outputs: string[] = [];
    const keep = (r: Run) => {
      outputs.push(r.stdout, r.stderr);
      return r;
    };
    expect(keep(await run(["login", "--no-browser", "--json"], { browse: true })).code).toBe(0);
    keep(await run(["status", "--json"]));
    keep(await run(["status"]));
    keep(await run(["login", "--no-browser"], { browse: true }));
    predok.refuseCode = true;
    expect(keep(await run(["login", "--no-browser", "--json"], { browse: true })).code).toBe(1);
    predok.refuseCode = false;
    keep(await run(["logout", "--json"]));

    const files = [...filesUnder(workspace), ...filesUnder(config)].map((path) =>
      readFileSync(path, "utf8"),
    );
    const secrets = [...predok.secrets];
    expect(secrets.length).toBeGreaterThan(4);
    for (const secret of secrets) {
      for (const text of [...outputs, ...files]) expect(text).not.toContain(secret);
    }
    expect(filesUnder(workspace)).toEqual([]);
  });
});
