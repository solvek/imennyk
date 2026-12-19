import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startGortach, type Gortach } from "../../src/gortach/server.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import { ingestReading } from "../../src/indexing/ingest.ts";
import { startRun } from "../../src/indexing/run.ts";
import { formatWorkspaceConfig } from "../../src/workspace/config.ts";
import { diskIndexStore } from "../../src/search/fs.ts";
import { loadWorkspace, workspaceCatalog } from "../../src/workspace/fs.ts";

const KEY = "ДАЖО-1-74-406";
const box = { x: 10, y: 10, w: 100, h: 15 };

let root: string;
let server: Gortach;
let base: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "gortach-ws-"));
  writeFileSync(join(root, "imennyk.yaml"), formatWorkspaceConfig({ raw: "scans" }));
  const db = openCaseDb(join(root, "cases", KEY, "bank.sqlite"));
  db.exec(
    "insert into scan (name, url, width, height) values ('603', 'https://example.org/603', 2000, 2000)",
  );
  const run = startRun(db, { startedAt: "2026-10-22T10:00:00Z", model: "test-model" });
  ingestReading(db, run, {
    scan: "603",
    year: 1912,
    places: [{ key: "v", name: "Вигадане", type: "settlement", box }],
    households: [
      {
        key: "h1",
        place: "v",
        members: [{ key: "t", head: true, given: "Тарас", surname: "Вигаданий", box }],
      },
    ],
    doubts: [{ element: "surname", person: "t", read: "Вигаданий", box }],
  });
  db.close();
  mkdirSync(join(root, "scans", KEY), { recursive: true });
  writeFileSync(join(root, "scans", KEY, "603.jpg"), "fake-jpeg");
  server = await startGortach({
    catalog: workspaceCatalog(loadWorkspace(root, "/home/nobody")),
    indexes: diskIndexStore((key) => join(root, "cases", key)),
    port: 0,
    host: "127.0.0.1",
  });
  base = `http://127.0.0.1:${String(server.port)}`;
});

afterAll(async () => {
  await server.close();
});

const href = (path: string): string => `${base}/c/${encodeURIComponent(KEY)}${path}`;

describe("Gortach over a workspace", () => {
  it("lists the cases of the folder of cases", async () => {
    const html = await (await fetch(`${base}/`)).text();
    expect(html).toContain(KEY);
  });

  it("shows the scan from the raw folder of the workspace", async () => {
    const html = await (await fetch(href("/scans/603"))).text();
    expect(html).toContain(`<img class="g-pic" src="/c/${encodeURIComponent(KEY)}/raw/603.jpg"`);
    expect(html).toContain("відкрити скан повністю");
    expect(html).not.toContain("скана немає в raw/");
    const scan = await fetch(href("/raw/603.jpg"));
    expect(scan.status).toBe(200);
    expect(await scan.text()).toBe("fake-jpeg");
  });

  it("wipes the raw scans of the case in the raw folder, and nothing else", async () => {
    const response = await fetch(href("/raw/wipe"), { method: "POST", redirect: "manual" });
    expect(response.status).toBe(303);
    expect(readdirSync(join(root, "scans", KEY))).toEqual([]);
    expect(existsSync(join(root, "cases", KEY, "bank.sqlite"))).toBe(true);
  });
});
