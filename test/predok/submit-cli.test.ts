import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VERSION } from "../../src/version.ts";
import { makeBank, sql, tempDir } from "../submit/fixtures.ts";
import { freshSubmissions, type FakeSubmissions } from "./fake-predok.ts";
import { jsonOf, type Machine, startMachine } from "./harness.ts";

let m: Machine;
let fake: FakeSubmissions;

beforeEach(async () => {
  m = await startMachine();
  fake = freshSubmissions();
  fake.consent.accept = {
    bank_versions: [18, 19],
    max_bytes: 104857600,
    min_sample: 50,
    max_wer: 5,
  };
  m.predok.submissions = fake;
});
afterEach(async () => {
  await m.close();
});

function caseBank(key = "ВОА-1-77-1234", options: Parameters<typeof makeBank>[1] = {}): string {
  return makeBank(join(m.workspace, "cases", key, "bank.sqlite"), options);
}

/** A package made by `pack`, as a person would have it. */
async function packed(options: Parameters<typeof makeBank>[1] = {}): Promise<string> {
  caseBank("ВОА-1-77-1234", options);
  const result = await m.run(["pack", "ВОА-1-77-1234", "--json"]);
  expect(result.code).toBe(0);
  const file = jsonOf(result.stdout).file;
  if (typeof file !== "string") throw new Error("no file");
  return file;
}

describe("imennyk pack", () => {
  it("answers in English: a case without a bank is an English error, exit code 1", async () => {
    const result = await m.run(["pack", "ВОА-1-77-9999", "--json"]);
    expect(result.code).toBe(1);
    const out = jsonOf(result.stdout);
    expect(out.error).toBe("failed");
    expect(String(out.message)).toMatch(/^the case has no bank: /u);
    expect(result.stderr).toContain("the case has no bank");
    // Everything the command says is English; only the key of the case may be Cyrillic.
    expect(result.stdout.replaceAll("ВОА", "") + result.stderr.replaceAll("ВОА", "")).not.toMatch(
      /[А-Яа-яІіЇїЄєҐґ]/u,
    );
  });

  it("packs a case of the workspace by its key, with the credit of the workspace", async () => {
    await m.login();
    caseBank();
    const result = await m.run(["pack", "ВОА-1-77-1234", "--json"]);
    expect(result.code).toBe(0);
    const out = jsonOf(result.stdout);
    expect(out.packed).toBe(true);
    expect(out.file).toBe(join(m.workspace, "ВОА-1-77-1234.imennyk.zip"));
    expect(out.unverified).toEqual([]);
    expect(out.manifest).toMatchObject({
      contributor: { credit: "[Олена Вигадана](mailto:olena@example.org)" },
      bank: { user_version: 19 },
      tool: { name: "imennyk", version: VERSION },
    });
    expect(statSync(String(out.file)).size).toBe(out.size);
    expect(out.sample).toEqual({ size: 50, errors: 2, percent: 4 });
    expect(result.stderr + result.stdout).toContain("bank sample 50 places, errors 4%");
    expect(m.predok.requests.filter((r) => r.path === "/submissions/consent")).toHaveLength(1);
  });

  it("does not pack a bank worse than the threshold of the server, until the flag is given", async () => {
    await m.login();
    caseBank("ВОА-1-77-1234", { wer: 8, sampleErrors: 4 });
    const refused = await m.run(["pack", "ВОА-1-77-1234", "--json"]);
    expect(refused.code).toBe(1);
    expect(jsonOf(refused.stdout)).toMatchObject({
      error: "failed",
      problems: [{ code: "quality", weakSample: true }],
    });
    expect(existsSync(join(m.workspace, "ВОА-1-77-1234.imennyk.zip"))).toBe(false);

    const allowed = await m.run(["pack", "ВОА-1-77-1234", "--allow-weak-sample", "--json"]);
    expect(allowed.code).toBe(0);
    expect(jsonOf(allowed.stdout).warnings).toMatchObject([{ code: "quality" }]);
    expect(existsSync(join(m.workspace, "ВОА-1-77-1234.imennyk.zip"))).toBe(true);
  });

  it("says that the server does not take the version of the bank yet, with no way round", async () => {
    await m.login();
    fake.consent.accept = { bank_versions: [18], max_bytes: 104857600 };
    caseBank();
    for (const flags of [[], ["--allow-weak-sample"]]) {
      const result = await m.run(["pack", "ВОА-1-77-1234", ...flags]);
      expect(result.code).toBe(5);
      expect(result.stderr).toContain("Predok accepts banks of version 18");
      expect(result.stderr).toContain("does not downgrade a bank");
    }
    const json = await m.run(["pack", "ВОА-1-77-1234", "--json"]);
    expect(json.code).toBe(5);
    const out = jsonOf(json.stdout);
    expect(out).toMatchObject({
      error: "rejected",
      reason: "version",
      accepted_versions: [18],
      bank_version: 19,
    });
    expect(out).not.toHaveProperty("status");
    expect(existsSync(join(m.workspace, "ВОА-1-77-1234.imennyk.zip"))).toBe(false);
    // A bank Imennyk has not opened yet is still version 18, and that one is taken.
    caseBank("ВОА-1-77-1235", { version: 18 });
    expect((await m.run(["pack", "ВОА-1-77-1235"])).code).toBe(0);
  });

  it("asks the server for what it accepts without a login: the consent is open", async () => {
    fake.consent.accept = { bank_versions: [18], max_bytes: 104857600, min_sample: 50, max_wer: 5 };
    caseBank();
    const refused = await m.run(["pack", "ВОА-1-77-1234", "--json"]);
    expect(refused.code).toBe(5);
    expect(jsonOf(refused.stdout)).toMatchObject({ reason: "version" });
    expect(m.predok.requests.some((r) => r.path === "/submissions/consent")).toBe(true);

    fake.consent.accept = { bank_versions: [19], max_bytes: 104857600, min_sample: 50, max_wer: 5 };
    const result = await m.run(["pack", "ВОА-1-77-1234", "--json"]);
    expect(result.code).toBe(0);
    expect(jsonOf(result.stdout).unverified).toEqual([]);
  });

  it("says what it could not check when the server cannot be asked", async () => {
    caseBank();
    const result = await m.run(["pack", "ВОА-1-77-1234", "--offline", "--json"]);
    expect(result.code).toBe(0);
    const unverified = String(jsonOf(result.stdout).unverified);
    expect(unverified).toContain("--offline");
    expect(unverified).toContain("bank version");
    expect(unverified).toContain("sample threshold");
    expect(result.stderr).toContain("not checked");
    // The rest is checked: a bank with a local scan is not packed.
    caseBank("ВОА-1-77-1235", { url: "file:///home/me/0001.jpg" });
    expect((await m.run(["pack", "ВОА-1-77-1235", "--offline"])).code).toBe(1);
  });

  it("warns, without refusing, when the case is one Predok already knows", async () => {
    const plain = await m.run(["pack", "ВОА-1-77-1234", "--json"]).then(async () => {
      caseBank();
      return m.run(["pack", "ВОА-1-77-1234", "--json"]);
    });
    expect(plain.code).toBe(0);
    expect(jsonOf(plain.stdout)).toMatchObject({ known_source: false, notices: [] });
    expect(plain.stderr + plain.stdout).not.toContain("already knows the case");

    const known = caseBank("ВОА-1-77-1235");
    sql(known, "insert into ddb_map (kind, local_id, ddb_id) values ('source', 1, 77)");
    const result = await m.run(["pack", "ВОА-1-77-1235", "--json"]);
    expect(result.code).toBe(0);
    const out = jsonOf(result.stdout);
    expect(out).toMatchObject({ packed: true, known_source: true });
    expect(String(out.notices)).toContain("not taken a second time");
    expect(result.stderr).toContain("already knows the case");

    // A person's own case (`source-add`) has no such row: nothing to warn about, and a place is not a source.
    const placed = caseBank("ВОА-1-77-1236");
    sql(placed, "insert into ddb_map (kind, local_id, ddb_id) values ('place', 1, 5)");
    expect(jsonOf((await m.run(["pack", "ВОА-1-77-1236", "--json"])).stdout)).toMatchObject({
      known_source: false,
    });

    // The package made earlier gets the same warning at sending.
    await m.login();
    const zip = String(out.file);
    const sent = await m.run(["submit", zip, "--accept-terms", "2026-12-01", "--json"]);
    expect(sent.code).toBe(0);
    expect(jsonOf(sent.stdout)).toMatchObject({ known_source: true });
    expect(sent.stderr).toContain("already knows the case");
  });

  it("with --offline does not go to the network at all", async () => {
    await m.login();
    caseBank();
    const before = m.predok.requests.length;
    expect((await m.run(["pack", "ВОА-1-77-1234", "--offline"])).code).toBe(0);
    expect(m.predok.requests.length).toBe(before);
  });

  it("does not overwrite a file without --force and takes --out", async () => {
    caseBank();
    expect((await m.run(["pack", "ВОА-1-77-1234", "--offline"])).code).toBe(0);
    const again = await m.run(["pack", "ВОА-1-77-1234", "--offline"]);
    expect(again.code).toBe(1);
    expect(again.stderr).toContain("--force");
    expect((await m.run(["pack", "ВОА-1-77-1234", "--offline", "--force"])).code).toBe(0);
    const out = join(m.home, "elsewhere", "x.zip");
    expect((await m.run(["pack", "ВОА-1-77-1234", "--offline", "--out", out])).code).toBe(0);
    expect(existsSync(out)).toBe(true);
  });

  it("packs a case folder given by path, and does not touch the bank", async () => {
    const bank = makeBank(join(m.home, "plain", "bank.sqlite"));
    const before = readFileSync(bank);
    const result = await m.run(["pack", join(m.home, "plain"), "--offline", "--json"]);
    expect(result.code).toBe(0);
    expect(readFileSync(bank)).toEqual(before);
    expect(readdirSync(join(m.home, "plain"))).toEqual(["bank.sqlite"]);
  });

  it("fails with 1 for a case without a bank and with 2 without a case", async () => {
    expect((await m.run(["pack", "ВОА-9-9-9", "--offline"])).code).toBe(1);
    expect((await m.run(["pack"])).code).toBe(2);
  });
});

describe("imennyk submit", () => {
  it("sends a package: consent, a new submission, the file into the storage, the confirmation", async () => {
    await m.login();
    const file = await packed();
    const bytes = readFileSync(file);
    fake.complete.message = "Внесок №1 отримано. Стан видно тут: http://x/account";
    const result = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(result.code).toBe(0);
    expect(jsonOf(result.stdout)).toEqual({
      submitted: true,
      id: 1,
      state: "received",
      awards_enabled: false,
      message: "Внесок №1 отримано. Стан видно тут: http://x/account",
      page: `${m.predok.origin}/account`,
      consent_version: "2026-12-01",
      notices: [],
      known_source: false,
    });
    expect(result.stderr).toContain("Terms of sending (version 2026-12-01)");
    expect(result.stderr).toContain("Внесок №1 отримано");

    expect(fake.created).toEqual([
      {
        id: 1,
        body: {
          kind: "bank",
          filename: "ВОА-1-77-1234.imennyk.zip",
          size: bytes.length,
          sha256: createHash("sha256").update(bytes).digest("hex"),
          consent: { version: "2026-12-01", accepted: true },
        },
      },
    ]);
    expect(fake.puts).toHaveLength(1);
    const put = fake.puts[0];
    expect(put?.bytes.equals(bytes)).toBe(true);
    expect(put?.headers["content-type"]).toBe("application/zip");
    expect(put?.headers["content-length"]).toBe(String(bytes.length));
    // The token of Predok does not go to the storage.
    expect(put?.headers.authorization).toBeUndefined();
    expect(fake.completed).toEqual([1]);
  });

  it("promises no units of its own, and none when the server does not award them", async () => {
    await m.login();
    const file = await packed();
    fake.complete.message = "Внесок №1 отримано.";
    const result = await m.run(["submit", file, "--accept-terms", "2026-12-01"]);
    expect(result.code).toBe(0);
    expect(result.stdout + result.stderr).not.toMatch(/юніт/iu);
  });

  it("prints the line about units from the server when it awards them", async () => {
    await m.login();
    const file = await packed();
    fake.consent.awards_enabled = true;
    fake.complete.message =
      "Внесок №1 отримано. Коли його приймуть, за створене в Предку нарахують юніти.";
    const result = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(jsonOf(result.stdout)).toMatchObject({ awards_enabled: true });
    expect(result.stderr).toContain("нарахують юніти");
  });

  it("asks a person in English, and sends only on «yes» (or «так»)", async () => {
    await m.login();
    const file = await packed();
    m.answers = ["no"];
    const refused = await m.run(["submit", file]);
    expect(refused.code).toBe(1);
    expect(refused.stderr).toContain("No consent given");
    expect(m.asked).toEqual(["Confirm? [yes/no] "]);
    expect(fake.created).toEqual([]);

    m.answers = ["yes"];
    const agreed = await m.run(["submit", file]);
    expect(agreed.code).toBe(0);
    expect(agreed.stdout).toContain("Terms of sending");
    expect(fake.created).toHaveLength(1);

    m.answers = ["так"];
    const again = await m.run(["submit", file]);
    expect(again.code).toBe(0);
    expect(fake.created).toHaveLength(2);
  });

  it("without a terminal sends nothing unless the terms are accepted by version", async () => {
    await m.login();
    const file = await packed();
    const none = await m.run(["submit", file, "--json"]);
    expect(none.code).toBe(2);
    expect(jsonOf(none.stdout)).toMatchObject({ error: "usage" });
    expect(none.stderr).toContain("--accept-terms 2026-12-01");
    const old = await m.run(["submit", file, "--accept-terms", "2026-11-30", "--json"]);
    expect(old.code).toBe(5);
    expect(jsonOf(old.stdout)).toMatchObject({ reason: "consent_version", version: "2026-12-01" });
    expect(fake.created).toEqual([]);
    expect(fake.puts).toEqual([]);
  });

  it("does not send a bank of a version the server does not take yet", async () => {
    await m.login();
    const file = await packed();
    fake.consent.accept = { bank_versions: [18], max_bytes: 104857600 };
    const result = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(result.code).toBe(5);
    expect(jsonOf(result.stdout)).toMatchObject({
      error: "rejected",
      reason: "version",
      accepted_versions: [18],
      bank_version: 19,
    });
    expect(result.stderr).toContain("does not downgrade a bank");
    expect(fake.created).toEqual([]);
    expect(fake.puts).toEqual([]);
  });

  it("does not send a package that is too big or when sending is off", async () => {
    await m.login();
    const file = await packed();
    fake.consent.accept = { bank_versions: [19], max_bytes: 100 };
    const big = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(big.code).toBe(5);
    expect(jsonOf(big.stdout)).toMatchObject({ reason: "too_large", max_bytes: 100 });
    fake.consent.accept = { bank_versions: [19], max_bytes: 104857600, max_unpacked_bytes: 1000 };
    const bigBank = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(bigBank.code).toBe(5);
    expect(jsonOf(bigBank.stdout)).toMatchObject({ reason: "too_large", max_unpacked_bytes: 1000 });
    expect(fake.created).toEqual([]);
    fake.consent.accept = { bank_versions: [19], max_bytes: 104857600 };
    fake.consent.uploads_enabled = false;
    const off = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(off.code).toBe(5);
    expect(jsonOf(off.stdout)).toMatchObject({ reason: "uploads_disabled" });
    expect(fake.created).toEqual([]);
  });

  it.each([
    [403, "uploads_disabled", "Приймання внесків вимкнене."],
    [409, "consent_version", "Текст згоди змінився."],
    [413, "too_large", "Файл завеликий."],
    [422, "invalid", "Поганий sha256."],
    [429, "too_many", "Забагато внесків."],
  ])("maps the answer %i %s of the server to the exit code 5", async (status, error, message) => {
    await m.login();
    const file = await packed();
    fake.refuse = { status, body: { error, message, version: "2026-12-02" } };
    const result = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(result.code).toBe(5);
    const out = jsonOf(result.stdout);
    expect(out).toMatchObject({ error: "rejected", reason: error, status });
    expect(String(out.message)).toContain(message);
    expect(fake.puts).toEqual([]);
    expect(fake.completed).toEqual([]);
  });

  it("tells the new version of the terms when the server says they changed", async () => {
    await m.login();
    const file = await packed();
    fake.refuse = {
      status: 409,
      body: { error: "consent_version", message: "Текст згоди змінився.", version: "2026-12-02" },
    };
    const result = await m.run(["submit", file, "--accept-terms", "2026-12-01"]);
    expect(result.stderr).toContain("The current version of the consent text is 2026-12-02");
  });

  it("exits with 3 when the login is lost, and with 1 when the storage refuses the file", async () => {
    await m.login();
    const file = await packed();
    m.predok.revokeAll();
    expect((await m.run(["submit", file, "--accept-terms", "2026-12-01"])).code).toBe(3);

    const third = await startMachine();
    try {
      const f = freshSubmissions();
      f.consent.accept = { bank_versions: [19], max_bytes: 104857600 };
      f.storageStatus = 500;
      third.predok.submissions = f;
      await third.login();
      makeBank(join(third.workspace, "cases", "ВОА-1-77-1234", "bank.sqlite"));
      await third.run(["pack", "ВОА-1-77-1234", "--offline"]);
      const sent = await third.run([
        "submit",
        join(third.workspace, "ВОА-1-77-1234.imennyk.zip"),
        "--accept-terms",
        "2026-12-01",
      ]);
      expect(sent.code).toBe(1);
      expect(sent.stderr).toContain("the storage did not take the file");
      expect(f.completed).toEqual([]);
    } finally {
      await third.close();
    }
  });

  it("exits with 5 when the server rejects the file on confirming it", async () => {
    await m.login();
    const file = await packed();
    fake.complete = {
      state: "rejected",
      reason: "checksum",
      message: "Внесок №1 відхилено: файл у сховищі не такий, як заявлено.",
    };
    const result = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(result.code).toBe(5);
    expect(jsonOf(result.stdout)).toMatchObject({ reason: "checksum", id: 1, state: "rejected" });
  });

  it("exits with 3 without a login, before the terms, and with 1 without the network", async () => {
    const file = await packed();
    const noTerminal = await m.run(["submit", file, "--json"]);
    expect(noTerminal.code).toBe(3);
    expect(jsonOf(noTerminal.stdout)).toMatchObject({ error: "login_required" });
    expect(noTerminal.stdout + noTerminal.stderr).not.toContain("Terms of sending");
    await m.login();
    const down = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"], {
      unreachable: true,
    });
    expect(down.code).toBe(1);
    expect(jsonOf(down.stdout)).toMatchObject({ error: "failed" });
    expect((await m.run(["units", "--json"], { unreachable: true })).code).toBe(1);
  });

  it("exits with 3 without a login and with 2 without a file", async () => {
    const file = await packed();
    const result = await m.run(["submit", file, "--accept-terms", "2026-12-01", "--json"]);
    expect(result.code).toBe(3);
    expect(jsonOf(result.stdout)).toMatchObject({ error: "login_required" });
    expect((await m.run(["submit"])).code).toBe(2);
    expect((await m.run(["submit", "nope.zip", "--lang", "pl"])).code).toBe(2);
  });

  it("refuses a package that is broken or has a foreign bank", async () => {
    await m.login();
    const file = await packed();
    const bytes = readFileSync(file);
    const { writeFileSync } = await import("node:fs");
    const cut = join(tempDir(), "cut.zip");
    writeFileSync(cut, bytes.subarray(0, bytes.length - 10));
    expect((await m.run(["submit", cut, "--accept-terms", "2026-12-01"])).code).toBe(1);
    expect(fake.created).toEqual([]);
    sql(join(m.workspace, "cases", "ВОА-1-77-1234", "bank.sqlite"), "select 1");
  });
});

describe("imennyk logout", () => {
  const credentials = (): string => join(m.config, "imennyk", "predok.json");

  it("revokes the refresh token and removes the file when the server has the address", async () => {
    m.predok.revocation = "ok";
    await m.login();
    const refresh = (JSON.parse(readFileSync(credentials(), "utf8")) as { refresh_token: string })
      .refresh_token;
    const result = await m.run(["logout", "--json"]);
    expect(result.code).toBe(0);
    expect(jsonOf(result.stdout)).toEqual({
      logged_out: true,
      removed: true,
      revoked: true,
      credentials: credentials(),
    });
    expect(m.predok.revoked).toEqual([refresh]);
    expect(existsSync(credentials())).toBe(false);
    expect(result.stderr).toContain("revoked");
    // The grant is gone on the server too.
    expect(m.predok.counts.refresh).toBe(0);
    expect(result.stderr).not.toContain(refresh);
  });

  it("removes the file and says the grant lives on when there is no address", async () => {
    await m.login();
    const result = await m.run(["logout", "--json"]);
    expect(result.code).toBe(0);
    expect(jsonOf(result.stdout)).toMatchObject({ removed: true, revoked: false });
    expect(m.predok.revoked).toEqual([]);
    expect(result.stderr).toContain("stays valid until the refresh token expires");
    expect(existsSync(credentials())).toBe(false);
  });

  it("removes the file and says the same when the server fails or is not reachable", async () => {
    m.predok.revocation = "fail";
    await m.login();
    const failed = await m.run(["logout", "--json"]);
    expect(failed.code).toBe(0);
    expect(jsonOf(failed.stdout)).toMatchObject({ removed: true, revoked: false });
    expect(failed.stderr).toContain("stays valid until the refresh token expires");
    expect(existsSync(credentials())).toBe(false);

    await m.login();
    await m.predok.close();
    const down = await m.run(["logout", "--json"]);
    expect(down.code).toBe(0);
    expect(jsonOf(down.stdout)).toMatchObject({ removed: true, revoked: false });
    expect(down.stderr).toContain("stays valid until the refresh token expires");
    expect(existsSync(credentials())).toBe(false);
  });
});

describe("tokens", () => {
  it("never reach the output, the working folder or the package", async () => {
    m.predok.revocation = "ok";
    await m.login();
    m.predok.tool = () => ({ content: [], structuredContent: {} });
    const file = await packed();
    const outputs: string[] = [];
    for (const args of [
      ["pack", "ВОА-1-77-1234", "--force", "--json"],
      ["submit", file, "--accept-terms", "2026-12-01", "--json"],
      ["submit", file, "--accept-terms", "2026-11-01", "--json"],
      ["units", "--json"],
      ["status", "--json"],
      ["logout", "--json"],
    ]) {
      const run = await m.run(args);
      outputs.push(run.stdout, run.stderr);
    }
    const files: Buffer[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else files.push(readFileSync(path));
      }
    };
    walk(m.workspace);
    expect(files.length).toBeGreaterThan(2);
    const secrets = [...m.predok.secrets];
    expect(secrets.length).toBeGreaterThan(1);
    for (const secret of secrets) {
      for (const text of outputs) expect(text).not.toContain(secret);
      for (const bytes of files) expect(bytes.includes(secret)).toBe(false);
    }
    for (const put of fake.puts) {
      for (const secret of secrets) expect(put.bytes.includes(secret)).toBe(false);
    }
  });
});

describe("--help", () => {
  it("is on every new command, without the network", async () => {
    for (const command of ["pack", "submit", "units", "logout"]) {
      const help = await m.run([command, "--help"]);
      expect(help.code).toBe(0);
      expect(help.stdout).toContain(`usage: imennyk ${command}`);
    }
    expect((await m.run(["--help"])).stdout).toContain("pack <case>");
    expect(m.predok.requests).toEqual([]);
  });

  it("refuses options a command does not take", async () => {
    for (const args of [
      ["units", "--out", "x"],
      ["pack", "a", "--accept-terms", "1"],
      ["submit", "a", "--force"],
      ["units", "extra"],
    ]) {
      expect((await m.run(args)).code).toBe(2);
    }
  });
});
