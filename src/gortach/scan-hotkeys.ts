// The hot keys of the page of a scan and the look of the image they change. The keys, the look, the turn and the
// viewport are shared with the read-only viewer of Predok: they live in the shared library
// (`@predok/commons/scan-viewer/look.mjs`, github.com/solvek/predok-commons); this file keeps their import path and
// adds the help of Gortach, which has the keys of its editing on top of the keys of the viewer.
import { coreKeys } from "@predok/commons/scan-viewer/core.mjs";

export {
  adjustLook,
  hotkeyAction,
  lookFilter,
  PLAIN_LOOK,
  readLook,
  turnBox,
  turnTransform,
  type HotkeyAction,
  type KeyPress,
  type Look,
} from "@predok/commons/scan-viewer/look.mjs";

/** The keys of Gortach beyond the viewer: scans, doubts and the editing of a block. */
const GORTACH_KEYS: readonly (readonly [string, string])[] = [
  ["←", "попередній скан"],
  ["→", "наступний скан"],
  ["Ctrl + ←", "попередній блок із відкритим сумнівом, хоч на іншому скані"],
  ["Ctrl + →", "наступний блок із відкритим сумнівом, хоч на іншому скані"],
  ["Space", "перевірено людиною: усі люди блоку (або зняти з усіх)"],
  ["Enter", "правити ім'я людини блоку; у редакторі — зберегти й позначити перевіреною"],
  ["Tab", "у редакторі — наступне поле (текст виділяється)"],
  ["Esc", "закрити редактор чи цю підказку"],
];

/** The hot keys of the page of a scan as the help lists them: the viewer's, then Gortach's. */
export const HOTKEYS: readonly { readonly keys: string; readonly what: string }[] = [
  ...coreKeys("uk"),
  ...GORTACH_KEYS,
].map(([keys, what]) => ({ keys, what }));
