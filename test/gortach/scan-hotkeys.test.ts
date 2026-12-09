// The hot keys of the page of a scan in Gortach and the look of the image they change. Fictional
// scans only.
import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { scanImage, scanView } from "../../src/gortach/browse.ts";
import { scanPanel } from "../../src/gortach/scan-blocks.ts";
import {
  adjustLook,
  HOTKEYS,
  hotkeyAction,
  lookFilter,
  PLAIN_LOOK,
  readLook,
  turnBox,
  turnTransform,
  type KeyPress,
} from "../../src/gortach/scan-hotkeys.ts";
import { esc } from "../../src/gortach/html.ts";
import { scanPage } from "../../src/gortach/scan-page.ts";
import { openCaseDb } from "../../src/indexing/db.ts";
import { fillMarkupCase } from "./browse-fixture.ts";

const press = (code: string, key: string, mods: Partial<KeyPress> = {}): KeyPress => ({
  code,
  key,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe("hotkeyAction", () => {
  it("reads the keys of the viewer of FamilySearch", () => {
    const ctrl = { ctrlKey: true };
    const ctrlShift = { ctrlKey: true, shiftKey: true };
    const shift = { shiftKey: true };
    expect(hotkeyAction(press("Slash", "/", ctrl))).toBe("invert");
    expect(hotkeyAction(press("KeyK", "k", ctrl))).toBe("brighter");
    expect(hotkeyAction(press("KeyJ", "j", ctrl))).toBe("darker");
    expect(hotkeyAction(press("KeyK", "K", ctrlShift))).toBe("more-contrast");
    expect(hotkeyAction(press("KeyJ", "J", ctrlShift))).toBe("less-contrast");
    expect(hotkeyAction(press("Equal", "="))).toBe("zoom-in");
    expect(hotkeyAction(press("Equal", "+", shift))).toBe("zoom-in");
    expect(hotkeyAction(press("NumpadAdd", "+"))).toBe("zoom-in");
    expect(hotkeyAction(press("Minus", "-"))).toBe("zoom-out");
    expect(hotkeyAction(press("KeyR", "R", shift))).toBe("turn");
    expect(hotkeyAction(press("ArrowUp", "ArrowUp", shift))).toBe("pan-up");
    expect(hotkeyAction(press("ArrowDown", "ArrowDown", shift))).toBe("pan-down");
    expect(hotkeyAction(press("ArrowLeft", "ArrowLeft", shift))).toBe("pan-left");
    expect(hotkeyAction(press("ArrowRight", "ArrowRight", shift))).toBe("pan-right");
    expect(hotkeyAction(press("KeyD", "D", shift))).toBe("download");
    expect(hotkeyAction(press("ArrowLeft", "ArrowLeft"))).toBe("prev-scan");
    expect(hotkeyAction(press("ArrowRight", "ArrowRight"))).toBe("next-scan");
  });

  it("reads the keys of the blocks and the help", () => {
    expect(hotkeyAction(press("ArrowUp", "ArrowUp"))).toBe("prev-block");
    expect(hotkeyAction(press("ArrowDown", "ArrowDown"))).toBe("next-block");
    expect(hotkeyAction(press("Space", " "))).toBe("check");
    expect(hotkeyAction(press("Enter", "Enter"))).toBe("edit");
    expect(hotkeyAction(press("NumpadEnter", "Enter"))).toBe("edit");
    expect(hotkeyAction(press("ArrowLeft", "ArrowLeft", { ctrlKey: true }))).toBe("prev-doubt");
    expect(hotkeyAction(press("ArrowRight", "ArrowRight", { ctrlKey: true }))).toBe("next-doubt");
    expect(hotkeyAction(press("ArrowRight", "ArrowRight", { metaKey: true }))).toBe("next-doubt");
    expect(
      hotkeyAction(press("ArrowRight", "ArrowRight", { ctrlKey: true, shiftKey: true })),
    ).toBeNull();
    expect(hotkeyAction(press("Slash", "?", { shiftKey: true }))).toBe("help");
    expect(hotkeyAction(press("Slash", "/", { shiftKey: true }))).toBe("help");
    // «?» on the Ukrainian layout is Shift+7.
    expect(hotkeyAction(press("Digit7", "?", { shiftKey: true }))).toBe("help");
  });

  it("reads letters by the physical key, so a Ukrainian layout works too", () => {
    expect(hotkeyAction(press("KeyK", "л", { ctrlKey: true }))).toBe("brighter");
    expect(hotkeyAction(press("KeyR", "К", { shiftKey: true }))).toBe("turn");
    expect(hotkeyAction(press("Slash", ".", { ctrlKey: true }))).toBe("invert");
  });

  it("takes Cmd for Ctrl, and leaves other keys and Alt to the browser", () => {
    expect(hotkeyAction(press("KeyK", "k", { metaKey: true }))).toBe("brighter");
    expect(hotkeyAction(press("KeyK", "k", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(hotkeyAction(press("ArrowLeft", "ArrowLeft", { altKey: true }))).toBeNull();
    expect(hotkeyAction(press("KeyR", "r"))).toBeNull();
    expect(hotkeyAction(press("KeyD", "d"))).toBeNull();
    expect(hotkeyAction(press("Equal", "=", { ctrlKey: true }))).toBeNull();
    expect(hotkeyAction(press("Slash", "?", { ctrlKey: true, shiftKey: true }))).toBeNull();
  });
});

describe("the look of the image", () => {
  it("steps brightness and contrast by 0.1 between 0.2 and 3", () => {
    let look = PLAIN_LOOK;
    look = adjustLook(adjustLook(look, "brighter"), "brighter");
    expect(look.brightness).toBe(1.2);
    look = adjustLook(look, "less-contrast");
    expect(look.contrast).toBe(0.9);
    for (let i = 0; i < 40; i++) look = adjustLook(look, "brighter");
    expect(look.brightness).toBe(3);
    for (let i = 0; i < 40; i++) look = adjustLook(look, "darker");
    expect(look.brightness).toBe(0.2);
    for (let i = 0; i < 40; i++) look = adjustLook(look, "more-contrast");
    expect(look.contrast).toBe(3);
  });

  it("inverts and turns by quarters, and leaves the look for other actions", () => {
    const inverted = adjustLook(PLAIN_LOOK, "invert");
    expect(inverted.invert).toBe(true);
    expect(adjustLook(inverted, "invert").invert).toBe(false);
    let look = PLAIN_LOOK;
    for (const turns of [1, 2, 3, 0]) {
      look = adjustLook(look, "turn");
      expect(look.turns).toBe(turns);
    }
    expect(adjustLook(look, "zoom-in")).toBe(look);
  });

  it("is a filter on the image only when it is not plain", () => {
    expect(lookFilter(PLAIN_LOOK)).toBe("");
    expect(lookFilter({ invert: true, brightness: 1.2, contrast: 0.8, turns: 1 })).toBe(
      "invert(1) brightness(1.2) contrast(0.8)",
    );
    expect(lookFilter({ ...PLAIN_LOOK, turns: 2 })).toBe("");
  });

  it("is read back from the session, and anything else is the plain look", () => {
    const look = { invert: true, brightness: 1.5, contrast: 0.7, turns: 3 };
    expect(readLook(JSON.stringify(look))).toEqual(look);
    for (const text of [
      null,
      "",
      "not json",
      "null",
      "[]",
      JSON.stringify({ ...look, turns: 4 }),
      JSON.stringify({ ...look, brightness: 9 }),
      JSON.stringify({ ...look, contrast: "1" }),
      JSON.stringify({ ...look, invert: 1 }),
    ])
      expect(readLook(text)).toEqual(PLAIN_LOOK);
  });
});

describe("the turn of a scan", () => {
  const W = 600;
  const H = 400;
  const box: [number, number, number, number] = [10, 20, 30, 40];

  it("moves a box into the frame of the turned scan", () => {
    expect(turnBox(box, 0, W, H)).toEqual(box);
    expect(turnBox(box, 1, W, H)).toEqual([H - 20 - 40, 10, 40, 30]);
    expect(turnBox(box, 2, W, H)).toEqual([W - 10 - 30, H - 20 - 40, 30, 40]);
    expect(turnBox(box, 3, W, H)).toEqual([20, W - 10 - 30, 40, 30]);
  });

  it("keeps the turned scan in its own frame: the corners stay inside", () => {
    for (const turns of [1, 2, 3]) {
      const [x, y, w, h] = turnBox([0, 0, W, H], turns, W, H);
      expect([x, y]).toEqual([0, 0]);
      expect([w, h]).toEqual(turns === 2 ? [W, H] : [H, W]);
    }
  });

  it("turns back with the remaining quarters over the turned size", () => {
    const point: [number, number, number, number] = [123, 45, 0, 0];
    for (const turns of [0, 1, 2, 3]) {
      const turned = turnBox(point, turns, W, H);
      const odd = turns % 2 === 1;
      expect(turnBox(turned, (4 - turns) % 4, odd ? H : W, odd ? W : H)).toEqual(point);
    }
  });

  it("is a CSS transform that matches turnBox", () => {
    expect(turnTransform(0, W, H)).toBe("");
    expect(turnTransform(1, W, H)).toBe("translate(400px,0px) rotate(90deg)");
    expect(turnTransform(2, W, H)).toBe("translate(600px,400px) rotate(180deg)");
    expect(turnTransform(3, W, H)).toBe("translate(0px,600px) rotate(270deg)");
    // rotate(90deg) maps (x, y) to (−y, x); the translation then gives what turnBox gives.
    const [x, y] = [10, 20];
    expect([H + -y, x]).toEqual(turnBox([x, y, 0, 0], 1, W, H).slice(0, 2));
  });
});

describe("the page of a scan", () => {
  const html = (): string => {
    const db = openCaseDb(":memory:");
    const ids = fillMarkupCase(db);
    const view = scanView(db, ids.scans.n1, { version: undefined, segment: undefined });
    return scanPage({
      caseName: "case",
      view,
      image: scanImage(view.scan, () => false),
      panel: scanPanel(db, view, ids.run),
      run: null,
    });
  };

  it("has the help button on the panel and the dialog with every hot key", () => {
    const page = html();
    expect(page).toMatch(/<div class="g-side-head">.*class="g-keys-open"[^>]*>\?<\/button>/su);
    expect(page).toContain('<dialog class="g-keys"');
    for (const key of HOTKEYS) expect(page).toContain(esc(key.what));
    expect(page).toContain('data-look="plain"');
    expect(page).toContain("? — гарячі клавіші");
  });

  it("puts the functions of the keys into a script that parses", () => {
    const page = html();
    const start = page.lastIndexOf("<script>", page.indexOf("const homeView"));
    const source = page.slice(start + "<script>".length, page.indexOf("</script>", start));
    for (const fn of [
      "hotkeyAction",
      "adjustLook",
      "lookFilter",
      "readLook",
      "turnBox",
      "turnTransform",
    ])
      expect(source).toContain(`const ${fn} = function ${fn}(`);
    expect(source).not.toContain("__name");
    // Compiled, never run: the script of the page is valid JavaScript.
    expect(() => new Script(source)).not.toThrow();
  });
});
