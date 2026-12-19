// The page of a scan: the image with the segments of its markup, the scans before and after it,
// and beside it the panel of blocks (scan-blocks.ts) where a reviewer reads and fixes what was
// read: names of persons, the text of a segment, the state of doubts, the mark
// «checked by a human». Forms post to Gortach; the script of the page sends them with fetch and
// puts the block the server answers in place, so the scan stays where it was. Pure functions.
import { reviewTone, type ReviewItem } from "../indexing/review.ts";
import {
  defaultLayouts,
  type LayoutSummary,
  type ScanImage,
  type ScanView,
  type SegmentView,
} from "./browse.ts";
import {
  eventTitle,
  frame,
  ORIGIN_LABELS,
  SEGMENT_LABELS,
  tieWords,
  word,
} from "./browse-pages.ts";
import { esc } from "./html.ts";
import { scanHref, scanPath, sectionHref } from "./nav.ts";
import { elementLabel, STATUS_LABELS } from "./pages.ts";
import {
  DEFAULT_WIDTH_SHARE,
  keysDialog,
  layerBoxes,
  markupSvg,
  pictureHtml,
  SCAN_STYLE,
  scanScript,
  sidePanel,
  viewportHtml,
} from "@predok/commons/scan-viewer/core.mjs";
import { HOTKEYS } from "./scan-hotkeys.ts";
import type { BlockPerson, Jumps, Neighbour, ScanBlock, ScanPanel } from "./scan-blocks.ts";

// The viewport, the look, the keys of the viewer, the fullscreen and the selection of a segment and its block are
// the shared core of the scan viewer (`@predok/commons/scan-viewer/`), the same as in the read-only viewer of Predok.
// This page adds what Gortach does over it: the blocks with their forms, the check mark (Space), the editor of a
// name (Enter), the jumps to doubts and to unchecked blocks.
export { DEFAULT_WIDTH_SHARE };
export { homeView } from "@predok/commons/scan-viewer/look.mjs";

/** The style of what Gortach adds to the shared viewer: persons, doubts, editors, the jumps. */
const STYLE = `<style>
  :root { --amber: #b7791f; --amber-tint: #fbf1dc; --sky: #1b6fae; --sky-tint: #e3f0fa; --danger-tint: #f8e6e3; }
  html[data-theme="night"] { --amber: #e0a94a; --amber-tint: #3a2f1a; --sky: #62b6ea; --sky-tint: #18303f; --danger-tint: #3a2220; }
  .g-layouts { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; align-items: center; }
  .g-layouts a { padding: 3px 10px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); font-size: 14px; }
  .g-layouts a[aria-current="page"] { border-color: var(--grape); font-weight: 600; }
  .g-scanhead { display: flex; align-items: center; gap: 16px; margin: 20px 0 4px; }
  .g-scanhead h2 { margin: 0; }
  .g-todo { display: inline-flex; gap: 4px; align-items: center; order: 3; flex-basis: 100%; }
  .g-todo button { font: inherit; padding: 0 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--card); color: var(--ink); cursor: pointer; }
  .vp-tools { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin: 6px 0; }
  .vp-tools a { display: inline-block; padding: 5px 12px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; background: var(--card); }
  .g-run { margin: 12px 0 4px; color: var(--grape); font-size: 13px; font-weight: 600; }
  .g-blk.b-ok { border-color: var(--leaf); background: var(--leaf-tint); }
  .g-rest > .g-tx { font: 13px var(--sans); color: var(--muted); }
  .g-p { margin: 6px 0 0; padding: 4px 8px; border-left: 4px solid var(--line); border-radius: 4px; cursor: default; }
  .g-p.v-1 { border-left-color: var(--leaf); background: var(--leaf-tint); }
  .g-p.has-doubt { border-left-color: var(--amber); background: var(--amber-tint); }
  .g-p.v-1.has-doubt { border-left-color: var(--leaf); background: var(--leaf-tint); }
  .g-p-line { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; }
  .g-p-name { font-weight: 600; color: inherit; }
  .g-chk { display: inline; margin: 0; }
  .g-chk input { width: 16px; height: 16px; accent-color: var(--leaf); vertical-align: -3px; }
  .g-tag { font-size: 12px; padding: 0 6px; border-radius: 99px; color: #fff; }
  .g-tag.doubt { background: var(--amber); }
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
  .g-ev::before { content: "подія: "; color: var(--muted); }
  .g-err { color: var(--danger); font-size: 14px; margin: 4px 0 0; }
</style>`;

/**
 * What Gortach adds to the core of the viewer in the browser (`window.scanViewerExtension`, called by the core on
 * every init): blocks painted green when all their persons are checked, forms of a block sent in the background
 * with the block the server answers put in place, «‹ неперевірений ›», Ctrl+← / Ctrl+→ through open doubts, Space
 * (check the block) and Enter (the editor of a name).
 */
const EXTENSION = `
window.scanViewerExtension = (api) => {
  const { vp, side, body, select, selected, goBlock, go } = api;
  // A block is green when nobody in it (and in its lines) is left unchecked.
  const paint = () => {
    for (const b of body.querySelectorAll("[data-blk]")) b.classList.toggle("b-ok", !b.querySelector(".g-p.v-0"));
  };
  const blockOf = (id) => {
    const el = body.querySelector('[data-seg="' + id + '"]');
    return el ? [el, el.closest("[data-blk]")] : [null, null];
  };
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
      const current = api.current();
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
  const todoNav = side.querySelector(".g-todo");
  if (todoNav) for (const button of todoNav.querySelectorAll("button[data-todo]")) {
    button.addEventListener("click", () => {
      const forward = button.dataset.todo === "next";
      const list = todos();
      const cur = selected();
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
  const personsOf = (blk) => [...blk.querySelectorAll(":scope > .g-p")];
  // The blocks with an open doubt (of a person, or about a place), in reading order.
  const doubtful = () => [...body.querySelectorAll("[data-blk]")].filter((b) => b.querySelector(":scope > .g-p.has-doubt, :scope > .g-it.open"));
  // Ctrl+← / Ctrl+→: the previous or next block with an open doubt; past the ends of the scan, the
  // nearest scan with one, at its last or first such block.
  const stepDoubt = (by) => {
    const list = doubtful();
    const cur = selected();
    const after = (b) => (cur.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const before = (b) => (cur.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING) !== 0;
    const target = !cur
      ? (by > 0 ? list[0] : list[list.length - 1])
      : by > 0 ? list.find(after) : list.filter(before).pop();
    if (target) { goBlock(target, "keep"); return; }
    const href = by > 0 ? side.dataset.doubtNext : side.dataset.doubtPrev;
    if (href) go(href + (by > 0 ? "#doubt-first" : "#doubt-last"));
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
  return {
    onKey: (act) => {
      switch (act) {
        case "prev-doubt": stepDoubt(-1); return true;
        case "next-doubt": stepDoubt(1); return true;
        case "check": if (!selected()) return false; checkBlock(); return true;
        case "edit": if (!selected()) return false; editBlock(); return true;
        default: return false;
      }
    },
    arrivals: {
      "#todo-first": () => todos()[0],
      "#todo-last": () => todos().pop(),
      "#doubt-first": () => doubtful()[0],
      "#doubt-last": () => doubtful().pop(),
    },
  };
};
`;
const SCRIPT = scanScript({ lang: "uk", extension: EXTENSION });

// --- Pieces -------------------------------------------------------------------------------------

const num = (n: number): string => String(n);

/**
 * Every layout of the scan; with two readings or more, «усе прочитане» comes first and is the
 * default, otherwise the one default layout is marked so.
 */
function layoutPicker(ctx: PageContext, view: ScanView): string {
  if (view.layouts.length === 0) return `<p class="g-note">Розмітки в цього скана немає.</p>`;
  const defaults = defaultLayouts(view.layouts);
  const together =
    defaults.length < 2
      ? ""
      : `<a href="${esc(scanHref(ctx.caseName, view.scan.name, null, undefined, ctx.run))}"${view.combined ? ' aria-current="page"' : ""}>${esc(`усе прочитане (${defaults.map((l) => `v${num(l.version)}`).join(" + ")}) · типова`)}</a>`;
  const links = view.layouts
    .map((l: LayoutSummary) => {
      const isDefault = defaults.length === 1 && defaults[0]?.id === l.id;
      const current = view.shown.length === 1 && view.shown[0]?.id === l.id;
      const label = `v${num(l.version)} ${word(ORIGIN_LABELS, l.origin)}${l.tool === null ? "" : ` (${l.tool})`} · ${num(l.segments)}${isDefault ? " · типова" : ""}`;
      return `<a href="${esc(scanHref(ctx.caseName, view.scan.name, null, l.version, ctx.run))}"${current ? ' aria-current="page"' : ""} title="${esc(l.createdAt)}">${esc(label)}</a>`;
    })
    .join("");
  return `<div class="g-layouts"><span class="fine">Розмітки:</span>${together}${links}</div>`;
}

/** The address the browser loads the image from: Gortach's route to the raw store, or the scan's. */
function imageSrc(caseName: string, image: ScanImage): string | null {
  if (image === null) return null;
  return image.kind === "raw"
    ? `/c/${encodeURIComponent(caseName)}/raw/${encodeURIComponent(image.file)}`
    : image.url;
}

/** What every form and link of the page keeps: the case, the scan, the layout and the run. */
interface PageContext {
  readonly caseName: string;
  readonly scanName: string;
  /** The version asked for, when the page shows one layout that is not the default view. */
  readonly version: number | undefined;
  /** The run named in links and forms, when the case has several. */
  readonly run: number | null;
}

function contextOf(data: ScanPageData): PageContext {
  const one = data.view.shown[0];
  return {
    caseName: data.caseName,
    scanName: data.view.scan.name,
    version: data.view.combined || one === undefined ? undefined : one.version,
    run: data.run,
  };
}

function hidden(name: string, value: string): string {
  return `<input type="hidden" name="${name}" value="${esc(value)}">`;
}

/** The fields every form of a block sends: the block to answer with, the layout and the run. */
function keep(ctx: PageContext, block: string): string {
  return `${hidden("blk", block)}${ctx.version === undefined ? "" : hidden("layout", num(ctx.version))}${ctx.run === null ? "" : hidden("run", num(ctx.run))}`;
}

/** The address of an action on the scan: `/c/<case>/scans/<name of the scan>/<path>`. */
export function scanActionHref(caseName: string, scanName: string, path: string): string {
  return `${scanPath(caseName, scanName)}/${path}`;
}

function form(ctx: PageContext, block: string, path: string, inner: string, cls = ""): string {
  return `<form method="post"${cls === "" ? "" : ` class="${cls}"`} action="${esc(scanActionHref(ctx.caseName, ctx.scanName, path))}">${keep(ctx, block)}${inner}</form>`;
}

/**
 * «‹ неперевірений ›»: the previous or next block with a person nobody has checked; past the ends
 * of the scan, the neighbour scan (its default view) at its last or first such block.
 */
function todoNav(ctx: PageContext, panel: ScanPanel): string {
  const href = (scan: Neighbour | null): string =>
    scan === null ? "" : scanHref(ctx.caseName, scan.name, null, undefined, ctx.run);
  const prev = href(panel.prev);
  const next = href(panel.next);
  return `<span class="g-todo"${prev === "" ? "" : ` data-prev="${esc(prev)}"`}${next === "" ? "" : ` data-next="${esc(next)}"`}><button type="button" data-todo="prev" title="попередній неперевірений блок">‹</button><span>неперевірений</span><button type="button" data-todo="next" title="наступний неперевірений блок">›</button></span>`;
}

/**
 * The addresses of the nearest scans before and after with an open doubt, for Ctrl+← and Ctrl+→
 * (`data-doubt-prev`, `data-doubt-next`); nothing where there is none.
 */
function doubtScanData(ctx: PageContext, panel: ScanPanel): string {
  return (["prev", "next"] as const)
    .map((rel) => {
      const scan = panel.doubtScans[rel];
      return scan === null
        ? ""
        : ` data-doubt-${rel}="${esc(scanHref(ctx.caseName, scan.name, null, undefined, ctx.run))}"`;
    })
    .join("");
}

function neighbourLink(
  ctx: PageContext,
  view: ScanView,
  scan: Neighbour | null,
  rel: "prev" | "next",
): string {
  const arrow = rel === "prev" ? "←" : "→";
  const title = rel === "prev" ? "попередній скан" : "наступний скан";
  if (scan === null)
    return `<span class="g-arrow off" aria-disabled="true" title="${title}: немає">${arrow}</span>`;
  // The layout asked for is kept when the next scan has one of that version; else its default.
  const version =
    ctx.version !== undefined && scan.versions.includes(ctx.version) && !view.combined
      ? ctx.version
      : undefined;
  const text = rel === "prev" ? `← ${scan.name}` : `${scan.name} →`;
  return `<a class="g-arrow" rel="${rel}" title="${title}" href="${esc(scanHref(ctx.caseName, scan.name, null, version, ctx.run))}">${esc(text)}</a>`;
}

/** The text of a block: words that have a text are marked in it, the others only anchor. */
function blockText(segment: SegmentView, words: readonly SegmentView[]): string {
  if (segment.text === null) {
    const label = `${word(SEGMENT_LABELS, segment.kind)} ${num(segment.ord)}`;
    const anchors = words.map((w) => `<a id="s${num(w.id)}" data-seg="${num(w.id)}"></a>`).join("");
    return `<span class="g-note">${esc(label)}</span>${anchors}`;
  }
  let at = 0;
  let out = "";
  const anchors: string[] = [];
  for (const w of words) {
    const found = w.text === null ? -1 : segment.text.indexOf(w.text, at);
    if (w.text === null || found === -1) {
      anchors.push(`<a id="s${num(w.id)}" data-seg="${num(w.id)}"></a>`);
      continue;
    }
    out += `${esc(segment.text.slice(at, found))}<mark id="s${num(w.id)}" data-seg="${num(w.id)}">${esc(w.text)}</mark>`;
    at = found + w.text.length;
  }
  return out + esc(segment.text.slice(at)) + anchors.join("");
}

function textEditor(ctx: PageContext, segment: SegmentView): string {
  const key = num(segment.id);
  return `<details class="g-edit"><summary title="правити текст">✎</summary>${form(
    ctx,
    key,
    `segments/${key}/text`,
    `<textarea name="text" aria-label="текст сегмента">${esc(segment.text ?? "")}</textarea><button>зберегти текст</button>`,
  )}</details>`;
}

function jumpLinks(ctx: PageContext, jumps: Jumps, label: string, what: string): string {
  const one = (rel: "prev" | "next"): string => {
    const target = jumps[rel];
    const arrow = rel === "prev" ? "‹" : "›";
    const title = `${rel === "prev" ? "попередній" : "наступний"} ${what}`;
    if (target === null)
      return `<span class="off" aria-disabled="true" title="${esc(title)}: немає">${arrow}</span>`;
    const href = scanHref(ctx.caseName, target.scan.name, target.segment, undefined, ctx.run);
    const anchor = target.segment === null ? "" : `#s${num(target.segment)}`;
    return `<a rel="${rel}" data-jump="${esc(label)}" title="${esc(`${title}: скан ${target.scan.name}`)}" href="${esc(href + anchor)}">${arrow}</a>`;
  };
  return `${one("prev")}<span class="w">${esc(label)}</span>${one("next")}`;
}

function itemHtml(ctx: PageContext, block: string, item: ReviewItem): string {
  const tone = reviewTone(item.status);
  const route = `items/${item.set}/${num(item.id)}`;
  const title = `сумнів · ${elementLabel(item.element)}`;
  const facts = [
    item.variants === null ? "" : `варіанти: ${esc(item.variants)}`,
    item.agentNote === null ? "" : `агент: ${esc(item.agentNote)}`,
    item.status !== "open" && item.currentValue !== null && item.currentValue !== item.readText
      ? `зараз у базі: ${esc(item.currentValue)}`
      : "",
  ].filter((fact) => fact !== "");
  const state = `стан: <strong>${esc(STATUS_LABELS[item.status])}</strong>`;
  // An item about a person is closed by her check mark (or by a fix of her name); only an item
  // without a person — a doubt about the name of a place — has buttons of its own.
  const actions =
    item.personId !== null
      ? ""
      : item.status === "open"
        ? form(
            ctx,
            block,
            `${route}/status`,
            `<button class="ok" name="status" value="confirmed">правильно</button>`,
          )
        : form(ctx, block, `${route}/reopen`, `<button>відкрити знову</button>`);
  return `<div class="g-it${tone === null ? " open" : ` tone-${tone}`}" id="i-${item.set}-${num(item.id)}">${esc(title)}: <span class="read">«${esc(item.readText ?? "—")}»</span>${facts.length === 0 ? "" : ` <span class="meta">${facts.join(" · ")}</span>`}<div class="meta">${state}</div>${actions}</div>`;
}

function personHtml(ctx: PageContext, block: string, person: BlockPerson): string {
  const key = num(person.id);
  const open = person.items.some((item) => item.status === "open");
  const classes = ["g-p", person.verified ? "v-1" : "v-0", open ? "has-doubt" : ""].filter(
    (c) => c !== "",
  );
  const check = form(
    ctx,
    block,
    `persons/${key}/check`,
    `${hidden("on", "0")}<label title="перевірено людиною"><input type="checkbox" name="on" value="1" data-auto${person.verified ? " checked" : ""} aria-label="перевірено людиною"></label><noscript><button>зберегти</button></noscript>`,
    "g-chk",
  );
  const tags = open ? `<span class="g-tag doubt">сумнів</span>` : "";
  // The jumps only beside a person who has a doubt.
  const arrows =
    person.items.length === 0
      ? ""
      : `<span class="g-jumps">${jumpLinks(ctx, person.jumps.doubt, "сумн.", "сумнівний")}</span>`;
  const field = (name: "given" | "patronymic" | "surname", label: string): string =>
    `<input name="${name}" value="${esc(person[name] ?? "")}" placeholder="${label}" aria-label="${label}" size="12">`;
  const editor = `<details class="g-edit"><summary title="правити ім'я">✎</summary>${form(
    ctx,
    block,
    `persons/${key}/name`,
    `${field("given", "ім'я")}${field("patronymic", "по батькові")}${field("surname", "прізвище")}<button>зберегти</button>`,
  )}</details>`;
  const items = person.items.map((item) => itemHtml(ctx, block, item)).join("");
  return `<div class="${classes.join(" ")}" id="p${key}" data-person="${key}"><div class="g-p-line">${check}<a class="g-p-name" href="${esc(sectionHref(ctx.caseName, "persons", person.id))}">${esc(person.label)}</a>${editor}${tags}${arrows}</div>${items}</div>`;
}

/** A block is done when nobody in it, or in its lines, is left unchecked (or nobody is there). */
function blockDone(block: ScanBlock): boolean {
  return block.persons.every((p) => p.verified) && block.children.every(blockDone);
}

function blockHtml(ctx: PageContext, block: ScanBlock): string {
  const key = block.segment === null ? "rest" : num(block.segment.id);
  const head =
    block.segment === null
      ? `<div class="g-tx">Без місця на цьому вигляді скана</div>`
      : `<div class="g-tx"><span class="t">${blockText(block.segment, block.words)}${block.segment.polygon === null ? ' <span class="fine">(без місця на скані)</span>' : ""}</span>${textEditor(ctx, block.segment)}</div>`;
  const persons = block.persons.map((p) => personHtml(ctx, key, p)).join("");
  const loose = block.items.map((item) => itemHtml(ctx, key, item)).join("");
  const ties = block.ties
    .map(
      (t) =>
        `<div class="g-tie"><a href="${esc(sectionHref(ctx.caseName, "persons", t.person.id))}">${esc(t.person.label)}</a> — ${esc(tieWords(t))} — <a href="${esc(sectionHref(ctx.caseName, "persons", t.other.id))}">${esc(t.other.label)}</a></div>`,
    )
    .join("");
  const events = block.events
    .map(
      (e) =>
        `<div class="g-ev"><a href="${esc(sectionHref(ctx.caseName, "events", e.id))}">${esc(eventTitle(e))}</a></div>`,
    )
    .join("");
  const children = block.children.map((child) => blockHtml(ctx, child)).join("");
  const done = blockDone(block) ? " b-ok" : "";
  const attrs =
    block.segment === null
      ? `class="g-blk g-rest${done}" id="s-rest" data-blk="rest"`
      : `class="g-blk k-${block.segment.kind}${done}" id="s${key}" data-blk="${key}" data-seg="${key}"`;
  return `<section ${attrs}>${head}${loose}${persons}${ties}${events}${children}</section>`;
}

/** The blocks in reading order; with several readings shown, each reading has its heading. */
function blocksHtml(ctx: PageContext, view: ScanView, panel: ScanPanel): string {
  if (view.shown.length === 0 && panel.rest === null)
    return `<p class="g-note">На цьому скані нічого не прочитано.</p>`;
  const headed = view.shown.length > 1;
  let version: number | null = null;
  const out: string[] = [];
  for (const block of panel.blocks) {
    const v = block.segment?.layoutVersion ?? null;
    if (headed && v !== null && v !== version)
      out.push(`<div class="g-run">читання v${num(v)}</div>`);
    version = v;
    out.push(blockHtml(ctx, block));
  }
  if (view.shown.length > 0 && !view.segments.some((s) => s.text !== null))
    out.unshift(`<p class="g-note">У цій розмітці тексту немає (лише місця рядків).</p>`);
  if (panel.rest !== null) out.push(blockHtml(ctx, panel.rest));
  return out.join("");
}

// --- The page -----------------------------------------------------------------------------------

export interface ScanPageData {
  readonly caseName: string;
  readonly view: ScanView;
  readonly image: ScanImage;
  readonly panel: ScanPanel;
  /** The run named in links and forms, when the case has several; null otherwise. */
  readonly run: number | null;
}

/** One block of the page, as the answer to a form sent from it; null when there is no such block. */
export function blockFragment(data: ScanPageData, block: ScanBlock): string {
  return blockHtml(contextOf(data), block);
}

export function scanPage(data: ScanPageData): string {
  const { caseName, view, panel } = data;
  const ctx = contextOf(data);
  const { width, height } = view.scan;
  const src = imageSrc(caseName, data.image);
  const svg = markupSvg(
    view.segments.map((s) => ({
      id: s.id,
      kind: s.kind,
      polygon: s.polygon,
      title: `${word(SEGMENT_LABELS, s.kind)} ${num(s.ord)}${s.text === null ? "" : `: ${s.text}`}`,
    })),
    width,
    height,
  );
  const picture =
    src === null ? "" : pictureHtml({ src, width, height, alt: `скан ${view.scan.name}` });
  const noImage =
    src === null
      ? `<p class="g-note">Зображення скана немає: файла ${esc(view.scan.name)}.jpg немає в сховищі сирих сканів, а адреса скана не http(s). Розмітку й транскрипцію показано без нього.</p>`
      : "";
  const failed = `<p class="g-note g-imgfail">Зображення не завантажилось${data.image?.kind === "url" ? " за адресою скана (можливо, це сторінка переглядача, а не зображення)" : ""}. Розмітку й транскрипцію показано без нього.</p>`;
  const viewport = `${viewportHtml({
    width,
    height,
    picture,
    svg,
    nav: `${neighbourLink(ctx, view, panel.prev, "prev")}${neighbourLink(ctx, view, panel.next, "next")}`,
    selected: view.selected,
    share: DEFAULT_WIDTH_SHARE,
    lang: "uk",
  })}
    <div class="vp-tools">${src === null ? "" : `<a href="${esc(src)}" target="_blank" rel="noopener">відкрити скан повністю</a>`}<span class="fine">тягніть, щоб посунути; колесо — масштаб; клік по сегменту — його блок; клік по блоку — його місце на скані; ⛶ — на весь екран; ? — гарячі клавіші</span></div>`;
  const original = /^https?:\/\//iu.test(view.scan.url)
    ? ` · <a href="${esc(view.scan.url)}" target="_blank" rel="noopener">оригінал ↗</a>`
    : "";
  const side = sidePanel({
    head: `${view.shown.length === 0 ? "" : layerBoxes("uk")}${todoNav(ctx, panel)}`,
    body: blocksHtml(ctx, view, panel),
    attrs: doubtScanData(ctx, panel),
    lang: "uk",
  });
  const keys = keysDialog(
    HOTKEYS.map((k) => [k.keys, k.what] as const),
    "uk",
  );
  const body = `<div class="g-scanhead"><h2>Скан ${esc(view.scan.name)}</h2></div>
    <p class="fine">${num(width)} × ${num(height)}${original}</p>
    ${layoutPicker(ctx, view)}${noImage}
    <div class="g-scan">
      <div class="g-vpwrap">${failed}${viewport}</div>
      ${side}
      ${keys}
    </div>`;
  return frame(caseName, `скан ${view.scan.name}`, "scans", body, SCAN_STYLE + STYLE + SCRIPT);
}
