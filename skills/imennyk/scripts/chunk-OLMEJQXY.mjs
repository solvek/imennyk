// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  external_exports
} from "./chunk-ZVVRYPIO.mjs";

// src/indexing/db.ts
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
var MIGRATIONS_DIR = join(import.meta.dirname, "migrations");
function migrationFiles(dir) {
  const files = readdirSync(dir).filter((name) => /^\d{4}_.+\.sql$/.test(name)).toSorted();
  files.forEach((file, i) => {
    if (Number(file.slice(0, 4)) !== i + 1) {
      throw new Error(
        `migrations must be numbered 1, 2, 3 \u2026 without gaps or duplicates: ${file} is the ${String(i + 1)}th`
      );
    }
  });
  return files;
}
var SCHEMA_VERSION = migrationFiles(MIGRATIONS_DIR).length;
function selectRows(db, schema, sql, params = []) {
  return db.prepare(sql).all(...params).map((row) => schema.parse({ ...row }));
}
function migrate(db, dir = MIGRATIONS_DIR) {
  const { user_version: current } = external_exports.object({ user_version: external_exports.number() }).parse({ ...db.prepare("pragma user_version").get() });
  const files = migrationFiles(dir);
  if (current > files.length) {
    throw new Error(
      `database has schema version ${String(current)}, newer than the code (${String(files.length)})`
    );
  }
  const keys = external_exports.object({ foreign_keys: external_exports.number() }).parse({ ...db.prepare("pragma foreign_keys").get() }).foreign_keys;
  try {
    db.exec("pragma foreign_keys = off");
    files.slice(current).forEach((file, i) => {
      db.exec("begin");
      try {
        db.exec(readFileSync(join(dir, file), "utf8"));
        const broken = db.prepare("pragma foreign_key_check").all();
        if (broken.length > 0) {
          throw new Error(`${file} left ${String(broken.length)} broken references`);
        }
        db.exec(`pragma user_version = ${String(current + i + 1)}`);
        db.exec("commit");
      } catch (error) {
        db.exec("rollback");
        throw error;
      }
    });
  } finally {
    db.exec(`pragma foreign_keys = ${keys === 0 ? "off" : "on"}`);
  }
}
function openCaseDb(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("pragma foreign_keys = on");
  migrate(db);
  return db;
}
function inTransaction(db, fn) {
  db.exec("begin");
  try {
    const result = fn();
    db.exec("commit");
    return result;
  } catch (error) {
    db.exec("rollback");
    throw error;
  }
}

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
  selectRows,
  openCaseDb,
  inTransaction,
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
