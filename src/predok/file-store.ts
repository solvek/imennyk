// The credentials in a file of their own: mode 0600 in a folder of mode 0700, written atomically,
// refreshed under a lock file so that two processes never spend the same refresh token.
import { randomUUID } from "node:crypto";
import { chmod, mkdir, open, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import {
  type CredentialStore,
  type Credentials,
  parseCredentials,
  type Stored,
} from "./credentials.ts";
import { PredokError } from "./errors.ts";

export interface FileStoreOptions {
  /** How long to wait for a lock held by another process. */
  readonly lockTimeoutMs?: number;
  /** A lock older than this is taken for abandoned and removed. */
  readonly staleLockMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
}

export function fileCredentialStore(path: string, options: FileStoreOptions = {}): CredentialStore {
  const lockTimeoutMs = options.lockTimeoutMs ?? 30_000;
  const staleLockMs = options.staleLockMs ?? 60_000;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const lockPath = `${path}.lock`;
  const folder = dirname(path);

  async function ensureFolder(): Promise<void> {
    await mkdir(folder, { recursive: true, mode: 0o700 });
  }

  async function takeLock(): Promise<void> {
    await ensureFolder();
    const started = Date.now();
    for (;;) {
      try {
        const handle = await open(lockPath, "wx", 0o600);
        await handle.close();
        return;
      } catch (error) {
        if (!isCode(error, "EEXIST")) throw error;
      }
      const lock = await stat(lockPath).catch(() => undefined);
      if (lock !== undefined && Date.now() - lock.mtimeMs > staleLockMs) {
        await rm(lockPath, { force: true });
        continue;
      }
      if (Date.now() - started > lockTimeoutMs) {
        throw new PredokError("failed", `${lockPath} is held by another process of Imennyk`);
      }
      await sleep(25);
    }
  }

  return {
    location: path,

    async read(): Promise<Stored> {
      let text: string;
      try {
        text = await readFile(path, "utf8");
      } catch (error) {
        if (isCode(error, "ENOENT")) return { kind: "none" };
        throw error;
      }
      return parseCredentials(text);
    },

    async write(credentials: Credentials): Promise<void> {
      await ensureFolder();
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        const handle = await open(temporary, "wx", 0o600);
        try {
          await handle.writeFile(`${JSON.stringify(credentials, null, 2)}\n`);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await chmod(temporary, 0o600);
        await rename(temporary, path);
      } catch (error) {
        await rm(temporary, { force: true });
        throw new PredokError(
          "failed",
          `could not write ${path}: ${isCode(error, "EACCES") ? "no permission" : "write error"}`,
        );
      }
    },

    async remove(): Promise<boolean> {
      try {
        await rm(path);
        return true;
      } catch (error) {
        if (isCode(error, "ENOENT")) return false;
        throw error;
      }
    },

    async withLock<T>(task: () => Promise<T>): Promise<T> {
      await takeLock();
      try {
        return await task();
      } finally {
        await rm(lockPath, { force: true });
      }
    },
  };
}

function isCode(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}
