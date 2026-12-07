// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  external_exports
} from "./chunk-RYRE2OQG.mjs";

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
function schemaObjects(version, dir = MIGRATIONS_DIR) {
  const files = migrationFiles(dir);
  if (!Number.isInteger(version) || version < 1 || version > files.length) {
    throw new Error(`there is no schema version ${String(version)}`);
  }
  const db = new DatabaseSync(":memory:");
  try {
    for (const file of files.slice(0, version)) db.exec(readFileSync(join(dir, file), "utf8"));
    return selectRows(
      db,
      external_exports.object({ type: external_exports.string(), name: external_exports.string() }),
      "select type, name from sqlite_master where name not like 'sqlite_%'"
    ).map((row) => `${row.type} ${row.name}`).toSorted();
  } finally {
    db.close();
  }
}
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

export {
  SCHEMA_VERSION,
  schemaObjects,
  selectRows,
  openCaseDb,
  inTransaction
};
