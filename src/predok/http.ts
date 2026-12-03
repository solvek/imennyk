// The network as the Predok client sees it: a `fetch` passed in from outside, and JSON read
// through a schema at the boundary.
import type { z } from "zod";
import { PredokError } from "./errors.ts";

/** The `fetch` of the platform, or one a test or a hosted version passes in. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** Sends a request; a network failure becomes a {@link PredokError} that names only the address. */
export async function send(fetchFn: Fetch, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetchFn(url, { ...init, redirect: "error" });
  } catch {
    throw new PredokError("failed", `could not connect to ${originOf(url)}`);
  }
}

/** Reads the body as JSON and checks it with the schema; `what` names it in the error. */
export async function readJson<T>(
  response: Response,
  schema: z.ZodType<T>,
  what: string,
): Promise<T> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new PredokError(
      "failed",
      `${what}: the answer is not JSON (HTTP ${String(response.status)})`,
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new PredokError("failed", `${what}: unexpected answer (HTTP ${String(response.status)})`);
  }
  return parsed.data;
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "the server";
  }
}
