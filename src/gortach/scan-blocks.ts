// The panel beside a scan: one block per record or line of the markup with everything read there —
// its text, persons (with the mark «checked by a human», their review items and the way to the
// next doubt), ties and events — the scans before and after this one, and the nearest scans with an
// open doubt. Plain
// data from an open bank; HTML is in browse-pages.ts. Read only.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { selectRows } from "../indexing/db.ts";
import { listItems, type ReviewItem, type ReviewSet } from "../indexing/review.ts";
import { verifiedAmong } from "../indexing/verification.ts";
import {
  personLabel,
  scanOrder,
  type PersonRef,
  type ScanEvent,
  type ScanRef,
  type ScanView,
  type SegmentView,
} from "./browse.ts";

/** Where a jump to another person leads: a scan and the segment to select there. */
export interface Jump {
  readonly scan: ScanRef;
  readonly segment: number | null;
}

export interface Jumps {
  readonly prev: Jump | null;
  readonly next: Jump | null;
}

export interface BlockPerson extends PersonRef {
  readonly given: string | null;
  readonly patronymic: string | null;
  readonly surname: string | null;
  /** The person's own segment, when it is shown on this page. */
  readonly segment: number | null;
  readonly verified: boolean;
  /** The doubts of the chosen run about this person on this scan. */
  readonly items: readonly ReviewItem[];
  /** The open doubt of another person before and after this one. */
  readonly jumps: Readonly<Record<ReviewSet, Jumps>>;
}

export interface BlockTie {
  readonly id: number;
  readonly type: string;
  readonly relation: string | null;
  readonly personGender: string | null;
  readonly person: PersonRef;
  readonly other: PersonRef;
}

export interface ScanBlock {
  /** The segment of the block (a record or a line); null for what has no place on the page. */
  readonly segment: SegmentView | null;
  /** Words of the segment: shown in its text, they select the block. */
  readonly words: readonly SegmentView[];
  readonly persons: readonly BlockPerson[];
  readonly ties: readonly BlockTie[];
  readonly events: readonly ScanEvent[];
  /** Review items with no person (a doubt about a place) that point here. */
  readonly items: readonly ReviewItem[];
  /** The lines of a record. */
  readonly children: readonly ScanBlock[];
}

/** A neighbour scan with the versions of its layouts, to keep the chosen layout when it has it. */
export interface Neighbour extends ScanRef {
  readonly versions: readonly number[];
}

export interface ScanPanel {
  /** The blocks of the shown segments, in reading order; lines of a record inside it. */
  readonly blocks: readonly ScanBlock[];
  /** Everything of the scan without a place among the shown segments; null when there is nothing. */
  readonly rest: ScanBlock | null;
  readonly prev: Neighbour | null;
  readonly next: Neighbour | null;
  /** The nearest scans before and after this one with an open doubt of the chosen run. */
  readonly doubtScans: { readonly prev: ScanRef | null; readonly next: ScanRef | null };
}

interface MutableBlock {
  segment: SegmentView | null;
  words: SegmentView[];
  persons: BlockPerson[];
  ties: BlockTie[];
  events: ScanEvent[];
  items: ReviewItem[];
  children: MutableBlock[];
}

function emptyBlock(segment: SegmentView | null): MutableBlock {
  return { segment, words: [], persons: [], ties: [], events: [], items: [], children: [] };
}

function placeholders(values: readonly unknown[]): string {
  return values.map(() => "?").join(", ");
}

// --- Reading order across scans -----------------------------------------------------------------

/** A place in the reading of the case: scan, layout version, the ords from the top segment down. */
type Position = readonly number[];

function comparePositions(a: Position, b: Position): number {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i];
    const y = b[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x !== y) return x - y;
  }
  return 0;
}

const pathRow = z.object({
  id: z.number(),
  version: z.number(),
  o0: z.number(),
  o1: z.number().nullable(),
  o2: z.number().nullable(),
});

/** Version of the layout and the ords from the top ancestor down, for each segment. */
function segmentPaths(db: DatabaseSync, ids: readonly number[]): Map<number, Position> {
  const unique = [...new Set(ids)];
  const out = new Map<number, Position>();
  for (let from = 0; from < unique.length; from += 500) {
    const chunk = unique.slice(from, from + 500);
    for (const row of selectRows(
      db,
      pathRow,
      `select g.id, l.version, g.ord as o0, p.ord as o1, pp.ord as o2
         from segment g join layout l on l.id = g.layout_id
         left join segment p on p.id = g.parent_id
         left join segment pp on pp.id = p.parent_id
        where g.id in (${placeholders(chunk)})`,
      chunk,
    )) {
      const ords = [row.o2, row.o1, row.o0].filter((o): o is number => o !== null);
      out.set(row.id, [row.version, ...ords]);
    }
  }
  return out;
}

/** Past every segment of a scan: a person without a place comes after those with one. */
const NO_PLACE = Number.MAX_SAFE_INTEGER;

interface OpenItem {
  readonly person: number;
  readonly scan: ScanRef;
  readonly segment: number | null;
  readonly key: Position;
}

const openRow = z.object({
  item: z.number(),
  person: z.number(),
  scan: z.number(),
  segment: z.number().nullable(),
});

const OPEN_SQL: Readonly<Record<ReviewSet, string>> = {
  doubt: `select d.id as item, d.person_id as person, d.scan_id as scan,
                 coalesce(p.segment_id, d.segment_id) as segment
            from doubt d join person p on p.id = d.person_id
           where d.run_id = ? and d.status = 'open'`,
};

/** The key of a place: scan in the order of the list, then the reading on it, then the person. */
function keyOf(
  scanIndex: ReadonlyMap<number, number>,
  paths: ReadonlyMap<number, Position>,
  scan: number,
  segment: number | null,
  person: number,
): Position {
  const path = segment === null ? undefined : paths.get(segment);
  // -1 ends the path: a line comes before its words, which go on with ords of 1 and more.
  return [scanIndex.get(scan) ?? NO_PLACE, ...(path ?? [NO_PLACE]), -1, person];
}

/** Open items of a set of the run, in the order of the reading of the case. */
function openItems(
  db: DatabaseSync,
  set: ReviewSet,
  run: number,
  order: readonly ScanRef[],
  scanIndex: ReadonlyMap<number, number>,
): OpenItem[] {
  const rows = selectRows(db, openRow, OPEN_SQL[set], [run]);
  const paths = segmentPaths(
    db,
    rows.flatMap((r) => (r.segment === null ? [] : [r.segment])),
  );
  return rows
    .map((r) => ({
      person: r.person,
      scan: order[scanIndex.get(r.scan) ?? -1] ?? { id: r.scan, name: "" },
      segment: r.segment,
      key: keyOf(scanIndex, paths, r.scan, r.segment, r.person),
    }))
    .toSorted((a, b) => comparePositions(a.key, b.key));
}

function jumpsFor(items: readonly OpenItem[], person: number, key: Position): Jumps {
  let prev: OpenItem | null = null;
  let next: OpenItem | null = null;
  for (const item of items) {
    if (item.person === person) continue;
    const c = comparePositions(item.key, key);
    if (c < 0) prev = item;
    else if (c > 0 && next === null) next = item;
  }
  const jump = (item: OpenItem | null): Jump | null =>
    item === null ? null : { scan: item.scan, segment: item.segment };
  return { prev: jump(prev), next: jump(next) };
}

// --- Neighbours ---------------------------------------------------------------------------------

function neighbour(db: DatabaseSync, scan: ScanRef | undefined): Neighbour | null {
  if (scan === undefined) return null;
  const versions = selectRows(
    db,
    z.object({ version: z.number() }),
    "select version from layout where scan_id = ? order by version",
    [scan.id],
  ).map((row) => row.version);
  return { ...scan, versions };
}

// --- The panel ----------------------------------------------------------------------------------

const personRow = z.object({
  id: z.number(),
  given: z.string().nullable(),
  patronymic: z.string().nullable(),
  surname: z.string().nullable(),
  segment_id: z.number().nullable(),
});

const tieRow = z.object({
  id: z.number(),
  type: z.string(),
  relation: z.string().nullable(),
  segment_id: z.number().nullable(),
  person_id: z.number(),
  p_gender: z.string().nullable(),
  p_given: z.string().nullable(),
  p_patronymic: z.string().nullable(),
  p_surname: z.string().nullable(),
  other_id: z.number(),
  o_given: z.string().nullable(),
  o_patronymic: z.string().nullable(),
  o_surname: z.string().nullable(),
});

/**
 * The panel of a scan shown as `view`: its blocks, with the review items of run `run` (none when
 * the case has no run), and the scans before and after it in the order of the list of scans.
 */
export function scanPanel(db: DatabaseSync, view: ScanView, run: number | null): ScanPanel {
  const scanId = view.scan.id;
  const order = scanOrder(db);
  const scanIndex = new Map(order.map((scan, i) => [scan.id, i]));
  const at = scanIndex.get(scanId) ?? -1;

  // Blocks: a record or a line is a block; a word belongs to the block of its line (or record).
  const blockOf = new Map<number, MutableBlock>();
  const blocks: MutableBlock[] = [];
  const shown = new Map(view.segments.map((s) => [s.id, s]));
  for (const segment of view.segments) {
    const parent = segment.parent === null ? undefined : shown.get(segment.parent);
    const parentBlock = parent === undefined ? undefined : blockOf.get(parent.id);
    if (segment.kind === "word" && parentBlock !== undefined) {
      parentBlock.words.push(segment);
      blockOf.set(segment.id, parentBlock);
      continue;
    }
    const block = emptyBlock(segment);
    blockOf.set(segment.id, block);
    if (parentBlock !== undefined && parent?.kind === "record") parentBlock.children.push(block);
    else blocks.push(block);
  }
  const rest = emptyBlock(null);
  const placeOf = (segment: number | null): MutableBlock =>
    (segment === null ? undefined : blockOf.get(segment)) ?? rest;

  // Review items of the chosen run on this scan.
  const items = run === null ? [] : listItems(db, "doubt", run, { scanId });
  const itemsOf = new Map<number, ReviewItem[]>();
  for (const item of items) {
    if (item.personId === null) {
      placeOf(item.segmentId).items.push(item);
      continue;
    }
    const list = itemsOf.get(item.personId) ?? [];
    list.push(item);
    itemsOf.set(item.personId, list);
  }

  // Persons: in the block of their own segment, else of the first segment that names them.
  const named = new Map<number, number>();
  for (const segment of view.segments)
    for (const link of segment.links)
      if (link.person !== null && !named.has(link.person)) named.set(link.person, segment.id);
  const persons = selectRows(
    db,
    personRow,
    "select id, given, patronymic, surname, segment_id from person where scan_id = ? order by id",
    [scanId],
  );
  const verified = verifiedAmong(
    db,
    "person",
    persons.map((p) => p.id),
  );
  const open: Readonly<Record<ReviewSet, OpenItem[]>> = {
    doubt: run === null ? [] : openItems(db, "doubt", run, order, scanIndex),
  };
  const personPaths = segmentPaths(
    db,
    persons.flatMap((p) => (p.segment_id === null ? [] : [p.segment_id])),
  );
  const blockOfPerson = new Map<number, MutableBlock>();
  for (const p of persons) {
    const own = p.segment_id !== null && shown.has(p.segment_id) ? p.segment_id : null;
    const block = placeOf(own ?? named.get(p.id) ?? null);
    blockOfPerson.set(p.id, block);
    const key = keyOf(scanIndex, personPaths, scanId, p.segment_id, p.id);
    block.persons.push({
      id: p.id,
      label: personLabel(p),
      given: p.given,
      patronymic: p.patronymic,
      surname: p.surname,
      segment: own,
      verified: verified.has(p.id),
      items: itemsOf.get(p.id) ?? [],
      jumps: { doubt: jumpsFor(open.doubt, p.id, key) },
    });
  }

  // Ties: in the block of their segment, else of the person they are said of.
  for (const t of selectRows(
    db,
    tieRow,
    `select t.id, t.type, t.relation, t.segment_id,
            t.person_id, p.gender as p_gender, p.given as p_given, p.patronymic as p_patronymic, p.surname as p_surname,
            t.other_id, o.given as o_given, o.patronymic as o_patronymic, o.surname as o_surname
       from tie t join person p on p.id = t.person_id join person o on o.id = t.other_id
      where t.scan_id = ? order by t.id`,
    [scanId],
  )) {
    const own = t.segment_id === null ? undefined : blockOf.get(t.segment_id);
    (own ?? blockOfPerson.get(t.person_id) ?? rest).ties.push({
      id: t.id,
      type: t.type,
      relation: t.relation,
      personGender: t.p_gender,
      person: {
        id: t.person_id,
        label: personLabel({ given: t.p_given, patronymic: t.p_patronymic, surname: t.p_surname }),
      },
      other: {
        id: t.other_id,
        label: personLabel({ given: t.o_given, patronymic: t.o_patronymic, surname: t.o_surname }),
      },
    });
  }

  for (const event of view.events) placeOf(event.segment).events.push(event);

  const hasAnything = (b: MutableBlock): boolean =>
    b.persons.length + b.ties.length + b.events.length + b.items.length > 0;
  return {
    blocks,
    rest: hasAnything(rest) ? rest : null,
    prev: neighbour(db, order[at - 1]),
    next: at === -1 ? null : neighbour(db, order[at + 1]),
    doubtScans: run === null ? { prev: null, next: null } : doubtScans(db, run, order, at),
  };
}

const doubtScanRow = z.object({ scan: z.number() });

/**
 * The nearest scans before and after the scan at `at` in `order` with an open doubt of run `run`
 * (a doubt about a person or about a place); null where there is none.
 */
function doubtScans(
  db: DatabaseSync,
  run: number,
  order: readonly ScanRef[],
  at: number,
): ScanPanel["doubtScans"] {
  const withDoubts = new Set(
    selectRows(
      db,
      doubtScanRow,
      "select distinct scan_id as scan from doubt where run_id = ? and status = 'open'",
      [run],
    ).map((row) => row.scan),
  );
  if (at === -1) return { prev: null, next: null };
  const has = (scan: ScanRef): boolean => withDoubts.has(scan.id);
  return {
    prev: order.slice(0, at).findLast(has) ?? null,
    next: order.slice(at + 1).find(has) ?? null,
  };
}

/** The block of a segment among the blocks (or their lines), or the rest for null. */
export function findBlock(panel: ScanPanel, segment: number | null): ScanBlock | null {
  if (segment === null) return panel.rest;
  const walk = (list: readonly ScanBlock[]): ScanBlock | null => {
    for (const block of list) {
      if (block.segment?.id === segment) return block;
      const inner = walk(block.children);
      if (inner !== null) return inner;
    }
    return null;
  };
  return walk(panel.blocks);
}
