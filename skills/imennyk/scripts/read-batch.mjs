// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  caseHints,
  compactIntoRun,
  loadBase,
  surnamesOf
} from "./chunk-7VE4YXX2.mjs";
import "./chunk-LA2WJQU7.mjs";
import "./chunk-2ESISUFS.mjs";
import {
  caseSnapshotStore
} from "./chunk-YVG7N32F.mjs";
import {
  listScans,
  loadSharp,
  runtimeDir,
  scanFile
} from "./chunk-VZFUOYVF.mjs";
import {
  modelLines
} from "./chunk-KJQVJ3YW.mjs";
import "./chunk-QWSU7RHB.mjs";
import {
  openCaseDb,
  selectRows
} from "./chunk-MO7PCADM.mjs";
import {
  external_exports,
  folderRawStore,
  localCase,
  localWorkspace,
  processPlace
} from "./chunk-DPMAV2L7.mjs";

// src/read/batch-cli.ts
import { existsSync as existsSync2, readFileSync as readFileSync2 } from "node:fs";
import { join as join2 } from "node:path";

// src/read/batch-command.ts
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
  writeSync
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

// src/read/confession-batch.ts
var EFFORTS = ["low", "medium", "high", "xhigh", "max"];
var DEFAULT_BATCH_MODEL = "claude-opus-5-5";
var DEFAULT_BATCH_EFFORT = "medium";
var DEFAULT_MAX_TOKENS = 32e3;
var MAX_EDGE = 2576;
var MAX_PIXELS = 36e5;
var RULER = 90;
var IDS = 120;
var COLUMN_PAD_LEFT = 200;
var COLUMN_PAD_RIGHT = 80;
var CROP_OVERLAP = 150;
function clamp(value, low, high) {
  return Math.min(high, Math.max(low, value));
}
function pageBounds(width, pages) {
  if (pages !== void 0 && Object.keys(pages).length > 0) {
    return Object.entries(pages).map(([name, [x0, x1]]) => {
      if (!(x0 >= 0 && x1 <= width && x1 > x0)) {
        throw new Error(`page ${name}: x ${String(x0)}\u2013${String(x1)} is not inside the scan`);
      }
      return { name, x0, x1 };
    });
  }
  return [
    { name: "L", x0: Math.round(width * 0.05), x1: Math.round(width * 0.5) },
    { name: "R", x0: Math.round(width * 0.5), x1: Math.round(width * 0.97) }
  ];
}
function cropOf(base, lines) {
  const shown = lines.filter((line) => {
    const centre = line.y + line.h / 2;
    return centre >= base.y && centre < base.y + base.h && line.x < base.x + base.w && line.x + line.w > base.x;
  }).map((line) => ({
    id: line.id,
    x0: line.x,
    x1: line.x + line.w,
    y0: line.y,
    y1: line.y + line.h
  }));
  return {
    ...base,
    outW: Math.max(1, Math.round(base.w * base.scale)),
    outH: Math.max(1, Math.round(base.h * base.scale)),
    lines: base.kind === "column" ? shown : []
  };
}
function cropPlan(scan, options) {
  const { width, height } = scan;
  if (width < 10 || height < 10) throw new Error("the scan is too small to cut");
  const top = Math.round(height * 0.05);
  const bottom = Math.round(height * 0.98);
  const span = Math.max(1, bottom - top);
  const crops = [];
  const pages = pageBounds(width, options.pages);
  for (const page of pages) {
    const overlap = Math.round(span / 3 * 0.15);
    const step = Math.max(1, Math.round((span - overlap) / 3));
    const band = Math.min(span, step + overlap);
    const pageW = page.x1 - page.x0;
    const stripScale = Math.min(
      options.stripZoom,
      (MAX_EDGE - RULER) / pageW,
      MAX_EDGE / band,
      Math.sqrt(MAX_PIXELS / (pageW * band))
    );
    for (let i = 0; i < 3; i += 1) {
      const y = clamp(top + i * step, 0, height - 1);
      crops.push(
        cropOf(
          {
            name: `${page.name}${String(i + 1)}`,
            kind: "strip",
            page: page.name,
            x: page.x0,
            y,
            w: pageW,
            h: clamp(band, 1, height - y),
            scale: stripScale,
            left: RULER,
            right: 0
          },
          options.lines
        )
      );
    }
  }
  for (const page of pages) {
    const col = options.cols?.[page.name];
    const x0 = clamp(
      (col?.[0] ?? page.x0) - (col === void 0 ? 0 : COLUMN_PAD_LEFT),
      0,
      width - 1
    );
    const x1 = clamp(
      (col?.[1] ?? page.x1) + (col === void 0 ? 0 : COLUMN_PAD_RIGHT),
      x0 + 1,
      width
    );
    const w = x1 - x0;
    const scale = Math.min(options.columnZoom, (MAX_EDGE - RULER - IDS) / w);
    const outWidth = Math.round(w * scale) + RULER + IDS;
    const maxOut = Math.min(MAX_EDGE, Math.floor(MAX_PIXELS / outWidth));
    const chunk = Math.max(CROP_OVERLAP * 2, Math.floor(maxOut / scale));
    const h = Math.min(chunk, span);
    const count = h >= span ? 1 : Math.ceil((span - CROP_OVERLAP) / (chunk - CROP_OVERLAP));
    const step = count === 1 ? 0 : (span - h) / (count - 1);
    for (let index = 0; index < count; index += 1) {
      crops.push(
        cropOf(
          {
            name: `${page.name}-${String(index + 1)}`,
            kind: "column",
            page: page.name,
            x: x0,
            y: top + Math.round(index * step),
            w,
            h,
            scale,
            left: RULER,
            right: IDS
          },
          options.lines
        )
      );
    }
  }
  return crops;
}
function escapeXml(text) {
  return text.replace(/[<>&"]/gu, (c) => `&#${String(c.charCodeAt(0))};`);
}
function overlaySvg(crop) {
  const width = crop.outW + crop.left + crop.right;
  const height = crop.outH;
  const font = `font-family="DejaVu Sans, sans-serif" font-size="22"`;
  const parts = [];
  for (let tick = Math.ceil(crop.y / 50) * 50; tick < crop.y + crop.h; tick += 50) {
    const y = Math.round((tick - crop.y) * crop.scale);
    const long = tick % 100 === 0;
    parts.push(
      `<line x1="${String(crop.left - (long ? 30 : 15))}" y1="${String(y)}" x2="${String(crop.left)}" y2="${String(y)}" stroke="red" stroke-width="3"/>`
    );
    if (long && y > 12) {
      parts.push(`<text x="2" y="${String(y + 8)}" ${font} fill="red">${String(tick)}</text>`);
    }
  }
  for (const line of crop.lines) {
    const centre = (line.y0 + line.y1) / 2;
    const y = Math.round((centre - crop.y) * crop.scale);
    const x = crop.left + crop.outW;
    parts.push(
      `<line x1="${String(x)}" y1="${String(y)}" x2="${String(x + 10)}" y2="${String(y)}" stroke="blue" stroke-width="2"/>`,
      `<text x="${String(x + 12)}" y="${String(y + 8)}" ${font} fill="blue">${escapeXml(`#${String(line.id)}`)}</text>`
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}">${parts.join("")}</svg>`;
}
function customIdOf(scan) {
  if (/^[A-Za-z0-9-]{1,60}$/u.test(scan)) return `s_${scan}`;
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(scan)) {
    hash ^= BigInt(byte);
    hash = hash * 0x100000001b3n & 0xffffffffffffffffn;
  }
  return `h_${hash.toString(16).padStart(16, "0")}`;
}
var CONFESSION_BATCH_PREFACE = `\u0422\u0438 \u0447\u0438\u0442\u0430\u0454\u0448 \u043E\u0434\u0438\u043D \u0441\u043A\u0430\u043D \u0441\u043F\u043E\u0432\u0456\u0434\u043D\u043E\u0457 \u0432\u0456\u0434\u043E\u043C\u043E\u0441\u0442\u0456 (\u0440\u043E\u0437\u0432\u043E\u0440\u043E\u0442 \u043A\u043D\u0438\u0433\u0438) \u0456 \u043F\u043E\u0432\u0435\u0440\u0442\u0430\u0454\u0448 \u043B\u0438\u0448\u0435 \u0444\u0430\u0439\u043B \u043A\u043E\u043C\u043F\u0430\u043A\u0442\u043D\u043E\u0457 \u043D\u043E\u0442\u0430\u0446\u0456\u0457 \u0446\u044C\u043E\u0433\u043E \u0441\u043A\u0430\u043D\u0430: \u0431\u0435\u0437 \u043F\u043E\u044F\u0441\u043D\u0435\u043D\u044C, \u0431\u0435\u0437 markdown \u0456 \u0431\u0435\u0437 \u043E\u0433\u043E\u0440\u043E\u0436 \`\`\`.

\u0406\u043D\u0441\u0442\u0440\u0443\u043C\u0435\u043D\u0442\u0456\u0432 \u0443 \u0442\u0435\u0431\u0435 \u043D\u0435\u043C\u0430\u0454: \u0443\u0441\u0435 \u043F\u043E\u0442\u0440\u0456\u0431\u043D\u0435 \u2014 \u0443 \u0446\u044C\u043E\u043C\u0443 \u0437\u0430\u043F\u0438\u0442\u0456. \u041A\u043E\u043C\u0430\u043D\u0434\u0438 \u0437 \u0440\u0435\u0446\u0435\u043F\u0442\u0430 \u043D\u0438\u0436\u0447\u0435 (crops.mjs, surn.mjs, indexing.mjs, markup.mjs) \u043D\u0435 \u0434\u043B\u044F \u0442\u0435\u0431\u0435: \u0437\u0430\u043C\u0456\u0441\u0442\u044C \u0441\u043C\u0443\u0433 \u0456 \u0432\u0438\u0440\u0456\u0437\u043E\u043A \u2014 \u0437\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F \u0437\u0430\u043F\u0438\u0442\u0443, \u0437\u0430\u043C\u0456\u0441\u0442\u044C \u0441\u043B\u043E\u0432\u043D\u0438\u043A\u0456\u0432 \u043F\u0430\u0440\u0430\u0444\u0456\u0457 \u2014 \u0441\u043F\u0438\u0441\u043A\u0438 \u0432 \u043A\u0456\u043D\u0446\u0456.

\u0417\u043E\u0431\u0440\u0430\u0436\u0435\u043D\u043D\u044F \u0437\u0430\u043F\u0438\u0442\u0443:
- \u0421\u043C\u0443\u0433\u0438 L1\u2013L3 \u0456 R1\u2013R3 \u2014 \u0443\u0441\u044F \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0430 \u0437\u0432\u0435\u0440\u0445\u0443 \u0432\u043D\u0438\u0437, \u0437\u043C\u0435\u043D\u0448\u0435\u043D\u043E. \u0427\u0435\u0440\u0432\u043E\u043D\u0430 \u043B\u0456\u043D\u0456\u0439\u043A\u0430 \u043D\u0430 \u043B\u0456\u0432\u043E\u043C\u0443 \u043F\u043E\u043B\u0456 \u2014 y \u0443 \u043F\u0456\u043A\u0441\u0435\u043B\u044F\u0445 \u0446\u0456\u043B\u043E\u0433\u043E \u0441\u043A\u0430\u043D\u0430 (\u0440\u0438\u0441\u043A\u0430 \u043A\u043E\u0436\u043D\u0456 50, \u0447\u0438\u0441\u043B\u043E \u043A\u043E\u0436\u043D\u0456 100). \u0417\u0456 \u0441\u043C\u0443\u0433 \u0431\u0435\u0440\u0438 \u0431\u0443\u0434\u043E\u0432\u0443 \u0442\u0430\u0431\u043B\u0438\u0446\u0456: \u0440\u043E\u0437\u0434\u0456\u043B\u0438, \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043A\u0438 \u0441\u0456\u043B, \u043D\u043E\u043C\u0435\u0440\u0438 \u0434\u0432\u043E\u0440\u0456\u0432, \u043B\u0456\u0447\u0438\u043B\u044C\u043D\u0438\u043A\u0438 \u0447\u043E\u043B\u043E\u0432\u0456\u043A\u0456\u0432 \u0456 \u0436\u0456\u043D\u043E\u043A, \u0432\u0456\u043A, \u043F\u043E\u0437\u043D\u0430\u0447\u043A\u0438.
- \u0412\u0438\u0440\u0456\u0437\u043A\u0438 \u043A\u043E\u043B\u043E\u043D\u043A\u0438 \u0456\u043C\u0435\u043D L-1, L-2 \u2026 \u0456 R-1 \u2026 \u2014 \u0437\u0431\u0456\u043B\u044C\u0448\u0435\u043D\u043E, \u0437 \u0442\u0456\u0454\u044E \u0441\u0430\u043C\u043E\u044E \u043B\u0456\u043D\u0456\u0439\u043A\u043E\u044E. \u0421\u0438\u043D\u0454 \u0447\u0438\u0441\u043B\u043E \u043D\u0430 \u043F\u0440\u0430\u0432\u043E\u043C\u0443 \u043F\u043E\u043B\u0456 \u2014 id \u0440\u044F\u0434\u043A\u0430 \u0440\u043E\u0437\u043C\u0456\u0442\u043A\u0438 \u043C\u043E\u0434\u0435\u043B\u0456 \u043D\u0430 \u0446\u0456\u0439 \u0432\u0438\u0441\u043E\u0442\u0456 (\u0440\u044F\u0434\u043A\u0438 \u043F\u0435\u0440\u0435\u043B\u0456\u0447\u0435\u043D\u043E \u0439 \u0443 \u0442\u0435\u043A\u0441\u0442\u0456 \u043F\u0435\u0440\u0435\u0434 \u0432\u0438\u0440\u0456\u0437\u043A\u043E\u044E). \u0406\u043C\u0435\u043D\u0430, \u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456, \u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0430 \u0439 \u0444\u043E\u0440\u043C\u0443\u043B\u0438 \u0441\u043F\u043E\u0440\u0456\u0434\u043D\u0435\u043D\u043E\u0441\u0442\u0456 \u0447\u0438\u0442\u0430\u0439 \u0456\u0437 \u0432\u0438\u0440\u0456\u0437\u043E\u043A, \u0430 \u043D\u0435 \u0437\u0456 \u0441\u043C\u0443\u0433.

\u0424\u0430\u0439\u043B:
- \u041F\u0435\u0440\u0448\u0456 \u0440\u044F\u0434\u043A\u0438 \u2014 \`scan <\u0456\u043C'\u044F \u0441\u043A\u0430\u043D\u0430>\` \u0456 \`year <\u0440\u0456\u043A>\`, \u044F\u043A \u0434\u0430\u043D\u043E \u0432 \u0437\u0430\u043F\u0438\u0442\u0456, \u0434\u0430\u043B\u0456 \`cols L x0 x1\` \u0456 \`cols R x0 x1\` \u2014 \u0442\u043E\u0447\u043D\u043E \u0442\u0456 \u0447\u0438\u0441\u043B\u0430, \u0449\u043E \u0434\u0430\u043D\u043E \u0432 \u0437\u0430\u043F\u0438\u0442\u0456 (\u044F\u043A\u0449\u043E \u0457\u0445 \u043D\u0435 \u0434\u0430\u043D\u043E, \u0432\u0438\u0437\u043D\u0430\u0447 \u043C\u0435\u0436\u0456 \u043A\u043E\u043B\u043E\u043D\u043A\u0438 \u0456\u043C\u0435\u043D \u0437\u0430 \u0441\u043C\u0443\u0433\u0430\u043C\u0438).
- \u0421\u043A\u0430\u043D \u0447\u0438\u0442\u0430\u0454\u0442\u044C\u0441\u044F \u043E\u043A\u0440\u0435\u043C\u043E \u0432\u0456\u0434 \u0441\u0443\u0441\u0456\u0434\u043D\u0456\u0445. \u0422\u0435, \u0449\u043E \u0442\u044F\u0433\u043D\u0435\u0442\u044C\u0441\u044F \u0437 \u043F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u044C\u043E\u0433\u043E \u0441\u043A\u0430\u043D\u0430, \u043F\u0438\u0448\u0438 \u0437\u043D\u0430\u043A\u043E\u043C \`-\`: \`place -\` \u0456 \`section -\` \u043F\u0435\u0440\u0435\u0434 \u043F\u0435\u0440\u0448\u0438\u043C \u0434\u0432\u043E\u0440\u043E\u043C, \u043A\u043E\u043B\u0438 \u043D\u0430 \u0446\u044C\u043E\u043C\u0443 \u0441\u043A\u0430\u043D\u0456 \u043F\u0435\u0440\u0435\u0434 \u043D\u0438\u043C \u043D\u0435\u043C\u0430\u0454 \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043A\u0430 \u0441\u0435\u043B\u0430 \u0447\u0438 \u0440\u043E\u0437\u0434\u0456\u043B\u0443; \`cont -\` (\u0430\u0431\u043E \`cont - spouse\`, \u043A\u043E\u043B\u0438 \u0434\u0440\u0443\u0436\u0438\u043D\u0430 \u0433\u043E\u043B\u043E\u0432\u0438 \u0432\u0436\u0435 \u0437\u0430\u043F\u0438\u0441\u0430\u043D\u0430 \u043D\u0430 \u043F\u043E\u043F\u0435\u0440\u0435\u0434\u043D\u044C\u043E\u043C\u0443 \u0441\u043A\u0430\u043D\u0456) \u0437\u0430\u043C\u0456\u0441\u0442\u044C \`cont <\u0441\u043A\u0430\u043D> <\u0434\u0432\u0456\u0440>\`, \u043A\u043E\u043B\u0438 \u043F\u0435\u0440\u0448\u0456 \u0440\u044F\u0434\u043A\u0438 \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0438 \u2014 \u0447\u043B\u0435\u043D\u0438 \u0434\u0432\u043E\u0440\u0443 \u0431\u0435\u0437 \u0433\u043E\u043B\u043E\u0432\u0438.
- \u041B\u0456\u0447\u0438\u043B\u044C\u043D\u0438\u043A\u0438: \u043F\u0435\u0440\u0448\u043E\u043C\u0443 \u0447\u043E\u043B\u043E\u0432\u0456\u043A\u043E\u0432\u0456 \u0439 \u043F\u0435\u0440\u0448\u0456\u0439 \u0436\u0456\u043D\u0446\u0456 \u043A\u043E\u0436\u043D\u043E\u0457 \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0438 \u0441\u0442\u0430\u0432 \u043D\u043E\u043C\u0435\u0440 \u044F\u0432\u043D\u043E (\u043F\u043E\u043B\u0435 serial), \u0434\u0430\u043B\u0456 \u043F\u043E\u043B\u0435 \u043F\u043E\u0440\u043E\u0436\u043D\u0454; \u0432 \u043A\u0456\u043D\u0446\u0456 \u043A\u043E\u0436\u043D\u043E\u0457 \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0438 \u2014 \`printed <\u0447> <\u0436>\` \u0437 \u043E\u0441\u0442\u0430\u043D\u043D\u0456\u043C\u0438 \u043D\u043E\u043C\u0435\u0440\u0430\u043C\u0438 \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0438. \u041D\u043E\u043C\u0435\u0440 \u043F\u0440\u043E\u043F\u0443\u0449\u0435\u043D\u043E \u0447\u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0435\u043D\u043E \u043F\u0438\u0441\u0430\u0440\u0435\u043C \u2014 \u043D\u043E\u043C\u0435\u0440 \u0442\u0456\u0454\u0457 \u043E\u0441\u043E\u0431\u0438 \u044F\u0432\u043D\u043E \u0456 \u043D\u043E\u0442\u0430\u0442\u043A\u0430.
- \`y\` \u0440\u044F\u0434\u043A\u0430 \u043E\u0441\u043E\u0431\u0438 \u2014 \u0437 \u043B\u0456\u043D\u0456\u0439\u043A\u0438, \u043D\u0430 \u0432\u0438\u0441\u043E\u0442\u0456 \u0440\u044F\u0434\u043A\u0430. \u041A\u043E\u043B\u0438 \u043D\u0430 \u0446\u0456\u0439 \u0432\u0438\u0441\u043E\u0442\u0456 \u0454 \u0440\u044F\u0434\u043E\u043A \u043C\u043E\u0434\u0435\u043B\u0456 (\u0441\u0438\u043D\u0454 \u0447\u0438\u0441\u043B\u043E), \u0434\u043E\u043F\u0438\u0448\u0438 \u0439\u043E\u0433\u043E id: \`1203#5123;H;m;\u2026\`. \u0420\u044F\u0434\u043E\u043A \u043C\u043E\u0434\u0435\u043B\u0456 \u043D\u0435 \u043D\u0430 \u0442\u0456\u0439 \u0432\u0438\u0441\u043E\u0442\u0456 \u2014 \u043D\u0435 \u043F\u0438\u0448\u0438 \`#\`.
- \u041F\u0456\u0441\u043B\u044F \u043A\u043E\u0436\u043D\u043E\u0457 \u043E\u0441\u043E\u0431\u0438 \u2014 \u0440\u044F\u0434\u043E\u043A \`= <\u0442\u0435\u043A\u0441\u0442 \u043A\u043E\u043B\u043E\u043D\u043A\u0438 \u0456\u043C\u0435\u043D \u0446\u044C\u043E\u0433\u043E \u0440\u044F\u0434\u043A\u0430 \u043B\u0456\u0442\u0435\u0440\u0430 \u0432 \u043B\u0456\u0442\u0435\u0440\u0443>\`: \u0444\u043E\u0440\u043C\u0443\u043B\u0430 \u0441\u043F\u043E\u0440\u0456\u0434\u043D\u0435\u043D\u043E\u0441\u0442\u0456, \u0456\u043C'\u044F, \u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456, \u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435, \u0441\u043A\u043E\u0440\u043E\u0447\u0435\u043D\u043D\u044F \u0439 \u0437\u043D\u0430\u043A\u0438 \u043F\u043E\u0432\u0442\u043E\u0440\u0443, \u044F\u043A \u043D\u0430\u043F\u0438\u0441\u0430\u043D\u043E; \u0431\u0435\u0437 \u043B\u0456\u0447\u0438\u043B\u044C\u043D\u0438\u043A\u0456\u0432, \u0432\u0456\u043A\u0443 \u0439 \u043F\u043E\u0437\u043D\u0430\u0447\u043E\u043A. \u041D\u0435\u0440\u043E\u0437\u0456\u0431\u0440\u0430\u043D\u0435 \u0441\u043B\u043E\u0432\u043E \u0432 \u0442\u0435\u043A\u0441\u0442\u0456 \u2014 \`\u2026\`.
- \u0417\u0430\u0433\u043E\u043B\u043E\u0432\u043A\u0438 \u0441\u0456\u043B \u0456 \u0440\u043E\u0437\u0434\u0456\u043B\u0456\u0432, \u043F\u0456\u0434\u0441\u0443\u043C\u043A\u0438, \u043F\u0456\u0434\u043F\u0438\u0441\u0438, \u043F\u0440\u0438\u043C\u0456\u0442\u043A\u0438 \u043D\u0430 \u043F\u043E\u043B\u044F\u0445 \u2014 \`line <y> <\u0442\u0435\u043A\u0441\u0442 \u044F\u043A \u043D\u0430\u043F\u0438\u0441\u0430\u043D\u043E>\` (\`line <y>@<x0>-<x1> \u2026\` \u0434\u043B\u044F \u0442\u0435\u043A\u0441\u0442\u0443 \u043F\u043E\u0437\u0430 \u043A\u043E\u043B\u043E\u043D\u043A\u043E\u044E \u0456\u043C\u0435\u043D, \`line #<id> \u2026\` \u0434\u043B\u044F \u0440\u044F\u0434\u043A\u0430 \u043C\u043E\u0434\u0435\u043B\u0456).
- \u0421\u0442\u043E\u0440\u0456\u043D\u043A\u0430 \u0431\u0435\u0437 \u0441\u043F\u0438\u0441\u043A\u0443 (\u0442\u0438\u0442\u0443\u043B, \u0437\u0430\u0441\u0432\u0456\u0434\u0447\u0435\u043D\u043D\u044F, \u043F\u043E\u0440\u043E\u0436\u043D\u044F) \u2014 \u043B\u0438\u0448\u0435 \`scan\`, \`year\` \u0456 \`snote\` \u0437 \u0457\u0457 \u0437\u043C\u0456\u0441\u0442\u043E\u043C: \u0442\u0438\u0442\u0443\u043B \u0434\u043E\u0441\u043B\u0456\u0432\u043D\u043E, \u043F\u0456\u0434\u0441\u0443\u043C\u043E\u043A \u2014 \u0443\u0441\u0456 \u0447\u0438\u0441\u043B\u0430 \u0442\u0430\u0431\u043B\u0438\u0446\u0456 \u0439 \u043F\u0456\u0434\u043F\u0438\u0441\u0438, \u043F\u043E\u0440\u043E\u0436\u043D\u044F \u2014 \xAB\u043F\u043E\u0440\u043E\u0436\u043D\u044F\xBB.
- \u0421\u0443\u043C\u043D\u0456\u0432 \`!\` \u0456\u0434\u0435 \u043B\u0438\u0448\u0435 \u043E\u0434\u0440\u0430\u0437\u0443 \u043F\u0456\u0441\u043B\u044F \u0440\u044F\u0434\u043A\u0430 \u043E\u0441\u043E\u0431\u0438 (\u0456 \u043F\u0456\u0441\u043B\u044F \u0457\u0457 \`=\`) \u0456 \u043B\u0438\u0448\u0435 \u043F\u0440\u043E \u0441\u043B\u043E\u0432\u043E, \u0449\u043E \u0441\u0442\u043E\u0457\u0442\u044C \u0443 \u043F\u043E\u043B\u0456 \u0446\u0456\u0454\u0457 \u043E\u0441\u043E\u0431\u0438: \u0456\u043C'\u044F, \u043F\u043E \u0431\u0430\u0442\u044C\u043A\u043E\u0432\u0456 \u0447\u0438 \u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435. \u041F\u043E\u0440\u043E\u0436\u043D\u044C\u043E\u0433\u043E \u043F\u043E\u043B\u044F \u0441\u0443\u043C\u043D\u0456\u0432 \u043D\u0435 \u0441\u0442\u043E\u0441\u0443\u0454\u0442\u044C\u0441\u044F: \u0441\u043B\u043E\u0432\u043E, \u044F\u043A\u043E\u0433\u043E \u043D\u0435 \u0440\u043E\u0437\u0456\u0431\u0440\u0430\u043D\u043E \u0437\u043E\u0432\u0441\u0456\u043C, \u2014 \u043F\u043E\u0440\u043E\u0436\u043D\u0454 \u043F\u043E\u043B\u0435, \u0430 \u0432\u0438\u0434\u0438\u043C\u0456 \u043B\u0456\u0442\u0435\u0440\u0438 \u2014 \u0443 \u043D\u043E\u0442\u0430\u0442\u0446\u0456 \u043E\u0441\u043E\u0431\u0438. \u0421\u0443\u043C\u043D\u0456\u0432\u0443 \u043F\u0440\u043E \u043D\u0430\u0437\u0432\u0443 \u0441\u0435\u043B\u0430 \u0447\u0438 \u0437\u0430\u0433\u043E\u043B\u043E\u0432\u043E\u043A \u043D\u0435\u043C\u0430\u0454: \u043D\u0430\u0437\u0432\u0443 \u043F\u0438\u0448\u0438, \u044F\u043A \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u0432.
- \u0422\u0435\u043A\u0441\u0442 \`=\` \u0456 \u043F\u043E\u043B\u044F \u043E\u0441\u043E\u0431\u0438 \u2014 \u043E\u0434\u043D\u0435 \u043F\u0440\u043E\u0447\u0438\u0442\u0430\u043D\u043D\u044F: \u044F\u043A\u0449\u043E \u0432 \u043F\u043E\u043B\u0456 \u0454 \u0441\u043B\u043E\u0432\u043E, \u0443 \u0442\u0435\u043A\u0441\u0442\u0456 \u043D\u0430 \u0439\u043E\u0433\u043E \u043C\u0456\u0441\u0446\u0456 \u0442\u0435 \u0441\u0430\u043C\u0435 \u0441\u043B\u043E\u0432\u043E, \u044F\u043A \u043D\u0430\u043F\u0438\u0441\u0430\u043D\u043E (\u0441\u043A\u043E\u0440\u043E\u0447\u0435\u043D\u0435 \u2014 \u0441\u043A\u043E\u0440\u043E\u0447\u0435\u043D\u0438\u043C), \u0430 \u043D\u0435 \`\u2026\`; \`\u2026\` \u2014 \u043B\u0438\u0448\u0435 \u0442\u0430\u043C, \u0434\u0435 \u0439 \u043F\u043E\u043B\u0435 \u043F\u043E\u0440\u043E\u0436\u043D\u0454.
- \u041E\u0434\u043D\u0430\u043A\u043E\u0432\u0435 \u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0435 \u0432 \u0441\u0443\u0441\u0456\u0434\u043D\u0456\u0445 \u0434\u0432\u043E\u0440\u0430\u0445 (\u0431\u0430\u0442\u044C\u043A\u043E, \u0441\u0438\u043D\u0438, \u0431\u0440\u0430\u0442\u0438) \u043F\u0438\u0448\u0438 \u043E\u0434\u043D\u0430\u043A\u043E\u0432\u043E, \u044F\u043A\u0449\u043E \u043B\u0456\u0442\u0435\u0440\u0438 \u0446\u0435 \u0434\u043E\u0437\u0432\u043E\u043B\u044F\u044E\u0442\u044C; \u0456\u043D\u0430\u043A\u0448\u0435 \u2014 \u0441\u0443\u043C\u043D\u0456\u0432 \u0456\u0437 \u0434\u0440\u0443\u0433\u0438\u043C \u043D\u0430\u043F\u0438\u0441\u0430\u043D\u043D\u044F\u043C.
- \u041D\u0456\u0447\u043E\u0433\u043E \u043D\u0435 \u0434\u043E\u043C\u0438\u0441\u043B\u044E\u0439: \u0447\u043E\u0433\u043E \u043D\u0435 \u0432\u0438\u0434\u043D\u043E, \u0442\u043E\u0433\u043E \u0432 \u0444\u0430\u0439\u043B\u0456 \u043D\u0435\u043C\u0430\u0454.`;
function batchInstructions(input) {
  const parts = [CONFESSION_BATCH_PREFACE, `# \u0420\u0435\u0446\u0435\u043F\u0442 \u0444\u043E\u0440\u043C\u0438

${input.recipe.trim()}`];
  if (input.notes !== void 0 && input.notes.trim() !== "") {
    parts.push(`# \u041F\u0440\u0430\u0432\u0438\u043B\u0430 \u0446\u0456\u0454\u0457 \u0441\u043F\u0440\u0430\u0432\u0438

${input.notes.trim()}`);
  }
  const { surnames, lists } = input.dictionaries;
  parts.push(
    surnames.length === 0 ? "# \u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0430 \u0441\u043F\u0440\u0430\u0432\u0438\n\n\u0421\u043B\u043E\u0432\u043D\u0438\u043A \u043F\u0440\u0456\u0437\u0432\u0438\u0449 \u0449\u0435 \u043F\u043E\u0440\u043E\u0436\u043D\u0456\u0439." : `# \u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0430 \u0441\u043F\u0440\u0430\u0432\u0438

\u041F\u0440\u0456\u0437\u0432\u0438\u0449\u0430, \u0443\u0436\u0435 \u0432\u0456\u0434\u043E\u043C\u0456 \u0432 \u0441\u043F\u0440\u0430\u0432\u0456 \u0439 \u043C\u0456\u0441\u0446\u0435\u0432\u043E\u0441\u0442\u0456. \u041D\u0430\u043F\u0438\u0441\u0430\u043D\u0435 \u0456\u043D\u0430\u043A\u0448\u0435, \u0430\u043B\u0435 \u0434\u0443\u0436\u0435 \u0441\u0445\u043E\u0436\u0435 \u043D\u0430 \u043E\u0434\u043D\u0435 \u0437 \u043D\u0438\u0445 \u0437\u0430 \u043E\u0434\u043D\u0443-\u0434\u0432\u0456 \u043B\u0456\u0442\u0435\u0440\u0438, \u2014 \u043D\u0430\u0439\u0456\u043C\u043E\u0432\u0456\u0440\u043D\u0456\u0448\u0435, \u043F\u043E\u043C\u0438\u043B\u043A\u0430 \u0447\u0438\u0442\u0430\u043D\u043D\u044F: \u043F\u0435\u0440\u0435\u0447\u0438\u0442\u0430\u0439 \u0432\u0438\u0440\u0456\u0437\u043A\u0443. \u041F\u0456\u0434 \u0441\u043B\u043E\u0432\u043D\u0438\u043A \u043D\u0435 \u043F\u0456\u0434\u0433\u0430\u043D\u044F\u0439: \u0443 \u0441\u0435\u043B\u0456 \u0431\u0443\u0432\u0430\u044E\u0442\u044C \u0441\u0445\u043E\u0436\u0456 \u0440\u0456\u0437\u043D\u0456 \u043F\u0440\u0456\u0437\u0432\u0438\u0449\u0430.

${surnames.join(", ")}`
  );
  for (const list of lists) {
    if (list.lines.length === 0) continue;
    parts.push(`# ${list.title}

${list.lines.join("\n")}`);
  }
  return parts.join("\n\n");
}
function range(a, b) {
  return `${String(Math.round(a))}\u2013${String(Math.round(b))}`;
}
function scanContent(input) {
  const cols = input.pages.map((page) => {
    const col = input.cols?.[page.name];
    return col === void 0 ? void 0 : `cols ${page.name} ${String(col[0])} ${String(col[1])}`;
  }).filter((line) => line !== void 0);
  const head = [
    `\u0421\u043A\u0430\u043D \xAB${input.scan}\xBB, ${String(input.width)}\xD7${String(input.height)} \u043F\u0456\u043A\u0441\u0435\u043B\u0456\u0432.`,
    input.year === void 0 ? "\u0420\u0456\u043A \u0434\u043E\u043A\u0443\u043C\u0435\u043D\u0442\u0430 \u0432\u0456\u0437\u044C\u043C\u0438 \u0437 \u0442\u0438\u0442\u0443\u043B\u0443." : `\u0420\u0456\u043A: year ${String(input.year)}.`,
    `\u0421\u0442\u043E\u0440\u0456\u043D\u043A\u0438: ${input.pages.map((p) => `${p.name} x ${range(p.x0, p.x1)}`).join(", ")}.`,
    cols.length === 0 ? "\u041C\u0435\u0436\u0456 \u043A\u043E\u043B\u043E\u043D\u043A\u0438 \u0456\u043C\u0435\u043D \u043D\u0435 \u0434\u0430\u043D\u043E: \u0432\u0438\u0437\u043D\u0430\u0447 \u0457\u0445 \u0437\u0430 \u0441\u043C\u0443\u0433\u0430\u043C\u0438 \u0439 \u043D\u0430\u043F\u0438\u0448\u0438 cols \u0434\u043B\u044F \u043A\u043E\u0436\u043D\u043E\u0457 \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0438." : `\u041A\u043E\u043B\u043E\u043D\u043A\u0430 \u0456\u043C\u0435\u043D (\u043D\u0430\u043F\u0438\u0448\u0438 \u0446\u0456 \u0440\u044F\u0434\u043A\u0438 \u0443 \u0444\u0430\u0439\u043B\u0456): ${cols.join("; ")}.`,
    input.modelLines === 0 ? "\u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0438 \u043C\u043E\u0434\u0435\u043B\u0456 \u0432 \u0446\u044C\u043E\u0433\u043E \u0441\u043A\u0430\u043D\u0430 \u043D\u0435\u043C\u0430\u0454: #id \u043D\u0435 \u043F\u0438\u0448\u0438." : `\u0420\u043E\u0437\u043C\u0456\u0442\u043A\u0430 \u043C\u043E\u0434\u0435\u043B\u0456: ${String(input.modelLines)} \u0440\u044F\u0434\u043A\u0456\u0432; \u0457\u0445\u043D\u0456 id \u2014 \u0441\u0438\u043D\u0456 \u0447\u0438\u0441\u043B\u0430 \u043D\u0430 \u043F\u0440\u0430\u0432\u043E\u043C\u0443 \u043F\u043E\u043B\u0456 \u0432\u0438\u0440\u0456\u0437\u043E\u043A.`
  ].join("\n");
  const content = [{ type: "text", text: head }];
  for (const { crop, bytes } of input.images) {
    const where = `x ${range(crop.x, crop.x + crop.w)}, y ${range(crop.y, crop.y + crop.h)}, \u043C\u0430\u0441\u0448\u0442\u0430\u0431 ${String(Math.round(crop.scale * 100))} %`;
    const caption = crop.kind === "strip" ? `\u0421\u043C\u0443\u0433\u0430 ${crop.name}: \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0430 ${crop.page}, ${where}.` : `\u0412\u0438\u0440\u0456\u0437\u043A\u0430 ${crop.name}: \u043A\u043E\u043B\u043E\u043D\u043A\u0430 \u0456\u043C\u0435\u043D \u0441\u0442\u043E\u0440\u0456\u043D\u043A\u0438 ${crop.page}, ${where}.${crop.lines.length === 0 ? "" : ` \u0420\u044F\u0434\u043A\u0438 \u043C\u043E\u0434\u0435\u043B\u0456: ${crop.lines.map((l) => `#${String(l.id)} y ${range(l.y0, l.y1)} x ${range(l.x0, l.x1)}`).join("; ")}.`}`;
    content.push(
      { type: "text", text: caption },
      {
        type: "image",
        source: {
          type: "base64",
          media_type: "image/jpeg",
          data: Buffer.from(bytes).toString("base64")
        }
      }
    );
  }
  content.push({
    type: "text",
    text: `\u041F\u043E\u0432\u0435\u0440\u043D\u0438 \u0444\u0430\u0439\u043B \u043A\u043E\u043C\u043F\u0430\u043A\u0442\u043D\u043E\u0457 \u043D\u043E\u0442\u0430\u0446\u0456\u0457 \u0441\u043A\u0430\u043D\u0430 \xAB${input.scan}\xBB \u0456 \u043D\u0456\u0447\u043E\u0433\u043E \u0431\u0456\u043B\u044C\u0448\u0435.`
  });
  return content;
}
function batchRequest(input) {
  return {
    custom_id: customIdOf(input.scan),
    params: {
      model: input.model,
      max_tokens: input.maxTokens,
      thinking: { type: "adaptive" },
      output_config: { effort: input.effort },
      // The same text in every request of the batch: cached for an hour, as a batch can take long.
      system: [
        { type: "text", text: input.system, cache_control: { type: "ephemeral", ttl: "1h" } }
      ],
      messages: [{ role: "user", content: input.content }]
    }
  };
}

// src/read/prices.ts
var PRICES = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 }
};
var BATCH_RATE = 0.5;
var NO_USAGE = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite5m: 0,
  cacheWrite1h: 0
};
function addUsage(a, b) {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite5m: a.cacheWrite5m + b.cacheWrite5m,
    cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h
  };
}
function batchCost(model, usage) {
  const price = PRICES[model];
  if (price === void 0) return void 0;
  const dollars = usage.input * price.input + usage.output * price.output + usage.cacheRead * price.cacheRead + usage.cacheWrite5m * price.input * 1.25 + usage.cacheWrite1h * price.input * 2;
  return dollars * BATCH_RATE / 1e6;
}

// src/read/progress.ts
var nameRow = external_exports.object({ name: external_exports.string() });
var idRow = external_exports.object({ id: external_exports.number() });
function readScanNames(db, runId) {
  const rows = selectRows(
    db,
    nameRow,
    `select distinct s.name as name from scan s
      where exists (select 1 from segment g join layout l on l.id = g.layout_id
                     where g.run_id = ? and l.scan_id = s.id)
         or exists (select 1 from person p where p.run_id = ? and p.scan_id = s.id)
         or exists (select 1 from event e where e.run_id = ? and e.scan_id = s.id)
         or exists (select 1 from place pl where pl.run_id = ? and pl.scan_id = s.id)
         or exists (select 1 from doubt d where d.run_id = ? and d.scan_id = s.id)
         or exists (select 1 from attribute a where a.run_id = ? and a.scan_id = s.id)`,
    [runId, runId, runId, runId, runId, runId]
  );
  return new Set(rows.map((row) => row.name));
}

// src/read/batch-accept.ts
var usageSchema = external_exports.object({
  input_tokens: external_exports.number(),
  output_tokens: external_exports.number(),
  cache_creation_input_tokens: external_exports.number().nullable().optional(),
  cache_read_input_tokens: external_exports.number().nullable().optional(),
  cache_creation: external_exports.object({ ephemeral_5m_input_tokens: external_exports.number(), ephemeral_1h_input_tokens: external_exports.number() }).nullable().optional()
});
var resultLine = external_exports.object({
  custom_id: external_exports.string(),
  result: external_exports.discriminatedUnion("type", [
    external_exports.object({
      type: external_exports.literal("succeeded"),
      message: external_exports.object({
        model: external_exports.string(),
        stop_reason: external_exports.string().nullable(),
        content: external_exports.array(external_exports.object({ type: external_exports.string(), text: external_exports.string().optional() })),
        usage: usageSchema
      })
    }),
    external_exports.object({
      type: external_exports.literal("errored"),
      error: external_exports.object({
        error: external_exports.object({ type: external_exports.string(), message: external_exports.string() }).optional()
      }).optional()
    }),
    external_exports.object({ type: external_exports.literal("canceled") }),
    external_exports.object({ type: external_exports.literal("expired") })
  ])
});
function usageOf(usage) {
  const created = usage.cache_creation_input_tokens ?? 0;
  const split = usage.cache_creation;
  return {
    input: usage.input_tokens,
    output: usage.output_tokens,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    // The requests ask for an hour; without the split all of it is counted at that rate.
    cacheWrite5m: split?.ephemeral_5m_input_tokens ?? 0,
    cacheWrite1h: split === null || split === void 0 ? created : split.ephemeral_1h_input_tokens
  };
}
function answerFile(text, scan) {
  let body = text.trim();
  const fenced = /^```[^\n]*\n([\s\S]*?)\n?```$/u.exec(body);
  if (fenced?.[1] !== void 0) body = fenced[1].trim();
  const lines = body.split("\n");
  const at = lines.findIndex((line) => /^scan(\s|$)/u.test(line.trim()));
  if (at === -1) lines.unshift(`scan ${scan}`);
  else lines[at] = `scan ${scan}`;
  return `${lines.join("\n")}
`;
}
function acceptBatch(db, runId, results, store, options = {}) {
  const scans = selectRows(
    db,
    external_exports.object({ id: external_exports.number(), name: external_exports.string() }),
    "select id, name from scan order by id"
  );
  const byCustomId = new Map(scans.map((scan) => [customIdOf(scan.name), scan]));
  const pending = /* @__PURE__ */ new Map();
  const order = /* @__PURE__ */ new Map();
  const unknown = [];
  let total = NO_USAGE;
  let cost = 0;
  const models = /* @__PURE__ */ new Set();
  results.split("\n").forEach((raw, index) => {
    if (raw.trim() === "") return;
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      throw new Error(`results line ${String(index + 1)} is not JSON`);
    }
    const parsed = resultLine.safeParse(value);
    if (!parsed.success) {
      throw new Error(
        `results line ${String(index + 1)} is not a result of a batch: ${parsed.error.message}`
      );
    }
    const line = parsed.data;
    const scan = byCustomId.get(line.custom_id);
    if (scan === void 0) {
      unknown.push(line.custom_id);
      return;
    }
    if (pending.has(scan.name)) {
      throw new Error(`results line ${String(index + 1)}: a second result for \xAB${scan.name}\xBB`);
    }
    order.set(scan.name, scan.id);
    const item = {
      scan: scan.name,
      customId: line.custom_id,
      result: line.result.type,
      file: store.read(scan.name) === void 0 ? "none" : "kept"
    };
    const result = line.result;
    if (result.type === "errored") {
      const error = result.error?.error;
      item.message = error === void 0 ? "errored" : `${error.type}: ${error.message}`;
    } else if (result.type === "succeeded") {
      const message = result.message;
      const usage = usageOf(message.usage);
      const scanCost = batchCost(message.model, usage);
      models.add(message.model);
      total = addUsage(total, usage);
      cost = cost === void 0 || scanCost === void 0 ? void 0 : cost + scanCost;
      item.model = message.model;
      item.usage = usage;
      if (scanCost !== void 0) item.cost = scanCost;
      const text = message.content.filter((block) => block.type === "text").map((block) => block.text ?? "").join("");
      if (message.stop_reason === "refusal") {
        item.result = "refused";
        item.message = "the model declined to answer (stop_reason refusal)";
      } else if (message.stop_reason === "max_tokens") {
        item.result = "cut-off";
        item.message = "the answer was cut off (max_tokens)";
        store.writeFailed(scan.name, text);
      } else if (text.trim() === "") {
        item.result = "empty";
        item.message = "the answer has no text";
      } else if (item.file === "none" || options.overwrite === true) {
        store.write(scan.name, answerFile(text, scan.name));
        item.file = "written";
      }
    }
    pending.set(scan.name, item);
  });
  const done = readScanNames(db, runId);
  const lastDone = Math.max(0, ...scans.filter((s) => done.has(s.name)).map((s) => s.id));
  const accepted = [];
  let blocker;
  const idOf = (item) => order.get(item.scan) ?? 0;
  for (const item of [...pending.values()].toSorted((a, b) => idOf(a) - idOf(b))) {
    const rest = item;
    if (done.has(item.scan)) {
      accepted.push({ ...rest, ingest: "already" });
      continue;
    }
    if (blocker !== void 0) {
      accepted.push({ ...rest, ingest: "waiting", error: `waits for scan \xAB${blocker}\xBB` });
      continue;
    }
    if (idOf(item) < lastDone) {
      blocker = item.scan;
      accepted.push({
        ...rest,
        ingest: "failed",
        error: "a later scan of this run is already written; this one would break the order"
      });
      continue;
    }
    const text = store.read(item.scan);
    if (text === void 0) {
      blocker = item.scan;
      accepted.push({ ...rest, ingest: "waiting", error: "no compact file for this scan" });
      continue;
    }
    const named = /^\s*scan\s+(.+?)\s*$/mu.exec(text)?.[1];
    if (named !== item.scan) {
      blocker = item.scan;
      accepted.push({
        ...rest,
        ingest: "failed",
        error: `the compact file names scan \xAB${named ?? ""}\xBB, not \xAB${item.scan}\xBB`
      });
      continue;
    }
    try {
      const { summary, result } = compactIntoRun(
        db,
        runId,
        text,
        options.base === void 0 ? {} : { base: options.base }
      );
      accepted.push({
        ...rest,
        ingest: "ingested",
        summary,
        ...result.warnings.length === 0 ? {} : { warnings: result.warnings }
      });
    } catch (error) {
      blocker = item.scan;
      accepted.push({
        ...rest,
        ingest: "failed",
        error: error instanceof Error ? error.message : "the file was refused"
      });
    }
  }
  return { scans: accepted, unknown, usage: total, cost, models: [...models] };
}

// src/read/batch-command.ts
var HELP = {
  "": `usage: read-batch <command> [options]
  prepare <case> [scan\u2026]                  write the requests of the scans for the Message Batches API
  accept <case> <run id> <results.jsonl>  write the results of a batch into a run

  Confession lists in the compact notation (references/document-types/confession.md). Imennyk
  sends nothing to the API: a submitter sends the requests file as it is and writes the results
  file (the contract is docs/batch-reading.md). Every command takes --help and --json.
  Exit codes: 0 done, 1 error or a scan that failed, 2 wrong arguments.`,
  prepare: `usage: read-batch prepare <case> [scan\u2026] --out FILE [options]
  Writes one line per scan to FILE: a request object of the Message Batches API
  ({"custom_id", "params"}). The scans are those named, or --range FIRST-LAST (the scans of the
  bank from FIRST to LAST in the order of the bank); each needs its raw file in the case.
  Every request has the strips of the spread and enlarged crops of the name column with the ruler
  of the scan's pixels and the ids of the lines of the model's markup (markup run first).
  --range A-B          the scans of the bank from A to B
  --model M            the model (default ${DEFAULT_BATCH_MODEL})
  --effort E           low, medium, high, xhigh or max (default ${DEFAULT_BATCH_EFFORT})
  --max-tokens N       default ${String(DEFAULT_MAX_TOKENS)}
  --year Y             the year of the document (the base of ages)
  --pages L:a-b,R:c-d  x ranges of the pages (default: the two halves of the spread)
  --cols L:a-b,R:c-d   x ranges of the name column of each page, written into every file
  --cols-file F        JSON {"<scan>": "L:a-b,R:c-d"}: the name column of single scans
  --notes F            rules of this case, added to the instructions after the recipe
  --surnames F         one surname per line (repeatable), added to those of the bank
  --names F            a list of spellings (given names, patronymics), one per line (repeatable)
  --recipe F           the recipe (default: document-types/confession.md of the skill)
  --strip-zoom Z       enlargement of the strips (default 0.6)
  --zoom Z             enlargement of the name column (default 1.75)
  --quality Q          JPEG quality of the images (default 80)
  --runtime DIR        where sharp is when it is not beside the script (as for markup)`,
  accept: `usage: read-batch accept <case> <run id> <results.jsonl> --dir DIR [--overwrite] [--json]
  Reads the results file of a batch (lines {"custom_id", "result"} as the API gives them). The
  answer of every scan becomes DIR/<scan>.txt (an existing file is kept unless --overwrite; a
  cut-off answer goes to DIR/failed/<scan>.txt). Then the files are written into the run in the
  order of the scans, each with the check of \`indexing compact\`; the first scan that fails or
  has no file stops the writing, and the scans after it wait. Prints errored, expired and refused
  scans, the failed check, the tokens and the cost at batch prices. Run it again after fixing a
  file: scans already in the run are skipped.`
};
var UsageError = class extends Error {
};
function numberOf(value, name, fallback) {
  if (value === void 0) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0)
    throw new UsageError(`--${name} is a positive number: ${value}`);
  return n;
}
function parseRanges(text, what) {
  const out = {};
  for (const part of text.split(",")) {
    const m = /^\s*([A-Za-z0-9]+):(\d+)-(\d+)\s*$/u.exec(part);
    if (m === null) throw new UsageError(`${what}: \xAB${part}\xBB is not NAME:x0-x1`);
    const [, name = "", a = "", b = ""] = m;
    if (Number(b) <= Number(a)) throw new UsageError(`${what}: \xAB${part}\xBB ends before it begins`);
    out[name] = [Number(a), Number(b)];
  }
  return out;
}
function listFile(path) {
  return readFileSync(path, "utf8").split("\n").map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#"));
}
async function prepare(caseArg, names, values, io) {
  const location = localCase(caseArg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank)) {
    throw new Error(`no bank at ${location.bank}: run \`indexing init\` first`);
  }
  const db = openCaseDb(location.bank);
  try {
    const all = listScans(db);
    let scans = all;
    if (values.range !== void 0) {
      const m = /^(.+?)-(.+)$/u.exec(values.range);
      const from = all.findIndex((s) => s.name === m?.[1]);
      const to = all.findIndex((s) => s.name === m?.[2]);
      if (m === null || from === -1 || to === -1 || to < from) {
        throw new UsageError(
          `--range ${values.range}: two scans of the bank, the first before the last`
        );
      }
      scans = all.slice(from, to + 1);
    }
    if (names.length > 0) {
      const unknown = names.filter((n) => !all.some((s) => s.name === n));
      if (unknown.length > 0)
        throw new UsageError(`no such scans in the bank: ${unknown.join(", ")}`);
      scans = scans.filter((s) => names.includes(s.name));
    }
    if (values.range === void 0 && names.length === 0) {
      throw new UsageError("prepare takes scans or --range");
    }
    const ids = /* @__PURE__ */ new Map();
    for (const scan of all) {
      const id = customIdOf(scan.name);
      const other = ids.get(id);
      if (other !== void 0)
        throw new Error(`scans \xAB${other}\xBB and \xAB${scan.name}\xBB share the id ${id}`);
      ids.set(id, scan.name);
    }
    const colsOf = {};
    if (values.colsFile !== void 0) {
      const parsed = JSON.parse(readFileSync(resolve(io.cwd, values.colsFile), "utf8"));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new UsageError('--cols-file is a JSON object {scan: "L:a-b,R:c-d"}');
      }
      for (const [scan, text] of Object.entries(parsed)) {
        if (typeof text !== "string")
          throw new UsageError(`--cols-file: \xAB${scan}\xBB is not a string`);
        colsOf[scan] = parseRanges(text, `--cols-file ${scan}`);
      }
    }
    const base = loadBase(caseSnapshotStore(location.dir));
    const surnames = [
      .../* @__PURE__ */ new Set([
        ...surnamesOf(caseHints(db, { base })),
        ...values.surnames.flatMap((file) => listFile(resolve(io.cwd, file)))
      ])
    ];
    const recipe2 = values.recipe === void 0 ? io.recipe : readFileSync(resolve(io.cwd, values.recipe), "utf8");
    const system = batchInstructions({
      recipe: recipe2,
      ...values.notes === void 0 ? {} : { notes: readFileSync(resolve(io.cwd, values.notes), "utf8") },
      dictionaries: {
        surnames,
        lists: values.names.map((file) => ({
          title: `\u041D\u0430\u043F\u0438\u0441\u0430\u043D\u043D\u044F (${file.split("/").at(-1) ?? file}): \u0440\u044F\u0434\u043E\u043A \u2014 \u043D\u0430\u043F\u0438\u0441\u0430\u043D\u043D\u044F \u0456 \u0449\u043E \u0432\u0456\u0434\u043E\u043C\u043E \u043F\u0440\u043E \u043D\u044C\u043E\u0433\u043E`,
          lines: listFile(resolve(io.cwd, file))
        }))
      }
    });
    const raw = folderRawStore(location.raw);
    const out = resolve(io.cwd, values.out);
    const fd = openSync(out, "w");
    const outcomes = [];
    let open;
    try {
      for (const scan of scans) {
        const file = scanFile(raw, scan.name);
        if (file === void 0) {
          outcomes.push({ scan: scan.name, status: "skipped", reason: "no raw file" });
          continue;
        }
        open ??= await io.openScans(runtimeDir(values.runtime, io), values.quality);
        const image = await open(raw.read(file));
        if (image.width !== scan.width || image.height !== scan.height) {
          outcomes.push({
            scan: scan.name,
            status: "skipped",
            reason: `the file is ${String(image.width)}\xD7${String(image.height)}, the bank has ${String(scan.width)}\xD7${String(scan.height)}`
          });
          continue;
        }
        const lines = modelLines(db, scan.name);
        const cols = colsOf[scan.name] ?? values.cols;
        const crops = cropPlan(scan, {
          ...values.pages === void 0 ? {} : { pages: values.pages },
          ...cols === void 0 ? {} : { cols },
          stripZoom: values.stripZoom,
          columnZoom: values.zoom,
          lines
        });
        const images = await image.cut(crops);
        const request = batchRequest({
          scan: scan.name,
          model: values.model,
          effort: values.effort,
          maxTokens: values.maxTokens,
          system,
          content: scanContent({
            scan: scan.name,
            width: scan.width,
            height: scan.height,
            ...values.year === void 0 ? {} : { year: values.year },
            pages: pageBounds(scan.width, values.pages),
            ...cols === void 0 ? {} : { cols },
            modelLines: lines.length,
            images
          })
        });
        const line = `${JSON.stringify(request)}
`;
        writeSync(fd, line);
        outcomes.push({
          scan: scan.name,
          customId: request.custom_id,
          status: "written",
          images: images.length,
          bytes: Buffer.byteLength(line),
          imageTokens: crops.reduce(
            (sum, c) => sum + Math.ceil((c.outW + c.left + c.right) * c.outH / 750),
            0
          )
        });
        if (!values.json) {
          io.stdout(
            `${scan.name}	${request.custom_id}	${String(images.length)} images	${String(Math.round(Buffer.byteLength(line) / 1024))} KB
`
          );
        }
      }
    } finally {
      closeSync(fd);
    }
    const written = outcomes.filter((o) => o.status === "written");
    const summary = {
      file: out,
      model: values.model,
      effort: values.effort,
      requests: written.length,
      bytes: written.reduce((sum, o) => sum + (o.bytes ?? 0), 0),
      largest: Math.max(0, ...written.map((o) => o.bytes ?? 0)),
      imageTokens: written.reduce((sum, o) => sum + (o.imageTokens ?? 0), 0),
      systemChars: system.length,
      skipped: outcomes.filter((o) => o.status === "skipped")
    };
    if (values.json) io.stdout(`${JSON.stringify({ ...summary, scans: outcomes })}
`);
    else {
      for (const o of summary.skipped) io.stdout(`${o.scan}	skipped: ${o.reason ?? ""}
`);
      io.stdout(
        `${String(summary.requests)} requests \u2192 ${out} (${String(Math.round(summary.bytes / 1048576))} MB, largest line ${String(Math.round(summary.largest / 1024))} KB, \u2248 ${String(summary.imageTokens)} image tokens, instructions ${String(summary.systemChars)} characters)
`
      );
    }
    return 0;
  } finally {
    db.close();
  }
}
function describe(s) {
  const parts = [s.scan, s.result];
  if (s.message !== void 0) parts.push(s.message);
  parts.push(`file ${s.file}`, s.ingest);
  if (s.summary !== void 0) {
    parts.push(
      `${String(s.summary.persons)} persons, ${String(s.summary.households)} households, counters ${String(s.summary.counters.m)}/${String(s.summary.counters.f)}`
    );
  }
  if (s.error !== void 0) parts.push(s.error);
  return parts.join("	");
}
function money(cost) {
  return cost === void 0 ? "no price for this model" : `$${cost.toFixed(2)}`;
}
function printReport(report, io) {
  for (const scan of report.scans) io.stdout(`${describe(scan)}
`);
  for (const id of report.unknown) io.stdout(`${id}	no scan of the bank has this custom_id
`);
  const u = report.usage;
  const count = (status) => report.scans.filter((s) => s.ingest === status).length;
  io.stdout(
    `ingested ${String(count("ingested"))}, already ${String(count("already"))}, failed ${String(count("failed"))}, waiting ${String(count("waiting"))}; tokens in ${String(u.input)}, cache read ${String(u.cacheRead)}, cache write ${String(u.cacheWrite5m + u.cacheWrite1h)}, out ${String(u.output)}; cost at batch prices ${money(report.cost)}${report.models.length === 0 ? "" : ` (${report.models.join(", ")})`}
`
  );
}
function accept(caseArg, runArg, resultsFile, dir, overwrite, values, io) {
  const runId = Number(runArg);
  if (!Number.isInteger(runId) || runId < 1)
    throw new UsageError(`a run id is a whole number: ${runArg}`);
  const location = localCase(caseArg, localWorkspace(values.workspace, io), io.cwd);
  if (!existsSync(location.bank)) throw new Error(`no bank at ${location.bank}`);
  const folder = resolve(io.cwd, dir);
  mkdirSync(folder, { recursive: true });
  const path = (scan) => join(folder, `${scan}.txt`);
  const db = openCaseDb(location.bank);
  try {
    const report = acceptBatch(
      db,
      runId,
      readFileSync(resolve(io.cwd, resultsFile), "utf8"),
      {
        read: (scan) => existsSync(path(scan)) ? readFileSync(path(scan), "utf8") : void 0,
        write: (scan, text) => {
          writeFileSync(path(scan), text);
        },
        writeFailed: (scan, text) => {
          mkdirSync(join(folder, "failed"), { recursive: true });
          writeFileSync(join(folder, "failed", `${scan}.txt`), text);
        }
      },
      { overwrite, base: loadBase(caseSnapshotStore(location.dir)) }
    );
    if (values.json) io.stdout(`${JSON.stringify(report)}
`);
    else printReport(report, io);
    const bad = report.scans.some((s) => s.ingest === "failed" || s.ingest === "waiting");
    return bad || report.unknown.length > 0 ? 1 : 0;
  } finally {
    db.close();
  }
}
async function main(argv, io) {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        help: { type: "boolean", short: "h" },
        json: { type: "boolean" },
        out: { type: "string" },
        range: { type: "string" },
        model: { type: "string" },
        effort: { type: "string" },
        "max-tokens": { type: "string" },
        year: { type: "string" },
        pages: { type: "string" },
        cols: { type: "string" },
        "cols-file": { type: "string" },
        notes: { type: "string" },
        surnames: { type: "string", multiple: true },
        names: { type: "string", multiple: true },
        recipe: { type: "string" },
        "strip-zoom": { type: "string" },
        zoom: { type: "string" },
        quality: { type: "string" },
        runtime: { type: "string" },
        dir: { type: "string" },
        overwrite: { type: "boolean" },
        workspace: { type: "string" }
      }
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : "wrong arguments");
  }
  const { positionals, values: v } = parsed;
  const [command, ...args] = positionals;
  if (command === void 0) {
    if (v.help === true) {
      io.stdout(`${HELP[""] ?? ""}
`);
      return 0;
    }
    throw new UsageError("no command");
  }
  if (command === "" || !(command in HELP)) throw new UsageError(`unknown command \xAB${command}\xBB`);
  if (v.help === true) {
    io.stdout(`${HELP[command] ?? ""}
`);
    return 0;
  }
  const json = v.json === true;
  if (command === "prepare") {
    const [caseArg2, ...names] = args;
    if (caseArg2 === void 0) throw new UsageError("prepare takes a case");
    if (v.out === void 0) throw new UsageError("prepare needs --out FILE");
    const effort = EFFORTS.find((e) => e === (v.effort ?? DEFAULT_BATCH_EFFORT));
    if (effort === void 0) throw new UsageError(`--effort is one of ${EFFORTS.join(", ")}`);
    const year = v.year === void 0 ? void 0 : Number(v.year);
    if (year !== void 0 && !Number.isInteger(year))
      throw new UsageError(`--year is a year: ${v.year ?? ""}`);
    const quality = numberOf(v.quality, "quality", 80);
    if (quality > 100) throw new UsageError("--quality is at most 100");
    return prepare(
      caseArg2,
      names,
      {
        out: v.out,
        range: v.range,
        model: v.model ?? DEFAULT_BATCH_MODEL,
        effort,
        maxTokens: Math.round(numberOf(v["max-tokens"], "max-tokens", DEFAULT_MAX_TOKENS)),
        year,
        pages: v.pages === void 0 ? void 0 : parseRanges(v.pages, "--pages"),
        cols: v.cols === void 0 ? void 0 : parseRanges(v.cols, "--cols"),
        colsFile: v["cols-file"],
        notes: v.notes,
        surnames: v.surnames ?? [],
        names: v.names ?? [],
        recipe: v.recipe,
        stripZoom: numberOf(v["strip-zoom"], "strip-zoom", 0.6),
        zoom: numberOf(v.zoom, "zoom", 1.75),
        quality,
        runtime: v.runtime,
        workspace: v.workspace,
        json
      },
      io
    );
  }
  const [caseArg, runArg, results, ...extra] = args;
  if (caseArg === void 0 || runArg === void 0 || results === void 0 || extra.length > 0) {
    throw new UsageError("accept takes a case, a run id and a results file");
  }
  if (v.dir === void 0) throw new UsageError("accept needs --dir DIR for the compact files");
  return accept(
    caseArg,
    runArg,
    results,
    v.dir,
    v.overwrite === true,
    { workspace: v.workspace, json },
    io
  );
}
async function runReadBatch(argv, io) {
  try {
    return await main(argv, io);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    const usage = error instanceof UsageError;
    if (argv.includes("--json")) {
      io.stdout(`${JSON.stringify({ error: usage ? "usage" : "failed", message })}
`);
    }
    io.stderr(usage ? `${message}
${HELP[""] ?? ""}
` : `${message}
`);
    return usage ? 2 : 1;
  }
}

// src/read/batch-node.ts
async function sharpOpener(runtimeDir2, quality) {
  const sharp = await loadSharp(runtimeDir2);
  return async (bytes) => {
    const { data, info } = await sharp(bytes, { autoOrient: false }).greyscale().raw().toBuffer({ resolveWithObject: true });
    const raw = { width: info.width, height: info.height, channels: info.channels };
    return {
      width: info.width,
      height: info.height,
      async cut(crops) {
        const images = [];
        for (const crop of crops) {
          const base = await sharp(data, { raw }).extract({ left: crop.x, top: crop.y, width: crop.w, height: crop.h }).resize(crop.outW, crop.outH, { kernel: "lanczos3", fit: "fill" }).extend({
            left: crop.left,
            right: crop.right,
            background: { r: 255, g: 255, b: 255 }
          }).toColourspace("srgb").png({ compressionLevel: 1 }).toBuffer();
          const out = await sharp(base).composite([{ input: Buffer.from(overlaySvg(crop)), top: 0, left: 0 }]).jpeg({ quality }).toBuffer();
          images.push({ crop, bytes: new Uint8Array(out) });
        }
        return images;
      }
    };
  };
}

// src/read/batch-cli.ts
var recipes = [
  join2(import.meta.dirname, "../references/document-types/confession.md"),
  join2(import.meta.dirname, "../../skills/imennyk/references/document-types/confession.md")
];
var recipe = recipes.find((path) => existsSync2(path));
process.exitCode = await runReadBatch(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  openScans: sharpOpener,
  recipe: recipe === void 0 ? "" : readFileSync2(recipe, "utf8")
});
