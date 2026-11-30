import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { createPredokClient } from "../../src/predok/client.ts";
import { Credentials, type CredentialStore } from "../../src/predok/credentials.ts";
import { PredokError } from "../../src/predok/errors.ts";
import { fileCredentialStore } from "../../src/predok/file-store.ts";
import { type FakePredok, startFakePredok, type ToolAnswer } from "./fake-predok.ts";
import { loginTo, T0, tempStore } from "./helpers.ts";

const Ok = z.object({ ok: z.literal(true) });
const HOUR = 3600_000;

let predok: FakePredok;
beforeEach(async () => {
  predok = await startFakePredok();
});
afterEach(async () => {
  await predok.close();
});

function clientAt(store: CredentialStore, now: Date, sleeps: number[] = []) {
  return createPredokClient({
    fetch: (input, init) => fetch(input, init),
    store,
    now: () => now,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
  });
}

async function failure(promise: Promise<unknown>): Promise<PredokError> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!(error instanceof PredokError)) throw new Error("expected a PredokError");
  return error;
}

function saved(path: string): Credentials {
  return Credentials.parse(JSON.parse(readFileSync(path, "utf8")));
}

describe("client", () => {
  it("calls a tool with the stored token and checks structuredContent", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    const result = await clientAt(store, T0).callTool("points", {}, Ok);
    expect(result).toEqual({ data: { ok: true }, text: ["готово"] });
    expect(predok.counts.refresh).toBe(0);
  });

  it("asks for a login when there is none or the file is broken", async () => {
    const { path, store } = tempStore();
    const none = await failure(clientAt(store, T0).callTool("points", {}, Ok));
    expect(none.exitCode).toBe(3);
    expect(none.message).toContain("imennyk login");
    await loginTo(predok, store);
    const broken = { ...saved(path), access_token: "" };
    await import("node:fs").then((fs) => {
      fs.writeFileSync(path, JSON.stringify(broken));
    });
    expect((await failure(clientAt(store, T0).callTool("points", {}, Ok))).exitCode).toBe(3);
  });

  it("refreshes an expired access token before the call and stores the new pair", async () => {
    const { path, store } = tempStore();
    await loginTo(predok, store);
    const before = saved(path);
    const probes = predok.counts.mcpUnauthorized;
    const later = new Date(T0.getTime() + 2 * HOUR);
    await clientAt(store, later).callTool("points", {}, Ok);
    const after = saved(path);
    expect(predok.counts.refresh).toBe(1);
    expect(predok.counts.mcpUnauthorized).toBe(probes);
    expect(after.refresh_token).not.toBe(before.refresh_token);
    expect(after.access_expires_at).toBe(new Date(later.getTime() + HOUR).toISOString());
  });

  it("refreshes once and repeats once when the MCP answers 401", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    const probes = predok.counts.mcpUnauthorized;
    predok.expireAccessTokens();
    await clientAt(store, T0).callTool("points", {}, Ok);
    expect(predok.counts.refresh).toBe(1);
    expect(predok.counts.mcpUnauthorized).toBe(probes + 1);
  });

  it("asks for a login again when the grant was revoked, without a second refresh", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    predok.revokeAll();
    const error = await failure(clientAt(store, T0).callTool("points", {}, Ok));
    expect(error.code).toBe("login_required");
    expect(error.exitCode).toBe(3);
    expect(predok.counts.refresh).toBe(1);
    expect(predok.counts.toolCalls).toBe(0);
  });

  it("asks for a login again when the refresh token expired on the server", async () => {
    const { path, store } = tempStore();
    await loginTo(predok, store);
    // A refresh token the server no longer knows, as after its 30 days.
    await store.write({ ...saved(path), refresh_token: "REFRESH-unknown" });
    const error = await failure(
      clientAt(store, new Date(T0.getTime() + 2 * HOUR)).callTool("points", {}, Ok),
    );
    expect(error.exitCode).toBe(3);
  });

  it("spends a refresh token once when two processes refresh at the same time", async () => {
    const { path } = tempStore();
    const first = fileCredentialStore(path);
    await loginTo(predok, first);
    const later = new Date(T0.getTime() + 2 * HOUR);
    const results = await Promise.all([
      clientAt(fileCredentialStore(path), later).callTool("points", {}, Ok),
      clientAt(fileCredentialStore(path), later).callTool("points", {}, Ok),
    ]);
    expect(results.map((r) => r.data)).toEqual([{ ok: true }, { ok: true }]);
    expect(predok.counts.refresh).toBe(1);
  });

  it("does not repeat a refusal for points and carries its blocks", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    const points = {
      limit: 1000,
      limit_left: 3,
      saved: 0,
      period_started_at: "2026-11-14T08:12:40Z",
      renews_at: "2026-12-14T08:12:40Z",
      warning: true,
      page: "https://predok.example/uk/account",
    };
    const refusal = { reason: "points", tool: "search", cost: 5, retry: false };
    predok.tool = () => ({
      content: [{ type: "text", text: "Запит не виконано: бракує балів." }],
      structuredContent: { refusal, points },
      isError: true,
    });
    const error = await failure(clientAt(store, T0).callTool("search", { q: "Вигаданий" }, Ok));
    expect(error.code).toBe("points_refused");
    expect(error.exitCode).toBe(4);
    expect(error.message).toBe("Запит не виконано: бракує балів.");
    expect(error.details).toEqual({ refusal, points });
    expect(predok.counts.toolCalls).toBe(1);
  });

  it("repeats a call refused for too many concurrent calls, at most three times", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    const busy: ToolAnswer = {
      content: [
        { type: "text", text: "Забагато одночасних викликів Предка від цього облікового запису." },
      ],
      isError: true,
    };
    let calls = 0;
    predok.tool = () => {
      calls += 1;
      return calls <= 2 ? busy : { content: [], structuredContent: { ok: true } };
    };
    const sleeps: number[] = [];
    await clientAt(store, T0, sleeps).callTool("points", {}, Ok);
    expect(predok.counts.toolCalls).toBe(3);
    expect(sleeps).toEqual([3000, 3000]);

    predok.tool = () => busy;
    const error = await failure(clientAt(store, T0).callTool("points", {}, Ok));
    expect(error.exitCode).toBe(1);
    expect(predok.counts.toolCalls).toBe(3 + 4);
  });

  it("fails on an error of the tool and on structuredContent of another shape", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    predok.tool = () => ({ content: [{ type: "text", text: "немає такого" }], isError: true });
    expect((await failure(clientAt(store, T0).callTool("people", {}, Ok))).message).toContain(
      "немає такого",
    );
    predok.tool = () => ({ content: [], structuredContent: { ok: "так" } });
    expect((await failure(clientAt(store, T0).callTool("people", {}, Ok))).exitCode).toBe(1);
  });

  it("sends requests to the upload routes with the token, refreshing on 401", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    predok.expireAccessTokens();
    const response = await clientAt(store, T0).request("/12/complete", {
      method: "POST",
      body: { kind: "bank" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      path: "/submissions/12/complete",
      body: { kind: "bank" },
    });
    expect(predok.counts.refresh).toBe(1);
  });

  it("does not refresh again when the new pair could not be written", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    const failing: CredentialStore = {
      ...store,
      write: () => Promise.reject(new PredokError("failed", "не вдалося записати")),
    };
    const error = await failure(
      clientAt(failing, new Date(T0.getTime() + 2 * HOUR)).callTool("points", {}, Ok),
    );
    expect(error.message).toContain("не вдалося записати");
    expect(predok.counts.refresh).toBe(1);
    expect(predok.counts.toolCalls).toBe(0);
  });

  it("refuses a login made for another MCP address", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    const client = createPredokClient({
      fetch: (input, init) => fetch(input, init),
      store,
      now: () => T0,
      sleep: () => Promise.resolve(),
      mcp: "https://api.predok.example/mcp",
    });
    expect((await failure(client.callTool("points", {}, Ok))).exitCode).toBe(3);
  });
});
