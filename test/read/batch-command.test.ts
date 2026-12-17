// The command `read-batch` in the test process: prepare with a stand-in cutter and with sharp,
// accept from a results file into a folder of compact files, usage errors and exit codes.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { startRun } from "../../src/indexing/run.ts";
import { type ReadBatchIo, parseRanges, runReadBatch } from "../../src/read/batch-command.ts";
import { type ScanOpener, sharpOpener } from "../../src/read/batch-node.ts";
import { cropPlan } from "../../src/read/confession-batch.ts";

const SLOW = { timeout: 30_000 };

/** A case folder with scans s1 and s2 (raw files) and s3 (none), 1200 × 900. */
function caseFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), "read-batch-"));
  mkdirSync(join(dir, "raw"));
  writeFileSync(join(dir, "raw", "s1.jpg"), "stand-in s1");
  writeFileSync(join(dir, "raw", "s2.jpg"), "stand-in s2");
  const db = openCaseDb(join(dir, "bank.sqlite"));
  for (const name of ["s1", "s2", "s3"]) {
    db.prepare("insert into scan (name, url, width, height) values (?, 'u', 1200, 900)").run(name);
  }
  db.close();
  return dir;
}

const standIn: ScanOpener = (bytes) =>
  Promise.resolve({
    width: new TextDecoder().decode(bytes).includes("s2") ? 1000 : 1200,
    height: 900,
    cut: (crops) => Promise.resolve(crops.map((crop) => ({ crop, bytes: new Uint8Array([1, 2]) }))),
  });

function harness(cwd: string, open: ScanOpener = standIn) {
  return async (...argv: string[]) => {
    let out = "";
    let err = "";
    const io: ReadBatchIo = {
      cwd,
      home: cwd,
      env: {},
      stdout: (t) => (out += t),
      stderr: (t) => (err += t),
      openScans: () => Promise.resolve(open),
      recipe: "# Сповідні відомості\nрецепт",
    };
    const code = await runReadBatch(argv, io);
    return { code, out, err };
  };
}

describe("read-batch prepare", () => {
  it("writes one request per scan and skips a scan without a file or of another size", async () => {
    const dir = caseFolder();
    writeFileSync(join(dir, "notes.md"), "правила справи");
    writeFileSync(join(dir, "surnames.txt"), "# прізвища\nСидоренко\n");
    const run = harness(dir);
    const { code, out } = await run(
      "prepare",
      dir,
      "--range",
      "s1-s3",
      "--out",
      "requests.jsonl",
      "--year",
      "1912",
      "--cols",
      "L:100-500,R:700-1100",
      "--notes",
      "notes.md",
      "--surnames",
      "surnames.txt",
      "--json",
    );
    expect(code).toBe(0);
    const summary = z
      .object({
        requests: z.number(),
        model: z.string(),
        effort: z.string(),
        skipped: z.array(z.object({ scan: z.string(), reason: z.string() })),
      })
      .parse(JSON.parse(out));
    expect(summary).toMatchObject({ requests: 1, model: "claude-opus-5-5", effort: "medium" });
    expect(summary.skipped.map((s) => s.scan)).toEqual(["s2", "s3"]);
    expect(summary.skipped[0]?.reason).toMatch(/1000×900, the bank has 1200×900/u);
    const lines = readFileSync(join(dir, "requests.jsonl"), "utf8").trim().split("\n");
    expect(lines).toHaveLength(1);
    const request = z
      .object({
        custom_id: z.string(),
        params: z.object({
          model: z.string(),
          system: z.array(z.object({ text: z.string() })),
          messages: z.array(z.object({ content: z.array(z.object({ type: z.string() })) })),
        }),
      })
      .strict()
      .parse(JSON.parse(lines[0] ?? ""));
    expect(request.custom_id).toBe("s_s1");
    expect(request.params.system[0]?.text).toContain("правила справи");
    expect(request.params.system[0]?.text).toContain("Сидоренко");
    const crops = cropPlan(
      { width: 1200, height: 900 },
      { cols: { L: [100, 500], R: [700, 1100] }, stripZoom: 0.6, columnZoom: 1.75, lines: [] },
    );
    expect(
      request.params.messages[0]?.content.filter((block) => block.type === "image"),
    ).toHaveLength(crops.length);
  });

  it("refuses wrong arguments with exit code 2", async () => {
    const dir = caseFolder();
    const run = harness(dir);
    expect((await run("prepare", dir, "s1")).code).toBe(2);
    expect((await run("prepare", dir, "--out", "x.jsonl")).code).toBe(2);
    expect((await run("prepare", dir, "s9", "--out", "x.jsonl")).code).toBe(2);
    expect((await run("prepare", dir, "s1", "--out", "x", "--effort", "huge")).code).toBe(2);
    expect((await run("accept", dir, "1", "r.jsonl")).code).toBe(2);
    expect(() => parseRanges("L:5-1", "--cols")).toThrow(/ends before it begins/u);
    expect((await run("--help")).out).toContain("prepare <case> [scan…]");
  });

  it("cuts the crops with sharp: JPEGs of the planned size with the margins", SLOW, async () => {
    const png = await sharp({
      create: { width: 1200, height: 900, channels: 3, background: { r: 220, g: 210, b: 190 } },
    })
      .png()
      .toBuffer();
    const open = await sharpOpener(join(tmpdir(), "no-runtime"), 80);
    const scan = await open(new Uint8Array(png));
    expect([scan.width, scan.height]).toEqual([1200, 900]);
    const crops = cropPlan(scan, {
      stripZoom: 0.6,
      columnZoom: 1.75,
      lines: [{ id: 5, ord: 1, x: 100, y: 200, w: 400, h: 60 }],
    }).slice(0, 7);
    const images = await scan.cut(crops);
    for (const { crop, bytes } of images) {
      const meta = await sharp(bytes).metadata();
      expect(meta.format).toBe("jpeg");
      expect([meta.width, meta.height]).toEqual([crop.outW + crop.left + crop.right, crop.outH]);
    }
  });
});

describe("read-batch accept", () => {
  it("writes the files into the folder and the scans into the run", async () => {
    const dir = caseFolder();
    const db = openCaseDb(join(dir, "bank.sqlite"));
    const runId = startRun(db, { startedAt: "2026-12-03T10:00:00Z", model: "m" });
    db.close();
    const text = "scan s1\nyear 1912\ncols L 100 500\npage L\n300;H;m;Иванъ;;Сидоренко;44;1\n";
    const result = {
      custom_id: "s_s1",
      result: {
        type: "succeeded",
        message: {
          model: "claude-opus-5-5",
          stop_reason: "end_turn",
          content: [{ type: "text", text }],
          usage: { input_tokens: 10, output_tokens: 5 },
        },
      },
    };
    writeFileSync(
      join(dir, "results.jsonl"),
      `${JSON.stringify(result)}\n${JSON.stringify({ custom_id: "s_s2", result: { type: "expired" } })}\n`,
    );
    const run = harness(dir);
    const { code, out } = await run("accept", dir, String(runId), "results.jsonl", "--dir", "r");
    expect(code).toBe(1);
    expect(out).toContain("s1\tsucceeded\tfile written\tingested");
    expect(out).toContain("s2\texpired\tfile none\twaiting");
    expect(out).toContain("ingested 1, already 0, failed 0, waiting 1");
    expect(readFileSync(join(dir, "r", "s1.txt"), "utf8")).toBe(text);
    const check = openCaseDb(join(dir, "bank.sqlite"));
    expect(selectRows(check, z.object({ given: z.string() }), "select given from person")).toEqual([
      { given: "Иванъ" },
    ]);
    check.close();
  });
});

describe("read-batch accept --files-only and recheck", () => {
  const text = `scan s1
year 1912
cols L 100 500
page L
300;H;m;Иванъ;Петровъ;Вигадюкъ;44;1
= Иванъ Петровъ Вигадюкъ
400;W;f;Марія;Иванова;;40;1
= Жена его Марія Иванова
`;
  const succeeded = (customId: string, answer: string): string =>
    JSON.stringify({
      custom_id: customId,
      result: {
        type: "succeeded",
        message: {
          model: "claude-opus-5-5",
          stop_reason: "end_turn",
          content: [{ type: "text", text: answer }],
          usage: { input_tokens: 10, output_tokens: 5 },
        },
      },
    });

  it("writes the files only, reads the flagged rows again and then writes the run", async () => {
    const dir = caseFolder();
    const db = openCaseDb(join(dir, "bank.sqlite"));
    const runId = startRun(db, { startedAt: "2026-12-03T10:00:00Z", model: "m" });
    db.close();
    writeFileSync(join(dir, "results.jsonl"), `${succeeded("s_s1", text)}\n`);
    writeFileSync(join(dir, "surnames.txt"), "Вигаданюкъ|150\n");
    writeFileSync(join(dir, "given.txt"), "Иванъ|male|400\nМарія||700\n");
    writeFileSync(join(dir, "patronymic.txt"), "Петровъ|male|300\nИванова||400\n");
    const run = harness(dir);
    const files = await run(
      "accept",
      dir,
      String(runId),
      "results.jsonl",
      "--dir",
      "r",
      "--files-only",
    );
    expect(files.code).toBe(0);
    expect(files.out).toContain("s1\tsucceeded\tfile written\theld");
    const count = (): number => {
      const check = openCaseDb(join(dir, "bank.sqlite"));
      const n = selectRows(
        check,
        z.object({ n: z.number() }),
        "select count(*) as n from person",
      )[0]?.n;
      check.close();
      return n ?? -1;
    };
    expect(count()).toBe(0);

    const prepared = await run(
      "recheck",
      "prepare",
      dir,
      "--dir",
      "r",
      "--out",
      "recheck.jsonl",
      "--surnames",
      "surnames.txt",
      "--given",
      "given.txt",
      "--patronymic",
      "patronymic.txt",
      "--json",
    );
    expect(prepared.code).toBe(0);
    const summary = z
      .object({ flagged: z.number(), requests: z.number(), effort: z.string() })
      .parse(JSON.parse(prepared.out));
    expect(summary).toMatchObject({ flagged: 1, requests: 1, effort: "high" });
    const request = z
      .object({ custom_id: z.string() })
      .parse(JSON.parse(readFileSync(join(dir, "recheck.jsonl"), "utf8").trim()));
    expect(request.custom_id).toBe("s_s1-r1");

    writeFileSync(
      join(dir, "recheck-results.jsonl"),
      `${succeeded("s_s1-r1", "r1;Иванъ;Петровъ;Вигаданюкъ;44\n= Иванъ Петровъ Вигаданюкъ")}\n`,
    );
    const accepted = await run("recheck", "accept", "recheck-results.jsonl", "--dir", "r");
    expect(accepted.code).toBe(0);
    expect(accepted.out).toContain("changed 1");
    expect(readFileSync(join(dir, "r", "s1.txt"), "utf8")).toContain(
      "300;H;m;Иванъ;Петровъ;Вигаданюкъ;44;1\n= Иванъ Петровъ Вигаданюкъ\n",
    );
    expect(readFileSync(join(dir, "r", "pass1", "s1.txt"), "utf8")).toBe(text);
    expect(readFileSync(join(dir, "r", "recheck-report.tsv"), "utf8")).toContain(
      "surname: «Вигадюкъ» → «Вигаданюкъ»",
    );

    const written = await run("accept", dir, String(runId), "results.jsonl", "--dir", "r");
    expect(written.code).toBe(0);
    expect(written.out).toContain("s1\tsucceeded\tfile kept\tingested");
    const check = openCaseDb(join(dir, "bank.sqlite"));
    expect(
      selectRows(
        check,
        z.object({ surname: z.string().nullable() }),
        "select surname from person order by id",
      ),
      // The wife has no surname in the row: hers is derived from the corrected one of her husband.
    ).toEqual([{ surname: "Вигаданюкъ" }, { surname: "Вигаданюкъ" }]);
    check.close();
  });

  it("refuses recheck without a folder or a sub-command", async () => {
    const dir = caseFolder();
    const run = harness(dir);
    expect((await run("recheck", "prepare", dir, "--out", "x")).code).toBe(2);
    expect((await run("recheck", "check", "--dir", "r")).code).toBe(2);
    expect((await run("recheck", "accept", "--dir", "r")).code).toBe(2);
    expect((await run("recheck", "--help")).out).toContain("recheck prepare <case>");
  });
});
