// A confession list read through the Message Batches API: one request per scan, written as one
// line of a JSONL file that a submitter (an ordo plugin) sends as it is. A batch request has no
// tools, so every image the reader may need is in it: the six strips of the spread for the table
// and crops of the name column, enlarged, with the ruler of the scan's pixels and the ids of the
// lines of the model's markup. The answer is the compact notation of the scan with the text of
// its rows (src/indexing/compact.ts). Pure: the images are cut by the caller (batch-node.ts).
import type { BatchCreateParams } from "@anthropic-ai/sdk/resources/messages/batches";
import type { ContentBlockParam } from "@anthropic-ai/sdk/resources/messages/messages";
import type { MarkupLine } from "../indexing/reading-segments.ts";
import { ANSWER_LANGUAGE } from "./language.ts";

/** Effort levels of the Messages API. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type BatchEffort = (typeof EFFORTS)[number];

export const DEFAULT_BATCH_MODEL = "claude-opus-5-5";
export const DEFAULT_BATCH_EFFORT: BatchEffort = "medium";
/** Room for the thinking and the file of a full spread (60–70 rows with their texts). */
export const DEFAULT_MAX_TOKENS = 32_000;

/** The largest image the model takes without shrinking it: long edge and pixels. */
const MAX_EDGE = 2576;
const MAX_PIXELS = 3_600_000;
/** Margins of a crop, in pixels of the image sent: the ruler on the left, the ids on the right. */
const RULER = 90;
const IDS = 120;
/**
 * Scan pixels added to the name column: more on the left, where a surname written first often
 * starts before the column the reader gave (408, scan 336: 160 px), less on the right.
 */
const COLUMN_PAD_LEFT = 200;
const COLUMN_PAD_RIGHT = 80;
/** Scan pixels two neighbouring crops of a column share, so a row on the edge is whole in one. */
const CROP_OVERLAP = 150;

/** A page of a spread: its name and x range in pixels of the scan. */
export interface PageBounds {
  readonly name: string;
  readonly x0: number;
  readonly x1: number;
}

/** A line of the model's markup shown on a crop. */
export interface CropLine {
  readonly id: number;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** One image of a request: a rectangle of the scan, enlarged, with its margins and marks. */
export interface BatchCrop {
  readonly name: string;
  readonly kind: "strip" | "column" | "recheck" | "row";
  readonly page: string;
  /** The rectangle of the scan, in its pixels. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly scale: number;
  /** Size of the enlarged rectangle and the white margins beside it, in pixels of the image. */
  readonly outW: number;
  readonly outH: number;
  readonly left: number;
  readonly right: number;
  /** Lines of the model on the crop, by the centre of their height. */
  readonly lines: readonly CropLine[];
  /** Labels on the right margin at a y of the scan (the keys of the rows to read again). */
  readonly marks?: readonly { readonly y: number; readonly text: string }[];
}

export interface CropOptions {
  /** Pages of the spread; by default the left and the right half (5–50 % and 50–97 % of the width). */
  readonly pages?: Readonly<Record<string, readonly [number, number]>>;
  /** The x range of the name column of each page; without it the whole page is the column. */
  readonly cols?: Readonly<Record<string, readonly [number, number]>>;
  /** Enlargement of the strips (the table) and of the name column. */
  readonly stripZoom: number;
  readonly columnZoom: number;
  /** Lines of the latest model layout of the scan. */
  readonly lines: readonly MarkupLine[];
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** The pages of a scan: given, or the two halves of a spread. */
export function pageBounds(
  width: number,
  pages?: Readonly<Record<string, readonly [number, number]>>,
): PageBounds[] {
  if (pages !== undefined && Object.keys(pages).length > 0) {
    return Object.entries(pages).map(([name, [x0, x1]]) => {
      if (!(x0 >= 0 && x1 <= width && x1 > x0)) {
        throw new Error(`page ${name}: x ${String(x0)}–${String(x1)} is not inside the scan`);
      }
      return { name, x0, x1 };
    });
  }
  return [
    { name: "L", x0: Math.round(width * 0.05), x1: Math.round(width * 0.5) },
    { name: "R", x0: Math.round(width * 0.5), x1: Math.round(width * 0.97) },
  ];
}

function cropOf(
  base: Omit<BatchCrop, "outW" | "outH" | "lines">,
  lines: readonly MarkupLine[],
): BatchCrop {
  const shown = lines
    .filter((line) => {
      const centre = line.y + line.h / 2;
      return (
        centre >= base.y &&
        centre < base.y + base.h &&
        line.x < base.x + base.w &&
        line.x + line.w > base.x
      );
    })
    .map((line) => ({
      id: line.id,
      x0: line.x,
      x1: line.x + line.w,
      y0: line.y,
      y1: line.y + line.h,
    }));
  return {
    ...base,
    outW: Math.max(1, Math.round(base.w * base.scale)),
    outH: Math.max(1, Math.round(base.h * base.scale)),
    lines: base.kind === "column" ? shown : [],
  };
}

/**
 * The images of one scan: three overlapping strips of every page (the whole table, small) and
 * the name column of every page in crops that fit the model's largest image, enlarged.
 */
export function cropPlan(
  scan: { readonly width: number; readonly height: number },
  options: CropOptions,
): BatchCrop[] {
  const { width, height } = scan;
  if (width < 10 || height < 10) throw new Error("the scan is too small to cut");
  const top = Math.round(height * 0.05);
  const bottom = Math.round(height * 0.98);
  const span = Math.max(1, bottom - top);
  const crops: BatchCrop[] = [];
  const pages = pageBounds(width, options.pages);
  for (const page of pages) {
    // Strips: three bands with 15 % overlap, as a person cuts this form.
    const overlap = Math.round((span / 3) * 0.15);
    const step = Math.max(1, Math.round((span - overlap) / 3));
    const band = Math.min(span, step + overlap);
    const pageW = page.x1 - page.x0;
    const stripScale = Math.min(
      options.stripZoom,
      (MAX_EDGE - RULER) / pageW,
      MAX_EDGE / band,
      Math.sqrt(MAX_PIXELS / (pageW * band)),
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
            right: 0,
          },
          options.lines,
        ),
      );
    }
  }
  for (const page of pages) {
    const col = options.cols?.[page.name];
    const x0 = clamp(
      (col?.[0] ?? page.x0) - (col === undefined ? 0 : COLUMN_PAD_LEFT),
      0,
      width - 1,
    );
    const x1 = clamp(
      (col?.[1] ?? page.x1) + (col === undefined ? 0 : COLUMN_PAD_RIGHT),
      x0 + 1,
      width,
    );
    const w = x1 - x0;
    const scale = Math.min(options.columnZoom, (MAX_EDGE - RULER - IDS) / w);
    const outWidth = Math.round(w * scale) + RULER + IDS;
    const maxOut = Math.min(MAX_EDGE, Math.floor(MAX_PIXELS / outWidth));
    const chunk = Math.max(CROP_OVERLAP * 2, Math.floor(maxOut / scale));
    // As few crops as cover the column with the overlap, spread evenly: no thin crop at the end.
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
            right: IDS,
          },
          options.lines,
        ),
      );
    }
  }
  return crops;
}

function escapeXml(text: string): string {
  return text.replace(/[<>&"]/gu, (c) => `&#${String(c.charCodeAt(0))};`);
}

/**
 * The marks drawn over a crop of `outW + left + right` × `outH` pixels: on the left margin a
 * ruler of the scan's y (a tick every 50 px, the number every 100), on the right margin the id of
 * every line of the model at the height of its centre.
 */
export function overlaySvg(crop: BatchCrop): string {
  const width = crop.outW + crop.left + crop.right;
  const height = crop.outH;
  const font = `font-family="DejaVu Sans, sans-serif" font-size="22"`;
  const parts: string[] = [];
  for (let tick = Math.ceil(crop.y / 50) * 50; tick < crop.y + crop.h; tick += 50) {
    const y = Math.round((tick - crop.y) * crop.scale);
    const long = tick % 100 === 0;
    parts.push(
      `<line x1="${String(crop.left - (long ? 30 : 15))}" y1="${String(y)}" x2="${String(crop.left)}" y2="${String(y)}" stroke="red" stroke-width="3"/>`,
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
      `<text x="${String(x + 12)}" y="${String(y + 8)}" ${font} fill="blue">${escapeXml(`#${String(line.id)}`)}</text>`,
    );
  }
  for (const mark of crop.marks ?? []) {
    const y = Math.round((mark.y - crop.y) * crop.scale);
    const x = crop.left + crop.outW;
    parts.push(
      `<line x1="${String(x)}" y1="${String(y)}" x2="${String(x + 14)}" y2="${String(y)}" stroke="green" stroke-width="4"/>`,
      `<text x="${String(x + 16)}" y="${String(y + 10)}" font-family="DejaVu Sans, sans-serif" font-size="30" font-weight="bold" fill="green">${escapeXml(mark.text)}</text>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}">${parts.join("")}</svg>`;
}

/**
 * The `custom_id` of the request of a scan (the API allows `[A-Za-z0-9_-]{1,64}`): `s_` and the
 * name when it fits, otherwise `h_` and a 64-bit FNV-1a hash of the name. The acceptance maps an
 * id back by computing it for every scan of the bank.
 */
export function customIdOf(scan: string): string {
  if (/^[A-Za-z0-9-]{1,60}$/u.test(scan)) return `s_${scan}`;
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(scan)) {
    hash ^= BigInt(byte);
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return `h_${hash.toString(16).padStart(16, "0")}`;
}

/** What the reader is told before the recipe: how this request differs from a session with tools. */
export const CONFESSION_BATCH_PREFACE = `You read one scan of a confession register (a spread of the book) and return only the compact notation file of this scan: no explanations, no markdown, no \`\`\` fences.

${ANSWER_LANGUAGE}

You have no tools: everything you need is in this request. The commands of the recipe below (crops.mjs, surn.mjs, indexing.mjs, markup.mjs) are not for you: the images of the request replace strips and crops, the lists at the end replace the parish dictionaries.

Images of the request:
- Strips L1–L3 and R1–R3: the whole page top to bottom, scaled down. The red ruler on the left margin is y in pixels of the whole scan (a tick every 50, a number every 100). Take the structure of the table from the strips: sections, village headings, household numbers, counters of men and women, ages, marks.
- Crops of the name column L-1, L-2 … and R-1 …: enlarged, with the same ruler. A blue number on the right margin is the id of the model's markup line at that height (the lines are also listed in the text before the crop). Read given names, patronymics, surnames and kinship formulas from the crops, not from the strips.

The file:
- The first lines are \`scan <scan name>\` and \`year <year>\` as given in the request, then \`cols L x0 x1\` and \`cols R x0 x1\` with exactly the numbers given in the request (if none are given, find the bounds of the name column from the strips).
- The scan is read apart from its neighbours. What carries over from the previous scan is written as \`-\`: \`place -\` and \`section -\` before the first household when this scan has no village or section heading before it; \`cont -\` (or \`cont - spouse\` when the head's wife is already written on the previous scan) instead of \`cont <scan> <household>\` when the first rows of the page are household members without the head.
- Counters: give the first man and the first woman of every page their number explicitly (the serial field), leave the field empty after them; at the end of every page write \`printed <m> <f>\` with the last numbers of the page. A number the scribe skipped or repeated: that person's number explicitly and a note.
- \`y\` of a person row is from the ruler, at the height of the row. When a model line (a blue number) is at that height, add its id: \`1203#5123;H;m;…\`. No model line at that height: no \`#\`.
- After every person, a row \`= <the text of this row's name column, letter for letter>\`: kinship formula, given name, patronymic, surname, abbreviations and repeat marks as written; no counters, ages or marks. A word not made out is \`…\` in the text.
- Village and section headings, totals, signatures, margin notes: \`line <y> <text as written>\` (\`line <y>@<x0>-<x1> …\` for text outside the name column, \`line #<id> …\` for a model line).
- A page without a list (title, attestation, empty): only \`scan\`, \`year\` and \`snote\` with its content: a title verbatim, a summary with all numbers of the table and the signatures, an empty page «порожня».
- A doubt \`!\` comes only right after a person row (and after its \`=\`) and only about a word in a field of that person: given name, patronymic or surname. A doubt never concerns an empty field: a word not made out at all is an empty field, and its visible letters go into the person's note. There is no doubt about a village name or a heading: write the name as you read it.
- The \`=\` text and the person's fields are one reading: if a field has a word, the text has the same word in its place as written (abbreviated if abbreviated), not \`…\`; \`…\` only where the field is empty too.
- Write the same surname in neighbouring households (father, sons, brothers) the same way if the letters allow it; otherwise a doubt with the second spelling.
- Invent nothing: what is not visible is not in the file.`;

export interface BatchDictionaries {
  /** Surnames known in the case and the place. */
  readonly surnames: readonly string[];
  /** Other lists of spellings (given names, patronymics), each with its title, line by line. */
  readonly lists: readonly { readonly title: string; readonly lines: readonly string[] }[];
}

/** The system text of every request of the batch: the same for all, so it is cached once. */
export function batchInstructions(input: {
  readonly recipe: string;
  readonly notes?: string;
  readonly dictionaries: BatchDictionaries;
}): string {
  const parts = [CONFESSION_BATCH_PREFACE, `# Form recipe\n\n${input.recipe.trim()}`];
  if (input.notes !== undefined && input.notes.trim() !== "") {
    parts.push(`# Rules of this case\n\n${input.notes.trim()}`);
  }
  const { surnames, lists } = input.dictionaries;
  parts.push(
    surnames.length === 0
      ? "# Surnames of the case\n\nThe surname dictionary is still empty."
      : `# Surnames of the case\n\nSurnames already known in the case and the area. A word read differently but very close to one of them, by a letter or two, is most likely a misreading: read the crop again. Do not force a word to fit the dictionary: a village has similar but different surnames.\n\n${surnames.join(", ")}`,
  );
  for (const list of lists) {
    if (list.lines.length === 0) continue;
    parts.push(`# ${list.title}\n\n${list.lines.join("\n")}`);
  }
  return parts.join("\n\n");
}

/** One image of a request with its bytes (JPEG). */
export interface CutImage {
  readonly crop: BatchCrop;
  readonly bytes: Uint8Array;
}

function range(a: number, b: number): string {
  return `${String(Math.round(a))}–${String(Math.round(b))}`;
}

/** The user message of one scan: what the scan is, every image with its caption, the task. */
export function scanContent(input: {
  readonly scan: string;
  readonly width: number;
  readonly height: number;
  readonly year?: number;
  readonly pages: readonly PageBounds[];
  readonly cols?: Readonly<Record<string, readonly [number, number]>>;
  readonly modelLines: number;
  readonly images: readonly CutImage[];
}): ContentBlockParam[] {
  const cols = input.pages
    .map((page) => {
      const col = input.cols?.[page.name];
      return col === undefined
        ? undefined
        : `cols ${page.name} ${String(col[0])} ${String(col[1])}`;
    })
    .filter((line) => line !== undefined);
  const head = [
    `Scan «${input.scan}», ${String(input.width)}×${String(input.height)} pixels.`,
    input.year === undefined
      ? "Take the year of the document from its title."
      : `Year: year ${String(input.year)}.`,
    `Pages: ${input.pages.map((p) => `${p.name} x ${range(p.x0, p.x1)}`).join(", ")}.`,
    cols.length === 0
      ? "The bounds of the name column are not given: find them from the strips and write cols for every page."
      : `Name column (write these lines in the file): ${cols.join("; ")}.`,
    input.modelLines === 0
      ? "This scan has no model markup: write no #id."
      : `Model markup: ${String(input.modelLines)} lines; their ids are the blue numbers on the right margin of the crops.`,
  ].join("\n");
  const content: ContentBlockParam[] = [{ type: "text", text: head }];
  for (const { crop, bytes } of input.images) {
    const where = `x ${range(crop.x, crop.x + crop.w)}, y ${range(crop.y, crop.y + crop.h)}, scale ${String(Math.round(crop.scale * 100))} %`;
    const caption =
      crop.kind === "strip"
        ? `Strip ${crop.name}: page ${crop.page}, ${where}.`
        : `Crop ${crop.name}: name column of page ${crop.page}, ${where}.${
            crop.lines.length === 0
              ? ""
              : ` Model lines: ${crop.lines.map((l) => `#${String(l.id)} y ${range(l.y0, l.y1)} x ${range(l.x0, l.x1)}`).join("; ")}.`
          }`;
    content.push(
      { type: "text", text: caption },
      {
        type: "image",
        source: {
          type: "base64",
          media_type: "image/jpeg",
          data: Buffer.from(bytes).toString("base64"),
        },
      },
    );
  }
  content.push({
    type: "text",
    text: `Return the compact notation file of scan «${input.scan}» and nothing else.`,
  });
  return content;
}

/** One line of the requests file: exactly a request object of the Message Batches API. */
export function batchRequest(input: {
  readonly scan: string;
  readonly model: string;
  readonly effort: BatchEffort;
  readonly maxTokens: number;
  readonly system: string;
  readonly content: ContentBlockParam[];
}): BatchCreateParams.Request {
  return {
    custom_id: customIdOf(input.scan),
    params: {
      model: input.model,
      max_tokens: input.maxTokens,
      thinking: { type: "adaptive" },
      output_config: { effort: input.effort },
      // The same text in every request of the batch: cached for an hour, as a batch can take long.
      system: [
        { type: "text", text: input.system, cache_control: { type: "ephemeral", ttl: "1h" } },
      ],
      messages: [{ role: "user", content: input.content }],
    },
  };
}
