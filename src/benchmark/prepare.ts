// An empty case made from the reference, for a run of any reading: the same scans and raw files,
// the model's markup of every scan (the same polygons, so a reading names its lines as in the
// reference), the sources and repositories with their ids in Predok. Nothing that was read: no
// run, person, event, tie, doubt, verification, correction or reading markup.
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { inTransaction, selectRows } from "../indexing/db.ts";
import { savePulled } from "../indexing/pull.ts";
import { addScans } from "../indexing/scans.ts";
import type { RawStore } from "../workspace/store.ts";

export interface PrepareInput {
  readonly reference: DatabaseSync;
  readonly referenceRaw: RawStore;
  /** A new, empty bank (current schema). */
  readonly target: DatabaseSync;
  readonly targetRaw: RawStore;
}

export interface PrepareResult {
  readonly scans: number;
  readonly rawFiles: number;
  readonly layouts: number;
  readonly segments: number;
  readonly sources: number;
  readonly repositories: number;
}

const scanRow = z.object({
  id: z.number(),
  name: z.string(),
  url: z.string(),
  width: z.number(),
  height: z.number(),
  md5: z.string().nullable(),
  source_id: z.number().nullable(),
});
const layoutRow = z.object({
  id: z.number(),
  scan_id: z.number(),
  version: z.number(),
  tool: z.string().nullable(),
  created_at: z.string(),
});
const segmentRow = z.object({
  id: z.number(),
  layout_id: z.number(),
  kind: z.string(),
  parent_id: z.number().nullable(),
  ord: z.number(),
  polygon: z.string().nullable(),
  x0: z.number().nullable(),
  y0: z.number().nullable(),
  x1: z.number().nullable(),
  y1: z.number().nullable(),
});
const repositoryRow = z.object({
  id: z.int(),
  type: z.string(),
  name: z.string(),
  abbr: z.string().nullable(),
  url: z.string().nullable(),
});
const sourceRow = z.object({
  id: z.int(),
  repo: z.int().nullable(),
  type: z.string(),
  period_from: z.string().nullable(),
  period_to: z.string().nullable(),
  title: z.string(),
  callno: z.string().nullable(),
  url: z.string().nullable(),
});
const mapRow = z.object({ kind: z.string(), local_id: z.number(), ddb_id: z.number() });
const count = z.object({ n: z.number() });

/** Writes the empty case into `target`; refuses a target that already has scans or runs. */
export function prepareCase(input: PrepareInput): PrepareResult {
  const { reference, target } = input;
  const used = selectRows(
    target,
    count,
    "select (select count(*) from scan) + (select count(*) from run) as n",
  )[0]?.n;
  if (used !== 0) throw new Error("the target bank is not empty");

  const repositories = selectRows(
    reference,
    repositoryRow,
    "select id, type, name, abbr, url from repository order by id",
  );
  const sources = selectRows(
    reference,
    sourceRow,
    "select id, repo_id as repo, type, period_from, period_to, title, callno, url from source order by id",
  );
  const scans = selectRows(
    reference,
    scanRow,
    "select id, name, url, width, height, md5, source_id from scan order by id",
  );
  const layouts = selectRows(
    reference,
    layoutRow,
    "select id, scan_id, version, tool, created_at from layout where origin = 'model' order by id",
  );
  const segments = selectRows(
    reference,
    segmentRow,
    `select s.id, s.layout_id, s.kind, s.parent_id, s.ord, s.polygon, s.x0, s.y0, s.x1, s.y1
       from segment s join layout l on l.id = s.layout_id where l.origin = 'model' order by s.id`,
  );
  const maps = selectRows(
    reference,
    mapRow,
    "select kind, local_id, ddb_id from ddb_map where kind in ('source', 'repository') order by kind, local_id",
  );

  savePulled(target, { repositories, sources });
  addScans(
    target,
    scans.map((s) => ({
      name: s.name,
      url: s.url,
      width: s.width,
      height: s.height,
      ...(s.md5 === null ? {} : { md5: s.md5 }),
    })),
  );
  inTransaction(target, () => {
    const scanIds = new Map<number, number>();
    for (const s of scans) {
      const id = selectRows(
        target,
        z.object({ id: z.number() }),
        "select id from scan where name = ?",
        [s.name],
      )[0]?.id;
      if (id === undefined) throw new Error(`scan ${s.name} was not written`);
      scanIds.set(s.id, id);
      if (s.source_id !== null)
        target.prepare("update scan set source_id = ? where id = ?").run(s.source_id, id);
    }
    const layoutIds = new Map<number, number>();
    const insertLayout = target.prepare(
      "insert into layout (scan_id, version, origin, tool, created_at) values (?, ?, 'model', ?, ?)",
    );
    for (const l of layouts) {
      const scanId = scanIds.get(l.scan_id);
      if (scanId === undefined) throw new Error(`layout ${String(l.id)}: unknown scan`);
      layoutIds.set(
        l.id,
        Number(insertLayout.run(scanId, l.version, l.tool, l.created_at).lastInsertRowid),
      );
    }
    const segmentIds = new Map<number, number>();
    const insertSegment = target.prepare(
      `insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text, run_id)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, null, null)`,
    );
    for (const s of segments) {
      const layoutId = layoutIds.get(s.layout_id);
      const parent = s.parent_id === null ? null : segmentIds.get(s.parent_id);
      if (layoutId === undefined || parent === undefined)
        throw new Error(`segment ${String(s.id)}: its layout or parent was not written`);
      segmentIds.set(
        s.id,
        Number(
          insertSegment.run(layoutId, s.kind, parent, s.ord, s.polygon, s.x0, s.y0, s.x1, s.y1)
            .lastInsertRowid,
        ),
      );
    }
    const insertMap = target.prepare(
      "insert into ddb_map (kind, local_id, ddb_id) values (?, ?, ?)",
    );
    for (const m of maps) insertMap.run(m.kind, m.local_id, m.ddb_id);
  });

  let rawFiles = 0;
  for (const name of input.referenceRaw.list()) {
    if (input.targetRaw.has(name)) continue;
    input.targetRaw.write(name, input.referenceRaw.read(name));
    rawFiles += 1;
  }
  return {
    scans: scans.length,
    rawFiles,
    layouts: layouts.length,
    segments: segments.length,
    sources: sources.length,
    repositories: repositories.length,
  };
}
