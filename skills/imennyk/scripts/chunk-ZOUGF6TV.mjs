// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  external_exports
} from "./chunk-CRSMNZ72.mjs";

// src/dictionary/fs.ts
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// src/dictionary/snapshot.ts
import { gunzipSync } from "node:zlib";
var DICTIONARY_KINDS = ["surnames", "places", "sources"];
function isDictionaryKind(value) {
  return DICTIONARY_KINDS.some((kind) => kind === value);
}
var PLACE_TYPES = [
  "country",
  "region",
  "district",
  "volost",
  "parish",
  "settlement",
  "colony",
  "hamlet",
  "church",
  "cemetery",
  "street",
  "building"
];
var PLACE_ID = /^P\d+$/u;
var Header = external_exports.looseObject({
  format: external_exports.literal("predok-dictionary"),
  format_version: external_exports.literal(1),
  kind: external_exports.enum(DICTIONARY_KINDS),
  place: external_exports.looseObject({ id: external_exports.string().regex(PLACE_ID) }),
  version: external_exports.string().min(1),
  created_at: external_exports.string(),
  count: external_exports.number().int().nonnegative()
});
var text = external_exports.string().min(1);
var optionalText = external_exports.string().nullish().transform((value) => value === void 0 || value === "" ? null : value);
var variants = external_exports.array(external_exports.string()).default([]);
var AnyRecord = external_exports.looseObject({ t: external_exports.string() });
var Surname = external_exports.looseObject({
  form: text,
  variants,
  n: external_exports.number().int().nonnegative().default(0),
  places: external_exports.array(external_exports.string()).default([])
});
var Place = external_exports.looseObject({
  id: text.regex(PLACE_ID),
  form: text,
  variants,
  type: external_exports.string().nullish(),
  parent: optionalText
});
var Repository = external_exports.looseObject({
  id: text,
  form: text,
  abbr: optionalText,
  type: optionalText,
  url: optionalText
});
var Source = external_exports.looseObject({
  id: text,
  form: text,
  callno: optionalText,
  type: optionalText,
  period: external_exports.tuple([external_exports.string().nullable(), external_exports.string().nullable()]).nullish(),
  repository: optionalText,
  url: optionalText
});
function placeType(value) {
  return PLACE_TYPES.find((type) => type === value) ?? null;
}
function parseSnapshot(bytes) {
  let content;
  try {
    content = gunzipSync(bytes).toString("utf8");
  } catch {
    throw new Error("the snapshot is not a gzip file");
  }
  const lines = content.split("\n").filter((line) => line !== "");
  const [first, ...rest] = lines;
  if (first === void 0) throw new Error("the snapshot is empty");
  const header = Header.parse(parseLine(first, 1));
  const surnames = [];
  const places = [];
  const repositories = [];
  const sources = [];
  rest.forEach((line, index) => {
    const value = parseLine(line, index + 2);
    const record = AnyRecord.parse(value);
    switch (record.t) {
      case "surname": {
        const row = Surname.parse(value);
        surnames.push({ form: row.form, variants: row.variants, n: row.n, places: row.places });
        break;
      }
      case "place": {
        const row = Place.parse(value);
        places.push({
          id: row.id,
          form: row.form,
          variants: row.variants,
          type: placeType(row.type),
          parent: row.parent
        });
        break;
      }
      case "repository": {
        const row = Repository.parse(value);
        repositories.push({
          id: row.id,
          form: row.form,
          abbr: row.abbr,
          type: row.type,
          url: row.url
        });
        break;
      }
      case "source": {
        const row = Source.parse(value);
        sources.push({
          id: row.id,
          form: row.form,
          callno: row.callno,
          type: row.type,
          period: row.period ?? null,
          repository: row.repository,
          url: row.url
        });
        break;
      }
      default:
        break;
    }
  });
  return {
    kind: header.kind,
    place: header.place.id,
    version: header.version,
    createdAt: header.created_at,
    surnames,
    places,
    repositories,
    sources
  };
}
function parseLine(line, number) {
  try {
    return JSON.parse(line);
  } catch {
    throw new Error(`line ${String(number)} of the snapshot is not JSON`);
  }
}
var TWO_63 = 2n ** 63n;
var TWO_64 = 2n ** 64n;
var TWO_31 = 2n ** 31n;
var TWO_32 = 2n ** 32n;
function ddbNumber(id) {
  const match = /^([A-Z])(\d{1,20})$/u.exec(id);
  if (match === null) return void 0;
  const [, letter, digits] = match;
  if (letter === void 0 || digits === void 0) return void 0;
  let value = BigInt(digits);
  if (value >= TWO_64) return void 0;
  if (value >= TWO_63) value -= TWO_64;
  else if ((letter === "P" || letter === "R") && value >= TWO_31 && value < TWO_32) value -= TWO_32;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : void 0;
}

// src/dictionary/store.ts
var FILE_NAME = /^P\d+-(surnames|places|sources)-[0-9A-Za-z]+\.jsonl\.gz$/u;
function isSnapshotFile(name) {
  return FILE_NAME.test(name);
}
function snapshotFile(place, kind, version) {
  const name = `${place}-${kind}-${version}.jsonl.gz`;
  if (!isSnapshotFile(name)) throw new Error(`not a snapshot file name: ${name}`);
  return name;
}
var PullEntry = external_exports.object({
  place: external_exports.string().regex(PLACE_ID),
  kind: external_exports.enum(DICTIONARY_KINDS),
  version: external_exports.string().min(1),
  created_at: external_exports.string(),
  count: external_exports.number().int().nonnegative(),
  size: external_exports.number().int().nonnegative(),
  sha256: external_exports.string().regex(/^[0-9a-f]{64}$/u),
  file: external_exports.string().refine(isSnapshotFile),
  /** The day of Kyiv the snapshot was pulled on, `YYYY-MM-DD`. */
  pulled_on: external_exports.string().regex(/^\d{4}-\d{2}-\d{2}$/u)
});
var PullIndex = external_exports.object({
  version: external_exports.literal(1),
  /** By pair `<place>/<kind>`. */
  pulls: external_exports.record(external_exports.string(), PullEntry)
});
var EMPTY_INDEX = { version: 1, pulls: {} };
function pairKey(place, kind) {
  return `${place}/${kind}`;
}
function pullIndex(store) {
  const raw = store.readIndex();
  if (raw === void 0) return EMPTY_INDEX;
  const parsed = PullIndex.safeParse(raw);
  if (!parsed.success) throw new Error("the index of dictionary snapshots is broken");
  return parsed.data;
}

// src/dictionary/fs.ts
var DICTIONARIES_DIR = "dictionaries";
var INDEX_FILE = "pulls.json";
function caseSnapshotStore(caseDir) {
  return folderSnapshotStore(join(caseDir, DICTIONARIES_DIR));
}
function folderSnapshotStore(dir) {
  const path = (file) => {
    if (!isSnapshotFile(file)) throw new Error(`not a snapshot file name: ${file}`);
    return join(dir, file);
  };
  const writeAtomic = (target, bytes) => {
    mkdirSync(dir, { recursive: true });
    const temporary = `${target}.tmp`;
    writeFileSync(temporary, bytes);
    renameSync(temporary, target);
  };
  return {
    readIndex() {
      const file = join(dir, INDEX_FILE);
      if (!existsSync(file)) return void 0;
      try {
        return JSON.parse(readFileSync(file, "utf8"));
      } catch {
        throw new Error(`${file} is not JSON`);
      }
    },
    writeIndex(index) {
      writeAtomic(join(dir, INDEX_FILE), `${JSON.stringify(index, null, 2)}
`);
    },
    has: (file) => existsSync(path(file)),
    read: (file) => new Uint8Array(readFileSync(path(file))),
    write: (file, bytes) => {
      writeAtomic(path(file), bytes);
    }
  };
}

export {
  DICTIONARY_KINDS,
  isDictionaryKind,
  PLACE_ID,
  parseSnapshot,
  ddbNumber,
  snapshotFile,
  pairKey,
  pullIndex,
  caseSnapshotStore
};
