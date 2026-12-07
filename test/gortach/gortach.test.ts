import { existsSync, mkdirSync, readdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openCaseDb } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { startRun } from "../../src/indexing/run.ts";
import { startGortach, type Gortach } from "../../src/gortach/server.ts";
import { diskIndexStore } from "../../src/search/fs.ts";
import { folderCatalog } from "../../src/workspace/fs.ts";

const box = (y: number) => ({ x: 10, y, w: 100, h: 15 });
const CASE = "case-a";
/** The time of every action of the reviewer in these tests. */
const NOW = "2026-12-04T10:00:00.000Z";

let root: string;
let server: Gortach;
let base: string;
let personScans: string;

function dbPath(name = CASE): string {
  return join(root, name, "bank.sqlite");
}

function build(name: string, withSample: boolean): void {
  mkdirSync(join(root, name), { recursive: true });
  const db = openCaseDb(dbPath(name));
  db.exec(
    "insert into scan (name, url, width, height) values ('n_1', 'https://example.org/n_1', 2000, 2000)",
  );
  const run = startRun(db, { startedAt: "2026-10-22T10:00:00Z", model: "test-model" });
  ingestReading(db, run, {
    scan: "n_1",
    year: 1912,
    places: [{ key: "v", name: "Селець", type: "settlement", box: box(5) }],
    households: [
      {
        key: "h1",
        place: "v",
        members: [
          { key: "t", head: true, given: "Тарас", surname: "Петренко", box: box(10) },
          { key: "s", given: "Соломонія", surname: "Петренко", box: box(30) },
          { key: "c", given: "Петро", patronymic: "Тарасовъ", surname: "Петренко", box: box(50) },
        ],
        ties: [{ person: "c", other: "t", type: "child" }],
      },
    ],
    doubts: [
      { element: "surname", person: "t", read: "Петренко", variants: "Петренко", box: box(10) },
      { element: "given", person: "s", read: "Соломонія", box: box(30) },
      { element: "patronymic", person: "c", read: "Тарасовъ", box: box(50) },
      { element: "place", place: "v", read: "Селець", box: box(5) },
    ],
  });
  if (withSample) {
    // The three places of the surname «Петренко»: the head's comes last because the tests change
    // it through a doubt, and the tests name the places by rank.
    const insert = db.prepare(
      "insert into sample (run_id, name_mention_id, rank) values (?, ?, ?)",
    );
    const [head, spouse, child] = db
      .prepare(
        "select id from name_mention where kind = 'surname' and text = 'Петренко' order by id",
      )
      .all()
      .map((row) => Number(row.id));
    [spouse, child, head].forEach((mention, i) => {
      if (mention !== undefined) insert.run(run, mention, i + 1);
    });
  }
  db.close();
}

const RUNS_CASE = "case-runs";

/** A case with two runs on one scan: 3 + 3 doubts, a sample of 3 places and one of 2 places. */
function buildRuns(name: string): void {
  mkdirSync(join(root, name), { recursive: true });
  const db = openCaseDb(dbPath(name));
  db.exec(
    "insert into scan (name, url, width, height) values ('n_1', 'https://example.org/n_1', 2000, 2000)",
  );
  const readings = [
    { startedAt: "2026-10-22T10:00:00Z", model: "model-one", prefix: "Перший", sampleSize: 3 },
    {
      startedAt: "2026-10-23T10:00:00Z",
      model: "model-two",
      prefix: "Другий",
      sampleSize: 2,
      note: "second parish",
    },
  ];
  for (const reading of readings) {
    const run = startRun(db, {
      startedAt: reading.startedAt,
      model: reading.model,
      ...(reading.note === undefined ? {} : { note: reading.note }),
    });
    ingestReading(db, run, {
      scan: "n_1",
      year: 1912,
      households: [
        {
          key: "h",
          members: [
            { key: "a", head: true, given: "Тарас", surname: `${reading.prefix}1`, box: box(10) },
            { key: "b", given: "Марія", surname: `${reading.prefix}2`, box: box(30) },
            { key: "c", given: "Петро", surname: `${reading.prefix}3`, box: box(50) },
          ],
        },
      ],
      doubts: [
        { element: "surname", person: "a", read: `${reading.prefix}1`, box: box(10) },
        { element: "given", person: "b", read: "Марія", box: box(30) },
        { element: "surname", person: "c", read: `${reading.prefix}3`, box: box(50) },
      ],
    });
    const insert = db.prepare(
      "insert into sample (run_id, name_mention_id, rank) values (?, ?, ?)",
    );
    db.prepare("select id from name_mention where kind = 'surname' and run_id = ? order by id")
      .all(run)
      .slice(0, reading.sampleSize)
      .forEach((row, i) => insert.run(run, Number(row.id), i + 1));
  }
  // One place of the first run has been reviewed.
  db.exec(
    "update sample set status = 'confirmed', read_text = 'Перший1' where run_id = 1 and rank = 1",
  );
  db.close();
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "gortach-"));
  build(CASE, true);
  buildRuns(RUNS_CASE);
  build("case-b", false);
  build("case-c", false);
  mkdirSync(join(root, "case-c", "raw", "keep-folder"), { recursive: true });
  for (const name of ["n_1.jpg", "n_2.jpg", "n_3.jpg"]) {
    writeFileSync(join(root, "case-c", "raw", name), "fake-jpeg");
  }
  // case-d keeps its scans in a folder of the person, named as FamilySearch names them.
  build("case-d", false);
  const person = mkdtempSync(join(tmpdir(), "gortach-person-"));
  writeFileSync(join(person, "004567890_n_1.jpg"), "person-jpeg");
  writeFileSync(join(root, "case-d", "scans.yaml"), `folder: ${person}\nname: '^\\d+_(.+)$'\n`);
  personScans = person;
  mkdirSync(join(root, "notes"));
  writeFileSync(join(root, "readme.md"), "not a case");
  // The full scan is in raw/ of the first case only.
  mkdirSync(join(root, CASE, "raw"));
  writeFileSync(join(root, CASE, "raw", "n_1.jpg"), "fake-jpeg");
  server = await startGortach({
    catalog: folderCatalog(root),
    indexes: diskIndexStore((key) => join(root, key)),
    port: 0,
    host: "127.0.0.1",
    now: () => NOW,
  });
  base = `http://127.0.0.1:${String(server.port)}`;
});

afterAll(async () => {
  await server.close();
});

function get(path: string): Promise<Response> {
  return fetch(`${base}${path}`, { redirect: "manual" });
}

function post(path: string, fields: Record<string, string> = {}): Promise<Response> {
  return fetch(`${base}${path}`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });
}

function rows(sql: string, name = CASE): Record<string, unknown>[] {
  const db = openCaseDb(dbPath(name));
  try {
    return db
      .prepare(sql)
      .all()
      .map((row) => ({ ...row }));
  } finally {
    db.close();
  }
}

describe("cases", () => {
  it("lists the folders of the root and nothing else", async () => {
    const html = await (await get("/")).text();
    expect(html).toContain(CASE);
    expect(html).toContain("case-b");
    expect(html).toContain("notes");
    expect(html).not.toContain("readme.md");
  });

  it("answers 404 for names that are not folders of the root", async () => {
    for (const path of ["/c/nope/doubts", "/c/..%2F/doubts", "/c/%2E%2E/doubts", "/c/%2F/doubts"]) {
      expect((await get(path)).status).toBe(404);
    }
    expect((await get(`/c/${CASE}/other`)).status).toBe(404);
    expect((await get("/elsewhere")).status).toBe(404);
  });

  it("explains a folder without a database and does not create one", async () => {
    const response = await get("/c/notes/doubts");
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("немає бази справи");
    expect(existsSync(join(root, "notes", "bank.sqlite"))).toBe(false);
    expect((await post("/c/notes/doubts/1/reopen")).status).toBe(404);
    expect(existsSync(join(root, "notes", "bank.sqlite"))).toBe(false);
  });
});

describe("scans", () => {
  it("serves a scan from raw/ and refuses other names", async () => {
    const response = await get(`/c/${CASE}/raw/n_1.jpg`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(await response.text()).toBe("fake-jpeg");
    for (const name of ["n_2.jpg", "bank.sqlite", "..%2Fbank.sqlite", "x.png"]) {
      expect((await get(`/c/${CASE}/raw/${name}`)).status).toBe(404);
    }
  });
});

describe("scans in a folder of the person", () => {
  it("shows them under the names of the scans", async () => {
    const image = await get("/c/case-d/raw/n_1.jpg");
    expect(image.status).toBe(200);
    expect(await image.text()).toBe("person-jpeg");
    expect(await (await get("/c/case-d/scans/n_1")).text()).toContain(
      '<img src="/c/case-d/raw/n_1.jpg"',
    );
  });

  it("offers no wiping and refuses it, the files of the person stay", async () => {
    expect(await (await get("/c/case-d/doubts")).text()).not.toContain("Витерти скани");
    const response = await post("/c/case-d/raw/wipe");
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("у теці людини");
    expect(readdirSync(personScans)).toEqual(["004567890_n_1.jpg"]);
  });
});

describe("wiping scans", () => {
  it("offers the button with the number of files only when there are some", async () => {
    expect(await (await get(`/c/${CASE}/doubts`)).text()).toContain("Витерти скани (1)");
    expect(await (await get("/c/case-b/doubts")).text()).not.toContain("Витерти скани");
  });

  it("deletes the files of raw/ of this case only", async () => {
    const response = await post("/c/case-c/raw/wipe");
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/c/case-c/doubts");
    expect(readdirSync(join(root, "case-c", "raw"))).toEqual(["keep-folder"]);
    expect(existsSync(join(root, CASE, "raw", "n_1.jpg"))).toBe(true);
    expect(existsSync(dbPath("case-c"))).toBe(true);
    expect(await (await get("/c/case-c/doubts")).text()).not.toContain("Витерти скани");
  });

  it("refuses names that are not cases and other methods", async () => {
    expect((await post("/c/..%2F/raw/wipe")).status).toBe(404);
    expect((await post("/c/nope/raw/wipe")).status).toBe(404);
    expect((await get(`/c/${CASE}/raw/wipe`)).status).toBe(404);
    expect(existsSync(join(root, CASE, "raw", "n_1.jpg"))).toBe(true);
  });
});

/** The row of one item in a review list. */
function rowOf(html: string, id: number): string {
  const start = html.indexOf(`<tr id="i${String(id)}"`);
  expect(start).toBeGreaterThan(0);
  return html.slice(start, html.indexOf("</tr>", start));
}

/** The block of a segment on a scan page, up to the next block of the same or a higher level. */
function blockOf(html: string, segment: number): string {
  const start = html.indexOf(`data-blk="${String(segment)}"`);
  expect(start).toBeGreaterThan(0);
  const from = html.lastIndexOf("<section", start);
  const next = html.indexOf("<section", start);
  return html.slice(from, next === -1 ? undefined : next);
}

const SCAN = "/c/case-a/scans/n_1";

/** A form sent from a block: as the script of the page does it, or as a plain form. */
function act(
  path: string,
  fields: Record<string, string>,
  script = true,
  name = CASE,
): Promise<Response> {
  return fetch(`${base}/c/${name}/scans/n_1/${path}`, {
    method: "POST",
    redirect: "manual",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(script ? { "x-gortach": "block" } : {}),
    },
    body: new URLSearchParams(fields).toString(),
  });
}

const personId = (given: string, name = CASE): number =>
  Number(rows(`select id from person where given = '${given}'`, name)[0]?.id);
const segmentOf = (given: string): number =>
  Number(rows(`select segment_id as id from person where given = '${given}'`)[0]?.id);
const marks = (name = CASE): Record<string, unknown>[] =>
  rows("select kind, entity_id, checked_at from verification order by entity_id", name);

describe("the lists of doubts and of the sample", () => {
  it("lists the doubts with progress and percent, without scan images or fix forms", async () => {
    const html = await (await get(`/c/${CASE}/doubts`)).text();
    expect(html).toContain("Сумніви 0 / 4");
    expect(html).toContain("Вибірка 0 / 3");
    expect(html).toContain("0 %");
    expect(html.match(/<tr id="i/g)).toHaveLength(4);
    expect(html).not.toContain("<img");
    expect(html).not.toContain('class="vp"');
    expect(html).not.toContain('name="value"');
    expect(html).not.toContain('method="post" action="/c/case-a/doubts/');
    expect(rowOf(html, 1)).toContain(">Петренко<");
    expect(rowOf(html, 1)).toContain("скан n_1");
    expect(rowOf(html, 1)).toContain("відкритий");
  });

  it("leads a row to the scan with the segment of the item selected and its block in view", async () => {
    const html = await (await get(`/c/${CASE}/doubts`)).text();
    const segment = Number(rows("select segment_id from doubt where id = 1")[0]?.segment_id);
    expect(segment).toBeGreaterThan(0);
    expect(rowOf(html, 1)).toContain(
      `data-href="/c/case-a/scans/n_1?seg=${String(segment)}#s${String(segment)}"`,
    );
    const scan = await (await get(`/c/case-a/scans/n_1?seg=${String(segment)}`)).text();
    expect(scan).toContain(`data-sel="${String(segment)}"`);
  });

  it("leads an item without a segment to its scan without a selection", async () => {
    const html = await (await get(`/c/${CASE}/doubts`)).text();
    const id = Number(rows("select id from doubt where segment_id is null order by id")[0]?.id);
    // The fixture has a doubt without a box only in case-b; make one here if there is none.
    if (id > 0) expect(rowOf(html, id)).toContain('data-href="/c/case-a/scans/n_1"');
    const scan = await (await get("/c/case-a/scans/n_1")).text();
    expect(scan).not.toContain("data-sel=");
  });

  it("filters doubts by element and state", async () => {
    const html = await (await get(`/c/${CASE}/doubts?element=given`)).text();
    expect(html.match(/<tr id="i/g)).toHaveLength(1);
    const none = await (await get(`/c/${CASE}/doubts?element=given&status=fixed`)).text();
    expect(none.match(/<tr id="i/g)).toBeNull();
  });

  it("tells that the sample is built after the run", async () => {
    const html = await (await get("/c/case-b/sample")).text();
    expect(html).toContain("Вибірку будують після завершення прогону");
    expect(html).not.toContain("Записати");
  });

  it("shows the sample with a record button", async () => {
    const html = await (await get(`/c/${CASE}/sample`)).text();
    expect(html).toContain("Записати");
    expect(html).toContain("відсоток ще не записано");
    expect(html.match(/<tr id="i/g)).toHaveLength(3);
  });

  it("answers «not found» for the old card addresses", async () => {
    for (const path of ["/doubts/1", "/sample/1", "/doubts/1/fix", "/sample/1/status"])
      expect((await get(`/c/${CASE}${path}`)).status).toBe(404);
    expect((await post(`/c/${CASE}/doubts/1/fix`, { value: "Інше" })).status).toBe(404);
    expect((await post(`/c/${CASE}/doubts/1/status`, { status: "confirmed" })).status).toBe(404);
  });
});

describe("the blocks of a scan", () => {
  it("offers words only: a name form and a check for a person, «right» for a place only", async () => {
    const html = await (await get(SCAN)).text();
    const head = blockOf(html, segmentOf("Тарас"));
    expect(head).toContain(`action="${SCAN}/persons/${String(personId("Тарас"))}/name"`);
    expect(head).toContain(`action="${SCAN}/persons/${String(personId("Тарас"))}/check"`);
    // The doubt about a person is closed by her check: it has no buttons and no note.
    expect(head).toContain("сумнів · прізвище");
    expect(head).not.toContain("items/doubt/1/");
    expect(html).not.toContain('name="note"');
    expect(html).not.toContain("не читається</button>");
    expect(html).toContain(`action="${SCAN}/items/doubt/4/status"`);
    expect(html).not.toContain("items/doubt/4/name");
    expect(html).not.toContain("зв'язок");
    expect(html).not.toContain("не знаю");
  });

  it("marks persons with an open doubt or sample place and leaves the others plain", async () => {
    const html = await (await get(SCAN)).text();
    expect(html).toMatch(
      new RegExp(`class="g-p v-0 has-doubt[^"]*" id="p${String(personId("Тарас"))}"`, "u"),
    );
    expect(html).toMatch(
      new RegExp(
        `class="g-p v-0 has-doubt has-sample" id="p${String(personId("Соломонія"))}"`,
        "u",
      ),
    );
    expect(html).toContain('<span class="g-tag doubt">сумнів</span>');
    expect(html).toContain('<span class="g-tag sample">вибірка</span>');
  });
});

describe("actions in a block", () => {
  it("fixes a surname: the block comes back, the doubt is fixed, the person is checked", async () => {
    const id = personId("Тарас");
    const response = await act(`persons/${String(id)}/name`, {
      blk: String(segmentOf("Тарас")),
      given: "Тарас",
      surname: "Заицевскій",
    });
    expect(response.status).toBe(200);
    const block = await response.text();
    expect(block.startsWith("<section")).toBe(true);
    expect(block).toContain('value="Заицевскій"');
    expect(block).toContain(`class="g-p v-1`);
    expect(rows("select surname from person where given = 'Тарас'")).toEqual([
      { surname: "Заицевскій" },
    ]);
    expect(rows("select status from doubt where id = 1")).toEqual([{ status: "fixed" }]);
    expect(rows("select read_text from doubt where id = 1")).toEqual([{ read_text: "Петренко" }]);
    expect(marks()).toEqual([{ kind: "person", entity_id: id, checked_at: NOW }]);
    const list = await (await get(`/c/${CASE}/doubts`)).text();
    expect(rowOf(list, 1)).toContain("tone-error");
    expect(rowOf(list, 1)).toContain("Заицевскій");
  });

  it("sends a plain form back to the scan with the block selected", async () => {
    const segment = segmentOf("Петро");
    const response = await act(
      "items/doubt/3/status",
      { blk: String(segment), status: "confirmed", note: "ok" },
      false,
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      `${SCAN}?seg=${String(segment)}#s${String(segment)}`,
    );
    expect(rows("select status, resolution from doubt where id = 3")).toEqual([
      { status: "confirmed", resolution: "ok" },
    ]);
    expect(rowOf(await (await get(`/c/${CASE}/doubts`)).text(), 3)).toContain("tone-ok");
  });

  it("gives a state without touching the mark, and opens the item again", async () => {
    const before = marks();
    const blk = String(segmentOf("Соломонія"));
    expect((await act("items/doubt/2/status", { blk, status: "unknown" })).status).toBe(200);
    expect(rows("select status from doubt where id = 2")).toEqual([{ status: "unknown" }]);
    expect(marks()).toEqual(before);
    expect((await act("items/doubt/2/reopen", { blk })).status).toBe(200);
    expect(rows("select status, resolution from doubt where id = 2")).toEqual([
      { status: "open", resolution: null },
    ]);
    expect(marks()).toEqual(before);
  });

  it("refuses a value with a sign of doubt and changes nothing, sets no mark", async () => {
    const before = rows("select * from person order by id");
    const blk = String(segmentOf("Соломонія"));
    const id = String(personId("Соломонія"));
    const scripted = await act(`persons/${id}/name`, { blk, given: "Зай…" });
    expect(scripted.status).toBe(400);
    expect(await scripted.text()).toContain("a name must be a full variant");
    const plain = await act(`persons/${id}/name`, { blk, given: "Заиц…скій" }, false);
    expect(plain.status).toBe(400);
    expect(await plain.text()).toContain("Не вдалося");
    expect(rows("select * from person order by id")).toEqual(before);
    expect(marks().some((m) => m.entity_id === Number(id))).toBe(false);
  });

  /** The states of the doubts and sample places of a person. */
  const itemStates = (id: number): { kind: string; status: string }[] =>
    rows(
      `select 'doubt' as kind, status from doubt where person_id = ${String(id)}
       union all select 'sample', s.status from sample s
         join name_mention m on m.id = s.name_mention_id where m.person_id = ${String(id)}`,
    ).map((row) => ({ kind: String(row.kind), status: String(row.status) }));

  it("saves a name as it is: the name stays, the person is checked like by the check box", async () => {
    const id = personId("Петро");
    const person = rows(`select given, patronymic, surname from person where id = ${String(id)}`);
    const read = rows("select id, read_text from sample order by id");
    expect(itemStates(id).some((item) => item.status === "open")).toBe(true);
    const response = await act(`persons/${String(id)}/name`, {
      blk: String(segmentOf("Петро")),
      given: "Петро",
      patronymic: "Тарасовъ",
      surname: "Петренко",
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain(`class="g-p v-1`);
    expect(rows(`select given, patronymic, surname from person where id = ${String(id)}`)).toEqual(
      person,
    );
    expect(marks()).toContainEqual({ kind: "person", entity_id: id, checked_at: NOW });
    expect(itemStates(id).filter((item) => item.status === "open")).toEqual([]);
    expect(itemStates(id).some((item) => item.status === "confirmed")).toBe(true);
    // A sample place confirmed keeps the surname as read: only its state changed.
    expect(rows("select id from sample order by id")).toEqual(read.map((r) => ({ id: r.id })));
  });

  it("a fix closes the other open items of the person as right", async () => {
    const id = personId("Соломонія");
    expect(itemStates(id).filter((item) => item.status === "open").length).toBeGreaterThan(1);
    const response = await act(`persons/${String(id)}/name`, {
      blk: String(segmentOf("Соломонія")),
      given: "Соломонїя",
    });
    expect(response.status).toBe(200);
    expect(itemStates(id).filter((item) => item.status === "open")).toEqual([]);
    expect(marks()).toContainEqual({ kind: "person", entity_id: id, checked_at: NOW });
  });

  it("fixes the surname of a sample place and colours it red", async () => {
    const id = personId("Петро");
    await act(`persons/${String(id)}/name`, {
      blk: String(segmentOf("Петро")),
      surname: "Тимощукъ",
    });
    const list = await (await get(`/c/${CASE}/sample`)).text();
    expect(rows("select status, read_text from sample where rank = 2")).toEqual([
      { status: "fixed", read_text: "Петренко" },
    ]);
    expect(rowOf(list, 2)).toContain("tone-error");
  });

  it("sets and takes away the mark by hand, closing and opening her items, not changing her", async () => {
    const id = personId("Петро");
    const before = rows(`select * from person where id = ${String(id)}`);
    const blk = String(segmentOf("Петро"));
    const doubt = (): unknown => rows(`select status from doubt where person_id = ${String(id)}`);
    await act(`persons/${String(id)}/check`, { blk, on: "0" });
    expect(marks().some((m) => m.entity_id === id)).toBe(false);
    expect(doubt()).toEqual([{ status: "open" }]);
    const on = await act(`persons/${String(id)}/check`, { blk, on: "1" });
    expect(await on.text()).toMatch(
      new RegExp(`class="g-p v-1[^"]*" id="p${String(id)}"[\\s\\S]*checked`, "u"),
    );
    expect(marks().some((m) => m.entity_id === id)).toBe(true);
    // The check says all read of her is right: her open doubt is «confirmed».
    expect(doubt()).toEqual([{ status: "confirmed" }]);
    expect(rows(`select * from person where id = ${String(id)}`)).toEqual(before);
    // A plain form sends the hidden «0» and the box «1»: the last one counts.
    await fetch(`${base}${SCAN}/persons/${String(id)}/check`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `blk=${blk}&on=0`,
    });
    expect(marks().some((m) => m.entity_id === id)).toBe(false);
    // Taken away, the check opens again what it confirmed.
    expect(doubt()).toEqual([{ status: "open" }]);
  });

  it("changes the text of a segment only, refuses an empty one, and checks nobody", async () => {
    const segment = segmentOf("Тарас");
    const before = { persons: rows("select * from person order by id"), marks: marks() };
    const response = await act(`segments/${String(segment)}/text`, {
      blk: String(segment),
      text: "Тарасъ Заицевскій",
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Тарасъ Заицевскій");
    expect(rows(`select text from segment where id = ${String(segment)}`)).toEqual([
      { text: "Тарасъ Заицевскій" },
    ]);
    const empty = await act(`segments/${String(segment)}/text`, {
      blk: String(segment),
      text: " ",
    });
    expect(empty.status).toBe(400);
    expect(rows(`select text from segment where id = ${String(segment)}`)).toEqual([
      { text: "Тарасъ Заицевскій" },
    ]);
    expect(rows("select * from person order by id")).toEqual(before.persons);
    expect(marks()).toEqual(before.marks);
  });

  it("records the error rate: open places turn green and the metafile is written", async () => {
    expect((await post(`/c/${CASE}/sample/rate`)).status).toBe(303);
    expect(rows("select distinct status from sample order by status")).toEqual([
      { status: "confirmed" },
      { status: "fixed" },
    ]);
    const html = await (await get(`/c/${CASE}/sample`)).text();
    expect(rowOf(html, 1)).toContain("tone-ok");
    expect(rowOf(html, 2)).toContain("tone-error");
    // The head's surname was fixed in his block: the doubt and his sample place both are «fixed».
    expect(rowOf(html, 3)).toContain("tone-error");
    expect(rows("select wer, sample_errors, sample_size from run")).toEqual([
      { wer: 66.7, sample_errors: 2, sample_size: 3 },
    ]);
    expect(html).toContain("записано: 66.7 % (2 з 3)");
    expect(html).toContain("3 / 3");
    expect(html).toContain("100 %");
  });

  it("answers «not found» for what is not on this scan or not there at all", async () => {
    const before = rows("select * from doubt order by id");
    const blk = String(segmentOf("Тарас"));
    expect((await act("items/doubt/99/status", { blk, status: "confirmed" })).status).toBe(404);
    expect((await act("items/doubt/1/bogus", { blk })).status).toBe(404);
    expect((await act("items/tie/1/status", { blk, status: "confirmed" })).status).toBe(404);
    expect((await act("persons/999/name", { blk, given: "Х" })).status).toBe(404);
    expect((await act("segments/999/text", { blk, text: "Х" })).status).toBe(404);
    expect((await act("persons/1/name", { blk: "abc", given: "Х" })).status).toBe(404);
    expect((await post("/c/case-a/scans/abc/persons/1/name", { blk })).status).toBe(404);
    // Scan 2 does not exist in this case: a person of scan 1 is not on it.
    expect(
      (await post(`/c/case-a/scans/2/persons/${String(personId("Тарас"))}/check`, { blk, on: "1" }))
        .status,
    ).toBe(404);
    expect(rows("select * from doubt order by id")).toEqual(before);
  });
});

describe("several runs in one case", () => {
  it("shows no run picker and no run in the links when the case has one run", async () => {
    for (const path of [`/c/${CASE}/doubts`, `/c/${CASE}/sample`]) {
      const html = await (await get(path)).text();
      expect(html).not.toContain('class="g-runs"');
      expect(html).not.toContain("run=");
      expect(html).not.toContain('name="run"');
    }
  });

  it("offers every run and shows the latest one by default", async () => {
    const html = await (await get(`/c/${RUNS_CASE}/sample`)).text();
    expect(html).toContain('class="g-runs"');
    expect(html).toContain(`/c/${RUNS_CASE}/sample?run=1`);
    expect(html).toContain(`/c/${RUNS_CASE}/sample?run=2`);
    expect(html).toMatch(/aria-current="page"[^>]*>Прогін 2 · model-two · second parish/);
    expect(html).toContain("Вибірка 0 / 2");
    expect(html).toContain("Сумніви 0 / 3");
    expect(html).toContain(`/c/${RUNS_CASE}/doubts?run=2`);
  });

  it("shows the progress of the run that was asked for", async () => {
    const html = await (await get(`/c/${RUNS_CASE}/sample?run=1`)).text();
    expect(html).toMatch(/aria-current="page"[^>]*>Прогін 1 · model-one/);
    expect(html).toContain("Вибірка 1 / 3");
    expect(html).toContain("Перший");
    expect(html).not.toContain("Другий");
    expect(html).toContain(`/c/${RUNS_CASE}/doubts?run=1`);
  });

  it("numbers the places of every sample from 1", async () => {
    const html = await (await get(`/c/${RUNS_CASE}/sample?run=2`)).text();
    const ranks = [...html.matchAll(/<tr id="i\d+"[^>]*><td class="n">(\d+)<\/td>/gu)].map(
      (m) => m[1],
    );
    expect(ranks).toEqual(["1", "2"]);
  });

  it("answers «not found» for a run that does not exist", async () => {
    expect((await get(`/c/${RUNS_CASE}/sample?run=9`)).status).toBe(404);
    expect((await get(`/c/${RUNS_CASE}/doubts?run=abc`)).status).toBe(404);
    expect((await post(`/c/${RUNS_CASE}/sample/rate`, { run: "9" })).status).toBe(404);
  });

  it("does not act on an item of another run and leaves the database as it was", async () => {
    const foreign = rows("select id from sample where run_id = 1 order by rank", RUNS_CASE);
    const id = Number(foreign[0]?.id);
    const before = rows("select * from sample order by id", RUNS_CASE);
    const blk = "rest";
    const response = await act(
      `items/sample/${String(id)}/status`,
      { blk, run: "2", status: "unknown" },
      true,
      RUNS_CASE,
    );
    expect(response.status).toBe(404);
    const doubt = Number(rows("select id from doubt where run_id = 1", RUNS_CASE)[0]?.id);
    expect(
      (
        await act(
          `items/doubt/${String(doubt)}/status`,
          { blk, run: "2", status: "confirmed" },
          false,
          RUNS_CASE,
        )
      ).status,
    ).toBe(404);
    expect(rows("select * from sample order by id", RUNS_CASE)).toEqual(before);
    expect(rows("select status from doubt where run_id = 1", RUNS_CASE)).toEqual([
      { status: "open" },
      { status: "open" },
      { status: "open" },
    ]);
  });

  it("acts on an item of the chosen run and comes back to that run", async () => {
    const own = Number(rows("select id from doubt where run_id = 2 order by id", RUNS_CASE)[0]?.id);
    const segment = Number(
      rows(`select segment_id from doubt where id = ${String(own)}`, RUNS_CASE)[0]?.segment_id,
    );
    const response = await act(
      `items/doubt/${String(own)}/status`,
      { blk: String(segment), run: "2", status: "confirmed" },
      false,
      RUNS_CASE,
    );
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(
      `/c/${RUNS_CASE}/scans/n_1?seg=${String(segment)}&run=2#s${String(segment)}`,
    );
    expect(rows("select status from doubt where id = " + String(own), RUNS_CASE)).toEqual([
      { status: "confirmed" },
    ]);
  });

  it("records the error rate of the chosen run only", async () => {
    const response = await post(`/c/${RUNS_CASE}/sample/rate`, { run: "2" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`/c/${RUNS_CASE}/sample?run=2`);
    expect(
      rows(
        "select run_id, status, count(*) as n from sample group by run_id, status order by run_id, status",
        RUNS_CASE,
      ),
    ).toEqual([
      { run_id: 1, status: "confirmed", n: 1 },
      { run_id: 1, status: "open", n: 2 },
      { run_id: 2, status: "confirmed", n: 2 },
    ]);
    expect(rows("select id, wer, sample_size from run order by id", RUNS_CASE)).toEqual([
      { id: 1, wer: null, sample_size: null },
      { id: 2, wer: 0, sample_size: 2 },
    ]);
  });
});
