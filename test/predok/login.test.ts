import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Credentials } from "../../src/predok/credentials.ts";
import { discover, submissionsUrl } from "../../src/predok/discovery.ts";
import { PredokError } from "../../src/predok/errors.ts";
import { challengeOf, createVerifier } from "../../src/predok/pkce.ts";
import { type FakePredok, startFakePredok } from "./fake-predok.ts";
import { counterBytes, loginTo, T0, tempStore } from "./helpers.ts";

let predok: FakePredok;
beforeEach(async () => {
  predok = await startFakePredok();
});
afterEach(async () => {
  await predok.close();
});

async function failure(promise: Promise<unknown>): Promise<PredokError> {
  const error: unknown = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (!(error instanceof PredokError)) throw new Error("expected a PredokError");
  return error;
}

describe("PKCE", () => {
  it("makes a 43-character verifier and its S256 challenge (RFC 7636, appendix B)", () => {
    expect(createVerifier(counterBytes())).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challengeOf("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });
});

describe("discovery", () => {
  it("follows the 401 to the documents of the server", async () => {
    const endpoints = await discover(predok.mcp, (input, init) => fetch(input, init));
    expect(endpoints).toEqual({
      mcp: predok.mcp,
      resource: `${predok.origin}/mcp`,
      authorizationEndpoint: `${predok.origin}/oauth/authorize`,
      tokenEndpoint: `${predok.origin}/oauth/token`,
      registrationEndpoint: `${predok.origin}/oauth/register`,
    });
  });

  it("refuses a server without PKCE S256", async () => {
    predok.withoutS256 = true;
    const error = await failure(discover(predok.mcp, (input, init) => fetch(input, init)));
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("S256");
  });

  it("puts the upload routes beside the MCP", () => {
    expect(submissionsUrl("https://api.predok.ai/mcp")).toBe("https://api.predok.ai/submissions");
    expect(() => submissionsUrl("https://api.predok.ai/other")).toThrow(PredokError);
  });
});

describe("login", () => {
  it("stores the tokens in a file of mode 0600 in a folder of mode 0700", async () => {
    const { path, store } = tempStore();
    const result = await loginTo(predok, store);
    expect(result.location).toBe(path);
    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
    expect(readdirSync(dirname(path))).toEqual(["predok.json"]);
    const saved = Credentials.parse(JSON.parse(readFileSync(path, "utf8")));
    expect(saved).toMatchObject({
      mcp: predok.mcp,
      resource: `${predok.origin}/mcp`,
      client_id: "client-1",
      access_expires_at: new Date(T0.getTime() + 3600_000).toISOString(),
    });
    expect(predok.secrets.has(saved.refresh_token)).toBe(true);
  });

  it("keeps the registered client on the next login", async () => {
    const { store } = tempStore();
    await loginTo(predok, store);
    await loginTo(predok, store);
    expect(predok.counts.register).toBe(1);
  });

  it("writes nothing when the person refuses", async () => {
    predok.authorizeMode = "deny";
    const { path, store } = tempStore();
    const error = await failure(loginTo(predok, store));
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("access not granted");
    expect(existsSync(path)).toBe(false);
  });

  it("does not exchange a code that comes back with another state", async () => {
    predok.authorizeMode = "wrong-state";
    const { path, store } = tempStore();
    const error = await failure(loginTo(predok, store));
    expect(error.message).toContain("state");
    expect(existsSync(path)).toBe(false);
    expect(predok.counts.refresh).toBe(0);
  });

  it("writes nothing when the server refuses the code", async () => {
    predok.refuseCode = true;
    const { path, store } = tempStore();
    const error = await failure(loginTo(predok, store));
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("invalid_grant");
    expect(existsSync(path)).toBe(false);
  });
});
