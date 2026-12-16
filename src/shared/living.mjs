// The rule every tree import follows (FamilySearch, GEDCOM, Gramps, spreadsheets): only a person
// known to be dead is entered. A person whose state cannot be told is left out and named in the report
// for a human look. One criterion for Predok and Imennyk, with the same test cases in both
// (owner's decision 2026-11-30); this file is the only copy that is edited.

/** A person is presumed alive when born less than this many years before the reference year. */
export const LIVING_HORIZON_YEARS = 110;

/**
 * Whether the person is alive. The source flag (`flaggedLiving`) wins over everything; then a recorded
 * death (`deathRecorded`); then the birth year (`birthYear`) against `referenceYear` (passed in so that
 * the result does not depend on the clock). No flag, no death and no birth year: "unknown".
 * @param {import("./living.d.mts").LivingFacts} facts
 * @param {number} referenceYear
 * @returns {import("./living.d.mts").LivingState}
 */
export function livingState(facts, referenceYear) {
  if (facts.flaggedLiving === true) return "living";
  if (facts.deathRecorded) return "dead";
  if (facts.birthYear === undefined) return "unknown";
  return referenceYear - facts.birthYear < LIVING_HORIZON_YEARS ? "living" : "dead";
}

/**
 * Only a person known to be dead may be entered.
 * @param {import("./living.d.mts").LivingState} state
 */
export function mayEnter(state) {
  return state === "dead";
}
