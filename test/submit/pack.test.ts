import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Accept } from "../../src/submit/check.ts";
import { packBank, type PackInput } from "../../src/submit/pack.ts";
import { readPackage } from "../../src/submit/package.ts";
import { readZip } from "../../src/submit/zip.ts";
import { makeBank, sql, tempDir } from "./fixtures.ts";

const NOW = new Date("2026-11-30T12:00:00.123Z");
const ACCEPT: Accept = { bankVersions: [18, 19], maxBytes: 104857600, minSample: 50, maxWer: 5 };

function pack(bank: string, overrides: Partial<PackInput> = {}): ReturnType<typeof packBank> {
  return packBank({
    bankPath: bank,
    scratchDir: tempDir(),
    accept: ACCEPT,
    allowWeakSample: false,
    now: NOW,
    tool: { name: "imennyk", version: "0.0.0" },
    credit: "[Олена Вигадана](mailto:olena@example.org)",
    ...overrides,
  });
}

function bankIn(options: Parameters<typeof makeBank>[1] = {}): string {
  return makeBank(join(tempDir(), "case.sqlite"), options);
}

function problems(result: ReturnType<typeof packBank>): string[] {
  return result.ok ? [] : result.problems.map((p) => p.code);
}

describe("pack", () => {
  it("builds the package of the contract and reads it back", () => {
    const result = pack(bankIn());
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    const files = readZip(result.zip, { maxFileBytes: 1e9 });
    expect(files.map((f) => f.name).toSorted()).toEqual(["case.sqlite", "manifest.json"]);
    const bank = files.find((f) => f.name === "case.sqlite")?.data ?? new Uint8Array();
    expect(result.manifest).toEqual({
      format: "imennyk-submission",
      format_version: 1,
      created_at: "2026-11-30T12:00:00Z",
      tool: { name: "imennyk", version: "0.0.0" },
      bank: {
        file: "case.sqlite",
        user_version: 19,
        size: bank.length,
        sha256: createHash("sha256").update(bank).digest("hex"),
      },
      case: { repository: "ВОА", callno: "1-77-1234", title: "Сповідний розпис с. Вигадане, 1850" },
      contributor: { credit: "[Олена Вигадана](mailto:olena@example.org)" },
      counts: { scans: 1, persons: 2, events: 1, ties: 1 },
      run: { id: 1, model: "test-model", wer: 4, sample_size: 50, sample_errors: 2 },
    });
    expect(readPackage(result.zip).manifest).toEqual(result.manifest);
    expect(result.unverified).toEqual([]);
  });

  it("makes a clean snapshot and leaves the bank as it was, even an older version", () => {
    const path = bankIn({ version: 18 });
    const before = readFileSync(path);
    const result = pack(path, { accept: { ...ACCEPT, bankVersions: [18] } });
    expect(result.ok).toBe(true);
    expect(readFileSync(path)).toEqual(before);
    if (!result.ok) return;
    expect(result.manifest.bank.user_version).toBe(18);
    const bank = readZip(result.zip, { maxFileBytes: 1e9 }).find((f) => f.name === "case.sqlite");
    const copy = join(tempDir(), "copy.sqlite");
    writeFileSync(copy, bank?.data ?? new Uint8Array());
    const db = new DatabaseSync(copy, { readOnly: true });
    try {
      expect(db.prepare("pragma user_version").get()).toMatchObject({ user_version: 18 });
      expect(db.prepare("pragma journal_mode").get()).toMatchObject({ journal_mode: "delete" });
      expect(db.prepare("pragma freelist_count").get()).toMatchObject({ freelist_count: 0 });
    } finally {
      db.close();
    }
  });

  it("does not pack a bank of a version the server does not take, and says why", () => {
    const result = pack(bankIn({ version: 19 }), { accept: { ...ACCEPT, bankVersions: [18] } });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]?.code).toBe("version");
    expect(result.problems[0]?.message).toContain("версій 18");
    expect(result.problems[0]?.message).toContain("не знижує");
    // The flag for a weak sample is not a way round.
    expect(
      problems(
        pack(bankIn({ version: 19 }), {
          accept: { ...ACCEPT, bankVersions: [18] },
          allowWeakSample: true,
        }),
      ),
    ).toEqual(["version"]);
  });

  it("refuses a sample worse than the threshold unless the flag is given", () => {
    for (const options of [{ wer: 7 }, { sampleSize: 10 }]) {
      const path = bankIn(options);
      expect(problems(pack(path))).toEqual(["quality"]);
      const allowed = pack(path, { allowWeakSample: true });
      expect(allowed.ok).toBe(true);
      if (allowed.ok) expect(allowed.warnings.map((w) => w.code)).toEqual(["quality"]);
    }
    expect(pack(bankIn({ wer: 5 })).ok).toBe(true);
    expect(pack(bankIn({ sampleSize: 50 })).ok).toBe(true);
  });

  it("does not pack a run that is not measured, flag or not", () => {
    const path = bankIn({ wer: null, sampleSize: null, sampleErrors: null });
    expect(problems(pack(path))).toEqual(["quality"]);
    expect(problems(pack(path, { allowWeakSample: true }))).toEqual(["quality"]);
  });

  it("refuses an object outside the list of the version", () => {
    const table = bankIn();
    sql(table, "create table extra (x)");
    expect(problems(pack(table))).toEqual(["schema"]);
    const trigger = bankIn();
    sql(trigger, "create trigger sneaky after insert on person begin select 1; end");
    expect(problems(pack(trigger))).toEqual(["schema"]);
    const view = bankIn();
    sql(view, "create view seen as select * from person");
    expect(problems(pack(view))).toEqual(["schema"]);
    const missing = bankIn();
    sql(missing, "drop index person_event");
    expect(problems(pack(missing))).toEqual(["schema"]);
  });

  it("refuses what the contract lists under «what a bank must hold»", () => {
    const orphan = bankIn();
    sql(orphan, "update person set event_id = null where id = 2");
    expect(problems(pack(orphan))).toEqual(["content"]);
    expect(pack(orphan, { allowWeakSample: true }).ok).toBe(false);

    for (const url of ["file:///home/me/0001.jpg", "/home/me/0001.jpg", "0001.jpg"]) {
      expect(problems(pack(bankIn({ url })))).toEqual(["content"]);
    }
    const tree = bankIn();
    sql(tree, "insert into meta (key, value) values ('kind', 'familysearch-tree')");
    expect(problems(pack(tree))).toEqual(["content"]);

    const noRun = bankIn();
    sql(noRun, "delete from run");
    expect(problems(pack(noRun))).toContain("content");

    const noSource = bankIn();
    sql(noSource, "update scan set source_id = null; delete from source");
    expect(problems(pack(noSource))).toContain("content");
  });

  it("does not look at scans nothing was read from", () => {
    const path = bankIn();
    sql(
      path,
      "insert into scan (id, name, url, width, height) values (2, '0002', 'file:///x', 10, 10)",
    );
    expect(pack(path).ok).toBe(true);
  });

  it("without the numbers of the server checks the rest and names what it did not check", () => {
    const offline = pack(bankIn(), { accept: undefined });
    expect(offline.ok).toBe(true);
    expect(offline.unverified.join("\n")).toContain("версія банки");
    expect(offline.unverified.join("\n")).toContain("поріг вибірки");
    // The rest is still checked.
    expect(problems(pack(bankIn({ url: "file:///x" }), { accept: undefined }))).toEqual([
      "content",
    ]);

    const noThresholds = pack(bankIn({ wer: 40 }), {
      accept: { bankVersions: [19], maxBytes: 1e9 },
    });
    expect(noThresholds.ok).toBe(true);
    expect(noThresholds.unverified.join("\n")).toContain("поріг вибірки");
  });

  it("does not pack more than the server takes", () => {
    const result = pack(bankIn(), { accept: { ...ACCEPT, maxBytes: 1000 } });
    expect(problems(result)).toEqual(["format"]);
  });

  it("is deterministic: the same bank and moment give the same package", () => {
    const path = bankIn();
    const a = pack(path);
    const b = pack(path);
    if (!a.ok || !b.ok) throw new Error("not packed");
    expect(a.zip).toEqual(b.zip);
  });

  it("leaves nothing in the scratch folder and never opens the bank for writing", () => {
    const scratch = tempDir();
    const path = bankIn();
    expect(pack(path, { scratchDir: scratch }).ok).toBe(true);
    expect(readdirSync(scratch)).toEqual([]);
    expect(readdirSync(join(path, ".."))).toEqual(["case.sqlite"]);
  });
});
