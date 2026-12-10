import { describe, expect, it } from "vitest";
import { z } from "zod";
import { selectRows } from "../../src/indexing/db.ts";
import { referenceBank } from "./fixtures.ts";

const n = z.object({ n: z.number() });

describe("benchmark fixtures", () => {
  it("builds a reference with markup, the twins' parents written once", () => {
    const db = referenceBank();
    const count = (sql: string): number => selectRows(db, n, sql)[0]?.n ?? -1;
    expect(count("select count(*) as n from scan")).toBe(2);
    expect(count("select count(*) as n from event")).toBe(4);
    expect(count("select count(*) as n from person")).toBe(5 + 3 + 1 + 3);
    expect(count("select count(*) as n from tie where type = 'child'")).toBe(6);
    expect(count("select count(*) as n from layout where origin = 'reading'")).toBe(2);
    expect(count("select count(*) as n from event where segment_id is null")).toBe(0);
  });
});
