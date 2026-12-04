// Gortach: a local web application to review the result of indexing a case.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { openCaseDb } from "../indexing/db.ts";
import { REVIEW_STATUSES } from "../indexing/enums.ts";
import {
  findItem,
  fixName,
  listItems,
  listRuns,
  progress,
  recordErrorRate,
  recordedErrorRate,
  reopen,
  setStatus,
  type ItemFilter,
  type ReviewSet,
  type RunSummary,
} from "../indexing/review.ts";
import type { SearchCases, IndexStore } from "../search/cases.ts";
import { ENTRY_KINDS, type EntryKind } from "../search/index.ts";
import type { CaseCatalog, RawStore } from "../workspace/store.ts";
import { isRawName, wipeRaw } from "../workspace/store.ts";
import {
  eventCard,
  listEvents,
  listPersons,
  listPlaces,
  listScans,
  listTies,
  NotInBank,
  personCard,
  placeCard,
  scanImage,
  scanView,
  tieCard,
} from "./browse.ts";
import {
  eventCardPage,
  eventsListPage,
  personCardPage,
  personsListPage,
  placeCardPage,
  placesListPage,
  scanPage,
  scansListPage,
  searchPage,
  tieCardPage,
  tiesListPage,
} from "./browse-pages.ts";
import { findInCases } from "./find.ts";
import { isBrowseSection, type BrowseSection } from "./nav.ts";
import { caseHref, casePage, casesPage, errorPage, noDatabasePage } from "./pages.ts";

export interface GortachOptions {
  /** The cases: their banks and raw scans (a root folder or a workspace, see ../workspace/fs.ts). */
  readonly catalog: CaseCatalog;
  /** Where the search indexes of the cases are kept (see ../search/fs.ts for the disk one). */
  readonly indexes: IndexStore;
  readonly port: number;
  readonly host: string;
  /** The time of a reviewer's action (ISO), for the marks «checked by a human»; the clock by default. */
  readonly now?: () => string;
}

export interface Gortach {
  readonly port: number;
  close(): Promise<void>;
}

const SCAN_NAME = /^[\w.-]+\.jpg$/;
const WHOLE_NUMBER = /^\d+$/;
const TEXT = "text/html; charset=utf-8";

class NotFound extends Error {}

/** The time of an action: the clock given in the options, else the clock of the machine. */
function clock(options: GortachOptions): string {
  return options.now === undefined ? new Date().toISOString() : options.now();
}

function send(res: ServerResponse, status: number, type: string, body: string | Buffer): void {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}

function redirect(res: ServerResponse, location: string): void {
  res.writeHead(303, { location });
  res.end();
}

async function readForm(req: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > 100_000) throw new Error("the request is too large");
    chunks.push(buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

function setOf(route: string | undefined): ReviewSet | null {
  if (route === "doubts") return "doubt";
  if (route === "sample") return "sample";
  return null;
}

function whole(value: string | null | undefined): number | undefined {
  if (value === null || value === undefined || !WHOLE_NUMBER.test(value.trim())) return undefined;
  return Number(value.trim());
}

function filterOf(params: URLSearchParams, prefix: string): ItemFilter {
  const element = params.get(`${prefix}element`) ?? "";
  const status = params.get(`${prefix}status`) ?? "";
  return {
    ...(element === "" ? {} : { element }),
    ...(REVIEW_STATUSES.some((known) => known === status) ? { status } : {}),
  };
}

/** The run asked for (`run` parameter or field), the latest one when none is named. */
function chooseRun(runs: readonly RunSummary[], value: string | null | undefined): number | null {
  const latest = runs.at(-1);
  if (latest === undefined) return null;
  if (value === null || value === undefined || value === "") return latest.id;
  const id = whole(value);
  if (id === undefined || !runs.some((run) => run.id === id)) throw new NotFound();
  return id;
}

/** The run is named in links and forms only when the case has several. */
function shownRun(runs: readonly RunSummary[], run: number | null): number | null {
  return runs.length > 1 ? run : null;
}

function query(filter: ItemFilter, run: number | null): string {
  const params = new URLSearchParams();
  if (run !== null) params.set("run", String(run));
  if (filter.element !== undefined) params.set("element", filter.element);
  if (filter.status !== undefined) params.set("status", filter.status);
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}

/** Starts the server; every request opens the database of the case and closes it again. */
export async function startGortach(options: GortachOptions): Promise<Gortach> {
  const server = createServer((req, res) => {
    void handle(options, req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.end();
      } else if (error instanceof NotFound || error instanceof NotInBank) {
        send(res, 404, TEXT, errorPage("Не знайдено.", "/"));
      } else {
        const message = error instanceof Error ? error.message : String(error);
        send(res, 400, TEXT, errorPage(message, req.headers.referer ?? "/"));
      }
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(options.port, options.host, () => {
      resolve();
    });
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;
  return {
    port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
      }),
  };
}

async function handle(
  options: GortachOptions,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  let path: string[];
  try {
    path = url.pathname
      .split("/")
      .filter((part) => part !== "")
      .map(decodeURIComponent);
  } catch {
    throw new NotFound();
  }
  const method = req.method ?? "GET";
  if (path.length === 0 && method === "GET") {
    send(res, 200, TEXT, casesPage([...options.catalog.list()]));
    return;
  }
  if (path.length === 1 && path[0] === "search" && method === "GET") {
    send(res, 200, TEXT, search(options, url.searchParams));
    return;
  }
  const [prefix, caseName, section, ...rest] = path;
  if (prefix !== "c" || caseName === undefined || section === undefined) throw new NotFound();
  // Only a sub-folder of the root is a case: `..`, `/` and unknown names stop here.
  if (!options.catalog.list().includes(caseName)) throw new NotFound();
  const raw = options.catalog.raw(caseName);
  if (section === "raw" && method === "GET") {
    const file = rest[0];
    if (file === undefined || rest.length !== 1 || !SCAN_NAME.test(file) || !isRawName(file))
      throw new NotFound();
    if (!raw.has(file)) throw new NotFound();
    send(res, 200, "image/jpeg", Buffer.from(raw.read(file)));
    return;
  }
  if (section === "raw" && method === "POST" && rest.length === 1 && rest[0] === "wipe") {
    wipeRaw(raw);
    redirect(res, caseHref(caseName, "doubt"));
    return;
  }
  if (isBrowseSection(section)) {
    if (method !== "GET" || rest.length > 1) throw new NotFound();
    if (!options.catalog.hasBank(caseName)) {
      if (rest.length > 0) throw new NotFound();
      send(res, 200, TEXT, noDatabasePage(caseName));
      return;
    }
    const db = openCaseDb(options.catalog.bankPath(caseName));
    try {
      send(res, 200, TEXT, browse(db, raw, caseName, section, rest[0], url.searchParams));
    } finally {
      db.close();
    }
    return;
  }
  const set = setOf(section);
  if (set === null) throw new NotFound();
  // `openCaseDb` would create an empty database in a folder that has none.
  if (!options.catalog.hasBank(caseName)) {
    if (method !== "GET" || rest.length > 0) throw new NotFound();
    send(res, 200, TEXT, noDatabasePage(caseName));
    return;
  }
  const db = openCaseDb(options.catalog.bankPath(caseName));
  try {
    if (method === "GET" && rest.length === 0) {
      send(res, 200, TEXT, showCase(db, raw, caseName, set, url.searchParams));
    } else if (method === "POST") {
      const form = await readForm(req);
      const back = act(db, caseName, set, rest, form, clock(options));
      redirect(res, back);
    } else {
      throw new NotFound();
    }
  } finally {
    db.close();
  }
}

function showCase(
  db: DatabaseSync,
  raw: RawStore,
  caseName: string,
  set: ReviewSet,
  params: URLSearchParams,
): string {
  const filter = set === "doubt" ? filterOf(params, "") : {};
  const runs = listRuns(db);
  const run = chooseRun(runs, params.get("run"));
  // A case without runs has nothing to show: no run has the id 0.
  const runId = run ?? 0;
  return casePage({
    caseName,
    set,
    runs,
    run,
    items: listItems(db, set, runId, filter),
    doubts: progress(db, "doubt", runId),
    sample: progress(db, "sample", runId),
    filter,
    rawCount: raw.list().length,
    recorded: recordedErrorRate(db, runId),
    context: {
      caseName,
      filter,
      run: shownRun(runs, run),
      hasScan: (file) => raw.has(file),
    },
  });
}

/** Runs one action; returns where to go next. A failed action throws and changes nothing. */
function act(
  db: DatabaseSync,
  caseName: string,
  set: ReviewSet,
  rest: readonly string[],
  form: URLSearchParams,
  at: string,
): string {
  const filter = filterOf(form, "f_");
  const runs = listRuns(db);
  const run = chooseRun(runs, form.get("run"));
  if (run === null) throw new NotFound();
  const tab = caseHref(caseName, set, query(filter, shownRun(runs, run)));
  if (set === "sample" && rest.length === 1 && rest[0] === "rate") {
    recordErrorRate(db, run);
    return tab;
  }
  const id = whole(rest[0]);
  const action = rest[1];
  if (id === undefined || action === undefined || rest.length !== 2) throw new NotFound();
  const ref = { set, id } as const;
  if (findItem(db, ref, run) === undefined) throw new NotFound();
  const note = form.get("note") ?? undefined;
  switch (action) {
    case "status": {
      const status = form.get("status");
      if (status !== "confirmed" && status !== "unknown") throw new Error("невідомий стан");
      setStatus(db, ref, status, note);
      break;
    }
    case "fix": {
      const value = (form.get("value") ?? "").trim();
      // Saving the value as it is changes nothing: only a different value is a fix.
      if (value !== findItem(db, ref, run)?.currentValue) fixName(db, ref, value, at, note);
      break;
    }
    case "reopen":
      reopen(db, ref);
      break;
    default:
      throw new NotFound();
  }
  // No anchor: a reviewed item moves below the open ones, so the next open one is at the top.
  return tab;
}

/** A whole number from a parameter, the default when it is missing; anything else is not found. */
function wholeParam(value: string | null, fallback?: number): number | undefined {
  if (value === null || value === "") return fallback;
  const n = whole(value);
  if (n === undefined) throw new NotFound();
  return n;
}

/** A page of the browsing: a list (`id` missing) or a card. */
function browse(
  db: DatabaseSync,
  raw: RawStore,
  caseName: string,
  section: BrowseSection,
  id: string | undefined,
  params: URLSearchParams,
): string {
  if (id === undefined) {
    const page = wholeParam(params.get("page"), 1) ?? 1;
    switch (section) {
      case "scans":
        return scansListPage(caseName, listScans(db, page));
      case "persons":
        return personsListPage(caseName, listPersons(db, page));
      case "events":
        return eventsListPage(caseName, listEvents(db, page));
      case "ties":
        return tiesListPage(caseName, listTies(db, page));
      case "places":
        return placesListPage(caseName, listPlaces(db, page));
    }
  }
  const key = whole(id);
  if (key === undefined) throw new NotFound();
  switch (section) {
    case "scans": {
      const view = scanView(db, key, {
        version: wholeParam(params.get("layout")),
        segment: wholeParam(params.get("seg")),
      });
      return scanPage({ caseName, view, image: scanImage(view.scan, (file) => raw.has(file)) });
    }
    case "persons":
      return personCardPage(caseName, personCard(db, key));
    case "events":
      return eventCardPage(caseName, eventCard(db, key));
    case "ties":
      return tieCardPage(caseName, tieCard(db, key));
    case "places":
      return placeCardPage(caseName, placeCard(db, key));
  }
}

function kindOf(value: string | null): EntryKind | undefined {
  if (value === null || value === "") return undefined;
  const kind = ENTRY_KINDS.find((known) => known === value);
  if (kind === undefined) throw new NotFound();
  return kind;
}

/** The search page: all cases with banks, or the one named by `case`. */
function search(options: GortachOptions, params: URLSearchParams): string {
  const keys = options.catalog.list().filter((key) => options.catalog.hasBank(key));
  const caseParam = params.get("case");
  const caseName = caseParam === null || caseParam === "" ? undefined : caseParam;
  if (caseName !== undefined && !keys.includes(caseName)) throw new NotFound();
  const text = (params.get("q") ?? "").trim();
  const kind = kindOf(params.get("kind"));
  const cases: SearchCases = {
    keys,
    openBank: (key) => openCaseDb(options.catalog.bankPath(key)),
    indexes: options.indexes,
  };
  const result = text === "" ? null : findInCases(cases, { text, kind, case: caseName });
  return searchPage({ text, kind, caseName, result });
}
