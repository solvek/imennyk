// The storage that the core is given instead of paths: the raw files of a case (full-size scans,
// tree downloads) and the catalog of cases. The disk implementation is in fs.ts; a hosted version
// can pass its own.

/** The raw files of one case: full-size scans and other downloads, kept out of git. */
export interface RawStore {
  /** Names of the files, sorted; sub-folders are not files. */
  list(): readonly string[];
  has(name: string): boolean;
  /** The bytes of a file; throws when it is missing. */
  read(name: string): Uint8Array;
  write(name: string, bytes: Uint8Array | string): void;
  remove(name: string): void;
  /** True for files the tools must not change (a folder of scans of the person): writing and removing throw. */
  readonly readOnly?: boolean;
}

/** The cases one can open: their keys, their banks and their raw files. */
export interface CaseCatalog {
  /** Keys of the cases, sorted. */
  list(): readonly string[];
  /** Whether the case has a bank yet (opening a bank creates one). */
  hasBank(key: string): boolean;
  /** The bank file of the case: `node:sqlite` opens a local file. */
  bankPath(key: string): string;
  raw(key: string): RawStore;
}

const FILE_NAME = /^[^/\\.][^/\\]*$/u;

/** Whether `name` can be the name of a raw file: no separators, no `..`, no leading dot. */
export function isRawName(name: string): boolean {
  return FILE_NAME.test(name) && !name.includes("..");
}

/** Throws when `name` cannot be the name of a raw file, so nothing outside the store is reached. */
export function requireRawName(name: string): string {
  if (!isRawName(name)) throw new Error(`not a raw file name: «${name}»`);
  return name;
}

/** Deletes every raw file of the case and returns how many went. */
export function wipeRaw(store: RawStore): number {
  const names = store.list();
  for (const name of names) store.remove(name);
  return names.length;
}
