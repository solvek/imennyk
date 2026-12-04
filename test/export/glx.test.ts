import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { BANK_COVERAGE, exportGlx, exportGlxReport, type GlxFiles } from "../../src/export/glx.ts";
import { fictionalBank } from "./fixtures.ts";

const REFERENCES = new Set([
  "person",
  "event",
  "place",
  "relationship",
  "source",
  "repository",
  "citation",
  "media",
  "parent",
]);

/** Every id an entity file names, with the folder it should be in. */
function ids(files: GlxFiles): Set<string> {
  const found = new Set<string>();
  for (const [path, content] of files) {
    if (path.startsWith("vocabularies/")) continue;
    for (const folder of Object.values(parse(content) as Record<string, Record<string, unknown>>))
      for (const id of Object.keys(folder)) found.add(id);
  }
  return found;
}

/** Strings of a parsed entity that look like references to other entities. */
function references(value: unknown, key = ""): string[] {
  if (typeof value === "string")
    return /^(person|event|place|relationship|source|repository|citation|media)-[\w-]+$/u.test(
      value,
    ) && key !== "title"
      ? [value]
      : [];
  if (Array.isArray(value)) return value.flatMap((item) => references(item, key));
  if (typeof value === "object" && value !== null)
    return Object.entries(value).flatMap(([k, v]) =>
      k === "notes" || k === "text_from_source" ? [] : references(v, k),
    );
  return [];
}

interface Assertion {
  status?: string;
  confidence?: string;
  property: string;
  value: string;
}

describe("exportGlx", () => {
  it("gives the same bytes for the same bank", () => {
    const a = exportGlx(fictionalBank());
    const b = exportGlx(fictionalBank());
    expect([...a]).toEqual([...b]);
    expect(a.size).toBeGreaterThan(30);
  });

  it("is the same for a person checked by a human and for one not checked", () => {
    const checked = fictionalBank();
    expect(checked.prepare("select count(*) as n from verification").get()).toEqual({ n: 1 });
    const unchecked = fictionalBank();
    unchecked.exec("delete from verification");
    expect([...exportGlx(checked)]).toEqual([...exportGlx(unchecked)]);
    expect(exportGlxReport(checked)).toEqual(exportGlxReport(unchecked));
  });

  it("leaves no reference that leads nowhere", () => {
    const files = exportGlx(fictionalBank());
    const known = ids(files);
    const broken: string[] = [];
    for (const [path, content] of files) {
      if (path.startsWith("vocabularies/")) continue;
      for (const ref of references(parse(content)))
        if (!known.has(ref)) broken.push(`${path} → ${ref}`);
    }
    expect(broken).toEqual([]);
    expect(REFERENCES.size).toBeGreaterThan(0);
  });

  it("names every table of the bank as exported or lost", () => {
    const db = fictionalBank();
    const tables = db
      .prepare(
        "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name",
      )
      .all()
      .map((row) => String(row.name));
    expect(Object.keys(BANK_COVERAGE).toSorted()).toEqual(tables);
  });

  it("carries a row of each table the coverage says is exported", () => {
    const files = exportGlx(fictionalBank());
    const folders = new Set([...files.keys()].map((path) => path.split("/")[0]));
    for (const folder of [
      "repositories",
      "sources",
      "media",
      "citations",
      "places",
      "persons",
      "events",
      "relationships",
      "assertions",
      "research_logs",
      "vocabularies",
    ])
      expect(folders.has(folder), folder).toBe(true);
  });

  it("writes names as read, roles from ties, and doubts as disputed assertions", () => {
    const files = exportGlx(fictionalBank());
    const get = (path: string): unknown => parse(files.get(path) ?? "");
    expect(get("persons/person-2.glx")).toMatchObject({
      persons: {
        "person-2": {
          properties: {
            name: { value: "Іван Петрович Ковальчук" },
            sex: "male",
            external_ids: [{ value: "700" }],
          },
        },
      },
    });
    const event = get("events/event-1.glx") as {
      events: { "event-1": { participants: { person: string; role: string }[]; date: string } };
    };
    expect(event.events["event-1"].date).toBe("1862-03-04");
    expect(event.events["event-1"].participants).toEqual(
      [
        { person: "person-1", role: "principal" },
        { person: "person-2", role: "parent" },
        { person: "person-3", role: "godparent" },
        { person: "person-5", role: "midwife" },
        { person: "person-4", role: "mentioned" },
      ].toSorted((a, b) => Number(a.person.slice(7)) - Number(b.person.slice(7))),
    );
    expect(get("assertions/assertion-doubt-1.glx")).toMatchObject({
      assertions: {
        "assertion-doubt-1": {
          status: "disputed",
          confidence: "low",
          property: "surname",
          value: "Ковальчук",
        },
      },
    });
    expect(get("assertions/assertion-doubt-2.glx")).toMatchObject({
      assertions: { "assertion-doubt-2": { status: "accepted" } },
    });
    expect(files.has("assertions/assertion-doubt-3.glx")).toBe(false);
    expect(files.get("citations/citation-scan-1.glx")).toContain("Сумнів (given)");
  });

  it("turns the rectangle of a segment into pixels and keeps the polygon in the notes", () => {
    const files = exportGlx(fictionalBank());
    expect(parse(files.get("media/media-segment-2.glx") ?? "")).toMatchObject({
      media: {
        "media-segment-2": {
          properties: { crop: { left: 300, top: 800, width: 2400, height: 200 } },
        },
      },
    });
    expect(files.get("citations/citation-segment-2.glx")).toContain(
      "[[0.1,0.2],[0.9,0.2],[0.9,0.25],[0.1,0.25]]",
    );
  });

  it("uses the biological type of a parent tie only when asked", () => {
    const plain = exportGlx(fictionalBank());
    const biological = exportGlx(fictionalBank(), { parentChildType: "biological_parent_child" });
    expect(plain.get("relationships/relationship-1.glx")).toContain("parent_child");
    expect(plain.get("relationships/relationship-1.glx")).not.toContain("biological");
    expect(biological.get("relationships/relationship-1.glx")).toContain("biological_parent_child");
  });

  it("marks a parent tie disputed and low only for an unresolved doubt on the child or the parent", () => {
    const assertion = (files: GlxFiles, id: string): Assertion =>
      (parse(files.get(`assertions/${id}.glx`) ?? "") as { assertions: Record<string, Assertion> })
        .assertions[id] ?? { property: "", value: "" };
    const tieClaim = (files: GlxFiles): Assertion => assertion(files, "assertion-relationship-1");

    // An open doubt about the surname of the father (person 2) of the child tie 1.
    const withDoubt = exportGlx(fictionalBank());
    expect(tieClaim(withDoubt)).toMatchObject({
      property: "type",
      value: "parent_child",
      status: "disputed",
      confidence: "low",
    });
    // The spouse tie of the same father is not a parent tie: no status, no confidence.
    expect(assertion(withDoubt, "assertion-relationship-5")).not.toHaveProperty("status");
    expect(assertion(withDoubt, "assertion-relationship-5")).not.toHaveProperty("confidence");

    // A doubt on the child, left unknown by the reviewer, is still unresolved.
    const onChild = fictionalBank();
    onChild.exec("update doubt set person_id = 1, status = 'unknown' where id = 1");
    expect(tieClaim(exportGlx(onChild))).toMatchObject({ status: "disputed", confidence: "low" });

    // A doubt a person confirmed or fixed: the export invents no level and no status.
    for (const status of ["confirmed", "fixed"]) {
      const resolved = fictionalBank();
      resolved.exec(`update doubt set status = '${status}' where id = 1`);
      const claim = tieClaim(exportGlx(resolved));
      expect(claim).toMatchObject({ property: "type", value: "parent_child" });
      expect(claim).not.toHaveProperty("status");
      expect(claim).not.toHaveProperty("confidence");
    }

    // A doubt on someone else: nothing about the tie.
    const elsewhere = fictionalBank();
    elsewhere.exec("update doubt set person_id = 3 where id = 1");
    expect(tieClaim(exportGlx(elsewhere))).not.toHaveProperty("status");

    // Never a level the bank does not hold.
    for (const content of withDoubt.values())
      expect(content).not.toMatch(/confidence: (medium|high)/u);
  });

  it("refuses a bank of another version", () => {
    const db = fictionalBank();
    db.exec("pragma user_version = 18");
    expect(() => exportGlx(db)).toThrow(/version 18/u);
  });

  it("writes dates with their quality, and leaves out an event with nobody in it", () => {
    const db = fictionalBank();
    db.exec(`
      update event set date_qual = 'about', date_to = '1862-03-09';
      insert into event (run_id, scan_id, type, year, date_from, date_qual) values (1, 1, 'death', 1870, '1870-01-01', 'estimated');
      insert into attribute (run_id, scan_id, type, event_id, value) values (1, 1, 'cause', 2, 'застуда');
    `);
    const { files, skippedEvents } = exportGlxReport(db);
    expect(skippedEvents).toEqual([2]);
    expect(files.has("events/event-2.glx")).toBe(false);
    expect(files.get("events/event-1.glx")).toContain('"BET 1862-03-04 AND 1862-03-09"');
    expect(files.get("events/event-1.glx")).toContain("Якість дати: about");
    expect([...files.keys()].some((path) => path.includes("assertion-event-2"))).toBe(false);
    db.exec(
      "update event set date_to = date_from where id = 1; update event set main_person_id = 1 where id = 2",
    );
    expect(exportGlx(db).get("events/event-2.glx")).toContain('"EST 1870-01-01"');
    expect(exportGlx(db).get("events/event-1.glx")).toContain('"ABT 1862-03-04"');
  });

  it("gives a scan with no case to the only case of the bank", () => {
    const db = fictionalBank();
    const one = exportGlx(db);
    expect(one.has("sources/source-unsourced.glx")).toBe(false);
    expect(one.get("citations/citation-scan-2.glx")).toContain('"source-1"');
    db.exec("insert into source (type, title) values ('book', 'Друга вигадана книга')");
    const two = exportGlx(db);
    expect(two.has("sources/source-unsourced.glx")).toBe(true);
    expect(two.get("citations/citation-scan-2.glx")).toContain('"source-unsourced"');
  });

  it("writes no assertion without a property: each states what the line says", () => {
    const files = exportGlx(fictionalBank());
    for (const [path, content] of files) {
      if (!path.startsWith("assertions/")) continue;
      expect(content, path).toMatch(/\n {4}property: /u);
    }
    expect(parse(files.get("assertions/assertion-person-1.glx") ?? "")).toMatchObject({
      assertions: { "assertion-person-1": { property: "name", value: "Марія Іванівна Ковальчук" } },
    });
    expect(files.has("assertions/assertion-person-6.glx")).toBe(false);
    expect(parse(files.get("assertions/assertion-event-1.glx") ?? "")).toMatchObject({
      assertions: { "assertion-event-1": { property: "type", value: "baptism" } },
    });
    expect(parse(files.get("assertions/assertion-place-1.glx") ?? "")).toMatchObject({
      assertions: { "assertion-place-1": { property: "name", value: "Хворостів" } },
    });
    expect(parse(files.get("assertions/assertion-relationship-1.glx") ?? "")).toMatchObject({
      assertions: { "assertion-relationship-1": { property: "type", value: "parent_child" } },
    });
  });
});
