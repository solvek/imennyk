// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  SCHEMA_VERSION,
  selectRows
} from "./chunk-ENQLDBQW.mjs";
import {
  __toESM,
  external_exports,
  localCase,
  localWorkspace,
  processPlace,
  require_dist
} from "./chunk-MPNXLOU2.mjs";

// src/export/command.ts
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";

// src/export/glx.ts
var import_yaml = __toESM(require_dist(), 1);
var int = external_exports.number().int();
var text = external_exports.string().nullable();
var Meta = external_exports.object({ user_version: int });
var Repository = external_exports.object({ id: int, type: external_exports.string(), name: external_exports.string(), abbr: text, url: text });
var Source = external_exports.object({
  id: int,
  repo_id: int.nullable(),
  type: external_exports.string(),
  period_from: text,
  period_to: text,
  title: external_exports.string(),
  callno: text,
  url: text
});
var Scan = external_exports.object({
  id: int,
  name: external_exports.string(),
  url: external_exports.string(),
  width: int,
  height: int,
  md5: text,
  source_id: int.nullable()
});
var Run = external_exports.object({
  id: int,
  started_at: external_exports.string(),
  model: external_exports.string(),
  effort: text,
  note: text,
  sample_size: int.nullable(),
  sample_errors: int.nullable(),
  wer: external_exports.number().nullable()
});
var Layout = external_exports.object({
  id: int,
  scan_id: int,
  version: int,
  origin: external_exports.string(),
  tool: text
});
var Segment = external_exports.object({
  id: int,
  layout_id: int,
  kind: external_exports.string(),
  parent_id: int.nullable(),
  ord: int,
  polygon: text,
  x0: external_exports.number().nullable(),
  y0: external_exports.number().nullable(),
  x1: external_exports.number().nullable(),
  y1: external_exports.number().nullable(),
  text
});
var Place = external_exports.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  name: external_exports.string(),
  type: text
});
var Person = external_exports.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  gender: text,
  given: text,
  patronymic: text,
  surname: text,
  age: text,
  birth_from: int.nullable(),
  birth_to: int.nullable(),
  birth_qual: text,
  event_id: int.nullable(),
  place_id: int.nullable()
});
var Event = external_exports.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  type: external_exports.string(),
  main_person_id: int.nullable(),
  year: int.nullable(),
  place_id: int.nullable(),
  number: text,
  source_id: int.nullable(),
  date_from: text,
  date_to: text,
  date_qual: text,
  reg_date: text
});
var Tie = external_exports.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  person_id: int,
  other_id: int,
  type: external_exports.string(),
  relation: text,
  up: int.nullable(),
  down: int.nullable(),
  event_id: int.nullable()
});
var NameMention = external_exports.object({
  id: int,
  person_id: int,
  kind: external_exports.string(),
  text: external_exports.string()
});
var Doubt = external_exports.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  element: external_exports.string(),
  person_id: int.nullable(),
  place_id: int.nullable(),
  read_text: text,
  variants: text,
  unreadable: int,
  note: text,
  resolution: text,
  status: external_exports.string()
});
var Attribute = external_exports.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  type: external_exports.string(),
  person_id: int.nullable(),
  event_id: int.nullable(),
  tie_id: int.nullable(),
  place_id: int.nullable(),
  on_scan: int,
  value: external_exports.string()
});
var DdbMap = external_exports.object({ kind: external_exports.string(), local_id: int, ddb_id: int });
function obj(entries) {
  const result = {};
  for (const [key, value] of Object.entries(entries)) if (value !== void 0) result[key] = value;
  return result;
}
var present = (value) => value === null || value === "" ? void 0 : value;
var notesOf = (lines) => {
  const kept = lines.filter((line) => line !== void 0 && line !== "");
  return kept.length === 0 ? void 0 : kept.join("\n");
};
var Archive = class {
  folders = /* @__PURE__ */ new Map();
  used = /* @__PURE__ */ new Map();
  add(folder, entity) {
    let entities = this.folders.get(folder);
    if (entities === void 0) {
      entities = /* @__PURE__ */ new Map();
      this.folders.set(folder, entities);
    }
    if (entities.has(entity.id)) throw new Error(`the archive has \xAB${entity.id}\xBB twice`);
    entities.set(entity.id, entity.body);
  }
  /** Remembers a key of a vocabulary the archive uses, with the note that tells what it is. */
  use(vocabulary, key, custom) {
    let keys = this.used.get(vocabulary);
    if (keys === void 0) {
      keys = /* @__PURE__ */ new Set();
      this.used.set(vocabulary, keys);
    }
    keys.add(custom ? `${key}\0custom` : key);
  }
  /** The body of an entity added earlier, to be completed. */
  body(folder, id) {
    const body = this.folders.get(folder)?.get(id);
    if (body === void 0) throw new Error(`no ${folder} \xAB${id}\xBB in the archive`);
    return body;
  }
  files() {
    const files = /* @__PURE__ */ new Map();
    const dump = (value) => (0, import_yaml.stringify)(value, {
      lineWidth: 0,
      defaultStringType: "QUOTE_DOUBLE",
      defaultKeyType: "PLAIN"
    });
    for (const [folder, entities] of this.folders) {
      for (const [id, body] of entities)
        files.set(`${folder}/${id}.glx`, dump({ [folder]: { [id]: body } }));
    }
    for (const [vocabulary, keys] of this.used) {
      const entries = {};
      for (const raw of [...keys].toSorted()) {
        const [key = "", custom] = raw.split("\0");
        entries[key] = custom === void 0 ? { label: key } : { label: key, description: "Custom: not in the standard vocabulary of GLX." };
      }
      files.set(
        `vocabularies/${vocabulary.replaceAll("_", "-")}.glx`,
        dump({ [vocabulary]: entries })
      );
    }
    return new Map([...files].toSorted(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  }
};
var EVENT_TYPES = {
  birth: ["birth", false],
  baptism: ["baptism", false],
  marriage: ["marriage", false],
  banns: ["marriage_banns", false],
  divorce: ["divorce", false],
  death: ["death", false],
  burial: ["burial", false],
  census: ["census", false],
  confession: ["confession", true],
  residence: ["residence", false],
  occupation: ["occupation", true],
  military: ["military_service", false],
  emigration: ["emigration", false],
  education: ["education", true],
  property: ["property", true]
};
var PLACE_TYPES = {
  country: ["country", false],
  region: ["region", false],
  district: ["district", false],
  volost: ["volost", true],
  parish: ["parish", false],
  settlement: ["locality", false],
  colony: ["colony", true],
  hamlet: ["hamlet", true],
  church: ["church", false],
  cemetery: ["cemetery", false],
  street: ["street", false],
  building: ["building", false]
};
var STANDARD_SOURCE_TYPES = /* @__PURE__ */ new Set([
  "vital_record",
  "census",
  "church_register",
  "book",
  "database",
  "manuscript",
  "other"
]);
var STANDARD_REPOSITORY_TYPES = /* @__PURE__ */ new Set([
  "archive",
  "library",
  "church",
  "database",
  "museum",
  "registry",
  "university",
  "government_agency",
  "other"
]);
var TIE_ROLE = {
  child: ["parent", false],
  spouse: ["spouse", false],
  godparent: ["godparent", false],
  witness: ["witness", false],
  officiant: ["officiant", false],
  midwife: ["midwife", true],
  informant: ["informant", false],
  friend: ["associate", false],
  kin: ["relative", true],
  relative: ["relative", true],
  mentioned: ["mentioned", true]
};
var RESOLVED_DOUBTS = /* @__PURE__ */ new Set(["confirmed", "fixed"]);
var EVENT_ROLE_TIES = /* @__PURE__ */ new Set([
  "godparent",
  "witness",
  "officiant",
  "midwife",
  "informant",
  "mentioned"
]);
var DATE_PREFIX = {
  calculated: "CAL ",
  estimated: "EST ",
  about: "ABT "
};
function dateOf(from, to, qual, year) {
  if (from === null && to === null) return year === null ? void 0 : String(year);
  const first = from ?? to ?? "";
  const last = to ?? from ?? "";
  return first === last ? `${DATE_PREFIX[qual ?? ""] ?? ""}${first}` : `BET ${first} AND ${last}`;
}
function birthDate(from, to, qual) {
  if (from === null && to === null) return void 0;
  const first = from ?? to ?? 0;
  const last = to ?? from ?? 0;
  return first === last ? `${DATE_PREFIX[qual ?? ""] ?? ""}${String(first)}` : `BET ${String(first)} AND ${String(last)}`;
}
function exportGlxReport(db, options = {}) {
  const [{ user_version: version } = { user_version: 0 }] = selectRows(
    db,
    Meta,
    "pragma user_version"
  );
  if (version !== SCHEMA_VERSION)
    throw new Error(
      `the bank is of version ${String(version)}, the export reads version ${String(SCHEMA_VERSION)}`
    );
  const q = (schema, from) => selectRows(db, schema, `select * from ${from}`);
  const repositories = q(Repository, "repository order by id");
  const sources = q(Source, "source order by id");
  const scans = q(Scan, "scan order by id");
  const runs = q(Run, "run order by id");
  const layouts = q(Layout, "layout order by id");
  const segments = q(Segment, "segment order by id");
  const places = q(Place, "place order by id");
  const persons = q(Person, "person order by id");
  const events = q(Event, "event order by id");
  const ties = q(Tie, "tie order by id");
  const mentions = q(NameMention, "name_mention order by id");
  const doubts = q(Doubt, "doubt order by id");
  const attributes = q(Attribute, "attribute order by id");
  const ddb = q(DdbMap, "ddb_map order by kind, local_id");
  const archive = new Archive();
  const scanById = new Map(scans.map((scan) => [scan.id, scan]));
  const segmentById = new Map(segments.map((segment) => [segment.id, segment]));
  const layoutById = new Map(layouts.map((layout) => [layout.id, layout]));
  const personById = new Map(persons.map((person) => [person.id, person]));
  const ddbOf = (kind, id) => ddb.find((row) => row.kind === kind && row.local_id === id)?.ddb_id;
  const externalIds = (kind, id) => {
    const value = ddbOf(kind, id);
    return value === void 0 ? void 0 : [{ value: String(value), fields: { type: "ddb" } }];
  };
  const ddbNote = (kind, id) => {
    const value = ddbOf(kind, id);
    return value === void 0 ? void 0 : `\u041F\u0440\u0435\u0434\u043E\u043A (${kind}): ${String(value)}`;
  };
  for (const repository of repositories) {
    const standard = STANDARD_REPOSITORY_TYPES.has(repository.type);
    archive.use("repository_types", standard ? repository.type : "other", false);
    archive.add("repositories", {
      id: `repository-${String(repository.id)}`,
      body: obj({
        name: repository.name,
        type: standard ? repository.type : "other",
        website: present(repository.url),
        notes: notesOf([
          repository.abbr === null ? void 0 : `\u0421\u043A\u043E\u0440\u043E\u0447\u0435\u043D\u043E: ${repository.abbr}`,
          standard ? void 0 : `\u0422\u0438\u043F \u0443 \u0431\u0430\u043D\u0446\u0456: ${repository.type}`
        ]),
        properties: obj({ external_ids: externalIds("repository", repository.id) })
      })
    });
  }
  const soleSource = sources.length === 1 ? sources[0]?.id : void 0;
  const sourceIdOf = (id) => {
    const owner = id ?? soleSource;
    return owner === void 0 ? "source-unsourced" : `source-${String(owner)}`;
  };
  for (const source of sources) {
    const standard = STANDARD_SOURCE_TYPES.has(source.type);
    archive.use("source_types", standard ? source.type : "other", false);
    const period = source.period_from === null && source.period_to === null ? void 0 : `${source.period_from ?? ""}\u2013${source.period_to ?? ""}`;
    archive.add("sources", {
      id: sourceIdOf(source.id),
      body: obj({
        title: source.title,
        type: standard ? source.type : "other",
        repository: source.repo_id === null ? void 0 : `repository-${String(source.repo_id)}`,
        notes: notesOf([
          standard ? void 0 : `\u0422\u0438\u043F \u0443 \u0431\u0430\u043D\u0446\u0456: ${source.type}`,
          source.callno === null ? void 0 : `\u0428\u0438\u0444\u0440: ${source.callno}`,
          period === void 0 ? void 0 : `\u0420\u043E\u043A\u0438: ${period}`
        ]),
        properties: obj({
          call_number: present(source.callno),
          url: present(source.url),
          coverage: period,
          external_ids: externalIds("source", source.id)
        })
      })
    });
  }
  if (soleSource === void 0 && scans.some((scan) => scan.source_id === null)) {
    archive.use("source_types", "other", false);
    archive.add("sources", {
      id: "source-unsourced",
      body: { title: "\u0411\u0435\u0437 \u0434\u0436\u0435\u0440\u0435\u043B\u0430 (\u0441\u043A\u0430\u043D\u0438, \u0449\u043E \u043D\u0435 \u0432\u0456\u0434\u043D\u0435\u0441\u0435\u043D\u043E \u0434\u043E \u0441\u043F\u0440\u0430\u0432\u0438)", type: "other" }
    });
  }
  const scanNotes = /* @__PURE__ */ new Map();
  for (const attribute of attributes) {
    if (attribute.on_scan === 1)
      scanNotes.set(attribute.scan_id, [
        ...scanNotes.get(attribute.scan_id) ?? [],
        `${attribute.type}: ${attribute.value}`
      ]);
  }
  for (const scan of scans) {
    archive.use("media_types", "scan", false);
    archive.add("media", {
      id: `media-scan-${String(scan.id)}`,
      body: obj({
        uri: scan.url,
        type: "scan",
        title: `\u0421\u043A\u0430\u043D ${scan.name}`,
        notes: notesOf([
          scan.md5 === null ? void 0 : `md5: ${scan.md5}`,
          ...scanNotes.get(scan.id) ?? []
        ]),
        properties: { width: scan.width, height: scan.height }
      })
    });
    archive.add("citations", {
      id: `citation-scan-${String(scan.id)}`,
      body: obj({
        source: sourceIdOf(scan.source_id),
        media: [`media-scan-${String(scan.id)}`],
        properties: { locator: `\u0441\u043A\u0430\u043D ${scan.name}`, url: scan.url }
      })
    });
  }
  const inheritedText = (segment) => {
    if (segment.text !== null) return { text: segment.text, own: true };
    for (let parent = segment.parent_id; parent !== null; ) {
      const found = segmentById.get(parent);
      if (found === void 0) return void 0;
      if (found.text !== null) return { text: found.text, own: false };
      parent = found.parent_id;
    }
    return void 0;
  };
  const citationNotes = /* @__PURE__ */ new Map();
  const noteCitation = (citation, line) => {
    citationNotes.set(citation, [...citationNotes.get(citation) ?? [], line]);
  };
  for (const segment of segments) {
    const layout = layoutById.get(segment.layout_id);
    const scan = layout === void 0 ? void 0 : scanById.get(layout.scan_id);
    if (layout === void 0 || scan === void 0)
      throw new Error(`segment ${String(segment.id)} has no layout or scan`);
    const id = String(segment.id);
    const effective = inheritedText(segment);
    let medium;
    if (segment.x0 !== null && segment.y0 !== null && segment.x1 !== null && segment.y1 !== null) {
      archive.use("media_types", "scan", false);
      medium = `media-segment-${id}`;
      archive.add("media", {
        id: medium,
        body: {
          uri: scan.url,
          type: "scan",
          title: `\u0421\u043A\u0430\u043D ${scan.name}, ${segment.kind} ${String(segment.ord)}`,
          properties: {
            crop: {
              left: Math.round(segment.x0 * scan.width),
              top: Math.round(segment.y0 * scan.height),
              width: Math.round((segment.x1 - segment.x0) * scan.width),
              height: Math.round((segment.y1 - segment.y0) * scan.height)
            }
          }
        }
      });
    }
    archive.add("citations", {
      id: `citation-segment-${id}`,
      body: obj({
        source: sourceIdOf(scan.source_id),
        media: [...medium === void 0 ? [] : [medium], `media-scan-${String(scan.id)}`],
        properties: obj({
          locator: `\u0441\u043A\u0430\u043D ${scan.name}, ${segment.kind} ${String(segment.ord)}`,
          url: scan.url,
          text_from_source: effective?.text,
          external_ids: externalIds("segment", segment.id)
        }),
        notes: notesOf([
          `\u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0430: \u0432\u0435\u0440\u0441\u0456\u044F ${String(layout.version)}, ${layout.origin}${layout.tool === null ? "" : `, ${layout.tool}`}`,
          segment.parent_id === null ? void 0 : `\u0427\u0430\u0441\u0442\u0438\u043D\u0430 \u0441\u0435\u0433\u043C\u0435\u043D\u0442\u0430 ${String(segment.parent_id)}`,
          effective !== void 0 && !effective.own ? "\u0422\u0435\u043A\u0441\u0442 \u0443\u0437\u044F\u0442\u043E \u0437 \u0431\u0430\u0442\u044C\u043A\u0456\u0432\u0441\u044C\u043A\u043E\u0433\u043E \u0441\u0435\u0433\u043C\u0435\u043D\u0442\u0430." : void 0,
          segment.polygon === null ? void 0 : `\u041A\u043E\u043D\u0442\u0443\u0440 (\u0447\u0430\u0441\u0442\u043A\u0438 \u0448\u0438\u0440\u0438\u043D\u0438 \u0439 \u0432\u0438\u0441\u043E\u0442\u0438 \u0441\u043A\u0430\u043D\u0430): ${segment.polygon}`
        ])
      })
    });
  }
  const citationOf = (scanId, segmentId) => segmentId === null ? `citation-scan-${String(scanId)}` : `citation-segment-${String(segmentId)}`;
  for (const place of places) {
    const mapped = place.type === null ? void 0 : PLACE_TYPES[place.type];
    if (mapped !== void 0) archive.use("place_types", mapped[0], mapped[1]);
    archive.add("places", {
      id: `place-${String(place.id)}`,
      body: obj({
        name: place.name,
        type: mapped?.[0],
        properties: obj({ external_ids: externalIds("place", place.id) })
      })
    });
  }
  const written = /* @__PURE__ */ new Map();
  for (const mention of mentions) {
    written.set(mention.person_id, [
      ...written.get(mention.person_id) ?? [],
      `\u0417\u0430\u043F\u0438\u0441\u0430\u043D\u043E (${mention.kind}): ${mention.text}`
    ]);
  }
  for (const person of persons) {
    const name = [person.given, person.patronymic, person.surname].filter((part) => part !== null).join(" ");
    const sex = person.gender ?? void 0;
    archive.add("persons", {
      id: `person-${String(person.id)}`,
      body: obj({
        properties: obj({
          name: name === "" ? void 0 : obj({
            value: name,
            fields: obj({
              given: present(person.given),
              surname: present(person.surname)
            })
          }),
          sex,
          residence: person.place_id === null ? void 0 : `place-${String(person.place_id)}`,
          external_ids: externalIds("person", person.id)
        }),
        notes: notesOf(written.get(person.id) ?? [])
      })
    });
  }
  if (persons.some((person) => person.gender !== null)) {
    for (const key of new Set(
      persons.flatMap((person) => person.gender === null ? [] : [person.gender])
    ))
      archive.use("sex_types", key, false);
  }
  const participantsOf = (event) => {
    const eventTies = ties.filter((tie) => tie.event_id === event.id);
    const ids = new Set(
      persons.filter((person) => person.event_id === event.id).map((person) => person.id)
    );
    if (event.main_person_id !== null) ids.add(event.main_person_id);
    for (const tie of eventTies) {
      ids.add(tie.person_id);
      ids.add(tie.other_id);
    }
    return [...ids].filter((id) => personById.has(id)).toSorted((a, b) => a - b).map((id) => {
      let role = ["mentioned", true];
      if (id === event.main_person_id) role = ["principal", false];
      else {
        const asOther = eventTies.find(
          (tie) => tie.other_id === id && TIE_ROLE[tie.type] !== void 0
        );
        const asPerson = eventTies.find((tie) => tie.person_id === id && tie.type === "child");
        const mapped = asOther === void 0 ? void 0 : TIE_ROLE[asOther.type];
        if (mapped !== void 0) role = mapped;
        else if (asPerson !== void 0) role = ["child", false];
      }
      archive.use("participant_roles", role[0], role[1]);
      return { person: `person-${String(id)}`, role: role[0] };
    });
  };
  const skipped = new Set(
    events.filter((event) => participantsOf(event).length === 0).map((event) => event.id)
  );
  for (const event of events) {
    if (skipped.has(event.id)) continue;
    const [type, custom] = EVENT_TYPES[event.type] ?? [event.type, true];
    archive.use("event_types", type, custom);
    archive.add("events", {
      id: `event-${String(event.id)}`,
      body: obj({
        type,
        date: dateOf(event.date_from, event.date_to, event.date_qual, event.year),
        place: event.place_id === null ? void 0 : `place-${String(event.place_id)}`,
        participants: participantsOf(event),
        notes: notesOf([
          event.number === null ? void 0 : `\u041D\u043E\u043C\u0435\u0440 \u0437\u0430\u043F\u0438\u0441\u0443: ${event.number}`,
          event.reg_date === null ? void 0 : `\u0414\u0430\u0442\u0430 \u0430\u043A\u0442\u0443: ${event.reg_date}`,
          event.date_from !== null && event.date_to !== null && event.date_from !== event.date_to && event.date_qual !== null ? `\u042F\u043A\u0456\u0441\u0442\u044C \u0434\u0430\u0442\u0438: ${event.date_qual}` : void 0,
          ddbNote("event", event.id)
        ])
      })
    });
  }
  for (const person of persons) {
    const date = birthDate(person.birth_from, person.birth_to, person.birth_qual);
    if (date === void 0 && person.age === null) continue;
    archive.use("event_types", "birth", false);
    archive.use("participant_roles", "principal", false);
    archive.add("events", {
      id: `event-person-${String(person.id)}-birth`,
      body: obj({
        type: "birth",
        date,
        participants: [{ person: `person-${String(person.id)}`, role: "principal" }],
        notes: notesOf([
          person.age === null ? void 0 : `\u0412\u0456\u043A \u0437\u0430 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u043E\u043C: ${person.age}`,
          "\u041D\u0430\u0440\u043E\u0434\u0436\u0435\u043D\u043D\u044F \u043E\u0431\u0447\u0438\u0441\u043B\u0435\u043D\u043E \u0437 \u0432\u0456\u043A\u0443, \u0430 \u043D\u0435 \u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043E \u0432 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0456."
        ])
      })
    });
  }
  const relationshipType = /* @__PURE__ */ new Map();
  const parentType = options.parentChildType ?? "parent_child";
  for (const tie of ties) {
    if (tie.event_id !== null && EVENT_ROLE_TIES.has(tie.type)) continue;
    const id = `relationship-${String(tie.id)}`;
    let type;
    let roles;
    switch (tie.type) {
      case "child":
        [type, roles] = [parentType, ["child", "parent"]];
        break;
      case "spouse":
        [type, roles] = ["marriage", ["spouse", "spouse"]];
        break;
      case "godparent":
        [type, roles] = ["godparent", ["godchild", "godparent"]];
        break;
      case "kin":
      case "relative":
        [type, roles] = ["relative", ["relative", "relative"]];
        break;
      default:
        [type, roles] = ["associate", ["associate", "associate"]];
    }
    relationshipType.set(tie.id, type);
    archive.use("relationship_types", type, false);
    archive.use("participant_roles", roles[0], roles[0] === "relative");
    archive.use("participant_roles", roles[1], roles[1] === "relative");
    archive.add("relationships", {
      id,
      body: obj({
        type,
        participants: [
          { person: `person-${String(tie.person_id)}`, role: roles[0] },
          { person: `person-${String(tie.other_id)}`, role: roles[1] }
        ],
        notes: notesOf([
          ["child", "spouse", "godparent", "kin", "relative"].includes(tie.type) ? void 0 : `\u0417\u0432'\u044F\u0437\u043E\u043A \u0443 \u0431\u0430\u043D\u0446\u0456: ${tie.type}`,
          tie.relation === null ? void 0 : `\u0421\u043F\u043E\u0440\u0456\u0434\u043D\u0435\u043D\u0456\u0441\u0442\u044C: ${tie.relation}`,
          tie.up === null && tie.down === null ? void 0 : `\u0429\u0430\u0431\u043B\u0456: \u0432\u0433\u043E\u0440\u0443 ${String(tie.up ?? "")}, \u0432\u043D\u0438\u0437 ${String(tie.down ?? "")}`,
          tie.event_id === null ? void 0 : `\u0417\u0430\u043F\u0438\u0441: event-${String(tie.event_id)}`,
          ddbNote("tie", tie.id)
        ])
      })
    });
  }
  const evidence = (kind, subjectKey, subjectId, scanId, segmentId, claim, sourceId) => {
    if (claim === void 0) return;
    archive.add("assertions", {
      id: `assertion-${kind}-${subjectId.slice(subjectId.indexOf("-") + 1)}`,
      body: obj({
        subject: { [subjectKey]: subjectId },
        property: claim.property,
        value: claim.value,
        confidence: claim.confidence,
        status: claim.status,
        citations: [citationOf(scanId, segmentId)],
        sources: sourceId === void 0 || sourceId === null ? void 0 : [sourceIdOf(sourceId)]
      })
    });
  };
  for (const person of persons) {
    const name = [person.given, person.patronymic, person.surname].filter((part) => part !== null).join(" ");
    evidence(
      "person",
      "person",
      `person-${String(person.id)}`,
      person.scan_id,
      person.segment_id,
      name === "" ? void 0 : { property: "name", value: name }
    );
  }
  for (const event of events.filter((event2) => !skipped.has(event2.id)))
    evidence(
      "event",
      "event",
      `event-${String(event.id)}`,
      event.scan_id,
      event.segment_id,
      { property: "type", value: (EVENT_TYPES[event.type] ?? [event.type])[0] },
      event.source_id
    );
  for (const place of places)
    evidence("place", "place", `place-${String(place.id)}`, place.scan_id, place.segment_id, {
      property: "name",
      value: place.name
    });
  const doubted = new Set(
    doubts.filter((doubt) => doubt.person_id !== null && !RESOLVED_DOUBTS.has(doubt.status)).map((doubt) => doubt.person_id)
  );
  for (const tie of ties) {
    if (tie.event_id !== null && EVENT_ROLE_TIES.has(tie.type)) continue;
    const type = relationshipType.get(tie.id);
    const disputed = tie.type === "child" && (doubted.has(tie.person_id) || doubted.has(tie.other_id));
    if (disputed) archive.use("confidence_levels", "low", false);
    evidence(
      "relationship",
      "relationship",
      `relationship-${String(tie.id)}`,
      tie.scan_id,
      tie.segment_id,
      type === void 0 ? void 0 : disputed ? { property: "type", value: type, status: "disputed", confidence: "low" } : { property: "type", value: type }
    );
  }
  for (const attribute of attributes) {
    if (attribute.on_scan === 1) continue;
    if (attribute.person_id === null && attribute.event_id !== null && skipped.has(attribute.event_id))
      continue;
    const subject = attribute.person_id !== null ? ["person", `person-${String(attribute.person_id)}`] : attribute.event_id !== null ? ["event", `event-${String(attribute.event_id)}`] : attribute.tie_id !== null ? ["relationship", `relationship-${String(attribute.tie_id)}`] : attribute.place_id !== null ? ["place", `place-${String(attribute.place_id)}`] : void 0;
    if (subject === void 0) throw new Error(`attribute ${String(attribute.id)} has no subject`);
    archive.add("assertions", {
      id: `assertion-attribute-${String(attribute.id)}`,
      body: {
        subject: { [subject[0]]: subject[1] },
        property: attribute.type,
        value: attribute.value,
        citations: [citationOf(attribute.scan_id, attribute.segment_id)]
      }
    });
  }
  for (const doubt of doubts) {
    const subject = doubt.person_id !== null ? ["person", `person-${String(doubt.person_id)}`] : doubt.place_id !== null ? ["place", `place-${String(doubt.place_id)}`] : void 0;
    const lines = [
      doubt.variants === null ? void 0 : `\u0412\u0430\u0440\u0456\u0430\u043D\u0442\u0438: ${doubt.variants}`,
      doubt.unreadable === 1 ? "\u041D\u0435 \u0447\u0438\u0442\u0430\u0454\u0442\u044C\u0441\u044F." : void 0,
      doubt.note === null ? void 0 : `\u041F\u0440\u0438\u043C\u0456\u0442\u043A\u0430: ${doubt.note}`,
      doubt.resolution === null ? void 0 : `\u0420\u043E\u0437\u0432'\u044F\u0437\u0430\u043D\u043D\u044F: ${doubt.resolution}`,
      `\u0421\u0442\u0430\u043D \u0441\u0443\u043C\u043D\u0456\u0432\u0443 \u0432 \u0431\u0430\u043D\u0446\u0456: ${doubt.status}`
    ];
    const citation = citationOf(doubt.scan_id, doubt.segment_id);
    if (subject === void 0) {
      noteCitation(
        citation,
        `\u0421\u0443\u043C\u043D\u0456\u0432 (${doubt.element}) \xAB${doubt.read_text ?? ""}\xBB: ${lines.filter((line) => line !== void 0).join("; ")}`
      );
      continue;
    }
    archive.use("confidence_levels", "low", false);
    archive.add("assertions", {
      id: `assertion-doubt-${String(doubt.id)}`,
      body: obj({
        subject: { [subject[0]]: subject[1] },
        property: doubt.element,
        value: doubt.read_text ?? void 0,
        confidence: "low",
        status: RESOLVED_DOUBTS.has(doubt.status) ? "accepted" : "disputed",
        citations: [citation],
        notes: notesOf(lines)
      })
    });
  }
  for (const [citation, lines] of citationNotes) {
    const folder = archive.body("citations", citation);
    folder.notes = notesOf([typeof folder.notes === "string" ? folder.notes : void 0, ...lines]) ?? "";
  }
  for (const run of runs) {
    archive.use("research_log_status_types", "complete", false);
    archive.add("research_logs", {
      id: `research-log-${String(run.id)}`,
      body: obj({
        title: `\u041F\u0440\u043E\u0433\u0456\u043D ${String(run.id)}: ${run.model}`,
        objective: "\u0427\u0438\u0442\u0430\u043D\u043D\u044F \u0441\u043A\u0430\u043D\u0456\u0432 \u0441\u043F\u0440\u0430\u0432\u0438 \u0439 \u0437\u0430\u043F\u0438\u0441 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E\u0433\u043E \u0432 \u0431\u0430\u043D\u043A\u0443",
        researcher: run.model,
        status: "complete",
        conclusions: notesOf([
          `\u041F\u043E\u0447\u0430\u0442\u043E\u043A: ${run.started_at}`,
          run.effort === null ? void 0 : `\u0420\u0456\u0432\u0435\u043D\u044C \u0437\u0443\u0441\u0438\u043B\u044C: ${run.effort}`,
          run.sample_size === null ? void 0 : `\u041F\u0435\u0440\u0435\u0432\u0456\u0440\u0435\u043D\u043E \u043B\u044E\u0434\u0435\u0439: ${String(run.sample_size)}, \u0432\u0438\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E: ${String(run.sample_errors ?? "")}`,
          run.wer === null ? void 0 : `\u0427\u0430\u0441\u0442\u043A\u0430 \u043F\u043E\u043C\u0438\u043B\u043E\u043A: ${String(run.wer)} %`,
          run.note ?? void 0
        ])
      })
    });
  }
  return { files: archive.files(), skippedEvents: [...skipped] };
}

// src/export/command.ts
var HELP = {
  "": `usage: export <format> <case> <folder> [options]
  glx <case> <folder>   write the case as a GLX archive (GenealogiX) into <folder>   [PROBE]

  Every format takes --help and --json. Exit codes: 0 done, 1 error, 2 wrong arguments.`,
  glx: `usage: export glx <case> <folder> [--workspace DIR] [--biological-parents] [--json]
  PROBE: the format and the mapping may change; see docs/changes/g3-glx-export.md.
  Writes the bank of <case> (a case folder, or the key of a case of the workspace) as the files of
  a GLX archive (a multi-file archive, like \`glx init\` makes) into <folder>, which must be missing
  or empty. The bank is opened read-only and never migrated: a bank of another version is refused.
  The same bank gives the same files. Check the result with \`glx validate <folder>\`.
  --biological-parents   write a tie \xABchild\xBB as biological_parent_child (a register does not say
                         it, so it is not the default); the fan chart of Predok reads both types
                         from its skill 0.5.0 on, older ones read only this one
  What is not carried over: the dictionary of the case, the review sample, settings of the bank,
  the hierarchy of places (the bank has none), the shape of a region (GLX keeps a rectangle in
  pixels; the polygon is in the notes of the citation).
  Not for the bank of a family tree (FamilySearch): it is a tree of other people's data, not a case.
  People written in an archival document are all exported, the dead and the living alike.`
};
var UsageError = class extends Error {
};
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
        "biological-parents": { type: "boolean" }
      }
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values } = parsed;
  const [format, ...args] = positionals;
  if (format === void 0 || !(format in HELP) || format === "") {
    if (values.help === true && format === void 0) {
      io.stdout(`${HELP[""] ?? ""}
`);
      return;
    }
    throw new UsageError(format === void 0 ? "no format" : `unknown format \xAB${format}\xBB`);
  }
  if (values.help === true) {
    io.stdout(`${HELP[format] ?? ""}
`);
    return;
  }
  const [caseArg, folder, ...rest] = args;
  if (caseArg === void 0 || folder === void 0 || rest.length > 0)
    throw new UsageError("export glx needs a case and a folder");
  const location = localCase(caseArg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank)) throw new Error(`no bank in ${location.dir}`);
  const target = resolve(io.cwd, folder);
  if (existsSync(target) && (!statSync(target).isDirectory() || readdirSync(target).length > 0))
    throw new Error(`${target} is not empty: export into a new folder`);
  const db = new DatabaseSync(location.bank, { readOnly: true });
  let report;
  try {
    report = exportGlxReport(db, {
      ...values["biological-parents"] === true ? { parentChildType: "biological_parent_child" } : {}
    });
  } finally {
    db.close();
  }
  const { files, skippedEvents } = report;
  for (const [path, content] of files) {
    const file = join(target, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  mkdirSync(target, { recursive: true });
  const result = { case: location.key, folder: target, files: files.size, skippedEvents };
  io.stdout(
    values.json === true ? `${JSON.stringify(result)}
` : `${location.key}  ${String(files.size)} files in ${target}${skippedEvents.length === 0 ? "" : `; left out ${String(skippedEvents.length)} events with nobody in them`}
`
  );
}
function runExport(argv, io) {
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

// src/export/cli.ts
process.exitCode = runExport(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text2) => process.stdout.write(text2),
  stderr: (text2) => process.stderr.write(text2)
});
