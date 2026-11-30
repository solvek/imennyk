// Shared pieces of the Predok client tests: a temporary store, a deterministic source of bytes,
// a login against the fake server.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CredentialStore } from "../../src/predok/credentials.ts";
import { fileCredentialStore } from "../../src/predok/file-store.ts";
import { login, type LoginResult } from "../../src/predok/login.ts";
import { startLoopback } from "../../src/predok/loopback.ts";
import { fakeBrowser, type FakePredok } from "./fake-predok.ts";

export const T0 = new Date("2026-11-30T10:00:00Z");

/** Bytes that differ from call to call but are the same in every run. */
export function counterBytes(): (size: number) => Uint8Array {
  let n = 0;
  return (size) => {
    n += 1;
    return Uint8Array.from({ length: size }, (_, i) => (n * 31 + i * 7) % 256);
  };
}

export function tempStore(): { dir: string; path: string; store: CredentialStore } {
  const dir = mkdtempSync(join(tmpdir(), "imennyk-predok-"));
  const path = join(dir, "config", "imennyk", "predok.json");
  return { dir, path, store: fileCredentialStore(path) };
}

export function loginTo(
  predok: FakePredok,
  store: CredentialStore,
  now: () => Date = () => T0,
): Promise<LoginResult> {
  return login(predok.mcp, {
    fetch: (input, init) => fetch(input, init),
    store,
    startLoopback,
    openBrowser: fakeBrowser,
    randomBytes: counterBytes(),
    now,
    timeoutMs: 5000,
  });
}
