// One file of the compact notation into a run: the counters, the household, the place and the
// section continue from what the run has written (`cont -`, `place -`, `section -`).
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { compactIntoRun, runTail } from "../../src/indexing/compact-run.ts";
import { compactToReading } from "../../src/indexing/compact.ts";
import { openCaseDb, selectRows } from "../../src/indexing/db.ts";
import { startRun } from "../../src/indexing/run.ts";

function bank() {
  const db = openCaseDb(":memory:");
  for (const name of ["s1", "s2", "s3"]) {
    db.prepare("insert into scan (name, url, width, height) values (?, 'u', 2000, 2000)").run(name);
  }
  const run = startRun(db, { startedAt: "2026-12-03T10:00:00Z", model: "m" });
  return { db, run };
}

const S1 = `scan s1
year 1912
place Тестове settlement
cols L 100 900
page L
section Крестьяне
1000;H;m;Иванъ;Петровъ;Сидоренко;44;1
1100;W;f;Марія;;;40;1
1200;H;m;Петръ;Ивановъ;Мельникъ;30
1300;W;f;Анна;;;25
printed 2 2
`;

const S2 = `scan s2
year 1912
place -
section -
cols L 100 900
page L
cont - 
300;S;m;Ѳеодоръ;;;3
400;H;m;Яковъ;;Коваль;50
printed 4 2
`;

describe("compactIntoRun", () => {
  it("continues the household, the place, the section and the counters of the scan before", () => {
    const { db, run } = bank();
    expect(runTail(db, run)).toBeUndefined();
    compactIntoRun(db, run, S1);
    expect(runTail(db, run)).toEqual({
      scan: "s1",
      household: "h2",
      spouse: true,
      place: { name: "Тестове", type: "settlement" },
      section: "Крестьяне",
    });
    const { summary } = compactIntoRun(db, run, S2);
    expect(summary.counters).toEqual({ m: 4, f: 2 });
    // The son is a child of the head of h2 on s1 and of his wife.
    const ties = selectRows(
      db,
      z.object({ child: z.string(), parent: z.string() }),
      `select c.given as child, p.given as parent from tie t
         join person c on c.id = t.person_id join person p on p.id = t.other_id
        where t.type = 'child' order by p.id`,
    );
    expect(ties).toEqual([
      { child: "Ѳеодоръ", parent: "Петръ" },
      { child: "Ѳеодоръ", parent: "Анна" },
    ]);
    const households = selectRows(
      db,
      z.object({ head: z.string(), place: z.string(), status: z.string() }),
      `select p.given as head, pl.name as place, a.value as status from event e
         join person p on p.id = e.main_person_id join place pl on pl.id = e.place_id
         join attribute a on a.event_id = e.id and a.type = 'status' order by e.id`,
    );
    expect(households).toEqual([
      { head: "Иванъ", place: "Тестове", status: "Крестьяне" },
      { head: "Петръ", place: "Тестове", status: "Крестьяне" },
      { head: "Яковъ", place: "Тестове", status: "Крестьяне" },
    ]);
  });

  it("refuses `cont -` and `place -` with nothing before them, and leaves `section -` empty", () => {
    const start = { m: 0, f: 0 };
    expect(() => compactToReading(S2, { start })).toThrow(/line 3: «place -»/);
    expect(() => compactToReading(S2.replace("place -\n", ""), { start })).toThrow(
      /line 6: «cont -»/,
    );
    const { reading } = compactToReading(
      "scan s2\nyear 1912\nsection -\ncols L 100 900\npage L\n400;H;m;Яковъ;;Коваль;50\n",
      { start },
    );
    expect(reading.households[0]?.attributes).toEqual([
      { type: "note", value: "Номер двору виведено: біля двору не надруковано" },
    ]);
  });

  it("takes the spouse of the continued head from the bank even without `spouse`", () => {
    const { reading } = compactToReading(
      "scan s2\nyear 1912\ncols L 100 900\npage L\ncont -\n300;D;f;Ольга;;;2\n",
      {
        start: { m: 0, f: 0 },
        previous: { scan: "s1", household: "h4", spouse: true },
      },
    );
    expect(reading.households[0]?.continues).toEqual({ scan: "s1", household: "h4" });
    expect(reading.households[0]?.ties).toEqual([
      { person: "p0", other: "@head", type: "child" },
      { person: "p0", other: "@spouse", type: "child" },
    ]);
  });
});
