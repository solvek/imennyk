// The base dictionary of a case: what the snapshots of Predok in its folder say about surnames,
// places and sources. It lies under the dictionary of the case (`dict_entry`): the case adds to it
// and overrides it, and a case without snapshots has an empty base.
import { parseSnapshot, type Snapshot } from "./snapshot.ts";
import { pullIndex, type SnapshotStore } from "./store.ts";
import type {
  SnapshotPlace,
  SnapshotRepository,
  SnapshotSource,
  SnapshotSurname,
} from "./snapshot.ts";

export interface BaseDictionary {
  readonly surnames: readonly SnapshotSurname[];
  readonly places: readonly SnapshotPlace[];
  readonly repositories: readonly SnapshotRepository[];
  readonly sources: readonly SnapshotSource[];
}

export const EMPTY_BASE: BaseDictionary = {
  surnames: [],
  places: [],
  repositories: [],
  sources: [],
};

/** The latest snapshot of every pair in the store, in the order of the pairs. */
export function storedSnapshots(store: SnapshotStore): Snapshot[] {
  const index = pullIndex(store);
  return Object.keys(index.pulls)
    .toSorted()
    .flatMap((key) => {
      const entry = index.pulls[key];
      if (entry === undefined || !store.has(entry.file)) return [];
      return [parseSnapshot(store.read(entry.file))];
    });
}

/** The base dictionary from the snapshots; records met in two snapshots are kept once. */
export function baseOf(snapshots: readonly Snapshot[]): BaseDictionary {
  const surnames = new Map<string, SnapshotSurname>();
  const places = new Map<string, SnapshotPlace>();
  const repositories = new Map<string, SnapshotRepository>();
  const sources = new Map<string, SnapshotSource>();
  for (const snapshot of snapshots) {
    for (const surname of snapshot.surnames) {
      const known = surnames.get(surname.form);
      surnames.set(
        surname.form,
        known === undefined
          ? surname
          : {
              form: surname.form,
              variants: [...new Set([...known.variants, ...surname.variants])],
              n: known.n + surname.n,
              places: [...new Set([...known.places, ...surname.places])],
            },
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
    sources: [...sources.values()],
  };
}

export function loadBase(store: SnapshotStore): BaseDictionary {
  return baseOf(storedSnapshots(store));
}
