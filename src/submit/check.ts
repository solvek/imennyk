// The local check of a bank before it is packed: the same checks the server makes
// (docs/changes/contracts/submission-package.md, section 4), so that a person learns of a problem
// at home. Only reads; the bank is opened by the caller, read-only, and never changed here.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { schemaObjects, selectRows } from "../indexing/db.ts";

/** What the server accepts, from the `accept` block of `GET <submissions>/consent`. */
export interface Accept {
  readonly bankVersions: readonly number[];
  readonly maxBytes: number;
  /** The most bytes the bank may have unpacked; absent while the server does not say. */
  readonly maxUnpackedBytes?: number | undefined;
  /** The smallest sample, in places; absent while the server does not say. */
  readonly minSample?: number | undefined;
  /** The biggest share of errors, in percent; absent while the server does not say. */
  readonly maxWer?: number | undefined;
}

/** The codes of reasons of the contract (section 6 of the package contract) a local check uses. */
export type ProblemCode = "format" | "version" | "schema" | "quality" | "content";

export interface Problem {
  readonly code: ProblemCode;
  readonly message: string;
  /** True for a sample worse than the threshold: `--allow-weak-sample` lets it pass. */
  readonly weakSample?: true;
}

export interface RunFacts {
  readonly id: number;
  readonly model: string;
  readonly wer: number | null;
  readonly sample_size: number | null;
  readonly sample_errors: number | null;
}

export interface BankFacts {
  readonly userVersion: number;
  readonly counts: {
    readonly scans: number;
    readonly persons: number;
    readonly events: number;
    readonly ties: number;
  };
  readonly case: {
    readonly repository?: string;
    readonly callno?: string;
    readonly title: string;
  };
  /** The last run that left data: the one the manifest describes. */
  readonly run: RunFacts | undefined;
  /** True when the case was taken from Predok (`ddb_map` has a `source` row). */
  readonly knownSource: boolean;
  /** The measure of the bank, as the server sums it; undefined while a run is not sound. */
  readonly sample: SampleFacts | undefined;
}

export interface SampleFacts {
  readonly size: number;
  readonly errors: number;
  readonly percent: number;
}

export interface BankCheck {
  readonly facts: BankFacts;
  readonly problems: readonly Problem[];
  /** What could not be checked here: the numbers only the server knows. */
  readonly unverified: readonly string[];
}

const SQLITE_HEADER = "SQLite format 3\0";

const Count = z.object({ n: z.number() });
const Version = z.object({ user_version: z.number() });

function count(db: DatabaseSync, sql: string): number {
  return selectRows(db, Count, sql)[0]?.n ?? 0;
}

function hasTable(db: DatabaseSync, name: string): boolean {
  return (
    selectRows(
      db,
      Count,
      `select count(*) as n from sqlite_master where type = 'table' and name = '${name}'`,
    )[0]?.n === 1
  );
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = selectRows(db, z.object({ name: z.string() }), `pragma table_info(${table})`);
  return rows.some((row) => row.name === column);
}

/** The tables whose rows say that something was read from a scan. */
const READING_TABLES = ["person", "event", "tie", "place", "name_mention", "attribute"] as const;

/**
 * Checks a bank given as its first bytes (the file header) and a connection opened read-only.
 * `accept` is what the server accepts, or undefined when it could not be asked: then the numbers
 * it holds are named in `unverified` and nothing is guessed. A sample worse than the threshold is a
 * problem with `weakSample`, which the caller may let pass.
 */
export function checkBank(
  db: DatabaseSync,
  header: Uint8Array,
  accept: Accept | undefined,
): BankCheck {
  const problems: Problem[] = [];
  const unverified: string[] = [];
  const add = (code: ProblemCode, message: string, weakSample = false): void => {
    problems.push(weakSample ? { code, message, weakSample: true } : { code, message });
  };

  const userVersion = selectRows(db, Version, "pragma user_version")[0]?.user_version ?? 0;
  const empty: BankFacts = {
    userVersion,
    counts: { scans: 0, persons: 0, events: 0, ties: 0 },
    case: { title: "" },
    run: undefined,
    knownSource: false,
    sample: undefined,
  };

  if (Buffer.from(header.subarray(0, 16)).toString("latin1") !== SQLITE_HEADER) {
    add("format", "the file does not look like an SQLite database");
    return { facts: empty, problems, unverified };
  }
  if (header[18] === 2 || header[19] === 2) {
    add("format", "the bank is in WAL mode: a clean copy without journal files is needed");
  }

  if (accept === undefined) {
    unverified.push("bank version and package size: Predok did not say what it accepts");
  } else if (!accept.bankVersions.includes(userVersion)) {
    add(
      "version",
      `Predok accepts banks of version ${accept.bankVersions.join(", ")} for now, and this one is version ${String(userVersion)}. ` +
        "Imennyk does not downgrade a bank, so it cannot be sent now: wait until Predok accepts this version.",
    );
  }

  let expected: readonly string[] | undefined;
  try {
    expected = schemaObjects(userVersion);
  } catch {
    add(
      "version",
      `the bank is version ${String(userVersion)}, which this Imennyk does not know: update Imennyk`,
    );
  }
  if (expected !== undefined) {
    const actual = selectRows(
      db,
      z.object({ type: z.string(), name: z.string() }),
      "select type, name from sqlite_master where name not like 'sqlite_%'",
    )
      .map((row) => `${row.type} ${row.name}`)
      .toSorted();
    const extra = actual.filter((name) => !expected.includes(name));
    const missing = expected.filter((name) => !actual.includes(name));
    if (extra.length > 0 || missing.length > 0) {
      add(
        "schema",
        `the schema does not match version ${String(userVersion)}` +
          (extra.length > 0 ? `; extra: ${extra.join(", ")}` : "") +
          (missing.length > 0 ? `; missing: ${missing.join(", ")}` : ""),
      );
    }
  }
  if (problems.some((p) => p.code === "schema" || p.code === "format")) {
    // The rest reads tables by name; a foreign schema is not read any further.
    return { facts: { ...empty, userVersion }, problems, unverified };
  }

  const integrity = selectRows(
    db,
    z.object({ integrity_check: z.string() }),
    "pragma integrity_check",
  );
  if (integrity.length !== 1 || integrity[0]?.integrity_check !== "ok") {
    add("content", "the integrity check of the bank (integrity_check) failed");
  }
  if (db.prepare("pragma foreign_key_check").all().length > 0) {
    add("content", "the bank has references to nothing (foreign_key_check)");
  }

  const kind = db.prepare("select value from meta where key = 'kind'").get();
  if (kind?.value === "familysearch-tree") {
    add(
      "content",
      "this is the bank of a FamilySearch tree: Predok does not accept such banks, trees are sent as GEDCOM",
    );
  }

  // The measure, as the server takes it: every run that a person, an event or a tie names.
  const runs = selectRows(
    db,
    z.object({
      id: z.number(),
      model: z.string(),
      wer: z.number().nullable(),
      sample_size: z.number().nullable(),
      sample_errors: z.number().nullable(),
      used: z.number(),
    }),
    `select id, model, wer, sample_size, sample_errors,
            id in (select run_id from person union select run_id from event union select run_id from tie) as used
       from run order by started_at desc, id desc`,
  );
  const measure = (r: (typeof runs)[number]): Measured | undefined =>
    r.wer !== null && r.sample_size !== null && r.sample_errors !== null && r.sample_size > 0
      ? { id: r.id, wer: r.wer, sample_size: r.sample_size, sample_errors: r.sample_errors }
      : undefined;
  // The manifest describes the last run that left data; a run that left nothing is skipped.
  const withData = runs.filter((r) => r.used === 1);
  const run = withData[0];
  let sample: SampleFacts | undefined;
  if (runs.length === 0) {
    add("content", "the bank has no run");
  } else if (run === undefined) {
    add("content", "no run left a person, an event or a tie in the bank");
  } else {
    const sound: Measured[] = [];
    for (const r of withData) {
      const m = measure(r);
      if (m === undefined) {
        add("quality", `run #${String(r.id)} left data, but its sample is not measured`);
      } else if (
        m.sample_errors > m.sample_size ||
        Math.abs(m.wer - errorPercent(m.sample_errors, m.sample_size)) >= 0.05
      ) {
        add(
          "quality",
          `run #${String(m.id)}: the error rate ${String(m.wer)}% does not follow from the sample (${String(m.sample_errors)} of ${String(m.sample_size)})`,
        );
      } else {
        sound.push(m);
      }
    }
    if (sound.length === withData.length) {
      const size = sound.reduce((sum, r) => sum + r.sample_size, 0);
      const errors = sound.reduce((sum, r) => sum + r.sample_errors, 0);
      sample = { size, errors, percent: errorPercent(errors, size) };
    }
    if (accept === undefined) {
      unverified.push("sample threshold: Predok did not name it");
    } else if (sample !== undefined) {
      if (accept.minSample === undefined || accept.maxWer === undefined) {
        unverified.push("sample threshold: Predok does not give it yet");
      }
      if (accept.minSample !== undefined && sample.size < accept.minSample) {
        add(
          "quality",
          `the sample is too small: ${String(sample.size)} places, the minimum is ${String(accept.minSample)}`,
          true,
        );
      }
      if (accept.maxWer !== undefined && sample.percent > accept.maxWer) {
        add(
          "quality",
          `the error rate ${String(sample.percent)}% (${String(sample.errors)} of ${String(sample.size)}) is above the threshold ${String(accept.maxWer)}%`,
          true,
        );
      }
    }
  }

  const orphans = count(db, "select count(*) as n from person where event_id is null");
  if (orphans > 0) {
    add(
      "content",
      `${String(orphans)} persons without an event (person.event_id): every person belongs to an event`,
    );
  }

  const readTables = READING_TABLES.filter(
    (table) => hasTable(db, table) && hasColumn(db, table, "scan_id"),
  );
  const read = readTables.map((table) => `select scan_id from ${table}`).join(" union ");
  const withReading =
    read === "" ? "select id from scan where 0" : `select scan_id as id from (${read})`;
  const scans = selectRows(
    db,
    z.object({ name: z.string(), url: z.string(), source_id: z.number().nullable() }),
    `select name, url, source_id from scan where id in (${withReading}) order by id`,
  );
  const sources = count(db, "select count(*) as n from source");
  const badUrl = scans.filter((scan) => !isPublicUrl(scan.url));
  if (badUrl.length > 0) {
    add(
      "content",
      `${String(badUrl.length)} scans with a reading have no public http(s) address: ${listNames(badUrl.map((s) => s.name))}`,
    );
  }
  const noSource = scans.filter((scan) => scan.source_id === null);
  if (noSource.length > 0 && sources !== 1) {
    add(
      "content",
      `${String(noSource.length)} scans with a reading have no source (scan.source_id), and the bank has more or fewer than one source: ${listNames(noSource.map((s) => s.name))}`,
    );
  }

  const source = selectRows(
    db,
    z.object({
      title: z.string(),
      callno: z.string().nullable(),
      abbr: z.string().nullable(),
      name: z.string().nullable(),
    }),
    "select s.title, s.callno, r.abbr, r.name from source s left join repository r on r.id = s.repo_id order by s.id limit 1",
  )[0];
  if (source === undefined) add("content", "the bank has no source (source)");

  const repository = source?.abbr ?? source?.name ?? undefined;
  const facts: BankFacts = {
    userVersion,
    counts: {
      scans: scans.length,
      persons: count(db, "select count(*) as n from person"),
      events: count(db, "select count(*) as n from event"),
      ties: count(db, "select count(*) as n from tie"),
    },
    case: {
      ...(repository === undefined ? {} : { repository }),
      ...(source?.callno == null ? {} : { callno: source.callno }),
      title: source?.title ?? "",
    },
    run:
      run === undefined
        ? undefined
        : {
            id: run.id,
            model: run.model,
            wer: run.wer,
            sample_size: run.sample_size,
            sample_errors: run.sample_errors,
          },
    knownSource: hasKnownSource(db),
    sample,
  };
  return { facts, problems, unverified };
}

const PRIVATE_V4 = /^(?:0|10|127|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./u;

/**
 * Whether a scan address can be a public one, by the rule of the server: `http` or `https`, a host
 * name with a dot that is not of a local network, no user or password in it.
 */
export /** The warning for a case Predok already knows: what is already in it is not taken twice. */
const KNOWN_SOURCE_NOTICE =
  "Predok already knows the case of this bank: pages already loaded are not taken a second time, " +
  "so records on them (read further or with new markup) will not reach Predok. " +
  "Imennyk does not know which pages are loaded; a submission with no new scans Predok rejects as a duplicate.";

/** Whether the case of the bank was taken from Predok (`indexing source <S…>`), not typed in. */
export function hasKnownSource(db: DatabaseSync): boolean {
  return (
    hasTable(db, "ddb_map") &&
    count(db, "select count(*) as n from ddb_map where kind = 'source'") > 0
  );
}

function isPublicUrl(text: string): boolean {
  if (!URL.canParse(text)) return false;
  const url = new URL(text);
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.startsWith("[")) return false;
  if (/\.(?:local|localhost|internal|lan|home|test|invalid)$/u.test(host)) return false;
  return !(/^[\d.]+$/u.test(host) && PRIVATE_V4.test(host));
}

/** Errors among places as a percent with one decimal: the formula `run.wer` is written with. */
function errorPercent(errors: number, size: number): number {
  return Math.round((errors / size) * 1000) / 10;
}

interface Measured {
  readonly id: number;
  readonly wer: number;
  readonly sample_size: number;
  readonly sample_errors: number;
}

function listNames(names: readonly string[]): string {
  const shown = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${shown} …` : shown;
}
