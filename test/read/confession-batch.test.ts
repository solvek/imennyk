// The requests of a batch of confession scans: the images of a scan, the marks drawn on them,
// the custom ids, the instructions and the request object of the Message Batches API.
import type { BatchCreateParams } from "@anthropic-ai/sdk/resources/messages/batches";
import { describe, expect, it } from "vitest";
import {
  CONFESSION_BATCH_PREFACE,
  batchInstructions,
  batchRequest,
  cropPlan,
  customIdOf,
  overlaySvg,
  pageBounds,
  scanContent,
} from "../../src/read/confession-batch.ts";

const SPREAD = { width: 6000, height: 4600 };
const LINES = [
  { id: 11, ord: 1, x: 1100, y: 1000, w: 1000, h: 90 },
  { id: 12, ord: 2, x: 1100, y: 1100, w: 1000, h: 90 },
  { id: 13, ord: 3, x: 3700, y: 1000, w: 900, h: 90 },
];

describe("cropPlan", () => {
  const crops = cropPlan(SPREAD, {
    cols: { L: [1150, 2050], R: [3700, 4650] },
    stripZoom: 0.6,
    columnZoom: 1.75,
    lines: LINES,
  });

  it("gives three strips of each page and covers the name column from top to bottom", () => {
    expect(crops.filter((c) => c.kind === "strip").map((c) => c.name)).toEqual([
      "L1",
      "L2",
      "L3",
      "R1",
      "R2",
      "R3",
    ]);
    for (const page of ["L", "R"]) {
      const column = crops.filter((c) => c.kind === "column" && c.page === page);
      expect(column.length).toBeGreaterThan(1);
      // Spread evenly: every crop of the column is as tall as the others, none a thin rest.
      expect(new Set(column.map((c) => c.h)).size).toBe(1);
      expect(column[0]?.y).toBe(230);
      expect((column.at(-1)?.y ?? 0) + (column.at(-1)?.h ?? 0)).toBe(4508);
      // Neighbours overlap, so no row falls between two crops.
      column.slice(1).forEach((crop, i) => {
        const before = column[i];
        expect(crop.y).toBeLessThan((before?.y ?? 0) + (before?.h ?? 0));
      });
    }
    const left = crops.find((c) => c.name === "L-1");
    expect(left).toMatchObject({ x: 1090, w: 1020, scale: 1.75 });
  });

  it("keeps every image inside the largest the model takes", () => {
    for (const crop of crops) {
      const width = crop.outW + crop.left + crop.right;
      expect(Math.max(width, crop.outH)).toBeLessThanOrEqual(2576);
      expect(width * crop.outH).toBeLessThanOrEqual(3_600_000);
    }
  });

  it("names on a crop of the column the lines of the model whose centre it holds", () => {
    const first = crops.find((c) => c.name === "L-1");
    expect(first?.lines.map((l) => l.id)).toEqual([11, 12]);
    expect(crops.find((c) => c.name === "R-1")?.lines.map((l) => l.id)).toEqual([13]);
    expect(crops.filter((c) => c.kind === "strip").every((c) => c.lines.length === 0)).toBe(true);
  });

  it("takes the whole page as the column when no column is given, smaller", () => {
    const plain = cropPlan(SPREAD, { stripZoom: 0.6, columnZoom: 1.75, lines: [] });
    const first = plain.find((c) => c.name === "L-1");
    expect(first?.x).toBe(300);
    expect(first?.w).toBe(2700);
    expect(first?.scale).toBeLessThan(1);
  });

  it("refuses pages outside the scan", () => {
    expect(() => pageBounds(6000, { P: [0, 7000] })).toThrow(/not inside the scan/);
    expect(pageBounds(2400, { P: [0, 2400] })).toEqual([{ name: "P", x0: 0, x1: 2400 }]);
  });
});

describe("overlaySvg", () => {
  it("draws the ruler of the scan's y and the ids of the lines", () => {
    const crop = cropPlan(SPREAD, {
      cols: { L: [1150, 2050] },
      stripZoom: 0.6,
      columnZoom: 1.75,
      lines: LINES,
    }).find((c) => c.name === "L-1");
    if (crop === undefined) throw new Error("no crop");
    const svg = overlaySvg(crop);
    expect(svg).toMatch(/^<svg [^>]*width="\d+" height="\d+">/u);
    expect(svg).toContain(">300</text>");
    expect(svg).toContain(">1000</text>");
    expect(svg).toContain(">#11</text>");
    expect(svg).toContain(">#12</text>");
  });
});

describe("customIdOf", () => {
  it("keeps a plain name and hashes any other into the pattern of the API", () => {
    expect(customIdOf("100")).toBe("s_100");
    const odd = customIdOf("Скан 7.jpg");
    expect(odd).toMatch(/^h_[0-9a-f]{16}$/u);
    expect(customIdOf("Скан 7.jpg")).toBe(odd);
    expect(customIdOf("Скан 8.jpg")).not.toBe(odd);
    expect(customIdOf("x".repeat(70))).toMatch(/^h_/u);
  });
});

describe("the request of a scan", () => {
  const system = batchInstructions({
    recipe: "# Сповідні відомості\nрецепт",
    notes: "правила справи",
    dictionaries: {
      surnames: ["Сидоренко", "Мельникъ"],
      lists: [{ title: "Імена", lines: ["Иванъ|m|120"] }],
    },
  });

  it("puts the preface, the recipe, the rules of the case and the dictionaries into the instructions", () => {
    expect(system.startsWith(CONFESSION_BATCH_PREFACE)).toBe(true);
    expect(system).toContain("# Рецепт форми\n\n# Сповідні відомості\nрецепт");
    expect(system).toContain("# Правила цієї справи\n\nправила справи");
    expect(system).toContain("Сидоренко, Мельникъ");
    expect(system).toContain("# Імена\n\nИванъ|m|120");
  });

  it("is a request object of the Message Batches API with the images and their captions", () => {
    const crops = cropPlan(SPREAD, {
      cols: { L: [1150, 2050], R: [3700, 4650] },
      stripZoom: 0.6,
      columnZoom: 1.75,
      lines: LINES,
    });
    const content = scanContent({
      scan: "100",
      width: SPREAD.width,
      height: SPREAD.height,
      year: 1912,
      pages: pageBounds(SPREAD.width),
      cols: { L: [1150, 2050], R: [3700, 4650] },
      modelLines: LINES.length,
      images: crops.map((crop) => ({ crop, bytes: new Uint8Array([0xff, 0xd8, 0xff]) })),
    });
    const request: BatchCreateParams.Request = batchRequest({
      scan: "100",
      model: "claude-opus-5-5",
      effort: "medium",
      maxTokens: 32000,
      system,
      content,
    });
    const line: unknown = JSON.parse(JSON.stringify(request));
    expect(line).toMatchObject({
      custom_id: "s_100",
      params: {
        model: "claude-opus-5-5",
        max_tokens: 32000,
        thinking: { type: "adaptive" },
        output_config: { effort: "medium" },
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral", ttl: "1h" } }],
        messages: [{ role: "user" }],
      },
    });
    expect(Object.keys(request)).toEqual(["custom_id", "params"]);
    const blocks = request.params.messages[0]?.content;
    if (!Array.isArray(blocks)) throw new Error("no blocks");
    expect(blocks.filter((b) => b.type === "image")).toHaveLength(crops.length);
    const texts = blocks.flatMap((b) => (b.type === "text" ? [b.text] : []));
    expect(texts[0]).toContain("cols L 1150 2050; cols R 3700 4650");
    expect(texts[0]).toContain("year 1912");
    expect(texts.some((t) => t.startsWith("Вирізка L-1:") && t.includes("#11 y 1000–1090"))).toBe(
      true,
    );
    expect(texts.at(-1)).toBe("Поверни файл компактної нотації скана «100» і нічого більше.");
  });
});
