import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadBase } from "../../src/dictionary/base.ts";
import { caseSnapshotStore } from "../../src/dictionary/fs.ts";
import { pullSnapshot } from "../../src/dictionary/pull.ts";
import { PredokError } from "../../src/predok/errors.ts";
import { buildSnapshot, memoryStore, PLACES, SOURCES, SURNAMES } from "../dictionary/fixtures.ts";
import type { ToolAnswer } from "./fake-predok.ts";
import { jsonOf, type Machine, startMachine } from "./harness.ts";

const KEY = "ВОА-1-77-1234";
let m: Machine;
let caseDir: string;

const SNAPSHOTS = {
  surnames: buildSnapshot("surnames", "P256", SURNAMES),
  places: buildSnapshot("places", "P256", PLACES),
  sources: buildSnapshot("sources", "P256", SOURCES),
};

/** Predok as D1 built it: a link for every kind, the files on its storage. */
function servePredok(overrides: Partial<Record<string, Partial<Record<string, unknown>>>> = {}) {
  for (const snapshot of Object.values(SNAPSHOTS))
    m.predok.files.set(snapshot.file, snapshot.bytes);
  m.predok.tool = (name, args): ToolAnswer => {
    const kind = z.object({ kind: z.enum(["surnames", "places", "sources"]) }).parse(args).kind;
    const snapshot = SNAPSHOTS[kind];
    return {
      content: [{ type: "text", text: `Знімок ${kind} готовий.` }],
      structuredContent: {
        dictionary: {
          kind,
          place: "P256",
          version: snapshot.version,
          created_at: "2026-11-30T09:15:00Z",
          count: snapshot.count,
          size: snapshot.bytes.byteLength,
          sha256: snapshot.sha256,
          url: `${m.predok.origin}/files/${snapshot.file}`,
          expires_at: "2026-11-30T10:10:00Z",
          ...overrides[kind],
        },
      },
      ...(name === "dictionary" ? {} : { isError: true }),
    };
  };
}

beforeEach(async () => {
  m = await startMachine();
  caseDir = join(m.workspace, "cases", KEY);
  mkdirSync(caseDir, { recursive: true });
});
afterEach(async () => {
  await m.close();
});

describe("imennyk dictionary pull", () => {
  it("takes the three snapshots, checks them and keeps them in the case folder", async () => {
    await m.login();
    servePredok();
    const result = await m.run(["dictionary", "pull", KEY, "p256", "--json"]);
    expect(result.code).toBe(0);
    const json = jsonOf(result.stdout);
    expect(json.pulled).toEqual(
      (["surnames", "places", "sources"] as const).map((kind) => ({
        place: "P256",
        kind,
        version: SNAPSHOTS[kind].version,
        count: SNAPSHOTS[kind].count,
        created_at: "2026-11-30T09:15:00Z",
        status: "fetched",
        file: SNAPSHOTS[kind].file,
      })),
    );
    expect(result.stderr).toContain("P256 прізвища");
    expect(m.predok.counts.downloads).toBe(3);
    for (const snapshot of Object.values(SNAPSHOTS)) {
      expect(readFileSync(join(caseDir, "dictionaries", snapshot.file))).toEqual(snapshot.bytes);
    }
    const base = loadBase(caseSnapshotStore(caseDir));
    expect(base.places.map((place) => place.id)).toEqual(["P40", "P256", "P301", "P302"]);
    expect(base.sources.map((source) => source.id)).toEqual(["S812"]);

    const listed = await m.run(["dictionary", "list", KEY, "--json"]);
    expect(listed.code).toBe(0);
    expect(jsonOf(listed.stdout).snapshots).toHaveLength(3);
  });

  it("does not ask Predok again for a pair taken today", async () => {
    await m.login();
    servePredok();
    expect((await m.run(["dictionary", "pull", KEY, "P256", "--kind", "places"])).code).toBe(0);
    const calls = m.predok.counts.toolCalls;
    const again = await m.run(["dictionary", "pull", KEY, "P256", "--kind", "places", "--json"]);
    expect(again.code).toBe(0);
    expect(m.predok.counts.toolCalls).toBe(calls);
    expect(jsonOf(again.stdout).pulled).toMatchObject([{ status: "today" }]);
    expect(again.stderr).toContain("уже взято сьогодні");
    // --force asks, and the same version is not fetched again.
    const forced = await m.run([
      "dictionary",
      "pull",
      KEY,
      "P256",
      "--kind",
      "places",
      "--force",
      "--json",
    ]);
    expect(m.predok.counts.toolCalls).toBe(calls + 1);
    expect(m.predok.counts.downloads).toBe(1);
    expect(jsonOf(forced.stdout).pulled).toMatchObject([{ status: "kept" }]);
  });

  it("keeps nothing when the checksum does not match", async () => {
    await m.login();
    servePredok({ surnames: { sha256: "0".repeat(64) } });
    const result = await m.run(["dictionary", "pull", KEY, "P256", "--kind", "surnames", "--json"]);
    expect(result.code).toBe(1);
    expect(jsonOf(result.stdout)).toMatchObject({ error: "failed", reason: "checksum" });
    expect(result.stderr).toContain("контрольна сума");
    expect(existsSync(join(caseDir, "dictionaries", SNAPSHOTS.surnames.file))).toBe(false);
    expect(existsSync(join(caseDir, "dictionaries", "pulls.json"))).toBe(false);
  });

  it("says so and exits with 5 at the daily limit", async () => {
    await m.login();
    m.predok.tool = () => ({
      content: [{ type: "text", text: "Сьогодні ви вже взяли 20 знімків словників." }],
      structuredContent: {
        dictionary_limit: { per_day: 20, resets_at: "2026-12-01T00:00:00+02:00" },
      },
      isError: true,
    });
    const result = await m.run(["dictionary", "pull", KEY, "P256", "--json"]);
    expect(result.code).toBe(5);
    expect(jsonOf(result.stdout)).toMatchObject({
      error: "rejected",
      reason: "dictionary_limit",
      dictionary_limit: { per_day: 20 },
    });
    expect(result.stderr).toContain("20 знімків");
    expect(existsSync(join(caseDir, "dictionaries"))).toBe(false);
  });

  it("asks to log in again when the login is lost", async () => {
    await m.login();
    servePredok();
    m.predok.revokeAll();
    const result = await m.run(["dictionary", "pull", KEY, "P256"]);
    expect(result.code).toBe(3);
    expect(result.stderr).toContain("imennyk login");
  });

  it("refuses a place that is not a public id, an unknown kind and a missing case", async () => {
    expect((await m.run(["dictionary", "pull", KEY, "Вигадане"])).code).toBe(2);
    expect((await m.run(["dictionary", "pull", KEY, "P256", "--kind", "people"])).code).toBe(2);
    expect((await m.run(["dictionary", "fetch", KEY])).code).toBe(2);
    expect((await m.run(["dictionary", "list", "ВОА-9-9-9"])).code).toBe(1);
  });

  it("has help and lists an empty case", async () => {
    const help = await m.run(["dictionary", "--help"]);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("dictionary pull <case> <place>");
    const listed = await m.run(["dictionary", "list", KEY, "--json"]);
    expect(jsonOf(listed.stdout)).toEqual({ snapshots: [] });
  });
});

describe("pullSnapshot", () => {
  it("asks again on the next day of Kyiv, though not yet on the next day of UTC", async () => {
    const store = memoryStore();
    const snapshot = SNAPSHOTS.places;
    let calls = 0;
    const tool = {
      callTool: <T>(
        _name: string,
        _args: Record<string, unknown>,
        schema: { parse(v: unknown): T },
      ) => {
        calls += 1;
        return Promise.resolve({
          data: schema.parse({
            dictionary: {
              kind: "places",
              place: "P256",
              version: snapshot.version,
              created_at: "2026-11-30T09:15:00Z",
              count: snapshot.count,
              size: snapshot.bytes.byteLength,
              sha256: snapshot.sha256,
              url: "https://storage.example.org/x",
            },
          }),
          text: [],
        });
      },
    };
    const pull = (now: string) =>
      pullSnapshot({
        place: "P256",
        kind: "places",
        tool,
        download: () => Promise.resolve(snapshot.bytes),
        store,
        now: new Date(now),
      });
    expect((await pull("2026-11-30T21:00:00Z")).status).toBe("fetched"); // 23:00 in Kyiv
    expect((await pull("2026-11-30T21:30:00Z")).status).toBe("today");
    expect((await pull("2026-11-30T22:30:00Z")).status).toBe("kept"); // 00:30 the next day
    expect(calls).toBe(2);
  });

  it("refuses a link for another place", async () => {
    const tool = {
      callTool: <T>(_n: string, _a: Record<string, unknown>, schema: { parse(v: unknown): T }) =>
        Promise.resolve({
          data: schema.parse({
            dictionary: {
              kind: "places",
              place: "P9",
              version: "abc",
              created_at: "x",
              count: 0,
              size: 0,
              sha256: "0".repeat(64),
              url: "https://storage.example.org/x",
            },
          }),
          text: [],
        }),
    };
    await expect(
      pullSnapshot({
        place: "P256",
        kind: "places",
        tool,
        download: () => Promise.reject(new PredokError("failed", "not called")),
        store: memoryStore(),
        now: new Date("2026-11-30T10:00:00Z"),
      }),
    ).rejects.toThrow(/P9/);
  });
});
