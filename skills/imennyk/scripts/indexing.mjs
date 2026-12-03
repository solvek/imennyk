// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  readingSchema
} from "./chunk-HXRM2XPA.mjs";
import {
  runSummary,
  startRun
} from "./chunk-U5EHR3VG.mjs";
import {
  caseSnapshotStore,
  ddbNumber,
  parseSnapshot,
  pullIndex
} from "./chunk-YVG7N32F.mjs";
import {
  creditPath,
  readOperator,
  requireOperator,
  writeOperator
} from "./chunk-GY5RVXHO.mjs";
import {
  markupPlacer,
  modelLines
} from "./chunk-KJQVJ3YW.mjs";
import {
  layoutOriginOf,
  rectShape
} from "./chunk-QWSU7RHB.mjs";
import {
  inTransaction,
  openCaseDb,
  selectRows
} from "./chunk-MO7PCADM.mjs";
import {
  __toESM,
  external_exports,
  localCase,
  localWorkspace,
  processPlace,
  require_dist
} from "./chunk-DPMAV2L7.mjs";

// src/indexing/cli.ts
import { execFileSync } from "node:child_process";

// src/indexing/command.ts
var import_yaml = __toESM(require_dist(), 1);
import { parseArgs } from "node:util";
import { readFileSync } from "node:fs";

// src/indexing/source.ts
var SOURCE_TYPES = [
  "register",
  "census",
  "confession",
  "military",
  "notarial",
  "tree",
  "list",
  "book",
  "periodical",
  "gravestone",
  "website",
  "other"
];
var REPOSITORY_TYPES = [
  "archive",
  "library",
  "church",
  "museum",
  "website",
  "collection",
  "forum",
  "community",
  "blog",
  "service",
  "dna",
  "reference"
];
var pad = (n, width = 2) => String(n).padStart(width, "0");
function bounds(text2) {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/u.exec(text2);
  if (match === null) return void 0;
  const year = Number(match[1]);
  if (match[2] === void 0) return { from: `${pad(year, 4)}-01-01`, to: `${pad(year, 4)}-12-31` };
  const month = Number(match[2]);
  if (month < 1 || month > 12) return void 0;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const head = `${pad(year, 4)}-${pad(month)}`;
  if (match[3] === void 0) return { from: `${head}-01`, to: `${head}-${pad(last)}` };
  const day = Number(match[3]);
  if (day < 1 || day > last) return void 0;
  return { from: `${head}-${pad(day)}`, to: `${head}-${pad(day)}` };
}
function parsePeriod(text2) {
  const years = /^(\d{4})-(\d{4})$/u.exec(text2);
  const [start, end] = years === null ? text2.includes("..") ? text2.split("..") : [text2, text2] : [years[1], years[2]];
  const from = start === void 0 ? void 0 : bounds(start);
  const to = end === void 0 ? void 0 : bounds(end);
  if (from === void 0 || to === void 0) {
    throw new Error(
      `the period is a year, a month or a day (1850, 1850-03, 1850-03-05) or a span 1850..1852: ${text2}`
    );
  }
  if (from.from > to.to) throw new Error(`the period ends before it starts: ${text2}`);
  return { from: from.from, to: to.to };
}
function periodOf(from, to) {
  const bound = (text2) => {
    if (text2 === null) return void 0;
    const days = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/u.test(text2) ? bounds(text2) : void 0;
    if (days === void 0) {
      throw new Error(`a bound of the period is not a year, a month or a day: \xAB${text2}\xBB`);
    }
    return days;
  };
  const start = bound(from)?.from ?? null;
  const end = bound(to)?.to ?? null;
  if (start !== null && end !== null && start > end) {
    throw new Error(`the period ends before it starts: ${String(from)}..${String(to)}`);
  }
  return { from: start, to: end };
}
function normalizeCallno(text2) {
  const parts = text2.split("/");
  const well = parts.length >= 3 && parts.length <= 4 && parts.every((part) => !/\s/u.test(part)) && parts[0] !== "" && parts[2] !== "" && (parts[3] === void 0 || parts[3] !== "");
  if (!well) {
    throw new Error(
      `a call number is fond/opys/sprava with slashes and no spaces, e.g. 1/77/1234 or 5//12: ${text2}`
    );
  }
  return parts.map((part) => /^\d+$/u.test(part) ? String(Number(part)) : part).join("/");
}
var optionalUrl = external_exports.string().regex(/^https?:\/\/\S+$/u, "an address is http(s)://\u2026").optional();
var text = (what) => external_exports.string().transform((value) => value.trim()).pipe(external_exports.string().min(1, `the ${what} is empty`));
var SourceInput = external_exports.strictObject({
  /** The name or the abbreviation of the repository. */
  repository: text("repository"),
  abbr: text("abbreviation").optional(),
  repositoryType: external_exports.string().refine((value) => REPOSITORY_TYPES.some((type) => type === value), {
    message: `a repository type is one of ${REPOSITORY_TYPES.join(", ")}`
  }).default("archive"),
  repositoryUrl: optionalUrl,
  callno: external_exports.string().transform((value, ctx) => {
    try {
      return normalizeCallno(value.trim());
    } catch (error) {
      ctx.addIssue({ code: "custom", message: error instanceof Error ? error.message : value });
      return external_exports.NEVER;
    }
  }),
  title: text("title"),
  type: external_exports.string().refine((value) => SOURCE_TYPES.some((type) => type === value), {
    message: `a source type is one of ${SOURCE_TYPES.join(", ")}`
  }),
  period: external_exports.string().optional(),
  url: optionalUrl
});
var same = (a, b) => a.toLowerCase() === b.toLowerCase();
var storedSource = external_exports.object({
  id: external_exports.number(),
  type: external_exports.string(),
  title: external_exports.string(),
  period_from: external_exports.string().nullable(),
  period_to: external_exports.string().nullable(),
  url: external_exports.string().nullable()
});
function snapshotRepository(base, name) {
  const hits = base.repositories.filter(
    (r) => same(r.form, name) || r.abbr !== null && same(r.abbr, name)
  );
  return hits.length === 1 ? hits[0] : void 0;
}
var bankRepositoryRow = external_exports.object({
  id: external_exports.number(),
  name: external_exports.string(),
  abbr: external_exports.string().nullable(),
  ddb_id: external_exports.number().nullable()
});
function bankRepositories(db, names) {
  return selectRows(
    db,
    bankRepositoryRow,
    `select r.id, r.name, r.abbr,
            (select min(m.ddb_id) from ddb_map m where m.kind = 'repository' and m.local_id = r.id)
              as ddb_id
       from repository r order by r.id`
  ).filter(
    (row) => names.some((name) => same(row.name, name) || row.abbr !== null && same(row.abbr, name))
  );
}
function takeSnapshotRepository(db, repository) {
  const number = ddbNumber(repository.id);
  const mapped = number === void 0 ? void 0 : selectRows(
    db,
    external_exports.object({ local_id: external_exports.number() }),
    "select local_id from ddb_map where kind = 'repository' and ddb_id = ? order by local_id",
    [number]
  )[0]?.local_id;
  if (mapped !== void 0) return { id: mapped };
  const map = (id2) => {
    if (number === void 0) return;
    db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('repository', ?, ?)").run(
      id2,
      number
    );
  };
  const namesakes = bankRepositories(
    db,
    repository.abbr === null ? [repository.form] : [repository.form, repository.abbr]
  );
  const free = namesakes.find((row) => row.ddb_id === null || number === void 0);
  if (free !== void 0) {
    map(free.id);
    return { id: free.id };
  }
  const id = Number(
    db.prepare("insert into repository (type, name, abbr, url) values (?, ?, ?, ?)").run(repository.type ?? "archive", repository.form, repository.abbr, repository.url).lastInsertRowid
  );
  map(id);
  const namesake = namesakes[0]?.id;
  return namesake === void 0 ? { id } : { id, namesake };
}
function addSource(db, base, input) {
  const parsed = SourceInput.safeParse(input);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
  }
  const wanted = parsed.data;
  const period = wanted.period === void 0 ? void 0 : parsePeriod(wanted.period);
  const known = snapshotRepository(base, wanted.repository);
  if (known !== void 0) {
    const twin = base.sources.find(
      (s) => s.repository === known.id && s.callno !== null && (() => {
        try {
          return normalizeCallno(s.callno) === wanted.callno;
        } catch {
          return false;
        }
      })()
    );
    if (twin !== void 0) {
      throw new Error(
        `Predok already has this case: ${twin.id} \xAB${twin.form}\xBB; take it with \`indexing source <case> ${twin.id}\``
      );
    }
  }
  return inTransaction(db, () => {
    const repository = known === void 0 ? bankRepositories(db, [wanted.repository])[0]?.id ?? Number(
      db.prepare("insert into repository (type, name, abbr, url) values (?, ?, ?, ?)").run(
        wanted.repositoryType,
        wanted.repository,
        wanted.abbr ?? null,
        wanted.repositoryUrl ?? null
      ).lastInsertRowid
    ) : takeSnapshotRepository(db, known).id;
    const existing = selectRows(
      db,
      storedSource,
      `select id, type, title, period_from, period_to, url from source
        where repo_id = ? and callno = ? order by id limit 1`,
      [repository, wanted.callno]
    )[0];
    if (existing !== void 0) {
      const differ = [
        existing.title === wanted.title ? void 0 : "title",
        existing.type === wanted.type ? void 0 : "type",
        existing.period_from === (period?.from ?? null) && existing.period_to === (period?.to ?? null) ? void 0 : "period",
        wanted.url === void 0 || existing.url === wanted.url ? void 0 : "url"
      ].filter((field) => field !== void 0);
      if (differ.length > 0) {
        throw new Error(
          `the case ${wanted.callno} is already in the bank (source ${String(existing.id)}) with another ${differ.join(", ")}`
        );
      }
      return { source: existing.id, repository, added: false };
    }
    const source = Number(
      db.prepare(
        `insert into source (repo_id, type, period_from, period_to, title, callno, url)
           values (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        repository,
        wanted.type,
        period?.from ?? null,
        period?.to ?? null,
        wanted.title,
        wanted.callno,
        wanted.url ?? null
      ).lastInsertRowid
    );
    return { source, repository, added: true };
  });
}

// src/read/dictionary.ts
function foldName(value) {
  return value.normalize("NFKD").replace(new RegExp("\\p{M}", "gu"), "").replace(/['’ʼ`\- ]/gu, "").toLowerCase();
}

// src/dictionary/bank.ts
var placeRow = external_exports.object({ id: external_exports.number(), name: external_exports.string(), type: external_exports.string().nullable() });
var canonRow = external_exports.object({ canon: external_exports.string() });
function matchPlace(base, name, type, canon) {
  const keys = /* @__PURE__ */ new Set([foldName(name)]);
  if (canon !== null) keys.add(foldName(canon));
  const hits = base.places.filter(
    (place) => (type === null || place.type === null || place.type === type) && [place.form, ...place.variants].some((word) => keys.has(foldName(word)))
  );
  return hits.length === 1 ? hits[0] : void 0;
}
function mapPlaces(db, base, runId, scanId) {
  if (base.places.length === 0) return 0;
  const places = selectRows(
    db,
    placeRow,
    `select id, name, type from place p
      where run_id = ? and scan_id = ?
        and not exists (select 1 from ddb_map m where m.kind = 'place' and m.local_id = p.id)
      order by id`,
    [runId, scanId]
  );
  let mapped = 0;
  for (const place of places) {
    const canon = selectRows(
      db,
      canonRow,
      "select canon from dict_entry where kind = 'place' and word = ? and canon is not null",
      [place.name]
    )[0]?.canon ?? null;
    const hit = matchPlace(base, place.name, place.type, canon);
    const number = hit === void 0 ? void 0 : ddbNumber(hit.id);
    if (number === void 0) continue;
    db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('place', ?, ?)").run(
      place.id,
      number
    );
    mapped += 1;
  }
  return mapped;
}
function localByNumber(db, kind, number) {
  return selectRows(
    db,
    external_exports.object({ local_id: external_exports.number() }),
    "select local_id from ddb_map where kind = ? and ddb_id = ? order by local_id",
    [kind, number]
  )[0]?.local_id;
}
function adoptSource(db, base, id) {
  const source = base.sources.find((candidate) => candidate.id === id);
  if (source === void 0)
    throw new Error(`no source ${id} in the dictionary snapshots of the case`);
  const sourceNumber = ddbNumber(source.id);
  if (sourceNumber === void 0) throw new Error(`not a public id of a source: ${id}`);
  const known = localByNumber(db, "source", sourceNumber);
  if (known !== void 0) {
    const repo = selectRows(
      db,
      external_exports.object({ repo_id: external_exports.number().nullable() }),
      "select repo_id from source where id = ?",
      [known]
    )[0];
    return { source: known, repository: repo?.repo_id ?? null, added: false };
  }
  let period;
  try {
    period = source.period === null ? void 0 : periodOf(source.period[0], source.period[1]);
  } catch (error) {
    throw new Error(
      `the period of ${source.id} in the snapshot cannot be written: ${error instanceof Error ? error.message : "?"}`,
      { cause: error }
    );
  }
  const repository = source.repository === null ? void 0 : base.repositories.find((candidate) => candidate.id === source.repository);
  const taken = repository === void 0 || ddbNumber(repository.id) === void 0 ? void 0 : takeSnapshotRepository(db, repository);
  const repositoryId = taken?.id ?? null;
  const sourceId = Number(
    db.prepare(
      `insert into source (repo_id, type, period_from, period_to, title, callno, url)
         values (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      repositoryId,
      source.type ?? "other",
      period?.from ?? null,
      period?.to ?? null,
      source.form,
      source.callno,
      source.url
    ).lastInsertRowid
  );
  db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('source', ?, ?)").run(
    sourceId,
    sourceNumber
  );
  const adopted = { source: sourceId, repository: repositoryId, added: true };
  return taken?.namesake === void 0 ? adopted : { ...adopted, namesake: taken.namesake };
}

// src/dictionary/base.ts
function storedSnapshots(store) {
  const index = pullIndex(store);
  return Object.keys(index.pulls).toSorted().flatMap((key) => {
    const entry = index.pulls[key];
    if (entry === void 0 || !store.has(entry.file)) return [];
    return [parseSnapshot(store.read(entry.file))];
  });
}
function baseOf(snapshots) {
  const surnames = /* @__PURE__ */ new Map();
  const places = /* @__PURE__ */ new Map();
  const repositories = /* @__PURE__ */ new Map();
  const sources = /* @__PURE__ */ new Map();
  for (const snapshot of snapshots) {
    for (const surname of snapshot.surnames) {
      const known = surnames.get(surname.form);
      surnames.set(
        surname.form,
        known === void 0 ? surname : {
          form: surname.form,
          variants: [.../* @__PURE__ */ new Set([...known.variants, ...surname.variants])],
          n: known.n + surname.n,
          places: [.../* @__PURE__ */ new Set([...known.places, ...surname.places])]
        }
      );
    }
    for (const place of snapshot.places) if (!places.has(place.id)) places.set(place.id, place);
    for (const repository of snapshot.repositories) {
      if (!repositories.has(repository.id)) repositories.set(repository.id, repository);
    }
    for (const source of snapshot.sources) {
      if (!sources.has(source.id)) sources.set(source.id, source);
    }
  }
  return {
    surnames: [...surnames.values()],
    places: [...places.values()],
    repositories: [...repositories.values()],
    sources: [...sources.values()]
  };
}
function loadBase(store) {
  return baseOf(storedSnapshots(store));
}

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

// src/indexing/hints.ts
var NAME_KINDS = ["given", "patronymic", "surname"];
function parseNameKind(value) {
  if (value === void 0) return void 0;
  const kind = NAME_KINDS.find((candidate) => candidate === value);
  if (kind === void 0) {
    throw new Error(`kind must be given, patronymic or surname: ${value}`);
  }
  return kind;
}
var dictionaryRow = external_exports.object({
  kind: external_exports.string(),
  word: external_exports.string(),
  canon: external_exports.string().nullable(),
  note: external_exports.string().nullable()
});
var nameRow = external_exports.object({ text: external_exports.string(), count: external_exports.number() });
function baseHints(base, kind) {
  const hints = [];
  const add = (hintKind, form, variants, note) => {
    hints.push({ kind: hintKind, word: form, canon: null, note, origin: "predok" });
    for (const variant of variants) {
      if (variant !== form) {
        hints.push({ kind: hintKind, word: variant, canon: form, note, origin: "predok" });
      }
    }
  };
  if (kind === void 0 || kind === "surname") {
    for (const surname of base.surnames) add("surname", surname.form, surname.variants, "Predok");
  }
  if (kind === void 0) {
    for (const place of base.places) {
      add("place", place.form, place.variants, `Predok ${place.id} ${place.type ?? ""}`.trim());
    }
  }
  return hints;
}
function caseHints(db, options = {}) {
  const kinds = options.kind === void 0 ? NAME_KINDS : [options.kind];
  const own = selectRows(
    db,
    dictionaryRow,
    `select kind, word, canon, note from dict_entry
      ${options.kind === void 0 ? "" : "where kind = ?"} order by kind, word`,
    options.kind === void 0 ? [] : [options.kind]
  );
  const names = kinds.flatMap(
    (kind) => (
      // `kind` is one of the three column names of `person`, never user text.
      selectRows(
        db,
        nameRow,
        `select ${kind} as text, count(*) as count from person where ${kind} is not null
        group by ${kind} order by count(*) desc, ${kind}`
      ).map((row) => ({ kind, text: row.text, count: row.count }))
    )
  );
  const taken = new Set(own.map((entry) => `${entry.kind}	${entry.word}`));
  const below = options.base === void 0 ? [] : baseHints(options.base, options.kind);
  const seen = /* @__PURE__ */ new Set();
  const dictionary = [...own];
  for (const entry of below) {
    const key = `${entry.kind}	${entry.word}`;
    if (taken.has(key) || seen.has(key)) continue;
    seen.add(key);
    dictionary.push(entry);
  }
  return { dictionary, names };
}
var KIND_TITLES = {
  given: "Given names",
  patronymic: "Patronymics",
  surname: "Surnames"
};
function formatHints(hints) {
  const lines = [`# Case dictionary (${String(hints.dictionary.length)})`];
  for (const entry of hints.dictionary) {
    lines.push([entry.kind, entry.word, entry.canon ?? "", entry.note ?? ""].join("	"));
  }
  for (const kind of NAME_KINDS) {
    const names = hints.names.filter((name) => name.kind === kind);
    if (names.length === 0) continue;
    lines.push("", `# ${KIND_TITLES[kind]}, distinct: ${String(names.length)}`);
    for (const name of names) lines.push(`${String(name.count)}	${name.text}`);
  }
  return `${lines.join("\n")}
`;
}

// src/indexing/compact.ts
var JOIN = " / ";
var ON_LINE = 0.5;
function overlap(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
function bindToMarkup(households, doubts, model, extras, textLines) {
  const byId = new Map(model.map((line) => [line.id, line]));
  const named = (id, at) => {
    const line = byId.get(id);
    if (line === void 0) fail(at, `the model's markup of the scan has no line #${String(id)}`);
    return line;
  };
  const lines = [];
  const pushed = /* @__PURE__ */ new Map();
  const taken = /* @__PURE__ */ new Map();
  for (const household of households) {
    for (const member of household.members) {
      const extra = extras.get(member);
      if (extra?.segment === void 0) continue;
      named(extra.segment, extra.at);
      const owner = taken.get(extra.segment);
      if (owner !== void 0 && owner !== household.key) {
        fail(extra.at, `line #${String(extra.segment)} is already a line of another household`);
      }
      taken.set(extra.segment, household.key);
    }
  }
  const push = (line, at, text2) => {
    const known = pushed.get(line.key);
    if (known === void 0) {
      const added = { ...line, at, ...text2 === void 0 ? {} : { text: text2 } };
      pushed.set(line.key, added);
      lines.push(added);
    } else if (text2 !== void 0) {
      known.text = known.text === void 0 ? text2 : `${known.text}${JOIN}${text2}`;
    }
  };
  for (const household of households) {
    const own = [];
    for (const member of household.members) {
      const row = member.box;
      if (row === void 0) continue;
      const extra = extras.get(member);
      let best = extra?.segment === void 0 ? void 0 : named(extra.segment, extra.at);
      if (best === void 0) {
        let bestArea = 0;
        for (const line of model) {
          const owner = taken.get(line.id);
          if (owner !== void 0 && owner !== household.key) continue;
          const area = overlap(row, line);
          if (area > bestArea && area >= ON_LINE * Math.min(row.w * row.h, line.w * line.h)) {
            best = line;
            bestArea = area;
          }
        }
      }
      let key;
      if (best === void 0) {
        key = `r-${member.key}`;
        push({ key, box: row }, extra?.at ?? 0, extra?.text);
      } else {
        key = `m${String(best.id)}`;
        taken.set(best.id, household.key);
        push({ key, segment: best.id }, extra?.at ?? 0, extra?.text);
      }
      if (!own.includes(key)) own.push(key);
      member.line = key;
      delete member.box;
    }
    if (own.length > 0) household.lines = own;
    delete household.box;
  }
  for (const doubt of doubts) delete doubt.box;
  textLines.forEach((textLine, index) => {
    let best;
    if (textLine.segment !== void 0) {
      best = named(textLine.segment, textLine.at);
      if (taken.has(best.id)) {
        fail(textLine.at, `line #${String(best.id)} is a line of a household`);
      }
    } else if (textLine.box !== void 0) {
      const row = textLine.box;
      let bestArea = 0;
      for (const line of model) {
        if (taken.has(line.id)) continue;
        const area = overlap(row, line);
        if (area > bestArea && area >= ON_LINE * Math.min(row.w * row.h, line.w * line.h)) {
          best = line;
          bestArea = area;
        }
      }
    }
    if (best === void 0) {
      push(
        {
          key: `t${String(index + 1)}`,
          ...textLine.box === void 0 ? {} : { box: textLine.box }
        },
        textLine.at,
        textLine.text
      );
    } else {
      push({ key: `m${String(best.id)}`, segment: best.id }, textLine.at, textLine.text);
    }
  });
  return order(lines);
}
function plainLines(households, extras, textLines) {
  const lines = [];
  for (const household of households) {
    for (const member of household.members) {
      const extra = extras.get(member);
      if (extra?.segment !== void 0) {
        fail(extra.at, `\xAB#${String(extra.segment)}\xBB: the scan has no markup of the model to name`);
      }
      if (extra?.text === void 0 || member.box === void 0) continue;
      const key = `r-${member.key}`;
      lines.push({ key, box: member.box, text: extra.text, at: extra.at });
      member.line = key;
    }
  }
  textLines.forEach((textLine, index) => {
    if (textLine.segment !== void 0) {
      fail(
        textLine.at,
        `\xAB#${String(textLine.segment)}\xBB: the scan has no markup of the model to name`
      );
    }
    lines.push({
      key: `t${String(index + 1)}`,
      ...textLine.box === void 0 ? {} : { box: textLine.box },
      text: textLine.text,
      at: textLine.at
    });
  });
  return order(lines);
}
function order(lines) {
  return lines.toSorted((a, b) => a.at - b.at).map((line) => {
    const { key, segment, box, text: text2 } = line;
    return {
      key,
      ...segment === void 0 ? {} : { segment },
      ...box === void 0 ? {} : { box },
      ...text2 === void 0 ? {} : { text: text2 }
    };
  });
}
var ROW_HEIGHT = 92;
function fail(line, message) {
  throw new Error(`line ${String(line)}: ${message}`);
}
function opt(value) {
  const text2 = value?.trim();
  return text2 === void 0 || text2 === "" ? void 0 : text2;
}
function compactToReading(text2, options) {
  let scan;
  let year;
  const places = [];
  let currentPlace;
  const cols = /* @__PURE__ */ new Map();
  let page;
  let section;
  let pendingCont;
  let pendingHouse;
  const scanNotes = [];
  const households = [];
  const doubts = [];
  const counters = { m: options.start.m, f: options.start.f };
  let last;
  let current;
  let continued = false;
  let persons = 0;
  const extras = /* @__PURE__ */ new Map();
  const textLines = [];
  let awaiting;
  const rowBox = (n, yFrom, yTo, xs) => {
    if (page === void 0 || !cols.has(page)) fail(n, "a row needs `cols` and `page` before it");
    const [x0, x1] = xs ?? cols.get(page) ?? [0, 0];
    const centre = (yFrom + yTo) / 2;
    const half = Math.max(ROW_HEIGHT / 2, (yTo - yFrom) / 2 + 10);
    return {
      x: x0,
      y: Math.max(0, Math.round(centre - half)),
      w: x1 - x0,
      h: Math.round(half * 2),
      origin: "crop"
    };
  };
  text2.split("\n").forEach((raw, index) => {
    const n = index + 1;
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) return;
    if (line.startsWith("=")) {
      const said = line.slice(1).trim();
      if (awaiting === void 0) fail(n, "a `=` needs the row of a person right before it");
      if (said === "") fail(n, "a `=` needs the text of the row");
      const extra = extras.get(awaiting);
      if (extra === void 0) fail(n, "a `=` needs the row of a person right before it");
      if (extra.text !== void 0) fail(n, "the row of this person already has its text");
      extra.text = said;
      return;
    }
    const [word = "", ...restParts] = line.split(/\s+/);
    const rest = restParts.join(" ");
    if (word !== "!") awaiting = void 0;
    if (/^\d/.test(word)) {
      if (page === void 0 || !cols.has(page)) fail(n, "a row needs `cols` and `page` before it");
      const [yField = "", role = "", g = "", given, patronymic, surname, age, serial, note] = line.split(";").map((part) => part.trim());
      const [yRaw = "", segmentRaw] = yField.split("#");
      const segment = segmentRaw === void 0 ? void 0 : Number(segmentRaw);
      if (segment !== void 0 && !(Number.isInteger(segment) && segment > 0)) {
        fail(n, `bad line of the model \xAB#${segmentRaw ?? ""}\xBB`);
      }
      const yParts = yRaw.split("-").map(Number);
      const yFrom = yParts[0];
      const yTo = yParts[1] ?? yParts[0];
      if (yFrom === void 0 || yTo === void 0 || !Number.isFinite(yFrom) || !Number.isFinite(yTo)) {
        fail(n, `bad y \xAB${yRaw}\xBB`);
      }
      const at = role.indexOf("@");
      const roleName = at === -1 ? role : role.slice(0, at);
      const refY = at === -1 ? void 0 : Number(role.slice(at + 1));
      const gender = g === "m" ? "male" : g === "f" ? "female" : void 0;
      if (gender === void 0) fail(n, `gender must be m or f, not \xAB${g}\xBB`);
      const box = rowBox(n, yFrom, yTo);
      const printedSerial = opt(serial);
      const counted = printedSerial !== "-";
      if (counted) {
        if (gender === "male") counters.m += 1;
        else counters.f += 1;
      }
      if (printedSerial !== void 0 && counted) {
        const value = Number(printedSerial);
        if (!Number.isInteger(value)) fail(n, `bad serial \xAB${printedSerial}\xBB`);
        if (gender === "male") counters.m = value;
        else counters.f = value;
      }
      const ageValue = opt(age);
      const member = {
        key: `p${String(persons)}`,
        head: role === "H",
        gender,
        box,
        attributes: counted ? [{ type: "serial", value: String(gender === "male" ? counters.m : counters.f) }] : []
      };
      for (const part of [given, patronymic, surname]) {
        if (part !== void 0 && /[A-Za-z]/.test(part))
          fail(n, `Latin letters in a name: \xAB${part}\xBB`);
      }
      const g1 = opt(given);
      const p1 = opt(patronymic);
      const s1 = opt(surname);
      if (g1 !== void 0) member.given = g1;
      if (p1 !== void 0) member.patronymic = p1;
      if (s1 !== void 0) member.surname = s1;
      if (ageValue !== void 0) member.age = /^\d+$/.test(ageValue) ? Number(ageValue) : ageValue;
      for (const part of (note ?? "").split("|")) {
        const piece = part.trim();
        if (piece === "") continue;
        if (piece.startsWith("occ:")) {
          member.attributes.push({ type: "occupation", value: piece.slice(4).trim() });
        } else if (piece.startsWith("rel:")) {
          member.attributes.push({ type: "religion", value: piece.slice(4).trim() });
        } else member.attributes.push({ type: "note", value: piece });
      }
      persons += 1;
      last = member;
      awaiting = member;
      extras.set(member, { at: n, ...segment === void 0 ? {} : { segment } });
      if (role === "H") {
        const number = Math.max(1, Math.ceil(counters.m / 4));
        const household = {
          key: `h${String(households.length + 1)}`,
          number: pendingHouse ?? String(number),
          attributes: pendingHouse === void 0 ? [{ type: "note", value: "\u041D\u043E\u043C\u0435\u0440 \u0434\u0432\u043E\u0440\u0443 \u0432\u0438\u0432\u0435\u0434\u0435\u043D\u043E: \u0431\u0456\u043B\u044F \u0434\u0432\u043E\u0440\u0443 \u043D\u0435 \u043D\u0430\u0434\u0440\u0443\u043A\u043E\u0432\u0430\u043D\u043E" }] : [],
          members: [member],
          ties: [],
          box,
          ...currentPlace === void 0 ? {} : { place: currentPlace }
        };
        if (section !== void 0) household.attributes.push({ type: "status", value: section });
        households.push(household);
        current = {
          household,
          head: member,
          rows: /* @__PURE__ */ new Map([[yFrom, member]]),
          partners: /* @__PURE__ */ new Map()
        };
        pendingHouse = void 0;
        continued = false;
      } else {
        if (current === void 0) {
          if (pendingCont === void 0) fail(n, "a row without head needs `cont` before it");
          const target2 = pendingCont;
          const household2 = {
            key: `h${String(households.length + 1)}`,
            attributes: [],
            members: [],
            ties: [],
            continues: { scan: target2.scan, household: target2.household },
            box
          };
          households.push(household2);
          current = { household: household2, rows: /* @__PURE__ */ new Map(), partners: /* @__PURE__ */ new Map() };
          continued = true;
        }
        const { household, rows, partners } = current;
        let target;
        if (refY !== void 0) {
          if (!/^[WSDCsdcP]$/.test(roleName)) fail(n, `\xAB@\xBB does not go with the role \xAB${role}\xBB`);
          target = rows.get(refY);
          if (target === void 0) fail(n, `no row at y ${String(refY)} in this household`);
        }
        household.members.push(member);
        rows.set(yFrom, member);
        if (household.box !== void 0) {
          const top = Math.min(household.box.y, box.y);
          const bottom = Math.max(household.box.y + household.box.h, box.y + box.h);
          household.box = { ...household.box, y: top, h: bottom - top };
        }
        const headRef = continued ? "@head" : current.head?.key;
        if (headRef === void 0) fail(n, "household without head");
        const add = (tie) => {
          household.ties.push(tie);
        };
        const spouseRef = continued ? pendingCont?.spouse === true && current.wife === void 0 ? "@spouse" : current.wife?.key : current.wife?.key;
        if (target !== void 0) {
          if (roleName === "W") {
            add({ person: member.key, other: target.key, type: "spouse" });
            if (!partners.has(target.key)) partners.set(target.key, member);
            partners.set(member.key, target);
          } else if (roleName === "P") {
            add({ person: target.key, other: member.key, type: "child" });
          } else {
            add({ person: member.key, other: target.key, type: "child" });
            const partner = partners.get(target.key);
            if (/^[SDC]$/.test(roleName) && partner !== void 0) {
              add({ person: member.key, other: partner.key, type: "child" });
            }
          }
        } else if (role === "W") {
          add({ person: member.key, other: headRef, type: "spouse" });
          current.wife ??= member;
          if (current.head !== void 0 && !partners.has(current.head.key)) {
            partners.set(current.head.key, member);
            partners.set(member.key, current.head);
          }
        } else if (role === "S" || role === "D" || role === "C") {
          add({ person: member.key, other: headRef, type: "child" });
          if (spouseRef !== void 0) add({ person: member.key, other: spouseRef, type: "child" });
        } else if (role === "s" || role === "d" || role === "c") {
          add({ person: member.key, other: headRef, type: "child" });
        } else if (role === "P") {
          add({ person: headRef, other: member.key, type: "child" });
        } else if (role === "N") {
        } else if (role.startsWith("K:")) {
          const [, relation = "", up = "", down = ""] = role.split(":");
          const older = up !== "" && down !== "" && Number(up) < Number(down);
          const tie = older ? { person: headRef, other: member.key, type: "kin" } : { person: member.key, other: headRef, type: "kin" };
          if (relation !== "") tie.relation = relation;
          if (up !== "") tie[older ? "down" : "up"] = Number(up);
          if (down !== "") tie[older ? "up" : "down"] = Number(down);
          add(tie);
        } else {
          fail(n, `unknown role \xAB${role}\xBB`);
        }
      }
      return;
    }
    switch (word) {
      case "scan":
        scan = rest;
        return;
      case "year":
        year = Number(rest);
        return;
      case "place": {
        const [name, type] = [rest.split(/\s+/).slice(0, -1).join(" "), rest.split(/\s+/).at(-1)];
        const typed = type !== void 0 && /^[a-z]+$/.test(type) && name !== "";
        const key = `v${String(places.length + 1)}`;
        places.push({ key, name: typed ? name : rest, ...typed ? { type } : {} });
        currentPlace = key;
        return;
      }
      case "cols": {
        const [p = "", a = "", b = ""] = rest.split(/\s+/);
        cols.set(p, [Number(a), Number(b)]);
        return;
      }
      case "page":
        page = rest;
        return;
      case "section":
        section = rest === "" ? void 0 : rest;
        return;
      case "house":
        if (rest === "") fail(n, "\xABhouse\xBB needs the number");
        pendingHouse = rest;
        return;
      case "cont": {
        const [s = "", h = "", flag] = rest.split(/\s+/);
        pendingCont = { scan: s, household: h, spouse: flag === "spouse" };
        current = void 0;
        return;
      }
      case "printed": {
        const [m = "", f = ""] = rest.split(/\s+/);
        if (Number(m) !== counters.m || Number(f) !== counters.f) {
          fail(
            n,
            `printed counters ${m}/${f} but the rows give ${String(counters.m)}/${String(counters.f)}`
          );
        }
        return;
      }
      case "snote":
        scanNotes.push(rest);
        return;
      case "line": {
        const [where = "", ...words] = restParts;
        const said = words.join(" ").trim();
        if (said === "") fail(n, "a `line` needs its place and its text");
        const named = /^#(\d+)$/.exec(where);
        if (named !== null) {
          textLines.push({ at: n, segment: Number(named[1]), text: said });
          return;
        }
        const placed = /^(\d+)(?:-(\d+))?(?:@(\d+)-(\d+))?$/.exec(where);
        if (placed === null) fail(n, `bad place of a line \xAB${where}\xBB: y, y0-y1, y@x0-x1 or #id`);
        const [, a = "", b, x0, x1] = placed;
        const xs = x0 === void 0 || x1 === void 0 ? void 0 : [Number(x0), Number(x1)];
        if (xs !== void 0 && xs[1] <= xs[0]) fail(n, `bad x range \xAB${where}\xBB`);
        textLines.push({
          at: n,
          box: rowBox(n, Number(a), Number(b ?? a), xs),
          text: said
        });
        return;
      }
      case "!": {
        if (last === void 0) fail(n, "a doubt needs a person before it");
        const [element = "", read, variants, note] = rest.split(";").map((part) => part.trim());
        const doubt = { element, person: last.key, box: last.box };
        const r1 = opt(read);
        const v1 = opt(variants);
        const n1 = opt(note);
        if (r1 !== void 0) doubt.read = r1;
        if (v1 !== void 0) doubt.variants = v1;
        if (n1 !== void 0) doubt.note = n1;
        doubts.push(doubt);
        return;
      }
      default:
        fail(n, `unknown directive \xAB${word}\xBB`);
    }
  });
  if (scan === void 0 || year === void 0) throw new Error("`scan` and `year` are required");
  const model = options.markup?.(scan) ?? [];
  const lines = model.length === 0 ? plainLines(households, extras, textLines) : bindToMarkup(households, doubts, model, extras, textLines);
  const reading = {
    scan,
    year,
    ...lines.length === 0 ? {} : { lines },
    places,
    households,
    doubts,
    scan_attributes: scanNotes.map((value) => ({ type: "note", value }))
  };
  const lastHousehold = households.at(-1);
  const lastHead = lastHousehold?.members.find((member) => member.head)?.key;
  const headWife = lastHousehold?.ties.some((tie) => tie.type === "spouse" && tie.other === lastHead) ?? false;
  return {
    reading: readingSchema.parse(reading),
    summary: {
      persons,
      males: counters.m - options.start.m,
      females: counters.f - options.start.f,
      households: households.length,
      lastHousehold: lastHousehold?.key ?? "",
      lastHeadHasSpouse: headWife,
      counters
    }
  };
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

// src/indexing/reading-markup.ts
var WORD_OWNERS = /* @__PURE__ */ new Set(["name_mention", "doubt", "place"]);
var PROVISIONAL_ORD = 1e6;
var ReadingMarkup = class {
  #db;
  #scanId;
  #runId;
  #width;
  #height;
  #createdAt;
  #rects = [];
  #rectKeys = /* @__PURE__ */ new Map();
  #lines = /* @__PURE__ */ new Map();
  #layouts = /* @__PURE__ */ new Map();
  #segments = /* @__PURE__ */ new Map();
  constructor(db, scanId, runId) {
    this.#db = db;
    this.#scanId = scanId;
    this.#runId = runId;
    const scan = selectRows(
      db,
      external_exports.object({ width: external_exports.number(), height: external_exports.number() }),
      "select width, height from scan where id = ?",
      [scanId]
    )[0];
    const run = selectRows(
      db,
      external_exports.object({ started_at: external_exports.string() }),
      "select started_at from run where id = ?",
      [runId]
    )[0];
    if (scan === void 0) throw new Error(`unknown scan ${String(scanId)}`);
    if (run === void 0) throw new Error(`unknown run ${String(runId)}`);
    this.#width = scan.width;
    this.#height = scan.height;
    this.#createdAt = run.started_at;
  }
  /** The handle of a rectangle (checked against the scan), or null for none. */
  rect(rect) {
    if (rect === void 0) return null;
    const key = `${rect.origin}:${String(rect.x)},${String(rect.y)},${String(rect.w)},${String(rect.h)}`;
    const known = this.#rectKeys.get(key);
    if (known !== void 0) return known;
    const handle = this.#rects.length;
    this.#rects.push({ rect, shape: rectShape(rect, this.#width, this.#height) });
    this.#rectKeys.set(key, handle);
    return handle;
  }
  /** Adds a line of text; it gets its own segment, so its text never disappears. */
  line(key, text2, rect) {
    if (this.#lines.has(key)) throw new Error(`duplicate line key \xAB${key}\xBB`);
    this.#lines.set(key, { rect, text: text2 });
    this.#segmentOf(rect, key, void 0);
  }
  /** The key of a known line, or null for none. */
  lineKey(key) {
    if (key === void 0) return null;
    if (!this.#lines.has(key)) throw new Error(`unknown line key \xAB${key}\xBB`);
    return key;
  }
  /** The segment an entity of `owner` points at, or null when it has no place on the scan. */
  segment(owner, rect, line) {
    return this.#segmentOf(rect, line, owner);
  }
  #segmentOf(rect, lineKey, owner) {
    const line = lineKey === null ? void 0 : this.#lines.get(lineKey);
    const handle = rect ?? line?.rect ?? null;
    if (handle === null && line === void 0) return null;
    const key = JSON.stringify([handle, lineKey]);
    let pending = this.#segments.get(key);
    if (pending === void 0) {
      const placed = handle === null ? void 0 : this.#rects[handle];
      const layoutId = this.#layout(
        placed === void 0 ? "reading" : layoutOriginOf(placed.rect.origin)
      );
      const shape = placed?.shape ?? null;
      const id = Number(
        this.#db.prepare(
          `insert into segment (layout_id, kind, ord, polygon, x0, y0, x1, y1, text, run_id)
             values (?, 'line', ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          layoutId,
          PROVISIONAL_ORD + this.#segments.size,
          shape?.polygon ?? null,
          shape?.x0 ?? null,
          shape?.y0 ?? null,
          shape?.x1 ?? null,
          shape?.y1 ?? null,
          line?.text ?? null,
          this.#runId
        ).lastInsertRowid
      );
      pending = { id, layoutId, shape, owners: /* @__PURE__ */ new Set() };
      this.#segments.set(key, pending);
    }
    if (owner !== void 0) pending.owners.add(owner);
    return pending.id;
  }
  #layout(origin) {
    const known = this.#layouts.get(origin);
    if (known !== void 0) return known;
    const version = (selectRows(
      this.#db,
      external_exports.object({ v: external_exports.number() }),
      "select coalesce(max(version), 0) as v from layout where scan_id = ?",
      [this.#scanId]
    )[0]?.v ?? 0) + 1;
    const id = Number(
      this.#db.prepare(
        "insert into layout (scan_id, version, origin, tool, created_at) values (?, ?, ?, ?, ?)"
      ).run(this.#scanId, version, origin, origin === "model" ? "htr" : null, this.#createdAt).lastInsertRowid
    );
    this.#layouts.set(origin, id);
    return id;
  }
  /** Sets the kind of every segment by what points at it and the reading order on the scan. */
  finish() {
    const setKind = this.#db.prepare("update segment set kind = ? where id = ?");
    const setOrd = this.#db.prepare("update segment set ord = ? where id = ?");
    const segments = [...this.#segments.values()];
    for (const segment of segments) setKind.run(kindOf(segment.owners), segment.id);
    for (const layoutId of this.#layouts.values()) {
      segments.filter((segment) => segment.layoutId === layoutId).toSorted(readingOrder).forEach((segment, i) => setOrd.run(i + 1, segment.id));
    }
  }
};
function kindOf(owners) {
  if (owners.has("event")) return "record";
  if (owners.size > 0 && [...owners].every((owner) => WORD_OWNERS.has(owner))) return "word";
  return "line";
}
function readingOrder(a, b) {
  if (a.shape === null || b.shape === null) {
    if (a.shape !== b.shape) return a.shape === null ? 1 : -1;
    return a.id - b.id;
  }
  return a.shape.y0 - b.shape.y0 || a.shape.x0 - b.shape.x0 || a.id - b.id;
}

// src/indexing/placement.ts
function readsMarkup(reading) {
  return reading.lines.some((line) => line.segment !== void 0) || reading.households.some((household) => household.lines !== void 0) || reading.events.some((event) => event.lines !== void 0);
}
function legacyPlacer(db, scanId, runId) {
  const markup = new ReadingMarkup(db, scanId, runId);
  const rect = (box) => markup.rect(box);
  const lineOf = (key) => markup.lineKey(key);
  const personBoxes = /* @__PURE__ */ new Map();
  return {
    scanAttribute: (box) => markup.segment("attribute", rect(box), null),
    line(line) {
      if (line.segment !== void 0) throw new Error("unreachable: a line of the markup");
      if (line.text === void 0) {
        throw new Error(
          `line \xAB${line.key}\xBB has no text: only a line of the markup (\`segment\`) may have none`
        );
      }
      markup.line(line.key, line.text, rect(line.box));
    },
    place: (place) => markup.segment("place", rect(place.box), lineOf(place.line)),
    group(group) {
      const groupBox = rect(group.box);
      const groupLine = lineOf(group.line);
      return {
        member(member) {
          const memberBox = rect(member.box) ?? groupBox;
          const memberLine = lineOf(member.line) ?? groupLine;
          personBoxes.set(member.key, memberBox);
          return {
            person: () => markup.segment("person", memberBox, memberLine),
            attribute: (box) => markup.segment("attribute", rect(box) ?? memberBox, null),
            namePart: (_kind, box) => markup.segment("name_mention", rect(box) ?? memberBox, memberLine)
          };
        },
        event: () => markup.segment("event", groupBox, groupLine),
        eventAttribute: (box) => markup.segment("attribute", rect(box) ?? groupBox, null),
        tie: (tie) => markup.segment("tie", rect(tie.box) ?? groupBox, lineOf(tie.line) ?? groupLine)
      };
    },
    doubt: (doubt) => markup.segment(
      "doubt",
      rect(doubt.box) ?? (doubt.person === void 0 ? null : personBoxes.get(doubt.person) ?? null),
      null
    ),
    finish: () => {
      markup.finish();
    }
  };
}

// src/indexing/ingest.ts
function sourceOf(db, reading, scan) {
  if (reading.source !== void 0)
    return { source: reading.source, from: "reading", warnings: [] };
  if (scan.source_id !== null) return { source: scan.source_id, from: "scan", warnings: [] };
  const sources = selectRows(db, external_exports.object({ id: external_exports.number() }), "select id from source order by id");
  const [only, ...more] = sources;
  if (only !== void 0 && more.length === 0)
    return { source: only.id, from: "only", warnings: [] };
  return {
    source: null,
    from: "none",
    warnings: [
      sources.length === 0 ? `scan \xAB${reading.scan}\xBB is not bound to a case: the bank has none; add it with \`indexing source\` or \`indexing source-add\` and give the reading \`source\`` : `scan \xAB${reading.scan}\xBB is not bound to a case: the bank has ${String(sources.length)} cases and the reading names none; give the reading \`source\``
    ]
  };
}
function birthRange(year, age) {
  return { from: year - age - 1, to: year - age };
}
function lookup(map, key, what) {
  const id = map.get(key);
  if (id === void 0) throw new Error(`unknown ${what} key \xAB${key}\xBB`);
  return id;
}
function groupsOf(reading) {
  const households = reading.households.map((household) => ({
    kind: "household",
    key: household.key,
    type: "confession",
    number: household.number,
    place: household.place,
    date: void 0,
    dateQual: void 0,
    regDate: void 0,
    attributes: household.attributes,
    members: household.members.map((member) => ({
      member,
      main: member.head,
      place: void 0
    })),
    ties: household.ties,
    continues: household.continues,
    box: household.box,
    line: household.line,
    lines: household.lines
  }));
  const events = reading.events.map((event) => ({
    kind: "event",
    key: event.key,
    type: event.type,
    number: event.number,
    place: event.place,
    date: event.date,
    dateQual: event.date_qual,
    regDate: event.reg_date,
    attributes: event.attributes,
    members: event.members.map((member) => ({ member, main: member.main, place: member.place })),
    ties: event.ties,
    continues: void 0,
    box: event.box,
    line: event.line,
    lines: event.lines
  }));
  return [...households, ...events];
}
function datesOf(date) {
  const [y = "", m, d] = date.split("-");
  const year = Number(y);
  const month = m === void 0 ? void 0 : Number(m);
  const day = d === void 0 ? void 0 : Number(d);
  const last = (mm) => new Date(Date.UTC(year, mm, 0)).getUTCDate();
  if (month !== void 0 && (month < 1 || month > 12)) throw new Error(`not a date: \xAB${date}\xBB`);
  if (month !== void 0 && day !== void 0 && (day < 1 || day > last(month))) {
    throw new Error(`not a date: \xAB${date}\xBB`);
  }
  const two = (n) => String(n).padStart(2, "0");
  if (month === void 0) return { from: `${y}-01-01`, to: `${y}-12-31` };
  if (day === void 0)
    return { from: `${y}-${two(month)}-01`, to: `${y}-${two(month)}-${two(last(month))}` };
  const full = `${y}-${two(month)}-${two(day)}`;
  return { from: full, to: full };
}
function findHousehold(db, from) {
  const event = selectRows(
    db,
    external_exports.object({ id: external_exports.number(), main_person_id: external_exports.number() }),
    `select e.id, e.main_person_id from event e join scan s on s.id = e.scan_id
      where s.name = ? and e.key = ? and e.main_person_id is not null order by e.run_id desc limit 1`,
    [from.scan, from.household]
  )[0];
  if (event === void 0) {
    throw new Error(`no household \xAB${from.household}\xBB read on scan \xAB${from.scan}\xBB to continue`);
  }
  const spouse = selectRows(
    db,
    external_exports.object({ person_id: external_exports.number() }),
    "select person_id from tie where event_id = ? and other_id = ? and type = 'spouse' order by id limit 1",
    [event.id, event.main_person_id]
  )[0];
  return { eventId: event.id, headId: event.main_person_id, spouseId: spouse?.person_id };
}
function insert(db, sql, params) {
  return Number(db.prepare(sql).run(...params).lastInsertRowid);
}
function ingestReading(db, runId, input, options = {}) {
  const reading = readingSchema.parse(input);
  const base = options.base;
  return inTransaction(db, () => {
    const result = writeReading(db, runId, reading);
    if (base === void 0) return result;
    const scan = selectRows(
      db,
      external_exports.object({ id: external_exports.number() }),
      "select id from scan where name = ?",
      [reading.scan]
    )[0];
    return {
      ...result,
      placesMapped: scan === void 0 ? 0 : mapPlaces(db, base, runId, scan.id)
    };
  });
}
function writeReading(db, runId, reading) {
  const scan = selectRows(
    db,
    external_exports.object({ id: external_exports.number(), source_id: external_exports.number().nullable() }),
    "select id, source_id from scan where name = ?",
    [reading.scan]
  )[0];
  if (scan === void 0) throw new Error(`unknown scan \xAB${reading.scan}\xBB`);
  if (selectRows(db, external_exports.object({ id: external_exports.number() }), "select id from run where id = ?", [runId]).length === 0) {
    throw new Error(`unknown run ${String(runId)}`);
  }
  const scanId = scan.id;
  if (reading.source !== void 0 && selectRows(db, external_exports.object({ id: external_exports.number() }), "select id from source where id = ?", [
    reading.source
  ]).length === 0) {
    throw new Error(`unknown source ${String(reading.source)}: add it to the bank first`);
  }
  const bound = sourceOf(db, reading, scan);
  if (bound.source !== null) {
    db.prepare("update scan set source_id = ? where id = ? and source_id is null").run(
      bound.source,
      scanId
    );
  }
  const placer = readsMarkup(reading) ? markupPlacer(db, scanId, runId, reading) : legacyPlacer(db, scanId, runId);
  const counts = {
    lines: 0,
    places: 0,
    persons: 0,
    events: 0,
    ties: 0,
    nameMentions: 0,
    doubts: 0,
    dictionary: 0,
    attributes: 0
  };
  const addAttributes = (owner, ownerId, attributes, segmentOf) => {
    for (const attribute of attributes) {
      insert(
        db,
        `insert into attribute (run_id, scan_id, segment_id, type, ${owner}, value) values (?, ?, ?, ?, ?, ?)`,
        [runId, scanId, segmentOf(attribute.box), attribute.type, ownerId ?? 1, attribute.value]
      );
      counts.attributes += 1;
    }
  };
  addAttributes("on_scan", void 0, reading.scan_attributes, (box) => placer.scanAttribute(box));
  for (const line of reading.lines) {
    placer.line(line);
    counts.lines += 1;
  }
  const placeIds = /* @__PURE__ */ new Map();
  for (const place of reading.places) {
    if (placeIds.has(place.key)) throw new Error(`duplicate place key \xAB${place.key}\xBB`);
    placeIds.set(
      place.key,
      insert(
        db,
        "insert into place (run_id, scan_id, segment_id, name, type) values (?, ?, ?, ?, ?)",
        [runId, scanId, placer.place(place), place.name, place.type ?? null]
      )
    );
    counts.places += 1;
  }
  const personIds = /* @__PURE__ */ new Map();
  const groups = groupsOf(reading);
  for (const group of groups) {
    const mains = group.members.filter((member) => member.main);
    const continued = group.continues === void 0 ? void 0 : findHousehold(db, group.continues);
    if (continued === void 0 ? mains.length !== 1 : mains.length !== 0) {
      const what = group.kind === "household" ? "household" : "event";
      const who = group.kind === "household" ? "head" : "main person";
      throw new Error(
        continued === void 0 ? `${what} \xAB${group.key}\xBB must have exactly one ${who}, has ${String(mains.length)}` : `${what} \xAB${group.key}\xBB continues another one and must have no ${who}`
      );
    }
    const at = placer.group({
      kind: group.kind,
      key: group.key,
      box: group.box,
      line: group.line,
      lines: group.lines,
      continues: continued !== void 0
    });
    const eventYear = group.date === void 0 ? reading.year : Number(group.date.slice(0, 4));
    const memberIds = /* @__PURE__ */ new Map();
    for (const { member, place } of group.members) {
      if (personIds.has(member.key)) throw new Error(`duplicate person key \xAB${member.key}\xBB`);
      const birth = typeof member.age === "number" ? birthRange(eventYear, member.age) : void 0;
      const memberAt = at.member(member);
      const id = insert(
        db,
        `insert into person (run_id, scan_id, segment_id, gender, given, patronymic, surname,
                             age, birth_from, birth_to, birth_qual, place_id)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId,
          scanId,
          memberAt.person(),
          member.gender ?? null,
          member.given ?? null,
          member.patronymic ?? null,
          member.surname ?? null,
          member.age === void 0 ? null : String(member.age),
          birth?.from ?? null,
          birth?.to ?? null,
          birth === void 0 ? null : "calculated",
          place === void 0 ? null : lookup(placeIds, place, "place")
        ]
      );
      addAttributes("person_id", id, member.attributes, (box) => memberAt.attribute(box));
      personIds.set(member.key, id);
      memberIds.set(member.key, id);
      counts.persons += 1;
      for (const [kind, text2, partBox] of [
        ["given", member.given, member.given_box],
        ["patronymic", member.patronymic, member.patronymic_box],
        ["surname", member.surname, member.surname_box]
      ]) {
        if (text2 === void 0) continue;
        insert(
          db,
          `insert into name_mention (run_id, scan_id, segment_id, person_id, kind, text)
           values (?, ?, ?, ?, ?, ?)`,
          [runId, scanId, memberAt.namePart(kind, partBox), id, kind, text2]
        );
        counts.nameMentions += 1;
      }
    }
    const main2 = mains[0];
    let eventId;
    if (continued !== void 0) {
      eventId = continued.eventId;
    } else {
      if (main2 === void 0) throw new Error("unreachable: an event without a main person");
      const date = group.date === void 0 ? void 0 : datesOf(group.date);
      eventId = insert(
        db,
        `insert into event (run_id, scan_id, segment_id, type, main_person_id, year, place_id,
                            number, key, source_id, date_from, date_to, date_qual, reg_date)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId,
          scanId,
          at.event(),
          group.type,
          lookup(memberIds, main2.member.key, "person"),
          eventYear,
          group.place === void 0 ? null : lookup(placeIds, group.place, "place"),
          group.number ?? null,
          group.key,
          bound.source,
          date?.from ?? null,
          date?.to ?? null,
          date === void 0 ? null : group.dateQual ?? "exact",
          group.regDate ?? null
        ]
      );
      counts.events += 1;
    }
    for (const id of memberIds.values()) {
      db.prepare("update person set event_id = ? where id = ?").run(eventId, id);
    }
    addAttributes("event_id", eventId, group.attributes, (box) => at.eventAttribute(box));
    const tieEnd = (ref) => {
      if (ref === "@head" || ref === "@spouse") {
        if (continued === void 0) throw new Error(`\xAB${ref}\xBB is only for a continued household`);
        const id = ref === "@head" ? continued.headId : continued.spouseId;
        if (id === void 0) throw new Error(`the continued household has no ${ref.slice(1)}`);
        return id;
      }
      return lookup(memberIds, ref, "person");
    };
    for (const tie of group.ties) {
      insert(
        db,
        `insert into tie (run_id, scan_id, segment_id, person_id, other_id, type, relation, up,
                          down, event_id)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          runId,
          scanId,
          at.tie(tie),
          tieEnd(tie.person),
          tieEnd(tie.other),
          tie.type,
          tie.relation ?? null,
          tie.up ?? null,
          tie.down ?? null,
          eventId
        ]
      );
      counts.ties += 1;
    }
  }
  const membersByKey = new Map(
    groups.flatMap((group) => group.members.map(({ member }) => [member.key, member]))
  );
  for (const doubt of reading.doubts) {
    if (doubt.person !== void 0 && (doubt.element === "surname" || doubt.element === "given" || doubt.element === "patronymic")) {
      const member = membersByKey.get(doubt.person);
      if (member?.[doubt.element] === void 0) {
        throw new Error(
          `doubt about the ${doubt.element} of \xAB${doubt.person}\xBB, but the person has no ${doubt.element}: put the most plausible full variant there`
        );
      }
    }
    insert(
      db,
      `insert into doubt (run_id, scan_id, segment_id, element, person_id, place_id, read_text,
                          variants, unreadable, note)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        runId,
        scanId,
        placer.doubt(doubt),
        doubt.element,
        doubt.person === void 0 ? null : lookup(personIds, doubt.person, "person"),
        doubt.place === void 0 ? null : lookup(placeIds, doubt.place, "place"),
        doubt.read ?? null,
        doubt.variants ?? null,
        doubt.unreadable ? 1 : 0,
        doubt.note ?? null
      ]
    );
    counts.doubts += 1;
  }
  placer.finish();
  const dictionarySkipped = [];
  for (const entry of reading.dictionary) {
    const existing = selectRows(
      db,
      external_exports.object({ canon: external_exports.string().nullable() }),
      "select canon from dict_entry where kind = ? and word = ?",
      [entry.kind, entry.word]
    )[0];
    if (existing === void 0) {
      db.prepare("insert into dict_entry (kind, word, canon, note) values (?, ?, ?, ?)").run(
        entry.kind,
        entry.word,
        entry.canon ?? null,
        entry.note ?? null
      );
      counts.dictionary += 1;
    } else if (entry.canon !== void 0 && entry.canon !== existing.canon) {
      dictionarySkipped.push({
        kind: entry.kind,
        word: entry.word,
        canon: existing.canon,
        proposed: entry.canon
      });
    }
  }
  return {
    ...counts,
    dictionarySkipped,
    source: bound.source,
    sourceFrom: bound.from,
    warnings: bound.warnings
  };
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
var nameRow2 = external_exports.object({ name: external_exports.string() });
var columnRow = external_exports.object({ name: external_exports.string(), pk: external_exports.number() });
var foreignKeyRow = external_exports.object({ from: external_exports.string(), table: external_exports.string() });
function ident(name) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`unexpected identifier: ${name}`);
  return name;
}
function tableNames(db, schema) {
  return selectRows(
    db,
    nameRow2,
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
    if (shared.has(table) || table === "ddb_map") continue;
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
  const order2 = dependencyOrder(
    db,
    tables.filter((t) => !shared.has(t) && t !== "ddb_map")
  );
  for (const table of order2) {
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
    const insert2 = db.prepare(
      "insert into sample (run_id, name_mention_id, rank) values (?, ?, ?)"
    );
    picked.forEach((item, i) => insert2.run(runId, item.id, i + 1));
  });
  return picked.map((item) => item.id);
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
function addScans(db, input) {
  const scans = scanListSchema.parse(input);
  return inTransaction(db, () => {
    const insert2 = db.prepare(
      "insert or ignore into scan (name, url, width, height, md5) values (?, ?, ?, ?, ?)"
    );
    let added = 0;
    for (const scan of scans) {
      added += Number(
        insert2.run(scan.name, scan.url, scan.width, scan.height, scan.md5 ?? null).changes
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
  scans <scans.json>                  add scans: [{name, url, width, height, md5?}]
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
  Creates the case database (case.sqlite), or brings an existing one to the current schema.`,
  scans: `usage: indexing scans <case> <scans.json> [--workspace DIR] [--json]
  Adds scans from a file: [{name, url, width, height, md5?}].`,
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
  const print = (text2, data) => {
    io.stdout(json ? `${JSON.stringify(data)}
` : text2);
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
      const added = addScans(db, readJson(requireArg(arg, "scans.json")));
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
      const counter = (gender) => selectRows(
        db,
        external_exports.object({ n: external_exports.number() }),
        `select coalesce(max(cast(a.value as integer)), 0) as n from attribute a
             join person p on p.id = a.person_id
            where a.type = 'serial' and p.run_id = ? and p.gender = ?`,
        [runId, gender]
      )[0]?.n ?? 0;
      const { reading, summary } = compactToReading(readFileSync(file, "utf8"), {
        start: { m: counter("male"), f: counter("female") },
        // A scan marked up by the model: the rows of the persons go onto its lines.
        markup: (scan) => modelLines(db, scan)
      });
      const result = ingestReading(db, runId, reading, { base: base() });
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
      const text2 = formatHints(
        caseHints(db, kind === void 0 ? { base: base() } : { kind, base: base() })
      );
      print(text2, { hints: text2 });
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
  stdout: (text2) => process.stdout.write(text2),
  stderr: (text2) => process.stderr.write(text2),
  now: () => (/* @__PURE__ */ new Date()).toISOString(),
  procedureSha
});
