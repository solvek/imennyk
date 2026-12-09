// The hot keys of the page of a scan (as in the viewer of FamilySearch, and keys for the blocks)
// and the look of the image they change: brightness, contrast, inversion and a turn by quarters.
// Pure functions that run in the browser as well: scan-page.ts puts their source into the page, so
// each uses nothing outside itself.

/** What a key does on the page of a scan. */
export type HotkeyAction =
  | "invert"
  | "brighter"
  | "darker"
  | "more-contrast"
  | "less-contrast"
  | "zoom-in"
  | "zoom-out"
  | "turn"
  | "pan-up"
  | "pan-down"
  | "pan-left"
  | "pan-right"
  | "download"
  | "prev-scan"
  | "next-scan"
  | "prev-block"
  | "next-block"
  | "prev-doubt"
  | "next-doubt"
  | "check"
  | "edit"
  | "help";

/** A key press as the browser gives it: `code` is the physical key, `key` what it types. */
export interface KeyPress {
  readonly code: string;
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/**
 * The action of a key press, or null. Letters are read by the physical key (`code`), so the keys
 * work in any keyboard layout; `?` is read by what it types, since its key differs by layout.
 */
export function hotkeyAction(e: KeyPress): HotkeyAction | null {
  if (e.altKey) return null;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl) {
    if (e.code === "Slash" && !e.shiftKey) return "invert";
    if (e.code === "ArrowLeft" && !e.shiftKey) return "prev-doubt";
    if (e.code === "ArrowRight" && !e.shiftKey) return "next-doubt";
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

/** How the image of a scan is shown: CSS filters and a turn clockwise by `turns` quarters. */
export interface Look {
  readonly invert: boolean;
  readonly brightness: number;
  readonly contrast: number;
  readonly turns: number;
}

/** The image as it is. */
export const PLAIN_LOOK: Look = { invert: false, brightness: 1, contrast: 1, turns: 0 };

/**
 * The look after an action: brightness and contrast by steps of 0.1 between 0.2 and 3, inversion
 * on and off, a quarter turn clockwise. Other actions leave the look as it is.
 */
export function adjustLook(look: Look, action: string): Look {
  const by =
    action === "brighter" || action === "more-contrast"
      ? 0.1
      : action === "darker" || action === "less-contrast"
        ? -0.1
        : 0;
  const part = action === "brighter" || action === "darker" ? "brightness" : "contrast";
  if (by !== 0) {
    const level = Math.min(3, Math.max(0.2, Math.round((look[part] + by) * 10) / 10));
    return part === "brightness" ? { ...look, brightness: level } : { ...look, contrast: level };
  }
  if (action === "invert") return { ...look, invert: !look.invert };
  if (action === "turn") return { ...look, turns: (look.turns + 1) % 4 };
  return look;
}

/** The CSS filter of the image for a look; empty for the image as it is. */
export function lookFilter(look: Look): string {
  const parts: string[] = [];
  if (look.invert) parts.push("invert(1)");
  if (look.brightness !== 1) parts.push(`brightness(${String(look.brightness)})`);
  if (look.contrast !== 1) parts.push(`contrast(${String(look.contrast)})`);
  return parts.join(" ");
}

/**
 * A look kept as text (in the storage of the browser session), or the plain look when the text is
 * missing or is not a look.
 */
export function readLook(text: string | null): Look {
  const plain: Look = { invert: false, brightness: 1, contrast: 1, turns: 0 };
  if (text === null) return plain;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return plain;
  }
  if (typeof value !== "object" || value === null) return plain;
  const v: Record<string, unknown> = { ...value };
  const { invert, brightness, contrast, turns } = v;
  if (typeof invert !== "boolean" || typeof brightness !== "number" || typeof contrast !== "number")
    return plain;
  if (brightness < 0.2 || brightness > 3 || contrast < 0.2 || contrast > 3) return plain;
  if (turns !== 0 && turns !== 1 && turns !== 2 && turns !== 3) return plain;
  return { invert, brightness, contrast, turns };
}

/**
 * A box (x, y, w, h) of a scan `width` × `height` in the frame of the scan turned clockwise by
 * `turns` quarters, whose top left corner is the top left corner of the turned scan. A box of
 * size 0 is a point. The way back is `turns` = (4 − turns) % 4 over the turned size.
 */
export function turnBox(
  box: readonly [number, number, number, number],
  turns: number,
  width: number,
  height: number,
): [number, number, number, number] {
  const [x, y, w, h] = box;
  switch (((turns % 4) + 4) % 4) {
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

/** The CSS transform that turns a scan `width` × `height` as `turnBox` does; empty for no turn. */
export function turnTransform(turns: number, width: number, height: number): string {
  switch (((turns % 4) + 4) % 4) {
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

/** The hot keys of the page of a scan as the help lists them. */
export const HOTKEYS: readonly { readonly keys: string; readonly what: string }[] = [
  { keys: "Ctrl + /", what: "інвертувати кольори зображення" },
  { keys: "Ctrl + K", what: "збільшити яскравість" },
  { keys: "Ctrl + J", what: "зменшити яскравість" },
  { keys: "Ctrl + Shift + K", what: "збільшити контраст" },
  { keys: "Ctrl + Shift + J", what: "зменшити контраст" },
  { keys: "=", what: "збільшити масштаб" },
  { keys: "-", what: "зменшити масштаб" },
  { keys: "Shift + R", what: "повернути скан праворуч" },
  { keys: "Shift + ↑ ↓ ← →", what: "посунути скан" },
  { keys: "Shift + D", what: "завантажити зображення" },
  { keys: "←", what: "попередній скан" },
  { keys: "→", what: "наступний скан" },
  { keys: "↑", what: "попередній блок (з першого — останній блок попереднього скана)" },
  { keys: "↓", what: "наступний блок (з останнього — перший блок наступного скана)" },
  { keys: "Ctrl + ←", what: "попередній блок із відкритим сумнівом, хоч на іншому скані" },
  { keys: "Ctrl + →", what: "наступний блок із відкритим сумнівом, хоч на іншому скані" },
  { keys: "Space", what: "перевірено людиною: усі люди блоку (або зняти з усіх)" },
  {
    keys: "Enter",
    what: "правити ім'я людини блоку; у редакторі — зберегти й позначити перевіреною",
  },
  { keys: "Tab", what: "у редакторі — наступне поле (текст виділяється)" },
  { keys: "Esc", what: "закрити редактор чи цю підказку" },
  { keys: "?", what: "ця підказка" },
];
