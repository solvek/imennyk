// The list of commands: every ability of Imennyk is a command of a command line with --help and
// --json, and the skill names every command it ships and no command that does not exist. The
// command lines run in the test process; the top-level help of each one is the list of its commands.
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runDownload } from "../../src/familysearch/download/command.ts";
import { runMemory } from "../../src/familysearch/download/pace.ts";
import { runTree } from "../../src/familysearch/tree/command.ts";
import { runIndexing } from "../../src/indexing/command.ts";
import { runMarkup } from "../../src/markup/command.ts";
import { runReadBatch } from "../../src/read/batch-command.ts";
import { parseGortachArgs } from "../../src/gortach/command.ts";
import { runExport } from "../../src/export/command.ts";
import { runImennyk } from "../../src/predok/command.ts";
import { runSearch } from "../../src/search/command.ts";
import { runWorkspace } from "../../src/workspace/command.ts";

const ROOT = join(import.meta.dirname, "../..");
const SKILL = join(ROOT, "skills/imennyk");

interface Run {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

interface Cli {
  /** The name of the script in skills/imennyk/scripts/ (without .mjs), if it goes with the skill. */
  readonly script: string | undefined;
  readonly name: string;
  readonly run: (argv: string[]) => Promise<Run>;
  /** Commands that print no result for --json to wrap, with the reason. */
  readonly noJson: Readonly<Record<string, string>>;
}

function machine(): { cwd: string; env: Record<string, string>; home: string } {
  const home = mkdtempSync(join(tmpdir(), "imennyk-commands-"));
  return { cwd: home, env: {}, home };
}

function capture(): { out: string[]; err: string[] } {
  return { out: [], err: [] };
}

function finish(code: number, c: ReturnType<typeof capture>): Run {
  return { code, stdout: c.out.join(""), stderr: c.err.join("") };
}

const CLIS: readonly Cli[] = [
  {
    name: "indexing",
    script: "indexing",
    noJson: { dump: "the text dump of a bank is the output itself" },
    run: (argv) => {
      const c = capture();
      const code = runIndexing(argv, {
        ...machine(),
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
        now: () => "2026-12-01T00:00:00.000Z",
        procedureSha: () => undefined,
      });
      return Promise.resolve(finish(code, c));
    },
  },
  {
    name: "workspace",
    script: "workspace",
    noJson: {},
    run: (argv) => {
      const c = capture();
      const code = runWorkspace(argv, {
        ...machine(),
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
      });
      return Promise.resolve(finish(code, c));
    },
  },
  {
    name: "search",
    script: "search",
    noJson: {},
    run: (argv) => {
      const c = capture();
      const code = runSearch(argv, {
        ...machine(),
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
        now: () => 0,
      });
      return Promise.resolve(finish(code, c));
    },
  },
  {
    name: "markup",
    script: "markup",
    noJson: {},
    run: async (argv) => {
      const c = capture();
      const code = await runMarkup(argv, {
        ...machine(),
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
        now: () => "2026-12-01T00:00:00.000Z",
        openSegmenter: () => Promise.reject(new Error("not for help")),
        openCodec: () => Promise.reject(new Error("not for help")),
        bundledModel: "blla.onnx",
      });
      return finish(code, c);
    },
  },
  {
    name: "read-batch",
    script: "read-batch",
    noJson: {},
    run: async (argv) => {
      const c = capture();
      const code = await runReadBatch(argv, {
        ...machine(),
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
        openScans: () => Promise.reject(new Error("not for help")),
        recipe: "",
      });
      return finish(code, c);
    },
  },
  {
    name: "imennyk",
    script: "imennyk",
    noJson: {},
    run: async (argv) => {
      const c = capture();
      const m = machine();
      const code = await runImennyk(argv, {
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
        env: m.env,
        home: m.home,
        cwd: m.cwd,
        workspaceMcp: () => undefined,
        workspace: () => undefined,
        fetch: () => Promise.reject(new Error("no network in the test")),
        startLoopback: () => Promise.reject(new Error("no loopback in the test")),
        openBrowser: () => undefined,
        randomBytes: (size) => new Uint8Array(size),
        now: () => new Date("2026-12-01T00:00:00Z"),
        interactive: false,
        ask: () => Promise.reject(new Error("no terminal in the test")),
      });
      return finish(code, c);
    },
  },
  {
    name: "export",
    script: "export",
    noJson: {},
    run: (argv) => {
      const c = capture();
      const code = runExport(argv, {
        ...machine(),
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
      });
      return Promise.resolve(finish(code, c));
    },
  },
  {
    name: "familysearch-tree",
    script: "familysearch-tree",
    noJson: {},
    run: async (argv) => {
      const c = capture();
      const code = await runTree(argv, {
        ...machine(),
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
        now: () => new Date("2026-12-01T00:00:00Z"),
      });
      return finish(code, c);
    },
  },
  {
    name: "familysearch-download",
    script: "familysearch-download",
    noJson: {},
    run: async (argv) => {
      const c = capture();
      const code = await runDownload(argv, {
        cwd: machine().cwd,
        stdout: (t) => c.out.push(t),
        stderr: (t) => c.err.push(t),
        now: () => new Date("2026-12-01T00:00:00Z"),
        clock: { now: () => 0, sleep: () => Promise.resolve(), random: () => 0 },
        openGroup: () => Promise.reject(new Error("not for help")),
        openFolder: () => ({ has: () => false, save: () => undefined }),
        openPace: () => runMemory(),
      });
      return finish(code, c);
    },
  },
];

/** The commands that no function of the test process can run: a server or a reader that works for hours. */
const SCRIPT_CLIS: readonly {
  readonly name: string;
  readonly script: string | undefined;
  readonly file: string;
  /** Why it has no --json: it prints no result, it works until it is stopped. */
  readonly noJson: string;
}[] = [
  {
    name: "gortach",
    script: "gortach",
    file: "src/gortach/cli.ts",
    noJson: "a server that works until it is stopped; it prints its address and nothing else",
  },
  {
    name: "read",
    script: undefined,
    file: "src/read/cli.ts",
    noJson: "a reader that works for hours and prints a line per scan; the result is the bank",
  },
];

/** The commands a top-level help lists: a lowercase word at the start of a line after two spaces. */
function listedCommands(help: string): string[][] {
  const found: string[][] = [];
  for (const line of help.split("\n")) {
    if (line.trim() === "") break; // the list of commands ends at the first blank line
    // The word ends the line, or is followed by an argument (`<`, `[`, `-`) or by a column gap.
    const match = /^ {2}([a-z][a-z-]*)(?: ([a-z][a-z-]*))?(?= {2,}| ?$| [<[-])/.exec(line);
    if (match?.[1] === undefined) continue;
    // `dictionary pull`, `dictionary list`, `recheck prepare` and `recheck accept` are commands
    // of their own; elsewhere the second word is an argument.
    const path =
      (match[1] === "dictionary" || match[1] === "recheck") && match[2] !== undefined
        ? [match[1], match[2]]
        : [match[1]];
    found.push(path);
  }
  return found;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function skillText(): string {
  const files = [
    join(SKILL, "SKILL.md"),
    ...walk(join(SKILL, "references")).filter((f) => f.endsWith(".md")),
  ];
  return files.map((f) => readFileSync(f, "utf8")).join("\n");
}

/** Every command of every command line, from its own top-level help. */
async function inventory(): Promise<{ cli: Cli; command: string[] }[]> {
  const all: { cli: Cli; command: string[] }[] = [];
  for (const cli of CLIS) {
    const top = await cli.run(["--help"]);
    expect(top.code, `${cli.name} --help`).toBe(0);
    for (const command of listedCommands(top.stdout)) all.push({ cli, command });
  }
  return all;
}

describe("commands of the command lines", () => {
  it("find the commands in the top-level help of each command line", async () => {
    const commands = (await inventory()).map((c) => `${c.cli.name} ${c.command.join(" ")}`);
    expect(commands.toSorted()).toEqual(
      [
        "indexing operator",
        "indexing init",
        "indexing scans",
        "indexing run-start",
        "indexing ingest",
        "indexing hints",
        "indexing source",
        "indexing source-add",
        "indexing run-report",
        "indexing households",
        "indexing compact",
        "indexing derive-names",
        "indexing merge",
        "indexing dump",
        "workspace init",
        "workspace show",
        "workspace case",
        "workspace key",
        "search build",
        "search status",
        "search find",
        "search remove",
        "markup run",
        "markup lines",
        "markup crop",
        "read-batch prepare",
        "read-batch accept",
        "read-batch recheck prepare",
        "read-batch recheck accept",
        "imennyk login",
        "imennyk logout",
        "imennyk status",
        "imennyk pack",
        "imennyk submit",
        "imennyk units",
        "imennyk dictionary pull",
        "imennyk dictionary list",
        "export glx",
        "export sheet",
        "familysearch-tree fetch",
        "familysearch-tree ingest",
        "familysearch-download download",
      ].toSorted(),
    );
  });

  it("answer --help, each one", async () => {
    for (const { cli, command } of await inventory()) {
      const run = await cli.run([...command, "--help"]);
      const label = `${cli.name} ${command.join(" ")} --help`;
      expect(run.code, label).toBe(0);
      expect(run.stdout, label).toMatch(/usage/i);
      expect(run.stdout, label).toContain(command[command.length - 1] ?? "");
    }
  });

  it("answer --json, unless they print no result", async () => {
    for (const { cli, command } of await inventory()) {
      const name = command.join(" ");
      if (name in cli.noJson) continue;
      const help = (await cli.run([...command, "--help"])).stdout;
      const top = (await cli.run(["--help"])).stdout;
      expect(`${help}\n${top}`, `${cli.name} ${name}: --json`).toContain("--json");
    }
  });

  it("print one JSON object for --json", async () => {
    const key = await CLIS[1]?.run(["key", "ДАЖО", "1/74/406", "--json"]);
    expect(JSON.parse(key?.stdout ?? "")).toBeTypeOf("object");
    const operator = await CLIS[0]?.run(["operator", "--json"]);
    expect(operator?.code).toBe(3);
    expect(JSON.parse(operator?.stdout ?? "")).toMatchObject({ credit: null });
    const status = await CLIS.find((c) => c.name === "imennyk")?.run(["status", "--json"]);
    expect(JSON.parse(status?.stdout ?? "")).toBeTypeOf("object");
  });

  it("refuse a command that does not exist", async () => {
    for (const cli of CLIS) {
      const run = await cli.run(["no-such-command", "x"]);
      expect(run.code, cli.name).not.toBe(0);
    }
  });

  it("keep the command lines that no function runs honest about --help and --json", () => {
    for (const cli of SCRIPT_CLIS) {
      const source = readFileSync(join(ROOT, cli.file), "utf8");
      // The Gortach reads its arguments in a function of its own, so it is asked in the process.
      if (cli.name === "gortach") expect(parseGortachArgs(["--help"]).kind).toBe("help");
      else expect(source, `${cli.name} takes --help`).toMatch(/help: \{ type: "boolean"/);
      expect(cli.noJson.length, `${cli.name}: the reason it has no --json`).toBeGreaterThan(20);
      expect(source, `${cli.name} has no --json`).not.toMatch(/json: \{ type: "boolean"/);
    }
  });
});

describe("commands in the skill", () => {
  it("names every command whose script goes with the skill", async () => {
    const lines = skillText().split("\n");
    const missing: string[] = [];
    const wanted = [
      ...(await inventory()).map((c) => ({ script: c.cli.script, command: c.command })),
      ...SCRIPT_CLIS.map((c) => ({ script: c.script, command: [] as string[] })),
    ];
    for (const { script, command } of wanted) {
      if (script === undefined) continue;
      const word = (w: string): RegExp => new RegExp(`(^|[^\\w-])${w}([^\\w-]|$)`);
      const found = lines.some(
        (line) => line.includes(`${script}.mjs`) && command.every((w) => word(w).test(line)),
      );
      if (!found) missing.push(`${script}.mjs ${command.join(" ")}`.trim());
    }
    expect(missing, "the skill does not name these commands").toEqual([]);
  });

  it("names no script and no command that does not exist", async () => {
    const known = new Map<string, Set<string>>();
    for (const { cli, command } of await inventory()) {
      const set = known.get(cli.name) ?? new Set<string>();
      set.add(command[0] ?? "");
      known.set(cli.name, set);
    }
    for (const c of SCRIPT_CLIS) known.set(c.name, new Set());
    const scriptFiles = new Set(
      readdirSync(join(SKILL, "scripts"))
        .filter((f) => f.endsWith(".mjs") && !f.startsWith("chunk-"))
        .map((f) => f.slice(0, -4)),
    );
    expect([...known.keys()].filter((s) => s !== "read").toSorted()).toEqual(
      [...scriptFiles].toSorted(),
    );
    const wrong: string[] = [];
    for (const match of skillText().matchAll(/scripts\/([a-z-]+)\.mjs((?: [^\s`|)"]+)?)/g)) {
      const script = match[1] ?? "";
      const commands = known.get(script);
      if (commands === undefined) {
        wrong.push(`${script}.mjs`);
        continue;
      }
      const next = (match[2] ?? "").trim();
      // A placeholder, an option or nothing: no command named. `<a|b>` lists commands.
      if (next === "" || /^[-[]/.test(next)) continue;
      const names = /^<[^>]*\|[^>]*>$/.test(next) ? next.slice(1, -1).split("|") : [next];
      for (const name of names) {
        if (name.startsWith("<") || commands.size === 0) continue;
        if (!commands.has(name)) wrong.push(`${script}.mjs ${name}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("what the skill says about Predok", () => {
  it("has no word «бали» and no number of units or of the limits of the server", () => {
    const text = skillText().replace(/```[\s\S]*?```/g, "");
    expect(text).not.toMatch(/(^|[^а-яіїєґ])бал(и|ів|ам|ами|ах|а|у)?([^а-яіїєґ]|$)/i);
    // «20 юнітів», «юнітів: 20», «не більше 20 нових пар»: a number next to units or limits.
    expect(text).not.toMatch(/\d\s*юніт/i);
    expect(text).not.toMatch(/юніт\S*\s*[:=]\s*\d/i);
    expect(text).not.toMatch(/\d+\s+нових\s+пар/i);
    // The same in English, since the skill is English (AGENTS.md, «English for models»).
    // «бали» is points in the sense of a score; "points to" stays a plain verb.
    expect(text).not.toMatch(/\d\s*points?\b|\bpoints?\s*[:=]\s*\d|\bscores?\b/i);
    expect(text).not.toMatch(/\d\s*units?\b/i);
    expect(text).not.toMatch(/\bunits?\s*[:=]\s*\d/i);
    expect(text).not.toMatch(/\d+\s+new\s+pairs/i);
  });

  it("has a part about the work without Predok, linked from SKILL.md", () => {
    expect(readFileSync(join(SKILL, "SKILL.md"), "utf8")).toContain("references/offline.md");
    const offline = readFileSync(join(SKILL, "references/offline.md"), "utf8");
    expect(offline).toMatch(/^# Working without Predok/);
    expect(offline).toContain("without any dictionary snapshot");
  });
});
