// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  selectRows
} from "./chunk-MO7PCADM.mjs";
import {
  external_exports
} from "./chunk-DPMAV2L7.mjs";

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

// src/indexing/run.ts
function startRun(db, info) {
  const { lastInsertRowid } = db.prepare(
    "insert into run (started_at, model, session, effort, procedure_sha, note, operator) values (?, ?, ?, ?, ?, ?, ?)"
  ).run(
    info.startedAt,
    info.model,
    info.session ?? null,
    info.effort ?? null,
    info.procedureSha ?? null,
    info.note ?? null,
    info.operator ?? null
  );
  return Number(lastInsertRowid);
}
var runRow = external_exports.object({
  started_at: external_exports.string(),
  model: external_exports.string(),
  session: external_exports.string().nullable(),
  effort: external_exports.string().nullable(),
  procedure_sha: external_exports.string().nullable(),
  note: external_exports.string().nullable(),
  operator: external_exports.string().nullable(),
  sample_size: external_exports.number().nullable(),
  sample_errors: external_exports.number().nullable(),
  wer: external_exports.number().nullable()
});
var countRow = external_exports.object({ n: external_exports.number() });
function errorRateOf(row) {
  if (row.wer === null || row.sample_errors === null || row.sample_size === null) return null;
  return { size: row.sample_size, errors: row.sample_errors, percent: row.wer };
}
function loadRun(db, runId) {
  const run = selectRows(db, runRow, "select * from run where id = ?", [runId])[0];
  if (run === void 0) throw new Error(`unknown run ${String(runId)}`);
  return run;
}
function runSummary(db, runId) {
  const run = loadRun(db, runId);
  const scans = selectRows(
    db,
    countRow,
    `select count(*) as n from (
       select l.scan_id from segment g join layout l on l.id = g.layout_id where g.run_id = ?1 union select scan_id from person where run_id = ?1
       union select scan_id from event where run_id = ?1 union select scan_id from place where run_id = ?1
       union select scan_id from doubt where run_id = ?1)`,
    [runId]
  )[0]?.n;
  const doubts = selectRows(db, countRow, "select count(*) as n from doubt where run_id = ?", [
    runId
  ])[0]?.n;
  return {
    model: run.model,
    session: run.session,
    effort: run.effort,
    procedureSha: run.procedure_sha,
    startedAt: run.started_at,
    note: run.note,
    operator: run.operator,
    scansProcessed: scans ?? 0,
    doubts: doubts ?? 0,
    errorRate: errorRateOf(run)
  };
}
function writeRunErrorRate(db, runId, rate) {
  loadRun(db, runId);
  db.prepare("update run set wer = ?, sample_errors = ?, sample_size = ? where id = ?").run(
    rate.percent,
    rate.errors,
    rate.size,
    runId
  );
}
function readRunErrorRate(db, runId) {
  return errorRateOf(loadRun(db, runId));
}

export {
  EVENT_TYPES,
  TIE_TYPES,
  DATE_QUALS,
  GENDERS,
  PLACE_TYPES,
  BOX_ORIGINS,
  DOUBT_ELEMENTS,
  REVIEW_STATUSES,
  startRun,
  runSummary,
  writeRunErrorRate,
  readRunErrorRate
};
