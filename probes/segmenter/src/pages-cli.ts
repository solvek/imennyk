// Renders the fictional test pages and their ground truth into a folder outside the repository.
// Usage: pnpm pages <out-dir>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { allPages, type PageSpec } from "./pages.ts";
import type { Point } from "./segmenter.ts";

export interface GtLine {
  readonly id: string;
  readonly cell: string | null;
  readonly polygon: Point[];
  readonly baseline: Point[];
}

const out = process.argv[2];
if (out === undefined) throw new Error("usage: pages <out-dir>");
mkdirSync(out, { recursive: true });

function wrapSkew(svg: string, p: PageSpec): string {
  if (p.skew === 0) return svg;
  return svg
    .replace("<g filter=", `<g transform='rotate(${p.skew} ${p.width / 2} ${p.height / 2})'><g filter=`)
    .replace(/<\/svg>$/, "</g></svg>");
}

async function render(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg), { density: 72 }).greyscale().raw().toBuffer();
}

for (const p of allPages()) {
  const textOnly = p.inkSvg.replace(/<line [^>]*\/>/g, "");
  const clean = await render(textOnly);
  const rad = (p.skew * Math.PI) / 180;
  const rot = (x: number, y: number): Point => {
    const dx = x - p.width / 2;
    const dy = y - p.height / 2;
    return {
      x: (p.width / 2 + dx * Math.cos(rad) - dy * Math.sin(rad)) / p.width,
      y: (p.height / 2 + dx * Math.sin(rad) + dy * Math.cos(rad)) / p.height,
    };
  };
  const lines: GtLine[] = [];
  p.bands.forEach((b, i) => {
    const ya = Math.max(0, Math.floor(b.baseline - 1.05 * b.size));
    const yb = Math.min(p.height - 1, Math.ceil(b.baseline + 0.5 * b.size));
    const xa = Math.max(0, Math.floor(b.x0 - 12));
    const xb = Math.min(p.width - 1, Math.ceil(b.x1 + 6));
    let x0 = Infinity;
    let x1 = -1;
    let y0 = Infinity;
    let y1 = -1;
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        if ((clean[y * p.width + x] ?? 255) < 128) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < 0) return;
    lines.push({
      id: `g${i}`,
      cell: b.cell ?? null,
      polygon: [rot(x0, y0), rot(x1, y0), rot(x1, y1), rot(x0, y1)],
      baseline: [rot(x0, b.baseline), rot(x1, b.baseline)],
    });
  });

  const ink = await render(wrapSkew(p.inkSvg, p));
  // Paper: warm, uneven, with stains; ink: dark brown, slightly faded and blurred.
  const r = (() => {
    let s = p.width * 31 + p.height;
    return () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  })();
  const rgb = Buffer.alloc(p.width * p.height * 3);
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const k = y * p.width + x;
      const a = 1 - (ink[k] ?? 255) / 255;
      const shade = 0.93 + 0.05 * Math.sin(x / 310 + y / 470) + 0.04 * (r() - 0.5);
      const fade = 0.75 + 0.2 * Math.sin(x / 900 + y / 1300);
      const ia = a * fade;
      rgb[k * 3] = Math.round((233 * shade) * (1 - ia) + 58 * ia);
      rgb[k * 3 + 1] = Math.round((221 * shade) * (1 - ia) + 42 * ia);
      rgb[k * 3 + 2] = Math.round((196 * shade) * (1 - ia) + 30 * ia);
    }
  }
  await sharp(rgb, { raw: { width: p.width, height: p.height, channels: 3 } })
    .blur(0.8)
    .jpeg({ quality: 85 })
    .toFile(join(out, `${p.id}.jpg`));
  writeFileSync(join(out, `${p.id}.gt.json`), JSON.stringify({ page: p.id, kind: p.kind, width: p.width, height: p.height, lines }, null, 1));
  console.log(`${p.id}: ${p.width}x${p.height}, ${lines.length} lines`);
}
