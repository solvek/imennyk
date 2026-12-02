// The case (source) of a scan when the reading does not name it (Z2-04): the only case of the
// bank is taken, several or none leave the scan without one and say so.
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";

function bank(sources: number): { db: DatabaseSync; run: number } {
  const db = openCaseDb(":memory:");
  db.prepare("insert into scan (name, url, width, height) values ('0007', 'u', 1000, 800)").run();
  for (let i = 1; i <= sources; i++) {
    db.prepare("insert into source (type, title, callno) values ('register', ?, ?)").run(
      `Метрична книга ${String(i)}`,
      `1/2/${String(i)}`,
    );
  }
  const run = Number(
    db.prepare("insert into run (started_at, model) values ('2026-12-02T09:00:00Z', 'm')").run()
      .lastInsertRowid,
  );
  return { db, run };
}

const reading = (source?: number) => ({
  scan: "0007",
  year: 1885,
  ...(source === undefined ? {} : { source }),
  events: [
    {
      key: "e1",
      type: "birth",
      members: [{ key: "k", main: true, gender: "male", given: "Іванъ" }],
    },
  ],
});

function bound(db: DatabaseSync): { scan: number | null; events: (number | null)[] } {
  const scan = selectRows(
    db,
    z.object({ source_id: z.number().nullable() }),
    "select source_id from scan where name = '0007'",
  )[0];
  const events = selectRows(
    db,
    z.object({ source_id: z.number().nullable() }),
    "select source_id from event order by id",
  );
  return { scan: scan?.source_id ?? null, events: events.map((e) => e.source_id) };
}

describe("the case of a scan when the reading does not name it", () => {
  it("takes the only case of the bank and says so", () => {
    const { db, run } = bank(1);
    const result = ingestReading(db, run, reading());
    expect(bound(db)).toEqual({ scan: 1, events: [1] });
    expect(result.source).toBe(1);
    expect(result.sourceFrom).toBe("only");
    expect(result.warnings).toEqual([]);
  });

  it("leaves the scan without a case among several and warns", () => {
    const { db, run } = bank(2);
    const result = ingestReading(db, run, reading());
    expect(bound(db)).toEqual({ scan: null, events: [null] });
    expect(result.source).toBeNull();
    expect(result.sourceFrom).toBe("none");
    expect(result.warnings).toEqual([
      "scan «0007» is not bound to a case: the bank has 2 cases and the reading names none; give the reading `source`",
    ]);
  });

  it("warns when the bank has no case at all", () => {
    const { db, run } = bank(0);
    const result = ingestReading(db, run, reading());
    expect(bound(db)).toEqual({ scan: null, events: [null] });
    expect(result.warnings).toEqual([
      "scan «0007» is not bound to a case: the bank has none; add it with `indexing source` or `indexing source-add` and give the reading `source`",
    ]);
  });

  it("keeps the case the reading names", () => {
    const { db, run } = bank(2);
    const result = ingestReading(db, run, reading(2));
    expect(bound(db)).toEqual({ scan: 2, events: [2] });
    expect(result.sourceFrom).toBe("reading");
    expect(result.warnings).toEqual([]);
  });

  it("keeps the case the scan already has", () => {
    const { db, run } = bank(2);
    ingestReading(db, run, reading(2));
    const result = ingestReading(db, run, { ...reading(), events: [] });
    expect(bound(db).scan).toBe(2);
    expect(result.source).toBe(2);
    expect(result.sourceFrom).toBe("scan");
    expect(result.warnings).toEqual([]);
  });
});
