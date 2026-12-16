// The rule every tree import follows (FamilySearch, GEDCOM, Gramps, spreadsheets): only a person known to be dead is
// entered. The code is the shared library of Predok (`@predok/commons/living.mjs`,
// github.com/solvek/predok-commons); this file keeps the import path of the tree reader and its tests.
export {
  LIVING_HORIZON_YEARS,
  livingState,
  mayEnter,
  type LivingFacts,
  type LivingState,
} from "@predok/commons/living.mjs";
