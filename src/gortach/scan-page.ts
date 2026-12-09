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
  adjustLook,
  HOTKEYS,
  hotkeyAction,
  lookFilter,
  readLook,
  turnBox,
  turnTransform,
} from "./scan-hotkeys.ts";
import type { BlockPerson, Jumps, Neighbour, ScanBlock, ScanPanel } from "./scan-blocks.ts";

/** The share of the width of a scan the viewport shows at first: a hand is read without zooming. */
export const DEFAULT_WIDTH_SHARE = 0.5;

/**
 * Where the viewport stands: without a box, the default scale from the top left corner; with a box
 * (x, y, w, h in pixels of the scan), the box in the centre at the scale `keep` (the default one
 * when null), or smaller when the box does not fit. Runs in the browser as well: its source is
 * put into the page, so it uses nothing outside itself.
 */
export function homeView(
  width: number,
  height: number,
  scanWidth: number,
  share: number,
  box: readonly [number, number, number, number] | null,
  keep: number | null,
): { scale: number; tx: number; ty: number } {
  const typical = width / (scanWidth * share);
  if (box === null) return { scale: typical, tx: 0, ty: 0 };
  const [x, y, w, h] = box;
  let scale = keep ?? typical;
  if (w * scale > width * 0.9 || h * scale > height * 0.9)
    scale = Math.min((width * 0.9) / w, (height * 0.9) / h);
  return { scale, tx: width / 2 - (x + w / 2) * scale, ty: height / 2 - (y + h / 2) * scale };
}

const STYLE = `<style>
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
  /* The selected block: a thick dark frame, never green, which means «all checked». */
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
  .g-ev, .g-tie { margin: 4px 0 0; font-size: 14px; cursor: default; }
  .g-ev::before { content: "подія: "; color: var(--muted); }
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

const SCRIPT = `<script>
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
    toggle.textContent = collapsed ? "⟨ блоки" : "⟩";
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
  // Past the first or the last block, the neighbour scan at its last or first block.
  const stepBlock = (by) => {
    const list = [...body.querySelectorAll("[data-blk]")];
    const cur = selected();
    const target = cur ? list[list.indexOf(cur) + by] : by > 0 ? list[0] : list[list.length - 1];
    if (target) { goBlock(target, "keep"); return; }
    const a = vp.querySelector(by > 0 ? "a.g-arrow[rel=next]" : "a.g-arrow[rel=prev]");
    if (a) go(a.href + (by > 0 ? "#blk-first" : "#blk-last"));
  };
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
      case "prev-doubt": stepDoubt(-1); return true;
      case "next-doubt": stepDoubt(1); return true;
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
  const blocks = () => [...body.querySelectorAll("[data-blk]")];
  const arrivals = { "#todo-first": () => todos()[0], "#todo-last": () => todos().pop(), "#blk-first": () => blocks()[0], "#blk-last": () => blocks().pop(), "#doubt-first": () => doubtful()[0], "#doubt-last": () => doubtful().pop() };
  const arrived = arrivals[location.hash] ? arrivals[location.hash]() : undefined;
  if (arrived) goBlock(arrived, "home");
  else if (vp.dataset.sel) select(vp.dataset.sel, { panel: true, scan: "home" });
  else place(null);
  };
  init();
});
</script>`;

// --- Pieces -------------------------------------------------------------------------------------

/** The help of the hot keys: a dialog inside the scan, so it shows in fullscreen as well. */
function keysDialog(): string {
  const rows = HOTKEYS.map(
    (k) =>
      `<tr><td>${k.keys
        .split(" + ")
        .map((key) => `<kbd>${esc(key)}</kbd>`)
        .join(" + ")}</td><td>${esc(k.what)}</td></tr>`,
  ).join("");
  return `<dialog class="g-keys" aria-label="Гарячі клавіші"><form method="dialog"><h3>Гарячі клавіші</h3><table>${rows}</table><p class="fine">Ctrl+Shift+J і Ctrl+Shift+K деякі браузери забирають собі (інструменти розробника).</p><div class="g-keys-acts"><button type="button" data-look="plain">скинути вигляд</button><button autofocus>закрити</button></div></form></dialog>`;
}

const KIND_ORDER: Readonly<Record<string, number>> = { record: 0, line: 1, word: 2 };

const num = (n: number): string => String(n);

function points(segment: SegmentView, width: number, height: number): string {
  return (segment.polygon ?? [])
    .map(
      ([x, y]) =>
        `${String(Math.round(x * width * 10) / 10)},${String(Math.round(y * height * 10) / 10)}`,
    )
    .join(" ");
}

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
  const shape = view.segments
    .filter((s) => s.polygon !== null)
    .toSorted((a, b) => (KIND_ORDER[a.kind] ?? 0) - (KIND_ORDER[b.kind] ?? 0))
    .map(
      (s) =>
        `<polygon class="k-${s.kind}" data-seg="${num(s.id)}" points="${points(s, width, height)}"><title>${esc(`${word(SEGMENT_LABELS, s.kind)} ${num(s.ord)}${s.text === null ? "" : `: ${s.text}`}`)}</title></polygon>`,
    )
    .join("");
  const img =
    src === null
      ? ""
      : `<img src="${esc(src)}" width="${num(width)}" height="${num(height)}" alt="скан ${esc(view.scan.name)}" draggable="false" onerror="this.closest('.g-scan').classList.add('img-failed')">`;
  const noImage =
    src === null
      ? `<p class="g-note">Зображення скана немає: файла ${esc(view.scan.name)}.jpg немає в сховищі сирих сканів, а адреса скана не http(s). Розмітку й транскрипцію показано без нього.</p>`
      : "";
  const failed = `<p class="g-note g-imgfail">Зображення не завантажилось${data.image?.kind === "url" ? " за адресою скана (можливо, це сторінка переглядача, а не зображення)" : ""}. Розмітку й транскрипцію показано без нього.</p>`;
  const sel = view.selected === null ? "" : ` data-sel="${num(view.selected)}"`;
  const viewport = `<div class="vp" data-sw="${num(width)}" data-sh="${num(height)}" data-share="${String(DEFAULT_WIDTH_SHARE)}"${sel}>
      <div class="vp-in" style="width:${num(width)}px;height:${num(height)}px">${img}<svg class="g-mk" viewBox="0 0 ${num(width)} ${num(height)}" width="${num(width)}" height="${num(height)}">${shape}</svg></div>
      <div class="vp-zoom"><button type="button" data-act="out" title="менше">−</button><button type="button" data-act="home" title="типовий масштаб">◎</button><button type="button" data-act="in" title="більше">+</button><button type="button" data-act="full" title="на весь екран і назад" aria-pressed="false">⛶</button></div>
      <nav class="vp-nav" aria-label="Сусідні скани">${neighbourLink(ctx, view, panel.prev, "prev")}${neighbourLink(ctx, view, panel.next, "next")}</nav>
    </div>
    <div class="vp-tools">${src === null ? "" : `<a href="${esc(src)}" target="_blank" rel="noopener">відкрити скан повністю</a>`}<span class="fine">тягніть, щоб посунути; колесо — масштаб; клік по сегменту — його блок; клік по блоку — його місце на скані; ⛶ — на весь екран; ? — гарячі клавіші</span></div>`;
  const layers = (["record", "line", "word"] as const)
    .map(
      (k) =>
        `<label><input type="checkbox" data-layer="${k}" checked> ${word(SEGMENT_LABELS, k)}</label>`,
    )
    .join("");
  const original = /^https?:\/\//iu.test(view.scan.url)
    ? ` · <a href="${esc(view.scan.url)}" target="_blank" rel="noopener">оригінал ↗</a>`
    : "";
  const body = `<div class="g-scanhead"><h2>Скан ${esc(view.scan.name)}</h2></div>
    <p class="fine">${num(width)} × ${num(height)}${original}</p>
    ${layoutPicker(ctx, view)}${noImage}
    <div class="g-scan">
      <div class="g-vpwrap">${failed}${viewport}</div>
      <aside class="g-scan-side" aria-label="Прочитане на скані"${doubtScanData(ctx, panel)}>
        <div class="g-side-head">${view.shown.length === 0 ? "" : `<span class="g-layers">${layers}</span>`}${todoNav(ctx, panel)}<button type="button" class="g-keys-open" title="гарячі клавіші" aria-haspopup="dialog">?</button><button type="button" class="g-side-toggle" aria-expanded="true" title="згорнути чи розгорнути панель">⟩</button></div>
        <div class="g-side-body">${blocksHtml(ctx, view, panel)}</div>
      </aside>
      ${keysDialog()}
    </div>`;
  return frame(caseName, `скан ${view.scan.name}`, "scans", body, STYLE + SCRIPT);
}
