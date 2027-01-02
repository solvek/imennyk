// What a download remembers about its pace between runs. The site counts the frames of an account
// over hours, not the frames of one group, so the count, a rest that is not over yet and the slower
// pace after a 429 outlive one run. The state comes from outside, like the disk and the clock.
import { z } from "zod";

const time = z.number().int().nonnegative();

export const paceStateSchema = z.strictObject({
  /** Frames saved since the last long rest. */
  saved: z.number().int().nonnegative(),
  /** When the last frame was saved; all times are milliseconds since 1970, 0 is never. */
  lastSavedAt: time,
  /** No request before this moment. */
  restUntil: time,
  /** The pauses are doubled until this moment. */
  slowUntil: time,
});
export type PaceState = z.infer<typeof paceStateSchema>;

export const FRESH_PACE: PaceState = { saved: 0, lastSavedAt: 0, restUntil: 0, slowUntil: 0 };

export interface PaceMemory {
  readonly load: () => PaceState;
  readonly save: (state: PaceState) => void;
}

/** A memory that lasts for one run. */
export function runMemory(state: PaceState = FRESH_PACE): PaceMemory {
  let current = state;
  return {
    load: () => current,
    save: (next) => {
      current = next;
    },
  };
}
