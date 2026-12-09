// A case (source) and its repository written into the bank by hand, for a case Predok does not know
// yet. The fields are written the way the loading of Predok reads them
// (packages/ingest/src/bank/read.ts and translate.ts there): a period in full days, a call number
// in the form of ddb, the kinds ddb knows. A case a dictionary snapshot already has is taken with
// `indexing source <S…>` instead, so that the bank names it by its id of Predok.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { BaseDictionary } from "../dictionary/base.ts";
import { ddbNumber, type SnapshotRepository } from "../dictionary/snapshot.ts";
import { inTransaction, selectRows } from "./db.ts";

/** The kinds of a source in ddb (`ddb.source_type`). */
export const SOURCE_TYPES = [
  "register",
  "census",
  "confession",
  "military",
  "notarial",
  "tree",
  "list",
  "book",
  "periodical",
  "gravestone",
  "website",
  "other",
] as const;

/** The kinds of a repository in ddb (`ddb.repository_type`). */
export const REPOSITORY_TYPES = [
  "archive",
  "library",
  "church",
  "museum",
  "website",
  "collection",
  "forum",
  "community",
  "blog",
  "service",
  "dna",
  "reference",
] as const;

export interface Period {
  readonly from: string;
  readonly to: string;
}

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** The first and the last day of `1850`, `1850-03` or `1850-03-05`; undefined for another form. */
function bounds(text: string): Period | undefined {
  const match = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/u.exec(text);
  if (match === null) return undefined;
  const year = Number(match[1]);
  if (match[2] === undefined) return { from: `${pad(year, 4)}-01-01`, to: `${pad(year, 4)}-12-31` };
  const month = Number(match[2]);
  if (month < 1 || month > 12) return undefined;
  // Day 0 of the next month is the last day of this one; no clock is read.
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const head = `${pad(year, 4)}-${pad(month)}`;
  if (match[3] === undefined) return { from: `${head}-01`, to: `${head}-${pad(last)}` };
  const day = Number(match[3]);
  if (day < 1 || day > last) return undefined;
  return { from: `${head}-${pad(day)}`, to: `${head}-${pad(day)}` };
}

/**
 * A period as full days `YYYY-MM-DD`: a year, a month or a day, or a span `A..B` (or `1850-1852`)
 * from the start of A to the end of B. Throws on another form.
 */
export function parsePeriod(text: string): Period {
  const years = /^(\d{4})-(\d{4})$/u.exec(text);
  const [start, end] =
    years === null ? (text.includes("..") ? text.split("..") : [text, text]) : [years[1], years[2]];
  const from = start === undefined ? undefined : bounds(start);
  const to = end === undefined ? undefined : bounds(end);
  if (from === undefined || to === undefined) {
    throw new Error(
      `the period is a year, a month or a day (1850, 1850-03, 1850-03-05) or a span 1850..1852: ${text}`,
    );
  }
  if (from.from > to.to) throw new Error(`the period ends before it starts: ${text}`);
  return { from: from.from, to: to.to };
}

/**
 * The bounds of a period as Predok writes them (a year, a month or a day; null = no bound) in full
 * days: the lower bound to its first day, the upper one to its last. A bound that is not a date, or
 * a period that ends before it starts, is refused: it is not guessed and not written broken.
 */
export function periodOf(
  from: string | null,
  to: string | null,
): { readonly from: string | null; readonly to: string | null } {
  const bound = (text: string | null): Period | undefined => {
    if (text === null) return undefined;
    const days = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/u.test(text) ? bounds(text) : undefined;
    if (days === undefined) {
      throw new Error(`a bound of the period is not a year, a month or a day: «${text}»`);
    }
    return days;
  };
  const start = bound(from)?.from ?? null;
  const end = bound(to)?.to ?? null;
  if (start !== null && end !== null && start > end) {
    throw new Error(`the period ends before it starts: ${String(from)}..${String(to)}`);
  }
  return { from: start, to: end };
}

/**
 * A call number in the form of ddb: fond/opys/sprava, a fourth part when there is one, no spaces,
 * no leading zeros; the opys may be empty (`5//12`).
 */
export function normalizeCallno(text: string): string {
  const parts = text.split("/");
  const well =
    parts.length >= 3 &&
    parts.length <= 4 &&
    parts.every((part) => !/\s/u.test(part)) &&
    parts[0] !== "" &&
    parts[2] !== "" &&
    (parts[3] === undefined || parts[3] !== "");
  if (!well) {
    throw new Error(
      `a call number is fond/opys/sprava with slashes and no spaces, e.g. 1/77/1234 or 5//12: ${text}`,
    );
  }
  return parts.map((part) => (/^\d+$/u.test(part) ? String(Number(part)) : part)).join("/");
}

const optionalUrl = z
  .string()
  .regex(/^https?:\/\/\S+$/u, "an address is http(s)://…")
  .optional();
const text = (what: string) =>
  z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1, `the ${what} is empty`));

export const SourceInput = z.strictObject({
  /** The name or the abbreviation of the repository. */
  repository: text("repository"),
  abbr: text("abbreviation").optional(),
  repositoryType: z
    .string()
    .refine((value) => REPOSITORY_TYPES.some((type) => type === value), {
      message: `a repository type is one of ${REPOSITORY_TYPES.join(", ")}`,
    })
    .default("archive"),
  repositoryUrl: optionalUrl,
  callno: z.string().transform((value, ctx) => {
    try {
      return normalizeCallno(value.trim());
    } catch (error) {
      ctx.addIssue({ code: "custom", message: error instanceof Error ? error.message : value });
      return z.NEVER;
    }
  }),
  title: text("title"),
  type: z.string().refine((value) => SOURCE_TYPES.some((type) => type === value), {
    message: `a source type is one of ${SOURCE_TYPES.join(", ")}`,
  }),
  period: z.string().optional(),
  url: optionalUrl,
});
export type SourceInput = z.input<typeof SourceInput>;

export interface AddedSource {
  readonly source: number;
  readonly repository: number;
  /** False when the bank already had this case with the same fields. */
  readonly added: boolean;
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const storedSource = z.object({
  id: z.number(),
  type: z.string(),
  title: z.string(),
  period_from: z.string().nullable(),
  period_to: z.string().nullable(),
  url: z.string().nullable(),
});

/** The repository of the snapshots with this name or abbreviation, if there is exactly one. */
function snapshotRepository(base: BaseDictionary, name: string): SnapshotRepository | undefined {
  const hits = base.repositories.filter(
    (r) => same(r.form, name) || (r.abbr !== null && same(r.abbr, name)),
  );
  return hits.length === 1 ? hits[0] : undefined;
}

const bankRepositoryRow = z.object({
  id: z.number(),
  name: z.string(),
  abbr: z.string().nullable(),
  ddb_id: z.number().nullable(),
});

/**
 * The repositories of the bank whose name or abbreviation is one of `names` (the case of letters
 * does not matter, also in Cyrillic, which `lower()` of SQLite does not fold), oldest first, each
 * with its id of Predok when it has one.
 */
function bankRepositories(db: DatabaseSync, names: readonly string[]) {
  return selectRows(
    db,
    bankRepositoryRow,
    `select r.id, r.name, r.abbr,
            (select min(m.ddb_id) from ddb_map m where m.kind = 'repository' and m.local_id = r.id)
              as ddb_id
       from repository r order by r.id`,
  ).filter((row) =>
    names.some((name) => same(row.name, name) || (row.abbr !== null && same(row.abbr, name))),
  );
}

export interface TakenRepository {
  readonly id: number;
  /** A repository of the bank with the same name that is another one of Predok, when there is one. */
  readonly namesake?: number;
}

/**
 * The local id of a repository of the snapshots. Taken in this order: the one mapped to its id of
 * Predok; one of the bank with the same name or abbreviation and no mapping (the mapping is added);
 * a new one. A repository of the same name mapped to another id of Predok is another repository:
 * a new one is written and that one is named as its namesake.
 */
export function takeSnapshotRepository(
  db: DatabaseSync,
  repository: SnapshotRepository,
): TakenRepository {
  const number = ddbNumber(repository.id);
  const mapped =
    number === undefined
      ? undefined
      : selectRows(
          db,
          z.object({ local_id: z.number() }),
          "select local_id from ddb_map where kind = 'repository' and ddb_id = ? order by local_id",
          [number],
        )[0]?.local_id;
  if (mapped !== undefined) return { id: mapped };
  const map = (id: number): void => {
    if (number === undefined) return;
    db.prepare("insert into ddb_map (kind, local_id, ddb_id) values ('repository', ?, ?)").run(
      id,
      number,
    );
  };
  const namesakes = bankRepositories(
    db,
    repository.abbr === null ? [repository.form] : [repository.form, repository.abbr],
  );
  const free = namesakes.find((row) => row.ddb_id === null || number === undefined);
  if (free !== undefined) {
    map(free.id);
    return { id: free.id };
  }
  const id = Number(
    db
      .prepare("insert into repository (type, name, abbr, url) values (?, ?, ?, ?)")
      .run(repository.type ?? "archive", repository.form, repository.abbr, repository.url)
      .lastInsertRowid,
  );
  map(id);
  const namesake = namesakes[0]?.id;
  return namesake === undefined ? { id } : { id, namesake };
}

/**
 * Writes a case Predok does not know (and its repository when the bank has none of that name) and
 * returns their local ids. The repository is taken from the snapshots when they know it, with its
 * id of Predok; a case the snapshots already have is refused (take it with `indexing source`).
 */
export function addSource(db: DatabaseSync, base: BaseDictionary, input: SourceInput): AddedSource {
  const parsed = SourceInput.safeParse(input);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
  }
  const wanted = parsed.data;
  const period = wanted.period === undefined ? undefined : parsePeriod(wanted.period);
  const known = snapshotRepository(base, wanted.repository);

  if (known !== undefined) {
    const twin = base.sources.find(
      (s) =>
        s.repository === known.id &&
        s.callno !== null &&
        (() => {
          try {
            return normalizeCallno(s.callno) === wanted.callno;
          } catch {
            return false;
          }
        })(),
    );
    if (twin !== undefined) {
      throw new Error(
        `Predok already has this case: ${twin.id} «${twin.form}»; take it with \`indexing source <case> ${twin.id}\``,
      );
    }
  }

  return inTransaction(db, () => {
    const repository =
      known === undefined
        ? (bankRepositories(db, [wanted.repository])[0]?.id ??
          Number(
            db
              .prepare("insert into repository (type, name, abbr, url) values (?, ?, ?, ?)")
              .run(
                wanted.repositoryType,
                wanted.repository,
                wanted.abbr ?? null,
                wanted.repositoryUrl ?? null,
              ).lastInsertRowid,
          ))
        : takeSnapshotRepository(db, known).id;

    const existing = selectRows(
      db,
      storedSource,
      `select id, type, title, period_from, period_to, url from source
        where repo_id = ? and callno = ? order by id limit 1`,
      [repository, wanted.callno],
    )[0];
    if (existing !== undefined) {
      const differ = [
        existing.title === wanted.title ? undefined : "title",
        existing.type === wanted.type ? undefined : "type",
        existing.period_from === (period?.from ?? null) &&
        existing.period_to === (period?.to ?? null)
          ? undefined
          : "period",
        wanted.url === undefined || existing.url === wanted.url ? undefined : "url",
      ].filter((field) => field !== undefined);
      if (differ.length > 0) {
        throw new Error(
          `the case ${wanted.callno} is already in the bank (source ${String(existing.id)}) with another ${differ.join(", ")}`,
        );
      }
      return { source: existing.id, repository, added: false };
    }
    const source = Number(
      db
        .prepare(
          `insert into source (repo_id, type, period_from, period_to, title, callno, url)
           values (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          repository,
          wanted.type,
          period?.from ?? null,
          period?.to ?? null,
          wanted.title,
          wanted.callno,
          wanted.url ?? null,
        ).lastInsertRowid,
    );
    return { source, repository, added: true };
  });
}
