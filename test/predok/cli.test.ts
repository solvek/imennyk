// The commands of the CLI against the fake Predok, run in the test process: output, environment,
// home, workspace and clock are passed in. Starting the built script as a process is checked once,
// in test/skill/skill.test.ts.
import {
  existsSync,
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
import { runImennyk } from "../../src/predok/command.ts";
import { startLoopback } from "../../src/predok/loopback.ts";
import { findWorkspaceRoot } from "../../src/workspace/locate.ts";
import { loadWorkspace } from "../../src/workspace/fs.ts";
import { fakeBrowser, type FakePredok, startFakePredok } from "./fake-predok.ts";
import { counterBytes, T0 } from "./helpers.ts";

interface Run {
  code: number;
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

/**
 * Runs one command line. With `browse`, a fake browser opens the authorization address once the
 * command prints it (as a person does after --no-browser) or once the command asks to open it.
 */
async function run(
  args: string[],
  options: { browse?: boolean; envMcp?: string } = {},
): Promise<Run> {
  let stdout = "";
  let stderr = "";
  const browsing: Promise<void>[] = [];
  let browsed = false;
  const browse = (url: string): void => {
    if (options.browse !== true || browsed) return;
    browsed = true;
    browsing.push(fakeBrowser(url));
  };
  const code = await runImennyk(args, {
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
      const url = /Open in the browser: (\S+)/.exec(stderr)?.[1];
      if (url !== undefined && args.includes("--no-browser")) browse(url);
    },
    env: { HOME: home, XDG_CONFIG_HOME: config, IMENNYK_PREDOK_MCP: options.envMcp ?? predok.mcp },
    home,
    cwd: workspace,
    interactive: false,
    ask: () => Promise.reject(new Error("no terminal in this test")),
    workspace: (explicit) => {
      const root = findWorkspaceRoot({ start: workspace, env: {}, explicit, exists: existsSync });
      return root === undefined ? undefined : loadWorkspace(root, home);
    },
    workspaceMcp: () => {
      const root = findWorkspaceRoot({ start: workspace, env: {}, exists: existsSync });
      return root === undefined ? undefined : loadWorkspace(root, home).config.predok?.mcp;
    },
    fetch: (input, init) => fetch(input, init),
    startLoopback,
    openBrowser: browse,
    randomBytes: counterBytes(),
    now: () => T0,
  });
  await Promise.all(browsing);
  return { code, stdout, stderr };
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
    // This fake server has no revocation address, so the grant is not revoked and the person is told.
    expect(json(logout.stdout)).toEqual({
      logged_out: true,
      removed: true,
      revoked: false,
      revoke_failed: "Predok has no revocation address",
      credentials,
    });
    expect(logout.stderr).toContain("until the refresh token expires");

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

  it("prints human text without --json, opening the browser itself", async () => {
    const login = await run(["login"], { browse: true });
    expect(login.code).toBe(0);
    expect(login.stdout).toContain("Logged in");
    expect((await run(["status"])).stdout).toContain(`Logged in to ${predok.mcp}`);
  });

  it("exits with 1 and an error object when the person refuses", async () => {
    predok.authorizeMode = "deny";
    const login = await run(["login", "--no-browser", "--json"], { browse: true });
    expect(login.code).toBe(1);
    expect(
      z.object({ error: z.literal("failed"), message: z.string() }).parse(json(login.stdout))
        .message,
    ).toContain("access not granted");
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
