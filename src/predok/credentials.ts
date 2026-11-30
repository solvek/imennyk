// What the client keeps between runs: one file per person, outside any working folder
// (docs/changes/contracts/predok-api.md, section 2). The storage itself is passed in.
import { join } from "node:path";
import { z } from "zod";

export const Credentials = z.object({
  version: z.literal(1),
  /** The MCP address the login was made for. */
  mcp: z.url(),
  /** The exact `resource` the tokens were issued for. */
  resource: z.url(),
  token_endpoint: z.url(),
  client_id: z.string().min(1),
  refresh_token: z.string().min(1),
  access_token: z.string().min(1),
  access_expires_at: z.iso.datetime({ offset: true }),
});

export type Credentials = z.infer<typeof Credentials>;

/** What a store holds: nothing, something that does not fit the schema, or credentials. */
export type Stored =
  | { readonly kind: "none" }
  | { readonly kind: "invalid" }
  | { readonly kind: "ok"; readonly credentials: Credentials };

/** Where and how the credentials live; the file store is one implementation. */
export interface CredentialStore {
  /** Names the place for messages (a path); never the content. */
  readonly location: string;
  read(): Promise<Stored>;
  /** Replaces the credentials at once: a reader sees the old or the new, never a part. */
  write(credentials: Credentials): Promise<void>;
  /** Removes the credentials; false when there were none. */
  remove(): Promise<boolean>;
  /** Runs `task` while no other process holding the same store runs its own. */
  withLock<T>(task: () => Promise<T>): Promise<T>;
}

/** Parses stored text; anything that does not fit the schema is `invalid`. */
export function parseCredentials(text: string): Stored {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: "invalid" };
  }
  const parsed = Credentials.safeParse(value);
  return parsed.success ? { kind: "ok", credentials: parsed.data } : { kind: "invalid" };
}

/**
 * The credentials file of this person: `predok.json` in the `imennyk` folder of the user's
 * configuration (`$XDG_CONFIG_HOME`, by default `~/.config`). Environment and home are passed in.
 */
export function credentialsPath(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): string {
  const config = env.XDG_CONFIG_HOME;
  return join(
    config !== undefined && config !== "" ? config : join(home, ".config"),
    "imennyk",
    "predok.json",
  );
}

/** The access token is still good `marginMs` from now. */
export function accessFresh(credentials: Credentials, now: Date, marginMs = 60_000): boolean {
  return Date.parse(credentials.access_expires_at) - now.getTime() > marginMs;
}
