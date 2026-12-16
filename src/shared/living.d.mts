/** A person is presumed alive when born less than this many years before the reference year. */
export const LIVING_HORIZON_YEARS: 110;

/** What a source tells about whether a person is alive. */
export interface LivingFacts {
  /** The flag of the source itself (`living` of FamilySearch, `_LIVING` / privacy of others). */
  readonly flaggedLiving?: boolean | undefined;
  /** The source records a death (a date, or only the fact that the person is deceased). */
  readonly deathRecorded: boolean;
  /** A year of birth, when the source gives one. */
  readonly birthYear?: number | undefined;
}

export type LivingState = "living" | "dead" | "unknown";

export function livingState(facts: LivingFacts, referenceYear: number): LivingState;

/** Only a person known to be dead may be entered. */
export function mayEnter(state: LivingState): boolean;
