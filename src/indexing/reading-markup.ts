// The markup one reading of a scan leaves in the bank (contract bank-v19, sections 4 and 5): the
// rectangles and lines of the reading become segments of a new layout of the scan, by the same
// rules migration 0019 carries a v18 bank over with. The unit is the pair (rectangle, line).
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { BOX_ORIGINS } from "./enums.ts";
import { selectRows } from "./db.ts";
import {
  type LayoutOrigin,
  type PixelRect,
  type SegmentKind,
  type SegmentShape,
  layoutOriginOf,
  rectShape,
} from "./markup.ts";

/** A rectangle of the reading, by its origin. */
export interface ReadingRect extends PixelRect {
  readonly origin: (typeof BOX_ORIGINS)[number];
}

/** The entity tables that point at a segment. */
export type SegmentOwner =
  "person" | "event" | "tie" | "place" | "name_mention" | "doubt" | "attribute";

/** Entities that read a word: a segment only they point at is a word. */
const WORD_OWNERS: ReadonlySet<SegmentOwner> = new Set(["name_mention", "doubt", "place"]);

/** Reading order is set at the end; until then segments get numbers no group can reach. */
const PROVISIONAL_ORD = 1_000_000;

interface PendingSegment {
  readonly id: number;
  readonly layoutId: number;
  readonly shape: SegmentShape | null;
  readonly owners: Set<SegmentOwner>;
}

/** A handle of a rectangle of this reading; equal rectangles share one. */
export type RectHandle = number;

export class ReadingMarkup {
  readonly #db: DatabaseSync;
  readonly #scanId: number;
  readonly #runId: number;
  readonly #width: number;
  readonly #height: number;
  readonly #createdAt: string;
  readonly #rects: { readonly rect: ReadingRect; readonly shape: SegmentShape }[] = [];
  readonly #rectKeys = new Map<string, RectHandle>();
  readonly #lines = new Map<string, { readonly rect: RectHandle | null; readonly text: string }>();
  readonly #layouts = new Map<LayoutOrigin, number>();
  readonly #segments = new Map<string, PendingSegment>();

  constructor(db: DatabaseSync, scanId: number, runId: number) {
    this.#db = db;
    this.#scanId = scanId;
    this.#runId = runId;
    const scan = selectRows(
      db,
      z.object({ width: z.number(), height: z.number() }),
      "select width, height from scan where id = ?",
      [scanId],
    )[0];
    const run = selectRows(
      db,
      z.object({ started_at: z.string() }),
      "select started_at from run where id = ?",
      [runId],
    )[0];
    if (scan === undefined) throw new Error(`unknown scan ${String(scanId)}`);
    if (run === undefined) throw new Error(`unknown run ${String(runId)}`);
    this.#width = scan.width;
    this.#height = scan.height;
    this.#createdAt = run.started_at;
  }

  /** The handle of a rectangle (checked against the scan), or null for none. */
  rect(rect: ReadingRect | undefined): RectHandle | null {
    if (rect === undefined) return null;
    const key = `${rect.origin}:${String(rect.x)},${String(rect.y)},${String(rect.w)},${String(rect.h)}`;
    const known = this.#rectKeys.get(key);
    if (known !== undefined) return known;
    const handle = this.#rects.length;
    this.#rects.push({ rect, shape: rectShape(rect, this.#width, this.#height) });
    this.#rectKeys.set(key, handle);
    return handle;
  }

  /** Adds a line of text; it gets its own segment, so its text never disappears. */
  line(key: string, text: string, rect: RectHandle | null): void {
    if (this.#lines.has(key)) throw new Error(`duplicate line key «${key}»`);
    this.#lines.set(key, { rect, text });
    this.#segmentOf(rect, key, undefined);
  }

  /** The key of a known line, or null for none. */
  lineKey(key: string | undefined): string | null {
    if (key === undefined) return null;
    if (!this.#lines.has(key)) throw new Error(`unknown line key «${key}»`);
    return key;
  }

  /** The segment an entity of `owner` points at, or null when it has no place on the scan. */
  segment(owner: SegmentOwner, rect: RectHandle | null, line: string | null): number | null {
    return this.#segmentOf(rect, line, owner);
  }

  #segmentOf(
    rect: RectHandle | null,
    lineKey: string | null,
    owner: SegmentOwner | undefined,
  ): number | null {
    const line = lineKey === null ? undefined : this.#lines.get(lineKey);
    // An entity with a line and no rectangle of its own points at the line itself.
    const handle = rect ?? line?.rect ?? null;
    if (handle === null && line === undefined) return null;
    const key = JSON.stringify([handle, lineKey]);
    let pending = this.#segments.get(key);
    if (pending === undefined) {
      const placed = handle === null ? undefined : this.#rects[handle];
      const layoutId = this.#layout(
        placed === undefined ? "reading" : layoutOriginOf(placed.rect.origin),
      );
      const shape = placed?.shape ?? null;
      const id = Number(
        this.#db
          .prepare(
            `insert into segment (layout_id, kind, ord, polygon, x0, y0, x1, y1, text, run_id)
             values (?, 'line', ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            layoutId,
            PROVISIONAL_ORD + this.#segments.size,
            shape?.polygon ?? null,
            shape?.x0 ?? null,
            shape?.y0 ?? null,
            shape?.x1 ?? null,
            shape?.y1 ?? null,
            line?.text ?? null,
            this.#runId,
          ).lastInsertRowid,
      );
      pending = { id, layoutId, shape, owners: new Set() };
      this.#segments.set(key, pending);
    }
    if (owner !== undefined) pending.owners.add(owner);
    return pending.id;
  }

  #layout(origin: LayoutOrigin): number {
    const known = this.#layouts.get(origin);
    if (known !== undefined) return known;
    const version =
      (selectRows(
        this.#db,
        z.object({ v: z.number() }),
        "select coalesce(max(version), 0) as v from layout where scan_id = ?",
        [this.#scanId],
      )[0]?.v ?? 0) + 1;
    const id = Number(
      this.#db
        .prepare(
          "insert into layout (scan_id, version, origin, tool, created_at) values (?, ?, ?, ?, ?)",
        )
        .run(this.#scanId, version, origin, origin === "model" ? "htr" : null, this.#createdAt)
        .lastInsertRowid,
    );
    this.#layouts.set(origin, id);
    return id;
  }

  /** Sets the kind of every segment by what points at it and the reading order on the scan. */
  finish(): void {
    const setKind = this.#db.prepare("update segment set kind = ? where id = ?");
    const setOrd = this.#db.prepare("update segment set ord = ? where id = ?");
    const segments = [...this.#segments.values()];
    for (const segment of segments) setKind.run(kindOf(segment.owners), segment.id);
    for (const layoutId of this.#layouts.values()) {
      segments
        .filter((segment) => segment.layoutId === layoutId)
        .toSorted(readingOrder)
        .forEach((segment, i) => setOrd.run(i + 1, segment.id));
    }
  }
}

function kindOf(owners: ReadonlySet<SegmentOwner>): SegmentKind {
  if (owners.has("event")) return "record";
  if (owners.size > 0 && [...owners].every((owner) => WORD_OWNERS.has(owner))) return "word";
  return "line";
}

/** Placed segments first, top to bottom and left to right; then the others, as created. */
function readingOrder(a: PendingSegment, b: PendingSegment): number {
  if (a.shape === null || b.shape === null) {
    if (a.shape !== b.shape) return a.shape === null ? 1 : -1;
    return a.id - b.id;
  }
  return a.shape.y0 - b.shape.y0 || a.shape.x0 - b.shape.x0 || a.id - b.id;
}
