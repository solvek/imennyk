// The command `markup` run in the test process: a case by folder and by workspace key, the stand-in
// network instead of blla, sharp for the fictional page, --help and --json, refusals and skips.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { createBllaSegmenter } from "../../src/markup/blla.ts";
import { type MarkupIo, runMarkup } from "../../src/markup/command.ts";
import { MissingRuntime, sharpCodec } from "../../src/markup/node.ts";
import { createWorkspace } from "../../src/workspace/fs.ts";
import { FINGERPRINT, fakeNet, fakePage } from "./fixtures.ts";

const SLOW = { timeout: 30_000 };
const AT = "2026-11-30T10:00:00.000Z";

async function pagePng(): Promise<Buffer> {
  const page = fakePage();
  return sharp(page.data, { raw: { width: page.width, height: page.height, channels: 3 } })
    .png()
    .toBuffer();
}

/** A case folder with a bank of two scans: p1 has a raw file, p2 has none. */
async function caseFolder(dir: string, raw = join(dir, "raw")): Promise<Buffer> {
  mkdirSync(raw, { recursive: true });
  const png = await pagePng();
  writeFileSync(join(raw, "p1.png"), png);
  writeFileSync(join(raw, "notes.txt"), "not a scan");
  const db = openCaseDb(join(dir, "bank.sqlite"));
  db.prepare(
    "insert into scan (name, url, width, height) values ('p1', 'raw:p1.png', 600, 800)",
  ).run();
  db.prepare(
    "insert into scan (name, url, width, height) values ('p2', 'raw:p2.jpg', 600, 800)",
  ).run();
  db.close();
  return png;
}

interface Run {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

function harness(
  cwd: string,
  overrides: Partial<MarkupIo> = {},
): { run: (...argv: string[]) => Promise<Run>; calls: { count: number } } {
  const calls = { count: 0 };
  const model = join(cwd, "blla.onnx");
  writeFileSync(model, "stand-in weights");
  const run = async (...argv: string[]): Promise<Run> => {
    let out = "";
    let err = "";
    const code = await runMarkup(argv, {
      cwd,
      home: cwd,
      env: { IMENNYK_BLLA_MODEL: model },
      stdout: (t) => (out += t),
      stderr: (t) => (err += t),
      now: () => AT,
      openSegmenter: (_model, _runtime, options) =>
        Promise.resolve({
          segmenter: createBllaSegmenter(fakeNet(calls), FINGERPRINT, {
            inputHeight: 300,
            ...options,
          }),
          close: () => Promise.resolve(),
        }),
      openCodec: sharpCodec,
      bundledModel: join(cwd, "bundled.onnx"),
      ...overrides,
    });
    return { code, out, err };
  };
  return { run, calls };
}

const outcome = z.object({
  bank: z.string(),
  scans: z.array(
    z.object({
      scan: z.string(),
      status: z.string(),
      reason: z.string().optional(),
      version: z.number().optional(),
      segments: z.number().optional(),
      message: z.string().optional(),
    }),
  ),
});

describe("markup command", () => {
  it("prints its help without loading a model", async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    const opened: string[] = [];
    const { run } = harness(dir, {
      openSegmenter: (m) => (opened.push(m), Promise.reject(new Error("no"))),
    });
    for (const argv of [["--help"], ["run", "--help"], ["crop", "--help"], ["lines", "--help"]]) {
      const r = await run(...argv);
      expect(r.code).toBe(0);
      expect(r.out).toMatch(/^usage: markup/u);
    }
    expect(opened).toEqual([]);
    expect((await run()).code).toBe(2);
    expect((await run("draw")).code).toBe(2);
    expect((await run("crop", "x")).code).toBe(2);
  });

  it(
    "marks up the scans of a case folder, skipping a scan without a file and then the marked one",
    SLOW,
    async () => {
      const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
      const png = await caseFolder(dir);
      const { run, calls } = harness(dir);
      const first = await run("run", ".", "--json");
      expect(first.err).toBe("");
      expect(first.code).toBe(0);
      expect(outcome.parse(JSON.parse(first.out)).scans).toEqual([
        { scan: "p1", status: "written", version: 1, segments: 3 },
        { scan: "p2", status: "skipped", reason: "no-file" },
      ]);
      const db = openCaseDb(join(dir, "bank.sqlite"));
      const layout = selectRows(
        db,
        z.object({ origin: z.string(), tool: z.string(), created_at: z.string() }),
        "select origin, tool, created_at from layout",
      );
      const md5 = selectRows(
        db,
        z.object({ md5: z.string().nullable() }),
        "select md5 from scan where name = 'p1'",
      )[0]?.md5;
      db.close();
      expect(layout).toEqual([
        { origin: "model", tool: "imennyk-blla 1.1 sha256:c0ffee00c0ff h300", created_at: AT },
      ]);
      expect(md5).toBe(createHash("md5").update(png).digest("hex"));

      const second = await run("run", ".");
      expect(second.code).toBe(0);
      expect(second.out).toBe(
        "p1: skipped, already marked up by this tool (layout v1)\np2: skipped, no raw file\n",
      );
      expect(calls.count).toBe(1);
    },
  );

  it("marks up without equalization under its own tool name", SLOW, async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    await caseFolder(dir);
    const { run } = harness(dir);
    expect((await run("run", ".", "p1")).out).toBe("p1: layout v1, 3 lines\n");
    const off = await run("run", ".", "p1", "--no-equalize");
    expect(off.err).toBe("");
    expect(off.out).toBe("p1: layout v2, 3 lines\n");
    expect((await run("run", ".", "p1", "--no-equalize")).out).toBe(
      "p1: skipped, already marked up by this tool (layout v2)\n",
    );
    const db = openCaseDb(join(dir, "bank.sqlite"));
    const tools = selectRows(
      db,
      z.object({ version: z.number(), tool: z.string() }),
      "select version, tool from layout order by version",
    );
    db.close();
    expect(tools).toEqual([
      { version: 1, tool: "imennyk-blla 1.1 sha256:c0ffee00c0ff h300" },
      { version: 2, tool: "imennyk-blla 1.1 sha256:c0ffee00c0ff h300 noeq" },
    ]);
    expect((await run("run", "--help")).out).toMatch(/--no-equalize/u);
  });

  it("works with the key of a case of the workspace", SLOW, async () => {
    const root = mkdtempSync(join(tmpdir(), "imennyk-markup-ws-"));
    createWorkspace(root, { credit: "Вигадана Особа" }, root);
    const key = "ДАЖО-1-2-3";
    mkdirSync(join(root, "cases", key), { recursive: true });
    await caseFolder(join(root, "cases", key), join(root, "raw", key));
    const { run } = harness(root);
    const r = await run("run", key, "p1");
    expect(r.err).toBe("");
    expect(r.out).toBe("p1: layout v1, 3 lines\n");
  });

  it("cuts a segment out of its scan", SLOW, async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    await caseFolder(dir);
    const { run } = harness(dir);
    expect((await run("run", ".")).code).toBe(0);
    const r = await run("crop", ".", "2", "line.jpg", "--json");
    expect(r.code).toBe(0);
    const meta = await sharp(join(dir, "line.jpg")).metadata();
    expect(meta.format).toBe("jpeg");
    // The second line of the page is 32 px of ink; its polygon is a little taller and wider.
    expect(meta.height).toBeGreaterThan(32);
    expect(meta.height).toBeLessThan(120);
    expect(meta.width).toBeGreaterThan(400);
    expect((await run("crop", ".", "99", "x.jpg")).code).toBe(1);
    expect((await run("crop", ".", "abc", "x.jpg")).code).toBe(2);
  });

  it("lists the lines of the model of a scan for a reading", SLOW, async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    await caseFolder(dir);
    const { run } = harness(dir);
    const before = await run("lines", ".", "p1");
    expect(before.code).toBe(1);
    expect(before.err).toMatch(/run `markup run \. p1` first/u);
    expect((await run("run", ".")).code).toBe(0);
    const text = await run("lines", ".", "p1");
    expect(text.code).toBe(0);
    expect(text.out.trim().split("\n")).toHaveLength(3);
    const json = await run("lines", ".", "p1", "--json");
    const lines = z
      .array(
        z.object({
          id: z.number(),
          ord: z.number(),
          x: z.number(),
          y: z.number(),
          w: z.number(),
          h: z.number(),
        }),
      )
      .parse(JSON.parse(json.out));
    expect(lines.map((l) => l.ord)).toEqual([1, 2, 3]);
    // The fake page has its lines at 200, 400 and 600 px, 32 px of ink each.
    for (const [i, line] of lines.entries()) {
      expect(line.y).toBeLessThanOrEqual(200 * (i + 1));
      expect(line.y + line.h).toBeGreaterThanOrEqual(200 * (i + 1) + 32);
    }
    expect((await run("lines", ".")).code).toBe(2);
  });

  it("explains where the model was looked for when it is missing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    await caseFolder(dir);
    const { run } = harness(dir);
    const r = await run("run", ".", "--model", "missing.onnx");
    expect(r.code).toBe(1);
    expect(r.err).toContain(join(dir, "missing.onnx"));
    expect(r.err).toContain("docs/markup.md");
  });

  it("takes the model of the skill when neither the flag nor the environment names one", async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    await caseFolder(dir);
    const opened: string[] = [];
    const { run } = harness(dir, {
      env: {},
      openSegmenter: (m) => (opened.push(m), Promise.reject(new Error("stop here"))),
    });
    expect((await run("run", ".")).err).toContain(join(dir, "bundled.onnx"));
    writeFileSync(join(dir, "bundled.onnx"), "stand-in weights");
    await run("run", ".");
    expect(opened).toEqual([join(dir, "bundled.onnx")]);
  });

  it("stops with the install command when the heavy packages are missing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    await caseFolder(dir);
    const { run } = harness(dir, {
      openCodec: (runtime) =>
        Promise.reject(
          new MissingRuntime(`install into ${runtime}: npm install --prefix ${runtime} sharp`),
        ),
    });
    const r = await run("run", ".", "--runtime", "rt");
    expect(r.code).toBe(1);
    expect(r.err).toContain(`npm install --prefix ${join(dir, "rt")}`);
  });

  it("names a scan whose file is not the size the bank has, and goes on", SLOW, async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    await caseFolder(dir);
    const db = openCaseDb(join(dir, "bank.sqlite"));
    db.prepare("update scan set width = 601 where name = 'p1'").run();
    db.close();
    const { run } = harness(dir);
    const r = await run("run", ".");
    expect(r.code).toBe(1);
    expect(r.out).toContain("p1: failed: scan p1: the image is 600×800, the bank has 601×800");
    expect(r.out).toContain("p2: skipped, no raw file");
  });

  it("refuses scans the bank does not have and a folder without a bank", async () => {
    const dir = mkdtempSync(join(tmpdir(), "imennyk-markup-"));
    await caseFolder(dir);
    const { run } = harness(dir);
    expect((await run("run", ".", "p9")).code).toBe(2);
    const empty = mkdtempSync(join(tmpdir(), "imennyk-markup-empty-"));
    const r = await run("run", empty, "--json");
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out)).toMatchObject({ error: "failed" });
  });
});
