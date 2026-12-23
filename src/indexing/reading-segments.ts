// The reading with markup (docs/markup.md, «Читання з розміткою»): a reading names lines of the
// markup of its scan by segment id, groups them into records (a household, a record of a
// register) and puts the words it has boxes for into those lines. It is written as one new layout
// `reading` of the scan: records, copies of the lines (the model's contour with the text read) and
// words; the model's layout stays as it is. Every rule of bank v19 holds by construction: a
// record is the frame around its lines, a word is cut to the frame of its line.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { selectRows } from "./db.ts";
import {
  type MillionthsFrame,
  type PixelRect,
  type SegmentShape,
  framePixels,
  frameShape,
  rectMillionths,
} from "./markup.ts";
import type {
  GroupPlacer,
  MemberPlacer,
  NamePartKind,
  PlacedGroup,
  Placer,
  ReadingMember,
} from "./placement.ts";
import type { Box, Reading } from "./reading.ts";

const MILLION = 1_000_000;
/** A box is a word of a line when at least this share of its area lies on the line. */
const ON_LINE = 0.5;
/** Words get their reading order at the end; until then numbers no group can reach. */
const PROVISIONAL_ORD = 1_000_000;

interface PlacedLine {
  readonly key: string;
  /** Position in `lines` of the reading: the reading order. */
  readonly index: number;
  readonly frame: MillionthsFrame | null;
  readonly shape: SegmentShape | null;
  readonly text: string | null;
  /** The group whose record the line is in. */
  group: string | null;
  id: number;
}

interface Word {
  readonly id: number;
  readonly parent: number;
  readonly frame: MillionthsFrame;
}

const modelSegment = z.object({
  id: z.number(),
  kind: z.string(),
  polygon: z.string().nullable(),
  x0: z.number().nullable(),
  y0: z.number().nullable(),
  x1: z.number().nullable(),
  y1: z.number().nullable(),
  scan: z.string(),
  scan_id: z.number(),
});

const toMillionths = (value: number): number => Math.round(value * MILLION);

function area(f: MillionthsFrame): number {
  return Math.max(0, f.x1 - f.x0) * Math.max(0, f.y1 - f.y0);
}

function intersection(a: MillionthsFrame, b: MillionthsFrame): MillionthsFrame {
  return {
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1),
  };
}

function hull(frames: readonly MillionthsFrame[]): MillionthsFrame | null {
  const [first, ...rest] = frames;
  if (first === undefined) return null;
  return rest.reduce(
    (h, f) => ({
      x0: Math.min(h.x0, f.x0),
      y0: Math.min(h.y0, f.y0),
      x1: Math.max(h.x1, f.x1),
      y1: Math.max(h.y1, f.y1),
    }),
    first,
  );
}

function boxText(box: Box): string {
  return `${String(box.x)},${String(box.y)} ${String(box.w)}×${String(box.h)}`;
}

/** The groups of a reading as the markup sees them, with a key unique within the reading. */
function groupsOf(reading: Reading): (PlacedGroup & { readonly id: string })[] {
  return [
    ...reading.households.map((h) => ({
      id: `household «${h.key}»`,
      kind: "household" as const,
      key: h.key,
      box: h.box,
      line: h.line,
      lines: h.lines,
      continues: h.continues !== undefined,
    })),
    ...reading.events.map((e) => ({
      id: `record «${e.key}»`,
      kind: "event" as const,
      key: e.key,
      box: e.box,
      line: e.line,
      lines: e.lines,
      continues: e.continues !== undefined,
    })),
  ];
}

const groupId = (group: PlacedGroup): string =>
  group.kind === "household" ? `household «${group.key}»` : `record «${group.key}»`;

/**
 * The placer of a reading with markup. It checks the whole reading and writes the layout, its
 * records and lines right away; words come as entities ask for them.
 */
export function markupPlacer(
  db: DatabaseSync,
  scanId: number,
  runId: number,
  reading: Reading,
): Placer {
  const scan = selectRows(
    db,
    z.object({ name: z.string(), width: z.number(), height: z.number() }),
    "select name, width, height from scan where id = ?",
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
  const pixels = (box: Box): MillionthsFrame => rectMillionths(box, scan.width, scan.height);

  // Lines: a segment of a layout of this scan, a box, or text alone.
  const lines = new Map<string, PlacedLine>();
  const segmentLines = new Map<number, string>();
  reading.lines.forEach((line, index) => {
    if (lines.has(line.key)) throw new Error(`duplicate line key «${line.key}»`);
    let shape: SegmentShape | null = null;
    if (line.segment !== undefined) {
      const known = segmentLines.get(line.segment);
      if (known !== undefined) {
        throw new Error(
          `segment ${String(line.segment)} is read twice, as lines «${known}» and «${line.key}»`,
        );
      }
      segmentLines.set(line.segment, line.key);
      const row = selectRows(
        db,
        modelSegment,
        `select s.id, s.kind, s.polygon, s.x0, s.y0, s.x1, s.y1, c.name as scan, c.id as scan_id
           from segment s join layout l on l.id = s.layout_id join scan c on c.id = l.scan_id
          where s.id = ?`,
        [line.segment],
      )[0];
      if (row === undefined)
        throw new Error(`line «${line.key}»: no segment ${String(line.segment)}`);
      if (row.scan_id !== scanId) {
        throw new Error(
          `line «${line.key}»: segment ${String(row.id)} is on scan «${row.scan}», not on «${scan.name}»`,
        );
      }
      if (row.kind !== "line") {
        throw new Error(
          `line «${line.key}»: segment ${String(row.id)} is a ${row.kind}, not a line`,
        );
      }
      const { polygon, x0, y0, x1, y1 } = row;
      if (polygon === null || x0 === null || y0 === null || x1 === null || y1 === null) {
        throw new Error(`line «${line.key}»: segment ${String(row.id)} has no place on the scan`);
      }
      shape = { polygon, x0, y0, x1, y1 };
    } else if (line.box !== undefined) {
      shape = frameShape(pixels(line.box));
    } else if (line.text === undefined) {
      throw new Error(`line «${line.key}» has neither a segment, nor a box, nor text`);
    }
    lines.set(line.key, {
      key: line.key,
      index,
      shape,
      frame:
        shape === null
          ? null
          : {
              x0: toMillionths(shape.x0),
              y0: toMillionths(shape.y0),
              x1: toMillionths(shape.x1),
              y1: toMillionths(shape.y1),
            },
      text: line.text ?? null,
      group: null,
      id: 0,
    });
  });
  const lineOf = (key: string, who: string): PlacedLine => {
    const line = lines.get(key);
    if (line === undefined) throw new Error(`${who}: unknown line key «${key}»`);
    return line;
  };

  // Records: every household and record of a register that makes an event names its lines.
  const groups = groupsOf(reading);
  const records = new Map<string, { readonly frame: MillionthsFrame; readonly first: number }>();
  for (const group of groups) {
    if (group.line !== undefined) {
      throw new Error(
        `${group.id}: in a reading with markup a record names its lines in \`lines\`, not \`line\``,
      );
    }
    if (group.lines === undefined) {
      if (group.continues) continue;
      throw new Error(
        `${group.id} has no \`lines\`: in a reading with markup every record names its lines`,
      );
    }
    if (records.has(group.id)) throw new Error(`duplicate ${group.id}`);
    const frames: MillionthsFrame[] = group.box === undefined ? [] : [pixels(group.box)];
    let first = Infinity;
    for (const key of group.lines) {
      const line = lineOf(key, group.id);
      if (line.group !== null) {
        throw new Error(
          line.group === group.id
            ? `${group.id} names line «${key}» twice`
            : `line «${key}» is in two records: ${line.group} and ${group.id}`,
        );
      }
      line.group = group.id;
      first = Math.min(first, line.index);
      if (line.frame !== null) frames.push(line.frame);
    }
    const frame = hull(frames);
    if (frame === null) {
      throw new Error(`${group.id} has no place on the scan: none of its lines has a contour`);
    }
    records.set(group.id, { frame, first });
  }

  // The layout, its records and lines, in reading order.
  const version =
    (selectRows(
      db,
      z.object({ v: z.number() }),
      "select coalesce(max(version), 0) as v from layout where scan_id = ?",
      [scanId],
    )[0]?.v ?? 0) + 1;
  const layoutId = Number(
    db
      .prepare(
        "insert into layout (scan_id, version, origin, tool, created_at) values (?, ?, 'reading', null, ?)",
      )
      .run(scanId, version, run.started_at).lastInsertRowid,
  );
  const insert = db.prepare(
    `insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text, run_id)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const write = (
    kind: "record" | "line" | "word",
    parent: number | null,
    ord: number,
    shape: SegmentShape | null,
    text: string | null,
  ): number =>
    Number(
      insert.run(
        layoutId,
        kind,
        parent,
        ord,
        shape?.polygon ?? null,
        shape?.x0 ?? null,
        shape?.y0 ?? null,
        shape?.x1 ?? null,
        shape?.y1 ?? null,
        text,
        runId,
      ).lastInsertRowid,
    );
  const recordIds = new Map<string, number>();
  const top = [
    ...[...records].map(([id, record]) => ({ first: record.first, record: id })),
    ...[...lines.values()]
      .filter((line) => line.group === null)
      .map((line) => ({ first: line.index, record: null })),
  ].toSorted((a, b) => a.first - b.first);
  top.forEach((item, i) => {
    if (item.record === null) {
      const line = [...lines.values()].find((l) => l.index === item.first);
      if (line !== undefined) line.id = write("line", null, i + 1, line.shape, line.text);
      return;
    }
    const record = records.get(item.record);
    if (record === undefined) return;
    const id = write("record", null, i + 1, frameShape(record.frame), null);
    recordIds.set(item.record, id);
    [...lines.values()]
      .filter((line) => line.group === item.record)
      .toSorted((a, b) => a.index - b.index)
      .forEach((line, j) => {
        line.id = write("line", id, j + 1, line.shape, line.text);
      });
  });

  // Words: a box on a line of the reading, cut to the frame of that line.
  const words = new Map<string, Word>();
  const word = (
    box: Box,
    own: PlacedLine | null,
    text: string | undefined,
    who: string,
  ): number => {
    const frame = pixels(box);
    const share = (line: PlacedLine): number =>
      line.frame === null ? 0 : area(intersection(frame, line.frame)) / area(frame);
    let parent: PlacedLine | undefined = own !== null && share(own) >= ON_LINE ? own : undefined;
    if (parent === undefined) {
      let best = 0;
      for (const line of lines.values()) {
        const s = share(line);
        if (s > best) {
          best = s;
          parent = line;
        }
      }
      if (best < ON_LINE) parent = undefined;
    }
    if (parent?.frame === undefined || parent.frame === null) {
      throw new Error(
        `${who}: box ${boxText(box)} does not lie on a line of the reading (at least half of it): add its line to \`lines\``,
      );
    }
    const cut = intersection(frame, parent.frame);
    const key = JSON.stringify([parent.id, cut.x0, cut.y0, cut.x1, cut.y1]);
    const known = words.get(key);
    if (known !== undefined) return known.id;
    const id = write(
      "word",
      parent.id,
      PROVISIONAL_ORD + words.size,
      frameShape(cut),
      text ?? null,
    );
    words.set(key, { id, parent: parent.id, frame: cut });
    return id;
  };

  const memberLines = new Map<string, PlacedLine>();
  const nameWords = new Map<string, number>();
  const placeSegments = new Map<string, number | null>();
  const placeLines = new Map<string, PlacedLine | null>();

  const group = (placed: PlacedGroup): GroupPlacer => {
    const id = groupId(placed);
    const record = recordIds.get(id) ?? null;
    const own = placed.lines ?? [];
    const groupMembers = new Map<string, PlacedLine>();
    return {
      member(member: ReadingMember): MemberPlacer {
        const who = `person «${member.key}»`;
        if (member.box !== undefined) {
          throw new Error(
            `${who}: in a reading with markup a person is on its \`line\`, not in a \`box\`; a line the model missed goes into \`lines\` with a box`,
          );
        }
        const [only, ...more] = own;
        const lineKey = member.line ?? (only !== undefined && more.length === 0 ? only : undefined);
        if (lineKey === undefined) {
          throw new Error(
            `${who} has no \`line\`, and ${id} has ${own.length === 0 ? "no lines" : "several lines"}: name the line of the person`,
          );
        }
        const line = lineOf(lineKey, who);
        memberLines.set(member.key, line);
        groupMembers.set(member.key, line);
        return {
          person: () => line.id,
          attribute: (box) => (box === undefined ? line.id : word(box, line, undefined, who)),
          namePart(kind: NamePartKind, box) {
            if (box === undefined) return line.id;
            const wordId = word(box, line, member[kind], who);
            nameWords.set(`${member.key}:${kind}`, wordId);
            return wordId;
          },
        };
      },
      event: () => record,
      eventAttribute: (box) => (box === undefined ? record : word(box, null, undefined, id)),
      tie(tie) {
        const who = `tie of «${tie.person}» and «${tie.other}»`;
        const line =
          (tie.line === undefined ? undefined : lineOf(tie.line, who)) ??
          groupMembers.get(tie.person) ??
          groupMembers.get(tie.other);
        if (tie.box !== undefined) return word(tie.box, line ?? null, undefined, who);
        return line?.id ?? record;
      },
    };
  };

  return {
    scanAttribute: (box) =>
      box === undefined ? null : word(box, null, undefined, "attribute of the scan"),
    line: () => {
      // Written with the records above.
    },
    place(place) {
      const who = `place «${place.key}»`;
      const line = place.line === undefined ? null : lineOf(place.line, who);
      const id =
        place.box === undefined ? (line?.id ?? null) : word(place.box, line, place.name, who);
      placeSegments.set(place.key, id);
      placeLines.set(place.key, line);
      return id;
    },
    group,
    doubt(doubt) {
      const who = `doubt about the ${doubt.element}${doubt.person === undefined ? "" : ` of «${doubt.person}»`}`;
      const personLine = doubt.person === undefined ? undefined : memberLines.get(doubt.person);
      const placeLine = doubt.place === undefined ? undefined : placeLines.get(doubt.place);
      if (doubt.box !== undefined) {
        return word(doubt.box, personLine ?? placeLine ?? null, doubt.read, who);
      }
      if (doubt.person !== undefined && doubt.element !== "place") {
        return nameWords.get(`${doubt.person}:${doubt.element}`) ?? personLine?.id ?? null;
      }
      if (doubt.place !== undefined) return placeSegments.get(doubt.place) ?? null;
      return personLine?.id ?? null;
    },
    finish() {
      const setOrd = db.prepare("update segment set ord = ? where id = ?");
      const byParent = new Map<number, Word[]>();
      for (const w of words.values())
        byParent.set(w.parent, [...(byParent.get(w.parent) ?? []), w]);
      for (const siblings of byParent.values()) {
        siblings
          .toSorted((a, b) => a.frame.x0 - b.frame.x0 || a.frame.y0 - b.frame.y0 || a.id - b.id)
          .forEach((w, i) => setOrd.run(i + 1, w.id));
      }
    },
  };
}

/** A line of the markup of a scan as a reading names it: its segment id and pixels on the scan. */
export interface MarkupLine extends PixelRect {
  readonly id: number;
  readonly ord: number;
}

/**
 * The lines of the latest model layout of a scan, in reading order, with their frames in pixels;
 * empty when the scan has no model layout.
 */
export function modelLines(db: DatabaseSync, scan: string): MarkupLine[] {
  const known = selectRows(
    db,
    z.object({ id: z.number(), width: z.number(), height: z.number() }),
    "select id, width, height from scan where name = ?",
    [scan],
  )[0];
  if (known === undefined) throw new Error(`unknown scan «${scan}»`);
  return selectRows(
    db,
    z.object({
      id: z.number(),
      ord: z.number(),
      x0: z.number(),
      y0: z.number(),
      x1: z.number(),
      y1: z.number(),
    }),
    // The segmenter gives lines without a parent, so `ord` is the reading order of the page.
    `select s.id, s.ord, s.x0, s.y0, s.x1, s.y1 from segment s
      where s.kind = 'line' and s.polygon is not null and s.layout_id =
            (select id from layout where scan_id = ? and origin = 'model' order by version desc limit 1)
      order by s.ord, s.id`,
    [known.id],
  ).map((row) => ({
    id: row.id,
    ord: row.ord,
    ...framePixels(row, known.width, known.height),
  }));
}
