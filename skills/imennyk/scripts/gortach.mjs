// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  namePart
} from "./chunk-LA2WJQU7.mjs";
import {
  readRunErrorRate,
  writeRunErrorRate
} from "./chunk-BSYNQTL4.mjs";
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
} from "./chunk-N6F5UEOO.mjs";
import {
  inTransaction,
  openCaseDb,
  selectRows
} from "./chunk-MO7PCADM.mjs";
import {
  external_exports,
  folderCatalog,
  isRawName,
  localWorkspace,
  wipeRaw,
  workspaceCatalog
} from "./chunk-DPMAV2L7.mjs";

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
  --root DIR        a folder whose sub-folders are cases (case.sqlite and raw/ in each)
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
  select d.id, null as rank, s.name as scan, s.url, s.width, s.height, g.x0, g.y0, g.x1, g.y1,
         d.person_id, d.run_id, d.element, d.read_text, d.variants, d.note as agent_note,
         d.status, d.resolution as note,
         case d.element when 'given' then p.given when 'patronymic' then p.patronymic
                        when 'surname' then p.surname end as current_value
    from doubt d
    join scan s on s.id = d.scan_id
    left join segment g on g.id = d.segment_id
    left join person p on p.id = d.person_id`;
var SAMPLE_SQL = `
  select sm.id, sm.rank, s.name as scan, s.url, s.width, s.height, g.x0, g.y0, g.x1, g.y1,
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
function toItem(set, row) {
  const editable = row.person_id !== null && (set === "sample" || isNameColumn(row.element));
  return {
    set,
    id: row.id,
    rank: row.rank,
    scan: row.scan,
    url: row.url,
    scanFile: `${row.scan}.jpg`,
    scanWidth: row.width,
    scanHeight: row.height,
    box: row.x0 === null || row.y0 === null || row.x1 === null || row.y1 === null ? null : framePixels({ x0: row.x0, y0: row.y0, x1: row.x1, y1: row.y1 }, row.width, row.height),
    personId: row.person_id,
    element: row.element,
    readText: row.read_text,
    variants: row.variants,
    agentNote: row.agent_note,
    status: toStatus(row.status),
    note: row.note,
    currentValue: row.current_value,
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
  const sql = `${itemSql(set)}
    where ${where.join(" and ")}
    order by (${statusColumn} <> 'open'), ${orderColumn}`;
  return selectRows(db, itemRow, sql, params).map((row) => toItem(set, row));
}
function getItem(db, ref) {
  const idColumn = ref.set === "doubt" ? "d.id" : "sm.id";
  const row = selectRows(db, itemRow, `${itemSql(ref.set)} where ${idColumn} = ?`, [ref.id])[0];
  if (row === void 0) throw new Error(`no ${ref.set} ${String(ref.id)}`);
  return { item: toItem(ref.set, row), runId: row.run_id };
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
  ).map((row) => ({ id: row.id, model: row.model, note: row.note, startedAt: row.started_at }));
}
var progressRow = external_exports.object({ element: external_exports.string(), total: external_exports.number(), reviewed: external_exports.number() });
function progress(db, set, runId) {
  const sql = set === "doubt" ? `select element, count(*) as total, coalesce(sum(status <> 'open'), 0) as reviewed
           from doubt where run_id = ? group by element order by element` : `select 'surname' as element, count(*) as total, coalesce(sum(status <> 'open'), 0) as reviewed
           from sample where run_id = ? having count(*) > 0`;
  const byElement = selectRows(db, progressRow, sql, [runId]);
  return {
    total: byElement.reduce((sum, row) => sum + row.total, 0),
    reviewed: byElement.reduce((sum, row) => sum + row.reviewed, 0),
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
function fixName(db, ref, value, at, note) {
  nameValue(value);
  const { item } = getItem(db, ref);
  const column = ref.set === "sample" ? "surname" : item.element;
  if (!item.editable || item.personId === null || !isNameColumn(column)) {
    throw new Error("only the given name, patronymic and surname can be fixed by a value");
  }
  fixPersonNames(db, item.personId, [{ part: column, value, item: ref }], at, note);
}
function errorRate(db, runId) {
  const rows = selectRows(
    db,
    external_exports.object({ status: external_exports.string() }),
    "select status from sample where run_id = ?",
    [runId]
  );
  if (rows.length === 0) throw new Error("the sample is not built yet");
  const errors = rows.filter((row) => reviewTone(row.status) === "error").length;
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
  return new Map(rows.map((row) => [row.key, row.n]));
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
  return selectRows(db, external_exports.object({ id: external_exports.number(), name: external_exports.string() }), "select id, name from scan").toSorted((a, b) => compareScanNames(a.name, b.name) || a.id - b.id).map((row) => ({ id: row.id, name: row.name }));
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
    )).map((row) => [row.id, row])
  );
  const persons = countsBy(db, "person", "scan_id", ids);
  const events = countsBy(db, "event", "scan_id", ids);
  const layouts = countsBy(db, "layout", "scan_id", ids);
  return {
    items: ids.flatMap((id) => {
      const row = rows.get(id);
      return row === void 0 ? [] : [
        {
          ...row,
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
function toPersonRow(row) {
  return {
    id: row.id,
    label: personLabel(row),
    gender: row.gender,
    age: row.age,
    scan: { id: row.scan_id, name: row.scan_name },
    event: row.event_id === null || row.event_type === null ? null : {
      id: row.event_id,
      type: row.event_type,
      year: row.event_year,
      number: row.event_number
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
    rows.map((row) => row.id)
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      type: row.type,
      year: row.year,
      dateFrom: row.date_from,
      dateTo: row.date_to,
      dateQual: row.date_qual,
      number: row.number,
      place: row.place,
      main: row.main_id === null ? null : { id: row.main_id, label: personLabel(row) },
      members: members.get(row.id) ?? 0,
      scan: { id: row.scan_id, name: row.scan_name }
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
function toTieRow(row) {
  return {
    id: row.id,
    type: row.type,
    relation: row.relation,
    person: {
      id: row.person_id,
      label: personLabel({
        given: row.p_given,
        patronymic: row.p_patronymic,
        surname: row.p_surname
      })
    },
    personGender: row.p_gender,
    other: {
      id: row.other_id,
      label: personLabel({
        given: row.o_given,
        patronymic: row.o_patronymic,
        surname: row.o_surname
      })
    },
    event: row.event_id,
    scan: { id: row.scan_id, name: row.scan_name }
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
  const ids = rows.map((row) => row.id);
  const persons = countsBy(db, "person", "place_id", ids);
  const events = countsBy(db, "event", "place_id", ids);
  return {
    items: rows.map((row) => ({
      id: row.id,
      name: row.name,
      type: row.type,
      scan: { id: row.scan_id, name: row.scan_name },
      persons: persons.get(row.id) ?? 0,
      events: events.get(row.id) ?? 0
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
  const row = selectRows(
    db,
    external_exports.object({ id: external_exports.number(), name: external_exports.string() }),
    "select id, name from scan where id = ?",
    [id]
  )[0];
  if (row === void 0) throw new NotInBank();
  return row;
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
  const row = selectRows(
    db,
    nameRow,
    "select id, given, patronymic, surname from person where id = ?",
    [id]
  )[0];
  return row === void 0 ? null : { id: row.id, label: personLabel(row) };
}
function personRefs(db, where, params, limit) {
  return selectRows(
    db,
    nameRow,
    `select id, given, patronymic, surname from person where ${where} order by id${limit === void 0 ? "" : ` limit ${String(limit)}`}`,
    params
  ).map((row) => ({ id: row.id, label: personLabel(row) }));
}
function personCard(db, id) {
  const row = selectRows(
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
  if (row === void 0) throw new NotInBank();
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
    id: row.id,
    label: personLabel(row),
    given: row.given,
    patronymic: row.patronymic,
    surname: row.surname,
    gender: row.gender,
    age: row.age,
    birth: { from: row.birth_from, to: row.birth_to, qual: row.birth_qual },
    run: row.run_id,
    scan: scanRef(db, row.scan_id),
    segment: segmentRef(db, row.segment_id),
    event: eventRef(db, row.event_id),
    place: placeRef(db, row.place_id),
    ties,
    mentions,
    doubts,
    attributes: attributes(db, "person_id", id)
  };
}
function eventCard(db, id) {
  const row = selectRows(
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
  if (row === void 0) throw new NotInBank();
  return {
    id: row.id,
    type: row.type,
    year: row.year,
    dateFrom: row.date_from,
    dateTo: row.date_to,
    dateQual: row.date_qual,
    regDate: row.reg_date,
    number: row.number,
    key: row.key,
    run: row.run_id,
    scan: scanRef(db, row.scan_id),
    segment: segmentRef(db, row.segment_id),
    place: placeRef(db, row.place_id),
    main: personRef(db, row.main_person_id),
    members: personRefs(db, "event_id = ?", [id]),
    ties: selectRows(db, tieListRow, `${TIE_SELECT} where t.event_id = ? order by t.id`, [id]).map(
      toTieRow
    ),
    attributes: attributes(db, "event_id", id)
  };
}
function tieCard(db, id) {
  const row = selectRows(db, tieListRow, `${TIE_SELECT} where t.id = ?`, [id])[0];
  if (row === void 0) throw new NotInBank();
  return {
    ...toTieRow(row),
    up: row.up,
    down: row.down,
    segment: segmentRef(db, row.segment_id),
    eventRef: eventRef(db, row.event_id),
    attributes: attributes(db, "tie_id", id)
  };
}
function placeCard(db, id) {
  const row = selectRows(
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
  if (row === void 0) throw new NotInBank();
  const persons = countsBy(db, "person", "place_id", [id]).get(id) ?? 0;
  const events = countsBy(db, "event", "place_id", [id]).get(id) ?? 0;
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    scan: scanRef(db, row.scan_id),
    segment: segmentRef(db, row.segment_id),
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
    rows.map((row) => row.id)
  );
  return rows.map((row) => ({
    id: row.id,
    version: row.version,
    origin: row.origin,
    tool: row.tool,
    createdAt: row.created_at,
    segments: segments.get(row.id) ?? 0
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
  const row = external_exports.object({ id: external_exports.number(), segment_id: external_exports.number(), person: external_exports.number().nullable() });
  for (const [kind, table2, person] of LINK_TABLES) {
    const rows = selectRows(
      db,
      row,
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
var IMENNYK_MARK = `<svg class="mark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 227 213" role="img" aria-label="Imennyk">
<defs><linearGradient id="im" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1668ff"/><stop offset="1" stop-color="#12c4f4"/></linearGradient></defs>
  <g fill="none" stroke="url(#im)" stroke-width="16" stroke-linejoin="round">
    <rect x="18" y="26" width="76" height="76" rx="14"/>
    <rect x="122" y="26" width="76" height="76" rx="14"/>
    <rect x="18" y="130" width="180" height="62" rx="14"/>
  </g>
</svg>`;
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
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 227 213"><defs><linearGradient id="im" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1668ff"/><stop offset="1" stop-color="#12c4f4"/></linearGradient></defs><g fill="none" stroke="url(#im)" stroke-width="16" stroke-linejoin="round"><rect x="18" y="26" width="76" height="76" rx="14"/><rect x="122" y="26" width="76" height="76" rx="14"/><rect x="18" y="130" width="180" height="62" rx="14"/></g></svg>`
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
function scanHref(caseName, scanId, segment, version) {
  const params = new URLSearchParams();
  if (version !== void 0) params.set("layout", String(version));
  if (segment !== void 0 && segment !== null) params.set("seg", String(segment));
  const query2 = params.toString();
  return `${sectionHref(caseName, "scans", scanId)}${query2 === "" ? "" : `?${query2}`}`;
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
  .g-bar a.brand { font: 500 22px var(--serif); color: inherit; text-decoration: none; white-space: nowrap; }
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
  .g-filter select, .g-filter button, .item input, .item select { font: inherit; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); }
  .item { padding: 14px 16px; margin: 12px 0; background: var(--card); border: 1px solid var(--line); border-left: 6px solid var(--line); border-radius: 10px; }
  .item.tone-ok { background: var(--leaf-tint); border-left-color: var(--leaf); }
  .item.tone-error { background: var(--danger-tint); border-left-color: var(--danger); }
  .vp { position: relative; overflow: hidden; height: clamp(260px, 48vh, 520px); margin: 10px 0 6px; border: 1px solid var(--line); background: #2c2824; cursor: grab; touch-action: none; user-select: none; }
  .vp.drag { cursor: grabbing; }
  .vp-in { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
  .vp-in img { display: block; max-width: none; pointer-events: none; }
  .vp-box { position: absolute; border: solid var(--danger); box-sizing: border-box; pointer-events: none; }
  .vp-zoom { position: absolute; right: 8px; top: 8px; display: flex; gap: 4px; }
  .vp-zoom button { width: 32px; padding: 2px 0; }
  .vp-tools { display: flex; gap: 12px; align-items: center; margin: 0 0 6px; }
  .vp-tools a { display: inline-block; padding: 5px 12px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); }
  .item .noscan { color: var(--muted); font-style: italic; }
  .item h3 { margin: 0 0 6px; font: 600 15px var(--sans); }
  .item .read { font: 500 20px var(--serif); margin: 4px 0; }
  .item .meta { color: var(--muted); font-size: 14px; margin: 2px 0; }
  .item form { margin: 8px 0 0; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .item button, .g-record button { font: inherit; padding: 5px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; }
  .item button.ok { border-color: var(--leaf); color: var(--leaf); }
  .item button.bad { border-color: var(--danger); color: var(--danger); }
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
    STYLE + VIEWPORT_SCRIPT + head
  );
}
function casesPage(cases) {
  const list = cases.length === 0 ? `<p>\u0423 \u043A\u043E\u0440\u0435\u043D\u0456 \u043D\u0435\u043C\u0430\u0454 \u0442\u0435\u043A \u0441\u043F\u0440\u0430\u0432.</p>` : `<div class="g-cases">${cases.map((name) => `<a href="/c/${encodeURIComponent(name)}/doubts">${esc(name)}</a>`).join("")}</div>`;
  return shell("\u0421\u043F\u0440\u0430\u0432\u0438", `<h1>\u0421\u043F\u0440\u0430\u0432\u0438</h1>${searchForm()}${list}`);
}
function noDatabasePage(caseName) {
  return shell(
    caseName,
    `${caseHeader(caseName, null)}<p>\u0423 \u0446\u0456\u0439 \u0442\u0435\u0446\u0456 \u043D\u0435\u043C\u0430\u0454 \u0431\u0430\u0437\u0438 \u0441\u043F\u0440\u0430\u0432\u0438 (<code>case.sqlite</code>), \u0442\u043E\u0436 \u043F\u0435\u0440\u0435\u0433\u043B\u044F\u0434\u0430\u0442\u0438 \u043D\u0456\u0447\u043E\u0433\u043E. \u0411\u0430\u0437\u0443 \u0441\u0442\u0432\u043E\u0440\u044E\u0454 \u0456\u043D\u0434\u0435\u043A\u0441\u0443\u0432\u0430\u043D\u043D\u044F.</p><p><a href="/">\u2190 \u0434\u043E \u0441\u043F\u0440\u0430\u0432</a></p>`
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
  return `<span class="bar"><i style="width:${String(percent)}%"></i></span><span>${String(reviewed)} / ${String(total2)}</span>`;
}
function runQuery(run) {
  return run === null ? "" : `?run=${String(run)}`;
}
function hidden(name, value) {
  return `<input type="hidden" name="${name}" value="${esc(value)}">`;
}
function actionUrl(ctx, item, action) {
  return `/c/${encodeURIComponent(ctx.caseName)}/${routeOf(item.set)}/${String(item.id)}/${action}`;
}
function keep(ctx) {
  const run = ctx.run === null ? "" : hidden("run", String(ctx.run));
  return `${run}${hidden("f_element", ctx.filter.element ?? "")}${hidden("f_status", ctx.filter.status ?? "")}`;
}
var VIEWPORT_SCRIPT = `<script>
document.addEventListener("DOMContentLoaded", () => {
  const load = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const img = entry.target.querySelector("img");
      if (entry.isIntersecting && img && !img.src) img.src = img.dataset.src;
    }
  }, { rootMargin: "600px" });
  for (const vp of document.querySelectorAll(".vp")) {
    const inner = vp.querySelector(".vp-in");
    const frame = vp.querySelector(".vp-box");
    const d = vp.dataset;
    const sw = +d.sw, sh = +d.sh;
    let has = d.w !== undefined;
    let bx = has ? +d.x : 0, by = has ? +d.y : 0, bw = has ? +d.w : sw, bh = has ? +d.h : sh;
    let scale = 1, tx = 0, ty = 0;
    // Until the reviewer moves or zooms, the view follows the size of the viewport.
    let touched = false;
    const apply = () => {
      inner.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + scale + ")";
      if (frame) frame.style.borderWidth = 2 / scale + "px";
    };
    const home = () => {
      const W = vp.clientWidth, H = vp.clientHeight;
      scale = has ? Math.min(W * 0.6 / bw, H * 0.6 / bh, 4) : Math.min(W / sw, H / sh);
      tx = W / 2 - (bx + bw / 2) * scale;
      ty = H / 2 - (by + bh / 2) * scale;
      apply();
    };
    const zoom = (k, cx, cy) => {
      touched = true;
      const next = Math.min(8, Math.max(0.05, scale * k));
      tx = cx - (cx - tx) * next / scale;
      ty = cy - (cy - ty) * next / scale;
      scale = next;
      apply();
    };
    let last = null;
    vp.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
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
    const stop = () => { last = null; vp.classList.remove("drag"); };
    vp.addEventListener("pointerup", stop);
    vp.addEventListener("pointercancel", stop);
    vp.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    for (const button of vp.querySelectorAll("button")) {
      button.addEventListener("click", () => {
        const W = vp.clientWidth, H = vp.clientHeight;
        if (button.dataset.act === "in") zoom(1.5, W / 2, H / 2);
        else if (button.dataset.act === "out") zoom(1 / 1.5, W / 2, H / 2);
        else home();
      });
    }
    // Another script of the page moves the view to a place: x, y, w, h in pixels of the scan.
    vp.gFocus = (x, y, w, h) => { has = true; bx = x; by = y; bw = w; bh = h; home(); };
    home();
    new ResizeObserver(() => { if (!touched) home(); }).observe(vp);
    load.observe(vp);
  }
});
</script>
`;
function scanHtml(ctx, item) {
  if (!ctx.hasScan(item.scanFile)) {
    return `<p class="noscan">\u0441\u043A\u0430\u043D\u0430 \u043D\u0435\u043C\u0430\u0454 \u0432 raw/ (${esc(item.scanFile)})</p>`;
  }
  const src = `/c/${encodeURIComponent(ctx.caseName)}/raw/${encodeURIComponent(item.scanFile)}`;
  const box = item.box;
  const place = box === null ? "" : ` data-x="${String(box.x)}" data-y="${String(box.y)}" data-w="${String(box.w)}" data-h="${String(box.h)}"`;
  const frame2 = box === null ? "" : `<div class="vp-box" style="left:${String(box.x)}px;top:${String(box.y)}px;width:${String(box.w)}px;height:${String(box.h)}px"></div>`;
  return `<div class="vp" data-sw="${String(item.scanWidth)}" data-sh="${String(item.scanHeight)}"${place}>
      <div class="vp-in" style="width:${String(item.scanWidth)}px;height:${String(item.scanHeight)}px">
        <img data-src="${esc(src)}" width="${String(item.scanWidth)}" height="${String(item.scanHeight)}" alt="\u0441\u043A\u0430\u043D ${esc(item.scan)}" draggable="false">${frame2}</div>
      <div class="vp-zoom"><button type="button" data-act="out" title="\u043C\u0435\u043D\u0448\u0435">\u2212</button><button type="button" data-act="home" title="\u0434\u043E \u043C\u0456\u0441\u0446\u044F">\u25CE</button><button type="button" data-act="in" title="\u0431\u0456\u043B\u044C\u0448\u0435">+</button></div>
    </div>
    <div class="vp-tools"><a href="${esc(src)}" target="_blank" rel="noopener">\u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0438 \u0441\u043A\u0430\u043D \u043F\u043E\u0432\u043D\u0456\u0441\u0442\u044E</a><span class="fine">\u0442\u044F\u0433\u043D\u0456\u0442\u044C, \u0449\u043E\u0431 \u043F\u043E\u0441\u0443\u043D\u0443\u0442\u0438; Ctrl + \u043A\u043E\u043B\u0435\u0441\u043E \u2014 \u043C\u0430\u0441\u0448\u0442\u0430\u0431</span></div>`;
}
function scanLink(item) {
  const label = `\u0441\u043A\u0430\u043D ${esc(item.scan)} \u2197`;
  return /^https?:\/\//.test(item.url) ? `<a href="${esc(item.url)}" target="_blank" rel="noopener">${label}</a>` : label;
}
function actions(ctx, item) {
  if (item.status !== "open") {
    return `<form method="post" action="${esc(actionUrl(ctx, item, "reopen"))}">${keep(ctx)}<button>\u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0438 \u0437\u043D\u043E\u0432\u0443</button></form>`;
  }
  const status = `<form method="post" action="${esc(actionUrl(ctx, item, "status"))}">${keep(ctx)}
      <input name="note" placeholder="\u043F\u0440\u0438\u043C\u0456\u0442\u043A\u0430" size="20">
      <button class="ok" name="status" value="confirmed">\u043F\u0440\u0430\u0432\u0438\u043B\u044C\u043D\u043E</button>
      <button class="bad" name="status" value="unknown">\u043D\u0435 \u0447\u0438\u0442\u0430\u0454\u0442\u044C\u0441\u044F</button></form>`;
  const fix = item.editable ? `<form method="post" action="${esc(actionUrl(ctx, item, "fix"))}">${keep(ctx)}
        <input name="value" value="${esc(item.currentValue ?? "")}" size="22" aria-label="${esc(elementLabel(item.element))}">
        <button class="bad">\u0432\u0438\u043F\u0440\u0430\u0432\u0438\u0442\u0438</button></form>` : "";
  return status + fix;
}
function card(ctx, item) {
  const tone = reviewTone(item.status);
  const toneClass = tone === null ? "" : ` tone-${tone}`;
  const lines = [
    `<div class="read">${esc(item.readText ?? "\u2014")}</div>`,
    item.variants === null ? "" : `<div class="meta">\u0432\u0430\u0440\u0456\u0430\u043D\u0442\u0438: ${esc(item.variants)}</div>`,
    item.agentNote === null ? "" : `<div class="meta">\u0430\u0433\u0435\u043D\u0442: ${esc(item.agentNote)}</div>`,
    `<div class="meta">${scanLink(item)}</div>`,
    `<div class="meta">\u0441\u0442\u0430\u043D: <strong>${esc(STATUS_LABELS[item.status])}</strong>${item.note === null ? "" : ` \xB7 ${esc(item.note)}`}</div>`
  ];
  if (item.status !== "open" && item.currentValue !== null && item.currentValue !== item.readText) {
    lines.splice(1, 0, `<div class="meta">\u0437\u0430\u0440\u0430\u0437 \u0443 \u0431\u0430\u0437\u0456: ${esc(item.currentValue)}</div>`);
  }
  return `<article class="item${toneClass}" id="i${String(item.id)}">
    <h3>${esc(item.set === "doubt" ? `\u0441\u0443\u043C\u043D\u0456\u0432 ${String(item.id)}` : `\u0432\u0438\u0431\u0456\u0440\u043A\u0430 ${String(item.rank ?? item.id)}`)} \xB7 ${esc(elementLabel(item.element))}</h3>
    ${lines.join("")}${scanHtml(ctx, item)}${actions(ctx, item)}</article>`;
}
function filterForm(data) {
  const elements = data.doubts.byElement.map(
    (row) => `<option value="${esc(row.element)}"${data.filter.element === row.element ? " selected" : ""}>${esc(elementLabel(row.element))} ${String(row.reviewed)} / ${String(row.total)}</option>`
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
  const body = `<div class="g-title">${BACK_TO_CASES}<h1>${esc(data.caseName)}</h1>${wipe}</div>
    ${caseNav(data.caseName, routeOf(data.set), { doubts: data.doubts, sample: data.sample, query: runQuery(data.context.run) })}
    ${runPicker(data)}
    <div class="g-meter">${meter(active.reviewed, active.total)}</div>
    ${head}
    ${data.items.map((item) => card(data.context, item)).join("\n")}`;
  return shell(data.caseName, body);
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
  .g-layouts { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; align-items: center; }
  .g-layouts a { padding: 3px 10px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); font-size: 14px; }
  .g-layouts a[aria-current="page"] { border-color: var(--grape); font-weight: 600; }
  .g-scan { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(260px, 1fr); gap: 16px; align-items: start; }
  @media (max-width: 860px) { .g-scan { grid-template-columns: 1fr; } }
  .g-scan .vp { height: clamp(360px, 76vh, 1000px); margin-top: 0; }
  .g-scan-side { max-height: 80vh; overflow: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--card); padding: 4px 12px 12px; }
  .g-scan-side h2 { font-size: 17px; margin: 14px 0 6px; }
  .g-layers { display: flex; gap: 12px; font-size: 14px; color: var(--muted); }
  .g-tr { list-style: none; margin: 0; padding: 0; }
  .g-tr li, .g-ents li { padding: 3px 6px; border-radius: 6px; cursor: pointer; }
  .g-tr li.g-tr-run { margin-top: 12px; color: var(--grape); font-size: 13px; font-weight: 600; cursor: default; }
  .g-tr li.k-record { margin-top: 8px; color: var(--muted); font-size: 13px; }
  .g-tr li.k-line { font: 17px var(--serif); }
  .g-tr li.k-word { font-size: 14px; color: var(--muted); }
  .g-tr li .who { display: block; font: 13px var(--sans); color: var(--muted); }
  .g-tr li.sel, .g-ents li.sel { background: var(--tint); outline: 1px solid var(--grape); }
  .g-ents { list-style: none; margin: 0; padding: 0; }
  .g-ents .other { color: var(--muted); font-size: 13px; }
  .g-mk { position: absolute; left: 0; top: 0; overflow: visible; }
  .g-mk polygon { fill: transparent; stroke-width: 1.5; vector-effect: non-scaling-stroke; pointer-events: all; cursor: pointer; }
  .g-mk .k-record { stroke: var(--grape); stroke-dasharray: 6 4; }
  .g-mk .k-line { stroke: #2f7fb5; }
  .g-mk .k-word { stroke: #c27c0e; }
  .g-mk polygon.sel { stroke: var(--danger); stroke-width: 3; fill: rgb(163 53 43 / 0.12); }
  .vp.hide-record .k-record, .vp.hide-line .k-line, .vp.hide-word .k-word { display: none; }
  .g-note { color: var(--muted); font-style: italic; }
  .g-imgfail { display: none; }
  .img-failed .g-imgfail { display: block; }
  .g-hits li { padding: 6px 0; border-bottom: 1px solid var(--soft); list-style: none; }
  .g-hits { padding: 0; }
  .g-hits .kind { display: inline-block; min-width: 5.5em; color: var(--muted); font-size: 13px; }
  .g-hits .case { color: var(--muted); font-size: 13px; margin-left: 8px; }
</style>`;
var SCAN_SCRIPT = `<script>
document.addEventListener("DOMContentLoaded", () => {
  const vp = document.querySelector(".g-scan .vp");
  if (!vp) return;
  const select = (id, focus) => {
    for (const el of document.querySelectorAll(".sel")) el.classList.remove("sel");
    if (!id) return;
    for (const el of document.querySelectorAll('[data-seg="' + id + '"]')) el.classList.add("sel");
    for (const el of document.querySelectorAll("[data-segs]"))
      if (el.dataset.segs.split(" ").includes(id)) el.classList.add("sel");
    const poly = vp.querySelector('polygon[data-seg="' + id + '"]');
    if (focus && poly && vp.gFocus) {
      const b = poly.getBBox();
      vp.gFocus(b.x, b.y, b.width, b.height);
    }
    const item = document.querySelector('.g-tr [data-seg="' + id + '"]');
    if (!focus && item) item.scrollIntoView({ block: "nearest" });
    const url = new URL(location.href);
    url.searchParams.set("seg", id);
    history.replaceState(null, "", url);
  };
  // A click on a segment, not a drag of the scan: the pointer moved less than a few pixels.
  let down = null;
  vp.addEventListener("pointerdown", (e) => {
    const poly = e.target.closest && e.target.closest("polygon");
    down = poly ? [poly.dataset.seg, e.clientX, e.clientY] : null;
  }, true);
  vp.addEventListener("pointerup", (e) => {
    if (down && Math.abs(e.clientX - down[1]) + Math.abs(e.clientY - down[2]) < 5) select(down[0], false);
    down = null;
  });
  for (const el of document.querySelectorAll(".g-tr [data-seg], .g-ents [data-own]")) {
    el.addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      select(el.dataset.seg || el.dataset.own, true);
    });
  }
  for (const box of document.querySelectorAll("[data-layer]")) {
    box.addEventListener("change", () => vp.classList.toggle("hide-" + box.dataset.layer, !box.checked));
  }
  if (vp.dataset.sel) select(vp.dataset.sel, false);
});
</script>`;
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
function scanLink2(caseName, scan, segment) {
  return link(scanHref(caseName, scan.id, segment), `\u0441\u043A\u0430\u043D ${scan.name}`);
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
    (row) => row[1] !== null && row[1] !== ""
  );
  return `<dl class="g-facts">${shown.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>`;
}
function segmentBlock(caseName, scan, segment) {
  if (segment === null) return `<p class="g-note">\u041C\u0456\u0441\u0446\u044F \u043D\u0430 \u0441\u043A\u0430\u043D\u0456 \u043D\u0435\u043C\u0430\u0454.</p>`;
  const text = segment.text === null ? "" : `<div class="g-line">${esc(segment.text)}</div>`;
  return `${text}<p>${link(scanHref(caseName, scan.id, segment.id), `\u043D\u0430 \u0441\u043A\u0430\u043D\u0456: ${word(SEGMENT_LABELS, segment.kind)}, \u0440\u043E\u0437\u043C\u0456\u0442\u043A\u0430 v${String(segment.layout.version)} (${word(ORIGIN_LABELS, segment.layout.origin)})`)}</p>`;
}
function attributeList(list) {
  if (list.length === 0) return "";
  return `<h2>\u0410\u0442\u0440\u0438\u0431\u0443\u0442\u0438</h2><ul class="g-list">${list.map((a) => `<li>${esc(a.type)}: ${esc(a.value)}</li>`).join("")}</ul>`;
}
var num = (n) => String(n);
function scansListPage(caseName, page2) {
  const rows = page2.items.map((s) => [
    link(sectionHref(caseName, "scans", s.id), s.name),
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
    scanLink2(caseName, p.scan)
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
    scanLink2(caseName, e.scan)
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
    scanLink2(caseName, t.scan)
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
    scanLink2(caseName, p.scan)
  ]);
  return frame(
    caseName,
    "\u041C\u0456\u0441\u0446\u044F",
    "places",
    `<h2>\u041C\u0456\u0441\u0446\u044F</h2>${table(["#", "\u043D\u0430\u0437\u0432\u0430", "\u0432\u0438\u0434", "\u043B\u044E\u0434\u0435\u0439", "\u043F\u043E\u0434\u0456\u0439", "\u0441\u043A\u0430\u043D"], rows)}${pager(caseName, "places", page2)}`
  );
}
function personCardPage(caseName, card2) {
  const birth = card2.birth.from === null && card2.birth.to === null ? null : `${card2.birth.from === card2.birth.to ? String(card2.birth.from) : `${String(card2.birth.from ?? "?")}\u2013${String(card2.birth.to ?? "?")}`}${card2.birth.qual === null || card2.birth.qual === "exact" ? "" : ` (${esc(QUAL_LABELS[card2.birth.qual] ?? card2.birth.qual)})`}`;
  const ties = card2.ties.length === 0 ? `<p class="g-note">\u0417\u0432'\u044F\u0437\u043A\u0456\u0432 \u043D\u0435\u043C\u0430\u0454.</p>` : `<ul class="g-list">${card2.ties.map((t) => {
    const self = esc(card2.label);
    const kind = link(sectionHref(caseName, "ties", t.id), tieWords(t));
    const other = personLink(caseName, t.other);
    return `<li>${t.side === "person" ? `${self} \u2014 ${kind} \u2014 ${other}` : `${other} \u2014 ${kind} \u2014 ${self}`}</li>`;
  }).join("")}</ul>`;
  const mentions = card2.mentions.length === 0 ? "" : `<h2>\u041F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u0456 \u0437\u0433\u0430\u0434\u043A\u0438</h2><ul class="g-list">${card2.mentions.map(
    (m) => `<li>${esc(word(NAME_PART_LABELS, m.kind))}: <strong>${esc(m.text)}</strong>${m.segment === null ? "" : ` \xB7 ${link(scanHref(caseName, card2.scan.id, m.segment.id), "\u043D\u0430 \u0441\u043A\u0430\u043D\u0456")}`}</li>`
  ).join("")}</ul>`;
  const doubts = card2.doubts.length === 0 ? "" : `<h2>\u0421\u0443\u043C\u043D\u0456\u0432\u0438</h2><ul class="g-list">${card2.doubts.map(
    (d) => `<li>${link(`/c/${encodeURIComponent(caseName)}/doubts?run=${String(d.run)}#i${String(d.id)}`, `\u0441\u0443\u043C\u043D\u0456\u0432 ${String(d.id)}`)} \xB7 ${esc(word(NAME_PART_LABELS, d.element))}: ${esc(d.readText ?? "\u2014")}${d.variants === null ? "" : ` (\u0432\u0430\u0440\u0456\u0430\u043D\u0442\u0438: ${esc(d.variants)})`} \xB7 ${esc(word(STATUS_LABELS2, d.status))}</li>`
  ).join("")}</ul>`;
  const body = `<h2>${esc(card2.label)}</h2>
    ${segmentBlock(caseName, card2.scan, card2.segment)}
    ${facts([
    ["\u0456\u043C'\u044F", card2.given === null ? null : esc(card2.given)],
    ["\u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456", card2.patronymic === null ? null : esc(card2.patronymic)],
    ["\u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435", card2.surname === null ? null : esc(card2.surname)],
    ["\u0441\u0442\u0430\u0442\u044C", card2.gender === null ? null : esc(word(GENDER_LABELS, card2.gender))],
    ["\u0432\u0456\u043A", card2.age === null ? null : esc(card2.age)],
    ["\u043D\u0430\u0440\u043E\u0434\u0436\u0435\u043D\u043D\u044F", birth],
    ["\u043F\u043E\u0434\u0456\u044F", card2.event === null ? null : eventLink(caseName, card2.event)],
    ["\u0437\u0432\u0456\u0434\u043A\u0438", card2.place === null ? null : placeLink(caseName, card2.place)],
    ["\u0441\u043A\u0430\u043D", scanLink2(caseName, card2.scan, card2.segment?.id)],
    ["\u043F\u0440\u043E\u0433\u0456\u043D", num(card2.run)]
  ])}
    <h2>\u0417\u0432'\u044F\u0437\u043A\u0438</h2>${ties}${mentions}${doubts}${attributeList(card2.attributes)}`;
  return frame(caseName, card2.label, "persons", body);
}
function eventCardPage(caseName, card2) {
  const written = datePhrase(card2.dateFrom, card2.dateTo, card2.dateQual);
  const date = written === null ? null : esc(written);
  const members = card2.members.length === 0 ? `<p class="g-note">\u0423\u0447\u0430\u0441\u043D\u0438\u043A\u0456\u0432 \u043D\u0435\u043C\u0430\u0454.</p>` : `<ul class="g-list">${card2.members.map((p) => `<li>${personLink(caseName, p)}${card2.main?.id === p.id ? " \xB7 \u0433\u043E\u043B\u043E\u0432\u043D\u0430 \u043E\u0441\u043E\u0431\u0430" : ""}</li>`).join("")}</ul>`;
  const ties = card2.ties.length === 0 ? "" : `<h2>\u0417\u0432'\u044F\u0437\u043A\u0438</h2><ul class="g-list">${card2.ties.map(
    (t) => `<li>${personLink(caseName, t.person)} \u2014 ${link(sectionHref(caseName, "ties", t.id), tieWords(t))} \u2014 ${personLink(caseName, t.other)}</li>`
  ).join("")}</ul>`;
  const title = eventTitle(card2);
  const body = `<h2>${esc(title)}</h2>
    ${segmentBlock(caseName, card2.scan, card2.segment)}
    ${facts([
    ["\u0432\u0438\u0434", esc(word(EVENT_LABELS, card2.type))],
    ["\u0434\u0430\u0442\u0430", date],
    ["\u0434\u0430\u0442\u0430 \u0437\u0430\u043F\u0438\u0441\u0443", card2.regDate === null ? null : esc(card2.regDate)],
    ["\u0440\u0456\u043A", card2.year === null ? null : num(card2.year)],
    ["\u043D\u043E\u043C\u0435\u0440", card2.number === null ? null : esc(card2.number)],
    ["\u043C\u0456\u0441\u0446\u0435", card2.place === null ? null : placeLink(caseName, card2.place)],
    ["\u0433\u043E\u043B\u043E\u0432\u043D\u0430 \u043E\u0441\u043E\u0431\u0430", card2.main === null ? null : personLink(caseName, card2.main)],
    ["\u0441\u043A\u0430\u043D", scanLink2(caseName, card2.scan, card2.segment?.id)],
    ["\u043F\u0440\u043E\u0433\u0456\u043D", num(card2.run)]
  ])}
    <h2>\u0423\u0447\u0430\u0441\u043D\u0438\u043A\u0438</h2>${members}${ties}${attributeList(card2.attributes)}`;
  return frame(caseName, title, "events", body);
}
function tieCardPage(caseName, card2) {
  const body = `<h2>${esc(card2.person.label)} \u2014 ${esc(tieWords(card2))} \u2014 ${esc(card2.other.label)}</h2>
    ${segmentBlock(caseName, card2.scan, card2.segment)}
    ${facts([
    ["\u043B\u044E\u0434\u0438\u043D\u0430", personLink(caseName, card2.person)],
    ["\u0437\u0432'\u044F\u0437\u043E\u043A", esc(tieWords(card2))],
    ["\u0437 \u043A\u0438\u043C", personLink(caseName, card2.other)],
    ["\u043F\u043E\u043A\u043E\u043B\u0456\u043D\u044C \u0443\u0433\u043E\u0440\u0443", card2.up === null ? null : num(card2.up)],
    ["\u043F\u043E\u043A\u043E\u043B\u0456\u043D\u044C \u0443\u043D\u0438\u0437", card2.down === null ? null : num(card2.down)],
    ["\u043F\u043E\u0434\u0456\u044F", card2.eventRef === null ? null : eventLink(caseName, card2.eventRef)],
    ["\u0441\u043A\u0430\u043D", scanLink2(caseName, card2.scan, card2.segment?.id)]
  ])}${attributeList(card2.attributes)}`;
  return frame(caseName, `\u0437\u0432'\u044F\u0437\u043E\u043A ${num(card2.id)}`, "ties", body);
}
function placeCardPage(caseName, card2) {
  const more = (shown, total2) => total2 > shown ? `<p class="fine">\u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043E ${num(shown)} \u0437 ${num(total2)}</p>` : "";
  const persons = card2.persons.items.length === 0 ? `<p class="g-note">\u041B\u044E\u0434\u0435\u0439 \u0437 \u0446\u044C\u043E\u0433\u043E \u043C\u0456\u0441\u0446\u044F \u043D\u0435\u043C\u0430\u0454.</p>` : `<ul class="g-list">${card2.persons.items.map((p) => `<li>${personLink(caseName, p)}</li>`).join("")}</ul>${more(card2.persons.items.length, card2.persons.total)}`;
  const events = card2.events.items.length === 0 ? `<p class="g-note">\u041F\u043E\u0434\u0456\u0439 \u0443 \u0446\u044C\u043E\u043C\u0443 \u043C\u0456\u0441\u0446\u0456 \u043D\u0435\u043C\u0430\u0454.</p>` : `<ul class="g-list">${card2.events.items.map((e) => `<li>${eventLink(caseName, e)}</li>`).join("")}</ul>${more(card2.events.items.length, card2.events.total)}`;
  const body = `<h2>${esc(card2.name)}</h2>
    ${segmentBlock(caseName, card2.scan, card2.segment)}
    ${facts([
    ["\u0432\u0438\u0434", card2.type === null ? null : esc(word(PLACE_LABELS, card2.type))],
    ["\u0441\u043A\u0430\u043D", scanLink2(caseName, card2.scan, card2.segment?.id)]
  ])}
    <h2>\u041F\u043E\u0434\u0456\u0457</h2>${events}<h2>\u041B\u044E\u0434\u0438 \u0437\u0432\u0456\u0434\u0441\u0438</h2>${persons}${attributeList(card2.attributes)}`;
  return frame(caseName, card2.name, "places", body);
}
var KIND_ORDER = { record: 0, line: 1, word: 2 };
function points(segment, width, height) {
  return (segment.polygon ?? []).map(
    ([x, y]) => `${String(Math.round(x * width * 10) / 10)},${String(Math.round(y * height * 10) / 10)}`
  ).join(" ");
}
function layoutPicker(caseName, view) {
  if (view.layouts.length === 0) return `<p class="g-note">\u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0438 \u0432 \u0446\u044C\u043E\u0433\u043E \u0441\u043A\u0430\u043D\u0430 \u043D\u0435\u043C\u0430\u0454.</p>`;
  const defaults = defaultLayouts(view.layouts);
  const together = defaults.length < 2 ? "" : `<a href="${esc(scanHref(caseName, view.scan.id))}"${view.combined ? ' aria-current="page"' : ""}>${esc(`\u0443\u0441\u0435 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u0435 (${defaults.map((l) => `v${num(l.version)}`).join(" + ")}) \xB7 \u0442\u0438\u043F\u043E\u0432\u0430`)}</a>`;
  const links = view.layouts.map((l) => {
    const isDefault = defaults.length === 1 && defaults[0]?.id === l.id;
    const current = view.shown.length === 1 && view.shown[0]?.id === l.id;
    const label = `v${num(l.version)} ${word(ORIGIN_LABELS, l.origin)}${l.tool === null ? "" : ` (${l.tool})`} \xB7 ${num(l.segments)}${isDefault ? " \xB7 \u0442\u0438\u043F\u043E\u0432\u0430" : ""}`;
    return `<a href="${esc(scanHref(caseName, view.scan.id, null, l.version))}"${current ? ' aria-current="page"' : ""} title="${esc(l.createdAt)}">${esc(label)}</a>`;
  }).join("");
  return `<div class="g-layouts"><span class="fine">\u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0438:</span>${together}${links}</div>`;
}
function linkedSegments(view) {
  const persons = /* @__PURE__ */ new Map();
  const events = /* @__PURE__ */ new Map();
  const add = (map, key, segment) => {
    const list = map.get(key) ?? [];
    if (!list.includes(segment)) list.push(segment);
    map.set(key, list);
  };
  for (const segment of view.segments) {
    for (const l of segment.links) {
      if (l.kind === "event") add(events, l.id, segment.id);
      else if (l.person !== null && l.kind !== "tie" && l.kind !== "place")
        add(persons, l.person, segment.id);
    }
  }
  return { persons, events };
}
function transcription(caseName, view, names) {
  if (view.shown.length === 0)
    return `<p class="g-note">\u0422\u0440\u0430\u043D\u0441\u043A\u0440\u0438\u043F\u0446\u0456\u0457 \u0432 \u0440\u043E\u0437\u043C\u0456\u0442\u0446\u0456 \u043D\u0435\u043C\u0430\u0454: \u0440\u043E\u0437\u043C\u0456\u0442\u043A\u0438 \u043D\u0435\u043C\u0430\u0454.</p>`;
  const headed = view.shown.length > 1;
  const anyText = view.segments.some((s) => s.text !== null);
  const note = anyText ? "" : `<p class="g-note">\u0423 \u0446\u0456\u0439 \u0440\u043E\u0437\u043C\u0456\u0442\u0446\u0456 \u0442\u0435\u043A\u0441\u0442\u0443 \u043D\u0435\u043C\u0430\u0454 (\u043B\u0438\u0448\u0435 \u043C\u0456\u0441\u0446\u044F \u0440\u044F\u0434\u043A\u0456\u0432).</p>`;
  const items = view.segments.map((s, i) => {
    const previous = view.segments[i - 1];
    const head = headed && previous?.layoutVersion !== s.layoutVersion ? `<li class="g-tr-run">\u0447\u0438\u0442\u0430\u043D\u043D\u044F v${num(s.layoutVersion)}</li>` : "";
    const persons = [...new Set(s.links.filter((l) => l.kind === "person").map((l) => l.id))];
    const who = persons.length === 0 ? "" : `<span class="who">${persons.map(
      (id) => link(sectionHref(caseName, "persons", id), names.get(id) ?? `\u043B\u044E\u0434\u0438\u043D\u0430 ${num(id)}`)
    ).join(", ")}</span>`;
    const text = s.text !== null ? esc(s.text) : `<span class="g-note">${esc(word(SEGMENT_LABELS, s.kind))} ${num(s.ord)}</span>`;
    const place = s.polygon === null ? ' <span class="fine">(\u0431\u0435\u0437 \u043C\u0456\u0441\u0446\u044F \u043D\u0430 \u0441\u043A\u0430\u043D\u0456)</span>' : "";
    return `${head}<li class="k-${s.kind}" data-seg="${num(s.id)}" style="margin-left:${num(s.depth * 12)}px">${text}${place}${who}</li>`;
  }).join("");
  return `${note}<ol class="g-tr">${items}</ol>`;
}
function entityList(items, label, linked, shownVersions, otherHref, empty) {
  if (items.length === 0) return `<p class="g-note">${esc(empty)}</p>`;
  return `<ul class="g-ents">${items.map((item) => {
    const shown = item.layoutVersion !== null && shownVersions.includes(item.layoutVersion);
    const own = item.segment !== null && shown ? item.segment : null;
    const segs = [.../* @__PURE__ */ new Set([...own === null ? [] : [own], ...linked.get(item.id) ?? []])];
    const other = item.segment !== null && !shown ? ` <a class="other" href="${esc(otherHref(item.segment))}">\u0440\u043E\u0437\u043C\u0456\u0442\u043A\u0430 v${String(item.layoutVersion)}</a>` : "";
    const attrs = `${own === null ? "" : ` data-own="${num(own)}"`}${segs.length === 0 ? "" : ` data-segs="${segs.join(" ")}"`}`;
    return `<li${attrs}>${label(item.id)}${other}</li>`;
  }).join("")}</ul>`;
}
function imageSrc(caseName, image) {
  if (image === null) return null;
  return image.kind === "raw" ? `/c/${encodeURIComponent(caseName)}/raw/${encodeURIComponent(image.file)}` : image.url;
}
function scanPage(data) {
  const { caseName, view } = data;
  const { width, height } = view.scan;
  const src = imageSrc(caseName, data.image);
  const shape = view.segments.filter((s) => s.polygon !== null).toSorted((a, b) => (KIND_ORDER[a.kind] ?? 0) - (KIND_ORDER[b.kind] ?? 0)).map(
    (s) => `<polygon class="k-${s.kind}" data-seg="${num(s.id)}" points="${points(s, width, height)}"><title>${esc(`${word(SEGMENT_LABELS, s.kind)} ${num(s.ord)}${s.text === null ? "" : `: ${s.text}`}`)}</title></polygon>`
  ).join("");
  const selected = view.segments.find((s) => s.id === view.selected);
  const place = selected?.frame === void 0 || selected.frame === null ? "" : ` data-x="${num(Math.round(selected.frame.x0 * width))}" data-y="${num(Math.round(selected.frame.y0 * height))}" data-w="${num(Math.round((selected.frame.x1 - selected.frame.x0) * width))}" data-h="${num(Math.round((selected.frame.y1 - selected.frame.y0) * height))}"`;
  const img = src === null ? "" : `<img data-src="${esc(src)}" width="${num(width)}" height="${num(height)}" alt="\u0441\u043A\u0430\u043D ${esc(view.scan.name)}" draggable="false" onerror="this.closest('.g-scan').classList.add('img-failed')">`;
  const noImage = src === null ? `<p class="g-note">\u0417\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F \u0441\u043A\u0430\u043D\u0430 \u043D\u0435\u043C\u0430\u0454: \u0444\u0430\u0439\u043B\u0430 ${esc(view.scan.name)}.jpg \u043D\u0435\u043C\u0430\u0454 \u0432 \u0441\u0445\u043E\u0432\u0438\u0449\u0456 \u0441\u0438\u0440\u0438\u0445 \u0441\u043A\u0430\u043D\u0456\u0432, \u0430 \u0430\u0434\u0440\u0435\u0441\u0430 \u0441\u043A\u0430\u043D\u0430 \u043D\u0435 http(s). \u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0443 \u0439 \u0442\u0440\u0430\u043D\u0441\u043A\u0440\u0438\u043F\u0446\u0456\u044E \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043E \u0431\u0435\u0437 \u043D\u044C\u043E\u0433\u043E.</p>` : "";
  const failed = `<p class="g-note g-imgfail">\u0417\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F \u043D\u0435 \u0437\u0430\u0432\u0430\u043D\u0442\u0430\u0436\u0438\u043B\u043E\u0441\u044C${data.image?.kind === "url" ? " \u0437\u0430 \u0430\u0434\u0440\u0435\u0441\u043E\u044E \u0441\u043A\u0430\u043D\u0430 (\u043C\u043E\u0436\u043B\u0438\u0432\u043E, \u0446\u0435 \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0430 \u043F\u0435\u0440\u0435\u0433\u043B\u044F\u0434\u0430\u0447\u0430, \u0430 \u043D\u0435 \u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F)" : ""}. \u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0443 \u0439 \u0442\u0440\u0430\u043D\u0441\u043A\u0440\u0438\u043F\u0446\u0456\u044E \u043F\u043E\u043A\u0430\u0437\u0430\u043D\u043E \u0431\u0435\u0437 \u043D\u044C\u043E\u0433\u043E.</p>`;
  const sel = view.selected === null ? "" : ` data-sel="${num(view.selected)}"`;
  const viewport = `<div class="vp" data-sw="${num(width)}" data-sh="${num(height)}"${place}${sel}>
      <div class="vp-in" style="width:${num(width)}px;height:${num(height)}px">${img}<svg class="g-mk" viewBox="0 0 ${num(width)} ${num(height)}" width="${num(width)}" height="${num(height)}">${shape}</svg></div>
      <div class="vp-zoom"><button type="button" data-act="out" title="\u043C\u0435\u043D\u0448\u0435">\u2212</button><button type="button" data-act="home" title="\u0434\u043E \u043C\u0456\u0441\u0446\u044F">\u25CE</button><button type="button" data-act="in" title="\u0431\u0456\u043B\u044C\u0448\u0435">+</button></div>
    </div>
    <div class="vp-tools">${src === null ? "" : `<a href="${esc(src)}" target="_blank" rel="noopener">\u0432\u0456\u0434\u043A\u0440\u0438\u0442\u0438 \u0441\u043A\u0430\u043D \u043F\u043E\u0432\u043D\u0456\u0441\u0442\u044E</a>`}<span class="fine">\u0442\u044F\u0433\u043D\u0456\u0442\u044C, \u0449\u043E\u0431 \u043F\u043E\u0441\u0443\u043D\u0443\u0442\u0438; Ctrl + \u043A\u043E\u043B\u0435\u0441\u043E \u2014 \u043C\u0430\u0441\u0448\u0442\u0430\u0431; \u043A\u043B\u0456\u043A \u043F\u043E \u0441\u0435\u0433\u043C\u0435\u043D\u0442\u0443 \u2014 \u0432\u0438\u0431\u0456\u0440</span></div>`;
  const names = new Map(view.persons.map((p) => [p.id, p.label]));
  const linked = linkedSegments(view);
  const shownVersions = view.shown.map((l) => l.version);
  const otherHref = (segment) => scanHref(caseName, view.scan.id, segment);
  const persons = entityList(
    view.persons,
    (id) => personLink(caseName, { id, label: names.get(id) ?? `\u043B\u044E\u0434\u0438\u043D\u0430 ${num(id)}` }),
    linked.persons,
    shownVersions,
    otherHref,
    "\u041B\u044E\u0434\u0435\u0439 \u043D\u0430 \u0446\u044C\u043E\u043C\u0443 \u0441\u043A\u0430\u043D\u0456 \u043D\u0435 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E."
  );
  const eventsById = new Map(view.events.map((e) => [e.id, e]));
  const events = entityList(
    view.events,
    (id) => {
      const event = eventsById.get(id);
      return event === void 0 ? num(id) : eventLink(caseName, event);
    },
    linked.events,
    shownVersions,
    otherHref,
    "\u041F\u043E\u0434\u0456\u0439 \u043D\u0430 \u0446\u044C\u043E\u043C\u0443 \u0441\u043A\u0430\u043D\u0456 \u043D\u0435 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043E."
  );
  const layers = ["record", "line", "word"].map(
    (k) => `<label><input type="checkbox" data-layer="${k}" checked> ${word(SEGMENT_LABELS, k)}</label>`
  ).join("");
  const original = /^https?:\/\//iu.test(view.scan.url) ? ` \xB7 <a href="${esc(view.scan.url)}" target="_blank" rel="noopener">\u043E\u0440\u0438\u0433\u0456\u043D\u0430\u043B \u2197</a>` : "";
  const body = `<h2>\u0421\u043A\u0430\u043D ${esc(view.scan.name)}</h2>
    <p class="fine">${num(width)} \xD7 ${num(height)}${original}</p>
    ${layoutPicker(caseName, view)}${noImage}
    <div class="g-scan">
      <div>${failed}${viewport}</div>
      <aside class="g-scan-side">
        ${view.shown.length === 0 ? "" : `<div class="g-layers">${layers}</div>`}
        <h2>\u0422\u0440\u0430\u043D\u0441\u043A\u0440\u0438\u043F\u0446\u0456\u044F</h2>${transcription(caseName, view, names)}
        <h2>\u041B\u044E\u0434\u0438</h2>${persons}
        <h2>\u041F\u043E\u0434\u0456\u0457</h2>${events}
      </aside>
    </div>`;
  return frame(caseName, `\u0441\u043A\u0430\u043D ${view.scan.name}`, "scans", body, SCAN_SCRIPT);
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
      return scanHref(hit.case, hit.scan.id, hit.id);
  }
}
function searchPage(data) {
  const kinds = ["person", "place", "event", "segment"].map(
    (k) => `<option value="${k}"${data.kind === k ? " selected" : ""}>${KIND_LABELS[k]}</option>`
  ).join("");
  const scope = data.caseName === void 0 ? `<p class="fine">\u0428\u0443\u043A\u0430\u0454\u043C\u043E \u0432 \u0443\u0441\u0456\u0445 \u0441\u043F\u0440\u0430\u0432\u0430\u0445.</p>` : `<p class="fine">\u0428\u0443\u043A\u0430\u0454\u043C\u043E \u0443 \u0441\u043F\u0440\u0430\u0432\u0456 <a href="${esc(`/c/${encodeURIComponent(data.caseName)}/scans`)}">${esc(data.caseName)}</a> \xB7 <a href="${esc(`/search?q=${encodeURIComponent(data.text)}`)}">\u0432 \u0443\u0441\u0456\u0445 \u0441\u043F\u0440\u0430\u0432\u0430\u0445</a></p>`;
  const form = `<form class="g-search" method="get" action="/search">${data.caseName === void 0 ? "" : `<input type="hidden" name="case" value="${esc(data.caseName)}">`}<input type="search" name="q" value="${esc(data.text)}" aria-label="\u0437\u0430\u043F\u0438\u0442" autofocus><select name="kind"><option value="">\u0443\u0441\u0435</option>${kinds}</select><button>\u0437\u043D\u0430\u0439\u0442\u0438</button></form>`;
  let results = "";
  if (data.result !== null) {
    const rebuilt = data.result.rebuilt.length === 0 ? "" : `<p class="fine">\u041F\u043E\u0448\u0443\u043A\u043E\u0432\u0438\u0439 \u0456\u043D\u0434\u0435\u043A\u0441 \u0432\u0456\u0434\u0431\u0443\u0434\u043E\u0432\u0430\u043D\u043E (\u0431\u0430\u043D\u043A\u0430 \u0437\u043C\u0456\u043D\u0438\u043B\u0430\u0441\u044C \u0430\u0431\u043E \u0456\u043D\u0434\u0435\u043A\u0441\u0443 \u043D\u0435 \u0431\u0443\u043B\u043E): ${data.result.rebuilt.map(esc).join(", ")}</p>`;
    const hits = data.result.hits.length === 0 ? `<p class="g-note">\u041D\u0456\u0447\u043E\u0433\u043E \u043D\u0435 \u0437\u043D\u0430\u0439\u0434\u0435\u043D\u043E.</p>` : `<ul class="g-hits">${data.result.hits.map((hit) => {
      const where = hit.kind === "segment" ? "" : ` \xB7 ${link(scanHref(hit.case, hit.scan.id, hit.segment), `\u043D\u0430 \u0441\u043A\u0430\u043D\u0456 ${hit.scan.name}`)}`;
      return `<li><span class="kind">${KIND_LABELS[hit.kind]}</span>${link(hitHref(hit), hit.label)}${where}<span class="case">${esc(hit.case)}</span></li>`;
    }).join("")}</ul>`;
    results = `${rebuilt}${hits}`;
  }
  return shell(
    data.text === "" ? "\u041F\u043E\u0448\u0443\u043A" : `${data.text} \xB7 \u043F\u043E\u0448\u0443\u043A`,
    `${data.caseName === void 0 ? "" : caseHeader(data.caseName, null)}<h1>\u041F\u043E\u0448\u0443\u043A</h1>${scope}${form}${results}<p><a href="/">\u2190 \u0434\u043E \u0441\u043F\u0440\u0430\u0432</a></p>`,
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
    const db2 = openCaseDb(options.catalog.bankPath(caseName));
    try {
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
    rawCount: raw.list().length,
    recorded: recordedErrorRate(db, runId),
    context: {
      caseName,
      filter,
      run: shownRun(runs, run),
      hasScan: (file) => raw.has(file)
    }
  });
}
function act(db, caseName, set, rest, form, at) {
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
  if (id === void 0 || action === void 0 || rest.length !== 2) throw new NotFound();
  const ref = { set, id };
  if (findItem(db, ref, run) === void 0) throw new NotFound();
  const note = form.get("note") ?? void 0;
  switch (action) {
    case "status": {
      const status = form.get("status");
      if (status !== "confirmed" && status !== "unknown") throw new Error("\u043D\u0435\u0432\u0456\u0434\u043E\u043C\u0438\u0439 \u0441\u0442\u0430\u043D");
      setStatus(db, ref, status, note);
      break;
    }
    case "fix": {
      const value = (form.get("value") ?? "").trim();
      if (value !== findItem(db, ref, run)?.currentValue) fixName(db, ref, value, at, note);
      break;
    }
    case "reopen":
      reopen(db, ref);
      break;
    default:
      throw new NotFound();
  }
  return tab;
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
  const key = whole(id);
  if (key === void 0) throw new NotFound();
  switch (section) {
    case "scans": {
      const view = scanView(db, key, {
        version: wholeParam(params.get("layout")),
        segment: wholeParam(params.get("seg"))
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
