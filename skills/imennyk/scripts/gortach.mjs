// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  namePart
} from "./chunk-K6U5KG4W.mjs";
import {
  readRunErrorRate,
  writeRunErrorRate
} from "./chunk-2JJOF3UX.mjs";
import {
  REVIEW_STATUSES
} from "./chunk-2ESISUFS.mjs";
import {
  LAYOUT_ORIGINS,
  SEGMENT_KINDS,
  framePixels
} from "./chunk-QWSU7RHB.mjs";
import {
  ENTRY_KINDS,
  diskIndexStore,
  searchCases
} from "./chunk-CTP4E62N.mjs";
import {
  inTransaction,
  openCaseDb,
  selectRows
} from "./chunk-ENQLDBQW.mjs";
import {
  BANK_FILE,
  external_exports,
  folderCatalog,
  isRawName,
  localWorkspace,
  wipeRaw,
  workspaceCatalog
} from "./chunk-MPNXLOU2.mjs";

// src/gortach/cli.ts
import { hostname, userInfo } from "node:os";
import { dirname } from "node:path";

// src/gortach/command.ts
import { parseArgs } from "node:util";
var DEFAULT_PORT = 8090;
var GORTACH_HELP = `usage: gortach [--root DIR] [--workspace DIR] [--port N] [--ssh USER@HOST]
  A local web application to look through the banks of the cases: scans with their markup,
  people, events (households and records), ties, places, search over all cases, and the review
  of doubts and of the sample. It listens on 127.0.0.1 only and has no sign-in; from another
  machine reach it through an SSH tunnel (the command is printed on start).
  --root DIR        a folder whose sub-folders are cases (bank.sqlite and raw/ in each)
  --workspace DIR   the workspace (imennyk.yaml) when there is no --root; default: the one the
                    command runs in, else the current folder as --root
  --port N          the port, 0\u201365535 (default ${String(DEFAULT_PORT)}; 0 picks a free one)
  --ssh USER@HOST   the address for the tunnel command (default: this user and machine)
  --help            this text
  Opening a case applies new migrations to its bank. Search keeps an index beside each bank
  (<case folder>/.index/) and builds it again when the bank has changed.
  Exit codes: 0 help, 2 wrong arguments.`;
function parseGortachArgs(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        root: { type: "string" },
        workspace: { type: "string" },
        port: { type: "string" },
        ssh: { type: "string" },
        help: { type: "boolean", short: "h" }
      },
      allowPositionals: false
    }));
  } catch (error) {
    return { kind: "error", message: error instanceof Error ? error.message : String(error) };
  }
  if (values.help === true) return { kind: "help" };
  const portText = values.port ?? String(DEFAULT_PORT);
  const port = /^\d+$/.test(portText) ? Number(portText) : Number.NaN;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    return { kind: "error", message: `--port must be an integer from 0 to 65535, got ${portText}` };
  }
  return { kind: "run", root: values.root, workspace: values.workspace, port, ssh: values.ssh };
}

// src/gortach/server.ts
import { createServer } from "node:http";

// src/indexing/verification.ts
function markVerified(db, kind, id, at) {
  db.prepare(
    `insert into verification (kind, entity_id, checked_at) values (?, ?, ?)
       on conflict (kind, entity_id) do update set checked_at = excluded.checked_at`
  ).run(kind, id, at);
}
function verifiedAmong(db, kind, ids) {
  if (ids.length === 0) return /* @__PURE__ */ new Set();
  const rows = selectRows(
    db,
    external_exports.object({ entity_id: external_exports.number() }),
    `select entity_id from verification where kind = ? and entity_id in (${ids.map(() => "?").join(", ")})`,
    [kind, ...ids]
  );
  return new Set(rows.map((row2) => row2.entity_id));
}

// src/indexing/review.ts
var NAME_COLUMNS = ["given", "patronymic", "surname"];
function isNameColumn(value) {
  return NAME_COLUMNS.some((column) => column === value);
}
function reviewTone(status) {
  if (status === "confirmed") return "ok";
  if (status === "open") return null;
  return "error";
}
var itemRow = external_exports.object({
  id: external_exports.number(),
  rank: external_exports.number().nullable(),
  scan: external_exports.string(),
  scan_id: external_exports.number(),
  segment_id: external_exports.number().nullable(),
  url: external_exports.string(),
  width: external_exports.number(),
  height: external_exports.number(),
  x0: external_exports.number().nullable(),
  y0: external_exports.number().nullable(),
  x1: external_exports.number().nullable(),
  y1: external_exports.number().nullable(),
  person_id: external_exports.number().nullable(),
  run_id: external_exports.number(),
  element: external_exports.string(),
  read_text: external_exports.string().nullable(),
  variants: external_exports.string().nullable(),
  agent_note: external_exports.string().nullable(),
  status: external_exports.string(),
  note: external_exports.string().nullable(),
  current_value: external_exports.string().nullable()
});
var DOUBT_SQL = `
  select d.id, null as rank, s.name as scan, s.id as scan_id, d.segment_id, s.url, s.width, s.height, g.x0, g.y0, g.x1, g.y1,
         d.person_id, d.run_id, d.element, d.read_text, d.variants, d.note as agent_note,
         d.status, d.resolution as note,
         case d.element when 'given' then p.given when 'patronymic' then p.patronymic
                        when 'surname' then p.surname end as current_value
    from doubt d
    join scan s on s.id = d.scan_id
    left join segment g on g.id = d.segment_id
    left join person p on p.id = d.person_id`;
var SAMPLE_SQL = `
  select sm.id, sm.rank, s.name as scan, s.id as scan_id, m.segment_id, s.url, s.width, s.height, g.x0, g.y0, g.x1, g.y1,
         m.person_id, m.run_id, 'surname' as element, coalesce(sm.read_text, m.text) as read_text,
         null as variants, null as agent_note, sm.status, sm.note, m.text as current_value
    from sample sm
    join name_mention m on m.id = sm.name_mention_id
    join scan s on s.id = m.scan_id
    left join segment g on g.id = m.segment_id`;
function itemSql(set) {
  return set === "doubt" ? DOUBT_SQL : SAMPLE_SQL;
}
function toStatus(value) {
  const status = REVIEW_STATUSES.find((candidate) => candidate === value);
  if (status === void 0) throw new Error(`unknown review status \xAB${value}\xBB`);
  return status;
}
function toItem(set, row2) {
  const editable = row2.person_id !== null && (set === "sample" || isNameColumn(row2.element));
  return {
    set,
    id: row2.id,
    rank: row2.rank,
    scan: row2.scan,
    scanId: row2.scan_id,
    segmentId: row2.segment_id,
    url: row2.url,
    scanFile: `${row2.scan}.jpg`,
    scanWidth: row2.width,
    scanHeight: row2.height,
    box: row2.x0 === null || row2.y0 === null || row2.x1 === null || row2.y1 === null ? null : framePixels({ x0: row2.x0, y0: row2.y0, x1: row2.x1, y1: row2.y1 }, row2.width, row2.height),
    personId: row2.person_id,
    element: row2.element,
    readText: row2.read_text,
    variants: row2.variants,
    agentNote: row2.agent_note,
    status: toStatus(row2.status),
    note: row2.note,
    currentValue: row2.current_value,
    editable
  };
}
function listItems(db, set, runId, filter = {}) {
  const orderColumn = set === "doubt" ? "d.id" : "sm.rank";
  const statusColumn = set === "doubt" ? "d.status" : "sm.status";
  const elementColumn = set === "doubt" ? "d.element" : "'surname'";
  const runColumn = set === "doubt" ? "d.run_id" : "sm.run_id";
  const params = [runId];
  const where = [`${runColumn} = ?`];
  if (filter.element !== void 0) {
    where.push(`${elementColumn} = ?`);
    params.push(filter.element);
  }
  if (filter.status !== void 0) {
    where.push(`${statusColumn} = ?`);
    params.push(filter.status);
  }
  if (filter.scanId !== void 0) {
    where.push("s.id = ?");
    params.push(filter.scanId);
  }
  const sql = `${itemSql(set)}
    where ${where.join(" and ")}
    order by (${statusColumn} <> 'open'), ${orderColumn}`;
  return selectRows(db, itemRow, sql, params).map((row2) => toItem(set, row2));
}
function getItem(db, ref) {
  const idColumn = ref.set === "doubt" ? "d.id" : "sm.id";
  const row2 = selectRows(db, itemRow, `${itemSql(ref.set)} where ${idColumn} = ?`, [ref.id])[0];
  if (row2 === void 0) throw new Error(`no ${ref.set} ${String(ref.id)}`);
  return { item: toItem(ref.set, row2), runId: row2.run_id };
}
function findItem(db, ref, runId) {
  try {
    const found = getItem(db, ref);
    return found.runId === runId ? found.item : void 0;
  } catch {
    return void 0;
  }
}
var runSummaryRow = external_exports.object({
  id: external_exports.number(),
  model: external_exports.string(),
  note: external_exports.string().nullable(),
  started_at: external_exports.string()
});
function listRuns(db) {
  return selectRows(
    db,
    runSummaryRow,
    "select id, model, note, started_at from run order by id"
  ).map((row2) => ({ id: row2.id, model: row2.model, note: row2.note, startedAt: row2.started_at }));
}
var progressRow = external_exports.object({ element: external_exports.string(), total: external_exports.number(), reviewed: external_exports.number() });
function progress(db, set, runId) {
  const sql = set === "doubt" ? `select element, count(*) as total, coalesce(sum(status <> 'open'), 0) as reviewed
           from doubt where run_id = ? group by element order by element` : `select 'surname' as element, count(*) as total, coalesce(sum(status <> 'open'), 0) as reviewed
           from sample where run_id = ? having count(*) > 0`;
  const byElement = selectRows(db, progressRow, sql, [runId]);
  return {
    total: byElement.reduce((sum, row2) => sum + row2.total, 0),
    reviewed: byElement.reduce((sum, row2) => sum + row2.reviewed, 0),
    byElement
  };
}
function cleanNote(note) {
  const trimmed = note?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}
function writeStatus(db, ref, status, note) {
  if (ref.set === "doubt") {
    db.prepare("update doubt set status = ?, resolution = ? where id = ?").run(
      status,
      note,
      ref.id
    );
    return;
  }
  db.prepare(
    `update sample set read_text = coalesce(read_text, (select text from name_mention where id = name_mention_id))
      where id = ?`
  ).run(ref.id);
  db.prepare("update sample set status = ?, note = ? where id = ?").run(status, note, ref.id);
}
function setStatus(db, ref, status, note) {
  inTransaction(db, () => {
    getItem(db, ref);
    writeStatus(db, ref, status, cleanNote(note));
  });
}
function reopen(db, ref) {
  inTransaction(db, () => {
    getItem(db, ref);
    if (ref.set === "doubt") {
      db.prepare("update doubt set status = 'open', resolution = null where id = ?").run(ref.id);
    } else {
      db.prepare("update sample set status = 'open', note = null where id = ?").run(ref.id);
    }
  });
}
var itemIdRow = external_exports.object({ id: external_exports.number() });
function personItems(db, personId, status) {
  const doubts = selectRows(
    db,
    itemIdRow,
    "select id from doubt where person_id = ? and status = ? order by id",
    [personId, status]
  ).map((row2) => ({ set: "doubt", id: row2.id }));
  const sample = selectRows(
    db,
    itemIdRow,
    `select s.id from sample s join name_mention m on m.id = s.name_mention_id
      where m.person_id = ? and s.status = ? order by s.id`,
    [personId, status]
  ).map((row2) => ({ set: "sample", id: row2.id }));
  return [...doubts, ...sample];
}
function checkPerson(db, personId, on, at) {
  return inTransaction(db, () => {
    const person = db.prepare("select 1 from person where id = ?").get(personId);
    if (person === void 0) throw new Error(`no person ${String(personId)}`);
    if (on) {
      markVerified(db, "person", personId, at);
      const open = personItems(db, personId, "open");
      for (const ref of open) writeStatus(db, ref, "confirmed", null);
      return open;
    }
    db.prepare("delete from verification where kind = 'person' and entity_id = ?").run(personId);
    const confirmed = personItems(db, personId, "confirmed");
    for (const ref of confirmed) {
      if (ref.set === "doubt")
        db.prepare("update doubt set status = 'open', resolution = null where id = ?").run(ref.id);
      else db.prepare("update sample set status = 'open', note = null where id = ?").run(ref.id);
    }
    return confirmed;
  });
}
function nameValue(value) {
  const parsed = namePart.safeParse(value.trim());
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.message).join("; "));
  }
  return parsed.data;
}
var personRunRow = external_exports.object({ run_id: external_exports.number() });
function fixPersonNames(db, personId, changes, at, note) {
  const person = selectRows(db, personRunRow, "select run_id from person where id = ?", [
    personId
  ])[0];
  if (person === void 0) throw new Error(`no person ${String(personId)}`);
  const planned = changes.map((change) => {
    const value = nameValue(change.value);
    if (change.item === void 0) return { ...change, value, found: void 0 };
    const found = getItem(db, change.item);
    const column = change.item.set === "sample" ? "surname" : found.item.element;
    if (!found.item.editable || found.item.personId !== personId || column !== change.part) {
      throw new Error("only the given name, patronymic and surname can be fixed by a value");
    }
    return { ...change, value, found };
  });
  inTransaction(db, () => {
    for (const change of planned) {
      const runId = change.found?.runId ?? person.run_id;
      if (change.item?.set === "sample" && change.found !== void 0)
        writeStatus(db, change.item, change.found.item.status, change.found.item.note);
      db.prepare(`update person set ${change.part} = ? where id = ?`).run(change.value, personId);
      db.prepare(
        "update name_mention set text = ? where person_id = ? and kind = ? and run_id = ?"
      ).run(change.value, personId, change.part, runId);
      if (change.item !== void 0) writeStatus(db, change.item, "fixed", cleanNote(note));
    }
    markVerified(db, "person", personId, at);
  });
}
function setSegmentText(db, segmentId, text) {
  const value = text.trim();
  if (value === "") throw new Error("the text of a segment cannot be empty");
  const row2 = selectRows(
    db,
    external_exports.object({ text: external_exports.string().nullable() }),
    "select text from segment where id = ?",
    [segmentId]
  )[0];
  if (row2 === void 0) throw new Error(`no segment ${String(segmentId)}`);
  if (row2.text === value) throw new Error("the text is the same: nothing to change");
  db.prepare("update segment set text = ? where id = ?").run(value, segmentId);
}
function errorRate(db, runId) {
  const rows = selectRows(
    db,
    external_exports.object({ status: external_exports.string() }),
    "select status from sample where run_id = ?",
    [runId]
  );
  if (rows.length === 0) throw new Error("the sample is not built yet");
  const errors = rows.filter((row2) => reviewTone(row2.status) === "error").length;
  return {
    runId,
    size: rows.length,
    errors,
    percent: Math.round(errors / rows.length * 1e3) / 10
  };
}
function recordErrorRate(db, runId) {
  return inTransaction(db, () => {
    for (const item of listItems(db, "sample", runId, { status: "open" })) {
      writeStatus(db, { set: "sample", id: item.id }, "confirmed", null);
    }
    const rate = errorRate(db, runId);
    writeRunErrorRate(db, rate.runId, rate);
    return rate;
  });
}
function recordedErrorRate(db, runId) {
  try {
    errorRate(db, runId);
  } catch {
    return null;
  }
  return readRunErrorRate(db, runId);
}

// src/gortach/browse.ts
var PAGE_SIZE = 50;
var PLACE_LIST_LIMIT = 200;
var NotInBank = class extends Error {
};
var count = external_exports.object({ n: external_exports.number() });
function total(db, table2) {
  return selectRows(db, count, `select count(*) as n from ${table2}`)[0]?.n ?? 0;
}
function pageOf(totalRows, page2) {
  const pages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  if (!Number.isInteger(page2) || page2 < 1 || page2 > pages) throw new NotInBank();
  return { page: page2, pages, offset: (page2 - 1) * PAGE_SIZE };
}
function personLabel(parts) {
  const name = [parts.given, parts.patronymic, parts.surname].filter((part) => part !== null && part !== "").join(" ");
  return name === "" ? "(\u0431\u0435\u0437 \u0456\u043C\u0435\u043D\u0456)" : name;
}
function placeholders(values) {
  return values.map(() => "?").join(", ");
}
function countsBy(db, table2, column, ids) {
  if (ids.length === 0) return /* @__PURE__ */ new Map();
  const rows = selectRows(
    db,
    external_exports.object({ key: external_exports.number(), n: external_exports.number() }),
    `select ${column} as key, count(*) as n from ${table2} where ${column} in (${placeholders(ids)}) group by ${column}`,
    ids
  );
  return new Map(rows.map((row2) => [row2.key, row2.n]));
}
var layoutRow = external_exports.object({
  id: external_exports.number(),
  scan_id: external_exports.number(),
  version: external_exports.number(),
  origin: external_exports.enum(LAYOUT_ORIGINS),
  tool: external_exports.string().nullable(),
  created_at: external_exports.string()
});
var segmentRefRow = external_exports.object({
  id: external_exports.number(),
  kind: external_exports.enum(SEGMENT_KINDS),
  parent_id: external_exports.number().nullable(),
  text: external_exports.string().nullable(),
  layout_id: external_exports.number(),
  version: external_exports.number(),
  origin: external_exports.enum(LAYOUT_ORIGINS)
});
function segmentRow(db, id) {
  return selectRows(
    db,
    segmentRefRow,
    `select g.id, g.kind, g.parent_id, g.text, g.layout_id, l.version, l.origin
       from segment g join layout l on l.id = g.layout_id where g.id = ?`,
    [id]
  )[0];
}
function segmentRef(db, id) {
  if (id === null) return null;
  const own = segmentRow(db, id);
  if (own === void 0) return null;
  let text = own.text;
  let parent = own.parent_id;
  for (let depth = 0; text === null && parent !== null && depth < 8; depth += 1) {
    const up = segmentRow(db, parent);
    if (up === void 0) break;
    text = up.text;
    parent = up.parent_id;
  }
  return {
    id: own.id,
    kind: own.kind,
    layout: { id: own.layout_id, version: own.version, origin: own.origin },
    text
  };
}
var NUMBER = /^\d+$/u;
function compareScanNames(a, b) {
  const an = NUMBER.test(a);
  const bn = NUMBER.test(b);
  if (an && bn) {
    const byValue = Number(a) - Number(b);
    if (byValue !== 0) return byValue;
  } else if (an !== bn) {
    return an ? -1 : 1;
  }
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
function scanOrder(db) {
  return selectRows(db, external_exports.object({ id: external_exports.number(), name: external_exports.string() }), "select id, name from scan").toSorted((a, b) => compareScanNames(a.name, b.name) || a.id - b.id).map((row2) => ({ id: row2.id, name: row2.name }));
}
function listScans(db, page2) {
  const order = scanOrder(db);
  const at = pageOf(order.length, page2);
  const ids = order.slice(at.offset, at.offset + PAGE_SIZE).map((scan) => scan.id);
  const rows = new Map(
    (ids.length === 0 ? [] : selectRows(
      db,
      external_exports.object({
        id: external_exports.number(),
        name: external_exports.string(),
        url: external_exports.string(),
        width: external_exports.number(),
        height: external_exports.number()
      }),
      `select id, name, url, width, height from scan where id in (${placeholders(ids)})`,
      ids
    )).map((row2) => [row2.id, row2])
  );
  const persons = countsBy(db, "person", "scan_id", ids);
  const events = countsBy(db, "event", "scan_id", ids);
  const layouts = countsBy(db, "layout", "scan_id", ids);
  return {
    items: ids.flatMap((id) => {
      const row2 = rows.get(id);
      return row2 === void 0 ? [] : [
        {
          ...row2,
          persons: persons.get(id) ?? 0,
          events: events.get(id) ?? 0,
          layouts: layouts.get(id) ?? 0
        }
      ];
    }),
    total: order.length,
    page: at.page,
    pages: at.pages
  };
}
var personListRow = external_exports.object({
  id: external_exports.number(),
  given: external_exports.string().nullable(),
  patronymic: external_exports.string().nullable(),
  surname: external_exports.string().nullable(),
  gender: external_exports.string().nullable(),
  age: external_exports.string().nullable(),
  scan_id: external_exports.number(),
  scan_name: external_exports.string(),
  event_id: external_exports.number().nullable(),
  event_type: external_exports.string().nullable(),
  event_year: external_exports.number().nullable(),
  event_number: external_exports.string().nullable()
});
var PERSON_SELECT = `
  select p.id, p.given, p.patronymic, p.surname, p.gender, p.age, p.scan_id, s.name as scan_name,
         e.id as event_id, e.type as event_type, e.year as event_year, e.number as event_number
    from person p
    join scan s on s.id = p.scan_id
    left join event e on e.id = p.event_id`;
function toPersonRow(row2) {
  return {
    id: row2.id,
    label: personLabel(row2),
    gender: row2.gender,
    age: row2.age,
    scan: { id: row2.scan_id, name: row2.scan_name },
    event: row2.event_id === null || row2.event_type === null ? null : {
      id: row2.event_id,
      type: row2.event_type,
      year: row2.event_year,
      number: row2.event_number
    }
  };
}
function listPersons(db, page2) {
  const all = total(db, "person");
  const at = pageOf(all, page2);
  const rows = selectRows(db, personListRow, `${PERSON_SELECT} order by p.id limit ? offset ?`, [
    PAGE_SIZE,
    at.offset
  ]);
  return { items: rows.map(toPersonRow), total: all, page: at.page, pages: at.pages };
}
var eventListRow = external_exports.object({
  id: external_exports.number(),
  type: external_exports.string(),
  year: external_exports.number().nullable(),
  date_from: external_exports.string().nullable(),
  date_to: external_exports.string().nullable(),
  date_qual: external_exports.string().nullable(),
  number: external_exports.string().nullable(),
  place: external_exports.string().nullable(),
  main_id: external_exports.number().nullable(),
  given: external_exports.string().nullable(),
  patronymic: external_exports.string().nullable(),
  surname: external_exports.string().nullable(),
  scan_id: external_exports.number(),
  scan_name: external_exports.string()
});
function listEvents(db, page2) {
  const all = total(db, "event");
  const at = pageOf(all, page2);
  const rows = selectRows(
    db,
    eventListRow,
    `select e.id, e.type, e.year, e.date_from, e.date_to, e.date_qual, e.number, pl.name as place, m.id as main_id,
            m.given, m.patronymic, m.surname, e.scan_id, s.name as scan_name
       from event e
       join scan s on s.id = e.scan_id
       left join place pl on pl.id = e.place_id
       left join person m on m.id = e.main_person_id
      order by e.id limit ? offset ?`,
    [PAGE_SIZE, at.offset]
  );
  const members = countsBy(
    db,
    "person",
    "event_id",
    rows.map((row2) => row2.id)
  );
  return {
    items: rows.map((row2) => ({
      id: row2.id,
      type: row2.type,
      year: row2.year,
      dateFrom: row2.date_from,
      dateTo: row2.date_to,
      dateQual: row2.date_qual,
      number: row2.number,
      place: row2.place,
      main: row2.main_id === null ? null : { id: row2.main_id, label: personLabel(row2) },
      members: members.get(row2.id) ?? 0,
      scan: { id: row2.scan_id, name: row2.scan_name }
    })),
    total: all,
    page: at.page,
    pages: at.pages
  };
}
var tieListRow = external_exports.object({
  id: external_exports.number(),
  type: external_exports.string(),
  relation: external_exports.string().nullable(),
  up: external_exports.number().nullable(),
  down: external_exports.number().nullable(),
  event_id: external_exports.number().nullable(),
  segment_id: external_exports.number().nullable(),
  scan_id: external_exports.number(),
  scan_name: external_exports.string(),
  person_id: external_exports.number(),
  p_gender: external_exports.string().nullable(),
  p_given: external_exports.string().nullable(),
  p_patronymic: external_exports.string().nullable(),
  p_surname: external_exports.string().nullable(),
  other_id: external_exports.number(),
  o_given: external_exports.string().nullable(),
  o_patronymic: external_exports.string().nullable(),
  o_surname: external_exports.string().nullable()
});
var TIE_SELECT = `
  select t.id, t.type, t.relation, t.up, t.down, t.event_id, t.segment_id, t.scan_id,
         s.name as scan_name,
         t.person_id, p.gender as p_gender, p.given as p_given, p.patronymic as p_patronymic, p.surname as p_surname,
         t.other_id, o.given as o_given, o.patronymic as o_patronymic, o.surname as o_surname
    from tie t
    join scan s on s.id = t.scan_id
    join person p on p.id = t.person_id
    join person o on o.id = t.other_id`;
function toTieRow(row2) {
  return {
    id: row2.id,
    type: row2.type,
    relation: row2.relation,
    person: {
      id: row2.person_id,
      label: personLabel({
        given: row2.p_given,
        patronymic: row2.p_patronymic,
        surname: row2.p_surname
      })
    },
    personGender: row2.p_gender,
    other: {
      id: row2.other_id,
      label: personLabel({
        given: row2.o_given,
        patronymic: row2.o_patronymic,
        surname: row2.o_surname
      })
    },
    event: row2.event_id,
    scan: { id: row2.scan_id, name: row2.scan_name }
  };
}
function listTies(db, page2) {
  const all = total(db, "tie");
  const at = pageOf(all, page2);
  const rows = selectRows(db, tieListRow, `${TIE_SELECT} order by t.id limit ? offset ?`, [
    PAGE_SIZE,
    at.offset
  ]);
  return { items: rows.map(toTieRow), total: all, page: at.page, pages: at.pages };
}
function listPlaces(db, page2) {
  const all = total(db, "place");
  const at = pageOf(all, page2);
  const rows = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      name: external_exports.string(),
      type: external_exports.string().nullable(),
      scan_id: external_exports.number(),
      scan_name: external_exports.string()
    }),
    `select pl.id, pl.name, pl.type, pl.scan_id, s.name as scan_name
       from place pl join scan s on s.id = pl.scan_id order by pl.id limit ? offset ?`,
    [PAGE_SIZE, at.offset]
  );
  const ids = rows.map((row2) => row2.id);
  const persons = countsBy(db, "person", "place_id", ids);
  const events = countsBy(db, "event", "place_id", ids);
  return {
    items: rows.map((row2) => ({
      id: row2.id,
      name: row2.name,
      type: row2.type,
      scan: { id: row2.scan_id, name: row2.scan_name },
      persons: persons.get(row2.id) ?? 0,
      events: events.get(row2.id) ?? 0
    })),
    total: all,
    page: at.page,
    pages: at.pages
  };
}
function attributes(db, column, id) {
  return selectRows(
    db,
    external_exports.object({ type: external_exports.string(), value: external_exports.string() }),
    `select type, value from attribute where ${column} = ? order by id`,
    [id]
  );
}
function scanRef(db, id) {
  const row2 = selectRows(
    db,
    external_exports.object({ id: external_exports.number(), name: external_exports.string() }),
    "select id, name from scan where id = ?",
    [id]
  )[0];
  if (row2 === void 0) throw new NotInBank();
  return row2;
}
function eventRef(db, id) {
  if (id === null) return null;
  return selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      type: external_exports.string(),
      year: external_exports.number().nullable(),
      number: external_exports.string().nullable()
    }),
    "select id, type, year, number from event where id = ?",
    [id]
  )[0] ?? null;
}
function placeRef(db, id) {
  if (id === null) return null;
  return selectRows(
    db,
    external_exports.object({ id: external_exports.number(), name: external_exports.string(), type: external_exports.string().nullable() }),
    "select id, name, type from place where id = ?",
    [id]
  )[0] ?? null;
}
var nameRow = external_exports.object({
  id: external_exports.number(),
  given: external_exports.string().nullable(),
  patronymic: external_exports.string().nullable(),
  surname: external_exports.string().nullable()
});
function personRef(db, id) {
  if (id === null) return null;
  const row2 = selectRows(
    db,
    nameRow,
    "select id, given, patronymic, surname from person where id = ?",
    [id]
  )[0];
  return row2 === void 0 ? null : { id: row2.id, label: personLabel(row2) };
}
function personRefs(db, where, params, limit) {
  return selectRows(
    db,
    nameRow,
    `select id, given, patronymic, surname from person where ${where} order by id${limit === void 0 ? "" : ` limit ${String(limit)}`}`,
    params
  ).map((row2) => ({ id: row2.id, label: personLabel(row2) }));
}
function personCard(db, id) {
  const row2 = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      run_id: external_exports.number(),
      scan_id: external_exports.number(),
      segment_id: external_exports.number().nullable(),
      gender: external_exports.string().nullable(),
      given: external_exports.string().nullable(),
      patronymic: external_exports.string().nullable(),
      surname: external_exports.string().nullable(),
      age: external_exports.string().nullable(),
      birth_from: external_exports.number().nullable(),
      birth_to: external_exports.number().nullable(),
      birth_qual: external_exports.string().nullable(),
      event_id: external_exports.number().nullable(),
      place_id: external_exports.number().nullable()
    }),
    "select * from person where id = ?",
    [id]
  )[0];
  if (row2 === void 0) throw new NotInBank();
  const ties = selectRows(
    db,
    tieListRow,
    `${TIE_SELECT} where t.person_id = ? or t.other_id = ? order by t.id`,
    [id, id]
  ).map((tie) => {
    const shown = toTieRow(tie);
    const side = tie.person_id === id ? "person" : "other";
    return {
      id: tie.id,
      type: tie.type,
      relation: tie.relation,
      side,
      other: side === "person" ? shown.other : shown.person,
      personGender: tie.p_gender,
      event: tie.event_id
    };
  });
  const mentions = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      kind: external_exports.string(),
      text: external_exports.string(),
      segment_id: external_exports.number().nullable()
    }),
    "select id, kind, text, segment_id from name_mention where person_id = ? order by id",
    [id]
  ).map((m) => ({ id: m.id, kind: m.kind, text: m.text, segment: segmentRef(db, m.segment_id) }));
  const doubts = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      element: external_exports.string(),
      read_text: external_exports.string().nullable(),
      variants: external_exports.string().nullable(),
      status: external_exports.string(),
      run_id: external_exports.number()
    }),
    "select id, element, read_text, variants, status, run_id from doubt where person_id = ? order by id",
    [id]
  ).map((d) => ({
    id: d.id,
    element: d.element,
    readText: d.read_text,
    variants: d.variants,
    status: d.status,
    run: d.run_id
  }));
  return {
    id: row2.id,
    label: personLabel(row2),
    given: row2.given,
    patronymic: row2.patronymic,
    surname: row2.surname,
    gender: row2.gender,
    age: row2.age,
    birth: { from: row2.birth_from, to: row2.birth_to, qual: row2.birth_qual },
    run: row2.run_id,
    scan: scanRef(db, row2.scan_id),
    segment: segmentRef(db, row2.segment_id),
    event: eventRef(db, row2.event_id),
    place: placeRef(db, row2.place_id),
    ties,
    mentions,
    doubts,
    attributes: attributes(db, "person_id", id)
  };
}
function eventCard(db, id) {
  const row2 = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      run_id: external_exports.number(),
      scan_id: external_exports.number(),
      segment_id: external_exports.number().nullable(),
      type: external_exports.string(),
      main_person_id: external_exports.number().nullable(),
      year: external_exports.number().nullable(),
      place_id: external_exports.number().nullable(),
      number: external_exports.string().nullable(),
      key: external_exports.string().nullable(),
      date_from: external_exports.string().nullable(),
      date_to: external_exports.string().nullable(),
      date_qual: external_exports.string().nullable(),
      reg_date: external_exports.string().nullable()
    }),
    `select id, run_id, scan_id, segment_id, type, main_person_id, year, place_id, number, key,
            date_from, date_to, date_qual, reg_date
       from event where id = ?`,
    [id]
  )[0];
  if (row2 === void 0) throw new NotInBank();
  return {
    id: row2.id,
    type: row2.type,
    year: row2.year,
    dateFrom: row2.date_from,
    dateTo: row2.date_to,
    dateQual: row2.date_qual,
    regDate: row2.reg_date,
    number: row2.number,
    key: row2.key,
    run: row2.run_id,
    scan: scanRef(db, row2.scan_id),
    segment: segmentRef(db, row2.segment_id),
    place: placeRef(db, row2.place_id),
    main: personRef(db, row2.main_person_id),
    members: personRefs(db, "event_id = ?", [id]),
    ties: selectRows(db, tieListRow, `${TIE_SELECT} where t.event_id = ? order by t.id`, [id]).map(
      toTieRow
    ),
    attributes: attributes(db, "event_id", id)
  };
}
function tieCard(db, id) {
  const row2 = selectRows(db, tieListRow, `${TIE_SELECT} where t.id = ?`, [id])[0];
  if (row2 === void 0) throw new NotInBank();
  return {
    ...toTieRow(row2),
    up: row2.up,
    down: row2.down,
    segment: segmentRef(db, row2.segment_id),
    eventRef: eventRef(db, row2.event_id),
    attributes: attributes(db, "tie_id", id)
  };
}
function placeCard(db, id) {
  const row2 = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      scan_id: external_exports.number(),
      segment_id: external_exports.number().nullable(),
      name: external_exports.string(),
      type: external_exports.string().nullable()
    }),
    "select id, scan_id, segment_id, name, type from place where id = ?",
    [id]
  )[0];
  if (row2 === void 0) throw new NotInBank();
  const persons = countsBy(db, "person", "place_id", [id]).get(id) ?? 0;
  const events = countsBy(db, "event", "place_id", [id]).get(id) ?? 0;
  return {
    id: row2.id,
    name: row2.name,
    type: row2.type,
    scan: scanRef(db, row2.scan_id),
    segment: segmentRef(db, row2.segment_id),
    persons: { items: personRefs(db, "place_id = ?", [id], PLACE_LIST_LIMIT), total: persons },
    events: {
      items: selectRows(
        db,
        external_exports.object({
          id: external_exports.number(),
          type: external_exports.string(),
          year: external_exports.number().nullable(),
          number: external_exports.string().nullable()
        }),
        `select id, type, year, number from event where place_id = ? order by id limit ${String(PLACE_LIST_LIMIT)}`,
        [id]
      ),
      total: events
    },
    attributes: attributes(db, "place_id", id)
  };
}
var ORIGIN_RANK = { reading: 0, model: 1, manual: 2 };
function defaultLayouts(layouts) {
  const readings = layouts.filter((l) => l.origin === "reading");
  if (readings.length > 0) return readings.toSorted((a, b) => a.version - b.version);
  const latest = layouts.toSorted(
    (a, b) => ORIGIN_RANK[a.origin] - ORIGIN_RANK[b.origin] || b.version - a.version
  )[0];
  return latest === void 0 ? [] : [latest];
}
var pointList = external_exports.array(external_exports.tuple([external_exports.number(), external_exports.number()])).min(3);
function scanLayouts(db, scanId) {
  const rows = selectRows(
    db,
    layoutRow,
    "select * from layout where scan_id = ? order by version",
    [scanId]
  );
  const segments = countsBy(
    db,
    "segment",
    "layout_id",
    rows.map((row2) => row2.id)
  );
  return rows.map((row2) => ({
    id: row2.id,
    version: row2.version,
    origin: row2.origin,
    tool: row2.tool,
    createdAt: row2.created_at,
    segments: segments.get(row2.id) ?? 0
  }));
}
var LINK_TABLES = [
  ["person", "person", "id"],
  ["event", "event", "null"],
  ["tie", "tie", "null"],
  ["place", "place", "null"],
  ["mention", "name_mention", "person_id"],
  ["doubt", "doubt", "person_id"],
  ["attribute", "attribute", "person_id"]
];
function segmentLinks(db, layoutId) {
  const links = /* @__PURE__ */ new Map();
  const row2 = external_exports.object({ id: external_exports.number(), segment_id: external_exports.number(), person: external_exports.number().nullable() });
  for (const [kind, table2, person] of LINK_TABLES) {
    const rows = selectRows(
      db,
      row2,
      `select id, segment_id, ${person} as person from ${table2}
        where segment_id in (select id from segment where layout_id = ?) order by id`,
      [layoutId]
    );
    for (const r of rows) {
      const list = links.get(r.segment_id) ?? [];
      list.push({ kind, id: r.id, person: r.person });
      links.set(r.segment_id, list);
    }
  }
  return links;
}
function layoutSegments(db, layoutId, version) {
  const rows = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      kind: external_exports.enum(SEGMENT_KINDS),
      parent_id: external_exports.number().nullable(),
      ord: external_exports.number(),
      polygon: external_exports.string().nullable(),
      x0: external_exports.number().nullable(),
      y0: external_exports.number().nullable(),
      x1: external_exports.number().nullable(),
      y1: external_exports.number().nullable(),
      text: external_exports.string().nullable()
    }),
    "select id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text from segment where layout_id = ? order by ord, id",
    [layoutId]
  );
  const links = segmentLinks(db, layoutId);
  const children = /* @__PURE__ */ new Map();
  const ids = new Set(rows.map((r) => r.id));
  for (const r of rows) {
    const parent = r.parent_id !== null && ids.has(r.parent_id) ? r.parent_id : null;
    const list = children.get(parent) ?? [];
    list.push(r);
    children.set(parent, list);
  }
  const out = [];
  const walk = (parent, depth) => {
    for (const r of children.get(parent) ?? []) {
      out.push({
        id: r.id,
        kind: r.kind,
        parent: r.parent_id,
        ord: r.ord,
        depth,
        polygon: r.polygon === null ? null : pointList.parse(JSON.parse(r.polygon)),
        frame: r.x0 === null || r.y0 === null || r.x1 === null || r.y1 === null ? null : { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 },
        text: r.text,
        links: links.get(r.id) ?? [],
        layoutVersion: version
      });
      walk(r.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
function scanEntities(db, scanId) {
  const persons = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      given: external_exports.string().nullable(),
      patronymic: external_exports.string().nullable(),
      surname: external_exports.string().nullable(),
      segment_id: external_exports.number().nullable(),
      version: external_exports.number().nullable()
    }),
    `select p.id, p.given, p.patronymic, p.surname, p.segment_id, l.version
       from person p left join segment g on g.id = p.segment_id left join layout l on l.id = g.layout_id
      where p.scan_id = ? order by p.id`,
    [scanId]
  ).map((p) => ({
    id: p.id,
    label: personLabel(p),
    segment: p.segment_id,
    layoutVersion: p.version
  }));
  const events = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      type: external_exports.string(),
      year: external_exports.number().nullable(),
      number: external_exports.string().nullable(),
      segment_id: external_exports.number().nullable(),
      version: external_exports.number().nullable()
    }),
    `select e.id, e.type, e.year, e.number, e.segment_id, l.version
       from event e left join segment g on g.id = e.segment_id left join layout l on l.id = g.layout_id
      where e.scan_id = ? order by e.id`,
    [scanId]
  ).map((e) => ({
    id: e.id,
    type: e.type,
    year: e.year,
    number: e.number,
    segment: e.segment_id,
    layoutVersion: e.version
  }));
  return { persons, events };
}
function scanView(db, scanId, query2 = {}) {
  const scan = selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      name: external_exports.string(),
      url: external_exports.string(),
      width: external_exports.number(),
      height: external_exports.number()
    }),
    "select id, name, url, width, height from scan where id = ?",
    [scanId]
  )[0];
  if (scan === void 0) throw new NotInBank();
  const layouts = scanLayouts(db, scanId);
  const fallback = defaultLayouts(layouts);
  let shown = fallback;
  let combined = true;
  let selected = null;
  if (query2.segment !== void 0) {
    const segment = segmentRow(db, query2.segment);
    const own = segment === void 0 ? void 0 : layouts.find((l) => l.id === segment.layout_id);
    if (own === void 0) throw new NotInBank();
    if (!fallback.includes(own)) {
      shown = [own];
      combined = false;
    }
    selected = query2.segment;
  } else if (query2.version !== void 0) {
    const one = layouts.find((l) => l.version === query2.version);
    if (one === void 0) throw new NotInBank();
    shown = [one];
    combined = false;
  }
  return {
    scan,
    layouts,
    shown,
    combined,
    segments: shown.flatMap((layout) => layoutSegments(db, layout.id, layout.version)),
    selected,
    ...scanEntities(db, scanId)
  };
}
function scanImage(scan, hasRaw) {
  const file = `${scan.name}.jpg`;
  if (hasRaw(file)) return { kind: "raw", file };
  if (/^https?:\/\//iu.test(scan.url)) return { kind: "url", url: scan.url };
  return null;
}
function shownSegments(db, segmentIds) {
  if (segmentIds.length === 0) return /* @__PURE__ */ new Set();
  const rows = selectRows(
    db,
    external_exports.object({ id: external_exports.number(), layout_id: external_exports.number(), scan_id: external_exports.number() }),
    `select g.id, g.layout_id, l.scan_id from segment g join layout l on l.id = g.layout_id
      where g.id in (${placeholders(segmentIds)})`,
    segmentIds
  );
  const shown = /* @__PURE__ */ new Set();
  for (const scan of new Set(rows.map((r) => r.scan_id))) {
    const layouts = selectRows(db, layoutRow, "select * from layout where scan_id = ?", [scan]);
    for (const layout of defaultLayouts(layouts)) shown.add(layout.id);
  }
  return new Set(rows.filter((r) => shown.has(r.layout_id)).map((r) => r.id));
}

// src/gortach/brand.ts
var IMENNYK_URL = "https://github.com/solvek/imennyk";
var PREDOK_URL = "https://predok.ai";
var IMENNYK_VIEW = "60 144 904 793";
var IMENNYK_LOGO = `<defs><linearGradient id="im" gradientUnits="userSpaceOnUse" x1="75" y1="0" x2="949" y2="0"><stop offset="0" stop-color="#155914"/><stop offset="1" stop-color="#3ca92c"/></linearGradient></defs><path fill="url(#im)" fill-rule="evenodd" d="M139 159H363A64 64 0 0 1 427 223V448A64 64 0 0 1 363 512H139A64 64 0 0 1 75 448V223A64 64 0 0 1 139 159ZM158 220H344A22 22 0 0 1 366 242V429A22 22 0 0 1 344 451H158A22 22 0 0 1 136 429V242A22 22 0 0 1 158 220ZM549 159H773A64 64 0 0 1 837 223V448A64 64 0 0 1 773 512H549A64 64 0 0 1 485 448V223A64 64 0 0 1 549 159ZM568 220H754A22 22 0 0 1 776 242V429A22 22 0 0 1 754 451H568A22 22 0 0 1 546 429V242A22 22 0 0 1 568 220ZM139 570H885A64 64 0 0 1 949 634V858A64 64 0 0 1 885 922H139A64 64 0 0 1 75 858V634A64 64 0 0 1 139 570ZM158 631H867A22 22 0 0 1 889 653V840A22 22 0 0 1 867 862H158A22 22 0 0 1 136 840V653A22 22 0 0 1 158 631Z"/>`;
var IMENNYK_MARK = `<svg class="mark" xmlns="http://www.w3.org/2000/svg" viewBox="${IMENNYK_VIEW}" role="img" aria-label="Imennyk">${IMENNYK_LOGO}</svg>`;
var PREDOK_MARK = `<svg class="mark" xmlns="http://www.w3.org/2000/svg" viewBox="190 95 960 915" role="img" aria-label="predok.ai">
<defs><linearGradient id="pk-lf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2f012"/><stop offset=".55" stop-color="#8fd42a"/><stop offset="1" stop-color="#24a63c"/></linearGradient><linearGradient id="pk-tk" gradientUnits="userSpaceOnUse" x1="420" y1="0" x2="920" y2="0"><stop offset="0" stop-color="#e3832f"/><stop offset=".5" stop-color="#ffc066"/><stop offset="1" stop-color="#e3832f"/></linearGradient></defs>
  <path d="M670 1000L438 1002C560 982 622 930 622 806C622 740 600 690 548 640C500 600 470 586 430 574C470 560 528 562 566 590C535 540 492 470 512 408C552 470 558 548 606 604C628 628 645 660 650 700C656 640 650 560 670 500Z" fill="url(#pk-tk)" stroke="url(#pk-tk)" stroke-width="3" stroke-linejoin="round"/>
  <path d="M670 1000L438 1002C560 982 622 930 622 806C622 740 600 690 548 640C500 600 470 586 430 574C470 560 528 562 566 590C535 540 492 470 512 408C552 470 558 548 606 604C628 628 645 660 650 700C656 640 650 560 670 500Z" fill="url(#pk-tk)" stroke="url(#pk-tk)" stroke-width="3" stroke-linejoin="round" transform="matrix(-1 0 0 1 1340 0)"/>
  <g transform="translate(670 362) rotate(0)">
  <path d="M0 0C88 -30.96 84 -159.96 0 -258-84 -159.96 -88 -30.96 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -232.2C44 -154.8 24 -64.5 0 -10.32" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="6.71" stroke-linecap="round"/></g>
  <g transform="translate(548 392) rotate(-29)">
  <path d="M0 0C68.2 -25.56 65.1 -132.06 0 -213-65.1 -132.06 -68.2 -25.56 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -191.7C34.1 -127.8 18.6 -53.25 0 -8.52" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5.54" stroke-linecap="round"/></g>
  <g transform="translate(455 492) rotate(-39)">
  <path d="M0 0C79.2 -27.84 75.6 -143.84 0 -232-75.6 -143.84 -79.2 -27.84 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -208.8C39.6 -139.2 21.6 -58 0 -9.28" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="6.03" stroke-linecap="round"/></g>
  <g transform="translate(400 548) rotate(-73)">
  <path d="M0 0C57.2 -25.08 54.6 -129.58 0 -209-54.6 -129.58 -57.2 -25.08 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -188.1C28.6 -125.4 15.6 -52.25 0 -8.36" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5.43" stroke-linecap="round"/></g>
  <g transform="translate(488 636) rotate(-112)">
  <path d="M0 0C52.8 -22.92 50.4 -118.42 0 -191-50.4 -118.42 -52.8 -22.92 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -171.9C26.4 -114.6 14.4 -47.75 0 -7.64" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></g>
  <g transform="translate(632 520) rotate(-11)">
  <path d="M0 0C52.8 -18.96 50.4 -97.96 0 -158-50.4 -97.96 -52.8 -18.96 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -142.2C26.4 -94.8 14.4 -39.5 0 -6.32" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></g>
  <g transform="translate(792 392) rotate(29)">
  <path d="M0 0C68.2 -25.56 65.1 -132.06 0 -213-65.1 -132.06 -68.2 -25.56 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -191.7C34.1 -127.8 18.6 -53.25 0 -8.52" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5.54" stroke-linecap="round"/></g>
  <g transform="translate(885 492) rotate(39)">
  <path d="M0 0C79.2 -27.84 75.6 -143.84 0 -232-75.6 -143.84 -79.2 -27.84 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -208.8C39.6 -139.2 21.6 -58 0 -9.28" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="6.03" stroke-linecap="round"/></g>
  <g transform="translate(940 548) rotate(73)">
  <path d="M0 0C57.2 -25.08 54.6 -129.58 0 -209-54.6 -129.58 -57.2 -25.08 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -188.1C28.6 -125.4 15.6 -52.25 0 -8.36" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5.43" stroke-linecap="round"/></g>
  <g transform="translate(852 636) rotate(112)">
  <path d="M0 0C52.8 -22.92 50.4 -118.42 0 -191-50.4 -118.42 -52.8 -22.92 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -171.9C26.4 -114.6 14.4 -47.75 0 -7.64" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></g>
  <g transform="translate(708 520) rotate(11)">
  <path d="M0 0C52.8 -18.96 50.4 -97.96 0 -158-50.4 -97.96 -52.8 -18.96 0 0z" fill="url(#pk-lf)"/>
  <path d="M0 -142.2C26.4 -94.8 14.4 -39.5 0 -6.32" fill="none" stroke="#0a5a1e" stroke-opacity=".5" stroke-width="5" stroke-linecap="round"/></g>
</svg>`;
var FAVICON = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${IMENNYK_VIEW}">${IMENNYK_LOGO}</svg>`
)}`;

// src/gortach/html.ts
function esc(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
function page(locale, title, body, head = "") {
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" href="${esc(FAVICON)}" type="image/svg+xml">
<script>
try {
  if (localStorage.getItem("grapa-theme") === "night")
    document.documentElement.dataset.theme = "night";
} catch (e) {}
</script>
${head}<style>
  :root {
    --green: #8cc63f; --green-d: #3f7d1f; --blue: #1b8ccf; --blue-d: #0f6fae;
    --ink: #23272e; --muted: #5d6570; --line: #e1e7dd; --soft: #eef2ea;
    --grape: var(--green-d); --grape-d: #336a19; --tint: #eaf5e3; --leaf: var(--green-d); --leaf-tint: #eaf5e3;
    --bg: #fff; --card: #fff; --lead: #3a4049; --on-grape: #fff; --danger: #a3352b;
    --serif: ui-serif, Georgia, "Times New Roman", serif;
    --sans: ui-sans-serif, system-ui, sans-serif;
    --mono: ui-monospace, monospace;
  }
  html[data-theme="night"] {
    --ink: #f1f4ef; --muted: #aab3bd; --line: #363c45; --soft: #2b3037;
    --green-d: #a4d13f; --blue-d: #62b6ea;
    --grape: #a4d13f; --grape-d: #b8e05a; --tint: #25321f; --leaf: #a4d13f; --leaf-tint: #25321f;
    --bg: #1a1d22; --card: #23272e; --lead: #d3d9df; --on-grape: #14161a; --danger: #e07a72;
    color-scheme: dark;
  }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.5 var(--sans); }
  a { color: var(--blue-d); }
  .bar { display: flex; align-items: center; gap: 16px; padding: 16px 0; }
  .brand { display: flex; align-items: center; gap: 8px; color: inherit; text-decoration: none; font-weight: 500; }
  .session { margin-left: auto; display: flex; align-items: center; gap: 12px; font-size: 14px; }
  .menu { display: flex; gap: 20px; font-size: 15px; }
  .menu a { color: inherit; text-decoration: none; }
  .menu a:hover { text-decoration: underline; text-underline-offset: 4px; }
  .queue { color: var(--danger); font-weight: 600; }
  .session form { margin: 0; }
  .session button { font: inherit; color: var(--grape); background: none; border: 0; padding: 0; cursor: pointer; }
  button.theme { display: grid; place-items: center; width: 34px; height: 34px; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 50%; background: transparent; color: var(--ink); cursor: pointer; }
  button.theme:hover { background: var(--soft); }
  .theme svg { width: 18px; height: 18px; }
  .theme .sun { display: none; }
  html[data-theme="night"] .theme .moon { display: none; }
  html[data-theme="night"] .theme .sun { display: block; }
  .langs { position: relative; }
  .langs summary { display: flex; align-items: center; gap: 6px; padding: 4px 8px; border-radius: 6px; font-weight: 600; letter-spacing: 0.04em; list-style: none; cursor: pointer; user-select: none; }
  .langs summary::-webkit-details-marker { display: none; }
  .langs summary::after { content: ""; border: 4px solid transparent; border-top-color: currentColor; border-bottom-width: 0; }
  .langs summary:hover, .langs[open] summary { background: var(--soft); }
  .langs nav { position: absolute; right: 0; top: calc(100% + 4px); z-index: 10; min-width: 10rem; display: flex; flex-direction: column; background: var(--card); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.08); overflow: hidden; }
  .langs nav a { display: flex; align-items: baseline; gap: 12px; padding: 8px 12px; color: inherit; text-decoration: none; }
  .langs nav a + a { border-top: 1px solid var(--soft); }
  .langs nav a:hover { background: var(--bg); }
  .langs nav a[aria-current="true"] { background: var(--ink); color: var(--bg); pointer-events: none; }
  .langs .code { width: 1.8em; color: var(--muted); font-size: 12px; font-weight: 600; letter-spacing: 0.06em; }
  .langs a[aria-current="true"] .code { color: inherit; }
  .google { display: inline-flex; align-items: center; gap: 10px; margin-top: 16px; padding: 10px 16px; border: 1px solid #dadce0; border-radius: 4px; background: #fff; color: #1f1f1f; font-weight: 500; text-decoration: none; }
  .fine { color: var(--muted); font-size: 13px; }
  .mark { width: 28px; height: 28px; display: block; }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 0 24px 48px; }
  .sheet { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 20px 16px 8px; }
  .place-map { position: relative; margin: 12px 0 16px; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--soft); }
  .place-map-canvas { height: 14rem; width: 100%; }
  .place-map-note { margin: 0; padding: 6px 12px; font-size: 13px; color: var(--muted, #666); background: var(--card); }
  .place-map:fullscreen .place-map-note, .place-map-css-fs .place-map-note { display: none; }
  .place-map .leaflet-bar a.place-map-fs { display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; color: var(--grape); }
  .place-map:fullscreen { width: 100%; height: 100%; margin: 0; border: 0; border-radius: 0; }
  .place-map:fullscreen .place-map-canvas { height: 100%; }
  .place-map-css-fs { position: fixed; inset: 0; z-index: 10000; margin: 0; border-radius: 0; border: 0; }
  .place-map-css-fs .place-map-canvas { height: 100%; }
  html.place-map-lock { overflow: hidden; }
  h1 { font-size: 32px; font-weight: 500; line-height: 1.15; margin: 32px 0 8px; }
  h2 { color: var(--grape); font-size: 22px; font-weight: 500; line-height: 1.2; margin: 28px 0 8px; }
  h3 { font-size: 18px; font-weight: 500; line-height: 1.25; margin: 22px 0 8px; }
  .kicker { color: var(--grape); font-size: 13px; margin: 0 0 8px; }
  .meta, .aside { color: var(--muted); }
  .meta { margin: 0; }
  .row, .item { padding: 8px 0; border-top: 1px solid var(--soft); }
  .row { display: flex; justify-content: space-between; gap: 16px; }
  .aside { text-align: right; }
  .facts { margin: 4px 0 0; }
  ol, ul { margin: 8px 0 0; padding-left: 1.2rem; }
  code { font-family: var(--mono); }
  .shot { margin: 12px 0 0; }
  .shot img { display: block; max-width: 100%; height: auto; border: 1px solid var(--line); border-radius: 12px; background: var(--card); }
  .shot figcaption { color: var(--muted); font-size: 13px; margin-top: 6px; }
  .addr { display: inline-flex; align-items: center; gap: 4px; }
  .copy { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--grape); cursor: pointer; }
  .copy svg { width: 16px; height: 16px; display: none; }
  .copy .idle { display: block; }
  .copy.copied .idle { display: none; }
  .copy.copied .ok { display: block; }
  .note { white-space: pre-wrap; }
  .md p { margin: 0 0 8px; }
  .md p:last-child { margin-bottom: 0; }
  .md ul, .md ol { margin: 0 0 8px; }
  .md blockquote { margin: 0 0 8px; padding-left: 10px; border-left: 3px solid var(--line); }
  .md pre, .md code { font-family: var(--mono); }
  .md pre { overflow-x: auto; }
  .report { margin: 12px 0 0; font-size: 14px; }
  .form { margin: 8px 0 16px; }
  .form label { display: block; margin-top: 16px; font-weight: 500; }
  .form .fine, .form .error { margin: 2px 0 0; }
  .form input, .form textarea { box-sizing: border-box; width: 100%; margin-top: 6px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); color: inherit; font: inherit; }
  .form textarea { resize: vertical; }
  .form button { margin-top: 20px; padding: 10px 18px; border: 0; border-radius: 8px; background: var(--grape); color: var(--on-grape); font: inherit; font-weight: 500; cursor: pointer; }
  .error { color: var(--danger); font-size: 14px; }
  .trap { position: absolute; left: -10000px; width: 1px; height: 1px; overflow: hidden; }
  .foot { margin: 48px 0 0; padding: 24px 0 0; border-top: 1px solid var(--line); font-size: 13px; display: flex; gap: 8px 22px; flex-wrap: wrap; }
  .foot .credit { margin-right: auto; }
  .sr { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
  .home .foot { margin-top: 72px; }
  .home .hero { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 56px; align-items: center; padding: 56px 0 24px; }
  .home .eyebrow { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin: 0 0 20px; font: 12px/1.4 var(--mono); letter-spacing: 0.1em; text-transform: uppercase; color: var(--muted); }
  .home .eyebrow::before { content: ""; width: 24px; height: 1.5px; background: var(--grape); }
  .home .live { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px 3px 8px; border-radius: 99px; background: var(--leaf-tint); color: var(--leaf); font: 500 12.5px var(--sans); letter-spacing: 0.02em; text-transform: none; }
  .home .live i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; animation: pulse 2.4s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; } }
  @media (prefers-reduced-motion: reduce) { .home .live i { animation: none; } }
  .home h1 { font: 500 clamp(28px, 3.1vw, 46px)/1.12 var(--serif); letter-spacing: -0.02em; margin: 0; max-width: 16em; }
  .home h1 em { display: block; color: var(--grape); font-style: italic; }
  .home h2 { color: inherit; font: 500 clamp(28px, 3.4vw, 38px)/1.15 var(--serif); margin: 0 0 8px; letter-spacing: -0.01em; }
  .home .lead { font-size: 18px; color: var(--lead); margin: 22px 0 0; max-width: 34rem; }
  .home .lead strong { color: var(--ink); }
  .home .lead-list { margin: 10px 0 0; padding-left: 1.2rem; max-width: 34rem; font-size: 18px; color: var(--lead); }
  .home .lead-list li + li { margin-top: 6px; }
  .home .cta { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; margin-top: 32px; }
  .home .btn { display: inline-flex; align-items: center; gap: 10px; padding: 13px 22px; border-radius: 10px; background: var(--grape); color: var(--on-grape); font-weight: 600; text-decoration: none; }
  .home .btn:hover { background: var(--grape-d); }
  .home .link { color: var(--ink); font-weight: 500; text-underline-offset: 4px; }
  .home .fine { margin: 14px 0 0; font-size: 13.5px; color: var(--muted); }
  .home .chat { background: var(--card); border: 1.5px solid var(--line); border-radius: 16px; padding: 18px; box-shadow: 0 18px 40px -18px rgb(40 20 60 / 0.18); }
  html[data-theme="night"] .home .chat { box-shadow: 0 18px 40px -18px rgb(0 0 0 / 0.55); }
  .home .q { margin-left: auto; max-width: 88%; width: fit-content; padding: 10px 14px; border-radius: 14px 14px 4px 14px; background: var(--soft); font-size: 15px; }
  .home .q b { display: inline-block; margin-right: 6px; padding: 1px 8px; border-radius: 6px; background: var(--tint); color: var(--grape); font-weight: 600; vertical-align: 1px; }
  .home .a { margin-top: 14px; font-size: 14.5px; }
  .home .a p { margin: 0 0 8px; }
  .home .hit { display: flex; align-items: baseline; gap: 10px; padding: 7px 0; border-top: 1px solid var(--soft); }
  .home .hit b { font-weight: 600; }
  .home .hit span { color: var(--muted); }
  .home .hit .ref { margin-left: auto; font: 12px var(--mono); padding: 1px 6px; border: 1px solid var(--line); border-radius: 5px; color: var(--grape); }
  .home .src { margin-top: 8px; padding: 8px 10px; border-left: 2.5px solid var(--leaf); background: var(--leaf-tint); color: var(--lead); font-size: 13px; border-radius: 0 6px 6px 0; }
  .home .figcap { margin: 10px 4px 0; font-size: 12px; color: var(--muted); }
  .home .section { padding: 72px 0 0; }
  .home .sub { margin: 0 0 28px; color: var(--muted); max-width: 40rem; }
  .home .tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .home a.tile { background: var(--card); border: 1.5px solid var(--line); border-radius: 16px; padding: 24px; display: grid; grid-template-columns: auto 1fr; align-items: center; column-gap: 16px; color: inherit; text-decoration: none; }
  .home a.tile:hover { border-color: var(--grape); }
  .home .tile h3, .home .tile p { grid-column: 1 / -1; }
  .home .tile svg { width: 40px; height: 40px; fill: none; stroke: var(--grape); stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  .home .tile .n { display: block; font: 500 clamp(40px, 5vw, 60px)/1 var(--serif); letter-spacing: -0.02em; color: var(--grape); font-variant-numeric: tabular-nums; }
  .home .tile h3 { margin: 14px 0 4px; font-size: 19px; font-weight: 600; }
  .home .tile p { margin: 0; color: var(--lead); font-size: 15px; }
  .home .chips { display: flex; flex-wrap: wrap; gap: 10px; }
  .home .chip { padding: 10px 16px; border-radius: 99px; border: 1.5px solid var(--line); background: var(--card); color: var(--ink); font: inherit; font-size: 15px; text-align: left; cursor: pointer; }
  .home .chip::before { content: "\xAB"; color: var(--grape); }
  .home .chip::after { content: "\xBB"; color: var(--grape); }
  .home .chip:hover, .home .chip.copied { border-color: var(--grape); background: var(--tint); }
  .home .invite { margin-top: 72px; display: grid; grid-template-columns: 1fr auto; gap: 24px; align-items: center; padding: 32px; border-radius: 18px; background: var(--grape); color: var(--on-grape); }
  .home .invite h2 { font-size: 26px; margin: 0 0 4px; }
  .home .invite p { margin: 0; color: var(--on-grape); }
  .home .invite .btn { background: var(--on-grape); color: var(--grape); }
  @media (max-width: 900px) {
    .home .hero { grid-template-columns: 1fr; gap: 40px; padding-top: 32px; }
    .home .tiles { grid-template-columns: repeat(2, 1fr); }
    .home .invite { grid-template-columns: 1fr; }
  }
  @media (max-width: 560px) {
    .home .tiles { grid-template-columns: 1fr; }
    .home .btn { justify-content: center; }
  }
</style>
</head>
<body>
${body}
</body>
</html>
`;
}

// src/gortach/nav.ts
var BROWSE_SECTIONS = ["scans", "persons", "events", "ties", "places"];
function isBrowseSection(value) {
  return BROWSE_SECTIONS.some((section) => section === value);
}
var SECTION_LABELS = {
  scans: "\u0421\u043A\u0430\u043D\u0438",
  persons: "\u041B\u044E\u0434\u0438",
  events: "\u041F\u043E\u0434\u0456\u0457",
  ties: "\u0417\u0432'\u044F\u0437\u043A\u0438",
  places: "\u041C\u0456\u0441\u0446\u044F",
  doubts: "\u0421\u0443\u043C\u043D\u0456\u0432\u0438",
  sample: "\u0412\u0438\u0431\u0456\u0440\u043A\u0430"
};
function casePath(caseName) {
  return `/c/${encodeURIComponent(caseName)}`;
}
function sectionHref(caseName, section, id, page2 = 1) {
  const base = `${casePath(caseName)}/${section}`;
  if (id !== void 0) return `${base}/${String(id)}`;
  return page2 > 1 ? `${base}?page=${String(page2)}` : base;
}
function scanPath(caseName, scanName) {
  return `${casePath(caseName)}/scans/${encodeURIComponent(scanName)}`;
}
function scanHref(caseName, scanName, segment, version, run) {
  const params = new URLSearchParams();
  if (version !== void 0) params.set("layout", String(version));
  if (segment !== void 0 && segment !== null) params.set("seg", String(segment));
  if (run !== void 0 && run !== null) params.set("run", String(run));
  const query2 = params.toString();
  return `${scanPath(caseName, scanName)}${query2 === "" ? "" : `?${query2}`}`;
}
function searchForm(caseName, text = "") {
  const scope = caseName === void 0 ? "" : `<input type="hidden" name="case" value="${esc(caseName)}">`;
  const placeholder = caseName === void 0 ? "\u0448\u0443\u043A\u0430\u0442\u0438 \u0432 \u0443\u0441\u0456\u0445 \u0441\u043F\u0440\u0430\u0432\u0430\u0445" : "\u0448\u0443\u043A\u0430\u0442\u0438 \u0432 \u0446\u0456\u0439 \u0441\u043F\u0440\u0430\u0432\u0456";
  return `<form class="g-search" method="get" action="/search">${scope}<input type="search" name="q" value="${esc(text)}" placeholder="${placeholder}" aria-label="${placeholder}"><button>\u0437\u043D\u0430\u0439\u0442\u0438</button></form>`;
}
var CASE_SECTIONS = [...BROWSE_SECTIONS, "doubts", "sample"];
function caseNav(caseName, active, review) {
  const links = CASE_SECTIONS.map((section) => {
    const href = isBrowseSection(section) ? sectionHref(caseName, section) : `${casePath(caseName)}/${section}${review?.query ?? ""}`;
    const done = isBrowseSection(section) || review === void 0 ? void 0 : review[section];
    const count2 = done === void 0 ? "" : ` ${String(done.reviewed)} / ${String(done.total)}`;
    return `<a href="${esc(href)}"${section === active ? ' aria-current="page"' : ""}>${SECTION_LABELS[section]}${count2}</a>`;
  }).join("");
  return `<div class="g-nav"><nav class="g-sections" aria-label="\u0420\u043E\u0437\u0434\u0456\u043B\u0438 \u0441\u043F\u0440\u0430\u0432\u0438">${links}</nav>${searchForm(caseName)}</div>`;
}
var BACK_TO_CASES = `<a class="g-back" href="/" title="\u0434\u043E \u0432\u0441\u0456\u0445 \u0441\u043F\u0440\u0430\u0432" aria-label="\u0434\u043E \u0432\u0441\u0456\u0445 \u0441\u043F\u0440\u0430\u0432">\u2190</a>`;
function caseHeader(caseName, active) {
  return `<div class="g-title">${BACK_TO_CASES}<h1>${esc(caseName)}</h1></div>${caseNav(caseName, active)}`;
}

// src/gortach/pages.ts
var STYLE = `<style>
  :root { --danger-tint: #f8e6e3; }
  html[data-theme="night"] { --danger-tint: #3a2220; }
  .g-bar { display: flex; align-items: baseline; gap: 16px; padding: 16px 0 4px; }
  .g-bar a.brand { display: inline-block; font: 500 22px var(--serif); color: inherit; text-decoration: none; white-space: nowrap; }
  .g-bar .mark { width: 32px; height: 32px; display: inline-block; vertical-align: -9px; margin-right: 10px; }
  .g-bar a.by { color: var(--muted); text-decoration: none; font-size: 13px; white-space: nowrap; }
  .g-bar a.by .mark { width: 20px; height: 20px; vertical-align: -5px; margin: 0 4px 0 2px; }
  .g-bar a.by b { font: 700 15px var(--sans); letter-spacing: -0.02em; color: var(--ink); }
  .g-bar a.by b i { color: var(--green); font-style: normal; }
  .g-runs { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
  .g-runs a { padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); }
  .g-runs a[aria-current="page"] { border-color: var(--grape); font-weight: 600; }
  .g-tabs { display: flex; gap: 20px; margin: 8px 0 16px; border-bottom: 1px solid var(--line); }
  .g-tabs a { padding: 8px 2px; color: inherit; text-decoration: none; }
  .g-tabs a[aria-current="page"] { border-bottom: 2px solid var(--grape); font-weight: 600; }
  .g-meter { display: flex; align-items: center; gap: 10px; margin: 6px 0; }
  .g-meter .bar { flex: 1; max-width: 320px; height: 8px; background: var(--soft); border-radius: 4px; overflow: hidden; }
  .g-meter .bar i { display: block; height: 100%; background: var(--leaf); }
  .g-filter { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; margin: 12px 0; }
  .g-filter select, .g-filter button { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); }
  .g-meter .pc { color: var(--muted); }
  .g-items { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 15px; }
  .g-items th, .g-items td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--soft); }
  .g-items th { color: var(--muted); font-weight: 500; font-size: 13px; }
  .g-items td.n { color: var(--muted); font-variant-numeric: tabular-nums; }
  .g-items td.read a { font: 500 17px var(--serif); color: inherit; }
  .g-items .now { color: var(--muted); }
  .g-items tr[data-href] { cursor: pointer; }
  .g-items tr[data-href]:hover { background: var(--soft); }
  .g-items tr.tone-ok { background: var(--leaf-tint); box-shadow: inset 4px 0 var(--leaf); }
  .g-items tr.tone-error { background: var(--danger-tint); box-shadow: inset 4px 0 var(--danger); }
  .g-record button { font: inherit; padding: 5px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; }
  .g-record { margin: 12px 0; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
  .g-record button { background: var(--grape); color: var(--on-grape); border-color: var(--grape); }
  .g-title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 20px; }
  .g-back { font-size: 28px; line-height: 1; color: inherit; text-decoration: none; }
  .g-back:hover { color: var(--blue-d); }
  .g-wipe { margin: 0; }
  .g-wipe button { font: inherit; padding: 5px 12px; border: 1px solid var(--danger); border-radius: 6px; background: var(--card); color: var(--danger); cursor: pointer; }
  .g-cases a { display: block; padding: 8px 0; }
  .g-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; margin: 4px 0 8px; }
  .g-sections { display: flex; flex-wrap: wrap; gap: 4px 14px; }
  .g-sections a { color: inherit; text-decoration: none; padding: 2px 0; }
  .g-sections a[aria-current="page"] { border-bottom: 2px solid var(--grape); font-weight: 600; }
  .g-search { display: flex; gap: 6px; margin: 0; }
  .g-search input, .g-search select, .g-search button { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); }
  .g-search input[type="search"] { min-width: 16em; }
</style>
`;
var ELEMENT_LABELS = {
  surname: "\u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435",
  given: "\u0456\u043C'\u044F",
  patronymic: "\u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456",
  place: "\u043C\u0456\u0441\u0446\u0435"
};
var STATUS_FILTER_LABELS = {
  open: "\u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0456",
  confirmed: "\u043F\u0440\u0430\u0432\u0438\u043B\u044C\u043D\u043E",
  fixed: "\u0432\u0438\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E",
  unknown: "\u043D\u0435 \u0447\u0438\u0442\u0430\u0454\u0442\u044C\u0441\u044F"
};
var STATUS_LABELS = {
  open: "\u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0438\u0439",
  confirmed: "\u043F\u0440\u0430\u0432\u0438\u043B\u044C\u043D\u043E",
  fixed: "\u0432\u0438\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E",
  unknown: "\u043D\u0435 \u0447\u0438\u0442\u0430\u0454\u0442\u044C\u0441\u044F"
};
function elementLabel(element) {
  return ELEMENT_LABELS[element] ?? element;
}
function routeOf(set) {
  return set === "doubt" ? "doubts" : "sample";
}
function caseHref(caseName, set, query2 = "") {
  return `/c/${encodeURIComponent(caseName)}/${routeOf(set)}${query2}`;
}
function shell(title, body, head = "") {
  const bar = `<div class="g-bar"><a class="brand" href="${IMENNYK_URL}">${IMENNYK_MARK}\u0413\u043E\u0440\u0442\u0430\u0447-\u0412\u0438\u043F\u0440\u0430\u0432\u043B\u044F\u0447</a><a class="by" href="${PREDOK_URL}">by ${PREDOK_MARK}<b>predok<i>.ai</i></b></a></div>`;
  return page(
    "uk",
    `${title} \xB7 \u0413\u043E\u0440\u0442\u0430\u0447-\u0412\u0438\u043F\u0440\u0430\u0432\u043B\u044F\u0447`,
    `<div class="wrap">${bar}${body}</div>`,
    STYLE + head
  );
}
function casesPage(cases) {
  const list = cases.length === 0 ? `<p>\u0423 \u043A\u043E\u0440\u0435\u043D\u0456 \u043D\u0435\u043C\u0430\u0454 \u0442\u0435\u043A \u0441\u043F\u0440\u0430\u0432.</p>` : `<div class="g-cases">${cases.map((name) => `<a href="/c/${encodeURIComponent(name)}/doubts">${esc(name)}</a>`).join("")}</div>`;
  return shell("\u0421\u043F\u0440\u0430\u0432\u0438", `<h1>\u0421\u043F\u0440\u0430\u0432\u0438</h1>${searchForm()}${list}`);
}
function noDatabasePage(caseName) {
  return shell(
    caseName,
    `${caseHeader(caseName, null)}<p>\u0423 \u0446\u0456\u0439 \u0442\u0435\u0446\u0456 \u043D\u0435\u043C\u0430\u0454 \u0431\u0430\u0437\u0438 \u0441\u043F\u0440\u0430\u0432\u0438 (<code>${BANK_FILE}</code>), \u0442\u043E\u0436 \u043F\u0435\u0440\u0435\u0433\u043B\u044F\u0434\u0430\u0442\u0438 \u043D\u0456\u0447\u043E\u0433\u043E. \u0411\u0430\u0437\u0443 \u0441\u0442\u0432\u043E\u0440\u044E\u0454 \u0456\u043D\u0434\u0435\u043A\u0441\u0443\u0432\u0430\u043D\u043D\u044F.</p><p><a href="/">\u2190 \u0434\u043E \u0441\u043F\u0440\u0430\u0432</a></p>`
  );
}
function errorPage(message, backHref) {
  return shell(
    "\u041F\u043E\u043C\u0438\u043B\u043A\u0430",
    `<h1>\u041D\u0435 \u0432\u0434\u0430\u043B\u043E\u0441\u044F</h1><p class="error">${esc(message)}</p><p>\u041D\u0456\u0447\u043E\u0433\u043E \u043D\u0435 \u0437\u043C\u0456\u043D\u0435\u043D\u043E. <a href="${esc(backHref)}">\u2190 \u043D\u0430\u0437\u0430\u0434</a></p>`
  );
}
function meter(reviewed, total2) {
  const percent = total2 === 0 ? 0 : Math.round(reviewed / total2 * 100);
  return `<span class="bar"><i style="width:${String(percent)}%"></i></span><span>${String(reviewed)} / ${String(total2)}</span><span class="pc">${String(percent)} %</span>`;
}
function runQuery(run) {
  return run === null ? "" : `?run=${String(run)}`;
}
function hidden(name, value) {
  return `<input type="hidden" name="${name}" value="${esc(value)}">`;
}
function itemHref(ctx, item) {
  const href = scanHref(ctx.caseName, item.scan, item.segmentId, void 0, ctx.run);
  return item.segmentId === null ? href : `${href}#s${String(item.segmentId)}`;
}
function row(ctx, item) {
  const tone = reviewTone(item.status);
  const href = itemHref(ctx, item);
  const now = item.currentValue !== null && item.currentValue !== item.readText ? ` <span class="now">\u2192 ${esc(item.currentValue)}</span>` : "";
  const label = item.set === "doubt" ? String(item.id) : String(item.rank ?? item.id);
  return `<tr id="i${String(item.id)}"${tone === null ? "" : ` class="tone-${tone}"`} data-href="${esc(href)}"><td class="n">${esc(label)}</td><td>${esc(elementLabel(item.element))}</td><td class="read"><a href="${esc(href)}">${esc(item.readText ?? "\u2014")}</a>${now}</td><td><a href="${esc(href)}">\u0441\u043A\u0430\u043D ${esc(item.scan)}</a></td><td>${esc(STATUS_LABELS[item.status])}</td></tr>`;
}
function itemList(ctx, items) {
  if (items.length === 0) return `<p class="fine">\u0417\u0430\u043F\u0438\u0441\u0456\u0432 \u043D\u0435\u043C\u0430\u0454.</p>`;
  return `<table class="g-items"><thead><tr><th>#</th><th>\u0449\u043E</th><th>\u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E</th><th>\u0441\u043A\u0430\u043D</th><th>\u0441\u0442\u0430\u043D</th></tr></thead><tbody>${items.map((item) => row(ctx, item)).join("")}</tbody></table>`;
}
var ROW_SCRIPT = `<script>
document.addEventListener("click", (e) => {
  const tr = e.target.closest && e.target.closest("tr[data-href]");
  if (!tr || e.target.closest("a") || e.button !== 0) return;
  if (String(getSelection()) !== "") return;
  location.href = tr.dataset.href;
});
</script>`;
function filterForm(data) {
  const elements = data.doubts.byElement.map(
    (row2) => `<option value="${esc(row2.element)}"${data.filter.element === row2.element ? " selected" : ""}>${esc(elementLabel(row2.element))} ${String(row2.reviewed)} / ${String(row2.total)}</option>`
  ).join("");
  const statuses = REVIEW_STATUSES.map(
    (status) => `<option value="${status}"${data.filter.status === status ? " selected" : ""}>${STATUS_FILTER_LABELS[status]}</option>`
  ).join("");
  return `<form class="g-filter" method="get" action="${esc(caseHref(data.caseName, "doubt"))}">
    ${data.context.run === null ? "" : hidden("run", String(data.context.run))}
    <select name="element"><option value="">\u0443\u0441\u0456 \u0442\u0438\u043F\u0438</option>${elements}</select>
    <select name="status"><option value="">\u0443\u0441\u0456 \u0441\u0442\u0430\u043D\u0438</option>${statuses}</select>
    <button>\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0438</button></form>`;
}
function sampleHead(data) {
  if (data.sample.total === 0) return `<p>\u0412\u0438\u0431\u0456\u0440\u043A\u0443 \u0431\u0443\u0434\u0443\u044E\u0442\u044C \u043F\u0456\u0441\u043B\u044F \u0437\u0430\u0432\u0435\u0440\u0448\u0435\u043D\u043D\u044F \u043F\u0440\u043E\u0433\u043E\u043D\u0443.</p>`;
  const recorded = data.recorded === null ? "\u0432\u0456\u0434\u0441\u043E\u0442\u043E\u043A \u0449\u0435 \u043D\u0435 \u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043E" : `\u0437\u0430\u043F\u0438\u0441\u0430\u043D\u043E: ${String(data.recorded.percent)} % (${String(data.recorded.errors)} \u0437 ${String(data.recorded.size)})`;
  return `<form class="g-record" method="post" action="/c/${encodeURIComponent(data.caseName)}/sample/rate">
      ${data.context.run === null ? "" : hidden("run", String(data.context.run))}<button>\u0417\u0430\u043F\u0438\u0441\u0430\u0442\u0438</button><span>\u0440\u043E\u0431\u0438\u0442\u044C \u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0456 \u043C\u0456\u0441\u0446\u044F \xAB\u043F\u0440\u0430\u0432\u0438\u043B\u044C\u043D\u043E\xBB \u0439 \u0437\u0430\u043F\u0438\u0441\u0443\u0454 \u0432\u0456\u0434\u0441\u043E\u0442\u043E\u043A \u043F\u043E\u043C\u0438\u043B\u043E\u043A \u0443 <code>run-*.yaml</code></span>
      <span>${esc(recorded)}</span></form>`;
}
function runPicker(data) {
  if (data.runs.length < 2) return "";
  const links = data.runs.map((run) => {
    const label = [`\u041F\u0440\u043E\u0433\u0456\u043D ${String(run.id)}`, run.model, run.note ?? ""].filter(Boolean).join(" \xB7 ");
    return `<a href="${esc(caseHref(data.caseName, data.set, runQuery(run.id)))}"${run.id === data.run ? ' aria-current="page"' : ""} title="${esc(run.startedAt)}">${esc(label)}</a>`;
  }).join("");
  return `<nav class="g-runs" aria-label="\u041F\u0440\u043E\u0433\u043E\u043D\u0438">${links}</nav>`;
}
function casePage(data) {
  const active = data.set === "doubt" ? data.doubts : data.sample;
  const head = data.set === "doubt" ? filterForm(data) : sampleHead(data);
  const wipe = data.rawCount === 0 ? "" : `<form class="g-wipe" method="post" action="/c/${encodeURIComponent(data.caseName)}/raw/wipe" onsubmit="return confirm('\u0412\u0438\u0442\u0435\u0440\u0442\u0438 \u0432\u0441\u0456 \u0441\u043A\u0430\u043D\u0438 (${String(data.rawCount)}) \u0437 raw/ \u0446\u0456\u0454\u0457 \u0441\u043F\u0440\u0430\u0432\u0438? \u0421\u043A\u0430\u0447\u0430\u0442\u0438 \u0457\u0445 \u0437\u043D\u043E\u0432\u0443 \u043C\u043E\u0436\u043D\u0430, \u0430\u043B\u0435 \u0446\u0435 \u0434\u043E\u0432\u0433\u043E.')"><button class="bad">\u0412\u0438\u0442\u0435\u0440\u0442\u0438 \u0441\u043A\u0430\u043D\u0438 (${String(data.rawCount)})</button></form>`;
  const counts = {
    doubts: data.doubts,
    sample: data.sample,
    query: runQuery(data.context.run)
  };
  const body = `<div class="g-title">${BACK_TO_CASES}<h1>${esc(data.caseName)}</h1>${wipe}</div>
    ${caseNav(data.caseName, routeOf(data.set), counts)}
    ${runPicker(data)}
    <h2>${data.set === "doubt" ? "\u0421\u0443\u043C\u043D\u0456\u0432\u0438" : "\u0412\u0438\u0431\u0456\u0440\u043A\u0430"}</h2>
    <div class="g-meter">${meter(active.reviewed, active.total)}</div>
    ${head}
    <p class="fine">\u041F\u0435\u0440\u0435\u0433\u043B\u044F\u0434\u0430\u044E\u0442\u044C \u0456 \u0432\u0438\u043F\u0440\u0430\u0432\u043B\u044F\u044E\u0442\u044C \u043D\u0430 \u0441\u043A\u0430\u043D\u0456: \u043A\u043B\u0456\u043A \u043F\u043E \u0440\u044F\u0434\u043A\u0443 \u0432\u0456\u0434\u043A\u0440\u0438\u0432\u0430\u0454 \u0441\u043A\u0430\u043D \u0456\u0437 \u0432\u0438\u0434\u0456\u043B\u0435\u043D\u0438\u043C \u043C\u0456\u0441\u0446\u0435\u043C.</p>
    ${itemList(data.context, data.items)}`;
  return shell(data.caseName, body, ROW_SCRIPT);
}

// src/gortach/browse-pages.ts
var STYLE2 = `<style>
  .g-table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 15px; }
  .g-table th, .g-table td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--soft); vertical-align: top; }
  .g-table th { color: var(--muted); font-weight: 500; font-size: 13px; }
  .g-table td.n { color: var(--muted); font-variant-numeric: tabular-nums; }
  .g-pager { display: flex; gap: 16px; align-items: center; margin: 12px 0; }
  .g-facts { display: grid; grid-template-columns: max-content 1fr; gap: 4px 16px; margin: 8px 0 16px; }
  .g-facts dt { color: var(--muted); }
  .g-facts dd { margin: 0; }
  .g-line { font: 500 19px var(--serif); margin: 4px 0 12px; }
  .g-list { margin: 4px 0 12px; padding-left: 1.2rem; }
  .g-note { color: var(--muted); font-style: italic; }
  .g-hits li { padding: 6px 0; border-bottom: 1px solid var(--soft); list-style: none; }
  .g-hits { padding: 0; }
  .g-hits .kind { display: inline-block; min-width: 5.5em; color: var(--muted); font-size: 13px; }
  .g-hits .case { color: var(--muted); font-size: 13px; margin-left: 8px; }
</style>`;
var EVENT_LABELS = {
  birth: "\u043D\u0430\u0440\u043E\u0434\u0436\u0435\u043D\u043D\u044F",
  baptism: "\u0445\u0440\u0435\u0449\u0435\u043D\u043D\u044F",
  marriage: "\u0448\u043B\u044E\u0431",
  banns: "\u043E\u0433\u043E\u043B\u043E\u0448\u0435\u043D\u043D\u044F",
  divorce: "\u0440\u043E\u0437\u043B\u0443\u0447\u0435\u043D\u043D\u044F",
  death: "\u0441\u043C\u0435\u0440\u0442\u044C",
  burial: "\u043F\u043E\u0445\u043E\u0432\u0430\u043D\u043D\u044F",
  census: "\u043F\u0435\u0440\u0435\u043F\u0438\u0441",
  confession: "\u0441\u043F\u043E\u0432\u0456\u0434\u044C",
  residence: "\u043F\u0440\u043E\u0436\u0438\u0432\u0430\u043D\u043D\u044F",
  occupation: "\u0437\u0430\u043D\u044F\u0442\u0442\u044F",
  military: "\u0432\u0456\u0439\u0441\u044C\u043A\u043E\u0432\u0430 \u0441\u043B\u0443\u0436\u0431\u0430",
  emigration: "\u0435\u043C\u0456\u0433\u0440\u0430\u0446\u0456\u044F",
  education: "\u043E\u0441\u0432\u0456\u0442\u0430",
  property: "\u043C\u0430\u0439\u043D\u043E"
};
var TIE_LABELS = {
  child: ["\u0434\u0438\u0442\u0438\u043D\u0430", "\u0434\u0438\u0442\u0438\u043D\u0430", "\u0434\u0438\u0442\u0438\u043D\u0430"],
  spouse: ["\u043F\u043E\u0434\u0440\u0443\u0436\u0436\u044F", "\u043F\u043E\u0434\u0440\u0443\u0436\u0436\u044F", "\u043F\u043E\u0434\u0440\u0443\u0436\u0436\u044F"],
  godparent: ["\u0445\u0440\u0435\u0449\u0435\u043D\u0438\u0439", "\u0445\u0440\u0435\u0449\u0435\u043D\u0430", "\u0445\u0440\u0435\u0449\u0435\u043D\u0438\u0439 \u0447\u0438 \u0445\u0440\u0435\u0449\u0435\u043D\u0430"],
  friend: ["\u0434\u0440\u0443\u0433", "\u043F\u043E\u0434\u0440\u0443\u0433\u0430", "\u0434\u0440\u0443\u0433 \u0447\u0438 \u043F\u043E\u0434\u0440\u0443\u0433\u0430"],
  witness: ["\u0441\u0432\u0456\u0434\u043E\u043A", "\u0441\u0432\u0456\u0434\u043E\u043A", "\u0441\u0432\u0456\u0434\u043E\u043A"],
  officiant: ["\u0441\u0432\u044F\u0449\u0435\u043D\u043D\u0438\u043A", "\u0441\u0432\u044F\u0449\u0435\u043D\u043D\u0438\u043A", "\u0441\u0432\u044F\u0449\u0435\u043D\u043D\u0438\u043A"],
  midwife: ["\u043F\u043E\u0432\u0438\u0442\u0443\u0445\u0430", "\u043F\u043E\u0432\u0438\u0442\u0443\u0445\u0430", "\u043F\u043E\u0432\u0438\u0442\u0443\u0445\u0430"],
  informant: ["\u043F\u043E\u0432\u0456\u0434\u043E\u043C\u0438\u0432", "\u043F\u043E\u0432\u0456\u0434\u043E\u043C\u0438\u043B\u0430", "\u043F\u043E\u0432\u0456\u0434\u043E\u043C\u0438\u0432 \u0447\u0438 \u043F\u043E\u0432\u0456\u0434\u043E\u043C\u0438\u043B\u0430"],
  mentioned: ["\u0437\u0433\u0430\u0434\u0430\u043D\u0438\u0439", "\u0437\u0433\u0430\u0434\u0430\u043D\u0430", "\u0437\u0433\u0430\u0434\u0430\u043D\u0438\u0439 \u0447\u0438 \u0437\u0433\u0430\u0434\u0430\u043D\u0430"],
  kin: ["\u0440\u043E\u0434\u0438\u0447", "\u0440\u043E\u0434\u0438\u0447\u043A\u0430", "\u0440\u043E\u0434\u0438\u0447 \u0447\u0438 \u0440\u043E\u0434\u0438\u0447\u043A\u0430"],
  relative: ["\u0440\u043E\u0434\u0438\u0447", "\u0440\u043E\u0434\u0438\u0447\u043A\u0430", "\u0440\u043E\u0434\u0438\u0447 \u0447\u0438 \u0440\u043E\u0434\u0438\u0447\u043A\u0430"]
};
var QUAL_LABELS = {
  calculated: "\u043E\u0431\u0447\u0438\u0441\u043B\u0435\u043D\u043E",
  estimated: "\u0437\u0430 \u043E\u0446\u0456\u043D\u043A\u043E\u044E",
  about: "\u0431\u043B\u0438\u0437\u044C\u043A\u043E"
};
function lastDay(date) {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${date.slice(0, 7)}-${String(day).padStart(2, "0")}`;
}
function datePhrase(from, to, qual) {
  if (from === null) return null;
  const end = to ?? from;
  let text;
  if (end === from) text = from;
  else if (from.endsWith("-01-01") && end === `${from.slice(0, 4)}-12-31`) text = from.slice(0, 4);
  else if (from.endsWith("-01") && end === lastDay(from)) text = from.slice(0, 7);
  else text = `${from} \u2013 ${end}`;
  const how = qual === null || qual === "exact" ? "" : ` (${QUAL_LABELS[qual] ?? qual})`;
  return `${text}${how}`;
}
var PLACE_LABELS = {
  country: "\u043A\u0440\u0430\u0457\u043D\u0430",
  region: "\u0433\u0443\u0431\u0435\u0440\u043D\u0456\u044F",
  district: "\u043F\u043E\u0432\u0456\u0442",
  volost: "\u0432\u043E\u043B\u043E\u0441\u0442\u044C",
  parish: "\u043F\u0430\u0440\u0430\u0444\u0456\u044F",
  settlement: "\u0441\u0435\u043B\u043E",
  colony: "\u043A\u043E\u043B\u043E\u043D\u0456\u044F",
  hamlet: "\u0445\u0443\u0442\u0456\u0440",
  church: "\u0446\u0435\u0440\u043A\u0432\u0430",
  cemetery: "\u0446\u0432\u0438\u043D\u0442\u0430\u0440",
  street: "\u0432\u0443\u043B\u0438\u0446\u044F",
  building: "\u0431\u0443\u0434\u0438\u043D\u043E\u043A"
};
var GENDER_LABELS = { male: "\u0447\u043E\u043B\u043E\u0432\u0456\u043A", female: "\u0436\u0456\u043D\u043A\u0430" };
var NAME_PART_LABELS = {
  given: "\u0456\u043C'\u044F",
  patronymic: "\u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456",
  surname: "\u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435",
  place: "\u043C\u0456\u0441\u0446\u0435"
};
var SEGMENT_LABELS = {
  record: "\u0437\u0430\u043F\u0438\u0441",
  line: "\u0440\u044F\u0434\u043E\u043A",
  word: "\u0441\u043B\u043E\u0432\u043E"
};
var ORIGIN_LABELS = {
  model: "\u043C\u043E\u0434\u0435\u043B\u044C",
  reading: "\u0447\u0438\u0442\u0430\u043D\u043D\u044F",
  manual: "\u0432\u0440\u0443\u0447\u043D\u0443"
};
var KIND_LABELS = {
  person: "\u043B\u044E\u0434\u0438\u043D\u0430",
  place: "\u043C\u0456\u0441\u0446\u0435",
  event: "\u043F\u043E\u0434\u0456\u044F",
  segment: "\u0442\u0435\u043A\u0441\u0442"
};
var STATUS_LABELS2 = {
  open: "\u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0438\u0439",
  confirmed: "\u043F\u0440\u0430\u0432\u0438\u043B\u044C\u043D\u043E",
  fixed: "\u0432\u0438\u043F\u0440\u0430\u0432\u043B\u0435\u043D\u043E",
  unknown: "\u043D\u0435 \u0447\u0438\u0442\u0430\u0454\u0442\u044C\u0441\u044F"
};
function word(labels, value) {
  return value === null ? "\u2014" : labels[value] ?? value;
}
function eventTitle(event) {
  const household = event.type === "confession" || event.type === "census";
  const head = household ? `\u0434\u0432\u0456\u0440 (${word(EVENT_LABELS, event.type)})` : word(EVENT_LABELS, event.type);
  const number = event.number === null ? "" : ` \u2116 ${event.number}`;
  const year = event.year === null ? "" : `, ${String(event.year)}`;
  return `${head}${number}${year}`;
}
function link(href, text) {
  return `<a href="${esc(href)}">${esc(text)}</a>`;
}
function personLink(caseName, person) {
  return link(sectionHref(caseName, "persons", person.id), person.label);
}
function eventLink(caseName, event) {
  return link(sectionHref(caseName, "events", event.id), eventTitle(event));
}
function placeLink(caseName, place) {
  return link(sectionHref(caseName, "places", place.id), place.name);
}
function scanLink(caseName, scan, segment) {
  return link(scanHref(caseName, scan.name, segment), `\u0441\u043A\u0430\u043D ${scan.name}`);
}
function frame(caseName, title, active, body, head = "") {
  return shell(`${title} \xB7 ${caseName}`, `${caseHeader(caseName, active)}${body}`, STYLE2 + head);
}
function pager(caseName, section, page2) {
  if (page2.pages <= 1) return `<p class="fine">\u0443\u0441\u044C\u043E\u0433\u043E ${String(page2.total)}</p>`;
  const prev = page2.page > 1 ? link(sectionHref(caseName, section, void 0, page2.page - 1), "\u2190 \u043F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u044F") : "";
  const next = page2.page < page2.pages ? link(sectionHref(caseName, section, void 0, page2.page + 1), "\u043D\u0430\u0441\u0442\u0443\u043F\u043D\u0430 \u2192") : "";
  return `<div class="g-pager">${prev}<span>\u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0430 ${String(page2.page)} \u0437 ${String(page2.pages)} \xB7 \u0443\u0441\u044C\u043E\u0433\u043E ${String(page2.total)}</span>${next}</div>`;
}
function table(head, rows, numbered = true) {
  if (rows.length === 0) return `<p class="g-note">\u041D\u0456\u0447\u043E\u0433\u043E \u043D\u0435\u043C\u0430\u0454.</p>`;
  return `<table class="g-table"><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(
    (cells) => `<tr>${cells.map((cell, i) => `<td${numbered && i === 0 ? ' class="n"' : ""}>${cell}</td>`).join("")}</tr>`
  ).join("")}</tbody></table>`;
}
function facts(rows) {
  const shown = rows.filter(
    (row2) => row2[1] !== null && row2[1] !== ""
  );
  return `<dl class="g-facts">${shown.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
}
function segmentBlock(caseName, scan, segment) {
  if (segment === null) return `<p class="g-note">\u041C\u0456\u0441\u0446\u044F \u043D\u0430 \u0441\u043A\u0430\u043D\u0456 \u043D\u0435\u043C\u0430\u0454.</p>`;
  const text = segment.text === null ? "" : `<div class="g-line">${esc(segment.text)}</div>`;
  return `${text}<p>${link(scanHref(caseName, scan.name, segment.id), `\u043D\u0430 \u0441\u043A\u0430\u043D\u0456: ${word(SEGMENT_LABELS, segment.kind)}, \u0440\u043E\u0437\u043C\u0456\u0442\u043A\u0430 v${String(segment.layout.version)} (${word(ORIGIN_LABELS, segment.layout.origin)})`)}</p>`;
}
function attributeList(list) {
  if (list.length === 0) return "";
  return `<h2>\u0410\u0442\u0440\u0438\u0431\u0443\u0442\u0438</h2><ul class="g-list">${list.map((a) => `<li>${esc(a.type)}: ${esc(a.value)}</li>`).join("")}</ul>`;
}
var num = (n) => String(n);
function scansListPage(caseName, page2) {
  const rows = page2.items.map((s) => [
    link(scanHref(caseName, s.name), s.name),
    `${num(s.width)} \xD7 ${num(s.height)}`,
    num(s.persons),
    num(s.events),
    s.layouts === 0 ? "\u2014" : num(s.layouts)
  ]);
  return frame(
    caseName,
    "\u0421\u043A\u0430\u043D\u0438",
    "scans",
    `<h2>\u0421\u043A\u0430\u043D\u0438</h2>${table(["\u0441\u043A\u0430\u043D", "\u0440\u043E\u0437\u043C\u0456\u0440", "\u043B\u044E\u0434\u0435\u0439", "\u043F\u043E\u0434\u0456\u0439", "\u0440\u043E\u0437\u043C\u0456\u0442\u043E\u043A"], rows, false)}${pager(caseName, "scans", page2)}`
  );
}
function personsListPage(caseName, page2) {
  const rows = page2.items.map((p) => [
    num(p.id),
    personLink(caseName, p),
    esc(word(GENDER_LABELS, p.gender)),
    esc(p.age ?? "\u2014"),
    p.event === null ? "\u2014" : eventLink(caseName, p.event),
    scanLink(caseName, p.scan)
  ]);
  return frame(
    caseName,
    "\u041B\u044E\u0434\u0438",
    "persons",
    `<h2>\u041B\u044E\u0434\u0438</h2>${table(["#", "\u0456\u043C'\u044F", "\u0441\u0442\u0430\u0442\u044C", "\u0432\u0456\u043A", "\u043F\u043E\u0434\u0456\u044F", "\u0441\u043A\u0430\u043D"], rows)}${pager(caseName, "persons", page2)}`
  );
}
function eventsListPage(caseName, page2) {
  const rows = page2.items.map((e) => [
    num(e.id),
    eventLink(caseName, e),
    esc(datePhrase(e.dateFrom, e.dateTo, e.dateQual) ?? "\u2014"),
    esc(e.place ?? "\u2014"),
    e.main === null ? "\u2014" : personLink(caseName, e.main),
    num(e.members),
    scanLink(caseName, e.scan)
  ]);
  return frame(
    caseName,
    "\u041F\u043E\u0434\u0456\u0457",
    "events",
    `<h2>\u041F\u043E\u0434\u0456\u0457</h2><p class="fine">\u0414\u0432\u043E\u0440\u0438 \u0439 \u0437\u0430\u043F\u0438\u0441\u0438 \u2014 \u0446\u0435 \u043F\u043E\u0434\u0456\u0457 \u0437 \u0443\u0447\u0430\u0441\u043D\u0438\u043A\u0430\u043C\u0438.</p>${table(["#", "\u043F\u043E\u0434\u0456\u044F", "\u0434\u0430\u0442\u0430", "\u043C\u0456\u0441\u0446\u0435", "\u0433\u043E\u043B\u043E\u0432\u043D\u0430 \u043E\u0441\u043E\u0431\u0430", "\u0443\u0447\u0430\u0441\u043D\u0438\u043A\u0456\u0432", "\u0441\u043A\u0430\u043D"], rows)}${pager(caseName, "events", page2)}`
  );
}
function tieWords(tie) {
  const names = TIE_LABELS[tie.type];
  const index = tie.personGender === "male" ? 0 : tie.personGender === "female" ? 1 : 2;
  const name = names === void 0 ? tie.type : names[index];
  return `${name}${tie.relation === null ? "" : ` (${tie.relation})`}`;
}
function tiesListPage(caseName, page2) {
  const rows = page2.items.map((t) => [
    link(sectionHref(caseName, "ties", t.id), num(t.id)),
    personLink(caseName, t.person),
    esc(tieWords(t)),
    personLink(caseName, t.other),
    scanLink(caseName, t.scan)
  ]);
  return frame(
    caseName,
    "\u0417\u0432'\u044F\u0437\u043A\u0438",
    "ties",
    `<h2>\u0417\u0432'\u044F\u0437\u043A\u0438</h2><p class="fine">\xAB\u041B\u044E\u0434\u0438\u043D\u0430 \u2014 \u0434\u0438\u0442\u0438\u043D\u0430 \u0456\u043D\u0448\u043E\u0457\xBB, \xAB\u043B\u044E\u0434\u0438\u043D\u0430 \u2014 \u0445\u0440\u0435\u0449\u0435\u043D\u0438\u0439 \u0456\u043D\u0448\u043E\u0457\xBB \u0442\u043E\u0449\u043E.</p>${table(["#", "\u043B\u044E\u0434\u0438\u043D\u0430", "\u0437\u0432'\u044F\u0437\u043E\u043A", "\u0437 \u043A\u0438\u043C", "\u0441\u043A\u0430\u043D"], rows)}${pager(caseName, "ties", page2)}`
  );
}
function placesListPage(caseName, page2) {
  const rows = page2.items.map((p) => [
    num(p.id),
    placeLink(caseName, p),
    esc(word(PLACE_LABELS, p.type)),
    num(p.persons),
    num(p.events),
    scanLink(caseName, p.scan)
  ]);
  return frame(
    caseName,
    "\u041C\u0456\u0441\u0446\u044F",
    "places",
    `<h2>\u041C\u0456\u0441\u0446\u044F</h2>${table(["#", "\u043D\u0430\u0437\u0432\u0430", "\u0432\u0438\u0434", "\u043B\u044E\u0434\u0435\u0439", "\u043F\u043E\u0434\u0456\u0439", "\u0441\u043A\u0430\u043D"], rows)}${pager(caseName, "places", page2)}`
  );
}
function personCardPage(caseName, card) {
  const birth = card.birth.from === null && card.birth.to === null ? null : `${card.birth.from === card.birth.to ? String(card.birth.from) : `${String(card.birth.from ?? "?")}\u2013${String(card.birth.to ?? "?")}`}${card.birth.qual === null || card.birth.qual === "exact" ? "" : ` (${esc(QUAL_LABELS[card.birth.qual] ?? card.birth.qual)})`}`;
  const ties = card.ties.length === 0 ? `<p class="g-note">\u0417\u0432'\u044F\u0437\u043A\u0456\u0432 \u043D\u0435\u043C\u0430\u0454.</p>` : `<ul class="g-list">${card.ties.map((t) => {
    const self = esc(card.label);
    const kind = link(sectionHref(caseName, "ties", t.id), tieWords(t));
    const other = personLink(caseName, t.other);
    return `<li>${t.side === "person" ? `${self} \u2014 ${kind} \u2014 ${other}` : `${other} \u2014 ${kind} \u2014 ${self}`}</li>`;
  }).join("")}</ul>`;
  const mentions = card.mentions.length === 0 ? "" : `<h2>\u041F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u0456 \u0437\u0433\u0430\u0434\u043A\u0438</h2><ul class="g-list">${card.mentions.map(
    (m) => `<li>${esc(word(NAME_PART_LABELS, m.kind))}: <strong>${esc(m.text)}</strong>${m.segment === null ? "" : ` \xB7 ${link(scanHref(caseName, card.scan.name, m.segment.id), "\u043D\u0430 \u0441\u043A\u0430\u043D\u0456")}`}</li>`
  ).join("")}</ul>`;
  const doubts = card.doubts.length === 0 ? "" : `<h2>\u0421\u0443\u043C\u043D\u0456\u0432\u0438</h2><ul class="g-list">${card.doubts.map(
    (d) => `<li>${link(`/c/${encodeURIComponent(caseName)}/doubts?run=${String(d.run)}#i${String(d.id)}`, `\u0441\u0443\u043C\u043D\u0456\u0432 ${String(d.id)}`)} \xB7 ${esc(word(NAME_PART_LABELS, d.element))}: ${esc(d.readText ?? "\u2014")}${d.variants === null ? "" : ` (\u0432\u0430\u0440\u0456\u0430\u043D\u0442\u0438: ${esc(d.variants)})`} \xB7 ${esc(word(STATUS_LABELS2, d.status))}</li>`
  ).join("")}</ul>`;
  const body = `<h2>${esc(card.label)}</h2>
    ${segmentBlock(caseName, card.scan, card.segment)}
    ${facts([
    ["\u0456\u043C'\u044F", card.given === null ? null : esc(card.given)],
    ["\u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456", card.patronymic === null ? null : esc(card.patronymic)],
    ["\u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435", card.surname === null ? null : esc(card.surname)],
    ["\u0441\u0442\u0430\u0442\u044C", card.gender === null ? null : esc(word(GENDER_LABELS, card.gender))],
    ["\u0432\u0456\u043A", card.age === null ? null : esc(card.age)],
    ["\u043D\u0430\u0440\u043E\u0434\u0436\u0435\u043D\u043D\u044F", birth],
    ["\u043F\u043E\u0434\u0456\u044F", card.event === null ? null : eventLink(caseName, card.event)],
    ["\u0437\u0432\u0456\u0434\u043A\u0438", card.place === null ? null : placeLink(caseName, card.place)],
    ["\u0441\u043A\u0430\u043D", scanLink(caseName, card.scan, card.segment?.id)],
    ["\u043F\u0440\u043E\u0433\u0456\u043D", num(card.run)]
  ])}
    <h2>\u0417\u0432'\u044F\u0437\u043A\u0438</h2>${ties}${mentions}${doubts}${attributeList(card.attributes)}`;
  return frame(caseName, card.label, "persons", body);
}
function eventCardPage(caseName, card) {
  const written = datePhrase(card.dateFrom, card.dateTo, card.dateQual);
  const date = written === null ? null : esc(written);
  const members = card.members.length === 0 ? `<p class="g-note">\u0423\u0447\u0430\u0441\u043D\u0438\u043A\u0456\u0432 \u043D\u0435\u043C\u0430\u0454.</p>` : `<ul class="g-list">${card.members.map((p) => `<li>${personLink(caseName, p)}${card.main?.id === p.id ? " \xB7 \u0433\u043E\u043B\u043E\u0432\u043D\u0430 \u043E\u0441\u043E\u0431\u0430" : ""}</li>`).join("")}</ul>`;
  const ties = card.ties.length === 0 ? "" : `<h2>\u0417\u0432'\u044F\u0437\u043A\u0438</h2><ul class="g-list">${card.ties.map(
    (t) => `<li>${personLink(caseName, t.person)} \u2014 ${link(sectionHref(caseName, "ties", t.id), tieWords(t))} \u2014 ${personLink(caseName, t.other)}</li>`
  ).join("")}</ul>`;
  const title = eventTitle(card);
  const body = `<h2>${esc(title)}</h2>
    ${segmentBlock(caseName, card.scan, card.segment)}
    ${facts([
    ["\u0432\u0438\u0434", esc(word(EVENT_LABELS, card.type))],
    ["\u0434\u0430\u0442\u0430", date],
    ["\u0434\u0430\u0442\u0430 \u0437\u0430\u043F\u0438\u0441\u0443", card.regDate === null ? null : esc(card.regDate)],
    ["\u0440\u0456\u043A", card.year === null ? null : num(card.year)],
    ["\u043D\u043E\u043C\u0435\u0440", card.number === null ? null : esc(card.number)],
    ["\u043C\u0456\u0441\u0446\u0435", card.place === null ? null : placeLink(caseName, card.place)],
    ["\u0433\u043E\u043B\u043E\u0432\u043D\u0430 \u043E\u0441\u043E\u0431\u0430", card.main === null ? null : personLink(caseName, card.main)],
    ["\u0441\u043A\u0430\u043D", scanLink(caseName, card.scan, card.segment?.id)],
    ["\u043F\u0440\u043E\u0433\u0456\u043D", num(card.run)]
  ])}
    <h2>\u0423\u0447\u0430\u0441\u043D\u0438\u043A\u0438</h2>${members}${ties}${attributeList(card.attributes)}`;
  return frame(caseName, title, "events", body);
}
function tieCardPage(caseName, card) {
  const body = `<h2>${esc(card.person.label)} \u2014 ${esc(tieWords(card))} \u2014 ${esc(card.other.label)}</h2>
    ${segmentBlock(caseName, card.scan, card.segment)}
    ${facts([
    ["\u043B\u044E\u0434\u0438\u043D\u0430", personLink(caseName, card.person)],
    ["\u0437\u0432'\u044F\u0437\u043E\u043A", esc(tieWords(card))],
    ["\u0437 \u043A\u0438\u043C", personLink(caseName, card.other)],
    ["\u043F\u043E\u043A\u043E\u043B\u0456\u043D\u044C \u0443\u0433\u043E\u0440\u0443", card.up === null ? null : num(card.up)],
    ["\u043F\u043E\u043A\u043E\u043B\u0456\u043D\u044C \u0443\u043D\u0438\u0437", card.down === null ? null : num(card.down)],
    ["\u043F\u043E\u0434\u0456\u044F", card.eventRef === null ? null : eventLink(caseName, card.eventRef)],
    ["\u0441\u043A\u0430\u043D", scanLink(caseName, card.scan, card.segment?.id)]
  ])}${attributeList(card.attributes)}`;
  return frame(caseName, `\u0437\u0432'\u044F\u0437\u043E\u043A ${num(card.id)}`, "ties", body);
}
function placeCardPage(caseName, card) {
  const more = (shown, total2) => total2 > shown ? `<p class="fine">\u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043E ${num(shown)} \u0437 ${num(total2)}</p>` : "";
  const persons = card.persons.items.length === 0 ? `<p class="g-note">\u041B\u044E\u0434\u0435\u0439 \u0437 \u0446\u044C\u043E\u0433\u043E \u043C\u0456\u0441\u0446\u044F \u043D\u0435\u043C\u0430\u0454.</p>` : `<ul class="g-list">${card.persons.items.map((p) => `<li>${personLink(caseName, p)}</li>`).join("")}</ul>${more(card.persons.items.length, card.persons.total)}`;
  const events = card.events.items.length === 0 ? `<p class="g-note">\u041F\u043E\u0434\u0456\u0439 \u0443 \u0446\u044C\u043E\u043C\u0443 \u043C\u0456\u0441\u0446\u0456 \u043D\u0435\u043C\u0430\u0454.</p>` : `<ul class="g-list">${card.events.items.map((e) => `<li>${eventLink(caseName, e)}</li>`).join("")}</ul>${more(card.events.items.length, card.events.total)}`;
  const body = `<h2>${esc(card.name)}</h2>
    ${segmentBlock(caseName, card.scan, card.segment)}
    ${facts([
    ["\u0432\u0438\u0434", card.type === null ? null : esc(word(PLACE_LABELS, card.type))],
    ["\u0441\u043A\u0430\u043D", scanLink(caseName, card.scan, card.segment?.id)]
  ])}
    <h2>\u041F\u043E\u0434\u0456\u0457</h2>${events}<h2>\u041B\u044E\u0434\u0438 \u0437\u0432\u0456\u0434\u0441\u0438</h2>${persons}${attributeList(card.attributes)}`;
  return frame(caseName, card.name, "places", body);
}
function hitHref(hit) {
  switch (hit.kind) {
    case "person":
      return sectionHref(hit.case, "persons", hit.id);
    case "place":
      return sectionHref(hit.case, "places", hit.id);
    case "event":
      return sectionHref(hit.case, "events", hit.id);
    case "segment":
      return scanHref(hit.case, hit.scan.name, hit.id);
  }
}
function searchPage(data) {
  const kinds = ["person", "place", "event", "segment"].map(
    (k) => `<option value="${k}"${data.kind === k ? " selected" : ""}>${KIND_LABELS[k]}</option>`
  ).join("");
  const scope = data.caseName === void 0 ? `<p class="fine">\u0428\u0443\u043A\u0430\u0454\u043C\u043E \u0432 \u0443\u0441\u0456\u0445 \u0441\u043F\u0440\u0430\u0432\u0430\u0445.</p>` : `<p class="fine">\u0428\u0443\u043A\u0430\u0454\u043C\u043E \u0443 \u0441\u043F\u0440\u0430\u0432\u0456 <a href="${esc(`/c/${encodeURIComponent(data.caseName)}/scans`)}">${esc(data.caseName)}</a> \xB7 <a href="${esc(`/search?q=${encodeURIComponent(data.text)}`)}">\u0432 \u0443\u0441\u0456\u0445 \u0441\u043F\u0440\u0430\u0432\u0430\u0445</a></p>`;
  const form2 = `<form class="g-search" method="get" action="/search">${data.caseName === void 0 ? "" : `<input type="hidden" name="case" value="${esc(data.caseName)}">`}<input type="search" name="q" value="${esc(data.text)}" aria-label="\u0437\u0430\u043F\u0438\u0442" autofocus><select name="kind"><option value="">\u0443\u0441\u0435</option>${kinds}</select><button>\u0437\u043D\u0430\u0439\u0442\u0438</button></form>`;
  let results = "";
  if (data.result !== null) {
    const rebuilt = data.result.rebuilt.length === 0 ? "" : `<p class="fine">\u041F\u043E\u0448\u0443\u043A\u043E\u0432\u0438\u0439 \u0456\u043D\u0434\u0435\u043A\u0441 \u0432\u0456\u0434\u0431\u0443\u0434\u043E\u0432\u0430\u043D\u043E (\u0431\u0430\u043D\u043A\u0430 \u0437\u043C\u0456\u043D\u0438\u043B\u0430\u0441\u044C \u0430\u0431\u043E \u0456\u043D\u0434\u0435\u043A\u0441\u0443 \u043D\u0435 \u0431\u0443\u043B\u043E): ${data.result.rebuilt.map(esc).join(", ")}</p>`;
    const hits = data.result.hits.length === 0 ? `<p class="g-note">\u041D\u0456\u0447\u043E\u0433\u043E \u043D\u0435 \u0437\u043D\u0430\u0439\u0434\u0435\u043D\u043E.</p>` : `<ul class="g-hits">${data.result.hits.map((hit) => {
      const where = hit.kind === "segment" ? "" : ` \xB7 ${link(scanHref(hit.case, hit.scan.name, hit.segment), `\u043D\u0430 \u0441\u043A\u0430\u043D\u0456 ${hit.scan.name}`)}`;
      return `<li><span class="kind">${KIND_LABELS[hit.kind]}</span>${link(hitHref(hit), hit.label)}${where}<span class="case">${esc(hit.case)}</span></li>`;
    }).join("")}</ul>`;
    results = `${rebuilt}${hits}`;
  }
  return shell(
    data.text === "" ? "\u041F\u043E\u0448\u0443\u043A" : `${data.text} \xB7 \u043F\u043E\u0448\u0443\u043A`,
    `${data.caseName === void 0 ? "" : caseHeader(data.caseName, null)}<h1>\u041F\u043E\u0448\u0443\u043A</h1>${scope}${form2}${results}<p><a href="/">\u2190 \u0434\u043E \u0441\u043F\u0440\u0430\u0432</a></p>`,
    STYLE2
  );
}

// src/gortach/find.ts
var FIND_LIMIT = 50;
function findInCases(cases, query2) {
  if (query2.text.trim() === "") return { hits: [], rebuilt: [] };
  const result = searchCases(cases, query2.text, {
    build: "missing-or-stale",
    kinds: query2.kind === void 0 ? void 0 : [query2.kind],
    limit: FIND_LIMIT,
    only: query2.case === void 0 ? void 0 : [query2.case]
  });
  const segmentsByCase = /* @__PURE__ */ new Map();
  for (const hit of result.hits) {
    if (hit.kind !== "segment") continue;
    const list = segmentsByCase.get(hit.case) ?? [];
    list.push(hit.id);
    segmentsByCase.set(hit.case, list);
  }
  const shown = /* @__PURE__ */ new Map();
  for (const [key, ids] of segmentsByCase) {
    const bank = cases.openBank(key);
    try {
      shown.set(key, shownSegments(bank, ids));
    } finally {
      bank.close();
    }
  }
  return {
    hits: result.hits.filter(
      (hit) => hit.kind !== "segment" || (shown.get(hit.case)?.has(hit.id) ?? false)
    ),
    rebuilt: result.built
  };
}

// src/gortach/scan-blocks.ts
function emptyBlock(segment) {
  return { segment, words: [], persons: [], ties: [], events: [], items: [], children: [] };
}
function placeholders2(values) {
  return values.map(() => "?").join(", ");
}
function comparePositions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i];
    const y = b[i];
    if (x === void 0) return -1;
    if (y === void 0) return 1;
    if (x !== y) return x - y;
  }
  return 0;
}
var pathRow = external_exports.object({
  id: external_exports.number(),
  version: external_exports.number(),
  o0: external_exports.number(),
  o1: external_exports.number().nullable(),
  o2: external_exports.number().nullable()
});
function segmentPaths(db, ids) {
  const unique = [...new Set(ids)];
  const out = /* @__PURE__ */ new Map();
  for (let from = 0; from < unique.length; from += 500) {
    const chunk = unique.slice(from, from + 500);
    for (const row2 of selectRows(
      db,
      pathRow,
      `select g.id, l.version, g.ord as o0, p.ord as o1, pp.ord as o2
         from segment g join layout l on l.id = g.layout_id
         left join segment p on p.id = g.parent_id
         left join segment pp on pp.id = p.parent_id
        where g.id in (${placeholders2(chunk)})`,
      chunk
    )) {
      const ords = [row2.o2, row2.o1, row2.o0].filter((o) => o !== null);
      out.set(row2.id, [row2.version, ...ords]);
    }
  }
  return out;
}
var NO_PLACE = Number.MAX_SAFE_INTEGER;
var openRow = external_exports.object({
  item: external_exports.number(),
  person: external_exports.number(),
  scan: external_exports.number(),
  segment: external_exports.number().nullable()
});
var OPEN_SQL = {
  doubt: `select d.id as item, d.person_id as person, d.scan_id as scan,
                 coalesce(p.segment_id, d.segment_id) as segment
            from doubt d join person p on p.id = d.person_id
           where d.run_id = ? and d.status = 'open'`,
  sample: `select sm.id as item, m.person_id as person, m.scan_id as scan,
                  coalesce(p.segment_id, m.segment_id) as segment
             from sample sm join name_mention m on m.id = sm.name_mention_id
             join person p on p.id = m.person_id
            where sm.run_id = ? and sm.status = 'open'`
};
function keyOf(scanIndex, paths, scan, segment, person) {
  const path = segment === null ? void 0 : paths.get(segment);
  return [scanIndex.get(scan) ?? NO_PLACE, ...path ?? [NO_PLACE], -1, person];
}
function openItems(db, set, run, order, scanIndex) {
  const rows = selectRows(db, openRow, OPEN_SQL[set], [run]);
  const paths = segmentPaths(
    db,
    rows.flatMap((r) => r.segment === null ? [] : [r.segment])
  );
  return rows.map((r) => ({
    person: r.person,
    scan: order[scanIndex.get(r.scan) ?? -1] ?? { id: r.scan, name: "" },
    segment: r.segment,
    key: keyOf(scanIndex, paths, r.scan, r.segment, r.person)
  })).toSorted((a, b) => comparePositions(a.key, b.key));
}
function jumpsFor(items, person, key) {
  let prev = null;
  let next = null;
  for (const item of items) {
    if (item.person === person) continue;
    const c = comparePositions(item.key, key);
    if (c < 0) prev = item;
    else if (c > 0 && next === null) next = item;
  }
  const jump = (item) => item === null ? null : { scan: item.scan, segment: item.segment };
  return { prev: jump(prev), next: jump(next) };
}
function neighbour(db, scan) {
  if (scan === void 0) return null;
  const versions = selectRows(
    db,
    external_exports.object({ version: external_exports.number() }),
    "select version from layout where scan_id = ? order by version",
    [scan.id]
  ).map((row2) => row2.version);
  return { ...scan, versions };
}
var personRow = external_exports.object({
  id: external_exports.number(),
  given: external_exports.string().nullable(),
  patronymic: external_exports.string().nullable(),
  surname: external_exports.string().nullable(),
  segment_id: external_exports.number().nullable()
});
var tieRow = external_exports.object({
  id: external_exports.number(),
  type: external_exports.string(),
  relation: external_exports.string().nullable(),
  segment_id: external_exports.number().nullable(),
  person_id: external_exports.number(),
  p_gender: external_exports.string().nullable(),
  p_given: external_exports.string().nullable(),
  p_patronymic: external_exports.string().nullable(),
  p_surname: external_exports.string().nullable(),
  other_id: external_exports.number(),
  o_given: external_exports.string().nullable(),
  o_patronymic: external_exports.string().nullable(),
  o_surname: external_exports.string().nullable()
});
function scanPanel(db, view, run) {
  const scanId = view.scan.id;
  const order = scanOrder(db);
  const scanIndex = new Map(order.map((scan, i) => [scan.id, i]));
  const at = scanIndex.get(scanId) ?? -1;
  const blockOf = /* @__PURE__ */ new Map();
  const blocks = [];
  const shown = new Map(view.segments.map((s) => [s.id, s]));
  for (const segment of view.segments) {
    const parent = segment.parent === null ? void 0 : shown.get(segment.parent);
    const parentBlock = parent === void 0 ? void 0 : blockOf.get(parent.id);
    if (segment.kind === "word" && parentBlock !== void 0) {
      parentBlock.words.push(segment);
      blockOf.set(segment.id, parentBlock);
      continue;
    }
    const block = emptyBlock(segment);
    blockOf.set(segment.id, block);
    if (parentBlock !== void 0 && parent?.kind === "record") parentBlock.children.push(block);
    else blocks.push(block);
  }
  const rest = emptyBlock(null);
  const placeOf = (segment) => (segment === null ? void 0 : blockOf.get(segment)) ?? rest;
  const items = run === null ? [] : [...listItems(db, "doubt", run, { scanId }), ...listItems(db, "sample", run, { scanId })];
  const itemsOf = /* @__PURE__ */ new Map();
  for (const item of items) {
    if (item.personId === null) {
      placeOf(item.segmentId).items.push(item);
      continue;
    }
    const list = itemsOf.get(item.personId) ?? [];
    list.push(item);
    itemsOf.set(item.personId, list);
  }
  const named = /* @__PURE__ */ new Map();
  for (const segment of view.segments)
    for (const link2 of segment.links)
      if (link2.person !== null && !named.has(link2.person)) named.set(link2.person, segment.id);
  const persons = selectRows(
    db,
    personRow,
    "select id, given, patronymic, surname, segment_id from person where scan_id = ? order by id",
    [scanId]
  );
  const verified = verifiedAmong(
    db,
    "person",
    persons.map((p) => p.id)
  );
  const open = {
    doubt: run === null ? [] : openItems(db, "doubt", run, order, scanIndex),
    sample: run === null ? [] : openItems(db, "sample", run, order, scanIndex)
  };
  const personPaths = segmentPaths(
    db,
    persons.flatMap((p) => p.segment_id === null ? [] : [p.segment_id])
  );
  const blockOfPerson = /* @__PURE__ */ new Map();
  for (const p of persons) {
    const own = p.segment_id !== null && shown.has(p.segment_id) ? p.segment_id : null;
    const block = placeOf(own ?? named.get(p.id) ?? null);
    blockOfPerson.set(p.id, block);
    const key = keyOf(scanIndex, personPaths, scanId, p.segment_id, p.id);
    block.persons.push({
      id: p.id,
      label: personLabel(p),
      given: p.given,
      patronymic: p.patronymic,
      surname: p.surname,
      segment: own,
      verified: verified.has(p.id),
      items: itemsOf.get(p.id) ?? [],
      jumps: { doubt: jumpsFor(open.doubt, p.id, key), sample: jumpsFor(open.sample, p.id, key) }
    });
  }
  for (const t of selectRows(
    db,
    tieRow,
    `select t.id, t.type, t.relation, t.segment_id,
            t.person_id, p.gender as p_gender, p.given as p_given, p.patronymic as p_patronymic, p.surname as p_surname,
            t.other_id, o.given as o_given, o.patronymic as o_patronymic, o.surname as o_surname
       from tie t join person p on p.id = t.person_id join person o on o.id = t.other_id
      where t.scan_id = ? order by t.id`,
    [scanId]
  )) {
    const own = t.segment_id === null ? void 0 : blockOf.get(t.segment_id);
    (own ?? blockOfPerson.get(t.person_id) ?? rest).ties.push({
      id: t.id,
      type: t.type,
      relation: t.relation,
      personGender: t.p_gender,
      person: {
        id: t.person_id,
        label: personLabel({ given: t.p_given, patronymic: t.p_patronymic, surname: t.p_surname })
      },
      other: {
        id: t.other_id,
        label: personLabel({ given: t.o_given, patronymic: t.o_patronymic, surname: t.o_surname })
      }
    });
  }
  for (const event of view.events) placeOf(event.segment).events.push(event);
  const hasAnything = (b) => b.persons.length + b.ties.length + b.events.length + b.items.length > 0;
  return {
    blocks,
    rest: hasAnything(rest) ? rest : null,
    prev: neighbour(db, order[at - 1]),
    next: at === -1 ? null : neighbour(db, order[at + 1])
  };
}
function findBlock(panel, segment) {
  if (segment === null) return panel.rest;
  const walk = (list) => {
    for (const block of list) {
      if (block.segment?.id === segment) return block;
      const inner = walk(block.children);
      if (inner !== null) return inner;
    }
    return null;
  };
  return walk(panel.blocks);
}

// src/gortach/scan-hotkeys.ts
function hotkeyAction(e) {
  if (e.altKey) return null;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl) {
    if (e.code === "Slash" && !e.shiftKey) return "invert";
    if (e.code === "KeyK") return e.shiftKey ? "more-contrast" : "brighter";
    if (e.code === "KeyJ") return e.shiftKey ? "less-contrast" : "darker";
    return null;
  }
  if (e.key === "?") return "help";
  if (e.shiftKey) {
    switch (e.code) {
      case "KeyR":
        return "turn";
      case "KeyD":
        return "download";
      case "ArrowUp":
        return "pan-up";
      case "ArrowDown":
        return "pan-down";
      case "ArrowLeft":
        return "pan-left";
      case "ArrowRight":
        return "pan-right";
      case "Equal":
        return "zoom-in";
      // «?» on the US layout, where the key is read before the layout gives «?».
      case "Slash":
        return "help";
      default:
        return null;
    }
  }
  switch (e.code) {
    case "Equal":
    case "NumpadAdd":
      return "zoom-in";
    case "Minus":
    case "NumpadSubtract":
      return "zoom-out";
    case "ArrowLeft":
      return "prev-scan";
    case "ArrowRight":
      return "next-scan";
    case "ArrowUp":
      return "prev-block";
    case "ArrowDown":
      return "next-block";
    case "Space":
      return "check";
    case "Enter":
    case "NumpadEnter":
      return "edit";
    default:
      return null;
  }
}
function adjustLook(look, action) {
  const by = action === "brighter" || action === "more-contrast" ? 0.1 : action === "darker" || action === "less-contrast" ? -0.1 : 0;
  const part = action === "brighter" || action === "darker" ? "brightness" : "contrast";
  if (by !== 0) {
    const level = Math.min(3, Math.max(0.2, Math.round((look[part] + by) * 10) / 10));
    return part === "brightness" ? { ...look, brightness: level } : { ...look, contrast: level };
  }
  if (action === "invert") return { ...look, invert: !look.invert };
  if (action === "turn") return { ...look, turns: (look.turns + 1) % 4 };
  return look;
}
function lookFilter(look) {
  const parts = [];
  if (look.invert) parts.push("invert(1)");
  if (look.brightness !== 1) parts.push(`brightness(${String(look.brightness)})`);
  if (look.contrast !== 1) parts.push(`contrast(${String(look.contrast)})`);
  return parts.join(" ");
}
function readLook(text) {
  const plain = { invert: false, brightness: 1, contrast: 1, turns: 0 };
  if (text === null) return plain;
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return plain;
  }
  if (typeof value !== "object" || value === null) return plain;
  const v = { ...value };
  const { invert, brightness, contrast, turns } = v;
  if (typeof invert !== "boolean" || typeof brightness !== "number" || typeof contrast !== "number")
    return plain;
  if (brightness < 0.2 || brightness > 3 || contrast < 0.2 || contrast > 3) return plain;
  if (turns !== 0 && turns !== 1 && turns !== 2 && turns !== 3) return plain;
  return { invert, brightness, contrast, turns };
}
function turnBox(box, turns, width, height) {
  const [x, y, w, h] = box;
  switch ((turns % 4 + 4) % 4) {
    case 1:
      return [height - y - h, x, h, w];
    case 2:
      return [width - x - w, height - y - h, w, h];
    case 3:
      return [y, width - x - w, h, w];
    default:
      return [x, y, w, h];
  }
}
function turnTransform(turns, width, height) {
  switch ((turns % 4 + 4) % 4) {
    case 1:
      return `translate(${String(height)}px,0px) rotate(90deg)`;
    case 2:
      return `translate(${String(width)}px,${String(height)}px) rotate(180deg)`;
    case 3:
      return `translate(0px,${String(width)}px) rotate(270deg)`;
    default:
      return "";
  }
}
var HOTKEYS = [
  { keys: "Ctrl + /", what: "\u0456\u043D\u0432\u0435\u0440\u0442\u0443\u0432\u0430\u0442\u0438 \u043A\u043E\u043B\u044C\u043E\u0440\u0438 \u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F" },
  { keys: "Ctrl + K", what: "\u0437\u0431\u0456\u043B\u044C\u0448\u0438\u0442\u0438 \u044F\u0441\u043A\u0440\u0430\u0432\u0456\u0441\u0442\u044C" },
  { keys: "Ctrl + J", what: "\u0437\u043C\u0435\u043D\u0448\u0438\u0442\u0438 \u044F\u0441\u043A\u0440\u0430\u0432\u0456\u0441\u0442\u044C" },
  { keys: "Ctrl + Shift + K", what: "\u0437\u0431\u0456\u043B\u044C\u0448\u0438\u0442\u0438 \u043A\u043E\u043D\u0442\u0440\u0430\u0441\u0442" },
  { keys: "Ctrl + Shift + J", what: "\u0437\u043C\u0435\u043D\u0448\u0438\u0442\u0438 \u043A\u043E\u043D\u0442\u0440\u0430\u0441\u0442" },
  { keys: "=", what: "\u0437\u0431\u0456\u043B\u044C\u0448\u0438\u0442\u0438 \u043C\u0430\u0441\u0448\u0442\u0430\u0431" },
  { keys: "-", what: "\u0437\u043C\u0435\u043D\u0448\u0438\u0442\u0438 \u043C\u0430\u0441\u0448\u0442\u0430\u0431" },
  { keys: "Shift + R", what: "\u043F\u043E\u0432\u0435\u0440\u043D\u0443\u0442\u0438 \u0441\u043A\u0430\u043D \u043F\u0440\u0430\u0432\u043E\u0440\u0443\u0447" },
  { keys: "Shift + \u2191 \u2193 \u2190 \u2192", what: "\u043F\u043E\u0441\u0443\u043D\u0443\u0442\u0438 \u0441\u043A\u0430\u043D" },
  { keys: "Shift + D", what: "\u0437\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0438\u0442\u0438 \u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F" },
  { keys: "\u2190", what: "\u043F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u0456\u0439 \u0441\u043A\u0430\u043D" },
  { keys: "\u2192", what: "\u043D\u0430\u0441\u0442\u0443\u043F\u043D\u0438\u0439 \u0441\u043A\u0430\u043D" },
  { keys: "\u2191", what: "\u043F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u0456\u0439 \u0431\u043B\u043E\u043A" },
  { keys: "\u2193", what: "\u043D\u0430\u0441\u0442\u0443\u043F\u043D\u0438\u0439 \u0431\u043B\u043E\u043A" },
  { keys: "Space", what: "\u043F\u0435\u0440\u0435\u0432\u0456\u0440\u0435\u043D\u043E \u043B\u044E\u0434\u0438\u043D\u043E\u044E: \u0443\u0441\u0456 \u043B\u044E\u0434\u0438 \u0431\u043B\u043E\u043A\u0443 (\u0430\u0431\u043E \u0437\u043D\u044F\u0442\u0438 \u0437 \u0443\u0441\u0456\u0445)" },
  {
    keys: "Enter",
    what: "\u043F\u0440\u0430\u0432\u0438\u0442\u0438 \u0456\u043C'\u044F \u043B\u044E\u0434\u0438\u043D\u0438 \u0431\u043B\u043E\u043A\u0443; \u0443 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0456 \u2014 \u0437\u0431\u0435\u0440\u0435\u0433\u0442\u0438 \u0439 \u043F\u043E\u0437\u043D\u0430\u0447\u0438\u0442\u0438 \u043F\u0435\u0440\u0435\u0432\u0456\u0440\u0435\u043D\u043E\u044E"
  },
  { keys: "Tab", what: "\u0443 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440\u0456 \u2014 \u043D\u0430\u0441\u0442\u0443\u043F\u043D\u0435 \u043F\u043E\u043B\u0435 (\u0442\u0435\u043A\u0441\u0442 \u0432\u0438\u0434\u0456\u043B\u044F\u0454\u0442\u044C\u0441\u044F)" },
  { keys: "Esc", what: "\u0437\u0430\u043A\u0440\u0438\u0442\u0438 \u0440\u0435\u0434\u0430\u043A\u0442\u043E\u0440 \u0447\u0438 \u0446\u044E \u043F\u0456\u0434\u043A\u0430\u0437\u043A\u0443" },
  { keys: "?", what: "\u0446\u044F \u043F\u0456\u0434\u043A\u0430\u0437\u043A\u0430" }
];

// src/gortach/scan-page.ts
var DEFAULT_WIDTH_SHARE = 0.5;
function homeView(width, height, scanWidth, share, box, keep2) {
  const typical = width / (scanWidth * share);
  if (box === null) return { scale: typical, tx: 0, ty: 0 };
  const [x, y, w, h] = box;
  let scale = keep2 ?? typical;
  if (w * scale > width * 0.9 || h * scale > height * 0.9)
    scale = Math.min(width * 0.9 / w, height * 0.9 / h);
  return { scale, tx: width / 2 - (x + w / 2) * scale, ty: height / 2 - (y + h / 2) * scale };
}
var STYLE3 = `<style>
  :root { --amber: #b7791f; --amber-tint: #fbf1dc; --sky: #1b6fae; --sky-tint: #e3f0fa; --danger-tint: #f8e6e3; }
  html[data-theme="night"] { --amber: #e0a94a; --amber-tint: #3a2f1a; --sky: #62b6ea; --sky-tint: #18303f; --danger-tint: #3a2220; }
  .g-layouts { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; align-items: center; }
  .g-layouts a { padding: 3px 10px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); font-size: 14px; }
  .g-layouts a[aria-current="page"] { border-color: var(--grape); font-weight: 600; }
  .g-scanhead { display: flex; align-items: center; gap: 16px; margin: 20px 0 4px; }
  .g-scanhead h2 { margin: 0; }
  .vp-nav { position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); display: flex; gap: 8px; z-index: 2; }
  .g-arrow { padding: 4px 14px; border: 1px solid var(--line); border-radius: 6px; color: var(--ink); text-decoration: none; background: var(--card); white-space: nowrap; box-shadow: 0 2px 8px rgb(0 0 0 / 0.25); }
  .g-arrow.off { color: var(--muted); opacity: 0.6; }
  .g-todo { display: inline-flex; gap: 4px; align-items: center; order: 3; flex-basis: 100%; }
  .g-todo button { font: inherit; padding: 0 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; }
  .g-scan { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(300px, 1fr); gap: 16px; align-items: start; }
  @media (max-width: 860px) { .g-scan { grid-template-columns: 1fr; } }
  .vp { position: relative; overflow: hidden; height: clamp(360px, 76vh, 1000px); border: 1px solid var(--line); background: #2c2824; cursor: grab; touch-action: none; user-select: none; }
  .vp.drag { cursor: grabbing; }
  .vp-in { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  .vp-in img { display: block; max-width: none; pointer-events: none; }
  .vp-zoom { position: absolute; right: 8px; top: 8px; display: flex; gap: 4px; z-index: 2; }
  .vp-zoom button { width: 32px; padding: 2px 0; font: inherit; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; }
  .vp-tools { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 6px 0; }
  .vp-tools a { display: inline-block; padding: 5px 12px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); }
  .g-mk { position: absolute; left: 0; top: 0; overflow: visible; }
  .g-mk polygon { fill: transparent; stroke-width: 1.5; vector-effect: non-scaling-stroke; pointer-events: all; cursor: pointer; }
  .g-mk .k-record { stroke: var(--grape); stroke-dasharray: 6 4; }
  .g-mk .k-line { stroke: #2f7fb5; }
  .g-mk .k-word { stroke: #c27c0e; }
  .g-mk polygon.sel { stroke: var(--danger); stroke-width: 3; fill: rgb(163 53 43 / 0.12); }
  .vp.hide-record .k-record, .vp.hide-line .k-line, .vp.hide-word .k-word { display: none; }
  .g-scan-side { position: relative; border: 1px solid var(--line); border-radius: 10px; background: var(--card); }
  .g-side-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 6px 12px; border-bottom: 1px solid var(--soft); font-size: 14px; color: var(--muted); }
  .g-side-head label { display: inline-flex; gap: 4px; align-items: center; }
  .g-side-toggle { display: none; margin-left: auto; font: inherit; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; padding: 2px 10px; }
  .g-side-body { position: relative; max-height: 76vh; overflow: auto; padding: 6px 10px 12px; }
  .g-run { margin: 12px 0 4px; color: var(--grape); font-size: 13px; font-weight: 600; }
  .g-blk { margin: 6px 0; padding: 6px 8px; border: 1px solid var(--soft); border-radius: 8px; cursor: pointer; }
  .g-blk .g-blk { margin: 6px 0 0 6px; }
  .g-blk.b-ok { border-color: var(--leaf); background: var(--leaf-tint); }
  /* The selected block: a thick dark frame, never green, which means \xABall checked\xBB. */
  .g-blk.sel { outline: 3px solid var(--ink); outline-offset: 1px; }
  .g-blk.k-record > .g-tx { color: var(--muted); font-size: 13px; }
  .g-tx { font: 17px/1.45 var(--serif); display: flex; gap: 6px; align-items: baseline; }
  .g-tx .t { flex: 1; }
  .g-tx mark { background: transparent; border-bottom: 2px solid #c27c0e; color: inherit; }
  .g-tx mark.sel { background: rgb(194 124 14 / 0.25); }
  .g-rest > .g-tx { font: 13px var(--sans); color: var(--muted); }
  .g-note { color: var(--muted); font-style: italic; }
  .g-p { margin: 6px 0 0; padding: 4px 8px; border-left: 4px solid var(--line); border-radius: 4px; cursor: default; }
  .g-p.v-1 { border-left-color: var(--leaf); background: var(--leaf-tint); }
  .g-p.has-sample { border-left-color: var(--sky); background: var(--sky-tint); }
  .g-p.has-doubt { border-left-color: var(--amber); background: var(--amber-tint); }
  .g-p.v-1.has-doubt, .g-p.v-1.has-sample { border-left-color: var(--leaf); background: var(--leaf-tint); }
  .g-p-line { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; }
  .g-p-name { font-weight: 600; color: inherit; }
  .g-chk { display: inline; margin: 0; }
  .g-chk input { width: 16px; height: 16px; accent-color: var(--leaf); vertical-align: -3px; }
  .g-tag { font-size: 12px; padding: 0 6px; border-radius: 99px; color: #fff; }
  .g-tag.doubt { background: var(--amber); }
  .g-tag.sample { background: var(--sky); }
  .g-jumps { display: inline-flex; gap: 2px; align-items: center; font-size: 12px; color: var(--muted); }
  .g-jumps a, .g-jumps span.off { display: inline-block; min-width: 18px; text-align: center; border: 1px solid var(--line); border-radius: 4px; text-decoration: none; color: inherit; background: var(--card); }
  .g-jumps span.off { opacity: 0.4; }
  .g-jumps .w { margin: 0 2px; }
  .g-edit { display: inline-block; }
  .g-edit summary { list-style: none; cursor: pointer; color: var(--muted); padding: 0 4px; }
  .g-edit summary::-webkit-details-marker { display: none; }
  .g-edit[open] { display: block; }
  .g-edit form, .g-it form { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 6px 0 0; }
  .g-edit input, .g-edit textarea, .g-it input { font: inherit; padding: 3px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); }
  .g-edit textarea { width: 100%; min-height: 3em; font: 16px var(--serif); }
  .g-blk button { font: inherit; font-size: 14px; padding: 3px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; }
  .g-blk button.ok { border-color: var(--leaf); color: var(--leaf); }
  .g-blk button.bad { border-color: var(--danger); color: var(--danger); }
  .g-it { margin: 4px 0 0; padding: 4px 8px; border-radius: 6px; font-size: 14px; background: var(--card); border: 1px solid var(--soft); }
  .g-it.tone-ok { background: var(--leaf-tint); box-shadow: inset 4px 0 var(--leaf); }
  .g-it.tone-error { background: var(--danger-tint); box-shadow: inset 4px 0 var(--danger); }
  .g-it .read { font: 500 16px var(--serif); }
  .g-it .meta { color: var(--muted); }
  .g-ev, .g-tie { margin: 4px 0 0; font-size: 14px; cursor: default; }
  .g-ev::before { content: "\u043F\u043E\u0434\u0456\u044F: "; color: var(--muted); }
  .g-err { color: var(--danger); font-size: 14px; margin: 4px 0 0; }
  .g-imgfail { display: none; }
  .img-failed .g-imgfail { display: block; }
  html.g-lock { overflow: hidden; }
  .g-scan.g-full { position: fixed; inset: 0; z-index: 1000; display: block; background: #2c2824; }
  .g-scan.g-full .vp { height: 100vh; border: 0; }
  .g-scan.g-full .vp-tools, .g-scan.g-full .g-imgfail { display: none; }
  .g-scan.g-full .g-scan-side { position: absolute; right: 16px; top: 50%; transform: translateY(-50%); width: min(440px, 42vw); box-shadow: 0 10px 40px rgb(0 0 0 / 0.35); z-index: 3; }
  .g-scan.g-full .g-side-body { max-height: 78vh; }
  .g-scan.g-full .g-side-toggle { display: inline-block; }
  .g-scan.g-full .g-scan-side.g-collapsed { width: auto; }
  .g-scan.g-full .g-scan-side.g-collapsed .g-side-body, .g-scan.g-full .g-scan-side.g-collapsed .g-layers, .g-scan.g-full .g-scan-side.g-collapsed .g-todo { display: none; }
  .g-keys-open { margin-left: auto; font: inherit; font-weight: 600; width: 26px; padding: 0; border: 1px solid var(--line); border-radius: 50%; background: var(--card); color: var(--ink); cursor: pointer; }
  .g-keys-open + .g-side-toggle { margin-left: 0; }
  .g-keys { max-width: min(560px, 92vw); border: 1px solid var(--line); border-radius: 10px; background: var(--card); color: var(--ink); padding: 12px 16px; box-shadow: 0 10px 40px rgb(0 0 0 / 0.35); }
  .g-keys::backdrop { background: rgb(0 0 0 / 0.3); }
  .g-keys h3 { margin: 0 0 8px; }
  .g-keys table { border-collapse: collapse; width: 100%; font-size: 14px; }
  .g-keys td { padding: 4px 8px; border-top: 1px solid var(--soft); vertical-align: top; }
  .g-keys td:first-child { white-space: nowrap; }
  .g-keys kbd { font: 600 12px var(--mono, monospace); padding: 1px 5px; border: 1px solid var(--line); border-radius: 4px; background: var(--paper, transparent); }
  .g-keys .g-keys-acts { display: flex; gap: 8px; justify-content: flex-end; margin: 10px 0 0; }
  .g-keys button { font: inherit; font-size: 14px; padding: 3px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; }
</style>`;
var SCRIPT = `<script>
document.addEventListener("DOMContentLoaded", () => {
  const scan = document.querySelector(".g-scan");
  if (!scan || !scan.querySelector(".vp")) return;
  const homeView = ${homeView.toString()};
  const hotkeyAction = ${hotkeyAction.toString()};
  const adjustLook = ${adjustLook.toString()};
  const lookFilter = ${lookFilter.toString()};
  const readLook = ${readLook.toString()};
  const turnBox = ${turnBox.toString()};
  const turnTransform = ${turnTransform.toString()};
  // How the image is shown (filters, turn): kept for the session of the tab, so it stays on the
  // next scan, whether it comes as a new page or in place in fullscreen.
  const LOOK_KEY = "gortach-look";
  const stored = () => { try { return sessionStorage.getItem(LOOK_KEY); } catch (error) { return null; } };
  let look = readLook(stored());
  const keepLook = () => { try { sessionStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch (error) { /* no storage: the look lives on this page only */ } };
  // What the scan shown does when the fullscreen goes on or off, and on a hot key; set by init.
  let onFull = () => {}, observer = null, onKey = () => false;
  const setFull = (on) => {
    scan.classList.toggle("g-full", on);
    document.documentElement.classList.toggle("g-lock", on);
    const button = scan.querySelector('[data-act="full"]');
    if (button) button.setAttribute("aria-pressed", String(on));
    if (on && scan.requestFullscreen && !document.fullscreenElement) scan.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    requestAnimationFrame(() => onFull());
  };
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && scan.classList.contains("g-full")) setFull(false);
  });
  // A field to type in: keys there are its own (a check box is not one).
  const FIELD = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable]';
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.isComposing) return;
    const target = e.target instanceof Element ? e.target : null;
    if (target && target.closest(FIELD)) {
      // Esc in the editor of a name closes it; Enter there saves the form (the browser does it).
      const editor = target.closest(".g-edit");
      if (e.key === "Escape" && editor) { e.preventDefault(); editor.open = false; target.blur(); }
      return;
    }
    if (document.querySelector("dialog[open]")) return;
    if (e.key === "Escape" && scan.classList.contains("g-full") && !document.fullscreenElement) { setFull(false); return; }
    const act = hotkeyAction(e);
    if (!act) return;
    // Enter on a link, button or summary the keyboard reached keeps its own meaning.
    if (act === "edit" && target && target.closest("a, button, summary")) return;
    if (onKey(act)) e.preventDefault();
  });
  // A button clicked with the mouse gives the focus back, so Space and Enter stay hot keys.
  scan.addEventListener("click", (e) => {
    const button = e.detail > 0 && e.target instanceof Element ? e.target.closest("button, summary, input[type=checkbox]") : null;
    if (button) button.blur();
  });
  // Another scan. A new page would leave the fullscreen (a browser lets a page go into it only on a
  // click), so in fullscreen the page loads the scan and puts it in place: the element in
  // fullscreen stays, only what is in it and around it changes.
  const go = async (href) => {
    if (!scan.classList.contains("g-full")) { location.href = href; return; }
    let doc = null;
    try {
      const answer = await fetch(href);
      if (answer.ok) doc = new DOMParser().parseFromString(await answer.text(), "text/html");
    } catch (error) { doc = null; }
    const fresh = doc && doc.querySelector(".g-scan");
    if (!fresh) { location.href = href; return; }
    const collapsed = scan.querySelector(".g-scan-side.g-collapsed") !== null;
    for (const node of [...scan.parentNode.childNodes]) if (node !== scan) node.remove();
    let before = true;
    for (const node of [...fresh.parentNode.childNodes]) {
      if (node === fresh) { before = false; continue; }
      const copy = document.importNode(node, true);
      if (before) scan.before(copy); else scan.parentNode.append(copy);
    }
    scan.classList.remove("img-failed");
    scan.replaceChildren(...[...fresh.childNodes].map((node) => document.importNode(node, true)));
    document.title = doc.title;
    history.pushState(null, "", href);
    init();
    const side = scan.querySelector(".g-scan-side");
    const toggle = scan.querySelector(".g-side-toggle");
    if (collapsed && side && toggle) toggle.click();
    const button = scan.querySelector('[data-act="full"]');
    if (button) button.setAttribute("aria-pressed", "true");
  };
  scan.addEventListener("click", (e) => {
    const a = e.target.closest("a.g-arrow, a[data-jump]");
    if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || !scan.classList.contains("g-full")) return;
    e.preventDefault();
    go(a.href);
  });
  // A page put in place by go has its own address: going back loads the page of that address.
  window.addEventListener("popstate", () => location.reload());
  const init = () => {
  const vp = scan.querySelector(".vp");
  if (!vp) return;
  const side = scan.querySelector(".g-scan-side");
  const body = side.querySelector(".g-side-body");
  const inner = vp.querySelector(".vp-in");
  const sw = +vp.dataset.sw, share = +vp.dataset.share;
  let scale = 1, tx = 0, ty = 0, touched = false, focus = null, current = null;
  const sh = +vp.dataset.sh;
  const img = inner.querySelector("img");
  const apply = () => { inner.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + scale + ") " + turnTransform(look.turns, sw, sh); };
  const place = (keep) => {
    const wide = look.turns % 2 === 1 ? sh : sw;
    const v = homeView(vp.clientWidth, vp.clientHeight, wide, share, focus && turnBox(focus, look.turns, sw, sh), keep);
    scale = v.scale; tx = v.tx; ty = v.ty; apply();
  };
  const paintLook = () => { if (img) img.style.filter = lookFilter(look); };
  paintLook();
  const zoom = (k, cx, cy) => {
    touched = true;
    const next = Math.min(8, Math.max(0.02, scale * k));
    tx = cx - (cx - tx) * next / scale;
    ty = cy - (cy - ty) * next / scale;
    scale = next;
    apply();
  };
  const center = (blk) => {
    body.scrollTop = blk.offsetTop - body.clientHeight / 2 + Math.min(blk.offsetHeight, body.clientHeight) / 2;
  };
  // A block is green when nobody in it (and in its lines) is left unchecked.
  const paint = () => {
    for (const b of body.querySelectorAll("[data-blk]")) b.classList.toggle("b-ok", !b.querySelector(".g-p.v-0"));
  };
  const blockOf = (id) => {
    const el = body.querySelector('[data-seg="' + id + '"]');
    return el ? [el, el.closest("[data-blk]")] : [null, null];
  };
  // how.panel: bring the block to the middle of the panel; how.scan: "home" (default scale) or
  // "keep" (the scale as it is) puts the segment in the middle of the viewport, null leaves it.
  const select = (id, how) => {
    for (const el of scan.querySelectorAll(".sel")) el.classList.remove("sel");
    current = id;
    if (!id) return;
    const poly = vp.querySelector('polygon[data-seg="' + id + '"]');
    const [el, blk] = blockOf(id);
    if (poly) poly.classList.add("sel");
    if (el) el.classList.add("sel");
    if (blk) blk.classList.add("sel");
    if (how.panel && blk) center(blk);
    if (poly) {
      const b = poly.getBBox();
      focus = [b.x, b.y, b.width, b.height];
      if (how.scan === "home") { touched = false; place(null); }
      else if (how.scan === "keep") { touched = true; place(scale); }
    }
    const url = new URL(location.href);
    url.searchParams.set("seg", id);
    url.hash = "";
    history.replaceState(null, "", url);
  };
  let last = null, down = null;
  vp.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button, a")) return;
    const poly = e.target.closest("polygon");
    down = [poly ? poly.dataset.seg : null, e.clientX, e.clientY];
    last = [e.clientX, e.clientY];
    vp.setPointerCapture(e.pointerId);
    vp.classList.add("drag");
  });
  vp.addEventListener("pointermove", (e) => {
    if (!last) return;
    touched = true;
    tx += e.clientX - last[0];
    ty += e.clientY - last[1];
    last = [e.clientX, e.clientY];
    apply();
  });
  const stop = (e) => {
    // A click on a segment, not a drag of the scan: the pointer moved less than a few pixels.
    if (down && down[0] && e && Math.abs(e.clientX - down[1]) + Math.abs(e.clientY - down[2]) < 5)
      select(down[0], { panel: true, scan: null });
    last = null; down = null;
    vp.classList.remove("drag");
  };
  vp.addEventListener("pointerup", stop);
  vp.addEventListener("pointercancel", () => stop(null));
  vp.addEventListener("wheel", (e) => {
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    // Lines and pages are turned into pixels so that a mouse wheel and a touchpad zoom alike.
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? vp.clientHeight : 1);
    zoom(Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.002), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });
  onFull = () => { if (focus) place(touched ? scale : null); else if (!touched) place(null); };
  for (const button of vp.querySelectorAll("button[data-act]")) {
    button.addEventListener("click", () => {
      const W = vp.clientWidth, H = vp.clientHeight, act = button.dataset.act;
      if (act === "in") zoom(1.5, W / 2, H / 2);
      else if (act === "out") zoom(1 / 1.5, W / 2, H / 2);
      else if (act === "full") setFull(!scan.classList.contains("g-full"));
      else { touched = false; place(null); }
    });
  }
  const toggle = side.querySelector(".g-side-toggle");
  if (toggle) toggle.addEventListener("click", () => {
    const collapsed = side.classList.toggle("g-collapsed");
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.textContent = collapsed ? "\u27E8 \u0431\u043B\u043E\u043A\u0438" : "\u27E9";
  });
  for (const box of side.querySelectorAll("[data-layer]"))
    box.addEventListener("change", () => vp.classList.toggle("hide-" + box.dataset.layer, !box.checked));
  // A click on a block (not on a link or a field) selects its segment and brings it to the middle
  // of the viewport at the scale as it is.
  body.addEventListener("click", (e) => {
    if (e.target.closest("a, button, input, textarea, select, summary, label, form, .g-p, .g-ev, .g-tie")) return;
    const el = e.target.closest("[data-seg]");
    if (el) select(el.dataset.seg, { panel: false, scan: "keep" });
  });
  body.addEventListener("change", (e) => {
    if (e.target.matches("input[data-auto]")) e.target.form.requestSubmit();
  });
  // Sends a form of a block in the background and puts the block the server answers in place.
  const send = async (form, submitter) => {
    const blk = form.closest("[data-blk]");
    const data = new URLSearchParams(new FormData(form, submitter));
    let answer;
    try {
      answer = await fetch(form.action, { method: "POST", body: data, headers: { "x-gortach": "block" } });
    } catch (error) {
      form.submit();
      return;
    }
    const text = await answer.text();
    if (answer.ok) {
      const t = document.createElement("template");
      t.innerHTML = text.trim();
      const fresh = t.content.firstElementChild;
      if (fresh) {
        if (blk.classList.contains("sel")) fresh.classList.add("sel");
        blk.replaceWith(fresh);
      }
      paint();
      if (current) {
        const [el, again] = blockOf(current);
        if (el) el.classList.add("sel");
        if (again) again.classList.add("sel");
      }
    } else {
      let err = blk.querySelector(":scope > .g-err");
      if (!err) { err = document.createElement("p"); err.className = "g-err"; blk.append(err); }
      err.textContent = text;
    }
  };
  body.addEventListener("submit", (e) => {
    if (!e.target.closest("[data-blk]")) return;
    e.preventDefault();
    send(e.target, e.submitter);
  });
  // A field of an editor of a name is selected whole when it gets the focus (Tab goes field by field).
  body.addEventListener("focusin", (e) => {
    if (e.target.matches(".g-edit input:not([type=hidden])")) e.target.select();
  });
  // The blocks with a person nobody has checked yet, in reading order.
  const todos = () => [...body.querySelectorAll("[data-blk]")].filter((b) => b.querySelector(":scope > .g-p.v-0"));
  const goBlock = (b, scanHow) => {
    if (b.dataset.seg) { select(b.dataset.seg, { panel: true, scan: scanHow }); return; }
    select(null, {});
    b.classList.add("sel");
    center(b);
    const url = new URL(location.href);
    url.searchParams.delete("seg");
    url.hash = "";
    history.replaceState(null, "", url);
  };
  const todoNav = side.querySelector(".g-todo");
  if (todoNav) for (const button of todoNav.querySelectorAll("button[data-todo]")) {
    button.addEventListener("click", () => {
      const forward = button.dataset.todo === "next";
      const list = todos();
      const cur = body.querySelector("[data-blk].sel");
      const after = (b) => (cur.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
      const before = (b) => (cur.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
      const target = !cur
        ? (forward ? list[0] : list[list.length - 1])
        : forward ? list.find(after) : list.filter(before).pop();
      if (target) { goBlock(target, "keep"); return; }
      // Nothing left this way on the scan: the next (or previous) scan, at its first (or last) one.
      const href = forward ? todoNav.dataset.next : todoNav.dataset.prev;
      if (href) go(href + (forward ? "#todo-first" : "#todo-last"));
    });
  }
  // The selected block, the blocks in reading order, the persons of a block (not of its lines).
  const selected = () => body.querySelector("[data-blk].sel");
  const personsOf = (blk) => [...blk.querySelectorAll(":scope > .g-p")];
  const stepBlock = (by) => {
    const list = [...body.querySelectorAll("[data-blk]")];
    const cur = selected();
    const target = cur ? list[list.indexOf(cur) + by] : by > 0 ? list[0] : list[list.length - 1];
    if (target) goBlock(target, "keep");
  };
  // Space: every person of the block checked, or, when all are, none. One form after another: each
  // answer replaces the block.
  const checkBlock = async () => {
    const blk = selected();
    if (!blk) return;
    const key = blk.dataset.blk;
    const persons = personsOf(blk);
    const on = persons.some((p) => p.classList.contains("v-0"));
    for (const id of persons.map((p) => p.dataset.person)) {
      const now = body.querySelector('[data-blk="' + key + '"] > [data-person="' + id + '"] .g-chk input[type=checkbox]');
      if (!now || now.checked === on) continue;
      now.checked = on;
      await send(now.form);
    }
  };
  // Enter: the editor of the name of the first unchecked person of the block (or the first one).
  const editBlock = () => {
    const blk = selected();
    if (!blk) return;
    const persons = personsOf(blk);
    const person = persons.find((p) => p.classList.contains("v-0")) || persons[0];
    const editor = person && person.querySelector(".g-edit");
    if (!editor) return;
    editor.open = true;
    const field = editor.querySelector("input:not([type=hidden])");
    if (field) field.focus();
  };
  // The scan turns about the middle of the viewport: the point there stays there.
  const turn = () => {
    const W = vp.clientWidth, H = vp.clientHeight, odd = look.turns % 2 === 1;
    const at = turnBox([(W / 2 - tx) / scale, (H / 2 - ty) / scale, 0, 0], (4 - look.turns) % 4, odd ? sh : sw, odd ? sw : sh);
    look = adjustLook(look, "turn");
    keepLook();
    const to = turnBox([at[0], at[1], 0, 0], look.turns, sw, sh);
    touched = true;
    tx = W / 2 - to[0] * scale; ty = H / 2 - to[1] * scale;
    apply();
  };
  const download = () => {
    if (!img) return;
    const a = document.createElement("a");
    a.href = img.currentSrc || img.src;
    a.download = "";
    a.target = "_blank";
    a.rel = "noopener";
    document.body.append(a);
    a.click();
    a.remove();
  };
  const keysDialog = scan.querySelector("dialog.g-keys");
  const help = () => { if (keysDialog && !keysDialog.open) keysDialog.showModal(); };
  const helpButton = side.querySelector(".g-keys-open");
  if (helpButton) helpButton.addEventListener("click", help);
  const plain = keysDialog && keysDialog.querySelector("[data-look=plain]");
  if (plain) plain.addEventListener("click", () => {
    look = readLook(null);
    keepLook();
    paintLook();
    touched = false;
    place(focus ? scale : null);
  });
  onKey = (act) => {
    const W = vp.clientWidth, H = vp.clientHeight, step = Math.min(W, H) / 5;
    switch (act) {
      case "zoom-in": zoom(1.5, W / 2, H / 2); return true;
      case "zoom-out": zoom(1 / 1.5, W / 2, H / 2); return true;
      case "pan-up": touched = true; ty += step; apply(); return true;
      case "pan-down": touched = true; ty -= step; apply(); return true;
      case "pan-left": touched = true; tx += step; apply(); return true;
      case "pan-right": touched = true; tx -= step; apply(); return true;
      case "turn": turn(); return true;
      case "download": download(); return true;
      case "prev-scan":
      case "next-scan": {
        const a = vp.querySelector(act === "prev-scan" ? "a.g-arrow[rel=prev]" : "a.g-arrow[rel=next]");
        if (a) a.click();
        return true;
      }
      case "prev-block": stepBlock(-1); return true;
      case "next-block": stepBlock(1); return true;
      case "check": if (!selected()) return false; checkBlock(); return true;
      case "edit": if (!selected()) return false; editBlock(); return true;
      case "help": help(); return true;
      default:
        look = adjustLook(look, act);
        keepLook();
        paintLook();
        return true;
    }
  };
  if (observer) observer.disconnect();
  observer = new ResizeObserver(() => { if (!touched) place(null); });
  observer.observe(vp);
  const arrived = location.hash === "#todo-first" ? todos()[0] : location.hash === "#todo-last" ? todos().pop() : undefined;
  if (arrived) goBlock(arrived, "home");
  else if (vp.dataset.sel) select(vp.dataset.sel, { panel: true, scan: "home" });
  else place(null);
  };
  init();
});
</script>`;
function keysDialog() {
  const rows = HOTKEYS.map(
    (k) => `<tr><td>${k.keys.split(" + ").map((key) => `<kbd>${esc(key)}</kbd>`).join(" + ")}</td><td>${esc(k.what)}</td></tr>`
  ).join("");
  return `<dialog class="g-keys" aria-label="\u0413\u0430\u0440\u044F\u0447\u0456 \u043A\u043B\u0430\u0432\u0456\u0448\u0456"><form method="dialog"><h3>\u0413\u0430\u0440\u044F\u0447\u0456 \u043A\u043B\u0430\u0432\u0456\u0448\u0456</h3><table>${rows}</table><p class="fine">Ctrl+Shift+J \u0456 Ctrl+Shift+K \u0434\u0435\u044F\u043A\u0456 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0438 \u0437\u0430\u0431\u0438\u0440\u0430\u044E\u0442\u044C \u0441\u043E\u0431\u0456 (\u0456\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u0438 \u0440\u043E\u0437\u0440\u043E\u0431\u043D\u0438\u043A\u0430).</p><div class="g-keys-acts"><button type="button" data-look="plain">\u0441\u043A\u0438\u043D\u0443\u0442\u0438 \u0432\u0438\u0433\u043B\u044F\u0434</button><button autofocus>\u0437\u0430\u043A\u0440\u0438\u0442\u0438</button></div></form></dialog>`;
}
var KIND_ORDER = { record: 0, line: 1, word: 2 };
var num2 = (n) => String(n);
function points(segment, width, height) {
  return (segment.polygon ?? []).map(
    ([x, y]) => `${String(Math.round(x * width * 10) / 10)},${String(Math.round(y * height * 10) / 10)}`
  ).join(" ");
}
function layoutPicker(ctx, view) {
  if (view.layouts.length === 0) return `<p class="g-note">\u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0438 \u0432 \u0446\u044C\u043E\u0433\u043E \u0441\u043A\u0430\u043D\u0430 \u043D\u0435\u043C\u0430\u0454.</p>`;
  const defaults = defaultLayouts(view.layouts);
  const together = defaults.length < 2 ? "" : `<a href="${esc(scanHref(ctx.caseName, view.scan.name, null, void 0, ctx.run))}"${view.combined ? ' aria-current="page"' : ""}>${esc(`\u0443\u0441\u0435 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u0435 (${defaults.map((l) => `v${num2(l.version)}`).join(" + ")}) \xB7 \u0442\u0438\u043F\u043E\u0432\u0430`)}</a>`;
  const links = view.layouts.map((l) => {
    const isDefault = defaults.length === 1 && defaults[0]?.id === l.id;
    const current = view.shown.length === 1 && view.shown[0]?.id === l.id;
    const label = `v${num2(l.version)} ${word(ORIGIN_LABELS, l.origin)}${l.tool === null ? "" : ` (${l.tool})`} \xB7 ${num2(l.segments)}${isDefault ? " \xB7 \u0442\u0438\u043F\u043E\u0432\u0430" : ""}`;
    return `<a href="${esc(scanHref(ctx.caseName, view.scan.name, null, l.version, ctx.run))}"${current ? ' aria-current="page"' : ""} title="${esc(l.createdAt)}">${esc(label)}</a>`;
  }).join("");
  return `<div class="g-layouts"><span class="fine">\u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0438:</span>${together}${links}</div>`;
}
function imageSrc(caseName, image) {
  if (image === null) return null;
  return image.kind === "raw" ? `/c/${encodeURIComponent(caseName)}/raw/${encodeURIComponent(image.file)}` : image.url;
}
function contextOf(data) {
  const one = data.view.shown[0];
  return {
    caseName: data.caseName,
    scanName: data.view.scan.name,
    version: data.view.combined || one === void 0 ? void 0 : one.version,
    run: data.run
  };
}
function hidden2(name, value) {
  return `<input type="hidden" name="${name}" value="${esc(value)}">`;
}
function keep(ctx, block) {
  return `${hidden2("blk", block)}${ctx.version === void 0 ? "" : hidden2("layout", num2(ctx.version))}${ctx.run === null ? "" : hidden2("run", num2(ctx.run))}`;
}
function scanActionHref(caseName, scanName, path) {
  return `${scanPath(caseName, scanName)}/${path}`;
}
function form(ctx, block, path, inner, cls = "") {
  return `<form method="post"${cls === "" ? "" : ` class="${cls}"`} action="${esc(scanActionHref(ctx.caseName, ctx.scanName, path))}">${keep(ctx, block)}${inner}</form>`;
}
function todoNav(ctx, panel) {
  const href = (scan) => scan === null ? "" : scanHref(ctx.caseName, scan.name, null, void 0, ctx.run);
  const prev = href(panel.prev);
  const next = href(panel.next);
  return `<span class="g-todo"${prev === "" ? "" : ` data-prev="${esc(prev)}"`}${next === "" ? "" : ` data-next="${esc(next)}"`}><button type="button" data-todo="prev" title="\u043F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u0456\u0439 \u043D\u0435\u043F\u0435\u0440\u0435\u0432\u0456\u0440\u0435\u043D\u0438\u0439 \u0431\u043B\u043E\u043A">\u2039</button><span>\u043D\u0435\u043F\u0435\u0440\u0435\u0432\u0456\u0440\u0435\u043D\u0438\u0439</span><button type="button" data-todo="next" title="\u043D\u0430\u0441\u0442\u0443\u043F\u043D\u0438\u0439 \u043D\u0435\u043F\u0435\u0440\u0435\u0432\u0456\u0440\u0435\u043D\u0438\u0439 \u0431\u043B\u043E\u043A">\u203A</button></span>`;
}
function neighbourLink(ctx, view, scan, rel) {
  const arrow = rel === "prev" ? "\u2190" : "\u2192";
  const title = rel === "prev" ? "\u043F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u0456\u0439 \u0441\u043A\u0430\u043D" : "\u043D\u0430\u0441\u0442\u0443\u043F\u043D\u0438\u0439 \u0441\u043A\u0430\u043D";
  if (scan === null)
    return `<span class="g-arrow off" aria-disabled="true" title="${title}: \u043D\u0435\u043C\u0430\u0454">${arrow}</span>`;
  const version = ctx.version !== void 0 && scan.versions.includes(ctx.version) && !view.combined ? ctx.version : void 0;
  const text = rel === "prev" ? `\u2190 ${scan.name}` : `${scan.name} \u2192`;
  return `<a class="g-arrow" rel="${rel}" title="${title}" href="${esc(scanHref(ctx.caseName, scan.name, null, version, ctx.run))}">${esc(text)}</a>`;
}
function blockText(segment, words) {
  if (segment.text === null) {
    const label = `${word(SEGMENT_LABELS, segment.kind)} ${num2(segment.ord)}`;
    const anchors2 = words.map((w) => `<a id="s${num2(w.id)}" data-seg="${num2(w.id)}"></a>`).join("");
    return `<span class="g-note">${esc(label)}</span>${anchors2}`;
  }
  let at = 0;
  let out = "";
  const anchors = [];
  for (const w of words) {
    const found = w.text === null ? -1 : segment.text.indexOf(w.text, at);
    if (w.text === null || found === -1) {
      anchors.push(`<a id="s${num2(w.id)}" data-seg="${num2(w.id)}"></a>`);
      continue;
    }
    out += `${esc(segment.text.slice(at, found))}<mark id="s${num2(w.id)}" data-seg="${num2(w.id)}">${esc(w.text)}</mark>`;
    at = found + w.text.length;
  }
  return out + esc(segment.text.slice(at)) + anchors.join("");
}
function textEditor(ctx, segment) {
  const key = num2(segment.id);
  return `<details class="g-edit"><summary title="\u043F\u0440\u0430\u0432\u0438\u0442\u0438 \u0442\u0435\u043A\u0441\u0442">\u270E</summary>${form(
    ctx,
    key,
    `segments/${key}/text`,
    `<textarea name="text" aria-label="\u0442\u0435\u043A\u0441\u0442 \u0441\u0435\u0433\u043C\u0435\u043D\u0442\u0430">${esc(segment.text ?? "")}</textarea><button>\u0437\u0431\u0435\u0440\u0435\u0433\u0442\u0438 \u0442\u0435\u043A\u0441\u0442</button>`
  )}</details>`;
}
function jumpLinks(ctx, jumps, label, what) {
  const one = (rel) => {
    const target = jumps[rel];
    const arrow = rel === "prev" ? "\u2039" : "\u203A";
    const title = `${rel === "prev" ? "\u043F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u0456\u0439" : "\u043D\u0430\u0441\u0442\u0443\u043F\u043D\u0438\u0439"} ${what}`;
    if (target === null)
      return `<span class="off" aria-disabled="true" title="${esc(title)}: \u043D\u0435\u043C\u0430\u0454">${arrow}</span>`;
    const href = scanHref(ctx.caseName, target.scan.name, target.segment, void 0, ctx.run);
    const anchor = target.segment === null ? "" : `#s${num2(target.segment)}`;
    return `<a rel="${rel}" data-jump="${esc(label)}" title="${esc(`${title}: \u0441\u043A\u0430\u043D ${target.scan.name}`)}" href="${esc(href + anchor)}">${arrow}</a>`;
  };
  return `${one("prev")}<span class="w">${esc(label)}</span>${one("next")}`;
}
var SET_LABELS = { doubt: "\u0441\u0443\u043C\u043D\u0456\u0432", sample: "\u0432\u0438\u0431\u0456\u0440\u043A\u0430" };
function itemHtml(ctx, block, item) {
  const tone = reviewTone(item.status);
  const route = `items/${item.set}/${num2(item.id)}`;
  const title = item.set === "doubt" ? `\u0441\u0443\u043C\u043D\u0456\u0432 \xB7 ${elementLabel(item.element)}` : `\u0432\u0438\u0431\u0456\u0440\u043A\u0430 ${num2(item.rank ?? item.id)} \xB7 ${elementLabel(item.element)}`;
  const facts2 = [
    item.variants === null ? "" : `\u0432\u0430\u0440\u0456\u0430\u043D\u0442\u0438: ${esc(item.variants)}`,
    item.agentNote === null ? "" : `\u0430\u0433\u0435\u043D\u0442: ${esc(item.agentNote)}`,
    item.status !== "open" && item.currentValue !== null && item.currentValue !== item.readText ? `\u0437\u0430\u0440\u0430\u0437 \u0443 \u0431\u0430\u0437\u0456: ${esc(item.currentValue)}` : ""
  ].filter((fact) => fact !== "");
  const state = `\u0441\u0442\u0430\u043D: <strong>${esc(STATUS_LABELS[item.status])}</strong>`;
  const actions = item.personId !== null ? "" : item.status === "open" ? form(
    ctx,
    block,
    `${route}/status`,
    `<button class="ok" name="status" value="confirmed">\u043F\u0440\u0430\u0432\u0438\u043B\u044C\u043D\u043E</button>`
  ) : form(ctx, block, `${route}/reopen`, `<button>\u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0438 \u0437\u043D\u043E\u0432\u0443</button>`);
  return `<div class="g-it${tone === null ? "" : ` tone-${tone}`}" id="i-${item.set}-${num2(item.id)}">${esc(title)}: <span class="read">\xAB${esc(item.readText ?? "\u2014")}\xBB</span>${facts2.length === 0 ? "" : ` <span class="meta">${facts2.join(" \xB7 ")}</span>`}<div class="meta">${state}</div>${actions}</div>`;
}
function personHtml(ctx, block, person) {
  const key = num2(person.id);
  const open = (set) => person.items.some((item) => item.set === set && item.status === "open");
  const classes = [
    "g-p",
    person.verified ? "v-1" : "v-0",
    open("doubt") ? "has-doubt" : "",
    open("sample") ? "has-sample" : ""
  ].filter((c) => c !== "");
  const check = form(
    ctx,
    block,
    `persons/${key}/check`,
    `${hidden2("on", "0")}<label title="\u043F\u0435\u0440\u0435\u0432\u0456\u0440\u0435\u043D\u043E \u043B\u044E\u0434\u0438\u043D\u043E\u044E"><input type="checkbox" name="on" value="1" data-auto${person.verified ? " checked" : ""} aria-label="\u043F\u0435\u0440\u0435\u0432\u0456\u0440\u0435\u043D\u043E \u043B\u044E\u0434\u0438\u043D\u043E\u044E"></label><noscript><button>\u0437\u0431\u0435\u0440\u0435\u0433\u0442\u0438</button></noscript>`,
    "g-chk"
  );
  const tags = ["doubt", "sample"].filter(open).map((set) => `<span class="g-tag ${set}">${SET_LABELS[set]}</span>`).join("");
  const has = (set) => person.items.some((item) => item.set === set);
  const jumps = [
    has("doubt") ? jumpLinks(ctx, person.jumps.doubt, "\u0441\u0443\u043C\u043D.", "\u0441\u0443\u043C\u043D\u0456\u0432\u043D\u0438\u0439") : "",
    has("sample") ? jumpLinks(ctx, person.jumps.sample, "\u0432\u0438\u0431\u0456\u0440\u043A\u0430", "\u0437 \u0432\u0438\u0431\u0456\u0440\u043A\u0438") : ""
  ].filter((j) => j !== "");
  const arrows = jumps.length === 0 ? "" : `<span class="g-jumps">${jumps.join(" ")}</span>`;
  const field = (name, label) => `<input name="${name}" value="${esc(person[name] ?? "")}" placeholder="${label}" aria-label="${label}" size="12">`;
  const editor = `<details class="g-edit"><summary title="\u043F\u0440\u0430\u0432\u0438\u0442\u0438 \u0456\u043C'\u044F">\u270E</summary>${form(
    ctx,
    block,
    `persons/${key}/name`,
    `${field("given", "\u0456\u043C'\u044F")}${field("patronymic", "\u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456")}${field("surname", "\u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435")}<button>\u0437\u0431\u0435\u0440\u0435\u0433\u0442\u0438</button>`
  )}</details>`;
  const items = person.items.map((item) => itemHtml(ctx, block, item)).join("");
  return `<div class="${classes.join(" ")}" id="p${key}" data-person="${key}"><div class="g-p-line">${check}<a class="g-p-name" href="${esc(sectionHref(ctx.caseName, "persons", person.id))}">${esc(person.label)}</a>${editor}${tags}${arrows}</div>${items}</div>`;
}
function blockDone(block) {
  return block.persons.every((p) => p.verified) && block.children.every(blockDone);
}
function blockHtml(ctx, block) {
  const key = block.segment === null ? "rest" : num2(block.segment.id);
  const head = block.segment === null ? `<div class="g-tx">\u0411\u0435\u0437 \u043C\u0456\u0441\u0446\u044F \u043D\u0430 \u0446\u044C\u043E\u043C\u0443 \u0432\u0438\u0433\u043B\u044F\u0434\u0456 \u0441\u043A\u0430\u043D\u0430</div>` : `<div class="g-tx"><span class="t">${blockText(block.segment, block.words)}${block.segment.polygon === null ? ' <span class="fine">(\u0431\u0435\u0437 \u043C\u0456\u0441\u0446\u044F \u043D\u0430 \u0441\u043A\u0430\u043D\u0456)</span>' : ""}</span>${textEditor(ctx, block.segment)}</div>`;
  const persons = block.persons.map((p) => personHtml(ctx, key, p)).join("");
  const loose = block.items.map((item) => itemHtml(ctx, key, item)).join("");
  const ties = block.ties.map(
    (t) => `<div class="g-tie"><a href="${esc(sectionHref(ctx.caseName, "persons", t.person.id))}">${esc(t.person.label)}</a> \u2014 ${esc(tieWords(t))} \u2014 <a href="${esc(sectionHref(ctx.caseName, "persons", t.other.id))}">${esc(t.other.label)}</a></div>`
  ).join("");
  const events = block.events.map(
    (e) => `<div class="g-ev"><a href="${esc(sectionHref(ctx.caseName, "events", e.id))}">${esc(eventTitle(e))}</a></div>`
  ).join("");
  const children = block.children.map((child) => blockHtml(ctx, child)).join("");
  const done = blockDone(block) ? " b-ok" : "";
  const attrs = block.segment === null ? `class="g-blk g-rest${done}" id="s-rest" data-blk="rest"` : `class="g-blk k-${block.segment.kind}${done}" id="s${key}" data-blk="${key}" data-seg="${key}"`;
  return `<section ${attrs}>${head}${loose}${persons}${ties}${events}${children}</section>`;
}
function blocksHtml(ctx, view, panel) {
  if (view.shown.length === 0 && panel.rest === null)
    return `<p class="g-note">\u041D\u0430 \u0446\u044C\u043E\u043C\u0443 \u0441\u043A\u0430\u043D\u0456 \u043D\u0456\u0447\u043E\u0433\u043E \u043D\u0435 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E.</p>`;
  const headed = view.shown.length > 1;
  let version = null;
  const out = [];
  for (const block of panel.blocks) {
    const v = block.segment?.layoutVersion ?? null;
    if (headed && v !== null && v !== version)
      out.push(`<div class="g-run">\u0447\u0438\u0442\u0430\u043D\u043D\u044F v${num2(v)}</div>`);
    version = v;
    out.push(blockHtml(ctx, block));
  }
  if (view.shown.length > 0 && !view.segments.some((s) => s.text !== null))
    out.unshift(`<p class="g-note">\u0423 \u0446\u0456\u0439 \u0440\u043E\u0437\u043C\u0456\u0442\u0446\u0456 \u0442\u0435\u043A\u0441\u0442\u0443 \u043D\u0435\u043C\u0430\u0454 (\u043B\u0438\u0448\u0435 \u043C\u0456\u0441\u0446\u044F \u0440\u044F\u0434\u043A\u0456\u0432).</p>`);
  if (panel.rest !== null) out.push(blockHtml(ctx, panel.rest));
  return out.join("");
}
function blockFragment(data, block) {
  return blockHtml(contextOf(data), block);
}
function scanPage(data) {
  const { caseName, view, panel } = data;
  const ctx = contextOf(data);
  const { width, height } = view.scan;
  const src = imageSrc(caseName, data.image);
  const shape = view.segments.filter((s) => s.polygon !== null).toSorted((a, b) => (KIND_ORDER[a.kind] ?? 0) - (KIND_ORDER[b.kind] ?? 0)).map(
    (s) => `<polygon class="k-${s.kind}" data-seg="${num2(s.id)}" points="${points(s, width, height)}"><title>${esc(`${word(SEGMENT_LABELS, s.kind)} ${num2(s.ord)}${s.text === null ? "" : `: ${s.text}`}`)}</title></polygon>`
  ).join("");
  const img = src === null ? "" : `<img src="${esc(src)}" width="${num2(width)}" height="${num2(height)}" alt="\u0441\u043A\u0430\u043D ${esc(view.scan.name)}" draggable="false" onerror="this.closest('.g-scan').classList.add('img-failed')">`;
  const noImage = src === null ? `<p class="g-note">\u0417\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F \u0441\u043A\u0430\u043D\u0430 \u043D\u0435\u043C\u0430\u0454: \u0444\u0430\u0439\u043B\u0430 ${esc(view.scan.name)}.jpg \u043D\u0435\u043C\u0430\u0454 \u0432 \u0441\u0445\u043E\u0432\u0438\u0449\u0456 \u0441\u0438\u0440\u0438\u0445 \u0441\u043A\u0430\u043D\u0456\u0432, \u0430 \u0430\u0434\u0440\u0435\u0441\u0430 \u0441\u043A\u0430\u043D\u0430 \u043D\u0435 http(s). \u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0443 \u0439 \u0442\u0440\u0430\u043D\u0441\u043A\u0440\u0438\u043F\u0446\u0456\u044E \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043E \u0431\u0435\u0437 \u043D\u044C\u043E\u0433\u043E.</p>` : "";
  const failed = `<p class="g-note g-imgfail">\u0417\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F \u043D\u0435 \u0437\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0438\u043B\u043E\u0441\u044C${data.image?.kind === "url" ? " \u0437\u0430 \u0430\u0434\u0440\u0435\u0441\u043E\u044E \u0441\u043A\u0430\u043D\u0430 (\u043C\u043E\u0436\u043B\u0438\u0432\u043E, \u0446\u0435 \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0430 \u043F\u0435\u0440\u0435\u0433\u043B\u044F\u0434\u0430\u0447\u0430, \u0430 \u043D\u0435 \u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F)" : ""}. \u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0443 \u0439 \u0442\u0440\u0430\u043D\u0441\u043A\u0440\u0438\u043F\u0446\u0456\u044E \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043E \u0431\u0435\u0437 \u043D\u044C\u043E\u0433\u043E.</p>`;
  const sel = view.selected === null ? "" : ` data-sel="${num2(view.selected)}"`;
  const viewport = `<div class="vp" data-sw="${num2(width)}" data-sh="${num2(height)}" data-share="${String(DEFAULT_WIDTH_SHARE)}"${sel}>
      <div class="vp-in" style="width:${num2(width)}px;height:${num2(height)}px">${img}<svg class="g-mk" viewBox="0 0 ${num2(width)} ${num2(height)}" width="${num2(width)}" height="${num2(height)}">${shape}</svg></div>
      <div class="vp-zoom"><button type="button" data-act="out" title="\u043C\u0435\u043D\u0448\u0435">\u2212</button><button type="button" data-act="home" title="\u0442\u0438\u043F\u043E\u0432\u0438\u0439 \u043C\u0430\u0441\u0448\u0442\u0430\u0431">\u25CE</button><button type="button" data-act="in" title="\u0431\u0456\u043B\u044C\u0448\u0435">+</button><button type="button" data-act="full" title="\u043D\u0430 \u0432\u0435\u0441\u044C \u0435\u043A\u0440\u0430\u043D \u0456 \u043D\u0430\u0437\u0430\u0434" aria-pressed="false">\u26F6</button></div>
      <nav class="vp-nav" aria-label="\u0421\u0443\u0441\u0456\u0434\u043D\u0456 \u0441\u043A\u0430\u043D\u0438">${neighbourLink(ctx, view, panel.prev, "prev")}${neighbourLink(ctx, view, panel.next, "next")}</nav>
    </div>
    <div class="vp-tools">${src === null ? "" : `<a href="${esc(src)}" target="_blank" rel="noopener">\u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0438 \u0441\u043A\u0430\u043D \u043F\u043E\u0432\u043D\u0456\u0441\u0442\u044E</a>`}<span class="fine">\u0442\u044F\u0433\u043D\u0456\u0442\u044C, \u0449\u043E\u0431 \u043F\u043E\u0441\u0443\u043D\u0443\u0442\u0438; \u043A\u043E\u043B\u0435\u0441\u043E \u2014 \u043C\u0430\u0441\u0448\u0442\u0430\u0431; \u043A\u043B\u0456\u043A \u043F\u043E \u0441\u0435\u0433\u043C\u0435\u043D\u0442\u0443 \u2014 \u0439\u043E\u0433\u043E \u0431\u043B\u043E\u043A; \u043A\u043B\u0456\u043A \u043F\u043E \u0431\u043B\u043E\u043A\u0443 \u2014 \u0439\u043E\u0433\u043E \u043C\u0456\u0441\u0446\u0435 \u043D\u0430 \u0441\u043A\u0430\u043D\u0456; \u26F6 \u2014 \u043D\u0430 \u0432\u0435\u0441\u044C \u0435\u043A\u0440\u0430\u043D; ? \u2014 \u0433\u0430\u0440\u044F\u0447\u0456 \u043A\u043B\u0430\u0432\u0456\u0448\u0456</span></div>`;
  const layers = ["record", "line", "word"].map(
    (k) => `<label><input type="checkbox" data-layer="${k}" checked> ${word(SEGMENT_LABELS, k)}</label>`
  ).join("");
  const original = /^https?:\/\//iu.test(view.scan.url) ? ` \xB7 <a href="${esc(view.scan.url)}" target="_blank" rel="noopener">\u043E\u0440\u0438\u0433\u0456\u043D\u0430\u043B \u2197</a>` : "";
  const body = `<div class="g-scanhead"><h2>\u0421\u043A\u0430\u043D ${esc(view.scan.name)}</h2></div>
    <p class="fine">${num2(width)} \xD7 ${num2(height)}${original}</p>
    ${layoutPicker(ctx, view)}${noImage}
    <div class="g-scan">
      <div class="g-vpwrap">${failed}${viewport}</div>
      <aside class="g-scan-side" aria-label="\u041F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u0435 \u043D\u0430 \u0441\u043A\u0430\u043D\u0456">
        <div class="g-side-head">${view.shown.length === 0 ? "" : `<span class="g-layers">${layers}</span>`}${todoNav(ctx, panel)}<button type="button" class="g-keys-open" title="\u0433\u0430\u0440\u044F\u0447\u0456 \u043A\u043B\u0430\u0432\u0456\u0448\u0456" aria-haspopup="dialog">?</button><button type="button" class="g-side-toggle" aria-expanded="true" title="\u0437\u0433\u043E\u0440\u043D\u0443\u0442\u0438 \u0447\u0438 \u0440\u043E\u0437\u0433\u043E\u0440\u043D\u0443\u0442\u0438 \u043F\u0430\u043D\u0435\u043B\u044C">\u27E9</button></div>
        <div class="g-side-body">${blocksHtml(ctx, view, panel)}</div>
      </aside>
      ${keysDialog()}
    </div>`;
  return frame(caseName, `\u0441\u043A\u0430\u043D ${view.scan.name}`, "scans", body, STYLE3 + SCRIPT);
}

// src/gortach/server.ts
var SCAN_NAME = /^[\w.-]+\.jpg$/;
var WHOLE_NUMBER = /^\d+$/;
var TEXT = "text/html; charset=utf-8";
var NotFound = class extends Error {
};
function clock(options) {
  return options.now === void 0 ? (/* @__PURE__ */ new Date()).toISOString() : options.now();
}
function send(res, status, type, body) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}
function redirect(res, location) {
  res.writeHead(303, { location });
  res.end();
}
async function readForm(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > 1e5) throw new Error("the request is too large");
    chunks.push(buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}
function setOf(route) {
  if (route === "doubts") return "doubt";
  if (route === "sample") return "sample";
  return null;
}
function whole(value) {
  if (value === null || value === void 0 || !WHOLE_NUMBER.test(value.trim())) return void 0;
  return Number(value.trim());
}
function filterOf(params, prefix) {
  const element = params.get(`${prefix}element`) ?? "";
  const status = params.get(`${prefix}status`) ?? "";
  return {
    ...element === "" ? {} : { element },
    ...REVIEW_STATUSES.some((known) => known === status) ? { status } : {}
  };
}
function chooseRun(runs, value) {
  const latest = runs.at(-1);
  if (latest === void 0) return null;
  if (value === null || value === void 0 || value === "") return latest.id;
  const id = whole(value);
  if (id === void 0 || !runs.some((run) => run.id === id)) throw new NotFound();
  return id;
}
function shownRun(runs, run) {
  return runs.length > 1 ? run : null;
}
function query(filter, run) {
  const params = new URLSearchParams();
  if (run !== null) params.set("run", String(run));
  if (filter.element !== void 0) params.set("element", filter.element);
  if (filter.status !== void 0) params.set("status", filter.status);
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}
async function startGortach(options) {
  const server = createServer((req, res) => {
    void handle(options, req, res).catch((error) => {
      if (res.headersSent) {
        res.end();
      } else if (error instanceof NotFound || error instanceof NotInBank) {
        send(res, 404, TEXT, errorPage("\u041D\u0435 \u0437\u043D\u0430\u0439\u0434\u0435\u043D\u043E.", "/"));
      } else {
        const message = error instanceof Error ? error.message : String(error);
        send(res, 400, TEXT, errorPage(message, req.headers.referer ?? "/"));
      }
    });
  });
  await new Promise((resolve) => {
    server.listen(options.port, options.host, () => {
      resolve();
    });
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;
  return {
    port,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    })
  };
}
async function handle(options, req, res) {
  const url = new URL(req.url ?? "/", "http://localhost");
  let path;
  try {
    path = url.pathname.split("/").filter((part) => part !== "").map(decodeURIComponent);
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
  if (prefix !== "c" || caseName === void 0 || section === void 0) throw new NotFound();
  if (!options.catalog.list().includes(caseName)) throw new NotFound();
  const raw = options.catalog.raw(caseName);
  if (section === "raw" && method === "GET") {
    const file = rest[0];
    if (file === void 0 || rest.length !== 1 || !SCAN_NAME.test(file) || !isRawName(file))
      throw new NotFound();
    if (!raw.has(file)) throw new NotFound();
    send(res, 200, "image/jpeg", Buffer.from(raw.read(file)));
    return;
  }
  if (section === "raw" && method === "POST" && rest.length === 1 && rest[0] === "wipe") {
    if (raw.readOnly === true)
      throw new Error("\u0421\u043A\u0430\u043D\u0438 \u0446\u0456\u0454\u0457 \u0441\u043F\u0440\u0430\u0432\u0438 \u043B\u0435\u0436\u0430\u0442\u044C \u0443 \u0442\u0435\u0446\u0456 \u043B\u044E\u0434\u0438\u043D\u0438 (scans.yaml): \u0413\u043E\u0440\u0442\u0430\u0447 \u0457\u0445 \u043D\u0435 \u0432\u0438\u0442\u0438\u0440\u0430\u0454.");
    wipeRaw(raw);
    redirect(res, caseHref(caseName, "doubt"));
    return;
  }
  if (section === "scans" && method === "POST") {
    if (!options.catalog.hasBank(caseName)) throw new NotFound();
    const form2 = await readForm(req);
    const fragment = req.headers["x-gortach"] === "block";
    const db2 = openCaseDb(options.catalog.bankPath(caseName));
    try {
      const answer = scanAct(db2, raw, caseName, rest, form2, clock(options), fragment);
      if (answer.kind === "block") send(res, 200, TEXT, answer.html);
      else redirect(res, answer.location);
    } catch (error) {
      if (!fragment || error instanceof NotFound || error instanceof NotInBank) throw error;
      send(
        res,
        400,
        "text/plain; charset=utf-8",
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      db2.close();
    }
    return;
  }
  if (isBrowseSection(section)) {
    if (method !== "GET" || rest.length > 1) throw new NotFound();
    if (!options.catalog.hasBank(caseName)) {
      if (rest.length > 0) throw new NotFound();
      send(res, 200, TEXT, noDatabasePage(caseName));
      return;
    }
    const db2 = openCaseDb(options.catalog.bankPath(caseName));
    try {
      const scanText = section === "scans" ? rest[0] : void 0;
      if (scanText !== void 0 && !hasScanNamed(db2, scanText)) {
        const moved = movedScan(db2, caseName, scanText, url.searchParams);
        if (moved === null) throw new NotFound();
        redirect(res, moved);
        return;
      }
      send(res, 200, TEXT, browse(db2, raw, caseName, section, rest[0], url.searchParams));
    } finally {
      db2.close();
    }
    return;
  }
  const set = setOf(section);
  if (set === null) throw new NotFound();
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
      const form2 = await readForm(req);
      const back = act(db, caseName, set, rest, form2);
      redirect(res, back);
    } else {
      throw new NotFound();
    }
  } finally {
    db.close();
  }
}
function showCase(db, raw, caseName, set, params) {
  const filter = set === "doubt" ? filterOf(params, "") : {};
  const runs = listRuns(db);
  const run = chooseRun(runs, params.get("run"));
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
    // The scans in a folder of the person are not wiped: no button for them.
    rawCount: raw.readOnly === true ? 0 : raw.list().length,
    recorded: recordedErrorRate(db, runId),
    context: {
      caseName,
      filter,
      run: shownRun(runs, run)
    }
  });
}
function act(db, caseName, set, rest, form2) {
  const filter = filterOf(form2, "f_");
  const runs = listRuns(db);
  const run = chooseRun(runs, form2.get("run"));
  if (run === null) throw new NotFound();
  if (set !== "sample" || rest.length !== 1 || rest[0] !== "rate") throw new NotFound();
  recordErrorRate(db, run);
  return caseHref(caseName, set, query(filter, shownRun(runs, run)));
}
var personOnScanRow = external_exports.object({
  scan_id: external_exports.number(),
  given: external_exports.string().nullable(),
  patronymic: external_exports.string().nullable(),
  surname: external_exports.string().nullable()
});
function nameChanges(db, personId, person, run, form2) {
  const items = run === null ? [] : [
    ...listItems(db, "doubt", run, { scanId: person.scan_id }),
    ...listItems(db, "sample", run, { scanId: person.scan_id })
  ].filter((item) => item.personId === personId && item.editable);
  const changes = [];
  for (const part of NAME_COLUMNS) {
    const sent = form2.get(part);
    if (sent === null) continue;
    const value = sent.trim();
    if (value === (person[part] ?? "")) continue;
    const answered = items.filter(
      (item) => (item.set === "sample" ? "surname" : item.element) === part
    );
    if (answered.length === 0) changes.push({ part, value });
    for (const item of answered)
      changes.push({ part, value, item: { set: item.set, id: item.id } });
  }
  return changes;
}
var segmentScanRow = external_exports.object({ scan_id: external_exports.number() });
var scanNameRow = external_exports.object({ id: external_exports.number(), name: external_exports.string() });
function hasScanNamed(db, name) {
  return selectRows(db, scanNameRow, "select id, name from scan where name = ?", [name]).length > 0;
}
function scanNamed(db, name) {
  const row2 = name === void 0 ? void 0 : selectRows(db, scanNameRow, "select id, name from scan where name = ?", [name])[0];
  if (row2 === void 0) throw new NotFound();
  return row2;
}
function movedScan(db, caseName, text, params) {
  const id = whole(text);
  if (id === void 0) return null;
  const row2 = selectRows(db, scanNameRow, "select id, name from scan where id = ?", [id])[0];
  if (row2 === void 0) return null;
  const query2 = params.toString();
  return `${scanPath(caseName, row2.name)}${query2 === "" ? "" : `?${query2}`}`;
}
function scanAct(db, raw, caseName, rest, form2, at, fragment) {
  const [scanText, kind, idText, action, ...more] = rest;
  const id = kind === "items" ? whole(action) : whole(idText);
  if (id === void 0 || more.length > (kind === "items" ? 1 : 0)) throw new NotFound();
  const { id: scanId, name: scanName } = scanNamed(db, scanText);
  const runs = listRuns(db);
  const run = chooseRun(runs, form2.get("run"));
  const version = wholeParam(form2.get("layout"));
  const blk = form2.get("blk") ?? "";
  const block = blk === "rest" ? null : whole(blk);
  if (block === void 0) throw new NotFound();
  switch (kind) {
    case "persons": {
      const person = selectRows(
        db,
        personOnScanRow,
        "select scan_id, given, patronymic, surname from person where id = ?",
        [id]
      )[0];
      if (person?.scan_id !== scanId) throw new NotFound();
      if (action === "name") {
        const changes = nameChanges(db, id, person, run, form2);
        if (changes.length > 0) fixPersonNames(db, id, changes, at);
        checkPerson(db, id, true, at);
      } else if (action === "check") {
        checkPerson(db, id, form2.getAll("on").at(-1) === "1", at);
      } else {
        throw new NotFound();
      }
      break;
    }
    case "items": {
      const set = idText === "doubt" || idText === "sample" ? idText : void 0;
      const verb = more[0];
      if (set === void 0 || run === null) throw new NotFound();
      const ref = { set, id };
      if (findItem(db, ref, run)?.scanId !== scanId) throw new NotFound();
      if (verb === "status") {
        const status = form2.get("status");
        if (status !== "confirmed" && status !== "unknown") throw new Error("\u043D\u0435\u0432\u0456\u0434\u043E\u043C\u0438\u0439 \u0441\u0442\u0430\u043D");
        setStatus(db, ref, status, form2.get("note") ?? void 0);
      } else if (verb === "reopen") {
        reopen(db, ref);
      } else {
        throw new NotFound();
      }
      break;
    }
    case "segments": {
      const segment = selectRows(
        db,
        segmentScanRow,
        "select l.scan_id from segment g join layout l on l.id = g.layout_id where g.id = ?",
        [id]
      )[0];
      if (segment?.scan_id !== scanId || action !== "text") throw new NotFound();
      setSegmentText(db, id, form2.get("text") ?? "");
      break;
    }
    default:
      throw new NotFound();
  }
  if (!fragment) {
    const anchor = block === null ? "#s-rest" : `#s${String(block)}`;
    return {
      kind: "redirect",
      location: `${scanHref(caseName, scanName, block, version, shownRun(runs, run))}${anchor}`
    };
  }
  const data = scanData(db, raw, caseName, scanId, version, void 0, runs, run);
  const found = findBlock(data.panel, block);
  if (found === null) throw new NotFound();
  return { kind: "block", html: blockFragment(data, found) };
}
function scanData(db, raw, caseName, scanId, version, segment, runs, run) {
  const view = scanView(db, scanId, { version, segment });
  return {
    caseName,
    view,
    image: scanImage(view.scan, (file) => raw.has(file)),
    panel: scanPanel(db, view, run),
    run: shownRun(runs, run)
  };
}
function wholeParam(value, fallback) {
  if (value === null || value === "") return fallback;
  const n = whole(value);
  if (n === void 0) throw new NotFound();
  return n;
}
function browse(db, raw, caseName, section, id, params) {
  if (id === void 0) {
    const page2 = wholeParam(params.get("page"), 1) ?? 1;
    switch (section) {
      case "scans":
        return scansListPage(caseName, listScans(db, page2));
      case "persons":
        return personsListPage(caseName, listPersons(db, page2));
      case "events":
        return eventsListPage(caseName, listEvents(db, page2));
      case "ties":
        return tiesListPage(caseName, listTies(db, page2));
      case "places":
        return placesListPage(caseName, listPlaces(db, page2));
    }
  }
  if (section === "scans") {
    const runs = listRuns(db);
    const run = chooseRun(runs, params.get("run"));
    return scanPage(
      scanData(
        db,
        raw,
        caseName,
        scanNamed(db, id).id,
        wholeParam(params.get("layout")),
        wholeParam(params.get("seg")),
        runs,
        run
      )
    );
  }
  const key = whole(id);
  if (key === void 0) throw new NotFound();
  switch (section) {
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
function kindOf(value) {
  if (value === null || value === "") return void 0;
  const kind = ENTRY_KINDS.find((known) => known === value);
  if (kind === void 0) throw new NotFound();
  return kind;
}
function search(options, params) {
  const keys = options.catalog.list().filter((key) => options.catalog.hasBank(key));
  const caseParam = params.get("case");
  const caseName = caseParam === null || caseParam === "" ? void 0 : caseParam;
  if (caseName !== void 0 && !keys.includes(caseName)) throw new NotFound();
  const text = (params.get("q") ?? "").trim();
  const kind = kindOf(params.get("kind"));
  const cases = {
    keys,
    openBank: (key) => openCaseDb(options.catalog.bankPath(key)),
    indexes: options.indexes
  };
  const result = text === "" ? null : findInCases(cases, { text, kind, case: caseName });
  return searchPage({ text, kind, caseName, result });
}

// src/gortach/startup.ts
function startupMessage(info) {
  const port = String(info.port);
  return [
    `Gortach: http://127.0.0.1:${port}/`,
    `From another machine: ssh -N -L ${port}:127.0.0.1:${port} ${info.ssh}`
  ].join("\n");
}

// src/gortach/cli.ts
var args = parseGortachArgs(process.argv.slice(2));
if (args.kind === "help") {
  console.log(GORTACH_HELP);
} else if (args.kind === "error") {
  console.error(`gortach: ${args.message}

${GORTACH_HELP}`);
  process.exitCode = 2;
} else {
  const workspace = args.root === void 0 ? localWorkspace(args.workspace) : void 0;
  const catalog = workspace === void 0 ? folderCatalog(args.root ?? ".") : workspaceCatalog(workspace);
  const indexes = diskIndexStore((key) => dirname(catalog.bankPath(key)));
  const gortach = await startGortach({ catalog, indexes, port: args.port, host: "127.0.0.1" });
  console.log(
    startupMessage({
      port: gortach.port,
      ssh: args.ssh ?? `${userInfo().username}@${hostname()}`
    })
  );
}
