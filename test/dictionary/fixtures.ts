// Fictional dictionary snapshots, built the way Predok builds them: a header line, then records;
// the version is the first 16 hex digits of the SHA-256 of the record lines.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { SnapshotStore, PullIndex } from "../../src/dictionary/store.ts";

export interface BuiltSnapshot {
  readonly bytes: Buffer;
  readonly version: string;
  readonly sha256: string;
  readonly count: number;
  readonly file: string;
}

export function buildSnapshot(
  kind: "surnames" | "places" | "sources",
  place: string,
  records: readonly Record<string, unknown>[],
): BuiltSnapshot {
  const body = records.map((record) => `${JSON.stringify(record)}\n`).join("");
  const version = createHash("sha256").update(body).digest("hex").slice(0, 16);
  const header = {
    format: "predok-dictionary",
    format_version: 1,
    kind,
    place: { id: place, form: "Вигадане", type: "parish" },
    version,
    created_at: "2026-11-30T09:15:00Z",
    count: records.length,
  };
  const bytes = gzipSync(`${JSON.stringify(header)}\n${body}`);
  return {
    bytes,
    version,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    count: records.length,
    file: `${place}-${kind}-${version}.jsonl.gz`,
  };
}

export const SURNAMES = [
  {
    t: "surname",
    form: "Вигаданенко",
    variants: ["Wygadanenko", "Выгаданенко"],
    n: 12,
    places: ["P301"],
  },
  { t: "surname", form: "Тестенко", variants: [], n: 3, places: ["P302"] },
  { t: "person", id: "I1", form: "не для цього клієнта" },
];

export const PLACES = [
  { t: "place", id: "P40", form: "Вигаданий повіт", variants: [], type: "district", parent: null },
  {
    t: "place",
    id: "P256",
    form: "Вигадане",
    variants: ["Wygadane"],
    type: "parish",
    parent: "P40",
  },
  {
    t: "place",
    id: "P301",
    form: "Вигадане",
    variants: ["Wygadane", "Выгаданое"],
    type: "settlement",
    parent: "P256",
  },
  {
    t: "place",
    id: "P302",
    form: "Нижня Вигадка",
    variants: [],
    type: "hamlet",
    parent: "P256",
    extra: 1,
  },
];

export const SOURCES = [
  {
    t: "repository",
    id: "R3",
    form: "Державний архів Вигаданої області",
    abbr: "ДАВО",
    type: "archive",
    url: "https://archive.example.org",
  },
  {
    t: "source",
    id: "S812",
    form: "Сповідний розпис с. Вигадане, 1850",
    callno: "1-77-1234",
    type: "confession",
    period: ["1850", "1850"],
    repository: "R3",
    url: "https://archive.example.org/1-77-1234",
  },
];

/** A store in memory. */
export function memoryStore(): SnapshotStore & { readonly files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  let index: PullIndex | undefined;
  return {
    files,
    readIndex: () => (index === undefined ? undefined : structuredClone(index)),
    writeIndex: (value) => {
      index = structuredClone(value);
    },
    has: (file) => files.has(file),
    read: (file) => {
      const bytes = files.get(file);
      if (bytes === undefined) throw new Error(`no ${file}`);
      return bytes;
    },
    write: (file, bytes) => {
      files.set(file, bytes);
    },
  };
}

/** A store holding the snapshots as if pulled on `day`. */
export function storeWith(
  snapshots: readonly (BuiltSnapshot & { kind: "surnames" | "places" | "sources" })[],
  day = "2026-11-30",
) {
  const store = memoryStore();
  const pulls: PullIndex["pulls"] = {};
  for (const snapshot of snapshots) {
    store.write(snapshot.file, snapshot.bytes);
    pulls[`P256/${snapshot.kind}`] = {
      place: "P256",
      kind: snapshot.kind,
      version: snapshot.version,
      created_at: "2026-11-30T09:15:00Z",
      count: snapshot.count,
      size: snapshot.bytes.byteLength,
      sha256: snapshot.sha256,
      file: snapshot.file,
      pulled_on: day,
    };
  }
  store.writeIndex({ version: 1, pulls });
  return store;
}

export function allThree() {
  return storeWith([
    { ...buildSnapshot("surnames", "P256", SURNAMES), kind: "surnames" },
    { ...buildSnapshot("places", "P256", PLACES), kind: "places" },
    { ...buildSnapshot("sources", "P256", SOURCES), kind: "sources" },
  ]);
}
