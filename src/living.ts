// The rule every tree import follows (FamilySearch, GEDCOM, Gramps, spreadsheets): only a person known to be dead is
// entered. The code is the shared library of Predok (`src/shared/living.mjs`, a generated copy: see
// `src/shared/README.md`); this file keeps the import path of the tree reader and its tests.
export {
  LIVING_HORIZON_YEARS,
  livingState,
  mayEnter,
  type LivingFacts,
  type LivingState,
} from "./shared/living.mjs";
