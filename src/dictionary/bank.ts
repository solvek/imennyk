// What the base dictionary writes into a bank: the ids of Predok in `ddb_map` for places that match
// a place of a snapshot without doubt, and sources (with their repositories) taken from a snapshot.
// `ddb_map` is a hint for Predok, not a fact: only what came in a snapshot is written there, and an
// ambiguous match writes nothing.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { selectRows } from "../indexing/db.ts";
import { periodOf } from "../indexing/source.ts";
import { foldName } from "../read/dictionary.ts";
import type { BaseDictionary } from "./base.ts";
import { ddbNumber, type SnapshotPlace } from "./snapshot.ts";

const placeRow = z.object({ id: z.number(), name: z.string(), type: z.string().nullable() });
const canonRow = z.object({ canon: z.string() });

/** The one place of the base `name` (or its canon in the case) means; none when not one. */
export function matchPlace(
  base: BaseDictionary,
  name: string,
  type: string | null,
  canon: string | null,
): SnapshotPlace | undefined {
  const keys = new Set([foldName(name)]);
  if (canon !== null) keys.add(foldName(canon));
  const hits = base.places.filter(
    (place) =>
      (type === null || place.type === null || place.type === type) &&
      [place.form, ...place.variants].some((word) => keys.has(foldName(word))),
  );
  return hits.length === 1 ? hits[0] : undefined;
}

/**
 * Gives the places of a run on a scan that have no mapping yet the id of Predok when the base names
 * them without doubt. Returns how many got one.
 */
export function mapPlaces(
  db: DatabaseSync,
  base: BaseDictionary,
  runId: number,
  scanId: number,
): number {
  if (base.places.length === 0) return 0;
  const places = selectRows(
    db,
    placeRow,
    `select id, name, type from place p
      where run_id = ? and scan_id = ?
        and not exists (select 1 from ddb_map m where m.kind = 'place' and m.local_id = p.id)
      order by id`,
    [runId, scanId],
  );
  let mapped = 0;
  for (const place of places) {
    const canon =
      selectRows(
        db,
        canonRow,
        "select canon from dict_entry where kind = 'place' and word = ? and canon is not null",
        [place.name],
      )[0]?.canon ?? null;
    const hit = matchPlace(base, place.name, place.type, canon);
    const number = hit === undefined ? undefined : ddbNumber(hit.id);
    if (number === undefined) continue;
    db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('place', ?, ?)").run(
      place.id,
      number,
    );
    mapped += 1;
  }
  return mapped;
}

function localByNumber(db: DatabaseSync, kind: string, number: number): number | undefined {
  return selectRows(
    db,
    z.object({ local_id: z.number() }),
    "select local_id from ddb_map where kind = ? and ddb_id = ? order by local_id",
    [kind, number],
  )[0]?.local_id;
}

export interface AdoptedSource {
  readonly source: number;
  readonly repository: number | null;
  /** False when the source was already in the bank with this id of Predok. */
  readonly added: boolean;
}

/**
 * Adds the source `id` of the base (and its repository) to the bank with their ids of Predok in
 * `ddb_map`; a source or repository already mapped to the same id is reused, not doubled.
 */
export function adoptSource(db: DatabaseSync, base: BaseDictionary, id: string): AdoptedSource {
  const source = base.sources.find((candidate) => candidate.id === id);
  if (source === undefined)
    throw new Error(`no source ${id} in the dictionary snapshots of the case`);
  const sourceNumber = ddbNumber(source.id);
  if (sourceNumber === undefined) throw new Error(`not a public id of a source: ${id}`);
  const known = localByNumber(db, "source", sourceNumber);
  if (known !== undefined) {
    const repo = selectRows(
      db,
      z.object({ repo_id: z.number().nullable() }),
      "select repo_id from source where id = ?",
      [known],
    )[0];
    return { source: known, repository: repo?.repo_id ?? null, added: false };
  }

  // The loading of Grapa reads a period in full days; Predok gives a year or a month.
  let period: ReturnType<typeof periodOf> | undefined;
  try {
    period = source.period === null ? undefined : periodOf(source.period[0], source.period[1]);
  } catch (error) {
    throw new Error(
      `the period of ${source.id} in the snapshot cannot be written: ${error instanceof Error ? error.message : "?"}`,
      { cause: error },
    );
  }
  let repositoryId: number | null = null;
  const repository =
    source.repository === null
      ? undefined
      : base.repositories.find((candidate) => candidate.id === source.repository);
  const repositoryNumber = repository === undefined ? undefined : ddbNumber(repository.id);
  if (repository !== undefined && repositoryNumber !== undefined) {
    repositoryId = localByNumber(db, "repository", repositoryNumber) ?? null;
    if (repositoryId === null) {
      repositoryId = Number(
        db
          .prepare("insert into repository (type, name, abbr, url) values (?, ?, ?, ?)")
          .run(repository.type ?? "archive", repository.form, repository.abbr, repository.url)
          .lastInsertRowid,
      );
      db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('repository', ?, ?)").run(
        repositoryId,
        repositoryNumber,
      );
    }
  }
  const sourceId = Number(
    db
      .prepare(
        `insert into source (repo_id, type, period_from, period_to, title, callno, url)
         values (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        repositoryId,
        source.type ?? "other",
        period?.from ?? null,
        period?.to ?? null,
        source.form,
        source.callno,
        source.url,
      ).lastInsertRowid,
  );
  db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('source', ?, ?)").run(
    sourceId,
    sourceNumber,
  );
  return { source: sourceId, repository: repositoryId, added: true };
}
