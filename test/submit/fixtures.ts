// A fictional bank for the tests of packing: made by the migrations of the version asked for, with
// a few invented people on one invented scan. Nothing here is a real person or a real scan.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../../src/indexing/db.ts";

const MIGRATIONS = join(import.meta.dirname, "../../src/indexing/migrations");

export function tempDir(prefix = "imennyk-submit-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export interface BankOptions {
  /** The schema version; 18 and 19 both exist. */
  readonly version?: number;
  readonly wer?: number | null;
  readonly sampleSize?: number | null;
  readonly sampleErrors?: number | null;
  readonly url?: string;
}

/** Writes a bank to `path` and returns the path. */
export function makeBank(path: string, options: BankOptions = {}): string {
  const version = options.version ?? 19;
  const dir = tempDir("imennyk-migrations-");
  for (const file of readdirSync(MIGRATIONS).toSorted().slice(0, version)) {
    copyFileSync(join(MIGRATIONS, file), join(dir, file));
  }
  mkdirSync(join(path, ".."), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    db.exec("pragma foreign_keys = on");
    migrate(db, dir);
    const number = (value: number | null | undefined, fallback: number): string =>
      value === undefined ? String(fallback) : String(value);
    db.exec(`
      insert into run (id, started_at, model, wer, sample_size, sample_errors, operator)
        values (1, '2026-11-30T09:00:00Z', 'test-model', ${number(options.wer, 4)},
                ${number(options.sampleSize, 50)}, ${number(options.sampleErrors, 2)},
                '[Олена Вигадана](mailto:olena@example.org)');
      insert into repository (id, type, name, abbr) values (1, 'archive', 'Вигадане обласне архівне сховище', 'ВОА');
      insert into source (id, repo_id, type, title, callno)
        values (1, 1, 'book', 'Сповідний розпис с. Вигадане, 1850', '1-77-1234');
      insert into scan (id, name, url, width, height, source_id)
        values (1, '0001', '${options.url ?? "https://example.org/scans/0001.jpg"}', 100, 100, 1);
      insert into event (id, run_id, scan_id, type) values (1, 1, 1, 'baptism');
      insert into person (id, run_id, scan_id, given, surname, event_id) values (1, 1, 1, 'Іван', 'Вигаданий', 1);
      insert into person (id, run_id, scan_id, given, surname, event_id) values (2, 1, 1, 'Марія', 'Вигадана', 1);
      insert into tie (id, run_id, scan_id, person_id, other_id, type) values (1, 1, 1, 2, 1, 'child');
    `);
  } finally {
    db.close();
  }
  return path;
}

/** Runs SQL on a bank (the test breaks a fictional bank on purpose). */
export function sql(path: string, text: string): void {
  const db = new DatabaseSync(path);
  try {
    db.exec("pragma foreign_keys = off");
    db.exec(text);
  } finally {
    db.close();
  }
}
