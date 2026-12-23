// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  framePixels,
  frameShape,
  rectMillionths
} from "./chunk-QWSU7RHB.mjs";
import {
  selectRows
} from "./chunk-ENQLDBQW.mjs";
import {
  external_exports
} from "./chunk-MPNXLOU2.mjs";

// src/indexing/reading-segments.ts
var MILLION = 1e6;
var ON_LINE = 0.5;
var PROVISIONAL_ORD = 1e6;
var modelSegment = external_exports.object({
  id: external_exports.number(),
  kind: external_exports.string(),
  polygon: external_exports.string().nullable(),
  x0: external_exports.number().nullable(),
  y0: external_exports.number().nullable(),
  x1: external_exports.number().nullable(),
  y1: external_exports.number().nullable(),
  scan: external_exports.string(),
  scan_id: external_exports.number()
});
var toMillionths = (value) => Math.round(value * MILLION);
function area(f) {
  return Math.max(0, f.x1 - f.x0) * Math.max(0, f.y1 - f.y0);
}
function intersection(a, b) {
  return {
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.min(a.x1, b.x1),
    y1: Math.min(a.y1, b.y1)
  };
}
function hull(frames) {
  const [first, ...rest] = frames;
  if (first === void 0) return null;
  return rest.reduce(
    (h, f) => ({
      x0: Math.min(h.x0, f.x0),
      y0: Math.min(h.y0, f.y0),
      x1: Math.max(h.x1, f.x1),
      y1: Math.max(h.y1, f.y1)
    }),
    first
  );
}
function boxText(box) {
  return `${String(box.x)},${String(box.y)} ${String(box.w)}\xD7${String(box.h)}`;
}
function groupsOf(reading) {
  return [
    ...reading.households.map((h) => ({
      id: `household \xAB${h.key}\xBB`,
      kind: "household",
      key: h.key,
      box: h.box,
      line: h.line,
      lines: h.lines,
      continues: h.continues !== void 0
    })),
    ...reading.events.map((e) => ({
      id: `record \xAB${e.key}\xBB`,
      kind: "event",
      key: e.key,
      box: e.box,
      line: e.line,
      lines: e.lines,
      continues: e.continues !== void 0
    }))
  ];
}
var groupId = (group) => group.kind === "household" ? `household \xAB${group.key}\xBB` : `record \xAB${group.key}\xBB`;
function markupPlacer(db, scanId, runId, reading) {
  const scan = selectRows(
    db,
    external_exports.object({ name: external_exports.string(), width: external_exports.number(), height: external_exports.number() }),
    "select name, width, height from scan where id = ?",
    [scanId]
  )[0];
  const run = selectRows(
    db,
    external_exports.object({ started_at: external_exports.string() }),
    "select started_at from run where id = ?",
    [runId]
  )[0];
  if (scan === void 0) throw new Error(`unknown scan ${String(scanId)}`);
  if (run === void 0) throw new Error(`unknown run ${String(runId)}`);
  const pixels = (box) => rectMillionths(box, scan.width, scan.height);
  const lines = /* @__PURE__ */ new Map();
  const segmentLines = /* @__PURE__ */ new Map();
  reading.lines.forEach((line, index) => {
    if (lines.has(line.key)) throw new Error(`duplicate line key \xAB${line.key}\xBB`);
    let shape = null;
    if (line.segment !== void 0) {
      const known = segmentLines.get(line.segment);
      if (known !== void 0) {
        throw new Error(
          `segment ${String(line.segment)} is read twice, as lines \xAB${known}\xBB and \xAB${line.key}\xBB`
        );
      }
      segmentLines.set(line.segment, line.key);
      const row = selectRows(
        db,
        modelSegment,
        `select s.id, s.kind, s.polygon, s.x0, s.y0, s.x1, s.y1, c.name as scan, c.id as scan_id
           from segment s join layout l on l.id = s.layout_id join scan c on c.id = l.scan_id
          where s.id = ?`,
        [line.segment]
      )[0];
      if (row === void 0)
        throw new Error(`line \xAB${line.key}\xBB: no segment ${String(line.segment)}`);
      if (row.scan_id !== scanId) {
        throw new Error(
          `line \xAB${line.key}\xBB: segment ${String(row.id)} is on scan \xAB${row.scan}\xBB, not on \xAB${scan.name}\xBB`
        );
      }
      if (row.kind !== "line") {
        throw new Error(
          `line \xAB${line.key}\xBB: segment ${String(row.id)} is a ${row.kind}, not a line`
        );
      }
      const { polygon, x0, y0, x1, y1 } = row;
      if (polygon === null || x0 === null || y0 === null || x1 === null || y1 === null) {
        throw new Error(`line \xAB${line.key}\xBB: segment ${String(row.id)} has no place on the scan`);
      }
      shape = { polygon, x0, y0, x1, y1 };
    } else if (line.box !== void 0) {
      shape = frameShape(pixels(line.box));
    } else if (line.text === void 0) {
      throw new Error(`line \xAB${line.key}\xBB has neither a segment, nor a box, nor text`);
    }
    lines.set(line.key, {
      key: line.key,
      index,
      shape,
      frame: shape === null ? null : {
        x0: toMillionths(shape.x0),
        y0: toMillionths(shape.y0),
        x1: toMillionths(shape.x1),
        y1: toMillionths(shape.y1)
      },
      text: line.text ?? null,
      group: null,
      id: 0
    });
  });
  const lineOf = (key, who) => {
    const line = lines.get(key);
    if (line === void 0) throw new Error(`${who}: unknown line key \xAB${key}\xBB`);
    return line;
  };
  const groups = groupsOf(reading);
  const records = /* @__PURE__ */ new Map();
  for (const group2 of groups) {
    if (group2.line !== void 0) {
      throw new Error(
        `${group2.id}: in a reading with markup a record names its lines in \`lines\`, not \`line\``
      );
    }
    if (group2.lines === void 0) {
      if (group2.continues) continue;
      throw new Error(
        `${group2.id} has no \`lines\`: in a reading with markup every record names its lines`
      );
    }
    if (records.has(group2.id)) throw new Error(`duplicate ${group2.id}`);
    const frames = group2.box === void 0 ? [] : [pixels(group2.box)];
    let first = Infinity;
    for (const key of group2.lines) {
      const line = lineOf(key, group2.id);
      if (line.group !== null) {
        throw new Error(
          line.group === group2.id ? `${group2.id} names line \xAB${key}\xBB twice` : `line \xAB${key}\xBB is in two records: ${line.group} and ${group2.id}`
        );
      }
      line.group = group2.id;
      first = Math.min(first, line.index);
      if (line.frame !== null) frames.push(line.frame);
    }
    const frame = hull(frames);
    if (frame === null) {
      throw new Error(`${group2.id} has no place on the scan: none of its lines has a contour`);
    }
    records.set(group2.id, { frame, first });
  }
  const version = (selectRows(
    db,
    external_exports.object({ v: external_exports.number() }),
    "select coalesce(max(version), 0) as v from layout where scan_id = ?",
    [scanId]
  )[0]?.v ?? 0) + 1;
  const layoutId = Number(
    db.prepare(
      "insert into layout (scan_id, version, origin, tool, created_at) values (?, ?, 'reading', null, ?)"
    ).run(scanId, version, run.started_at).lastInsertRowid
  );
  const insert = db.prepare(
    `insert into segment (layout_id, kind, parent_id, ord, polygon, x0, y0, x1, y1, text, run_id)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const write = (kind, parent, ord, shape, text) => Number(
    insert.run(
      layoutId,
      kind,
      parent,
      ord,
      shape?.polygon ?? null,
      shape?.x0 ?? null,
      shape?.y0 ?? null,
      shape?.x1 ?? null,
      shape?.y1 ?? null,
      text,
      runId
    ).lastInsertRowid
  );
  const recordIds = /* @__PURE__ */ new Map();
  const top = [
    ...[...records].map(([id, record]) => ({ first: record.first, record: id })),
    ...[...lines.values()].filter((line) => line.group === null).map((line) => ({ first: line.index, record: null }))
  ].toSorted((a, b) => a.first - b.first);
  top.forEach((item, i) => {
    if (item.record === null) {
      const line = [...lines.values()].find((l) => l.index === item.first);
      if (line !== void 0) line.id = write("line", null, i + 1, line.shape, line.text);
      return;
    }
    const record = records.get(item.record);
    if (record === void 0) return;
    const id = write("record", null, i + 1, frameShape(record.frame), null);
    recordIds.set(item.record, id);
    [...lines.values()].filter((line) => line.group === item.record).toSorted((a, b) => a.index - b.index).forEach((line, j) => {
      line.id = write("line", id, j + 1, line.shape, line.text);
    });
  });
  const words = /* @__PURE__ */ new Map();
  const word = (box, own, text, who) => {
    const frame = pixels(box);
    const share = (line) => line.frame === null ? 0 : area(intersection(frame, line.frame)) / area(frame);
    let parent = own !== null && share(own) >= ON_LINE ? own : void 0;
    if (parent === void 0) {
      let best = 0;
      for (const line of lines.values()) {
        const s = share(line);
        if (s > best) {
          best = s;
          parent = line;
        }
      }
      if (best < ON_LINE) parent = void 0;
    }
    if (parent?.frame === void 0 || parent.frame === null) {
      throw new Error(
        `${who}: box ${boxText(box)} does not lie on a line of the reading (at least half of it): add its line to \`lines\``
      );
    }
    const cut = intersection(frame, parent.frame);
    const key = JSON.stringify([parent.id, cut.x0, cut.y0, cut.x1, cut.y1]);
    const known = words.get(key);
    if (known !== void 0) return known.id;
    const id = write(
      "word",
      parent.id,
      PROVISIONAL_ORD + words.size,
      frameShape(cut),
      text ?? null
    );
    words.set(key, { id, parent: parent.id, frame: cut });
    return id;
  };
  const memberLines = /* @__PURE__ */ new Map();
  const nameWords = /* @__PURE__ */ new Map();
  const placeSegments = /* @__PURE__ */ new Map();
  const placeLines = /* @__PURE__ */ new Map();
  const group = (placed) => {
    const id = groupId(placed);
    const record = recordIds.get(id) ?? null;
    const own = placed.lines ?? [];
    const groupMembers = /* @__PURE__ */ new Map();
    return {
      member(member) {
        const who = `person \xAB${member.key}\xBB`;
        if (member.box !== void 0) {
          throw new Error(
            `${who}: in a reading with markup a person is on its \`line\`, not in a \`box\`; a line the model missed goes into \`lines\` with a box`
          );
        }
        const [only, ...more] = own;
        const lineKey = member.line ?? (only !== void 0 && more.length === 0 ? only : void 0);
        if (lineKey === void 0) {
          throw new Error(
            `${who} has no \`line\`, and ${id} has ${own.length === 0 ? "no lines" : "several lines"}: name the line of the person`
          );
        }
        const line = lineOf(lineKey, who);
        memberLines.set(member.key, line);
        groupMembers.set(member.key, line);
        return {
          person: () => line.id,
          attribute: (box) => box === void 0 ? line.id : word(box, line, void 0, who),
          namePart(kind, box) {
            if (box === void 0) return line.id;
            const wordId = word(box, line, member[kind], who);
            nameWords.set(`${member.key}:${kind}`, wordId);
            return wordId;
          }
        };
      },
      event: () => record,
      eventAttribute: (box) => box === void 0 ? record : word(box, null, void 0, id),
      tie(tie) {
        const who = `tie of \xAB${tie.person}\xBB and \xAB${tie.other}\xBB`;
        const line = (tie.line === void 0 ? void 0 : lineOf(tie.line, who)) ?? groupMembers.get(tie.person) ?? groupMembers.get(tie.other);
        if (tie.box !== void 0) return word(tie.box, line ?? null, void 0, who);
        return line?.id ?? record;
      }
    };
  };
  return {
    scanAttribute: (box) => box === void 0 ? null : word(box, null, void 0, "attribute of the scan"),
    line: () => {
    },
    place(place) {
      const who = `place \xAB${place.key}\xBB`;
      const line = place.line === void 0 ? null : lineOf(place.line, who);
      const id = place.box === void 0 ? line?.id ?? null : word(place.box, line, place.name, who);
      placeSegments.set(place.key, id);
      placeLines.set(place.key, line);
      return id;
    },
    group,
    doubt(doubt) {
      const who = `doubt about the ${doubt.element}${doubt.person === void 0 ? "" : ` of \xAB${doubt.person}\xBB`}`;
      const personLine = doubt.person === void 0 ? void 0 : memberLines.get(doubt.person);
      const placeLine = doubt.place === void 0 ? void 0 : placeLines.get(doubt.place);
      if (doubt.box !== void 0) {
        return word(doubt.box, personLine ?? placeLine ?? null, doubt.read, who);
      }
      if (doubt.person !== void 0 && doubt.element !== "place") {
        return nameWords.get(`${doubt.person}:${doubt.element}`) ?? personLine?.id ?? null;
      }
      if (doubt.place !== void 0) return placeSegments.get(doubt.place) ?? null;
      return personLine?.id ?? null;
    },
    finish() {
      const setOrd = db.prepare("update segment set ord = ? where id = ?");
      const byParent = /* @__PURE__ */ new Map();
      for (const w of words.values())
        byParent.set(w.parent, [...byParent.get(w.parent) ?? [], w]);
      for (const siblings of byParent.values()) {
        siblings.toSorted((a, b) => a.frame.x0 - b.frame.x0 || a.frame.y0 - b.frame.y0 || a.id - b.id).forEach((w, i) => setOrd.run(i + 1, w.id));
      }
    }
  };
}
function modelLines(db, scan) {
  const known = selectRows(
    db,
    external_exports.object({ id: external_exports.number(), width: external_exports.number(), height: external_exports.number() }),
    "select id, width, height from scan where name = ?",
    [scan]
  )[0];
  if (known === void 0) throw new Error(`unknown scan \xAB${scan}\xBB`);
  return selectRows(
    db,
    external_exports.object({
      id: external_exports.number(),
      ord: external_exports.number(),
      x0: external_exports.number(),
      y0: external_exports.number(),
      x1: external_exports.number(),
      y1: external_exports.number()
    }),
    // The segmenter gives lines without a parent, so `ord` is the reading order of the page.
    `select s.id, s.ord, s.x0, s.y0, s.x1, s.y1 from segment s
      where s.kind = 'line' and s.polygon is not null and s.layout_id =
            (select id from layout where scan_id = ? and origin = 'model' order by version desc limit 1)
      order by s.ord, s.id`,
    [known.id]
  ).map((row) => ({
    id: row.id,
    ord: row.ord,
    ...framePixels(row, known.width, known.height)
  }));
}

export {
  markupPlacer,
  modelLines
};
