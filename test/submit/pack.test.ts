import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Accept } from "../../src/submit/check.ts";
import { packBank, type PackInput } from "../../src/submit/pack.ts";
import { readPackage } from "../../src/submit/package.ts";
import { readZip } from "../../src/submit/zip.ts";
import { VERSION } from "../../src/version.ts";
import { makeBank, sql, tempDir } from "./fixtures.ts";

const NOW = new Date("2026-11-30T12:00:00.123Z");
const ACCEPT: Accept = {
  bankVersions: [18, 19, 20, 21],
  maxBytes: 104857600,
  minSample: 50,
  maxWer: 5,
};

function pack(bank: string, overrides: Partial<PackInput> = {}): ReturnType<typeof packBank> {
  return packBank({
    bankPath: bank,
    scratchDir: tempDir(),
    accept: ACCEPT,
    allowWeakSample: false,
    now: NOW,
    tool: { name: "imennyk", version: VERSION },
    credit: "[Олена Вигадана](mailto:olena@example.org)",
    ...overrides,
  });
}

function bankIn(options: Parameters<typeof makeBank>[1] = {}): string {
  return makeBank(join(tempDir(), "bank.sqlite"), options);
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
      tool: { name: "imennyk", version: VERSION },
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

  it("leaves the marks «checked» and «corrected by a human» out of the package and in the bank", () => {
    const path = bankIn({ version: 21 });
    const bank = new DatabaseSync(path);
    bank.exec(
      "insert into verification (kind, entity_id, checked_at) values ('person', 1, '2026-11-30T10:00:00Z')",
    );
    bank.exec(
      "insert into correction (kind, entity_id, corrected_at) values ('person', 1, '2026-11-30T10:00:00Z')",
    );
    bank.close();
    const before = readFileSync(path);
    const result = pack(path);
    if (!result.ok) throw new Error(JSON.stringify(result.problems));
    expect(readFileSync(path)).toEqual(before);
    const data = readZip(result.zip, { maxFileBytes: 1e9 }).find(
      (f) => f.name === "case.sqlite",
    )?.data;
    if (data === undefined) throw new Error("no bank in the package");
    const file = join(tempDir(), "packed.sqlite");
    writeFileSync(file, data);
    const packed = new DatabaseSync(file, { readOnly: true });
    try {
      expect(packed.prepare("select count(*) as n from verification").get()).toEqual({ n: 0 });
      expect(packed.prepare("select count(*) as n from correction").get()).toEqual({ n: 0 });
      expect(packed.prepare("select count(*) as n from person").get()).toEqual({ n: 2 });
      expect(packed.prepare("pragma user_version").get()).toEqual({ user_version: 21 });
    } finally {
      packed.close();
    }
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
    expect(result.problems[0]?.message).toContain("version 18");
    expect(result.problems[0]?.message).toContain("does not downgrade");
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
    for (const options of [
      { wer: 8, sampleErrors: 4 },
      { wer: 0, sampleErrors: 0, sampleSize: 10 },
    ]) {
      const path = bankIn(options);
      expect(problems(pack(path))).toEqual(["quality"]);
      const allowed = pack(path, { allowWeakSample: true });
      expect(allowed.ok).toBe(true);
      if (allowed.ok) expect(allowed.warnings.map((w) => w.code)).toEqual(["quality"]);
    }
    // Exactly on the thresholds is still accepted: 3 errors of 60 are 5 %.
    expect(pack(bankIn({ wer: 5, sampleSize: 60, sampleErrors: 3 })).ok).toBe(true);
    expect(pack(bankIn({ sampleSize: 50 })).ok).toBe(true);
  });

  it("does not pack a run that is not measured, flag or not", () => {
    const path = bankIn({ wer: null, sampleSize: null, sampleErrors: null });
    expect(problems(pack(path))).toEqual(["quality"]);
    expect(problems(pack(path, { allowWeakSample: true }))).toEqual(["quality"]);
  });

  it("measures all the runs that left data, as the server does", () => {
    const early = (extra: string): string => {
      const path = bankIn();
      sql(
        path,
        `insert into run (id, started_at, model, wer, sample_size, sample_errors)
           values (2, '2026-11-30T10:00:00Z', 'later-model', 4, 50, 2);
         update run set started_at = '2026-11-29T09:00:00Z' where id = 1;
         ${extra}`,
      );
      return path;
    };
    // The earlier run left data and was not measured.
    const unmeasured = early(
      "update run set wer = null, sample_size = null, sample_errors = null where id = 1; " +
        "insert into event (id, run_id, scan_id, type) values (2, 2, 1, 'baptism');",
    );
    expect(problems(pack(unmeasured))).toEqual(["quality"]);
    expect(problems(pack(unmeasured, { allowWeakSample: true }))).toEqual(["quality"]);

    // Two runs of 30 places are 60 together: enough for a minimum of 50.
    const together = early(
      "update run set sample_size = 30, sample_errors = 1, wer = 3.3 where id in (1, 2); " +
        "insert into event (id, run_id, scan_id, type) values (2, 2, 1, 'baptism');",
    );
    const packed = pack(together);
    expect(packed.ok).toBe(true);
    if (packed.ok) expect(packed.manifest.run).toMatchObject({ id: 2, sample_size: 30 });
    // One run of 30 places is not.
    const alone = bankIn({ sampleSize: 30, sampleErrors: 1, wer: 3.3 });
    expect(problems(pack(alone))).toEqual(["quality"]);

    // A run that left nothing does not count, measured or not.
    const nothing = early(
      "insert into run (id, started_at, model) values (3, '2026-11-28T09:00:00Z', 'idle');",
    );
    expect(pack(nothing).ok).toBe(true);
    // The share of errors must follow from the sample, and the sums are what meets the threshold.
    expect(problems(pack(bankIn({ wer: 1, sampleErrors: 2 })))).toEqual(["quality"]);
    const sums = early(
      "update run set wer = 10, sample_size = 30, sample_errors = 3 where id = 2; " +
        "insert into event (id, run_id, scan_id, type) values (2, 2, 1, 'baptism');",
    );
    // 2 of 50 and 3 of 30 make 5 of 80: 6.3%, above 5.
    expect(problems(pack(sums))).toEqual(["quality"]);
    expect(pack(sums, { allowWeakSample: true }).ok).toBe(true);
  });

  it("describes the last run that left data and skips a run that left nothing", () => {
    const path = bankIn();
    sql(
      path,
      `update run set started_at = '2026-11-29T09:00:00Z' where id = 1;
       insert into run (id, started_at, model) values (2, '2026-11-30T10:00:00Z', 'idle');`,
    );
    const result = pack(path);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.manifest.run).toMatchObject({ id: 1, sample_size: 50 });
    expect(result.sample).toEqual({ size: 50, errors: 2, percent: 4 });
    // No run left data: the bank is refused as before.
    sql(path, "delete from person; delete from tie; delete from event");
    expect(problems(pack(path))).toContain("content");
  });

  it("refuses a bank bigger than the server unpacks", () => {
    const result = pack(bankIn(), { accept: { ...ACCEPT, maxUnpackedBytes: 1000 } });
    expect(problems(result)).toEqual(["format"]);
    expect(pack(bankIn(), { accept: { ...ACCEPT, maxUnpackedBytes: 536870912 } }).ok).toBe(true);
  });

  it("refuses scan addresses that are not public, as the server does", () => {
    for (const url of [
      "http://scans/0001.jpg",
      "https://archive.local/0001.jpg",
      "https://x.test/0001.jpg",
      "https://192.168.1.5/0001.jpg",
      "http://10.0.0.1/a.jpg",
      "https://user:secret@example.org/0001.jpg",
    ]) {
      expect(problems(pack(bankIn({ url }))), url).toEqual(["content"]);
    }
    expect(pack(bankIn({ url: "http://93.184.216.34/0001.jpg" })).ok).toBe(true);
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
    expect(offline.unverified.join("\n")).toContain("bank version");
    expect(offline.unverified.join("\n")).toContain("sample threshold");
    // The rest is still checked.
    expect(problems(pack(bankIn({ url: "file:///x" }), { accept: undefined }))).toEqual([
      "content",
    ]);

    const noThresholds = pack(bankIn({ wer: 40, sampleErrors: 20 }), {
      accept: { bankVersions: [19], maxBytes: 1e9 },
    });
    expect(noThresholds.ok).toBe(true);
    expect(noThresholds.unverified.join("\n")).toContain("sample threshold");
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
    expect(readdirSync(join(path, ".."))).toEqual(["bank.sqlite"]);
  });
});

describe("the version of Imennyk", () => {
  it("is the same in package.json and in the plugin, and the package carries it", () => {
    const read = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));
    const root = join(import.meta.dirname, "../..");
    const pkg = read(join(root, "package.json"));
    const plugin = read(join(root, ".claude-plugin/plugin.json"));
    expect(pkg).toMatchObject({ version: VERSION });
    expect(plugin).toMatchObject({ version: VERSION });
  });
});
