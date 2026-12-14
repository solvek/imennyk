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
  for (const [key2, value] of Object.entries(entries)) if (value !== void 0) result[key2] = value;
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
  use(vocabulary, key2, custom) {
    let keys = this.used.get(vocabulary);
    if (keys === void 0) {
      keys = /* @__PURE__ */ new Set();
      this.used.set(vocabulary, keys);
    }
    keys.add(custom ? `${key2}\0custom` : key2);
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
        const [key2 = "", custom] = raw.split("\0");
        entries[key2] = custom === void 0 ? { label: key2 } : { label: key2, description: "Custom: not in the standard vocabulary of GLX." };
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
    for (const key2 of new Set(
      persons.flatMap((person) => person.gender === null ? [] : [person.gender])
    ))
      archive.use("sex_types", key2, false);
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

// src/export/sheet.ts
var SHEET_COLUMNS = [
  "\u0421\u043A\u0430\u043D",
  "\u0417\u0430\u043F\u0438\u0441",
  "\u041F\u043E\u0434\u0456\u044F",
  "\u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0435",
  "\u0406\u043C'\u044F",
  "\u041F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456",
  "\u0420\u043E\u043B\u044C",
  "\u0412\u0456\u0434\u043D\u043E\u0441\u043D\u043E",
  "\u0414\u0430\u0442\u0430",
  "\u0414\u0430\u0442\u0430 \u0430\u043A\u0442\u0443",
  "\u0421\u0442\u0430\u0442\u044C",
  "\u041C\u0456\u0441\u0446\u0435",
  "\u0421\u0442\u0430\u043D",
  "\u0421\u0456\u043C\u0435\u0439\u043D\u0438\u0439 \u0441\u0442\u0430\u043D",
  "\u041F\u043E\u0441\u0438\u043B\u0430\u043D\u043D\u044F",
  "\u041F\u0440\u0438\u043C\u0456\u0442\u043A\u0430",
  "\u041E\u0441\u043E\u0431\u0430",
  "\u0421\u0443\u043C\u043D\u0456\u0432",
  "\u0422\u0435\u043A\u0441\u0442"
];
var EVENTS = {
  birth: "\u041D\u0430\u0440\u043E\u0434\u0436\u0435\u043D\u043D\u044F",
  baptism: "\u0425\u0440\u0435\u0449\u0435\u043D\u043D\u044F",
  banns: "\u0428\u043B\u044E\u0431\u043D\u0456 \u043E\u0433\u043E\u043B\u043E\u0448\u0435\u043D\u043D\u044F",
  marriage: "\u0428\u043B\u044E\u0431",
  divorce: "\u0420\u043E\u0437\u043B\u0443\u0447\u0435\u043D\u043D\u044F",
  death: "\u0421\u043C\u0435\u0440\u0442\u044C",
  burial: "\u041F\u043E\u0445\u043E\u0432\u0430\u043D\u043D\u044F",
  census: "\u041F\u0435\u0440\u0435\u043F\u0438\u0441",
  confession: "\u0421\u043F\u043E\u0432\u0456\u0434\u044C",
  military: "\u0412\u0456\u0439\u0441\u044C\u043A\u043E\u0432\u0430 \u0441\u043B\u0443\u0436\u0431\u0430",
  property: "\u0412\u043B\u0430\u0441\u043D\u0456\u0441\u0442\u044C",
  residence: "\u041F\u0440\u043E\u0436\u0438\u0432\u0430\u043D\u043D\u044F",
  occupation: "\u0417\u0430\u043D\u044F\u0442\u0442\u044F",
  education: "\u041E\u0441\u0432\u0456\u0442\u0430",
  emigration: "\u0415\u043C\u0456\u0433\u0440\u0430\u0446\u0456\u044F"
};
var SOURCE_TYPES = {
  register: "\u041C\u0435\u0442\u0440\u0438\u0447\u043D\u0456 \u043A\u043D\u0438\u0433\u0438",
  census: "\u041F\u0435\u0440\u0435\u043F\u0438\u0441\u0438, \u0440\u0435\u0432\u0456\u0437\u044C\u043A\u0456 \u043A\u0430\u0437\u043A\u0438",
  confession: "\u0421\u043F\u043E\u0432\u0456\u0434\u043D\u0456 \u0432\u0456\u0434\u043E\u043C\u043E\u0441\u0442\u0456",
  military: "\u0412\u0456\u0439\u0441\u044C\u043A\u043E\u0432\u0456 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0438",
  notarial: "\u041D\u043E\u0442\u0430\u0440\u0456\u0430\u043B\u044C\u043D\u0456 \u0430\u043A\u0442\u0438",
  book: "\u041A\u043D\u0438\u0433\u0430",
  periodical: "\u041F\u0435\u0440\u0456\u043E\u0434\u0438\u043A\u0430",
  gravestone: "\u041D\u0430\u0434\u0433\u0440\u043E\u0431\u043E\u043A",
  website: "\u0412\u0435\u0431\u0441\u0430\u0439\u0442",
  other: "\u0406\u043D\u0448\u0435"
};
var HELD = {
  godparent: "\u0425\u0440\u0435\u0441\u043D\u0438\u0439 \u0431\u0430\u0442\u044C\u043A\u043E \u0447\u0438 \u043C\u0430\u0442\u0438",
  officiant: "\u041E\u0444\u0456\u0446\u0456\u0430\u043D\u0442",
  midwife: "\u0410\u043A\u0443\u0448\u0435\u0440\u043A\u0430",
  witness: "\u0421\u0432\u0456\u0434\u043E\u043A",
  informant: "\u041F\u043E\u0432\u0456\u0434\u043E\u043C\u043D\u0438\u043A",
  mentioned: "\u0417\u0433\u0430\u0434\u0430\u043D\u0438\u0439",
  friend: "\u0417\u0433\u0430\u0434\u0430\u043D\u0438\u0439"
};
var DOUBT_ELEMENTS = {
  surname: "\u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435",
  given: "\u0456\u043C'\u044F",
  patronymic: "\u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456",
  place: "\u043C\u0456\u0441\u0446\u0435"
};
var int2 = external_exports.number().int();
var text2 = external_exports.string().nullable();
var Meta2 = external_exports.object({ user_version: int2 });
var Source2 = external_exports.object({
  id: int2,
  type: external_exports.string(),
  period_from: text2,
  period_to: text2,
  title: external_exports.string(),
  callno: text2,
  url: text2,
  repo: text2,
  ddb: int2.nullable()
});
var Event2 = external_exports.object({
  id: int2,
  type: external_exports.string(),
  main_person_id: int2.nullable(),
  year: int2.nullable(),
  number: text2,
  date_from: text2,
  date_to: text2,
  date_qual: text2,
  reg_date: text2,
  place: text2,
  scan: external_exports.string(),
  url: external_exports.string(),
  segment_id: int2.nullable(),
  source_id: int2.nullable()
});
var Person2 = external_exports.object({
  id: int2,
  gender: text2,
  given: text2,
  patronymic: text2,
  surname: text2,
  age: text2,
  birth_from: int2.nullable(),
  birth_to: int2.nullable(),
  birth_qual: text2,
  place: text2,
  scan: external_exports.string(),
  url: external_exports.string(),
  segment_id: int2.nullable()
});
var Tie2 = external_exports.object({
  person_id: int2,
  other_id: int2,
  type: external_exports.string(),
  relation: text2,
  up: int2.nullable(),
  down: int2.nullable()
});
var Attribute2 = external_exports.object({ owner: int2, type: external_exports.string(), value: external_exports.string() });
var Doubt2 = external_exports.object({
  person_id: int2,
  element: external_exports.string(),
  read_text: text2,
  variants: text2,
  unreadable: int2,
  note: text2
});
var Line = external_exports.object({ owner: int2, text: external_exports.string() });
function flexDate(from, to, qual) {
  if (from === null && to === null) return "";
  let body;
  if (from !== null && to !== null) {
    if (from === to) body = from;
    else if (from.endsWith("-01-01") && to.endsWith("-12-31")) {
      const a = from.slice(0, 4);
      const b = to.slice(0, 4);
      body = a === b ? a : `${a}\u2013${b}`;
    } else if (from.slice(0, 7) === to.slice(0, 7) && from.endsWith("-01")) body = from.slice(0, 7);
    else body = `${from}\u2013${to}`;
  } else if (from !== null) return `\u043F\u0456\u0441\u043B\u044F ${from}`;
  else return `\u0434\u043E ${to ?? ""}`;
  if (qual === "about") return `\u0431\u043B. ${body}`;
  if (qual === "estimated") return `\u043E\u0446. ${body}`;
  if (qual === "calculated") return `\u043E\u0431\u0447. ${body}`;
  return body;
}
function sheetAge(age) {
  const t = age.trim().replace(/\s+/gu, " ");
  if (/^\d{1,3}$/u.test(t)) return `${t}\u0440`;
  const unit = /^(\d{1,3}) ?(р|м|т|д)\.?$/u.exec(t);
  if (unit?.[1] !== void 0 && unit[2] !== void 0) return `${unit[1]}${unit[2]}`;
  const fraction = /^(\d+)\/(\d+)$/u.exec(t);
  if (fraction?.[1] !== void 0 && fraction[2] !== void 0) {
    const [n, d] = [Number(fraction[1]), Number(fraction[2])];
    if (d === 52) return `${String(n)}\u0442`;
    if (d === 30 || d === 31) return `${String(n)}\u0434`;
    if (d > 0 && d <= 12) return `${String(Math.round(12 * n / d))}\u043C`;
    return null;
  }
  const yearsMonths = /^(\d{1,3}) ?(?:г|р)\.? (\d{1,2}) ?м\.?$/u.exec(t);
  if (yearsMonths?.[1] !== void 0 && yearsMonths[2] !== void 0)
    return `${String(Number(yearsMonths[1]) * 12 + Number(yearsMonths[2]))}\u043C`;
  return null;
}
function csvCell(value) {
  return /[",\n\r]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}
function csvLine(cells) {
  return cells.map(csvCell).join(",");
}
var key = (id) => `\u043F${String(id)}`;
function doubtText(d) {
  const what = DOUBT_ELEMENTS[d.element] ?? d.element;
  const read = d.unreadable === 1 ? `\u043D\u0435 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E (\u0432\u0438\u0434\u043D\u043E: ${d.read_text ?? ""})` : `${d.read_text ?? ""}?`;
  const variants = d.variants === null || d.variants === "" ? "" : ` (${d.variants})`;
  const note = d.note === null || d.note === "" ? "" : ` \u2014 ${d.note}`;
  return `${what}: ${read}${variants}${note}`;
}
function roleOf(tie, holder, gender) {
  const other = tie.person_id === holder ? tie.other_id : tie.person_id;
  const held = HELD[tie.type];
  if (held !== void 0) return { role: held, anchor: other, relation: null };
  switch (tie.type) {
    case "child":
      return tie.person_id === holder ? { role: "\u0414\u0438\u0442\u0438\u043D\u0430", anchor: other, relation: null } : {
        role: gender(holder) === "female" ? "\u041C\u0430\u0442\u0438" : "\u0411\u0430\u0442\u044C\u043A\u043E",
        anchor: other,
        relation: null
      };
    case "spouse":
      return { role: "\u0427\u043E\u043B\u043E\u0432\u0456\u043A \u0447\u0438 \u0434\u0440\u0443\u0436\u0438\u043D\u0430", anchor: other, relation: null };
    case "kin":
      if (tie.up === 1 && tie.down === 1)
        return { role: "\u0411\u0440\u0430\u0442 \u0447\u0438 \u0441\u0435\u0441\u0442\u0440\u0430", anchor: other, relation: null };
      if (tie.up === 2 && tie.down === 0)
        return tie.person_id === holder ? { role: "\u041E\u043D\u0443\u043A \u0447\u0438 \u043E\u043D\u0443\u043A\u0430", anchor: other, relation: null } : { role: gender(holder) === "female" ? "\u0411\u0430\u0431\u0430" : "\u0414\u0456\u0434", anchor: other, relation: null };
      return {
        role: "\u0420\u043E\u0434\u0438\u0447",
        anchor: other,
        relation: tie.relation ?? `kin ${String(tie.up ?? "?")}/${String(tie.down ?? "?")}`
      };
    default:
      return { role: "\u0420\u043E\u0434\u0438\u0447", anchor: other, relation: tie.relation };
  }
}
function exportSheets(db) {
  const [{ user_version: version } = { user_version: 0 }] = selectRows(
    db,
    Meta2,
    "pragma user_version"
  );
  if (version !== SCHEMA_VERSION)
    throw new Error(
      `the bank is of version ${String(version)}, the export reads version ${String(SCHEMA_VERSION)}`
    );
  const sources = selectRows(
    db,
    Source2,
    `select s.id, s.type, s.period_from, s.period_to, s.title, s.callno, s.url, r.name as repo,
            (select m.ddb_id from ddb_map m where m.kind = 'source' and m.local_id = s.id) as ddb
       from source s left join repository r on r.id = s.repo_id order by s.id`
  );
  const events = selectRows(
    db,
    Event2,
    `select e.id, e.type, e.main_person_id, e.year, e.number, e.date_from, e.date_to, e.date_qual,
            e.reg_date, p.name as place, s.name as scan, s.url, e.segment_id,
            coalesce(e.source_id, s.source_id) as source_id
       from event e join scan s on s.id = e.scan_id left join place p on p.id = e.place_id
      order by e.scan_id, e.id`
  );
  const persons = selectRows(
    db,
    Person2.extend({ event_id: int2 }),
    `select p.id, p.gender, p.given, p.patronymic, p.surname, p.age, p.birth_from, p.birth_to,
            p.birth_qual, pl.name as place, s.name as scan, s.url, p.segment_id, p.event_id
       from person p join scan s on s.id = p.scan_id left join place pl on pl.id = p.place_id
      where p.event_id is not null order by p.event_id, p.id`
  );
  const byEvent = /* @__PURE__ */ new Map();
  for (const p of persons) byEvent.set(p.event_id, [...byEvent.get(p.event_id) ?? [], p]);
  const ties = selectRows(
    db,
    Tie2,
    "select person_id, other_id, type, relation, up, down from tie order by id"
  );
  const attributes = selectRows(
    db,
    Attribute2,
    "select person_id as owner, type, value from attribute where person_id is not null order by id"
  );
  const eventAttributes = selectRows(
    db,
    Attribute2,
    "select event_id as owner, type, value from attribute where event_id is not null order by id"
  );
  const doubts = selectRows(
    db,
    Doubt2,
    "select person_id, element, read_text, variants, unreadable, note from doubt where person_id is not null and status <> 'fixed' order by id"
  );
  const recordLines = selectRows(
    db,
    Line,
    "select parent_id as owner, text from segment where kind = 'line' and parent_id is not null and text is not null order by parent_id, ord"
  );
  const segmentText = new Map(
    selectRows(
      db,
      Line,
      "select id as owner, text from segment where text is not null and kind = 'line'"
    ).map((l) => [l.owner, l.text])
  );
  const group = (rows) => {
    const m = /* @__PURE__ */ new Map();
    for (const r of rows) m.set(r.owner, [...m.get(r.owner) ?? [], r]);
    return m;
  };
  const attrsOf = group(attributes);
  const eventAttrsOf = group(eventAttributes);
  const linesOf = group(recordLines);
  const doubtsOf = /* @__PURE__ */ new Map();
  for (const d of doubts) doubtsOf.set(d.person_id, [...doubtsOf.get(d.person_id) ?? [], d]);
  const genders = new Map(persons.map((p) => [p.id, p.gender]));
  const gender = (id) => genders.get(id) ?? null;
  const rowsOf = /* @__PURE__ */ new Map();
  let records = 0;
  let personRows = 0;
  for (const e of events) {
    const members = byEvent.get(e.id) ?? [];
    if (members.length === 0) continue;
    const main2 = members.find((p) => p.id === e.main_person_id) ?? members[0];
    if (main2 === void 0) continue;
    const ordered = [main2, ...members.filter((p) => p !== main2)];
    const at = new Map(ordered.map((p, i) => [p.id, i]));
    const all = ties.filter((t) => at.has(t.person_id) && at.has(t.other_id));
    const parentsOf = (id) => new Set(all.filter((t) => t.type === "child" && t.other_id === id).map((t) => t.person_id));
    const inner = all.filter((t) => {
      if (t.type !== "spouse") return true;
      const a = parentsOf(t.person_id);
      const b = parentsOf(t.other_id);
      return ![...a].some((child) => b.has(child) && child === main2.id);
    });
    const owned = /* @__PURE__ */ new Map();
    const own = (holder, t) => owned.set(holder, [...owned.get(holder) ?? [], t]);
    for (const t of inner) {
      const a = at.get(t.person_id) ?? 0;
      const b = at.get(t.other_id) ?? 0;
      if (HELD[t.type] !== void 0 && a !== 0) own(t.person_id, t);
      else own(a > b ? t.person_id : t.other_id, t);
    }
    for (const p of ordered.slice(1)) {
      if ((owned.get(p.id) ?? []).length > 0) continue;
      const t = inner.find((x) => x.person_id === p.id || x.other_id === p.id);
      if (t === void 0) continue;
      const other = t.person_id === p.id ? t.other_id : t.person_id;
      if (other === main2.id && HELD[t.type] === void 0) continue;
      owned.set(
        other,
        (owned.get(other) ?? []).filter((x) => x !== t)
      );
      own(p.id, t);
    }
    const out = [];
    const lines = e.segment_id === null ? [] : (linesOf.get(e.segment_id) ?? []).map((l) => l.text);
    if (lines.length === 0) {
      for (const p of ordered) {
        const t = p.segment_id === null ? void 0 : segmentText.get(p.segment_id);
        if (t !== void 0 && !lines.includes(t)) lines.push(t);
      }
    }
    const eventNotes = (eventAttrsOf.get(e.id) ?? []).map((a) => `${a.type}: ${a.value}`);
    out.push({
      \u0421\u043A\u0430\u043D: e.scan,
      \u0417\u0430\u043F\u0438\u0441: e.number ?? "",
      \u041F\u043E\u0434\u0456\u044F: EVENTS[e.type] ?? e.type,
      \u0414\u0430\u0442\u0430: flexDate(e.date_from, e.date_to, e.date_qual) || (e.year === null ? "" : String(e.year)),
      "\u0414\u0430\u0442\u0430 \u0430\u043A\u0442\u0443": e.reg_date ?? "",
      \u041C\u0456\u0441\u0446\u0435: e.place ?? "",
      \u041F\u043E\u0441\u0438\u043B\u0430\u043D\u043D\u044F: e.url,
      \u041F\u0440\u0438\u043C\u0456\u0442\u043A\u0430: eventNotes.join("; "),
      \u0422\u0435\u043A\u0441\u0442: lines.join(" | ")
    });
    records++;
    for (const p of ordered) {
      const attrs = attrsOf.get(p.id) ?? [];
      const of = (type) => attrs.filter((a) => a.type === type).map((a) => a.value).join(", ");
      const notes = attrs.filter((a) => a.type !== "status" && a.type !== "marital").map((a) => `${a.type}: ${a.value}`);
      const age = p.age === null ? null : sheetAge(p.age);
      if (p.age !== null && age === null) notes.push(`note: \u0432\u0456\u043A \u0443 \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0456 \xAB${p.age}\xBB`);
      const date = age ?? (p.birth_from === null && p.birth_to === null ? "" : flexDate(
        p.birth_from === null ? null : `${String(p.birth_from)}-01-01`,
        p.birth_to === null ? null : `${String(p.birth_to)}-12-31`,
        p.birth_qual
      ));
      const base = {
        \u0421\u043A\u0430\u043D: p.scan,
        \u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0435: p.surname ?? "",
        "\u0406\u043C'\u044F": p.given ?? "",
        "\u041F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456": p.patronymic ?? "",
        \u0414\u0430\u0442\u0430: date,
        \u0421\u0442\u0430\u0442\u044C: p.gender === "male" ? "\u0427" : p.gender === "female" ? "\u0416" : "",
        \u041C\u0456\u0441\u0446\u0435: p.place ?? "",
        \u0421\u0442\u0430\u043D: of("status"),
        "\u0421\u0456\u043C\u0435\u0439\u043D\u0438\u0439 \u0441\u0442\u0430\u043D": of("marital"),
        \u041F\u043E\u0441\u0438\u043B\u0430\u043D\u043D\u044F: p.url,
        \u041F\u0440\u0438\u043C\u0456\u0442\u043A\u0430: notes.join("; "),
        \u041E\u0441\u043E\u0431\u0430: key(p.id),
        \u0421\u0443\u043C\u043D\u0456\u0432: (doubtsOf.get(p.id) ?? []).map(doubtText).join("; ")
      };
      if (p === main2) {
        out.push({ ...base, \u0420\u043E\u043B\u044C: "\u041E\u0441\u043D\u043E\u0432\u043D\u0430" });
        personRows++;
        continue;
      }
      const roles = /* @__PURE__ */ new Map();
      for (const t of owned.get(p.id) ?? []) {
        const r = roleOf(t, p.id, gender);
        const name = r.relation === null ? r.role : `${r.role}\0${r.relation}`;
        const entry = roles.get(name) ?? { anchors: [], relation: r.relation };
        if (!entry.anchors.includes(r.anchor)) entry.anchors.push(r.anchor);
        roles.set(name, entry);
      }
      if (roles.size === 0) roles.set("\u0417\u0433\u0430\u0434\u0430\u043D\u0438\u0439", { anchors: [main2.id], relation: null });
      let first = true;
      for (const [name, { anchors, relation }] of roles) {
        const role = name.split("\0")[0] ?? name;
        const toMain = anchors.length === 1 && anchors[0] === main2.id;
        const relationNote = relation === null ? [] : [`relation: ${relation}`];
        out.push({
          ...base,
          ...first ? {} : { \u041F\u0440\u0438\u043C\u0456\u0442\u043A\u0430: "", \u0421\u0443\u043C\u043D\u0456\u0432: "", \u0421\u0442\u0430\u043D: "", "\u0421\u0456\u043C\u0435\u0439\u043D\u0438\u0439 \u0441\u0442\u0430\u043D": "" },
          \u0420\u043E\u043B\u044C: role,
          \u0412\u0456\u0434\u043D\u043E\u0441\u043D\u043E: toMain ? "" : anchors.map(key).join(" "),
          \u041F\u0440\u0438\u043C\u0456\u0442\u043A\u0430: [...relationNote, ...first ? notes : []].join("; ")
        });
        first = false;
        personRows++;
      }
    }
    const source = e.source_id ?? (sources.length === 1 ? sources[0]?.id ?? 0 : 0);
    rowsOf.set(source, [...rowsOf.get(source) ?? [], ...out]);
  }
  const sheets = /* @__PURE__ */ new Map();
  const sheetOf = (rows, header) => {
    const lines = [
      ...header.filter(([, v]) => v !== "").map(([n, v]) => csvLine([n, v])),
      "",
      csvLine(SHEET_COLUMNS),
      ...rows.map((r) => csvLine(SHEET_COLUMNS.map((c) => r[c] ?? "")))
    ];
    return `${lines.join("\n")}
`;
  };
  const loose = rowsOf.get(0);
  if (loose !== void 0) sheets.set(0, sheetOf(loose, []));
  for (const s of sources) {
    const rows = rowsOf.get(s.id);
    if (rows === void 0) continue;
    const header = [
      ["\u0414\u0436\u0435\u0440\u0435\u043B\u043E", s.ddb === null ? "" : `S${String(s.ddb)}`],
      ["\u0422\u0438\u043F", SOURCE_TYPES[s.type] ?? s.type],
      ["\u0420\u0435\u043F\u043E\u0437\u0438\u0442\u043E\u0440\u0456\u0439", s.repo ?? ""],
      ["\u0421\u0438\u0433\u043D\u0430\u0442\u0443\u0440\u0430 \u0441\u043F\u0440\u0430\u0432\u0438", s.callno ?? ""],
      ["\u041D\u0430\u0437\u0432\u0430 \u0441\u043F\u0440\u0430\u0432\u0438", s.title],
      ["\u041F\u0435\u0440\u0456\u043E\u0434 \u0432\u0456\u0434", s.period_from?.slice(0, 4) ?? ""],
      ["\u041F\u0435\u0440\u0456\u043E\u0434 \u0434\u043E", s.period_to?.slice(0, 4) ?? ""],
      ["\u041F\u043E\u0441\u0438\u043B\u0430\u043D\u043D\u044F \u043D\u0430 \u0441\u043A\u0430\u043D\u0438", s.url ?? ""]
    ];
    sheets.set(s.id, sheetOf(rows, header));
  }
  return { sheets, records, persons: personRows };
}

// src/export/command.ts
var HELP = {
  "": `usage: export <format> <case> <folder> [options]
  glx <case> <folder>   write the case as a GLX archive (GenealogiX) into <folder>   [PROBE]
  sheet <case> <folder> write the case as record sheets (CSV, one per source) into <folder>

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
  People written in an archival document are all exported, the dead and the living alike.`,
  sheet: `usage: export sheet <case> <folder> [--workspace DIR] [--json]
  Writes the bank of <case> as record sheets, the table Predok imports (its
  docs/indexing/record-sheet.md): one CSV file per source of the bank, named source-<id>.csv
  (the id of the source in the bank), into <folder>, which must be missing or empty. A sheet is a
  header of \xABname, value\xBB pairs, an empty row, the row of column names, then each event as a record
  row with the rows of its persons. Every person has the key \u043F<id in the bank> in \xAB\u041E\u0441\u043E\u0431\u0430\xBB; a role
  told to other persons of the record than the main one names their keys in \xAB\u0412\u0456\u0434\u043D\u043E\u0441\u043D\u043E\xBB. Paste a
  file into one tab of a spreadsheet (Google Sheets, Excel) to review or edit it. The bank is opened
  read-only and never migrated: a bank of another version is refused.
  Not carried over: the markup of scans (only the text of its lines, in \xAB\u0422\u0435\u043A\u0441\u0442\xBB), runs, review
  marks, doubts already fixed, the dictionary of the case.`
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
    throw new UsageError(`export ${format} needs a case and a folder`);
  const location = localCase(caseArg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank)) throw new Error(`no bank in ${location.dir}`);
  const target = resolve(io.cwd, folder);
  if (existsSync(target) && (!statSync(target).isDirectory() || readdirSync(target).length > 0))
    throw new Error(`${target} is not empty: export into a new folder`);
  if (format === "sheet") {
    if (values["biological-parents"] === true)
      throw new UsageError("--biological-parents is an option of glx");
    const db2 = new DatabaseSync(location.bank, { readOnly: true });
    let sheets;
    try {
      sheets = exportSheets(db2);
    } finally {
      db2.close();
    }
    mkdirSync(target, { recursive: true });
    const files2 = [];
    for (const [id, csv] of sheets.sheets) {
      const name = `source-${String(id)}.csv`;
      writeFileSync(join(target, name), csv);
      files2.push(name);
    }
    const result2 = {
      case: location.key,
      folder: target,
      files: files2,
      records: sheets.records,
      persons: sheets.persons
    };
    io.stdout(
      values.json === true ? `${JSON.stringify(result2)}
` : `${location.key}  ${String(files2.length)} sheets, ${String(sheets.records)} records, ${String(sheets.persons)} person rows in ${target}
`
    );
    return;
  }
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
  stdout: (text3) => process.stdout.write(text3),
  stderr: (text3) => process.stderr.write(text3)
});
