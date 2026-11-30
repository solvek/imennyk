// PKCE (RFC 7636) with the S256 method, the only one Predok accepts.
import { createHash } from "node:crypto";

/** A source of random bytes; passed in so that tests are deterministic. */
export type RandomBytes = (size: number) => Uint8Array;

export function base64url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

/** A code verifier of 43 characters (32 random bytes). */
export function createVerifier(random: RandomBytes): string {
  return base64url(random(32));
}

/** The S256 code challenge of a verifier. */
export function challengeOf(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

/** An opaque `state` value for one authorization request. */
export function createState(random: RandomBytes): string {
  return base64url(random(16));
}
