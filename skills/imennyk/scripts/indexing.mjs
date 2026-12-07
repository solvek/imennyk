// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  REPOSITORY_TYPES,
  SOURCE_TYPES,
  addSource,
  adoptSource,
  caseHints,
  compactIntoRun,
  formatHints,
  ingestReading,
  loadBase,
  parseNameKind
} from "./chunk-HEO2DKVU.mjs";
import "./chunk-EQRC6RXA.mjs";
import {
  runSummary,
  startRun
} from "./chunk-7OLJCNSL.mjs";
import "./chunk-2ESISUFS.mjs";
import {
  caseSnapshotStore
} from "./chunk-QBGJHDBQ.mjs";
import {
  creditPath,
  readOperator,
  requireOperator,
  writeOperator
} from "./chunk-RRHNS5Y4.mjs";
import "./chunk-4A2BLHOK.mjs";
import "./chunk-QWSU7RHB.mjs";
import {
  inTransaction,
  openCaseDb,
  selectRows
} from "./chunk-ZCMHAJUC.mjs";
import {
  __toESM,
  caseRaw,
  external_exports,
  isRawName,
  localCase,
  localWorkspace,
  processPlace,
  require_dist
} from "./chunk-RYRE2OQG.mjs";

// src/indexing/cli.ts
import { execFileSync } from "node:child_process";

// src/indexing/command.ts
var import_yaml = __toESM(require_dist(), 1);
import { parseArgs } from "node:util";
import { createHash as createHash2 } from "node:crypto";
import { readFileSync } from "node:fs";

// src/indexing/dump.ts
import { DatabaseSync } from "node:sqlite";
function dumpCaseDb(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const tables = selectRows(
      db,
      external_exports.object({ name: external_exports.string() }),
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name"
    );
    const lines = [];
    for (const { name } of tables) {
      lines.push(`-- ${name}`);
      for (const row of db.prepare(`select * from "${name}" order by 1, 2`).all()) {
        lines.push(JSON.stringify({ ...row }));
      }
    }
    return `${lines.join("\n")}
`;
  } finally {
    db.close();
  }
}

// src/indexing/households.ts
var personRow = external_exports.object({
  id: external_exports.number(),
  scan_id: external_exports.number(),
  event_id: external_exports.number().nullable()
});
var eventRow = external_exports.object({ id: external_exports.number(), scan_id: external_exports.number(), main_person_id: external_exports.number() });
var tieRow = external_exports.object({ person_id: external_exports.number(), other_id: external_exports.number(), event_id: external_exports.number() });
function fillHouseholds(db) {
  const persons = selectRows(
    db,
    personRow,
    "select id, scan_id, event_id from person where event_id is null order by id"
  );
  if (persons.length === 0) return 0;
  const events = selectRows(
    db,
    eventRow,
    "select id, scan_id, main_person_id from event where main_person_id is not null order by main_person_id"
  );
  const all = selectRows(db, personRow, "select id, scan_id, event_id from person order by id");
  const stored = new Map(
    all.flatMap((person) => person.event_id === null ? [] : [[person.id, person.event_id]])
  );
  const scanOrder = [...new Set(all.map((p) => p.scan_id))];
  const eventOf = /* @__PURE__ */ new Map();
  let lastEvent;
  for (const scan of scanOrder) {
    const inScan = all.filter((p) => p.scan_id === scan);
    const heads = events.filter((e) => e.scan_id === scan);
    let current = lastEvent;
    for (const person of inScan) {
      const head = heads.find((e) => e.main_person_id === person.id);
      const known = stored.get(person.id);
      if (head !== void 0) current = head.id;
      else if (known !== void 0) current = known;
      if (current === void 0) throw new Error(`person ${String(person.id)} has no household`);
      eventOf.set(person.id, known ?? current);
    }
    lastEvent = heads.at(-1)?.id ?? lastEvent;
  }
  for (const tie of selectRows(
    db,
    tieRow,
    "select person_id, other_id, event_id from tie where event_id is not null"
  )) {
    const personEvent = stored.get(tie.person_id) ?? eventOf.get(tie.person_id);
    const otherEvent = stored.get(tie.other_id) ?? eventOf.get(tie.other_id);
    if (personEvent !== tie.event_id || otherEvent !== tie.event_id) {
      throw new Error(
        `tie of persons ${String(tie.person_id)} and ${String(tie.other_id)} is outside its household`
      );
    }
  }
  inTransaction(db, () => {
    const set = db.prepare("update person set event_id = ? where id = ? and event_id is null");
    for (const person of persons) {
      const event = eventOf.get(person.id);
      if (event !== void 0) set.run(event, person.id);
    }
  });
  return persons.length;
}

// src/indexing/merge.ts
var SHARED = ["repository", "source"];
var MAP_KIND_TABLE = {
  person: "person",
  event: "event",
  tie: "tie",
  place: "place",
  citation: "scan",
  layout: "layout",
  segment: "segment"
};
var VERIFICATION_KIND_TABLE = { person: "person" };
var BY_KIND = /* @__PURE__ */ new Set(["ddb_map", "verification"]);
var nameRow = external_exports.object({ name: external_exports.string() });
var columnRow = external_exports.object({ name: external_exports.string(), pk: external_exports.number() });
var foreignKeyRow = external_exports.object({ from: external_exports.string(), table: external_exports.string() });
function ident(name) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`unexpected identifier: ${name}`);
  return name;
}
function tableNames(db, schema) {
  return selectRows(
    db,
    nameRow,
    `select name from ${schema}.sqlite_master where type = 'table' and name not like 'sqlite_%' order by name`
  ).map((row) => row.name);
}
function columnsOf(db, schema, table) {
  return selectRows(
    db,
    columnRow,
    `select name, pk from pragma_table_info('${table}', '${schema}')`
  ).map((row) => row.name);
}
function scalar(db, sql) {
  return selectRows(db, external_exports.object({ n: external_exports.number() }), sql)[0]?.n ?? 0;
}
function mergeBanks(target, sourcePath) {
  target.prepare("attach database ? as src").run(sourcePath);
  try {
    const version = (schema) => external_exports.object({ user_version: external_exports.number() }).parse({
      ...target.prepare(`pragma ${schema}.user_version`).get()
    }).user_version;
    if (version("src") !== version("main")) {
      throw new Error("the banks have different schema versions: open both with the tool first");
    }
    return inTransaction(target, () => mergeAttached(target));
  } finally {
    target.exec("detach database src");
  }
}
function mergeAttached(db) {
  db.exec("pragma defer_foreign_keys = on");
  const tables = tableNames(db, "main").filter((t) => t !== "meta");
  const shared = new Set(SHARED);
  const offset = /* @__PURE__ */ new Map();
  for (const table of tables) {
    if (shared.has(table) || BY_KIND.has(table)) continue;
    offset.set(table, scalar(db, `select coalesce(max(id), 0) as n from main.${ident(table)}`));
  }
  const clash = scalar(
    db,
    "select count(*) as n from src.scan s join main.scan m on m.name = s.name"
  );
  if (clash > 0) throw new Error(`${String(clash)} scans of the source are already in the target`);
  const added = {};
  const skipped = {};
  const repoMap = mergeShared(db, "repository", [], added, skipped, /* @__PURE__ */ new Map());
  mergeShared(db, "source", ["repo_id"], added, skipped, repoMap);
  const order = dependencyOrder(
    db,
    tables.filter((t) => !shared.has(t) && !BY_KIND.has(t))
  );
  for (const table of order) {
    const columns = columnsOf(db, "main", table);
    const parents = new Map(
      selectRows(
        db,
        foreignKeyRow,
        `select "from", "table" from pragma_foreign_key_list('${table}', 'main')`
      ).map((row) => [row.from, row.table])
    );
    const own = offset.get(table) ?? 0;
    const select = columns.map((column) => {
      const quoted = `"${ident(column)}"`;
      if (column === "id") return `${quoted} + ${String(own)}`;
      const parent = parents.get(column);
      const shift = parent === void 0 ? void 0 : offset.get(parent);
      if (shift !== void 0) return `${quoted} + ${String(shift)}`;
      if (table === "sample" && column === "rank") {
        const base = scalar(db, "select coalesce(max(rank), 0) as n from main.sample");
        return `${quoted} + ${String(base)}`;
      }
      return quoted;
    });
    const verb = table === "dict_entry" ? "insert or ignore" : "insert";
    const before = scalar(db, `select count(*) as n from main.${table}`);
    const total = scalar(db, `select count(*) as n from src.${table}`);
    db.exec(
      `${verb} into main.${table} (${columns.map((c) => `"${c}"`).join(", ")})
       select ${select.join(", ")} from src.${table} order by id`
    );
    const now = scalar(db, `select count(*) as n from main.${table}`) - before;
    added[table] = now;
    if (now < total) skipped[table] = total - now;
  }
  const mapBefore = scalar(db, "select count(*) as n from main.ddb_map");
  for (const [kind, table] of Object.entries(MAP_KIND_TABLE)) {
    db.prepare(
      `insert or ignore into main.ddb_map (kind, local_id, ddb_id)
       select kind, local_id + ?, ddb_id from src.ddb_map where kind = ?`
    ).run(offset.get(table) ?? 0, kind);
  }
  added.ddb_map = scalar(db, "select count(*) as n from main.ddb_map") - mapBefore;
  const marksBefore = scalar(db, "select count(*) as n from main.verification");
  for (const [kind, table] of Object.entries(VERIFICATION_KIND_TABLE)) {
    db.prepare(
      `insert into main.verification (kind, entity_id, checked_at)
       select kind, entity_id + ?, checked_at from src.verification where kind = ?`
    ).run(offset.get(table) ?? 0, kind);
  }
  added.verification = scalar(db, "select count(*) as n from main.verification") - marksBefore;
  const broken = db.prepare("pragma foreign_key_check").all();
  if (broken.length > 0) throw new Error(`merge left ${String(broken.length)} broken references`);
  return { added, skipped };
}
function dependencyOrder(db, tables) {
  const parentsOf = new Map(
    tables.map((table) => [
      table,
      selectRows(
        db,
        foreignKeyRow,
        `select "from", "table" from pragma_foreign_key_list('${table}', 'main')`
      ).map((row) => row.table).filter((parent) => parent !== table && tables.includes(parent))
    ])
  );
  const done = [];
  const visit = (table, trail) => {
    if (done.includes(table)) return;
    if (trail.includes(table)) return;
    for (const parent of parentsOf.get(table) ?? []) visit(parent, [...trail, table]);
    done.push(table);
  };
  for (const table of tables) visit(table, []);
  return done;
}
function mergeShared(db, table, refColumns, added, skipped, refMap) {
  const columns = columnsOf(db, "main", table).filter((c) => c !== "id");
  const idMap = /* @__PURE__ */ new Map();
  const rows = db.prepare(`select * from src.${table} order by id`).all();
  let count = 0;
  for (const row of rows) {
    const values = columns.map((column) => {
      const value = row[column];
      if (refColumns.includes(column) && typeof value === "number") {
        return refMap.get(value) ?? value;
      }
      if (value === null || typeof value === "string" || typeof value === "number") return value;
      throw new Error(`unexpected value in ${table}.${column}`);
    });
    const oldId = Number(row.id);
    const where = columns.map((c) => `"${c}" is ?`).join(" and ");
    const found = selectRows(
      db,
      external_exports.object({ id: external_exports.number() }),
      `select id from main.${table} where ${where}`,
      values
    )[0];
    if (found !== void 0) {
      idMap.set(oldId, found.id);
      continue;
    }
    const result = db.prepare(
      `insert into main.${table} (${columns.map((c) => `"${c}"`).join(", ")}) values (${columns.map(() => "?").join(", ")})`
    ).run(...values);
    idMap.set(oldId, Number(result.lastInsertRowid));
    count += 1;
  }
  added[table] = count;
  if (count < rows.length) skipped[table] = rows.length - count;
  return idMap;
}

// src/indexing/sample.ts
import { createHash } from "node:crypto";

// src/indexing/constants.ts
var SAMPLE_SIZE = 20;

// src/indexing/sample.ts
var idRow = external_exports.object({ id: external_exports.number() });
function hashOf(seed, runId, id) {
  return createHash("sha256").update(`${seed}:${String(runId)}:${String(id)}`).digest("hex");
}
function sampleMentions(db, runId) {
  return selectRows(
    db,
    external_exports.object({ name_mention_id: external_exports.number() }),
    "select name_mention_id from sample where run_id = ? order by rank",
    [runId]
  ).map((row) => row.name_mention_id);
}
function buildSample(db, seed, runId, size = SAMPLE_SIZE) {
  if (selectRows(db, idRow, "select id from run where id = ?", [runId]).length === 0) {
    throw new Error(`unknown run ${String(runId)}`);
  }
  const existing = sampleMentions(db, runId);
  if (existing.length > 0) return existing;
  const candidates = selectRows(
    db,
    idRow,
    "select id from name_mention where kind = 'surname' and run_id = ? and segment_id in (select id from segment where polygon is not null)",
    [runId]
  );
  if (candidates.length === 0) {
    throw new Error(`run ${String(runId)} has no surname with a box to build a sample from`);
  }
  const picked = candidates.map((row) => ({ id: row.id, hash: hashOf(seed, runId, row.id) })).toSorted((a, b) => a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : a.id - b.id).slice(0, size);
  inTransaction(db, () => {
    const insert = db.prepare(
      "insert into sample (run_id, name_mention_id, rank) values (?, ?, ?)"
    );
    picked.forEach((item, i) => insert.run(runId, item.id, i + 1));
  });
  return picked.map((item) => item.id);
}

// src/read/image.ts
var PNG = [137, 80, 78, 71];
function imageSize(bytes) {
  if (bytes.length >= 24 && PNG.every((byte, index) => bytes[index] === byte)) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216) return jpegSize(bytes);
  throw new Error("the image is neither a png nor a jpeg");
}
function jpegSize(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 255) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === void 0) break;
    if (marker === 192 || marker === 193 || marker === 194) {
      return { height: view.getUint16(i + 5), width: view.getUint16(i + 7) };
    }
    if (marker === 216 || marker === 217 || marker >= 208 && marker <= 215) {
      i += 2;
      continue;
    }
    const length = view.getUint16(i + 2);
    if (length < 2) throw new Error("the jpeg is truncated");
    i += 2 + length;
  }
  throw new Error("the jpeg has no size");
}

// src/indexing/scans.ts
var scanListSchema = external_exports.array(
  external_exports.strictObject({
    /** Name of the scan; becomes the page of the citation. */
    name: external_exports.string().min(1),
    url: external_exports.string().min(1),
    width: external_exports.int().positive(),
    height: external_exports.int().positive(),
    md5: external_exports.string().length(32).optional()
  })
);
var scanDraftSchema = external_exports.array(
  external_exports.strictObject({
    name: external_exports.string().min(1),
    url: external_exports.string().min(1),
    width: external_exports.int().positive().optional(),
    height: external_exports.int().positive().optional(),
    md5: external_exports.string().length(32).optional()
  })
);
var SCAN_FILES = ["jpg", "jpeg", "png"];
function completeScans(input, raw, md5) {
  return scanDraftSchema.parse(input).map((scan) => {
    const { width, height } = scan;
    if (width !== void 0 && height !== void 0) return { ...scan, width, height };
    const file = SCAN_FILES.map((ext) => `${scan.name}.${ext}`).find(
      (name) => isRawName(name) && raw.has(name)
    );
    if (file === void 0)
      throw new Error(
        `scan ${scan.name}: no width and height, and no file ${scan.name}.jpg or .png among the raw files of the case`
      );
    const bytes = raw.read(file);
    const size = imageSize(bytes);
    return { ...scan, width: size.width, height: size.height, md5: scan.md5 ?? md5(bytes) };
  });
}
function addScans(db, input) {
  const scans = scanListSchema.parse(input);
  return inTransaction(db, () => {
    const insert = db.prepare(
      "insert or ignore into scan (name, url, width, height, md5) values (?, ?, ?, ?, ?)"
    );
    let added = 0;
    for (const scan of scans) {
      added += Number(
        insert.run(scan.name, scan.url, scan.width, scan.height, scan.md5 ?? null).changes
      );
    }
    return added;
  });
}

// src/indexing/command.ts
var USAGE = `usage: indexing <command> <case> [options]
  <case> is a case folder, or the key <archive>-<call number> of a case of the workspace
  (--workspace DIR, IMENNYK_WORKSPACE, or the nearest folder above with imennyk.yaml)
  operator [--set CREDIT]             print who runs the indexing, or set it (no case): one line of
                                      Markdown, e.g. "[Name](mailto:name@example.org)"; run-start needs it;
                                      inside a workspace it is contributor.credit of imennyk.yaml
  init                                create the case database
  scans <scans.json>                  add scans: [{name, url, width?, height?, md5?}]; without a size,
                                      the size and MD5 come from the file of the scan (raw/, scans.yaml)
  run-start --model M [--session S] [--effort E] [--sha SHA] [--note N]   print the run id
  ingest <run id> <reading.json>      write the reading of one scan
  sample <run id>                     build (once per run) and print the sample of its surname places
  hints [--kind given|patronymic|surname]   print the dictionary and the names already read in this case
                                      (under it the snapshots of Predok in <case>/dictionaries/, if any)
  source <S\u2026>                         add a source of the dictionary snapshots of the case (and its
                                      repository) to the bank with its id of Predok; print its local id
  source-add --repository R --callno C --title T --type K [--period P]   write a case Predok does
                                      not know yet (and its repository) into the bank by hand
  run-report <run id>                 print what the bank says about the run (counts, error rate)
  households                          give a household to persons of an old bank that has none (the loading into a database needs it)
  compact <run id> <file>             read a scan from the compact notation (references/document-types/confession.md) and ingest it
  merge <source case>                 add the bank of another case to this one (scans must differ)
  dump <file.sqlite>                  text dump for git diff (the first argument is the file)
every command takes -h, --help; every command but dump takes --json (one JSON object on stdout)
exit codes: 0 done, 1 error or unknown command, 3 operator not set up yet (operator)`;
var COMMAND_HELP = {
  operator: `usage: indexing operator [--set CREDIT] [--workspace DIR] [--json]
  Prints who runs the indexing; exit code 3 when it is not set up yet. --set writes the credit:
  one line of Markdown, in a workspace into contributor.credit of imennyk.yaml.`,
  init: `usage: indexing init <case> [--workspace DIR] [--json]
  Creates the case database (bank.sqlite), or brings an existing one to the current schema.`,
  scans: `usage: indexing scans <case> <scans.json> [--workspace DIR] [--json]
  Adds scans from a file: [{name, url, width?, height?, md5?}]. A scan without width and height
  gets them, and its MD5, from its file among the raw files of the case (<name>.jpg or .png in
  raw/, or in the folder of scans of the person named by scans.yaml in the case folder).`,
  "run-start": `usage: indexing run-start <case> --model M [--session S] [--effort E] [--sha SHA] [--note N] [--json]
  Starts a run and prints its id. Needs the operator (see \`indexing operator\`).`,
  ingest: `usage: indexing ingest <case> <run id> <reading.json> [--json]
  Validates and writes the reading of one scan; prints what was written (JSON).`,
  sample: `usage: indexing sample <case> <run id> [--json]
  Builds, once per run, the sample of its surname places.`,
  hints: `usage: indexing hints <case> [--kind given|patronymic|surname] [--json]
  Prints the dictionary and the names already read in the case (with --json: {"hints": text}).`,
  source: `usage: indexing source <case> <S\u2026> [--json]
  Adds a source of the dictionary snapshots of the case to the bank; prints its local id (JSON).`,
  "source-add": `usage: indexing source-add <case> --repository NAME --callno FOND/OPYS/SPRAVA --title TITLE
                  --type KIND [--period PERIOD] [--abbr ABBR] [--repository-type KIND]
                  [--repository-url URL] [--url URL] [--json]
  Writes a case Predok does not know yet, and its repository, into the bank; prints their local
  ids ({source, repository, added}). A case a dictionary snapshot of the case has is refused: take it
  with \`indexing source <case> <S\u2026>\`, so that the bank names it by its id of Predok.
  --repository  the full official name of the repository or its abbreviation (\u0414\u0410\u0416\u041E); a repository
                the snapshots know is taken from them, one of the bank with that name is reused
  --callno      as in ddb: fond/opys/sprava with slashes, e.g. 1/77/1234, \u0420-6129/15/138, 5//12
  --title       the title of the case without the call number and the archive
  --type        ${SOURCE_TYPES.join(", ")}
  --period      1850, 1850-03, 1850-03-05, or a span 1850..1852 (1850-1852); written in full days
  --repository-type  ${REPOSITORY_TYPES.join(", ")} (default archive)
  --url, --repository-url  http(s) addresses: the scans of the case, the site of the repository
  The same case (repository and call number) again gives the same ids with added: false; with
  another title, type or period it is refused.`,
  "run-report": `usage: indexing run-report <case> <run id> [--json]
  Prints what the bank says about the run: counts, sample, error rate (YAML; with --json, JSON).`,
  households: `usage: indexing households <case> [--json]
  Gives a household to the persons of an old bank that has none.`,
  compact: `usage: indexing compact <case> <run id> <file> [--json]
  Reads a scan from the compact notation and ingests it; prints {summary, result} (JSON).`,
  merge: `usage: indexing merge <case> <source case> [--json]
  Adds the bank of another case to this one (scans must differ).`,
  dump: `usage: indexing dump <file.sqlite> [--help]
  Prints the text dump of a bank for git diff. It has no --json: the dump is the output.`
};
function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
function requireArg(value, name) {
  if (value === void 0) throw new Error(`missing ${name}`);
  return value;
}
function runIdOf(value) {
  const id = Number(requireArg(value, "run id"));
  if (!Number.isInteger(id) || id < 1)
    throw new Error(`run id must be a whole number: ${String(value)}`);
  return id;
}
function main(argv, io) {
  const { positionals, values } = parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      model: { type: "string" },
      session: { type: "string" },
      effort: { type: "string" },
      sha: { type: "string" },
      note: { type: "string" },
      kind: { type: "string" },
      set: { type: "string" },
      repository: { type: "string" },
      abbr: { type: "string" },
      "repository-type": { type: "string" },
      "repository-url": { type: "string" },
      callno: { type: "string" },
      title: { type: "string" },
      type: { type: "string" },
      period: { type: "string" },
      url: { type: "string" },
      workspace: { type: "string" },
      help: { type: "boolean", short: "h" },
      json: { type: "boolean" }
    }
  });
  const [command, caseDir, arg] = positionals;
  if (values.help === true) {
    const help = command === void 0 ? void 0 : COMMAND_HELP[command];
    io.stdout(`${help ?? USAGE}
`);
    return 0;
  }
  const json = values.json === true;
  const print = (text, data) => {
    io.stdout(json ? `${JSON.stringify(data)}
` : text);
  };
  const warn = (warnings) => {
    if (!json) for (const warning of warnings) io.stderr(`warning: ${warning}
`);
  };
  const workspace = () => localWorkspace(values.workspace, io);
  if (command === "operator") {
    const here2 = workspace();
    if (values.set !== void 0) {
      const path = writeOperator(values.set, here2, io);
      print(`operator written to ${path}
`, { written: path });
      return 0;
    }
    const credit = readOperator(here2, io);
    if (credit === void 0) {
      const path = creditPath(here2, io);
      print(`not set up: ${path}
`, { credit: null, path });
      return 3;
    }
    print(`${credit}
`, { credit });
    return 0;
  }
  if (command === void 0 || caseDir === void 0) {
    io.stdout(`${USAGE}
`);
    return 1;
  }
  if (command === "dump") {
    if (json) throw new Error("dump has no --json: the dump is the output");
    io.stdout(dumpCaseDb(caseDir));
    return 0;
  }
  const here = workspace();
  const location = localCase(caseDir, here, io.cwd);
  const db = openCaseDb(location.bank);
  const seed = location.key;
  const base = () => loadBase(caseSnapshotStore(location.dir));
  switch (command) {
    case "init":
      db.prepare("insert or ignore into meta (key, value) values ('sample_seed', ?)").run(seed);
      print(`case database ready: ${location.bank}
`, { bank: location.bank });
      return 0;
    case "scans": {
      const scans = completeScans(
        readJson(requireArg(arg, "scans.json")),
        caseRaw(location.dir, location.raw),
        (bytes) => createHash2("md5").update(bytes).digest("hex")
      );
      const added = addScans(db, scans);
      print(`added ${String(added)} scans
`, { added });
      return 0;
    }
    case "run-start": {
      if (values.model === void 0) throw new Error("--model is required");
      const operator = requireOperator(here, io);
      const sha = values.sha ?? io.procedureSha();
      const id = startRun(db, {
        startedAt: io.now(),
        model: values.model,
        operator,
        ...values.session === void 0 ? {} : { session: values.session },
        ...values.effort === void 0 ? {} : { effort: values.effort },
        ...sha === void 0 ? {} : { procedureSha: sha },
        ...values.note === void 0 ? {} : { note: values.note }
      });
      print(`${String(id)}
`, { run: id });
      return 0;
    }
    case "ingest": {
      const file = positionals[3];
      const result = ingestReading(
        db,
        Number(requireArg(arg, "run id")),
        readJson(requireArg(file, "reading.json")),
        { base: base() }
      );
      io.stdout(`${JSON.stringify(result)}
`);
      warn(result.warnings);
      return 0;
    }
    case "sample": {
      const stored = selectRows(
        db,
        external_exports.object({ value: external_exports.string() }),
        "select value from meta where key = 'sample_seed'"
      )[0];
      const ids = buildSample(db, stored?.value ?? seed, runIdOf(arg));
      print(`sample: ${String(ids.length)} places
`, { places: ids.length });
      return 0;
    }
    case "compact": {
      const runId = Number(requireArg(arg, "run id"));
      const file = requireArg(positionals[3], "compact file");
      const { summary, result } = compactIntoRun(db, runId, readFileSync(file, "utf8"), {
        base: base()
      });
      io.stdout(`${JSON.stringify({ summary, result })}
`);
      warn(result.warnings);
      return 0;
    }
    case "merge": {
      const source = localCase(requireArg(arg, "source case"), here, io.cwd).bank;
      openCaseDb(source).close();
      io.stdout(`${JSON.stringify(mergeBanks(db, source))}
`);
      return 0;
    }
    case "hints": {
      const kind = parseNameKind(values.kind);
      const text = formatHints(
        caseHints(db, kind === void 0 ? { base: base() } : { kind, base: base() })
      );
      print(text, { hints: text });
      return 0;
    }
    case "source": {
      io.stdout(`${JSON.stringify(adoptSource(db, base(), requireArg(arg, "source id (S\u2026)")))}
`);
      return 0;
    }
    case "source-add": {
      const missing = ["repository", "callno", "title", "type"].filter(
        (name) => values[name] === void 0
      );
      if (missing.length > 0) {
        throw new Error(`source-add needs ${missing.map((name) => `--${name}`).join(", ")}`);
      }
      const added = addSource(db, base(), {
        repository: values.repository ?? "",
        callno: values.callno ?? "",
        title: values.title ?? "",
        type: values.type ?? "",
        ...values.abbr === void 0 ? {} : { abbr: values.abbr },
        ...values["repository-type"] === void 0 ? {} : { repositoryType: values["repository-type"] },
        ...values["repository-url"] === void 0 ? {} : { repositoryUrl: values["repository-url"] },
        ...values.period === void 0 ? {} : { period: values.period },
        ...values.url === void 0 ? {} : { url: values.url }
      });
      print(
        added.added ? `source ${String(added.source)} written (repository ${String(added.repository)})
` : `source ${String(added.source)} is already in the bank with the same fields
`,
        added
      );
      return 0;
    }
    case "households": {
      const persons = fillHouseholds(db);
      print(`${String(persons)} persons got a household
`, { persons });
      return 0;
    }
    case "run-report": {
      const summary = runSummary(db, Number(requireArg(arg, "run id")));
      print((0, import_yaml.stringify)(summary), summary);
      return 0;
    }
    default:
      io.stdout(`${USAGE}
`);
      return 1;
  }
}
function runIndexing(argv, io) {
  try {
    return main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    io.stderr(`${message}
`);
    if (argv.includes("--json")) {
      io.stdout(`${JSON.stringify({ error: "failed", message })}
`);
    }
    return 1;
  }
}

// src/indexing/cli.ts
function procedureSha() {
  try {
    const sha = execFileSync(
      "git",
      ["log", "-1", "--format=%H", "--", ":/skills/imennyk/references/workflow.md"],
      { encoding: "utf8", cwd: import.meta.dirname, stdio: ["ignore", "pipe", "ignore"] }
    ).trim();
    return sha === "" ? void 0 : sha;
  } catch {
    return void 0;
  }
}
process.exitCode = runIndexing(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => (/* @__PURE__ */ new Date()).toISOString(),
  procedureSha
});
