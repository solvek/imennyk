// Errors of the Predok client, each with the exit code the contract gives it
// (docs/changes/contracts/predok-api.md, section 5).

/** Why a talk with Predok failed; the command line turns it into an exit code. */
export type PredokErrorCode = "failed" | "login_required" | "points_refused" | "rejected";

const EXIT_CODES: Readonly<Record<PredokErrorCode, number>> = {
  failed: 1,
  login_required: 3,
  points_refused: 4,
  rejected: 5,
};

/** What a person is told when the login is lost or was never made. */
export const LOGIN_AGAIN = "увійдіть знову: `imennyk login`";

/**
 * A failure the person can act on. The message never holds a token: it is built only from the
 * error code and description the server gave, and from addresses.
 */
export class PredokError extends Error {
  override readonly name = "PredokError";
  readonly code: PredokErrorCode;
  readonly exitCode: number;
  /** Data for `--json` beside `error` and `message` (for a refusal: `refusal` and `points`). */
  readonly details: Readonly<Record<string, unknown>>;

  constructor(code: PredokErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.code = code;
    this.exitCode = EXIT_CODES[code];
    this.details = details;
  }
}

/** The login is missing, broken or no longer accepted by the server. */
export function loginRequired(why: string): PredokError {
  return new PredokError("login_required", `${why}: ${LOGIN_AGAIN}`);
}
