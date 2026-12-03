// The results of a batch into a run: files of the answers, the scans written in order with the
// check of `indexing compact`, the scans that stop the writing, the tokens and the cost.
import type { MessageBatchIndividualResponse } from "@anthropic-ai/sdk/resources/messages/batches";
import type { Message } from "@anthropic-ai/sdk/resources/messages/messages";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { startRun } from "../../src/indexing/run.ts";
import { type CompactStore, acceptBatch, answerFile } from "../../src/read/batch-accept.ts";
import { customIdOf } from "../../src/read/confession-batch.ts";
import { batchCost } from "../../src/read/prices.ts";

function bank() {
  const db = openCaseDb(":memory:");
  for (const name of ["s1", "s2", "s3"]) {
    db.prepare("insert into scan (name, url, width, height) values (?, 'u', 2000, 2000)").run(name);
  }
  const run = startRun(db, {
    startedAt: "2026-12-03T10:00:00Z",
    model: "anthropic:claude-opus-5-5",
  });
  return { db, run };
}

function memoryStore(files: Record<string, string> = {}) {
  const failed: Record<string, string> = {};
  const store: CompactStore = {
    read: (scan) => files[scan],
    write: (scan, text) => {
      files[scan] = text;
    },
    writeFailed: (scan, text) => {
      failed[scan] = text;
    },
  };
  return { store, files, failed };
}

const USAGE = {
  input_tokens: 40_000,
  output_tokens: 8_000,
  cache_creation_input_tokens: 10_000,
  cache_read_input_tokens: 20_000,
  cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 10_000 },
  inference_geo: null,
  output_tokens_details: null,
  server_tool_use: null,
  service_tier: "batch" as const,
  speed: null,
};

function message(text: string, stop: Message["stop_reason"] = "end_turn"): Message {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [
      { type: "thinking", thinking: "", signature: "sig" },
      { type: "text", text, citations: null },
    ],
    stop_reason: stop,
    stop_sequence: null,
    stop_details: null,
    container: null,
    diagnostics: null,
    usage: USAGE,
  };
}

function line(scan: string, result: MessageBatchIndividualResponse["result"]): string {
  const response: MessageBatchIndividualResponse = { custom_id: customIdOf(scan), result };
  return JSON.stringify(response);
}

const ok = (scan: string, text: string): string =>
  line(scan, { type: "succeeded", message: message(text) });

const S1 = `scan s1
year 1912
place Тестове settlement
cols L 100 900
page L
1000;H;m;Иванъ;Петровъ;Сидоренко;44;1
= Иванъ Петровъ Сидоренко
1100;W;f;Марія;;;40;1
printed 1 1
`;
const S2 = `scan s2
year 1912
place -
cols L 100 900
page L
cont -
300;S;m;Ѳеодоръ;;;3
printed 2 1
`;
const S3 = `scan s3
year 1912
place -
cols L 100 900
page L
400;H;m;Яковъ;;Коваль;50
printed 3 1
`;

const persons = (db: ReturnType<typeof openCaseDb>) =>
  selectRows(db, z.object({ given: z.string() }), "select given from person order by id").map(
    (p) => p.given,
  );

describe("acceptBatch", () => {
  it("writes the files and the scans in the order of the bank, whatever the order of the results", () => {
    const { db, run } = bank();
    const { store, files } = memoryStore();
    const report = acceptBatch(
      db,
      run,
      [ok("s3", S3), ok("s1", `\`\`\`\n${S1}\`\`\``), ok("s2", S2)].join("\n"),
      store,
    );
    expect(report.scans.map((s) => [s.scan, s.result, s.file, s.ingest])).toEqual([
      ["s1", "succeeded", "written", "ingested"],
      ["s2", "succeeded", "written", "ingested"],
      ["s3", "succeeded", "written", "ingested"],
    ]);
    expect(files.s1).toBe(S1);
    expect(persons(db)).toEqual(["Иванъ", "Марія", "Ѳеодоръ", "Яковъ"]);
    expect(report.usage).toEqual({
      input: 120_000,
      output: 24_000,
      cacheRead: 60_000,
      cacheWrite5m: 0,
      cacheWrite1h: 30_000,
    });
    // Opus 5.5 at half price: 2 in, 10 out, 0.1 cache read, 4 an hour of cache write per million.
    expect(report.cost).toBeCloseTo(0.24 + 0.24 + 0.006 + 0.12, 6);
    expect(report.models).toEqual(["claude-opus-5-5"]);
  });

  it("with filesOnly writes the files and holds the run back, then writes it on the next accept", () => {
    const { db, run } = bank();
    const { store, files } = memoryStore();
    const results = [ok("s1", S1), ok("s2", S2)].join("\n");
    const held = acceptBatch(db, run, results, store, { filesOnly: true });
    expect(held.scans.map((s) => [s.scan, s.file, s.ingest])).toEqual([
      ["s1", "written", "held"],
      ["s2", "written", "held"],
    ]);
    expect(files.s2).toBe(S2);
    expect(persons(db)).toEqual([]);
    const fixed = S1.replace("Сидоренко;44", "Сидорукъ;44");
    files.s1 = fixed;
    const written = acceptBatch(db, run, results, store);
    expect(written.scans.map((s) => [s.file, s.ingest])).toEqual([
      ["kept", "ingested"],
      ["kept", "ingested"],
    ]);
    expect(files.s1).toBe(fixed);
    expect(persons(db)).toEqual(["Иванъ", "Марія", "Ѳеодоръ"]);
  });

  it("stops at a scan without a file and lets the ones after it wait, then continues", () => {
    const { db, run } = bank();
    const { store, files } = memoryStore();
    const results = [
      ok("s1", S1),
      line("s2", {
        type: "errored",
        error: {
          type: "error",
          error: { type: "overloaded_error", message: "Overloaded" },
          request_id: null,
        },
      }),
      ok("s3", S3),
    ].join("\n");
    const first = acceptBatch(db, run, results, store);
    expect(first.scans.map((s) => [s.scan, s.result, s.ingest])).toEqual([
      ["s1", "succeeded", "ingested"],
      ["s2", "errored", "waiting"],
      ["s3", "succeeded", "waiting"],
    ]);
    expect(first.scans[1]?.message).toBe("overloaded_error: Overloaded");
    expect(first.scans[2]?.error).toBe("waits for scan «s2»");
    expect(files.s3).toBe(S3);
    // A person reads s2 and writes its file; the same results file is accepted again.
    files.s2 = S2;
    const second = acceptBatch(db, run, results, store);
    expect(second.scans.map((s) => [s.scan, s.file, s.ingest])).toEqual([
      ["s1", "kept", "already"],
      ["s2", "kept", "ingested"],
      ["s3", "kept", "ingested"],
    ]);
    expect(persons(db)).toEqual(["Иванъ", "Марія", "Ѳеодоръ", "Яковъ"]);
  });

  it("refuses a file whose counters disagree, and keeps a fixed file on the next run", () => {
    const { db, run } = bank();
    const { store, files } = memoryStore();
    const results = [ok("s1", S1), ok("s2", S2.replace("printed 2 1", "printed 5 1"))].join("\n");
    const first = acceptBatch(db, run, results, store);
    expect(first.scans[1]?.ingest).toBe("failed");
    expect(first.scans[1]?.error).toMatch(/printed counters 5\/1 but the rows give 2\/1/u);
    files.s2 = S2;
    expect(acceptBatch(db, run, results, store).scans[1]?.ingest).toBe("ingested");
    // --overwrite puts the answer back over the fixed file.
    acceptBatch(db, run, results, store, { overwrite: true });
    expect(files.s2).toContain("printed 5 1");
  });

  it("reports refused, cut-off, expired and unknown results", () => {
    const { db, run } = bank();
    const { store, failed } = memoryStore();
    const report = acceptBatch(
      db,
      run,
      [
        line("s1", { type: "succeeded", message: message("", "refusal") }),
        line("s2", { type: "succeeded", message: message("scan s2\nyear", "max_tokens") }),
        line("s3", { type: "expired" }),
        JSON.stringify({ custom_id: "s_99", result: { type: "canceled" } }),
      ].join("\n"),
      store,
    );
    expect(report.scans.map((s) => [s.scan, s.result, s.file, s.ingest])).toEqual([
      ["s1", "refused", "none", "waiting"],
      ["s2", "cut-off", "none", "waiting"],
      ["s3", "expired", "none", "waiting"],
    ]);
    expect(failed.s2).toBe("scan s2\nyear");
    expect(report.unknown).toEqual(["s_99"]);
  });

  it("refuses a file that names another scan, and a scan before one already written", () => {
    const { db, run } = bank();
    const { store, files } = memoryStore({ s1: S1.replace("scan s1", "scan s3") });
    const report = acceptBatch(db, run, line("s1", { type: "expired" }), store);
    expect(report.scans[0]?.error).toBe("the compact file names scan «s3», not «s1»");
    files.s1 = S1;
    acceptBatch(db, run, [ok("s1", S1), ok("s2", S2)].join("\n"), store);
    files.s3 = S3;
    acceptBatch(db, run, ok("s3", S3), store);
    // s2 again from another run's results is already there.
    expect(acceptBatch(db, run, ok("s2", S2), store).scans[0]?.ingest).toBe("already");
  });

  it("refuses a scan that comes before one the run has already written", () => {
    const { db, run } = bank();
    const { store } = memoryStore({ s3: S3.replace("printed 3 1", "printed 2 1") });
    acceptBatch(db, run, ok("s1", S1), store);
    expect(acceptBatch(db, run, line("s3", { type: "expired" }), store).scans[0]?.ingest).toBe(
      "ingested",
    );
    const report = acceptBatch(db, run, ok("s2", S2), store);
    expect(report.scans[0]?.ingest).toBe("failed");
    expect(report.scans[0]?.error).toMatch(/would break the order/u);
  });

  it("refuses a results file that is not one", () => {
    const { db, run } = bank();
    expect(() => acceptBatch(db, run, "{}", memoryStore().store)).toThrow(/results line 1/u);
  });
});

describe("answerFile", () => {
  it("takes off the fences and sets the name of the scan", () => {
    expect(answerFile("```text\nscan 7\nyear 1912\n```", "435")).toBe("scan 435\nyear 1912\n");
    expect(answerFile("year 1912", "435")).toBe("scan 435\nyear 1912\n");
  });
});

describe("batchCost", () => {
  it("has no cost for a model without a price", () => {
    expect(
      batchCost("claude-unknown", {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite5m: 0,
        cacheWrite1h: 0,
      }),
    ).toBeUndefined();
  });
});
