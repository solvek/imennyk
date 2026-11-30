import { chmodSync, existsSync, mkdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { describe, expect, it } from "vitest";
import { credentialsPath, type Credentials } from "../../src/predok/credentials.ts";
import { fileCredentialStore } from "../../src/predok/file-store.ts";
import { tempStore } from "./helpers.ts";

const SAMPLE: Credentials = {
  version: 1,
  mcp: "https://predok.example/mcp",
  resource: "https://predok.example/mcp",
  token_endpoint: "https://predok.example/oauth/token",
  client_id: "client-1",
  refresh_token: "REFRESH-sample",
  access_token: "ACCESS-sample",
  access_expires_at: "2026-11-30T11:00:00.000Z",
};

describe("credentials path", () => {
  it("is predok.json in the imennyk folder of the user's configuration", () => {
    expect(credentialsPath({}, "/home/test")).toBe("/home/test/.config/imennyk/predok.json");
    expect(credentialsPath({ XDG_CONFIG_HOME: "/cfg" }, "/home/test")).toBe(
      "/cfg/imennyk/predok.json",
    );
  });
});

describe("file store", () => {
  it("narrows a file of wider mode to 0600 when it writes", async () => {
    const { path, store } = tempStore();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "{}");
    chmodSync(path, 0o644);
    expect(await store.read()).toEqual({ kind: "invalid" });
    await store.write(SAMPLE);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(await store.read()).toEqual({ kind: "ok", credentials: SAMPLE });
  });

  it("says when there is nothing and removes what there is", async () => {
    const { path, store } = tempStore();
    expect(await store.read()).toEqual({ kind: "none" });
    expect(await store.remove()).toBe(false);
    await store.write(SAMPLE);
    expect(await store.remove()).toBe(true);
    expect(existsSync(path)).toBe(false);
  });

  it("runs locked tasks one at a time", async () => {
    const { path } = tempStore();
    const order: string[] = [];
    const task = (name: string) => async () => {
      order.push(`${name}+`);
      await new Promise((done) => setTimeout(done, 20));
      order.push(`${name}-`);
    };
    await Promise.all([
      fileCredentialStore(path).withLock(task("a")),
      fileCredentialStore(path).withLock(task("b")),
    ]);
    expect(
      [order.slice(0, 2), order.slice(2)].map((pair) => pair[0]?.[0] === pair[1]?.[0]),
    ).toEqual([true, true]);
    expect(existsSync(`${path}.lock`)).toBe(false);
  });

  it("takes over an abandoned lock", async () => {
    const { path } = tempStore();
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.lock`, "");
    const old = new Date(Date.now() - 120_000);
    utimesSync(`${path}.lock`, old, old);
    expect(await fileCredentialStore(path).withLock(() => Promise.resolve("done"))).toBe("done");
  });
});
