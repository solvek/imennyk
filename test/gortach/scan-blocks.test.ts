// The scan page of Gortach as data and as HTML: blocks in reading order, neighbour scans, the
// jumps to the next open doubt, the default scale and the fullscreen controls.
// Fictional people and scans only.
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { scanImage, scanView } from "../../src/gortach/browse.ts";
import { findBlock, scanPanel, type ScanBlock } from "../../src/gortach/scan-blocks.ts";
import { DEFAULT_WIDTH_SHARE, homeView, scanPage } from "../../src/gortach/scan-page.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { startRun } from "../../src/indexing/run.ts";
import { fillMarkupCase, readTwice } from "./browse-fixture.ts";

function markupCase() {
  const db = openCaseDb(":memory:");
  const ids = fillMarkupCase(db);
  const two = readTwice(db);
  return { db, ids, two };
}

function page(db: DatabaseSync, scanId: number, version?: number, run: number | null = 1): string {
  const view = scanView(db, scanId, { version, segment: undefined });
  return scanPage({
    caseName: "case",
    view,
    image: scanImage(view.scan, () => false),
    panel: scanPanel(db, view, run),
    run: null,
  });
}

const names = (block: ScanBlock): string[] => block.persons.map((p) => p.label);

describe("the blocks of a scan", () => {
  it("puts the lines into their record, the persons and ties into their line, the event into the record", () => {
    const { db, ids } = markupCase();
    const view = scanView(db, ids.scans.n1);
    const panel = scanPanel(db, view, ids.run);
    expect(panel.blocks.map((b) => b.segment?.kind)).toEqual(["record", "record"]);
    const [baptism, death] = panel.blocks;
    expect(baptism?.children.map((c) => c.segment?.text)).toEqual([
      "Родилась Марія дочь Івана Ковальчук",
      "Восприемник Гнат Коваль",
    ]);
    expect(baptism?.events.map((e) => e.id)).toEqual([ids.events.baptism]);
    const [first, second] = baptism?.children ?? [];
    expect(first && names(first)).toEqual(["Марія", "Іван Ковальчук", "Ганна"]);
    expect(first?.ties).toHaveLength(2);
    // The word of the surname is not a block of its own: it is marked in its line.
    expect(first?.words.map((w) => w.text)).toEqual(["Ковальчук"]);
    expect(second && names(second)).toEqual(["Гнат Коваль"]);
    expect(second?.ties.map((t) => t.type)).toEqual(["godparent"]);
    expect(death?.events.map((e) => e.id)).toEqual([ids.events.death]);
    expect(death?.children[0] && names(death.children[0])).toEqual(["Степанъ Ковальчук"]);
    expect(panel.rest).toBeNull();
    // The doubt of the run is with the person it is about.
    const father = first?.persons.find((p) => p.id === ids.persons.father);
    expect(father?.items.map((i) => i.element)).toEqual(["surname"]);
  });

  it("gives the blocks in reading order, every reading after the one before", () => {
    const { db, two } = markupCase();
    const panel = scanPanel(db, scanView(db, two.scan), null);
    const lines = panel.blocks.flatMap((b) => b.children.map((c) => c.segment?.text));
    expect(lines).toEqual([
      "Родился Олекса сынъ Дениса Вигаданого",
      "Восприемница Ксенія Вигадана",
      "умеръ Тимофій Вигаданий",
    ]);
    expect(panel.blocks.map((b) => b.segment?.layoutVersion)).toEqual([2, 3]);
  });

  it("keeps a line without a place on the scan as a block of its own", () => {
    const { db, ids } = markupCase();
    const layout = db
      .prepare("select layout_id from segment where text = 'Восприемник Гнат Коваль'")
      .get();
    const record = db
      .prepare("select parent_id from segment where text = 'Восприемник Гнат Коваль'")
      .get();
    db.prepare(
      "insert into segment (layout_id, kind, parent_id, ord, text, run_id) values (?, 'line', ?, 9, 'Приписка без місця', 1)",
    ).run(Number(layout?.layout_id), Number(record?.parent_id));
    const view = scanView(db, ids.scans.n1);
    const panel = scanPanel(db, view, ids.run);
    const texts = panel.blocks[0]?.children.map((c) => c.segment?.text);
    expect(texts).toContain("Приписка без місця");
    const html = page(db, ids.scans.n1);
    expect(html).toContain("Приписка без місця");
    expect(html).toContain("(без місця на скані)");
  });

  it("puts everything without a place among the shown segments into the last block", () => {
    const { db, ids } = markupCase();
    const panel = scanPanel(db, scanView(db, ids.scans.n2), ids.run);
    expect(panel.blocks).toEqual([]);
    expect(panel.rest && names(panel.rest)).toEqual([
      "Тарас Петренко",
      "Соломонія Петренко",
      "Петро Петренко",
    ]);
    expect(findBlock(panel, null)).toBe(panel.rest);
    expect(findBlock(panel, 999)).toBeNull();
  });

  it("names the neighbour scans in the order of the list, none past the ends", () => {
    const { db, ids, two } = markupCase();
    const at = (id: number) => scanPanel(db, scanView(db, id), null);
    expect(at(ids.scans.n1).prev).toBeNull();
    expect(at(ids.scans.n1).next?.name).toBe("n_2");
    expect(at(ids.scans.n2).prev?.name).toBe("n_1");
    expect(at(two.scan).prev?.name).toBe("n_3");
    expect(at(two.scan).next).toBeNull();
    expect(at(ids.scans.n3).next?.versions).toEqual([1, 2, 3]);
  });
});

describe("the HTML of a scan", () => {
  it("has blocks with their segments and no headings of the old sections", () => {
    const { db, ids } = markupCase();
    const html = page(db, ids.scans.n1);
    for (const heading of ["Транскрипція", "Люди", "Події", "Зв'язки"])
      expect(html).not.toMatch(new RegExp(`<h3>${heading}`, "u"));
    expect(html).toMatch(/<section class="g-blk k-line" id="s5" data-blk="5" data-seg="5">/u);
    expect(html).toContain('<polygon class="k-line" data-seg="5"');
  });

  it("turns the arrow off at the ends of the list and keeps the layout when the neighbour has it", () => {
    const { db, ids, two } = markupCase();
    const first = page(db, ids.scans.n1);
    expect(first).toContain('<span class="g-arrow off" aria-disabled="true"');
    expect(first).toMatch(/<a class="g-arrow" rel="next"[^>]*href="\/c\/case\/scans\/n_2">n_2 →/u);
    const last = page(db, two.scan);
    expect(last).toMatch(/<a class="g-arrow" rel="prev"[^>]*href="\/c\/case\/scans\/n_3">← n_3/u);
    expect(last).toMatch(/title="наступний скан: немає">→</u);
    // Scan n_4 renamed to come first: its next is n_1, which has layouts 1 and 2 but not 3.
    db.prepare("update scan set name = 'n_0' where id = ?").run(two.scan);
    expect(page(db, two.scan, 2)).toMatch(/rel="next"[^>]*href="\/c\/case\/scans\/n_1\?layout=2"/u);
    expect(page(db, two.scan, 3)).toMatch(/rel="next"[^>]*href="\/c\/case\/scans\/n_1"/u);
    expect(page(db, two.scan)).toMatch(/rel="next"[^>]*href="\/c\/case\/scans\/n_1"/u);
  });

  it("offers the default scale, the home button and the fullscreen with a panel that folds", () => {
    const { db, ids } = markupCase();
    const html = page(db, ids.scans.n1);
    expect(html).toContain(`data-share="${String(DEFAULT_WIDTH_SHARE)}"`);
    expect(html).toContain('data-act="home"');
    expect(html).toContain('data-act="full"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('class="g-side-toggle" aria-expanded="true"');
    expect(html).toContain(".g-full");
    expect(html).toContain(".g-collapsed");
  });

  it("marks a checked person apart from the others", () => {
    const { db, ids } = markupCase();
    db.prepare(
      "insert into verification (kind, entity_id, checked_at) values ('person', ?, '2026-12-04T10:00:00Z')",
    ).run(ids.persons.child);
    const html = page(db, ids.scans.n1);
    expect(html).toMatch(new RegExp(`class="g-p v-1" id="p${String(ids.persons.child)}"`, "u"));
    expect(html).toMatch(new RegExp(`class="g-p v-0" id="p${String(ids.persons.mother)}"`, "u"));
  });
});

describe("the second round of the scan page", () => {
  it("colours a block green only when everybody in it is checked, or nobody is there", () => {
    const { db, ids } = markupCase();
    const check = (id: number): void => {
      db.prepare(
        "insert into verification (kind, entity_id, checked_at) values ('person', ?, '2026-12-04T10:00:00Z')",
      ).run(id);
    };
    const opening = (html: string, key: string): string =>
      html.slice(
        html.indexOf(`<section class="g-blk`, html.indexOf(`id="s${key}"`) - 60),
        html.indexOf(`id="s${key}"`),
      );
    check(ids.persons.child);
    let html = page(db, ids.scans.n1);
    // Line 5 has three persons, one checked; line 6 one, not checked; the record holds both.
    expect(opening(html, "5")).not.toContain("b-ok");
    expect(opening(html, "4")).not.toContain("b-ok");
    check(ids.persons.father);
    check(ids.persons.mother);
    html = page(db, ids.scans.n1);
    expect(opening(html, "5")).toContain("b-ok");
    expect(opening(html, "4")).not.toContain("b-ok");
    check(ids.persons.godfather);
    html = page(db, ids.scans.n1);
    expect(opening(html, "4")).toContain("b-ok");
    // The selected block is framed, not coloured: green means «all checked» only.
    expect(html).toContain(".g-blk.sel { outline: 3px solid var(--sv-ink);");
    expect(html).not.toMatch(/\.g-blk\.sel \{[^}]*(--tint|--grape|--leaf)/u);
    // The script paints a block again when a form brings it back.
    expect(html).toContain('b.classList.toggle("b-ok", !b.querySelector(".g-p.v-0"))');
  });

  it("puts the pencil right after the name, and the jumps only where there is an item", () => {
    const { db, ids } = markupCase();
    const html = page(db, ids.scans.n1);
    const father = html.slice(html.indexOf(`id="p${String(ids.persons.father)}"`));
    expect(father).toMatch(/Іван Ковальчук<\/a><details class="g-edit">/u);
    // The father has a doubt: the doubt jumps; there is no sample any more.
    expect(father.slice(0, father.indexOf("</div></div>"))).toContain(">сумн.<");
    expect(html).not.toContain(">вибірка<");
    const child = html.slice(html.indexOf(`id="p${String(ids.persons.child)}"`));
    expect(child.slice(0, child.indexOf("</div>"))).not.toContain("g-jumps");
  });

  it("offers «‹ неперевірений ›» under the layers, with the neighbour scans for the ends", () => {
    const { db, ids } = markupCase();
    const html = page(db, ids.scans.n2);
    expect(html).toMatch(
      /<span class="g-todo" data-prev="\/c\/case\/scans\/n_1" data-next="\/c\/case\/scans\/n_3"><button type="button" data-todo="prev"/u,
    );
    // The scan before has the open doubt of the father: Ctrl+← leads there.
    expect(html).toMatch(
      /<aside class="g-scan-side"[^>]* data-doubt-prev="\/c\/case\/scans\/n_1"/u,
    );
    expect(html).not.toContain("data-doubt-next=");
    const first = page(db, ids.scans.n1);
    expect(first).toMatch(/<span class="g-todo" data-next="[^"]+"><button/u);
    expect(first).toContain('"#todo-first": () => todos()[0]');
  });

  it("puts the arrows of the neighbour scans over the scan, and zooms with the wheel alone", () => {
    const { db, ids } = markupCase();
    const html = page(db, ids.scans.n2);
    const vp = html.slice(html.indexOf('<div class="vp"'), html.indexOf('<div class="vp-tools">'));
    expect(vp).toContain('<nav class="vp-nav"');
    expect(vp).toContain('rel="prev"');
    expect(vp).toContain('rel="next"');
    expect(html.slice(0, html.indexOf('<div class="vp"'))).not.toContain('class="g-arrow');
    expect(html).not.toMatch(/if \(!e\.ctrlKey && !e\.metaKey\) return/u);
    // In fullscreen the next scan is put in place, so the fullscreen stays on.
    expect(html).toContain('const a = e.target.closest("a.g-arrow, a[data-jump]")');
    expect(html).toContain("scan.replaceChildren(");
    expect(html).toContain('history.pushState(null, "", href)');
    expect(html).toContain('if (href) go(href + (forward ? "#todo-first" : "#todo-last"))');
    // ↑ / ↓ past the first or last block: the neighbour scan at its last or first block.
    expect(html).toContain('if (a) go(a.href + (by > 0 ? "#blk-first" : "#blk-last"))');
    expect(html).toContain('"#blk-first": () => blocks()[0],');
    expect(html).toContain('"#blk-last": () => blocks().pop(),');
    // Ctrl+← / Ctrl+→: the blocks with an open doubt, then the nearest scan with one.
    expect(html).toContain('case "next-doubt": stepDoubt(1); return true;');
    expect(html).toContain('if (href) go(href + (by > 0 ? "#doubt-first" : "#doubt-last"))');
    expect(html).toContain("колесо — масштаб");
  });
});

describe("the default scale", () => {
  it("shows the given share of the width of the scan from the top left corner", () => {
    expect(DEFAULT_WIDTH_SHARE).toBe(0.5);
    // A scan of 5943 × 4667 in a viewport 1000 pixels wide: half of the width fills it.
    const view = homeView(1000, 760, 5943, DEFAULT_WIDTH_SHARE, null, null);
    expect(view.tx).toBe(0);
    expect(view.ty).toBe(0);
    expect(5943 * DEFAULT_WIDTH_SHARE * view.scale).toBeCloseTo(1000);
  });

  it("puts a segment in the centre at the scale kept, smaller only when it does not fit", () => {
    const box = [2000, 1000, 400, 100] as const;
    const kept = homeView(1000, 800, 5943, 0.5, box, 0.5);
    expect(kept.scale).toBe(0.5);
    expect(kept.tx + (2000 + 200) * 0.5).toBeCloseTo(500);
    expect(kept.ty + (1000 + 50) * 0.5).toBeCloseTo(400);
    const wide = homeView(1000, 800, 5943, 0.5, [0, 0, 4000, 100], 0.5);
    expect(wide.scale).toBeCloseTo(900 / 4000);
    const typical = homeView(1000, 800, 5943, 0.5, box, null);
    expect(typical.scale).toBeCloseTo(1000 / (5943 * 0.5));
  });
});

// --- Jumps to the next open doubt ----------------------------------------------------------------

const box = (y: number) => ({ x: 10, y, w: 100, h: 15 });

/** Scans «10», «2», «3» read by run 1 with a doubt on each; run 2 reads «3» with no doubt. */
function jumpCase() {
  const db = openCaseDb(":memory:");
  for (const name of ["10", "2", "3"])
    db.prepare("insert into scan (name, url, width, height) values (?, 'u', 2000, 2000)").run(name);
  const one = startRun(db, { startedAt: "2026-10-22T10:00:00Z", model: "m1" });
  for (const [scan, given] of [
    ["10", "Тарас"],
    ["2", "Петро"],
    ["3", "Марко"],
  ] as const)
    ingestReading(db, one, {
      scan,
      year: 1912,
      households: [
        {
          key: "h",
          members: [
            { key: "a", head: true, given, surname: "Вигаданий", box: box(10) },
            { key: "b", given: "Ганна", surname: "Вигадана", box: box(40) },
          ],
        },
      ],
      doubts: [{ element: "given", person: "a", read: given, box: box(10) }],
    });
  const two = startRun(db, { startedAt: "2026-10-23T10:00:00Z", model: "m2" });
  ingestReading(db, two, {
    scan: "3",
    year: 1912,
    households: [
      {
        key: "h",
        members: [{ key: "a", head: true, given: "Марко", surname: "Інший", box: box(10) }],
      },
    ],
    doubts: [{ element: "surname", person: "a", read: "Інший", box: box(10) }],
  });
  const scanId = (name: string): number =>
    Number(db.prepare("select id from scan where name = ?").get(name)?.id);
  return { db, scanId, one, two };
}

function personOn(db: DatabaseSync, scanId: number, run: number, given: string) {
  const panel = scanPanel(db, scanView(db, scanId), run);
  const all = [
    ...panel.blocks.flatMap((b) => [b, ...b.children]),
    ...(panel.rest ? [panel.rest] : []),
  ];
  const person = all.flatMap((b) => b.persons).find((p) => p.label.startsWith(given));
  if (person === undefined) throw new Error(`no ${given}`);
  return person;
}

describe("the jumps between open items", () => {
  it("follows the scans in their order and stops at the ends", () => {
    const { db, scanId, one } = jumpCase();
    const middle = personOn(db, scanId("3"), one, "Марко").jumps.doubt;
    expect(middle.prev?.scan.name).toBe("2");
    expect(middle.next?.scan.name).toBe("10");
    expect(middle.next?.segment).not.toBeNull();
    const first = personOn(db, scanId("2"), one, "Петро").jumps.doubt;
    expect(first.prev).toBeNull();
    expect(first.next?.scan.name).toBe("3");
    const last = personOn(db, scanId("10"), one, "Тарас").jumps.doubt;
    expect(last.next).toBeNull();
    // A person without an item of her own jumps from where she stands.
    const after = personOn(db, scanId("3"), one, "Ганна").jumps.doubt;
    expect(after.prev?.scan.name).toBe("3");
    expect(after.next?.scan.name).toBe("10");
  });

  it("skips the items already reviewed", () => {
    const { db, scanId, one } = jumpCase();
    db.prepare("update doubt set status = 'confirmed' where scan_id = ?").run(scanId("3"));
    const first = personOn(db, scanId("2"), one, "Петро").jumps.doubt;
    expect(first.next?.scan.name).toBe("10");
  });

  it("goes over the items of the run chosen only", () => {
    const { db, scanId, two } = jumpCase();
    const only = personOn(db, scanId("3"), two, "Марко Інший").jumps.doubt;
    // The only open doubt of run 2 is his own: there is nowhere to go.
    expect(only).toEqual({ prev: null, next: null });
    const none = personOn(db, scanId("2"), two, "Петро").jumps;
    expect(none.doubt.next?.scan.name).toBe("3");
    expect(Object.keys(none)).toEqual(["doubt"]);
  });

  it("names the nearest scans with an open doubt of the run for Ctrl+arrows", () => {
    const { db, scanId, one, two } = jumpCase();
    const near = (scan: string, run: number) =>
      scanPanel(db, scanView(db, scanId(scan)), run).doubtScans;
    // The order of the list of scans is «2», «3», «10».
    expect(near("3", one)).toEqual({
      prev: { id: scanId("2"), name: "2" },
      next: { id: scanId("10"), name: "10" },
    });
    expect(near("2", one).prev).toBeNull();
    db.prepare("update doubt set status = 'confirmed' where scan_id = ? and run_id = ?").run(
      scanId("10"),
      one,
    );
    expect(near("3", one).next).toBeNull();
    // Run 2 has its only open doubt on «3».
    expect(near("2", two)).toEqual({ prev: null, next: { id: scanId("3"), name: "3" } });
    expect(near("10", two)).toEqual({ prev: { id: scanId("3"), name: "3" }, next: null });
  });
});
