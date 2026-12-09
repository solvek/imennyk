// A bank as a GLX archive (GenealogiX, the open format of a research archive): a probe. The
// function reads a bank that is open and returns the files of the archive as data, path → text;
// it writes nothing. The same bank gives the same bytes: rows are read in the order of their ids,
// and no time or randomness goes into the output.
//
// What lands where is in `docs/changes/g3-glx-export.md`; `BANK_COVERAGE` below is the same list in
// code, and a test holds it to the tables of the bank.
import type { DatabaseSync } from "node:sqlite";
import { stringify } from "yaml";
import { z } from "zod";
import { SCHEMA_VERSION, selectRows } from "../indexing/db.ts";

/** A value that can go into a YAML file. */
export type Yaml =
  string | number | boolean | null | readonly Yaml[] | { readonly [key: string]: Yaml };

/** The files of an archive: path (with `/`) → text, in the order of paths. */
export type GlxFiles = ReadonlyMap<string, string>;

export interface GlxOptions {
  /**
   * The type of a tie «child». GLX has `parent_child` (as written, the default) and
   * `biological_parent_child` (the only one the fan chart of Predok read before its skill 0.5.0); a
   * register does not say which the tie is, so the second is the owner's choice, not a default.
   */
  readonly parentChildType?: "parent_child" | "biological_parent_child";
}

/** How a table of the bank goes into the archive; `lost` tables are named in the report. */
export interface Coverage {
  readonly status: "exported" | "partial" | "lost";
  readonly where: string;
}

/** Every table of the bank: where its data go, or why they do not. A test holds this to the schema. */
export const BANK_COVERAGE: Readonly<Record<string, Coverage>> = {
  attribute: {
    status: "exported",
    where: "assertions with the property named like the type; on a scan, the notes of its media",
  },
  ddb_map: {
    status: "partial",
    where:
      "external_ids of persons, places, sources, repositories and segments; notes of events and ties; kinds layout and citation are lost",
  },
  dict_entry: { status: "lost", where: "the dictionary of the case has no place in GLX" },
  doubt: {
    status: "exported",
    where:
      "assertions with status disputed and confidence low; a doubt with no person and no place goes to the notes of its citation",
  },
  event: {
    status: "exported",
    where: "events (type, date, place, participants with roles), citations of the scan and segment",
  },
  layout: {
    status: "partial",
    where: "version, origin and tool in the notes of segment citations; ids lost",
  },
  meta: { status: "lost", where: "settings of the bank, no meaning outside it" },
  name_mention: {
    status: "partial",
    where: "notes of the person: the words as they were written; the structure is lost",
  },
  person: {
    status: "exported",
    where: "persons (name, sex, residence), a birth event for the range of birth year",
  },
  place: {
    status: "partial",
    where: "places with a type; the bank has no hierarchy, so there is no parent",
  },
  repository: { status: "exported", where: "repositories" },
  run: {
    status: "partial",
    where:
      "research logs: model, time, effort, error rate; the session and the procedure hash are lost",
  },
  scan: {
    status: "exported",
    where: "media (the scan with its address and size) and a citation of the scan",
  },
  segment: {
    status: "partial",
    where:
      "citation with the text, media with a rectangle (pixels); the polygon, the order and the tree go to the notes",
  },
  source: { status: "exported", where: "sources" },
  correction: {
    status: "lost",
    where:
      "the marks «corrected by a human» of Gortach stay in the bank: they are not data of the case",
  },
  verification: {
    status: "lost",
    where:
      "the marks «checked by a human» of Gortach stay in the bank: they are not data of the case",
  },
  tie: {
    status: "exported",
    where:
      "relationships; ties with an event also become roles of participants; the claim of a parent tie is disputed and low when the child or the parent has an unresolved doubt",
  },
};

const int = z.number().int();
const text = z.string().nullable();

const Meta = z.object({ user_version: int });
const Repository = z.object({ id: int, type: z.string(), name: z.string(), abbr: text, url: text });
const Source = z.object({
  id: int,
  repo_id: int.nullable(),
  type: z.string(),
  period_from: text,
  period_to: text,
  title: z.string(),
  callno: text,
  url: text,
});
const Scan = z.object({
  id: int,
  name: z.string(),
  url: z.string(),
  width: int,
  height: int,
  md5: text,
  source_id: int.nullable(),
});
const Run = z.object({
  id: int,
  started_at: z.string(),
  model: z.string(),
  effort: text,
  note: text,
  sample_size: int.nullable(),
  sample_errors: int.nullable(),
  wer: z.number().nullable(),
});
const Layout = z.object({
  id: int,
  scan_id: int,
  version: int,
  origin: z.string(),
  tool: text,
});
const Segment = z.object({
  id: int,
  layout_id: int,
  kind: z.string(),
  parent_id: int.nullable(),
  ord: int,
  polygon: text,
  x0: z.number().nullable(),
  y0: z.number().nullable(),
  x1: z.number().nullable(),
  y1: z.number().nullable(),
  text,
});
const Place = z.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  name: z.string(),
  type: text,
});
const Person = z.object({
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
  place_id: int.nullable(),
});
const Event = z.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  type: z.string(),
  main_person_id: int.nullable(),
  year: int.nullable(),
  place_id: int.nullable(),
  number: text,
  source_id: int.nullable(),
  date_from: text,
  date_to: text,
  date_qual: text,
  reg_date: text,
});
const Tie = z.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  person_id: int,
  other_id: int,
  type: z.string(),
  relation: text,
  up: int.nullable(),
  down: int.nullable(),
  event_id: int.nullable(),
});
const NameMention = z.object({
  id: int,
  person_id: int,
  kind: z.string(),
  text: z.string(),
});
const Doubt = z.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  element: z.string(),
  person_id: int.nullable(),
  place_id: int.nullable(),
  read_text: text,
  variants: text,
  unreadable: int,
  note: text,
  resolution: text,
  status: z.string(),
});
const Attribute = z.object({
  id: int,
  scan_id: int,
  segment_id: int.nullable(),
  type: z.string(),
  person_id: int.nullable(),
  event_id: int.nullable(),
  tie_id: int.nullable(),
  place_id: int.nullable(),
  on_scan: int,
  value: z.string(),
});
const DdbMap = z.object({ kind: z.string(), local_id: int, ddb_id: int });

/** An entity of the archive: its file (`kind` is the folder) and what goes in it. */
interface Entity {
  readonly id: string;
  readonly body: Readonly<Record<string, Yaml>>;
}

/** An object without the keys whose value is undefined or an empty note list. */
function obj(entries: Record<string, Yaml | undefined>): Record<string, Yaml> {
  const result: Record<string, Yaml> = {};
  for (const [key, value] of Object.entries(entries)) if (value !== undefined) result[key] = value;
  return result;
}

const present = (value: string | null): string | undefined =>
  value === null || value === "" ? undefined : value;

const notesOf = (lines: readonly (string | undefined)[]): string | undefined => {
  const kept = lines.filter((line): line is string => line !== undefined && line !== "");
  return kept.length === 0 ? undefined : kept.join("\n");
};

/** Folder → entities of the archive; the folder is the plural the format uses. */
class Archive {
  private readonly folders = new Map<string, Map<string, Record<string, Yaml>>>();
  private readonly used = new Map<string, Set<string>>();

  add(folder: string, entity: Entity): void {
    let entities = this.folders.get(folder);
    if (entities === undefined) {
      entities = new Map();
      this.folders.set(folder, entities);
    }
    if (entities.has(entity.id)) throw new Error(`the archive has «${entity.id}» twice`);
    entities.set(entity.id, entity.body);
  }

  /** Remembers a key of a vocabulary the archive uses, with the note that tells what it is. */
  use(vocabulary: string, key: string, custom: boolean): void {
    let keys = this.used.get(vocabulary);
    if (keys === undefined) {
      keys = new Set();
      this.used.set(vocabulary, keys);
    }
    keys.add(custom ? `${key}\u0000custom` : key);
  }

  /** The body of an entity added earlier, to be completed. */
  body(folder: string, id: string): Record<string, Yaml> {
    const body = this.folders.get(folder)?.get(id);
    if (body === undefined) throw new Error(`no ${folder} «${id}» in the archive`);
    return body;
  }

  files(): GlxFiles {
    const files = new Map<string, string>();
    const dump = (value: Yaml): string =>
      stringify(value, {
        lineWidth: 0,
        defaultStringType: "QUOTE_DOUBLE",
        defaultKeyType: "PLAIN",
      });
    for (const [folder, entities] of this.folders) {
      for (const [id, body] of entities)
        files.set(`${folder}/${id}.glx`, dump({ [folder]: { [id]: body } }));
    }
    for (const [vocabulary, keys] of this.used) {
      const entries: Record<string, Yaml> = {};
      for (const raw of [...keys].toSorted()) {
        const [key = "", custom] = raw.split("\u0000");
        entries[key] =
          custom === undefined
            ? { label: key }
            : { label: key, description: "Custom: not in the standard vocabulary of GLX." };
      }
      files.set(
        `vocabularies/${vocabulary.replaceAll("_", "-")}.glx`,
        dump({ [vocabulary]: entries }),
      );
    }
    return new Map([...files].toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
}

const EVENT_TYPES: Readonly<Record<string, readonly [string, boolean]>> = {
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
  property: ["property", true],
};

const PLACE_TYPES: Readonly<Record<string, readonly [string, boolean]>> = {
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
  building: ["building", false],
};

const STANDARD_SOURCE_TYPES = new Set([
  "vital_record",
  "census",
  "church_register",
  "book",
  "database",
  "manuscript",
  "other",
]);
const STANDARD_REPOSITORY_TYPES = new Set([
  "archive",
  "library",
  "church",
  "database",
  "museum",
  "registry",
  "university",
  "government_agency",
  "other",
]);

/** Roles in an event for a tie «person has other as …»: the role of `other`. */
const TIE_ROLE: Readonly<Record<string, readonly [string, boolean]>> = {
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
  mentioned: ["mentioned", true],
};

/** Ties that are only the role of someone in an event: with an event they need no relationship. */
/** States of a doubt a person resolved (the value is right or was corrected); the others are open. */
const RESOLVED_DOUBTS: ReadonlySet<string> = new Set(["confirmed", "fixed"]);

const EVENT_ROLE_TIES = new Set([
  "godparent",
  "witness",
  "officiant",
  "midwife",
  "informant",
  "mentioned",
]);

const DATE_PREFIX: Readonly<Record<string, string>> = {
  calculated: "CAL ",
  estimated: "EST ",
  about: "ABT ",
};

/** GLX date of a range of days, and of a range of years. */
function dateOf(
  from: string | null,
  to: string | null,
  qual: string | null,
  year: number | null,
): string | undefined {
  if (from === null && to === null) return year === null ? undefined : String(year);
  const first = from ?? to ?? "";
  const last = to ?? from ?? "";
  return first === last ? `${DATE_PREFIX[qual ?? ""] ?? ""}${first}` : `BET ${first} AND ${last}`;
}

function birthDate(
  from: number | null,
  to: number | null,
  qual: string | null,
): string | undefined {
  if (from === null && to === null) return undefined;
  const first = from ?? to ?? 0;
  const last = to ?? from ?? 0;
  return first === last
    ? `${DATE_PREFIX[qual ?? ""] ?? ""}${String(first)}`
    : `BET ${String(first)} AND ${String(last)}`;
}

/** What the export left out because GLX cannot hold it. */
export interface GlxReport {
  readonly files: GlxFiles;
  /** Events of the bank with nobody in them: GLX wants at least one participant in an event. */
  readonly skippedEvents: readonly number[];
}

/** The bank as the files of a GLX archive; the bank must be of the current version and is only read. */
export function exportGlx(db: DatabaseSync, options: GlxOptions = {}): GlxFiles {
  return exportGlxReport(db, options).files;
}

/** Like {@link exportGlx}, with what was left out. */
export function exportGlxReport(db: DatabaseSync, options: GlxOptions = {}): GlxReport {
  const [{ user_version: version } = { user_version: 0 }] = selectRows(
    db,
    Meta,
    "pragma user_version",
  );
  if (version !== SCHEMA_VERSION)
    throw new Error(
      `the bank is of version ${String(version)}, the export reads version ${String(SCHEMA_VERSION)}`,
    );
  const q = <T extends z.ZodType>(schema: T, from: string): z.infer<T>[] =>
    selectRows(db, schema, `select * from ${from}`);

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

  const ddbOf = (kind: string, id: number): number | undefined =>
    ddb.find((row) => row.kind === kind && row.local_id === id)?.ddb_id;
  const externalIds = (kind: string, id: number): Yaml | undefined => {
    const value = ddbOf(kind, id);
    return value === undefined ? undefined : [{ value: String(value), fields: { type: "ddb" } }];
  };
  const ddbNote = (kind: string, id: number): string | undefined => {
    const value = ddbOf(kind, id);
    return value === undefined ? undefined : `Предок (${kind}): ${String(value)}`;
  };

  // Repositories and sources.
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
          repository.abbr === null ? undefined : `Скорочено: ${repository.abbr}`,
          standard ? undefined : `Тип у банці: ${repository.type}`,
        ]),
        properties: obj({ external_ids: externalIds("repository", repository.id) }),
      }),
    });
  }
  // A scan with no case belongs to the only case of a bank that has one (as `pack` and the load
  // read it); with several cases or none it is «without a source».
  const soleSource = sources.length === 1 ? sources[0]?.id : undefined;
  const sourceIdOf = (id: number | null): string => {
    const owner = id ?? soleSource;
    return owner === undefined ? "source-unsourced" : `source-${String(owner)}`;
  };
  for (const source of sources) {
    const standard = STANDARD_SOURCE_TYPES.has(source.type);
    archive.use("source_types", standard ? source.type : "other", false);
    const period =
      source.period_from === null && source.period_to === null
        ? undefined
        : `${source.period_from ?? ""}–${source.period_to ?? ""}`;
    archive.add("sources", {
      id: sourceIdOf(source.id),
      body: obj({
        title: source.title,
        type: standard ? source.type : "other",
        repository: source.repo_id === null ? undefined : `repository-${String(source.repo_id)}`,
        notes: notesOf([
          standard ? undefined : `Тип у банці: ${source.type}`,
          source.callno === null ? undefined : `Шифр: ${source.callno}`,
          period === undefined ? undefined : `Роки: ${period}`,
        ]),
        properties: obj({
          call_number: present(source.callno),
          url: present(source.url),
          coverage: period,
          external_ids: externalIds("source", source.id),
        }),
      }),
    });
  }
  if (soleSource === undefined && scans.some((scan) => scan.source_id === null)) {
    archive.use("source_types", "other", false);
    archive.add("sources", {
      id: "source-unsourced",
      body: { title: "Без джерела (скани, що не віднесено до справи)", type: "other" },
    });
  }

  // Scans: a medium and a citation each.
  const scanNotes = new Map<number, string[]>();
  for (const attribute of attributes) {
    if (attribute.on_scan === 1)
      scanNotes.set(attribute.scan_id, [
        ...(scanNotes.get(attribute.scan_id) ?? []),
        `${attribute.type}: ${attribute.value}`,
      ]);
  }
  for (const scan of scans) {
    archive.use("media_types", "scan", false);
    archive.add("media", {
      id: `media-scan-${String(scan.id)}`,
      body: obj({
        uri: scan.url,
        type: "scan",
        title: `Скан ${scan.name}`,
        notes: notesOf([
          scan.md5 === null ? undefined : `md5: ${scan.md5}`,
          ...(scanNotes.get(scan.id) ?? []),
        ]),
        properties: { width: scan.width, height: scan.height },
      }),
    });
    archive.add("citations", {
      id: `citation-scan-${String(scan.id)}`,
      body: obj({
        source: sourceIdOf(scan.source_id),
        media: [`media-scan-${String(scan.id)}`],
        properties: { locator: `скан ${scan.name}`, url: scan.url },
      }),
    });
  }

  // Segments: a citation with the text, a medium with the rectangle in pixels.
  const inheritedText = (
    segment: z.infer<typeof Segment>,
  ): { text: string; own: boolean } | undefined => {
    if (segment.text !== null) return { text: segment.text, own: true };
    for (let parent = segment.parent_id; parent !== null;) {
      const found = segmentById.get(parent);
      if (found === undefined) return undefined;
      if (found.text !== null) return { text: found.text, own: false };
      parent = found.parent_id;
    }
    return undefined;
  };
  const citationNotes = new Map<string, string[]>();
  const noteCitation = (citation: string, line: string): void => {
    citationNotes.set(citation, [...(citationNotes.get(citation) ?? []), line]);
  };
  for (const segment of segments) {
    const layout = layoutById.get(segment.layout_id);
    const scan = layout === undefined ? undefined : scanById.get(layout.scan_id);
    if (layout === undefined || scan === undefined)
      throw new Error(`segment ${String(segment.id)} has no layout or scan`);
    const id = String(segment.id);
    const effective = inheritedText(segment);
    let medium: string | undefined;
    if (segment.x0 !== null && segment.y0 !== null && segment.x1 !== null && segment.y1 !== null) {
      archive.use("media_types", "scan", false);
      medium = `media-segment-${id}`;
      archive.add("media", {
        id: medium,
        body: {
          uri: scan.url,
          type: "scan",
          title: `Скан ${scan.name}, ${segment.kind} ${String(segment.ord)}`,
          properties: {
            crop: {
              left: Math.round(segment.x0 * scan.width),
              top: Math.round(segment.y0 * scan.height),
              width: Math.round((segment.x1 - segment.x0) * scan.width),
              height: Math.round((segment.y1 - segment.y0) * scan.height),
            },
          },
        },
      });
    }
    archive.add("citations", {
      id: `citation-segment-${id}`,
      body: obj({
        source: sourceIdOf(scan.source_id),
        media: [...(medium === undefined ? [] : [medium]), `media-scan-${String(scan.id)}`],
        properties: obj({
          locator: `скан ${scan.name}, ${segment.kind} ${String(segment.ord)}`,
          url: scan.url,
          text_from_source: effective?.text,
          external_ids: externalIds("segment", segment.id),
        }),
        notes: notesOf([
          `Розмітка: версія ${String(layout.version)}, ${layout.origin}${layout.tool === null ? "" : `, ${layout.tool}`}`,
          segment.parent_id === null ? undefined : `Частина сегмента ${String(segment.parent_id)}`,
          effective !== undefined && !effective.own
            ? "Текст узято з батьківського сегмента."
            : undefined,
          segment.polygon === null
            ? undefined
            : `Контур (частки ширини й висоти скана): ${segment.polygon}`,
        ]),
      }),
    });
  }
  const citationOf = (scanId: number, segmentId: number | null): string =>
    segmentId === null
      ? `citation-scan-${String(scanId)}`
      : `citation-segment-${String(segmentId)}`;

  // Places.
  for (const place of places) {
    const mapped = place.type === null ? undefined : PLACE_TYPES[place.type];
    if (mapped !== undefined) archive.use("place_types", mapped[0], mapped[1]);
    archive.add("places", {
      id: `place-${String(place.id)}`,
      body: obj({
        name: place.name,
        type: mapped?.[0],
        properties: obj({ external_ids: externalIds("place", place.id) }),
      }),
    });
  }

  // Persons: the name as it was read and canonised, the words as written in the notes.
  const written = new Map<number, string[]>();
  for (const mention of mentions) {
    written.set(mention.person_id, [
      ...(written.get(mention.person_id) ?? []),
      `Записано (${mention.kind}): ${mention.text}`,
    ]);
  }
  for (const person of persons) {
    const name = [person.given, person.patronymic, person.surname]
      .filter((part): part is string => part !== null)
      .join(" ");
    const sex = person.gender ?? undefined;
    archive.add("persons", {
      id: `person-${String(person.id)}`,
      body: obj({
        properties: obj({
          name:
            name === ""
              ? undefined
              : obj({
                  value: name,
                  fields: obj({
                    given: present(person.given),
                    surname: present(person.surname),
                  }),
                }),
          sex,
          residence: person.place_id === null ? undefined : `place-${String(person.place_id)}`,
          external_ids: externalIds("person", person.id),
        }),
        notes: notesOf(written.get(person.id) ?? []),
      }),
    });
  }
  if (persons.some((person) => person.gender !== null)) {
    for (const key of new Set(
      persons.flatMap((person) => (person.gender === null ? [] : [person.gender])),
    ))
      archive.use("sex_types", key, false);
  }

  // Events with participants. The role of a person in an event comes from the main person and ties.
  const participantsOf = (event: z.infer<typeof Event>): { person: string; role: string }[] => {
    const eventTies = ties.filter((tie) => tie.event_id === event.id);
    const ids = new Set<number>(
      persons.filter((person) => person.event_id === event.id).map((person) => person.id),
    );
    if (event.main_person_id !== null) ids.add(event.main_person_id);
    for (const tie of eventTies) {
      ids.add(tie.person_id);
      ids.add(tie.other_id);
    }
    return [...ids]
      .filter((id) => personById.has(id))
      .toSorted((a, b) => a - b)
      .map((id) => {
        let role: readonly [string, boolean] = ["mentioned", true];
        if (id === event.main_person_id) role = ["principal", false];
        else {
          const asOther = eventTies.find(
            (tie) => tie.other_id === id && TIE_ROLE[tie.type] !== undefined,
          );
          const asPerson = eventTies.find((tie) => tie.person_id === id && tie.type === "child");
          const mapped = asOther === undefined ? undefined : TIE_ROLE[asOther.type];
          if (mapped !== undefined) role = mapped;
          else if (asPerson !== undefined) role = ["child", false];
        }
        archive.use("participant_roles", role[0], role[1]);
        return { person: `person-${String(id)}`, role: role[0] };
      });
  };
  const skipped = new Set(
    events.filter((event) => participantsOf(event).length === 0).map((event) => event.id),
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
        place: event.place_id === null ? undefined : `place-${String(event.place_id)}`,
        participants: participantsOf(event),
        notes: notesOf([
          event.number === null ? undefined : `Номер запису: ${event.number}`,
          event.reg_date === null ? undefined : `Дата акту: ${event.reg_date}`,
          event.date_from !== null &&
          event.date_to !== null &&
          event.date_from !== event.date_to &&
          event.date_qual !== null
            ? `Якість дати: ${event.date_qual}`
            : undefined,
          ddbNote("event", event.id),
        ]),
      }),
    });
  }
  for (const person of persons) {
    const date = birthDate(person.birth_from, person.birth_to, person.birth_qual);
    if (date === undefined && person.age === null) continue;
    archive.use("event_types", "birth", false);
    archive.use("participant_roles", "principal", false);
    archive.add("events", {
      id: `event-person-${String(person.id)}-birth`,
      body: obj({
        type: "birth",
        date,
        participants: [{ person: `person-${String(person.id)}`, role: "principal" }],
        notes: notesOf([
          person.age === null ? undefined : `Вік за документом: ${person.age}`,
          "Народження обчислено з віку, а не записано в документі.",
        ]),
      }),
    });
  }

  // Ties: relationships; the ones that are only a role in an event are in the participants.
  const relationshipType = new Map<number, string>();
  const parentType = options.parentChildType ?? "parent_child";
  for (const tie of ties) {
    if (tie.event_id !== null && EVENT_ROLE_TIES.has(tie.type)) continue;
    const id = `relationship-${String(tie.id)}`;
    let type: string;
    let roles: readonly [string, string];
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
          { person: `person-${String(tie.other_id)}`, role: roles[1] },
        ],
        notes: notesOf([
          ["child", "spouse", "godparent", "kin", "relative"].includes(tie.type)
            ? undefined
            : `Зв'язок у банці: ${tie.type}`,
          tie.relation === null ? undefined : `Спорідненість: ${tie.relation}`,
          tie.up === null && tie.down === null
            ? undefined
            : `Щаблі: вгору ${String(tie.up ?? "")}, вниз ${String(tie.down ?? "")}`,
          tie.event_id === null ? undefined : `Запис: event-${String(tie.event_id)}`,
          ddbNote("tie", tie.id),
        ]),
      }),
    });
  }

  // Evidence: an assertion per entity, with the citation of the line it was read in.
  const evidence = (
    kind: string,
    subjectKey: string,
    subjectId: string,
    scanId: number,
    segmentId: number | null,
    claim:
      | {
          readonly property: string;
          readonly value: string;
          readonly status?: "disputed";
          readonly confidence?: "low";
        }
      | undefined,
    sourceId?: number | null,
  ): void => {
    // An assertion with no property says nothing a reader can show: it is left out.
    if (claim === undefined) return;
    archive.add("assertions", {
      id: `assertion-${kind}-${subjectId.slice(subjectId.indexOf("-") + 1)}`,
      body: obj({
        subject: { [subjectKey]: subjectId },
        property: claim.property,
        value: claim.value,
        confidence: claim.confidence,
        status: claim.status,
        citations: [citationOf(scanId, segmentId)],
        sources: sourceId === undefined || sourceId === null ? undefined : [sourceIdOf(sourceId)],
      }),
    });
  };
  for (const person of persons) {
    const name = [person.given, person.patronymic, person.surname]
      .filter((part): part is string => part !== null)
      .join(" ");
    evidence(
      "person",
      "person",
      `person-${String(person.id)}`,
      person.scan_id,
      person.segment_id,
      name === "" ? undefined : { property: "name", value: name },
    );
  }
  for (const event of events.filter((event) => !skipped.has(event.id)))
    evidence(
      "event",
      "event",
      `event-${String(event.id)}`,
      event.scan_id,
      event.segment_id,
      { property: "type", value: (EVENT_TYPES[event.type] ?? [event.type])[0] },
      event.source_id,
    );
  for (const place of places)
    evidence("place", "place", `place-${String(place.id)}`, place.scan_id, place.segment_id, {
      property: "name",
      value: place.name,
    });
  // The claim of a parent tie gets a status only from what the bank holds: an unresolved doubt on
  // the child or the parent makes it disputed and of low confidence. The bank has no mark that a
  // person checked a tie, so there is no `accepted`, and the export never invents a level
  // (docs/changes/g3-glx-export.md, «Рішення про стан батьківського зв'язку»).
  const doubted = new Set(
    doubts
      .filter((doubt) => doubt.person_id !== null && !RESOLVED_DOUBTS.has(doubt.status))
      .map((doubt) => doubt.person_id),
  );
  for (const tie of ties) {
    if (tie.event_id !== null && EVENT_ROLE_TIES.has(tie.type)) continue;
    const type = relationshipType.get(tie.id);
    const disputed =
      tie.type === "child" && (doubted.has(tie.person_id) || doubted.has(tie.other_id));
    if (disputed) archive.use("confidence_levels", "low", false);
    evidence(
      "relationship",
      "relationship",
      `relationship-${String(tie.id)}`,
      tie.scan_id,
      tie.segment_id,
      type === undefined
        ? undefined
        : disputed
          ? { property: "type", value: type, status: "disputed", confidence: "low" }
          : { property: "type", value: type },
    );
  }

  // Attributes: facts without a column; each is an assertion about its subject.
  for (const attribute of attributes) {
    if (attribute.on_scan === 1) continue;
    if (
      attribute.person_id === null &&
      attribute.event_id !== null &&
      skipped.has(attribute.event_id)
    )
      continue;
    const subject: readonly [string, string] | undefined =
      attribute.person_id !== null
        ? ["person", `person-${String(attribute.person_id)}`]
        : attribute.event_id !== null
          ? ["event", `event-${String(attribute.event_id)}`]
          : attribute.tie_id !== null
            ? ["relationship", `relationship-${String(attribute.tie_id)}`]
            : attribute.place_id !== null
              ? ["place", `place-${String(attribute.place_id)}`]
              : undefined;
    if (subject === undefined) throw new Error(`attribute ${String(attribute.id)} has no subject`);
    archive.add("assertions", {
      id: `assertion-attribute-${String(attribute.id)}`,
      body: {
        subject: { [subject[0]]: subject[1] },
        property: attribute.type,
        value: attribute.value,
        citations: [citationOf(attribute.scan_id, attribute.segment_id)],
      },
    });
  }

  // Doubts: a disputed assertion of low confidence about a read word.
  for (const doubt of doubts) {
    const subject: readonly [string, string] | undefined =
      doubt.person_id !== null
        ? ["person", `person-${String(doubt.person_id)}`]
        : doubt.place_id !== null
          ? ["place", `place-${String(doubt.place_id)}`]
          : undefined;
    const lines = [
      doubt.variants === null ? undefined : `Варіанти: ${doubt.variants}`,
      doubt.unreadable === 1 ? "Не читається." : undefined,
      doubt.note === null ? undefined : `Примітка: ${doubt.note}`,
      doubt.resolution === null ? undefined : `Розв'язання: ${doubt.resolution}`,
      `Стан сумніву в банці: ${doubt.status}`,
    ];
    const citation = citationOf(doubt.scan_id, doubt.segment_id);
    if (subject === undefined) {
      noteCitation(
        citation,
        `Сумнів (${doubt.element}) «${doubt.read_text ?? ""}»: ${lines.filter((line) => line !== undefined).join("; ")}`,
      );
      continue;
    }
    archive.use("confidence_levels", "low", false);
    archive.add("assertions", {
      id: `assertion-doubt-${String(doubt.id)}`,
      body: obj({
        subject: { [subject[0]]: subject[1] },
        property: doubt.element,
        value: doubt.read_text ?? undefined,
        confidence: "low",
        status: RESOLVED_DOUBTS.has(doubt.status) ? "accepted" : "disputed",
        citations: [citation],
        notes: notesOf(lines),
      }),
    });
  }
  for (const [citation, lines] of citationNotes) {
    const folder = archive.body("citations", citation);
    folder.notes =
      notesOf([typeof folder.notes === "string" ? folder.notes : undefined, ...lines]) ?? "";
  }

  // Runs: a research log each.
  for (const run of runs) {
    archive.use("research_log_status_types", "complete", false);
    archive.add("research_logs", {
      id: `research-log-${String(run.id)}`,
      body: obj({
        title: `Прогін ${String(run.id)}: ${run.model}`,
        objective: "Читання сканів справи й запис прочитаного в банку",
        researcher: run.model,
        status: "complete",
        conclusions: notesOf([
          `Початок: ${run.started_at}`,
          run.effort === null ? undefined : `Рівень зусиль: ${run.effort}`,
          run.sample_size === null
            ? undefined
            : `Перевірено людей: ${String(run.sample_size)}, виправлено: ${String(run.sample_errors ?? "")}`,
          run.wer === null ? undefined : `Частка помилок: ${String(run.wer)} %`,
          run.note ?? undefined,
        ]),
      }),
    });
  }
  return { files: archive.files(), skippedEvents: [...skipped] };
}
