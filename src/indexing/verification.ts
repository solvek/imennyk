// The mark «checked by a human» (migration 0020): a reviewer has checked what the bank says of an
// entity, or Gortach set it after the reviewer changed it; and «corrected by a human» (0021): a
// reviewer changed a value the agent read. Persons only for now. The marks live in the bank only:
// the export and the submission package leave them out.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { inTransaction, selectRows } from "./db.ts";

/** Kinds of entity the schema lets carry the mark. */
export const VERIFIABLE_KINDS = ["person"] as const;
export type VerifiableKind = (typeof VERIFIABLE_KINDS)[number];

/**
 * Marks an entity checked at `at` (an ISO time given by the caller); a second mark only moves the
 * time. One statement, so it joins the transaction of the caller. An entity not in the bank is
 * refused by the schema.
 */
export function markVerified(db: DatabaseSync, kind: VerifiableKind, id: number, at: string): void {
  db.prepare(
    `insert into verification (kind, entity_id, checked_at) values (?, ?, ?)
       on conflict (kind, entity_id) do update set checked_at = excluded.checked_at`,
  ).run(kind, id, at);
}

/** Sets the mark by hand, without changing any value of the entity. */
export function setVerified(db: DatabaseSync, kind: VerifiableKind, id: number, at: string): void {
  inTransaction(db, () => {
    markVerified(db, kind, id, at);
  });
}

/** Takes the mark away by hand; the values of the entity stay. Nothing happens without a mark. */
export function clearVerified(db: DatabaseSync, kind: VerifiableKind, id: number): void {
  db.prepare("delete from verification where kind = ? and entity_id = ?").run(kind, id);
}

/** The entities of `kind` among `ids` that carry the mark. */
export function verifiedAmong(
  db: DatabaseSync,
  kind: VerifiableKind,
  ids: readonly number[],
): Set<number> {
  if (ids.length === 0) return new Set();
  const rows = selectRows(
    db,
    z.object({ entity_id: z.number() }),
    `select entity_id from verification where kind = ? and entity_id in (${ids.map(() => "?").join(", ")})`,
    [kind, ...ids],
  );
  return new Set(rows.map((row) => row.entity_id));
}

/**
 * Marks an entity «corrected by a human» at `at` (migration 0021): a reviewer changed a value the
 * agent read. The mark stays when the check is taken away: the reading error stays an error. A
 * second mark keeps the first time. One statement, so it joins the transaction of the caller.
 */
export function markCorrected(
  db: DatabaseSync,
  kind: VerifiableKind,
  id: number,
  at: string,
): void {
  db.prepare(
    `insert into correction (kind, entity_id, corrected_at) values (?, ?, ?)
       on conflict (kind, entity_id) do nothing`,
  ).run(kind, id, at);
}

/** The entities of `kind` among `ids` that a human corrected. */
export function correctedAmong(
  db: DatabaseSync,
  kind: VerifiableKind,
  ids: readonly number[],
): Set<number> {
  if (ids.length === 0) return new Set();
  const rows = selectRows(
    db,
    z.object({ entity_id: z.number() }),
    `select entity_id from correction where kind = ? and entity_id in (${ids.map(() => "?").join(", ")})`,
    [kind, ...ids],
  );
  return new Set(rows.map((row) => row.entity_id));
}
