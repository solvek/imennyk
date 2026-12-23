// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  readingSchema
} from "./chunk-YG7D2VPF.mjs";
import {
  ddbNumber,
  parseSnapshot,
  pullIndex
} from "./chunk-76RH57TI.mjs";
import {
  markupPlacer,
  modelLines
} from "./chunk-7UPMD4IR.mjs";
import {
  layoutOriginOf,
  rectShape
} from "./chunk-QWSU7RHB.mjs";
import {
  inTransaction,
  selectRows
} from "./chunk-ENQLDBQW.mjs";
import {
  external_exports
} from "./chunk-MPNXLOU2.mjs";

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
function distance(left, right, limit) {
  if (Math.abs(left.length - right.length) > limit) return limit + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const next = [row];
    let best = row;
    for (let column = 1; column <= right.length; column += 1) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      const value = Math.min(
        (previous[column] ?? limit + 1) + 1,
        (next[column - 1] ?? limit + 1) + 1,
        (previous[column - 1] ?? limit + 1) + cost
      );
      next.push(value);
      if (value < best) best = value;
    }
    if (best > limit) return limit + 1;
    previous = next;
  }
  return previous[right.length] ?? limit + 1;
}
function surnamesOf(hints) {
  const found = [];
  for (const entry of hints.dictionary) {
    if (entry.kind !== "surname") continue;
    if (entry.origin === "predok") {
      found.push(entry.canon ?? entry.word);
      continue;
    }
    found.push(entry.word);
    if (entry.canon !== null) found.push(entry.canon);
  }
  for (const name of hints.names) {
    if (name.kind === "surname") found.push(name.text);
  }
  return [...new Set(found)];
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

// src/indexing/derive-names.ts
var DERIVE_RULES = ["father", "mother", "husband", "sibling"];
var SOURCE = {
  father: "\u0437 \u0437\u0430\u043F\u0438\u0441\u0443 \u0431\u0430\u0442\u044C\u043A\u0430",
  mother: "\u0437 \u0437\u0430\u043F\u0438\u0441\u0443 \u043C\u0430\u0442\u0435\u0440\u0456",
  husband: "\u0437 \u0437\u0430\u043F\u0438\u0441\u0443 \u0447\u043E\u043B\u043E\u0432\u0456\u043A\u0430",
  sibling: "\u0437 \u0437\u0430\u043F\u0438\u0441\u0443 \u0433\u043E\u043B\u043E\u0432\u0438 \u0434\u0432\u043E\u0440\u0443 (\u0431\u0440\u0430\u0442\u0430 \u0447\u0438 \u0441\u0435\u0441\u0442\u0440\u0438)"
};
var TAIL = "; \u0443 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0456 \u043D\u0435 \u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043E";
function derivedNote(parts, rule) {
  const what = parts.has("surname") && parts.has("patronymic") ? "\u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0435 \u0439 \u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456" : parts.has("surname") ? "\u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0435" : "\u041F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456";
  return `${what} \u0432\u0438\u0432\u0435\u0434\u0435\u043D\u043E ${SOURCE[rule]}${TAIL}`;
}
var NOTE = /^(Прізвище й по батькові|Прізвище|По батькові) виведено з запису .+; у документі не записано$/u;
function derivedPartsOf(note) {
  const what = NOTE.exec(note)?.[1];
  if (what === void 0) return [];
  if (what === "\u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0435") return ["surname"];
  if (what === "\u041F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456") return ["patronymic"];
  return ["surname", "patronymic"];
}
function derivedPartSql(kind, person = "p") {
  const values = kind === "surname" ? ["\u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0435", "\u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0435 \u0439 \u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456"] : kind === "patronymic" ? ["\u041F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456", "\u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0435 \u0439 \u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456"] : [];
  if (values.length === 0) return "0";
  const likes = values.map((v) => `a.value like '${v} \u0432\u0438\u0432\u0435\u0434\u0435\u043D\u043E \u0437 \u0437\u0430\u043F\u0438\u0441\u0443 %${TAIL}'`).join(" or ");
  return `exists (select 1 from attribute a where a.person_id = ${person}.id and a.type = 'note' and (${likes}))`;
}
var KIN_SIBLING = /* @__PURE__ */ new Set(["\u0431\u0440\u0430\u0442", "\u0441\u0435\u0441\u0442\u0440\u0430", "\u0431\u0440\u0430\u0442/\u0441\u0435\u0441\u0442\u0440\u0430"]);
function plain(word) {
  return word.trim().toLowerCase().replace(/ъ$/u, "");
}
function surnameFor(surname, from, to) {
  if (from === to) return surname;
  if (to === "female") {
    const adjective2 = /^(.*[кгх])(ій|ий)$/u.exec(surname);
    if (adjective2?.[1] !== void 0) return `${adjective2[1]}\u0430\u044F`;
    const hard = /^(.*)(ый|ой)$/u.exec(surname);
    if (hard?.[1] !== void 0 && hard[1] !== "") return `${hard[1]}\u0430\u044F`;
    return surname;
  }
  const adjective = /^(.*[кгх])ая$/u.exec(surname);
  if (adjective?.[1] !== void 0) return `${adjective[1]}\u0456\u0439`;
  if (/(ая|ова|ева|ёва|ина|ына|ска|цка)$/u.test(surname)) return void 0;
  return surname;
}
var POSSESSIVE_STEM = {
  \u043F\u0430\u0432\u0435\u043B\u044A: "\u041F\u0430\u0432\u043B\u043E\u0432",
  \u043F\u0430\u0432\u0435\u043B: "\u041F\u0430\u0432\u043B\u043E\u0432",
  \u043B\u0435\u0432\u044A: "\u041B\u044C\u0432\u043E\u0432",
  \u043B\u0435\u0432: "\u041B\u044C\u0432\u043E\u0432",
  \u043C\u0438\u0445\u0430\u0438\u043B\u044A: "\u041C\u0438\u0445\u0430\u0439\u043B\u043E\u0432",
  \u043C\u0438\u0445\u0430\u0438\u043B: "\u041C\u0438\u0445\u0430\u0439\u043B\u043E\u0432",
  \u044F\u043A\u043E\u0432\u044A: "\u042F\u043A\u043E\u0432\u043B\u0435\u0432",
  \u044F\u043A\u043E\u0432: "\u042F\u043A\u043E\u0432\u043B\u0435\u0432",
  \u0456\u0430\u043A\u043E\u0432\u044A: "\u0406\u0430\u043A\u043E\u0432\u043B\u0435\u0432",
  \u0438\u0430\u043A\u043E\u0432\u044A: "\u0418\u0430\u043A\u043E\u0432\u043B\u0435\u0432",
  \u0438\u043B\u0456\u044F: "\u0418\u043B\u044C\u0438\u043D",
  \u0456\u043B\u0456\u044F: "\u0406\u043B\u044C\u0438\u043D",
  \u0438\u043B\u044C\u044F: "\u0418\u043B\u044C\u0438\u043D"
};
function possessiveOf(given, hard) {
  const name = given.trim();
  if (name === "" || /\s/u.test(name)) return void 0;
  const sign = hard ? "\u044A" : "";
  const special = POSSESSIVE_STEM[name.toLowerCase()];
  if (special !== void 0) return `${special}${sign}`;
  let m = /^(.+[жшчщц])ъ?$/u.exec(name);
  if (m?.[1] !== void 0) return `${m[1]}\u0435\u0432${sign}`;
  m = /^(.+[бвгдзклмнпрстфхѳө])ъ?$/u.exec(name);
  if (m?.[1] !== void 0) return `${m[1]}\u043E\u0432${sign}`;
  m = /^(.+)ь$/u.exec(name);
  if (m?.[1] !== void 0 && /[бвгдзклмнпрстфх]$/u.test(m[1])) return `${m[1]}\u0435\u0432${sign}`;
  m = /^(.+[аеѣиіоуыэюя])й$/u.exec(name);
  if (m?.[1] !== void 0) return `${m[1]}\u0435\u0432${sign}`;
  m = /^(.+[бвгдзклмнпрстфхѳө])а$/u.exec(name);
  if (m?.[1] !== void 0) return `${m[1]}\u0438\u043D${sign}`;
  return void 0;
}
var FORMAL_STEM = {
  \u043F\u0430\u0432\u0435\u043B\u044A: "\u041F\u0430\u0432\u043B\u043E\u0432\u0438\u0447",
  \u043F\u0430\u0432\u0435\u043B: "\u041F\u0430\u0432\u043B\u043E\u0432\u0438\u0447",
  \u043B\u0435\u0432\u044A: "\u041B\u044C\u0432\u043E\u0432\u0438\u0447",
  \u043B\u0435\u0432: "\u041B\u044C\u0432\u043E\u0432\u0438\u0447",
  \u043C\u0438\u0445\u0430\u0438\u043B\u044A: "\u041C\u0438\u0445\u0430\u0439\u043B\u043E\u0432\u0438\u0447",
  \u043C\u0438\u0445\u0430\u0438\u043B: "\u041C\u0438\u0445\u0430\u0439\u043B\u043E\u0432\u0438\u0447",
  \u044F\u043A\u043E\u0432\u044A: "\u042F\u043A\u043E\u0432\u043B\u0435\u0432\u0438\u0447",
  \u044F\u043A\u043E\u0432: "\u042F\u043A\u043E\u0432\u043B\u0435\u0432\u0438\u0447",
  \u0434\u043C\u0438\u0442\u0440\u0438\u0439: "\u0414\u043C\u0438\u0442\u0440\u0438\u0435\u0432\u0438\u0447",
  \u0438\u043B\u0456\u044F: "\u0418\u043B\u044C\u0438\u0447",
  \u0456\u043B\u0456\u044F: "\u0406\u043B\u044C\u0438\u0447",
  \u0438\u043B\u044C\u044F: "\u0418\u043B\u044C\u0438\u0447",
  \u043B\u0443\u043A\u0430: "\u041B\u0443\u043A\u0438\u0447",
  \u0473\u043E\u043C\u0430: "\u0472\u043E\u043C\u0438\u0447",
  \u0444\u043E\u043C\u0430: "\u0424\u043E\u043C\u0438\u0447",
  \u043A\u0443\u0437\u044C\u043C\u0430: "\u041A\u0443\u0437\u044C\u043C\u0438\u0447",
  \u043D\u0438\u043A\u0438\u0442\u0430: "\u041D\u0438\u043A\u0438\u0442\u0438\u0447",
  \u0441\u0430\u0432\u0432\u0430: "\u0421\u0430\u0432\u0432\u0438\u0447"
};
var FORMAL_FEMALE = {
  \u0438\u043B\u044C\u0438\u0447: "\u0418\u043B\u044C\u0438\u043D\u0438\u0447\u043D\u0430",
  \u0456\u043B\u044C\u0438\u0447: "\u0406\u043B\u044C\u0438\u043D\u0438\u0447\u043D\u0430",
  \u043B\u0443\u043A\u0438\u0447: "\u041B\u0443\u043A\u0438\u043D\u0438\u0447\u043D\u0430",
  \u0473\u043E\u043C\u0438\u0447: "\u0472\u043E\u043C\u0438\u043D\u0438\u0447\u043D\u0430",
  \u0444\u043E\u043C\u0438\u0447: "\u0424\u043E\u043C\u0438\u043D\u0438\u0447\u043D\u0430",
  \u043A\u0443\u0437\u044C\u043C\u0438\u0447: "\u041A\u0443\u0437\u044C\u043C\u0438\u043D\u0438\u0447\u043D\u0430",
  \u043D\u0438\u043A\u0438\u0442\u0438\u0447: "\u041D\u0438\u043A\u0438\u0442\u0438\u0447\u043D\u0430",
  \u0441\u0430\u0432\u0432\u0438\u0447: "\u0421\u0430\u0432\u0432\u0438\u0447\u043D\u0430"
};
function formalOf(given, hard) {
  const name = given.trim();
  if (name === "" || /\s/u.test(name)) return void 0;
  const sign = hard ? "\u044A" : "";
  const special = FORMAL_STEM[name.toLowerCase()];
  if (special !== void 0) return `${special}${sign}`;
  let m = /^(.+[жшчщц])ъ?$/u.exec(name);
  if (m?.[1] !== void 0) return `${m[1]}\u0435\u0432\u0438\u0447${sign}`;
  m = /^(.+[бвгдзклмнпрстфхѳө])ъ?$/u.exec(name);
  if (m?.[1] !== void 0) return `${m[1]}\u043E\u0432\u0438\u0447${sign}`;
  m = /^(.+)ь$/u.exec(name);
  if (m?.[1] !== void 0 && /[бвгдзклмнпрстфх]$/u.test(m[1])) return `${m[1]}\u0435\u0432\u0438\u0447${sign}`;
  m = /^(.+)ий$/u.exec(name);
  if (m?.[1] !== void 0) return `${m[1]}\u044C\u0435\u0432\u0438\u0447${sign}`;
  m = /^(.+[аеѣиіоуыэюя])й$/u.exec(name);
  if (m?.[1] !== void 0) return `${m[1]}\u0435\u0432\u0438\u0447${sign}`;
  return void 0;
}
function patronymicFor(patronymic, to) {
  const word = patronymic.trim();
  const formalMale = /^(.+в)ичъ?$/u.exec(word);
  if (formalMale?.[1] !== void 0) return to === "female" ? `${formalMale[1]}\u043D\u0430` : word;
  const formalFemale = /^(.+в)на$/u.exec(word);
  if (formalFemale?.[1] !== void 0) {
    if (to === "female") return word;
    return `${formalFemale[1]}\u0438\u0447${word.includes("\u044A") ? "\u044A" : ""}`;
  }
  const shortMale = /^(.+ич)ъ?$/u.exec(word);
  if (shortMale?.[1] !== void 0) {
    if (to === "male") return word;
    return FORMAL_FEMALE[shortMale[1].toLowerCase()];
  }
  const shortFemale = Object.entries(FORMAL_FEMALE).find(
    ([, f]) => f.toLowerCase() === word.toLowerCase()
  );
  if (shortFemale !== void 0) {
    if (to === "female") return word;
    const male = shortFemale[0];
    return `${male.charAt(0).toUpperCase()}${male.slice(1)}`;
  }
  const possessive = /^(.+(?:ов|ев|ёв|ин|ын))[ъа]?$/u.exec(word);
  if (possessive?.[1] === void 0) return void 0;
  if (to === "female") return `${possessive[1]}\u0430`;
  return word.endsWith("\u0430") ? void 0 : word;
}
var personRow = external_exports.object({
  id: external_exports.number(),
  scan_id: external_exports.number(),
  event_id: external_exports.number().nullable(),
  gender: external_exports.enum(["male", "female"]).nullable(),
  given: external_exports.string().nullable(),
  patronymic: external_exports.string().nullable(),
  surname: external_exports.string().nullable()
});
var tieRow = external_exports.object({
  person_id: external_exports.number(),
  other_id: external_exports.number(),
  type: external_exports.string(),
  relation: external_exports.string().nullable(),
  up: external_exports.number().nullable(),
  down: external_exports.number().nullable()
});
var noteRow = external_exports.object({ person_id: external_exports.number(), value: external_exports.string() });
function filled(value) {
  return value !== null && value.trim() !== "";
}
function possessiveStyle(rows, derived) {
  let possessive = 0;
  let formal = 0;
  for (const row of rows) {
    if (!filled(row.patronymic) || derived.get(row.id)?.has("patronymic") === true) continue;
    if (/(ов|ев|ёв|ин|ын)[ъа]?$/u.test(row.patronymic)) possessive += 1;
    else if (/(ичъ|ич|вна|ична|чна)$/u.test(row.patronymic)) formal += 1;
  }
  return possessive >= formal;
}
function deriveNames(db, runId) {
  const rows = selectRows(
    db,
    personRow,
    `select id, scan_id, event_id, gender, given, patronymic, surname from person
      where run_id = ? order by id`,
    [runId]
  );
  const persons = new Map(rows.map((row) => [row.id, { ...row }]));
  const ties = selectRows(
    db,
    tieRow,
    "select person_id, other_id, type, relation, up, down from tie where run_id = ? order by id",
    [runId]
  );
  const heads = new Set(
    selectRows(
      db,
      external_exports.object({ head: external_exports.number() }),
      "select main_person_id as head from event where run_id = ? and main_person_id is not null",
      [runId]
    ).map((row) => row.head)
  );
  const derived = /* @__PURE__ */ new Map();
  for (const note of selectRows(
    db,
    noteRow,
    `select a.person_id, a.value from attribute a join person p on p.id = a.person_id
      where p.run_id = ? and a.type = 'note'`,
    [runId]
  )) {
    for (const part of derivedPartsOf(note.value)) {
      const set = derived.get(note.person_id) ?? /* @__PURE__ */ new Set();
      set.add(part);
      derived.set(note.person_id, set);
    }
  }
  const hard = rows.some(
    (row) => [row.given, row.surname, row.patronymic].some((w) => w?.trim().endsWith("\u044A") === true)
  );
  const possessive = possessiveStyle(rows, derived);
  const parents = /* @__PURE__ */ new Map();
  const spouses = /* @__PURE__ */ new Map();
  const isParent = /* @__PURE__ */ new Set();
  const siblingOf = /* @__PURE__ */ new Map();
  const add = (map, key, value) => {
    map.set(key, [...map.get(key) ?? [], value]);
  };
  for (const tie of ties) {
    if (tie.type === "child") {
      add(parents, tie.person_id, tie.other_id);
      isParent.add(tie.other_id);
    } else if (tie.type === "spouse") {
      add(spouses, tie.person_id, tie.other_id);
      add(spouses, tie.other_id, tie.person_id);
    } else if (
      // A sibling: `kin` 1:1 (the relation word, if any, says brother or sister), or a
      // `relative` written «брат», «сестра».
      tie.type === "kin" && tie.up === 1 && tie.down === 1 && (tie.relation === null || KIN_SIBLING.has(plain(tie.relation))) || tie.type === "relative" && tie.relation !== null && KIN_SIBLING.has(plain(tie.relation))
    ) {
      if (heads.has(tie.other_id)) siblingOf.set(tie.person_id, tie.other_id);
      else if (heads.has(tie.person_id)) siblingOf.set(tie.other_id, tie.person_id);
    }
  }
  const done = /* @__PURE__ */ new Map();
  const count = {
    surnames: { father: 0, mother: 0, husband: 0, sibling: 0 },
    patronymics: { father: 0, mother: 0, husband: 0, sibling: 0 }
  };
  const fill = (person, part, value, rule) => {
    if (value === void 0 || value.trim() === "" || filled(person[part])) return false;
    person[part] = value;
    const entry = done.get(person.id) ?? /* @__PURE__ */ new Map();
    entry.set(part, rule);
    done.set(person.id, entry);
    const set = derived.get(person.id) ?? /* @__PURE__ */ new Set();
    set.add(part);
    derived.set(person.id, set);
    count[part === "surname" ? "surnames" : "patronymics"][rule] += 1;
    return true;
  };
  const gendered = (p, gender) => p?.gender === gender ? p : void 0;
  const siblingHead = (person) => {
    const id = siblingOf.get(person.id);
    return id === void 0 ? void 0 : persons.get(id);
  };
  const sibling = (person) => gendered(siblingHead(person), "male");
  const surnameOf = (person, gender) => {
    const own = (parents.get(person.id) ?? []).map((id) => persons.get(id));
    const father = own.map((p) => gendered(p, "male")).find((p) => p !== void 0);
    const mother = own.map((p) => gendered(p, "female")).find((p) => p !== void 0);
    const husband = gender === "female" ? (spouses.get(person.id) ?? []).map((id) => gendered(persons.get(id), "male")).find((p) => p !== void 0) : void 0;
    if (husband !== void 0) {
      return filled(husband.surname) ? [surnameFor(husband.surname, "male", "female"), "husband"] : void 0;
    }
    if (gender === "female" && isParent.has(person.id)) return void 0;
    if (father !== void 0) {
      return filled(father.surname) ? [surnameFor(father.surname, "male", gender), "father"] : void 0;
    }
    if (mother !== void 0) {
      return filled(mother.surname) && derived.get(mother.id)?.has("surname") !== true ? [surnameFor(mother.surname, "female", gender), "mother"] : void 0;
    }
    const head = sibling(person);
    return head !== void 0 && filled(head.surname) ? [surnameFor(head.surname, "male", gender), "sibling"] : void 0;
  };
  const patronymicOf = (person, gender) => {
    const father = (parents.get(person.id) ?? []).map((id) => gendered(persons.get(id), "male")).find((p) => p !== void 0);
    if (father !== void 0) {
      if (!filled(father.given)) return void 0;
      const male = possessive ? possessiveOf(father.given, hard) : formalOf(father.given, hard);
      return [male === void 0 ? void 0 : patronymicFor(male, gender), "father"];
    }
    if ((parents.get(person.id)?.length ?? 0) > 0) return void 0;
    const head = siblingHead(person);
    return head !== void 0 && filled(head.patronymic) && derived.get(head.id)?.has("patronymic") !== true ? [patronymicFor(head.patronymic, gender), "sibling"] : void 0;
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const person of persons.values()) {
      const gender = person.gender;
      if (gender === null) continue;
      if (!filled(person.surname)) {
        const found = surnameOf(person, gender);
        if (found !== void 0) changed = fill(person, "surname", ...found) || changed;
      }
      if (!filled(person.patronymic)) {
        const found = patronymicOf(person, gender);
        if (found !== void 0) changed = fill(person, "patronymic", ...found) || changed;
      }
    }
  }
  inTransaction(db, () => {
    const setSurname = db.prepare(
      "update person set surname = ? where id = ? and (surname is null or trim(surname) = '')"
    );
    const setPatronymic = db.prepare(
      "update person set patronymic = ? where id = ? and (patronymic is null or trim(patronymic) = '')"
    );
    const note = db.prepare(
      "insert into attribute (run_id, scan_id, type, person_id, value) values (?, ?, 'note', ?, ?)"
    );
    for (const [id, entry] of done) {
      const person = persons.get(id);
      if (person === void 0) continue;
      if (entry.has("surname")) setSurname.run(person.surname, id);
      if (entry.has("patronymic")) setPatronymic.run(person.patronymic, id);
      for (const rule of DERIVE_RULES) {
        const parts = new Set([...entry].filter(([, r]) => r === rule).map(([part]) => part));
        if (parts.size > 0) note.run(runId, person.scan_id, id, derivedNote(parts, rule));
      }
    }
  });
  return { persons: done.size, ...count };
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
        `select ${kind} as text, count(*) as count from person p where ${kind} is not null
          and not ${derivedPartSql(kind)}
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
    continues: event.continues,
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
function ageText(member, eventYear) {
  if (member.age === void 0) return null;
  const { age, age_year: year } = member;
  return year === void 0 || year === eventYear ? String(age) : `${String(age)} (${String(year)})`;
}
function wholeYears(member) {
  if (typeof member.age === "number") return member.age;
  if (member.age === void 0 || member.age_year === void 0) return void 0;
  const fraction = /^(?:(\d+) )?\d+\/\d+$/.exec(member.age);
  return fraction === null ? void 0 : Number(fraction[1] ?? 0);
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
  const memberIds = selectRows(
    db,
    external_exports.object({ id: external_exports.number() }),
    "select id from person where event_id = ? order by id",
    [event.id]
  ).map((row) => row.id);
  return {
    eventId: event.id,
    headId: event.main_person_id,
    spouseId: spouse?.person_id,
    memberIds
  };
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
      const years = wholeYears(member);
      const birth = years === void 0 ? void 0 : birthRange(member.age_year ?? eventYear, years);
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
          ageText(member, eventYear),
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
    const main = mains[0];
    let eventId;
    if (continued !== void 0) {
      eventId = continued.eventId;
    } else {
      if (main === void 0) throw new Error("unreachable: an event without a main person");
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
          lookup(memberIds, main.member.key, "person"),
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
      const position = /^@(\d+)$/.exec(ref)?.[1];
      if (position !== void 0) {
        if (continued === void 0) throw new Error(`\xAB${ref}\xBB is only for a continued household`);
        const id = continued.memberIds[Number(position) - 1];
        if (id === void 0) throw new Error(`the continued household has no member ${position}`);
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
        const key = `v${String(places.length + 1)}`;
        if (rest === "-") {
          const carried = options.previous?.place;
          if (carried === void 0) fail(n, "\xABplace -\xBB: no place before this scan to continue");
          places.push({
            key,
            name: carried.name,
            ...carried.type === void 0 ? {} : { type: carried.type }
          });
          currentPlace = key;
          return;
        }
        const [name, type] = [rest.split(/\s+/).slice(0, -1).join(" "), rest.split(/\s+/).at(-1)];
        const typed = type !== void 0 && /^[a-z]+$/.test(type) && name !== "";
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
        section = rest === "-" ? options.previous?.section : rest === "" ? void 0 : rest;
        return;
      case "house":
        if (rest === "") fail(n, "\xABhouse\xBB needs the number");
        pendingHouse = rest;
        return;
      case "cont": {
        const parts = rest.split(/\s+/);
        if (parts[0] === "-") {
          const before = options.previous;
          if (before === void 0) fail(n, "\xABcont -\xBB: no household before this scan to continue");
          pendingCont = {
            scan: before.scan,
            household: before.household,
            spouse: parts[1] === "spouse" || before.spouse
          };
          current = void 0;
          return;
        }
        const [s = "", h = "", flag] = parts;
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

// src/indexing/compact-run.ts
function runCounters(db, runId) {
  const counter = (gender) => selectRows(
    db,
    external_exports.object({ n: external_exports.number() }),
    `select coalesce(max(cast(a.value as integer)), 0) as n from attribute a
         join person p on p.id = a.person_id
        where a.type = 'serial' and p.run_id = ? and p.gender = ?`,
    [runId, gender]
  )[0]?.n ?? 0;
  return { m: counter("male"), f: counter("female") };
}
function runTail(db, runId) {
  const event = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      key: external_exports.string(),
      scan: external_exports.string(),
      head: external_exports.number(),
      place: external_exports.string().nullable(),
      type: external_exports.string().nullable()
    }),
    `select e.id, e.key, s.name as scan, e.main_person_id as head, p.name as place, p.type
       from event e join scan s on s.id = e.scan_id left join place p on p.id = e.place_id
      where e.run_id = ? and e.type = 'confession' and e.main_person_id is not null
        and e.key is not null
      order by e.id desc limit 1`,
    [runId]
  )[0];
  if (event === void 0) return void 0;
  const spouse = selectRows(
    db,
    external_exports.object({ n: external_exports.number() }),
    "select count(*) as n from tie where event_id = ? and other_id = ? and type = 'spouse'",
    [event.id, event.head]
  )[0]?.n ?? 0;
  const section = selectRows(
    db,
    external_exports.object({ value: external_exports.string() }),
    "select value from attribute where event_id = ? and type = 'status' order by id desc limit 1",
    [event.id]
  )[0]?.value;
  return {
    scan: event.scan,
    household: event.key,
    spouse: spouse > 0,
    ...event.place === null ? {} : { place: { name: event.place, ...event.type === null ? {} : { type: event.type } } },
    ...section === void 0 ? {} : { section }
  };
}
function compactIntoRun(db, runId, text2, options = {}) {
  const previous = runTail(db, runId);
  const { reading, summary } = compactToReading(text2, {
    start: runCounters(db, runId),
    ...previous === void 0 ? {} : { previous },
    markup: (scan) => modelLines(db, scan)
  });
  const result = ingestReading(
    db,
    runId,
    reading,
    options.base === void 0 ? {} : { base: options.base }
  );
  return { summary, result, derived: deriveNames(db, runId) };
}

export {
  SOURCE_TYPES,
  REPOSITORY_TYPES,
  addSource,
  distance,
  surnamesOf,
  adoptSource,
  loadBase,
  deriveNames,
  parseNameKind,
  caseHints,
  formatHints,
  ingestReading,
  compactIntoRun
};
