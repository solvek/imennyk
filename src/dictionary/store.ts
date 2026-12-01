// Where the dictionary snapshots of a case are kept: files as Predok gave them, and an index that
// says which file is the latest of each pair «place + kind» and when it was pulled. The core gets
// a SnapshotStore; the disk one is in fs.ts and only the command lines build it.
import { z } from "zod";
import { DICTIONARY_KINDS, PLACE_ID } from "./snapshot.ts";

/** The file name Predok gives a snapshot: `<place>-<kind>-<version>.jsonl.gz`. */
const FILE_NAME = /^P\d+-(surnames|places|sources)-[0-9A-Za-z]+\.jsonl\.gz$/u;

export function isSnapshotFile(name: string): boolean {
  return FILE_NAME.test(name);
}

export function snapshotFile(place: string, kind: string, version: string): string {
  const name = `${place}-${kind}-${version}.jsonl.gz`;
  if (!isSnapshotFile(name)) throw new Error(`not a snapshot file name: ${name}`);
  return name;
}

export const PullEntry = z.object({
  place: z.string().regex(PLACE_ID),
  kind: z.enum(DICTIONARY_KINDS),
  version: z.string().min(1),
  created_at: z.string(),
  count: z.number().int().nonnegative(),
  size: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  file: z.string().refine(isSnapshotFile),
  /** The day of Kyiv the snapshot was pulled on, `YYYY-MM-DD`. */
  pulled_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
});
export type PullEntry = z.infer<typeof PullEntry>;

export const PullIndex = z.object({
  version: z.literal(1),
  /** By pair `<place>/<kind>`. */
  pulls: z.record(z.string(), PullEntry),
});
export type PullIndex = z.infer<typeof PullIndex>;

export const EMPTY_INDEX: PullIndex = { version: 1, pulls: {} };

export function pairKey(place: string, kind: string): string {
  return `${place}/${kind}`;
}

export interface SnapshotStore {
  /** The index as stored; undefined when there is none yet. */
  readIndex(): unknown;
  writeIndex(index: PullIndex): void;
  has(file: string): boolean;
  read(file: string): Uint8Array;
  write(file: string, bytes: Uint8Array): void;
}

/** The index of the store, checked; an empty one when there is none. */
export function pullIndex(store: SnapshotStore): PullIndex {
  const raw = store.readIndex();
  if (raw === undefined) return EMPTY_INDEX;
  const parsed = PullIndex.safeParse(raw);
  if (!parsed.success) throw new Error("the index of dictionary snapshots is broken");
  return parsed.data;
}
