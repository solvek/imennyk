// A dictionary snapshot of Predok (docs/changes/contracts/dictionary-snapshot.md, section 2): a gzip
// of JSON lines, a header first, then records. The file comes from outside, so every line is
// checked here; records of an unknown `t` and unknown fields are skipped, as the contract says.
import { gunzipSync } from "node:zlib";
import { z } from "zod";

export const DICTIONARY_KINDS = ["surnames", "places", "sources"] as const;
export type DictionaryKind = (typeof DICTIONARY_KINDS)[number];

export function isDictionaryKind(value: string): value is DictionaryKind {
  return DICTIONARY_KINDS.some((kind) => kind === value);
}

/** The place types of the bank; another type from Predok leaves the place without one. */
export const PLACE_TYPES = [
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
  "building",
] as const;
export type PlaceType = (typeof PLACE_TYPES)[number];

/** A public id of a place of Predok, e.g. `P256`. */
export const PLACE_ID = /^P\d+$/u;

export interface SnapshotSurname {
  readonly form: string;
  readonly variants: readonly string[];
  readonly n: number;
  readonly places: readonly string[];
}

export interface SnapshotPlace {
  readonly id: string;
  readonly form: string;
  readonly variants: readonly string[];
  readonly type: PlaceType | null;
  readonly parent: string | null;
}

export interface SnapshotRepository {
  readonly id: string;
  readonly form: string;
  readonly abbr: string | null;
  readonly type: string | null;
  readonly url: string | null;
}

export interface SnapshotSource {
  readonly id: string;
  readonly form: string;
  readonly callno: string | null;
  readonly type: string | null;
  readonly period: readonly [string | null, string | null] | null;
  readonly repository: string | null;
  readonly url: string | null;
}

export interface Snapshot {
  readonly kind: DictionaryKind;
  readonly place: string;
  readonly version: string;
  readonly createdAt: string;
  readonly surnames: readonly SnapshotSurname[];
  readonly places: readonly SnapshotPlace[];
  readonly repositories: readonly SnapshotRepository[];
  readonly sources: readonly SnapshotSource[];
}

const Header = z.looseObject({
  format: z.literal("predok-dictionary"),
  format_version: z.literal(1),
  kind: z.enum(DICTIONARY_KINDS),
  place: z.looseObject({ id: z.string().regex(PLACE_ID) }),
  version: z.string().min(1),
  created_at: z.string(),
  count: z.number().int().nonnegative(),
});

const text = z.string().min(1);
const optionalText = z
  .string()
  .nullish()
  .transform((value) => (value === undefined || value === "" ? null : value));
const variants = z.array(z.string()).default([]);

const AnyRecord = z.looseObject({ t: z.string() });
const Surname = z.looseObject({
  form: text,
  variants,
  n: z.number().int().nonnegative().default(0),
  places: z.array(z.string()).default([]),
});
const Place = z.looseObject({
  id: text.regex(PLACE_ID),
  form: text,
  variants,
  type: z.string().nullish(),
  parent: optionalText,
});
const Repository = z.looseObject({
  id: text,
  form: text,
  abbr: optionalText,
  type: optionalText,
  url: optionalText,
});
const Source = z.looseObject({
  id: text,
  form: text,
  callno: optionalText,
  type: optionalText,
  period: z.tuple([z.string().nullable(), z.string().nullable()]).nullish(),
  repository: optionalText,
  url: optionalText,
});

function placeType(value: string | null | undefined): PlaceType | null {
  return PLACE_TYPES.find((type) => type === value) ?? null;
}

/** The snapshot in `bytes` (gzip); throws on a file that is not a snapshot. */
export function parseSnapshot(bytes: Uint8Array): Snapshot {
  let content: string;
  try {
    content = gunzipSync(bytes).toString("utf8");
  } catch {
    throw new Error("the snapshot is not a gzip file");
  }
  const lines = content.split("\n").filter((line) => line !== "");
  const [first, ...rest] = lines;
  if (first === undefined) throw new Error("the snapshot is empty");
  const header = Header.parse(parseLine(first, 1));
  const surnames: SnapshotSurname[] = [];
  const places: SnapshotPlace[] = [];
  const repositories: SnapshotRepository[] = [];
  const sources: SnapshotSource[] = [];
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
          parent: row.parent,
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
          url: row.url,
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
          url: row.url,
        });
        break;
      }
      default:
        // A kind of record this client does not know yet.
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
    sources,
  };
}

function parseLine(line: string, number: number): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    throw new Error(`line ${String(number)} of the snapshot is not JSON`);
  }
}

const TWO_63 = 2n ** 63n;
const TWO_64 = 2n ** 64n;
const TWO_31 = 2n ** 31n;
const TWO_32 = 2n ** 32n;

/**
 * The number of a public id of Predok for `ddb_map` (contract, section 3): the digits read as an
 * unsigned 64-bit number; from 2⁶³ it is negative (minus 2⁶⁴), and for `P` and `R` from 2³¹ to
 * 2³²−1 it is negative too (minus 2³²). Undefined for an id that is not a public id or whose number
 * is not a safe integer here.
 */
export function ddbNumber(id: string): number | undefined {
  const match = /^([A-Z])(\d{1,20})$/u.exec(id);
  if (match === null) return undefined;
  const [, letter, digits] = match;
  if (letter === undefined || digits === undefined) return undefined;
  let value = BigInt(digits);
  if (value >= TWO_64) return undefined;
  if (value >= TWO_63) value -= TWO_64;
  else if ((letter === "P" || letter === "R") && value >= TWO_31 && value < TWO_32) value -= TWO_32;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}
