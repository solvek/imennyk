// Gortach's browsing over HTTP, in the test process: every list and card, a scan with its markup,
// the search over cases (also after Gortach wrote a fix into a bank), and `--help`.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GORTACH_HELP, parseGortachArgs } from "../../src/gortach/command.ts";
import { startGortach, type Gortach } from "../../src/gortach/server.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import { diskIndexStore } from "../../src/search/fs.ts";
import { folderCatalog } from "../../src/workspace/fs.ts";
import { fillMarkupCase, readTwice, type MarkupCase, type TwoReadings } from "./browse-fixture.ts";

const A = "ДАЖО-1-1-1";
const B = "ДАЖО-1-1-2";
const EMPTY = "notes";

let root: string;
let server: Gortach;
let base: string;
let ids: MarkupCase;
let two: TwoReadings;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "gortach-browse-"));
  for (const key of [A, B]) {
    mkdirSync(join(root, key), { recursive: true });
    const db = openCaseDb(join(root, key, "bank.sqlite"));
    ids = fillMarkupCase(db, key === A ? "Ковальчук" : "Ковальчукъ");
    if (key === A) two = readTwice(db);
    db.close();
  }
  mkdirSync(join(root, EMPTY));
  mkdirSync(join(root, A, "raw"));
  writeFileSync(join(root, A, "raw", "n_1.jpg"), "fake-jpeg");
  server = await startGortach({
    catalog: folderCatalog(root),
    indexes: diskIndexStore((key) => join(root, key)),
    port: 0,
    host: "127.0.0.1",
  });
  base = `http://127.0.0.1:${String(server.port)}`;
});

afterAll(async () => {
  await server.close();
  rmSync(root, { recursive: true, force: true });
});

const at = (key: string, path: string): string => `${base}/c/${encodeURIComponent(key)}${path}`;

async function page(url: string): Promise<string> {
  const response = await fetch(url);
  expect(response.status).toBe(200);
  return response.text();
}

/** The block of a segment (or «rest»), up to the next block that is not inside it. */
function blockOf(html: string, key: string): string {
  const start = html.indexOf(`data-blk="${key}"`);
  expect(start).toBeGreaterThan(-1);
  let depth = 0;
  const re = /<section\b|<\/section>/gu;
  re.lastIndex = start;
  for (let m = re.exec(html); m !== null; m = re.exec(html)) {
    if (m[0] === "</section>") {
      if (depth === 0) return html.slice(start, m.index);
      depth -= 1;
    } else depth += 1;
  }
  return html.slice(start);
}

async function status(url: string): Promise<number> {
  return (await fetch(url)).status;
}

describe("lists and cards", () => {
  it("has the sections and the search of the case on every page, also on the review", async () => {
    for (const path of ["/scans", "/persons", "/doubts"]) {
      const html = await page(at(A, path));
      for (const section of ["scans", "persons", "events", "ties", "places"])
        expect(html).toContain(`/c/${encodeURIComponent(A)}/${section}"`);
      expect(html).toContain(`name="case" value="${A}"`);
    }
  });

  it("has the sections in the order of the menu, the review ones last", async () => {
    for (const path of ["/persons", "/doubts", `/scans/n_1`]) {
      const html = await page(at(A, path));
      const nav = html.slice(html.indexOf('class="g-sections"'), html.indexOf("</nav>"));
      const labels = [...nav.matchAll(/<a [^>]*>([^<]+)<\/a>/gu)].map((m) =>
        (m[1] ?? "").replace(/ \d+ \/ \d+$/u, ""),
      );
      expect(labels).toEqual(["Скани", "Люди", "Події", "Зв'язки", "Місця", "Сумніви"]);
    }
  });

  it("lists the scans without the number of the row", async () => {
    const html = await page(at(A, "/scans"));
    expect(html).not.toContain("<th>#</th>");
    expect(html).toContain("<th>скан</th>");
  });

  it("gives every page the logo of Imennyk as its icon, inside the page", async () => {
    for (const url of [`${base}/`, at(A, "/scans"), at(A, "/doubts"), `${base}/search?q=x`]) {
      const html = await page(url);
      expect(html).toMatch(/<link rel="icon" href="data:image\/svg\+xml,[^"]+"/u);
      expect(html).not.toContain("/favicon.ico");
      expect(html).not.toContain('href="/logo.svg"');
    }
    expect(await status(`${base}/favicon.ico`)).toBe(404);
  });

  it("lists each kind with links to its cards", async () => {
    const scans = await page(at(A, "/scans"));
    expect(scans).toContain(`href="/c/${encodeURIComponent(A)}/scans/n_1">n_1<`);
    const persons = await page(at(A, "/persons"));
    expect(persons).toContain(`/persons/${String(ids.persons.child)}">Марія<`);
    expect(persons).toContain("хрещення № 14, 1862");
    const events = await page(at(A, "/events"));
    expect(events).toContain("двір (сповідь) № 7, 1870");
    const ties = await page(at(A, "/ties"));
    expect(ties).toContain("хрещений");
    expect(ties).toContain(`/persons/${String(ids.persons.godfather)}">Гнат Коваль<`);
    const places = await page(at(A, "/places"));
    expect(places).toContain(`/places/${String(ids.place)}">Хворостів<`);
  });

  it("shows a person card with her line, event, ties and the place on the scan", async () => {
    const html = await page(at(A, `/persons/${String(ids.persons.child)}`));
    expect(html).toContain("Родилась Марія дочь Івана Ковальчук");
    expect(html).toContain(`/events/${String(ids.events.baptism)}"`);
    expect(html).toContain(`/persons/${String(ids.persons.father)}">Іван Ковальчук<`);
    expect(html).toMatch(new RegExp(`/scans/n_1\\?seg=\\d+`, "u"));
  });

  it("shows the cards of an event, a tie, a place and the members of a household", async () => {
    const household = await page(at(A, `/events/${String(ids.events.household)}`));
    for (const name of ["Тарас Петренко", "Соломонія Петренко", "Петро Петренко"])
      expect(household).toContain(`>${name}<`);
    expect(household).toContain("Місця на скані немає.");
    const tie = await page(at(A, "/ties/1"));
    expect(tie).toContain("Марія — дитина — Іван Ковальчук");
    const place = await page(at(A, `/places/${String(ids.place)}`));
    expect(place).toContain("хрещення № 14, 1862");
  });

  it("says «not found» for an unknown id, a page past the end, a write and a bad parameter", async () => {
    expect(await status(at(A, "/persons/999"))).toBe(404);
    expect(await status(at(A, "/persons?page=2"))).toBe(404);
    expect(await status(at(A, "/persons/abc"))).toBe(404);
    expect(await status(at(A, "/persons/1/edit"))).toBe(404);
    expect(await status(at(A, `/scans/n_1?layout=9`))).toBe(404);
    expect(await status(at(A, `/scans/n_2?seg=1`))).toBe(404);
    const post = await fetch(at(A, "/persons/1"), { method: "POST" });
    expect(post.status).toBe(404);
  });

  it("explains a case folder without a bank and does not create one", async () => {
    const html = await page(at(EMPTY, "/scans"));
    expect(html).toContain("немає бази справи");
    expect(await status(at(EMPTY, "/persons/1"))).toBe(404);
    expect(existsSync(join(root, EMPTY, "bank.sqlite"))).toBe(false);
  });
});

describe("a scan with its markup", () => {
  it("is found by the name of the scan, and an old address by the id of the row leads there", async () => {
    const html = await page(at(A, "/scans/n_1"));
    expect(html).toContain("<h2>Скан n_1</h2>");
    const old = await fetch(at(A, `/scans/${String(ids.scans.n1)}?seg=5&layout=2`), {
      redirect: "manual",
    });
    expect(old.status).toBe(303);
    expect(old.headers.get("location")).toBe(
      `/c/${encodeURIComponent(A)}/scans/n_1?seg=5&layout=2`,
    );
    expect(await status(at(A, "/scans/n_9"))).toBe(404);
    expect(await status(at(A, "/scans/999"))).toBe(404);
  });

  it("lays the segments of the default layout over the image from the raw store", async () => {
    const html = await page(at(A, `/scans/n_1`));
    expect(html).toContain(`<img class="g-pic" src="/c/${encodeURIComponent(A)}/raw/n_1.jpg"`);
    expect(html).toContain('viewBox="0 0 600 800"');
    // The first line of the reading: 0.1–0.9 × 0.25–0.29 of 600 × 800 pixels.
    expect(html).toContain('class="k-line" data-seg="5" points="60,200 540,200 540,232 60,232"');
    expect(html.match(/<polygon /gu)).toHaveLength(6);
    expect(html).toContain('aria-current="page"');
    expect(html).toContain("v2 читання");
    expect(html).toContain("· типова");
    // The line is a block with its text, the word in it marked, and the persons read in it.
    const line = blockOf(html, "5");
    expect(line).toContain('data-seg="5"');
    expect(line).toContain('Родилась Марія дочь Івана <mark id="s9" data-seg="9">Ковальчук</mark>');
    expect(line).toMatch(/<a class="g-p-name" href="[^"]*\/persons\/1">Марія</u);
    // The record holds the line and the event.
    expect(blockOf(html, "4")).toContain("хрещення № 14, 1862");
  });

  it("opens the layout and selects the segment asked for", async () => {
    const html = await page(at(A, `/scans/n_1?seg=2`));
    expect(html).toContain('data-sel="2"');
    expect(html).toContain("v1 модель (fictional-seg 1)");
    expect(html).toContain("У цій розмітці тексту немає");
    // The persons read on another layout have no place here: they are in the last block.
    expect(blockOf(html, "rest")).toContain(">Марія<");
    expect(blockOf(html, "rest")).toContain("Без місця на цьому вигляді скана");
  });

  it("shows a scan without markup with its persons, and without an image when there is none", async () => {
    const html = await page(at(A, `/scans/n_2`));
    expect(html).toContain("Розмітки в цього скана немає.");
    expect(html).toContain("Зображення скана немає");
    expect(html).not.toContain("<img ");
    expect(html).toContain(">Тарас Петренко<");
  });

  it("loads the image of a scan from its address when the raw store has no file", async () => {
    const html = await page(at(A, `/scans/n_3`));
    expect(html).toContain('<img class="g-pic" src="https://example.org/n_3.jpg"');
    expect(html).toContain(`pic.addEventListener("error", () => scan.classList.add("img-failed"))`);
  });
});

describe("a scan read by two runs", () => {
  it("shows every reading by default, and each version alone on request", async () => {
    const html = await page(at(A, `/scans/n_4`));
    expect(html).toContain("усе прочитане (v2 + v3) · типова");
    expect(html).toContain("читання v2");
    expect(html).toContain("читання v3");
    expect(html).toContain(">Родился Олекса сынъ Дениса Вигаданого");
    expect(html).toContain(">умеръ Тимофій Вигаданий");
    // Both runs' persons stand in their lines: nobody is left without a place.
    expect(html).not.toContain('data-blk="rest"');
    expect(blockOf(html, String(two.firstLine))).toContain(">Олекса<");
    const third = await page(at(A, `/scans/n_4?layout=3`));
    expect(third).not.toContain(">Родился Олекса");
    expect(blockOf(third, "rest")).toContain(">Олекса<");
  });

  it("finds a line of the first reading and leads to the view of all readings", async () => {
    const html = await page(`${base}/search?q=Олекса&kind=segment&case=${encodeURIComponent(A)}`);
    expect(html).toContain(`/scans/n_4?seg=${String(two.firstLine)}"`);
    const scan = await page(at(A, `/scans/n_4?seg=${String(two.firstLine)}`));
    expect(scan).toContain(`data-sel="${String(two.firstLine)}"`);
    expect(scan).toContain(">умеръ Тимофій Вигаданий");
  });
});

describe("labels", () => {
  it("names a godmother «хрещена» and a tie on a person card without declension", async () => {
    const godmother = await page(at(A, `/ties`));
    expect(godmother).toContain(">хрещена<");
    const card = await page(at(A, `/persons/${String(ids.persons.child)}`));
    expect(card).not.toContain(" для ");
    expect(card).toMatch(/Марія — <a [^>]*>дитина<\/a> — <a [^>]*>Іван Ковальчук<\/a>/u);
    expect(card).toMatch(/<a [^>]*>Гнат Коваль<\/a> — <a [^>]*>хрещений<\/a> — Марія/u);
  });

  it("shows a date as it is written: a year as the year, without «exact»", async () => {
    const events = await page(at(A, "/events"));
    expect(events).toContain("<td>1874</td>");
    expect(events).toContain("<td>1862-03-04</td>");
    const birth = await page(at(A, `/persons/${String(two.first)}`));
    expect(birth).toContain("народження, 1874");
    const card = await page(at(A, `/events/${String(ids.events.baptism)}`));
    expect(card).not.toContain("exact");
    expect(card).toContain("<dd>1862-03-04</dd>");
  });
});

describe("search", () => {
  it("finds a Cyrillic surname in Latin letters in every case, with the card and the place", async () => {
    const html = await page(`${base}/search?q=Kowalczuk&kind=person`);
    expect(html).toContain(`/c/${encodeURIComponent(A)}/persons/${String(ids.persons.father)}"`);
    expect(html).toContain(`/c/${encodeURIComponent(B)}/persons/${String(ids.persons.father)}"`);
    expect(html).toContain("на скані n_1");
    const list = await page(`${base}/`);
    expect(list).toContain('action="/search"');
  });

  it("searches only the case it is asked from", async () => {
    const html = await page(`${base}/search?q=Kowalczuk&case=${encodeURIComponent(A)}`);
    expect(html).toContain(`/c/${encodeURIComponent(A)}/`);
    expect(html).not.toContain(`/c/${encodeURIComponent(B)}/persons`);
    expect(await status(`${base}/search?q=x&case=${EMPTY}`)).toBe(404);
    expect(await status(`${base}/search?q=x&kind=dog`)).toBe(404);
  });

  it("leads a line of text to its segment on the scan", async () => {
    const html = await page(`${base}/search?q=Восприемник&case=${encodeURIComponent(A)}`);
    expect(html).toContain(`/scans/n_1?seg=6"`);
  });

  it("builds the index again after Gortach writes a fix, and finds the new name", async () => {
    await page(`${base}/search?q=Ковальчук&case=${encodeURIComponent(A)}`);
    const fix = await fetch(at(A, `/scans/n_1/persons/${String(ids.persons.father)}/name`), {
      method: "POST",
      // The case has three runs (two read scan n_4): the father is of run 1.
      body: new URLSearchParams({
        given: "Іван",
        patronymic: "",
        surname: "Ковальський",
        run: "1",
        blk: "5",
      }),
      redirect: "manual",
    });
    expect(fix.status).toBe(303);
    const html = await page(`${base}/search?q=Ковальський&case=${encodeURIComponent(A)}`);
    expect(html).toContain("Пошуковий індекс відбудовано");
    expect(html).toContain(">Іван Ковальський<");
    const again = await page(`${base}/search?q=Ковальський&case=${encodeURIComponent(A)}`);
    expect(again).not.toContain("Пошуковий індекс відбудовано");
  });
  it("builds the index again after Gortach changes the text of a line, and finds it", async () => {
    await page(`${base}/search?q=Восприемник&case=${encodeURIComponent(A)}`);
    const edit = await fetch(at(A, `/scans/n_1/segments/6/text`), {
      method: "POST",
      body: new URLSearchParams({ text: "Восприемник Гнат Коваленко", run: "1", blk: "6" }),
      redirect: "manual",
    });
    expect(edit.status).toBe(303);
    const html = await page(
      `${base}/search?q=Коваленко&kind=segment&case=${encodeURIComponent(A)}`,
    );
    expect(html).toContain("Пошуковий індекс відбудовано");
    expect(html).toContain(`/scans/n_1?seg=6"`);
  });
});

describe("the command", () => {
  it("prints help without starting, and refuses a wrong port or option", () => {
    expect(parseGortachArgs(["--help"])).toEqual({ kind: "help" });
    for (const option of ["--root", "--workspace", "--port", "--ssh"])
      expect(GORTACH_HELP).toContain(option);
    expect(parseGortachArgs(["--port", "70000"])).toMatchObject({ kind: "error" });
    expect(parseGortachArgs(["--port", "x"])).toMatchObject({ kind: "error" });
    expect(parseGortachArgs(["--colour"])).toMatchObject({ kind: "error" });
    expect(parseGortachArgs(["--root", "cases", "--port", "0"])).toEqual({
      kind: "run",
      root: "cases",
      workspace: undefined,
      port: 0,
      ssh: undefined,
    });
    expect(parseGortachArgs([])).toMatchObject({ kind: "run", port: 8090 });
  });
});
