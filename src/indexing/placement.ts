// Where on the scan each entity of a reading is: `ingest` asks a placer for the segment of every
// entity it writes. Two placers: the reading without markup (its rectangles and lines become
// segments as they did before the markup of a model, `ReadingMarkup`), and the reading with
// markup (`reading-segments.ts`: records of lines, copies of the model's lines, words).
import type { DatabaseSync } from "node:sqlite";
import type { Box, Reading } from "./reading.ts";
import { ReadingMarkup, type RectHandle } from "./reading-markup.ts";

export type ReadingLine = Reading["lines"][number];
export type ReadingPlace = Reading["places"][number];
export type ReadingDoubt = Reading["doubts"][number];
type Household = Reading["households"][number];
type EventRecord = Reading["events"][number];
export type ReadingMember = Household["members"][number] | EventRecord["members"][number];
export type ReadingTie = Household["ties"][number];

/** What a placer needs of a household or a record of a register. */
export interface PlacedGroup {
  readonly kind: "household" | "event";
  readonly key: string;
  readonly box: Box | undefined;
  readonly line: string | undefined;
  readonly lines: readonly string[] | undefined;
  /** The group continues a household of an earlier scan: it makes no event here. */
  readonly continues: boolean;
}

export type NamePartKind = "given" | "patronymic" | "surname";

/** The segments of one person of a group. */
export interface MemberPlacer {
  person(): number | null;
  attribute(box: Box | undefined): number | null;
  namePart(kind: NamePartKind, box: Box | undefined): number | null;
}

/** The segments of one household or record of a register. */
export interface GroupPlacer {
  member(member: ReadingMember): MemberPlacer;
  event(): number | null;
  eventAttribute(box: Box | undefined): number | null;
  tie(tie: ReadingTie): number | null;
}

/** The segments of one reading of a scan, asked in the order `ingest` writes the entities. */
export interface Placer {
  scanAttribute(box: Box | undefined): number | null;
  line(line: ReadingLine): void;
  place(place: ReadingPlace): number | null;
  group(group: PlacedGroup): GroupPlacer;
  doubt(doubt: ReadingDoubt): number | null;
  /** Called once, after every entity is written. */
  finish(): void;
}

/** Does the reading use the markup: a line of a layout or a household or record with lines? */
export function readsMarkup(reading: Reading): boolean {
  return (
    reading.lines.some((line) => line.segment !== undefined) ||
    reading.households.some((household) => household.lines !== undefined) ||
    reading.events.some((event) => event.lines !== undefined)
  );
}

/**
 * The placer of a reading without markup: every rectangle and line of the reading is a segment of
 * a layout of its origin, of the kind the entities pointing at it give it (contract bank-v19,
 * sections 4 and 5). The calls are those `ingest` made before the markup of a model, in the same
 * order, so the bank gets the same segments with the same ids.
 */
export function legacyPlacer(db: DatabaseSync, scanId: number, runId: number): Placer {
  const markup = new ReadingMarkup(db, scanId, runId);
  const rect = (box: Box | undefined): RectHandle | null => markup.rect(box);
  const lineOf = (key: string | undefined): string | null => markup.lineKey(key);
  const personBoxes = new Map<string, RectHandle | null>();
  return {
    scanAttribute: (box) => markup.segment("attribute", rect(box), null),
    line(line) {
      if (line.segment !== undefined) throw new Error("unreachable: a line of the markup");
      if (line.text === undefined) {
        throw new Error(
          `line «${line.key}» has no text: only a line of the markup (\`segment\`) may have none`,
        );
      }
      markup.line(line.key, line.text, rect(line.box));
    },
    place: (place) => markup.segment("place", rect(place.box), lineOf(place.line)),
    group(group) {
      const groupBox = rect(group.box);
      const groupLine = lineOf(group.line);
      return {
        member(member) {
          const memberBox = rect(member.box) ?? groupBox;
          const memberLine = lineOf(member.line) ?? groupLine;
          personBoxes.set(member.key, memberBox);
          return {
            person: () => markup.segment("person", memberBox, memberLine),
            attribute: (box) => markup.segment("attribute", rect(box) ?? memberBox, null),
            namePart: (_kind, box) =>
              markup.segment("name_mention", rect(box) ?? memberBox, memberLine),
          };
        },
        event: () => markup.segment("event", groupBox, groupLine),
        eventAttribute: (box) => markup.segment("attribute", rect(box) ?? groupBox, null),
        tie: (tie) =>
          markup.segment("tie", rect(tie.box) ?? groupBox, lineOf(tie.line) ?? groupLine),
      };
    },
    doubt: (doubt) =>
      markup.segment(
        "doubt",
        rect(doubt.box) ??
          (doubt.person === undefined ? null : (personBoxes.get(doubt.person) ?? null)),
        null,
      ),
    finish: () => {
      markup.finish();
    },
  };
}
