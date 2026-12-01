// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  SCHEMA_VERSION,
  inTransaction,
  selectRows
} from "./chunk-4BHDBNV4.mjs";
import {
  external_exports,
  localWorkspace,
  processPlace,
  resolveCaseArg,
  workspaceCase,
  workspaceCatalog
} from "./chunk-CRSMNZ72.mjs";

// src/search/cli.ts
import { performance } from "node:perf_hooks";

// src/search/command.ts
import { existsSync as existsSync2, statSync } from "node:fs";
import { DatabaseSync as DatabaseSync2 } from "node:sqlite";
import { parseArgs } from "node:util";

// src/search/source.ts
import { createHash } from "node:crypto";
var INDEX_FORMAT = 1;
var WORD_ATTRIBUTES = [
  "religion",
  "status",
  "occupation",
  "cause",
  "nationality",
  "nick",
  "marital",
  "origin",
  "address"
];
var text = external_exports.string().nullable();
var id = external_exports.number().int();
var PersonRow = external_exports.object({
  id,
  run_id: id,
  scan_id: id,
  scan_name: external_exports.string(),
  segment_id: id.nullable(),
  event_id: id.nullable(),
  given: text,
  patronymic: text,
  surname: text,
  age: text
});
var PlaceRow = external_exports.object({
  id,
  run_id: id,
  scan_id: id,
  scan_name: external_exports.string(),
  segment_id: id.nullable(),
  name: external_exports.string(),
  type: text
});
var EventRow = external_exports.object({
  id,
  run_id: id,
  scan_id: id,
  scan_name: external_exports.string(),
  segment_id: id.nullable(),
  type: external_exports.string(),
  main_person_id: id.nullable(),
  year: id.nullable(),
  date_from: text,
  date_to: text,
  reg_date: text,
  number: text,
  place: text
});
var SegmentRow = external_exports.object({
  id,
  run_id: id.nullable(),
  scan_id: id,
  scan_name: external_exports.string(),
  text: external_exports.string()
});
var MentionRow = external_exports.object({ person_id: id, text: external_exports.string() });
var DoubtRow = external_exports.object({
  person_id: id.nullable(),
  place_id: id.nullable(),
  read_text: text,
  variants: text
});
var DictRow = external_exports.object({ kind: external_exports.string(), word: external_exports.string(), canon: text });
var AttributeRow = external_exports.object({
  person_id: id.nullable(),
  event_id: id.nullable(),
  value: external_exports.string()
});
var BankVersionMismatch = class extends Error {
};
function schemaVersion(bank) {
  return external_exports.object({ user_version: external_exports.number() }).parse({ ...bank.prepare("pragma user_version").get() }).user_version;
}
function requireCurrentBank(bank) {
  const version = schemaVersion(bank);
  if (version !== SCHEMA_VERSION)
    throw new BankVersionMismatch(
      `the bank has schema version ${String(version)}, the index reads ${String(SCHEMA_VERSION)}: open it with the indexing tool first`
    );
}
var QUERIES = {
  persons: [
    PersonRow,
    `select p.id, p.run_id, p.scan_id, s.name as scan_name, p.segment_id, p.event_id,
            p.given, p.patronymic, p.surname, p.age
       from person p join scan s on s.id = p.scan_id order by p.id`
  ],
  places: [
    PlaceRow,
    `select p.id, p.run_id, p.scan_id, s.name as scan_name, p.segment_id, p.name, p.type
       from place p join scan s on s.id = p.scan_id order by p.id`
  ],
  events: [
    EventRow,
    `select e.id, e.run_id, e.scan_id, s.name as scan_name, e.segment_id, e.type, e.main_person_id,
            e.year, e.date_from, e.date_to, e.reg_date, e.number, pl.name as place
       from event e join scan s on s.id = e.scan_id left join place pl on pl.id = e.place_id
      order by e.id`
  ],
  segments: [
    SegmentRow,
    `select g.id, g.run_id, l.scan_id, s.name as scan_name, g.text
       from segment g join layout l on l.id = g.layout_id join scan s on s.id = l.scan_id
      where g.text is not null order by g.id`
  ],
  mentions: [MentionRow, "select person_id, text from name_mention order by person_id, id"],
  doubts: [
    DoubtRow,
    `select person_id, place_id, read_text, variants from doubt
      where (person_id is not null or place_id is not null)
        and (read_text is not null or variants is not null)
      order by id`
  ],
  dictionary: [
    DictRow,
    "select kind, word, canon from dict_entry where kind <> 'abbreviation' order by kind, word"
  ],
  attributes: [
    AttributeRow,
    `select person_id, event_id, value from attribute
      where (person_id is not null or event_id is not null)
        and type in (${WORD_ATTRIBUTES.map((type) => `'${type}'`).join(", ")})
      order by id`
  ]
};
var QUERY_NAMES = Object.keys(QUERIES).filter((name) => name in QUERIES);
function snapshot(bank, fn) {
  if (bank.isTransaction) return fn();
  bank.exec("begin");
  try {
    return fn();
  } finally {
    bank.exec("commit");
  }
}
function fingerprintOf(bank) {
  const hash = createHash("sha256");
  hash.update(`imennyk-search ${String(INDEX_FORMAT)} bank ${String(SCHEMA_VERSION)}
`);
  for (const name of QUERY_NAMES) {
    const statement = bank.prepare(QUERIES[name][1]);
    statement.setReturnArrays(true);
    hash.update(`${name}
${JSON.stringify(statement.all())}
`);
  }
  return hash.digest("hex");
}
function bankFingerprint(bank) {
  requireCurrentBank(bank);
  return snapshot(bank, () => fingerprintOf(bank));
}
function readBank(bank) {
  requireCurrentBank(bank);
  return snapshot(bank, () => {
    const read = (schema, sql) => bank.prepare(sql).all().map((raw) => schema.parse({ ...raw }));
    const rows = {
      persons: read(...QUERIES.persons),
      places: read(...QUERIES.places),
      events: read(...QUERIES.events),
      segments: read(...QUERIES.segments),
      mentions: read(...QUERIES.mentions),
      doubts: read(...QUERIES.doubts),
      dictionary: read(...QUERIES.dictionary),
      attributes: read(...QUERIES.attributes)
    };
    return { rows, fingerprint: fingerprintOf(bank) };
  });
}

// src/search/text.ts
var APOSTROPHES = /['ʼ’‘`´]/gu;
var MARKS = new RegExp("\\p{M}", "gu");
var WORD = /[\p{L}\p{N}]+/gu;
function words(text2) {
  const clean = text2.normalize("NFC").toLowerCase().replace(APOSTROPHES, "").replace(MARKS, "");
  return clean.match(WORD) ?? [];
}
var RULES = [
  ["szcz", "\u0161\u010D"],
  ["shch", "\u0161\u010D"],
  ["tsch", "\u010D"],
  ["sch", "\u0161"],
  ["cz", "\u010D"],
  ["ch", "\u010D"],
  ["sz", "\u0161"],
  ["sh", "\u0161"],
  ["rz", "\u017E"],
  ["zh", "\u017E"],
  ["kh", "x"],
  ["ts", "c"],
  ["tz", "c"],
  ["ph", "f"],
  ["ck", "k"],
  ["qu", "kv"],
  // Latin letters.
  ["a", "a"],
  ["b", "b"],
  ["c", "c"],
  ["d", "d"],
  ["e", "e"],
  ["f", "f"],
  ["g", "g"],
  ["h", "g"],
  ["i", "i"],
  ["j", "i"],
  ["k", "k"],
  ["l", "l"],
  ["\u0142", "l"],
  ["m", "m"],
  ["n", "n"],
  ["o", "o"],
  ["p", "p"],
  ["q", "k"],
  ["r", "r"],
  ["s", "s"],
  ["t", "t"],
  ["u", "u"],
  ["v", "v"],
  ["w", "v"],
  ["x", "ks"],
  ["y", "i"],
  ["z", "z"],
  ["\u017C", "\u017E"],
  ["\u017E", "\u017E"],
  ["\u010D", "\u010D"],
  ["\u0161", "\u0161"],
  ["\u017A", "z"],
  // Cyrillic letters, with the old ones of the documents.
  ["\u0430", "a"],
  ["\u0431", "b"],
  ["\u0432", "v"],
  ["\u0433", "g"],
  ["\u0491", "g"],
  ["\u0434", "d"],
  ["\u0435", "e"],
  ["\u0454", "ie"],
  ["\u0451", "io"],
  ["\u044D", "e"],
  ["\u0463", "e"],
  ["\u0436", "\u017E"],
  ["\u0437", "z"],
  ["\u0438", "i"],
  ["\u0456", "i"],
  ["\u0457", "ii"],
  ["\u0439", "i"],
  ["\u044B", "i"],
  ["\u0475", "i"],
  ["\u043A", "k"],
  ["\u043B", "l"],
  ["\u043C", "m"],
  ["\u043D", "n"],
  ["\u043E", "o"],
  ["\u043F", "p"],
  ["\u0440", "r"],
  ["\u0441", "s"],
  ["\u0442", "t"],
  ["\u0443", "u"],
  ["\u045E", "u"],
  ["\u0444", "f"],
  ["\u0473", "f"],
  ["\u0445", "x"],
  ["\u0446", "c"],
  ["\u0447", "\u010D"],
  ["\u0448", "\u0161"],
  ["\u0449", "\u0161\u010D"],
  ["\u044C", ""],
  ["\u044A", ""],
  ["\u044E", "iu"],
  ["\u044F", "ia"]
];
var LONGEST = Math.max(...RULES.map(([from]) => from.length));
var RULE = new Map(RULES);
function base(char) {
  return char.normalize("NFD").replace(MARKS, "");
}
function skeleton(word) {
  const known = SKELETONS.get(word);
  if (known !== void 0) return known;
  const result = computeSkeleton(word);
  if (SKELETONS.size >= SKELETON_CACHE) SKELETONS.clear();
  SKELETONS.set(word, result);
  return result;
}
var SKELETONS = /* @__PURE__ */ new Map();
var SKELETON_CACHE = 1e5;
function computeSkeleton(word) {
  const text2 = word.toLowerCase();
  let out = "";
  let at = 0;
  while (at < text2.length) {
    let matched = false;
    for (let size = Math.min(LONGEST, text2.length - at); size >= 1; size--) {
      const mapped = RULE.get(text2.slice(at, at + size));
      if (mapped !== void 0) {
        out += mapped;
        at += size;
        matched = true;
        break;
      }
    }
    if (matched) continue;
    const char = String.fromCodePoint(text2.codePointAt(at) ?? 0);
    const plain = base(char);
    out += RULE.get(plain) ?? plain;
    at += char.length;
  }
  return out.replace(/(.)\1+/gu, "$1").replace(/i(?=[aeou])/gu, "");
}
function indexedText(parts) {
  const all = parts.flatMap((part) => part === null || part === void 0 ? [] : words(part));
  return {
    words: all.join(" "),
    skeleton: all.map(skeleton).filter((s) => s !== "").join(" ")
  };
}
function matchQuery(query) {
  const terms = words(query).map((word) => {
    const skel = skeleton(word).replace(/i$/u, "");
    const exact = `words : "${word}" *`;
    return skel === "" ? exact : `(${exact} OR skeleton : "${skel}" *)`;
  });
  return terms.length === 0 ? void 0 : terms.join(" AND ");
}

// src/search/index.ts
var ENTRY_KINDS = ["person", "place", "event", "segment"];
var EVENT_NAMES = {
  birth: "\u043D\u0430\u0440\u043E\u0434\u0436\u0435\u043D\u043D\u044F",
  baptism: "\u0445\u0440\u0435\u0449\u0435\u043D\u043D\u044F",
  marriage: "\u0448\u043B\u044E\u0431",
  banns: "\u043E\u0433\u043E\u043B\u043E\u0448\u0435\u043D\u043D\u044F",
  divorce: "\u0440\u043E\u0437\u043B\u0443\u0447\u0435\u043D\u043D\u044F",
  death: "\u0441\u043C\u0435\u0440\u0442\u044C",
  burial: "\u043F\u043E\u0445\u043E\u0432\u0430\u043D\u043D\u044F",
  census: "\u043F\u0435\u0440\u0435\u043F\u0438\u0441",
  confession: "\u0441\u043F\u043E\u0432\u0456\u0434\u044C",
  residence: "\u043F\u0440\u043E\u0436\u0438\u0432\u0430\u043D\u043D\u044F",
  occupation: "\u0437\u0430\u043D\u044F\u0442\u0442\u044F",
  military: "\u0432\u0456\u0439\u0441\u044C\u043A\u043E\u0432\u0430 \u0441\u043B\u0443\u0436\u0431\u0430",
  emigration: "\u0435\u043C\u0456\u0433\u0440\u0430\u0446\u0456\u044F",
  education: "\u043E\u0441\u0432\u0456\u0442\u0430",
  property: "\u043C\u0430\u0439\u043D\u043E"
};
var PLACE_NAMES = {
  country: "\u043A\u0440\u0430\u0457\u043D\u0430",
  region: "\u0433\u0443\u0431\u0435\u0440\u043D\u0456\u044F",
  district: "\u043F\u043E\u0432\u0456\u0442",
  volost: "\u0432\u043E\u043B\u043E\u0441\u0442\u044C",
  parish: "\u043F\u0430\u0440\u0430\u0444\u0456\u044F",
  settlement: "\u0441\u0435\u043B\u043E",
  colony: "\u043A\u043E\u043B\u043E\u043D\u0456\u044F",
  hamlet: "\u0445\u0443\u0442\u0456\u0440",
  church: "\u0446\u0435\u0440\u043A\u0432\u0430",
  cemetery: "\u0446\u0432\u0438\u043D\u0442\u0430\u0440",
  street: "\u0432\u0443\u043B\u0438\u0446\u044F",
  building: "\u0431\u0443\u0434\u0438\u043D\u043E\u043A"
};
var DEFAULT_LIMIT = 50;
var SCHEMA = `
create table meta (key text primary key, value text not null) strict;
create table entry (
  id         integer primary key,
  kind       text not null check (kind in ('person', 'place', 'event', 'segment')),
  ref_id     integer not null,
  scan_id    integer not null,
  scan_name  text not null,
  segment_id integer,
  run_id     integer,
  label      text not null,
  unique (kind, ref_id)
) strict;
create virtual table entry_fts using fts5(
  words, skeleton, content = '', tokenize = 'unicode61 remove_diacritics 0'
);`;
function join(parts, separator = " ") {
  return parts.filter((part) => part !== null && part.trim() !== "").join(separator);
}
function group(rows, key) {
  const map = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const k = key(row);
    if (k === null) continue;
    const list = map.get(k);
    if (list === void 0) map.set(k, [row]);
    else list.push(row);
  }
  return map;
}
function dictionaryGroups(rows) {
  const canonOf = /* @__PURE__ */ new Map();
  const members = /* @__PURE__ */ new Map();
  const key = (kind, word) => `${kind}\0${word}`;
  for (const row of rows) {
    const canon = row.canon ?? row.word;
    canonOf.set(key(row.kind, row.word), canon);
    const set = members.get(key(row.kind, canon)) ?? /* @__PURE__ */ new Set([canon]);
    set.add(row.word);
    members.set(key(row.kind, canon), set);
  }
  return (kind, word) => {
    const canon = canonOf.get(key(kind, word)) ?? word;
    return [...members.get(key(kind, canon)) ?? []].filter((w) => w !== word).toSorted();
  };
}
function personName(p) {
  return join([p.given, p.patronymic, p.surname]);
}
function entries(rows) {
  const mentions = group(rows.mentions, (m) => m.person_id);
  const personDoubts = group(rows.doubts, (d) => d.person_id);
  const placeDoubts = group(rows.doubts, (d) => d.place_id);
  const personAttributes = group(rows.attributes, (a) => a.person_id);
  const eventAttributes = group(rows.attributes, (a) => a.event_id);
  const eventPersons = group(rows.persons, (p) => p.event_id);
  const persons = new Map(rows.persons.map((p) => [p.id, p]));
  const variants = dictionaryGroups(rows.dictionary);
  const doubtWords = (list) => (list ?? []).flatMap((d) => [d.read_text ?? "", d.variants ?? ""]);
  const out = [];
  for (const p of rows.persons) {
    const name = personName(p);
    out.push({
      kind: "person",
      ref: p.id,
      scan: p.scan_id,
      scanName: p.scan_name,
      segment: p.segment_id,
      run: p.run_id,
      label: join([name === "" ? "(\u0431\u0435\u0437 \u0456\u043C\u0435\u043D\u0456)" : name, p.age === null ? null : `(${p.age})`]),
      parts: [
        p.given,
        p.patronymic,
        p.surname,
        ...(mentions.get(p.id) ?? []).map((m) => m.text),
        ...doubtWords(personDoubts.get(p.id)),
        ...p.given === null ? [] : variants("given", p.given),
        ...p.patronymic === null ? [] : variants("patronymic", p.patronymic),
        ...p.surname === null ? [] : variants("surname", p.surname),
        ...(personAttributes.get(p.id) ?? []).map((a) => a.value)
      ]
    });
  }
  for (const p of rows.places) {
    out.push({
      kind: "place",
      ref: p.id,
      scan: p.scan_id,
      scanName: p.scan_name,
      segment: p.segment_id,
      run: p.run_id,
      label: p.name,
      parts: [
        p.name,
        ...variants("place", p.name),
        ...doubtWords(placeDoubts.get(p.id)),
        p.type,
        p.type === null ? null : PLACE_NAMES[p.type] ?? null
      ]
    });
  }
  for (const e of rows.events) {
    const main2 = e.main_person_id === null ? void 0 : persons.get(e.main_person_id);
    const typeName = EVENT_NAMES[e.type] ?? e.type;
    const when = e.year === null ? e.date_from : String(e.year);
    out.push({
      kind: "event",
      ref: e.id,
      scan: e.scan_id,
      scanName: e.scan_name,
      segment: e.segment_id,
      run: e.run_id,
      label: join(
        [
          join([typeName, when, e.number === null ? null : `\u2116 ${e.number}`]),
          e.place,
          main2 === void 0 ? null : personName(main2)
        ],
        ", "
      ),
      parts: [
        e.type,
        typeName,
        e.year === null ? null : String(e.year),
        e.date_from,
        e.date_to,
        e.reg_date,
        e.number,
        e.place,
        main2 === void 0 ? null : personName(main2),
        ...(eventPersons.get(e.id) ?? []).filter((p) => p.id !== main2?.id).map(personName),
        ...(eventAttributes.get(e.id) ?? []).map((a) => a.value)
      ]
    });
  }
  for (const g of rows.segments) {
    out.push({
      kind: "segment",
      ref: g.id,
      scan: g.scan_id,
      scanName: g.scan_name,
      segment: g.id,
      run: g.run_id,
      label: g.text,
      parts: [g.text]
    });
  }
  return out;
}
function buildIndex(bank, index) {
  const { rows, fingerprint } = readBank(bank);
  const all = entries(rows);
  const counts = { person: 0, place: 0, event: 0, segment: 0 };
  inTransaction(index, () => {
    index.exec(
      "drop table if exists entry_fts; drop table if exists entry; drop table if exists meta;"
    );
    index.exec(SCHEMA);
    const entry = index.prepare(
      `insert into entry (id, kind, ref_id, scan_id, scan_name, segment_id, run_id, label)
       values (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const fts = index.prepare("insert into entry_fts (rowid, words, skeleton) values (?, ?, ?)");
    all.forEach((e, i) => {
      const rowid = i + 1;
      entry.run(rowid, e.kind, e.ref, e.scan, e.scanName, e.segment, e.run, e.label);
      const text2 = indexedText(e.parts);
      fts.run(rowid, text2.words, text2.skeleton);
      counts[e.kind] += 1;
    });
    const meta = index.prepare("insert into meta (key, value) values (?, ?)");
    meta.run("format", String(INDEX_FORMAT));
    meta.run("fingerprint", fingerprint);
    meta.run("counts", JSON.stringify(counts));
  });
  const free = external_exports.object({ freelist_count: external_exports.number() }).parse({ ...index.prepare("pragma freelist_count").get() }).freelist_count;
  if (free > 0) index.exec("vacuum");
  return { fingerprint, counts };
}
var Counts = external_exports.object({
  person: external_exports.number().int(),
  place: external_exports.number().int(),
  event: external_exports.number().int(),
  segment: external_exports.number().int()
});
function readMeta(index) {
  const hasMeta = index.prepare("select 1 from sqlite_master where type = 'table' and name = 'meta'").get();
  if (hasMeta === void 0) return void 0;
  const values = new Map(
    selectRows(
      index,
      external_exports.object({ key: external_exports.string(), value: external_exports.string() }),
      "select key, value from meta"
    ).map((row) => [row.key, row.value])
  );
  const format = values.get("format");
  const fingerprint = values.get("fingerprint");
  if (format === void 0 || fingerprint === void 0) return void 0;
  const counts = Counts.safeParse(JSON.parse(values.get("counts") ?? "null"));
  return { format, fingerprint, counts: counts.success ? counts.data : null };
}
function indexState(bank, index) {
  const fingerprint = bankFingerprint(bank);
  const meta = index === void 0 ? void 0 : readMeta(index);
  if (meta === void 0) return { state: "missing", reason: null, fingerprint, counts: null };
  if (meta.format !== String(INDEX_FORMAT))
    return { state: "stale", reason: "format", fingerprint, counts: meta.counts };
  if (meta.fingerprint !== fingerprint)
    return { state: "stale", reason: "bank", fingerprint, counts: meta.counts };
  return { state: "fresh", reason: null, fingerprint, counts: meta.counts };
}
var HitRow = external_exports.object({
  kind: external_exports.enum(ENTRY_KINDS),
  ref_id: external_exports.number().int(),
  scan_id: external_exports.number().int(),
  scan_name: external_exports.string(),
  segment_id: external_exports.number().int().nullable(),
  run_id: external_exports.number().int().nullable(),
  label: external_exports.string(),
  rank: external_exports.number()
});
function limitOf(options) {
  const limit = options.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`limit must be a positive integer`);
  return limit;
}
function searchIndex(index, caseKey, query, options = {}) {
  const match = matchQuery(query);
  const limit = limitOf(options);
  if (match === void 0) return [];
  const kinds = options.kinds ?? [];
  const filter = kinds.length === 0 ? "" : `and e.kind in (${kinds.map(() => "?").join(", ")})`;
  const rows = selectRows(
    index,
    HitRow,
    `select e.kind, e.ref_id, e.scan_id, e.scan_name, e.segment_id, e.run_id, e.label,
            bm25(entry_fts, 10.0, 1.0) as rank
       from entry_fts join entry e on e.id = entry_fts.rowid
      where entry_fts match ? ${filter}
      order by rank, e.id
      limit ?`,
    [match, ...kinds, limit]
  );
  return rows.map((row) => ({
    kind: row.kind,
    case: caseKey,
    id: row.ref_id,
    label: row.label,
    scan: { id: row.scan_id, name: row.scan_name },
    segment: row.segment_id,
    run: row.run_id,
    rank: row.rank
  }));
}

// src/search/cases.ts
function withBank(cases, key, fn) {
  const bank = cases.openBank(key);
  try {
    return fn(bank);
  } finally {
    bank.close();
  }
}
function withIndex(store, key, fn) {
  const index = store.open(key);
  try {
    return fn(index);
  } finally {
    index.close();
  }
}
function caseState(cases, key) {
  return withBank(cases, key, (bank) => ({
    case: key,
    ...cases.indexes.has(key) ? withIndex(cases.indexes, key, (index) => indexState(bank, index)) : indexState(bank, void 0)
  }));
}
function buildCase(cases, key) {
  return withBank(cases, key, (bank) => ({
    case: key,
    ...withIndex(cases.indexes, key, (index) => buildIndex(bank, index))
  }));
}
function searchCases(cases, query, options) {
  const keys = (options.only ?? cases.keys).toSorted();
  for (const key of keys)
    if (!cases.keys.includes(key)) throw new Error(`no case with a bank \xAB${key}\xBB`);
  const built = [];
  const skipped = [];
  const found = [];
  for (const key of keys) {
    withBank(cases, key, (bank) => {
      const has = cases.indexes.has(key);
      const state = has ? withIndex(cases.indexes, key, (index) => indexState(bank, index)) : indexState(bank, void 0);
      if (state.state !== "fresh") {
        if (options.build === "never") {
          skipped.push({ case: key, ...state });
          return;
        }
        withIndex(cases.indexes, key, (index) => buildIndex(bank, index));
        built.push(key);
      }
      withIndex(cases.indexes, key, (index) => {
        searchIndex(index, key, query, options).forEach((hit, order) => {
          found.push({ hit, order });
        });
      });
    });
  }
  const hits = found.toSorted(
    (a, b) => a.hit.rank - b.hit.rank || (a.hit.case < b.hit.case ? -1 : a.hit.case > b.hit.case ? 1 : 0) || a.order - b.order
  ).slice(0, options.limit ?? DEFAULT_LIMIT).map((entry) => entry.hit);
  return { hits, built, skipped };
}

// src/search/fs.ts
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join as join2 } from "node:path";
import { DatabaseSync } from "node:sqlite";
var INDEX_DIR = ".index";
var INDEX_FILE = "search.sqlite";
function diskIndexStore(caseDir) {
  const dir = (key) => join2(caseDir(key), INDEX_DIR);
  const file = (key) => join2(dir(key), INDEX_FILE);
  return {
    has: (key) => existsSync(file(key)),
    open(key) {
      const folder = dir(key);
      mkdirSync(folder, { recursive: true });
      const ignore = join2(folder, ".gitignore");
      if (!existsSync(ignore))
        writeFileSync(ignore, "# Search index: rebuilt from the bank, never in git.\n*\n");
      return new DatabaseSync(file(key));
    },
    remove(key) {
      rmSync(dir(key), { recursive: true, force: true });
    }
  };
}

// src/search/command.ts
var HELP = {
  "": `usage: search <command> [options]
  build [case\u2026]       build the search indexes of the cases anew
  status [case\u2026]      say whether each index is fresh, stale or missing
  find <words\u2026>       search the cases: people, places, events, lines of transcription
  remove [case\u2026]      delete the search indexes of the cases

  A case is a case folder (path) or the key of a case of the workspace; without cases, every
  case of the workspace that has a bank. The index of a case is <case folder>/${INDEX_DIR}/${INDEX_FILE}:
  rebuilt from the bank, never the source of truth, and the folder keeps itself out of git.
  Every command takes --help, --json and --workspace <dir>.
  Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  build: `usage: search build [case\u2026] [--workspace DIR] [--json]
  Builds the index of each case from its bank, dropping what the index held. Prints what went in
  and how long it took. Writes nothing to the bank.`,
  status: `usage: search status [case\u2026] [--workspace DIR] [--json]
  For each case: fresh (built from the bank as it is), stale (the bank changed, or the index was
  built by another version) or missing.`,
  find: `usage: search find <words\u2026> [--case CASE]\u2026 [--kind KIND]\u2026 [--limit N] [--no-build]
                   [--workspace DIR] [--json]
  Finds records with all the words, each as the start of a word. Case, stress marks and the
  spelling in Cyrillic or Latin letters do not matter (\u041A\u043E\u0432\u0430\u043B\u044C\u0447\u0443\u043A = \u041A\u043E\u0432\u0430\u043B\u0447\u0443\u043A = Kowalczuk); the
  spelling as typed comes first.
  --case CASE   only this case (repeat for more); default: every case of the workspace
  --kind KIND   only person, place, event or segment (repeat for more)
  --limit N     at most N hits (default ${String(DEFAULT_LIMIT)})
  --no-build    do not build missing or stale indexes: name those cases and leave them out
                (by default they are built first, so no hit comes from an old index)`,
  remove: `usage: search remove [case\u2026] [--workspace DIR] [--json]
  Deletes the index folder (${INDEX_DIR}/) of each case. The bank stays as it is.`
};
var UsageError = class extends Error {
};
function locate(args, explicit, io) {
  const workspace = localWorkspace(explicit, io);
  if (args.length === 0) {
    if (workspace === void 0)
      throw new Error("no workspace here: name the cases or pass --workspace <dir>");
    const catalog = workspaceCatalog(workspace);
    return catalog.list().filter((key) => catalog.hasBank(key)).map((key) => workspaceCase(workspace, key));
  }
  const isDir = (path) => {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  };
  const locations = args.map((arg) => resolveCaseArg({ arg, cwd: io.cwd, workspace, isDir }));
  for (const location of locations)
    if (!existsSync2(location.bank)) throw new Error(`no bank in ${location.dir}`);
  const keys = locations.map((location) => location.key);
  const twin = keys.find((key, i) => keys.indexOf(key) !== i);
  if (twin !== void 0) throw new Error(`two cases have the folder name \xAB${twin}\xBB`);
  return locations;
}
function searchCasesOf(locations) {
  const byKey = new Map(locations.map((location) => [location.key, location]));
  const where = (key) => {
    const location = byKey.get(key);
    if (location === void 0) throw new Error(`no case \xAB${key}\xBB`);
    return location;
  };
  return {
    keys: locations.map((location) => location.key),
    openBank: (key) => new DatabaseSync2(where(key).bank, { readOnly: true }),
    indexes: diskIndexStore((key) => where(key).dir)
  };
}
function formatCounts(counts) {
  if (counts === null) return "";
  return `${String(counts.person)} persons, ${String(counts.place)} places, ${String(counts.event)} events, ${String(counts.segment)} lines`;
}
function formatState(state) {
  const why = state.reason === "bank" ? " (the bank changed)" : state.reason === "format" ? " (built by another version)" : "";
  const counts = state.state === "fresh" ? `  ${formatCounts(state.counts)}` : "";
  return `${state.case}  ${state.state}${why}${counts}
`;
}
function formatHit(hit) {
  const segment = hit.segment === null ? "" : `, segment ${String(hit.segment)}`;
  return `[${hit.kind}] ${hit.case}  ${hit.label}  (scan ${hit.scan.name}${segment})
`;
}
function parseKinds(values) {
  return (values ?? []).map((value) => {
    const kind = ENTRY_KINDS.find((k) => k === value);
    if (kind === void 0)
      throw new UsageError(`--kind must be one of ${ENTRY_KINDS.join(", ")}, got \xAB${value}\xBB`);
    return kind;
  });
}
function main(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
        workspace: { type: "string" },
        case: { type: "string", multiple: true },
        kind: { type: "string", multiple: true },
        limit: { type: "string" },
        "no-build": { type: "boolean" }
      }
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [command, ...args] = positionals;
  const json = values.json === true;
  const print = (text2, data) => {
    io.stdout(json ? `${JSON.stringify(data)}
` : text2);
  };
  if (command === void 0 || !(command in HELP) || command === "") {
    if (values.help === true && command === void 0) {
      io.stdout(`${HELP[""] ?? ""}
`);
      return;
    }
    throw new UsageError(command === void 0 ? "no command" : `unknown command \xAB${command}\xBB`);
  }
  if (values.help === true) {
    io.stdout(`${HELP[command] ?? ""}
`);
    return;
  }
  if (command !== "find" && (values.case ?? values.kind ?? values.limit) !== void 0)
    throw new UsageError(`--case, --kind and --limit go with find only`);
  if (command !== "find" && values["no-build"] === true)
    throw new UsageError(`--no-build goes with find only`);
  switch (command) {
    case "status": {
      const cases = searchCasesOf(locate(args, values.workspace, io));
      const states = cases.keys.map((key) => caseState(cases, key));
      print(states.map(formatState).join("") || "no cases with a bank\n", { cases: states });
      return;
    }
    case "build": {
      const cases = searchCasesOf(locate(args, values.workspace, io));
      const built = cases.keys.map((key) => {
        const start = io.now();
        const summary = buildCase(cases, key);
        return { ...summary, ms: Math.round(io.now() - start) };
      });
      print(
        built.map((b) => `${b.case}  built: ${formatCounts(b.counts)} in ${String(b.ms)} ms
`).join("") || "no cases with a bank\n",
        { cases: built }
      );
      return;
    }
    case "remove": {
      const cases = searchCasesOf(locate(args, values.workspace, io));
      const removed = cases.keys.filter((key) => cases.indexes.has(key));
      for (const key of cases.keys) cases.indexes.remove(key);
      print(removed.map((key) => `${key}  removed
`).join("") || "no indexes to remove\n", {
        removed
      });
      return;
    }
    case "find": {
      const query = args.join(" ");
      if (query.trim() === "") throw new UsageError("find needs words to look for");
      const limit = values.limit === void 0 ? DEFAULT_LIMIT : Number(values.limit);
      if (!Number.isInteger(limit) || limit < 1)
        throw new UsageError(`--limit must be a positive integer, got ${values.limit ?? ""}`);
      const cases = searchCasesOf(locate(values.case ?? [], values.workspace, io));
      const result = searchCases(cases, query, {
        kinds: parseKinds(values.kind),
        limit,
        build: values["no-build"] === true ? "never" : "missing-or-stale"
      });
      const lines = [
        ...result.built.map((key) => `${key}  index built
`),
        ...result.skipped.map((state) => `${state.case}  left out: index ${state.state}
`),
        ...result.hits.length === 0 ? ["nothing found\n"] : result.hits.map(formatHit)
      ];
      print(lines.join(""), { query, ...result });
      return;
    }
    default:
      throw new UsageError(`unknown command \xAB${command}\xBB`);
  }
}
function runSearch(argv, io) {
  try {
    main(argv, io);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    if (argv.includes("--json"))
      io.stdout(`${JSON.stringify({ error: usage ? "usage" : "failed", message })}
`);
    io.stderr(usage ? `${message}
${HELP[""] ?? ""}
` : `${message}
`);
    return usage ? 2 : 1;
  }
}

// src/search/cli.ts
process.exitCode = runSearch(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text2) => process.stdout.write(text2),
  stderr: (text2) => process.stderr.write(text2),
  now: () => performance.now()
});
