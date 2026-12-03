import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { freshSubmissions } from "./fake-predok.ts";
import { jsonOf, type Machine, startMachine } from "./harness.ts";

let m: Machine;
beforeEach(async () => {
  m = await startMachine();
  m.predok.submissions = freshSubmissions();
});
afterEach(async () => {
  await m.close();
});

const POINTS = {
  limit: 1000,
  limit_left: 660,
  saved: 1180,
  period_started_at: "2026-11-14T08:12:40Z",
  renews_at: "2026-12-14T08:12:40Z",
  warning: false,
  awards_enabled: false,
  page: "https://example.org/uk/account",
};
const UNITS = {
  points: POINTS,
  days: [
    {
      date: "2026-11-29",
      spent_limit: 40,
      spent_saved: 0,
      available: 1840,
      events: [{ kind: "gift", amount: 100, label: "Подаровано" }],
    },
  ],
  submissions: [
    {
      id: 12,
      kind: "bank",
      state: "accepted",
      sent_at: "2026-11-27T10:00:00Z",
      title: "ВОА 1-77-1234",
      units: 1604,
    },
    {
      id: 13,
      kind: "bank",
      state: "received",
      sent_at: "2026-11-28T10:00:00Z",
      title: "ВОА 1-77-1235",
    },
  ],
};

describe("imennyk units", () => {
  it("prints the text of Predok and the submissions, and gives the three parts with --json", async () => {
    await m.login();
    m.predok.tool = (name) => ({
      content: [{ type: "text", text: "Місячний ліміт: лишилось 660 з 1 000 юнітів." }],
      structuredContent: name === "units" ? UNITS : {},
    });
    const human = await m.run(["units", "--days"]);
    expect(human.code).toBe(0);
    expect(human.stdout).toContain("Місячний ліміт: лишилось 660 з 1 000 юнітів.");
    expect(human.stdout).toContain("Submissions:");
    expect(human.stdout).toContain("#12 bank, accepted, 2026-11-27 ВОА 1-77-1234");
    expect(human.stdout).toContain("units awarded: 1604");
    expect(human.stdout).toContain("#13 bank, received");
    expect(human.stdout).toContain("Day         from limit  from saved  available");
    expect(human.stdout).toContain("2026-11-29");

    const json = await m.run(["units", "--json"]);
    expect(json.code).toBe(0);
    expect(jsonOf(json.stdout)).toEqual(UNITS);
    expect(json.stderr).toContain("Місячний ліміт");
  });

  it("shows why a submission was returned, in words, and keeps the codes in --json", async () => {
    await m.login();
    const returned = {
      id: 14,
      kind: "bank",
      state: "returned",
      sent_at: "2026-11-29T10:00:00Z",
      title: "a.zip",
      reason: "quality",
      reason_text: "Вибірка замала: 30 місць.",
    };
    m.predok.tool = (name) => ({
      content: [{ type: "text", text: "Ліміт." }],
      structuredContent: name === "units" ? { ...UNITS, submissions: [returned] } : {},
    });
    const human = await m.run(["units"]);
    expect(human.stdout).toContain("#14 bank, returned, 2026-11-29 a.zip");
    expect(human.stdout).toContain("    Reason: Вибірка замала: 30 місць.");
    expect(human.stdout).not.toContain("Note:");
    const json = await m.run(["units", "--json"]);
    expect(jsonOf(json.stdout).submissions).toEqual([returned]);
  });

  it("labels the text of an accepted submission as a note, not a reason", async () => {
    await m.login();
    const accepted = {
      id: 16,
      kind: "bank",
      state: "accepted",
      sent_at: "2026-11-30T10:00:00Z",
      title: "b.zip",
      reason_text: "Скани 3, 4 пропущено: їх уже залито.",
    };
    const rejected = {
      id: 17,
      kind: "bank",
      state: "rejected",
      sent_at: "2026-11-30T10:00:00Z",
      title: "b.zip",
      reason: "duplicate",
    };
    m.predok.tool = (name) => ({
      content: [{ type: "text", text: "Ліміт." }],
      structuredContent: name === "units" ? { ...UNITS, submissions: [accepted, rejected] } : {},
    });
    const human = await m.run(["units"]);
    expect(human.stdout).toContain("#16 bank, accepted, 2026-11-30 b.zip");
    expect(human.stdout).toContain("    Note: Скани 3, 4 пропущено: їх уже залито.");
    expect(human.stdout).toContain("#17 bank, rejected, 2026-11-30 b.zip");
    expect(human.stdout).toContain("    Reason: duplicate");
    expect(human.stdout).not.toContain("Reason: Скани");
  });

  it("names a reversed submission with the word the site uses", async () => {
    await m.login();
    const reversed = {
      id: 15,
      kind: "bank",
      state: "reversed",
      sent_at: "2026-11-29T10:00:00Z",
      title: "a.zip",
      reason_text: "Відкликано: скани не з цієї справи.",
    };
    m.predok.tool = (name) => ({
      content: [{ type: "text", text: "Ліміт." }],
      structuredContent: name === "units" ? { ...UNITS, submissions: [reversed] } : {},
    });
    const human = await m.run(["units"]);
    expect(human.stdout).toContain("#15 bank, reversed, 2026-11-29 a.zip");
    // The words a submission was reversed with are its reason, as for a rejected one.
    expect(human.stdout).toContain("    Reason: Відкликано: скани не з цієї справи.");
  });

  it("says nothing about earning units of its own: only what the text of Predok says", async () => {
    await m.login();
    m.predok.tool = () => ({
      content: [{ type: "text", text: "Накопичено: 1 180 юнітів." }],
      structuredContent: UNITS,
    });
    const result = await m.run(["units", "--days"]);
    expect(result.stdout).not.toMatch(/заробити|нарахуван.*за внес/u);
  });

  it("prints the refusal of Predok as it is, with the exit code 4", async () => {
    await m.login();
    const refusal = { reason: "points", tool: "units", cost: 5, retry: false };
    m.predok.tool = () => ({
      content: [{ type: "text", text: "Запит не виконано: бракує юнітів." }],
      structuredContent: { refusal, points: POINTS },
      isError: true,
    });
    const result = await m.run(["units", "--json"]);
    expect(result.code).toBe(4);
    expect(jsonOf(result.stdout)).toEqual({
      error: "points_refused",
      message: "Запит не виконано: бракує юнітів.",
      refusal,
      points: POINTS,
    });
    expect(result.stderr).toContain("Запит не виконано: бракує юнітів.");
    expect(m.predok.counts.toolCalls).toBe(1);
  });

  it("asks to log in when there is no login (exit code 3)", async () => {
    const result = await m.run(["units", "--json"]);
    expect(result.code).toBe(3);
    expect(jsonOf(result.stdout)).toMatchObject({ error: "login_required" });
  });

  it("fails with 1 when the answer is not what the tool should give", async () => {
    await m.login();
    m.predok.tool = () => ({ content: [], structuredContent: { points: {} } });
    expect((await m.run(["units"])).code).toBe(1);
  });
});
