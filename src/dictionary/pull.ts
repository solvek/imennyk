// Pulling a dictionary snapshot from Predok (docs/changes/contracts/dictionary-snapshot.md,
// section 1): the tool `dictionary` gives a short signed link; the file is fetched with a plain GET,
// its size and sha256 are checked, and only then it is kept with the index. A pair pulled today
// (by the day of Kyiv) is not asked for again, and a version already kept is not fetched again.
import { createHash } from "node:crypto";
import { z } from "zod";
import { parseSnapshot, type DictionaryKind } from "./snapshot.ts";
import { pairKey, pullIndex, snapshotFile, type PullEntry, type SnapshotStore } from "./store.ts";

/** What pulling needs of the Predok client. */
export interface DictionaryTool {
  callTool<T>(
    name: string,
    args: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<{ readonly data: T; readonly text: readonly string[] }>;
}

export type Download = (url: string) => Promise<Uint8Array>;

export interface PullInput {
  readonly place: string;
  readonly kind: DictionaryKind;
  readonly tool: DictionaryTool;
  readonly download: Download;
  readonly store: SnapshotStore;
  readonly now: Date;
  /** Ask Predok even when the pair was pulled today. */
  readonly force?: boolean;
}

/** `today`: pulled earlier today, Predok not asked; `kept`: the same version was already here. */
export type PullStatus = "fetched" | "kept" | "today";

export interface PullResult {
  readonly status: PullStatus;
  readonly entry: PullEntry;
}

/** A snapshot that does not match what Predok said about it. */
export class SnapshotMismatch extends Error {
  override readonly name = "SnapshotMismatch";
}

export const DictionaryLink = z.object({
  dictionary: z.looseObject({
    kind: z.string(),
    place: z.string(),
    version: z.string().regex(/^[0-9A-Za-z]+$/u),
    created_at: z.string(),
    count: z.number().int().nonnegative(),
    size: z.number().int().nonnegative(),
    sha256: z
      .string()
      .transform((value) => value.toLowerCase())
      .pipe(z.string().regex(/^[0-9a-f]{64}$/u)),
    url: z.url(),
    expires_at: z.string().optional(),
  }),
});

const KYIV_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Kyiv",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The day of Kyiv of `moment`, `YYYY-MM-DD` (Predok counts its daily limit by it). */
export function kyivDay(moment: Date): string {
  return KYIV_DAY.format(moment);
}

export async function pullSnapshot(input: PullInput): Promise<PullResult> {
  const { store, place, kind } = input;
  const key = pairKey(place, kind);
  const today = kyivDay(input.now);
  const before = pullIndex(store).pulls[key];
  if (input.force !== true && before?.pulled_on === today && store.has(before.file)) {
    return { status: "today", entry: before };
  }

  const { data } = await input.tool.callTool("dictionary", { place, kind }, DictionaryLink);
  const link = data.dictionary;
  if (link.kind !== kind || link.place.toUpperCase() !== place) {
    throw new SnapshotMismatch(
      `Predok gave the snapshot ${link.place} ${link.kind} instead of ${place} ${kind}`,
    );
  }
  const file = snapshotFile(place, kind, link.version);
  let status: PullStatus = "kept";
  if (!store.has(file)) {
    const bytes = await input.download(link.url);
    if (bytes.byteLength !== link.size) {
      throw new SnapshotMismatch(
        `the snapshot is ${String(bytes.byteLength)} bytes instead of ${String(link.size)}: the file is not saved`,
      );
    }
    const sum = createHash("sha256").update(bytes).digest("hex");
    if (sum !== link.sha256) {
      throw new SnapshotMismatch(
        "the checksum of the snapshot does not match: the file is not saved",
      );
    }
    const snapshot = parseSnapshot(bytes);
    if (snapshot.kind !== kind || snapshot.place !== place || snapshot.version !== link.version) {
      throw new SnapshotMismatch(
        "the header of the snapshot does not match the request: the file is not saved",
      );
    }
    store.write(file, bytes);
    status = "fetched";
  }
  const entry: PullEntry = {
    place,
    kind,
    version: link.version,
    created_at: link.created_at,
    count: link.count,
    size: link.size,
    sha256: link.sha256,
    file,
    pulled_on: today,
  };
  // Read again: another pair may have been written meanwhile by this same command.
  const index = pullIndex(store);
  store.writeIndex({ version: 1, pulls: { ...index.pulls, [key]: entry } });
  return { status, entry };
}
