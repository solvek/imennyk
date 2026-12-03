// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);

// src/indexing/enums.ts
var EVENT_TYPES = [
  "birth",
  "baptism",
  "marriage",
  "banns",
  "divorce",
  "death",
  "burial",
  "census",
  "confession",
  "residence",
  "occupation",
  "military",
  "emigration",
  "education",
  "property"
];
var TIE_TYPES = [
  "child",
  "spouse",
  "godparent",
  "friend",
  "witness",
  "officiant",
  "midwife",
  "informant",
  "mentioned",
  "kin",
  "relative"
];
var DATE_QUALS = ["exact", "calculated", "estimated", "about"];
var GENDERS = ["male", "female"];
var PLACE_TYPES = [
  "country",
  "region",
  "district",
  "volost",
  "parish",
  "settlement",
  "colony",
  "hamlet",
  "church",
  "cemetery",
  "street",
  "building"
];
var BOX_ORIGINS = ["crop", "htr_line", "manual"];
var DOUBT_ELEMENTS = ["surname", "given", "patronymic", "place"];
var REVIEW_STATUSES = ["open", "confirmed", "fixed", "unknown"];

export {
  EVENT_TYPES,
  TIE_TYPES,
  DATE_QUALS,
  GENDERS,
  PLACE_TYPES,
  BOX_ORIGINS,
  DOUBT_ELEMENTS,
  REVIEW_STATUSES
};
