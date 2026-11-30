// Draws ground truth (green) and one result (red) over a page, for eyeballing.
// Usage: tsx src/overlay-cli.ts <page.jpg> <gt.json> <result.json> <out.png> [kraken]
import { readFileSync } from "node:fs";
import sharp from "sharp";
import { z } from "zod";

const [jpg, gtPath, resPath, out, mode] = process.argv.slice(2);
if (jpg === undefined || gtPath === undefined || resPath === undefined || out === undefined) throw new Error("usage");
const P = z.object({ x: z.number(), y: z.number() });
const gt = z.object({ width: z.number(), height: z.number(), lines: z.array(z.object({ polygon: z.array(P) })) }).parse(JSON.parse(readFileSync(gtPath, "utf8")));
const W = 1200;
const H = Math.round((W * gt.height) / gt.width);
const path = (pts: readonly { x: number; y: number }[], color: string): string =>
  `<polygon points='${pts.map((p) => `${(p.x * W).toFixed(1)},${(p.y * H).toFixed(1)}`).join(" ")}' fill='none' stroke='${color}' stroke-width='1.2'/>`;
let polys: { x: number; y: number }[][];
if (mode === "kraken") {
  const k = z.object({ lines: z.array(z.object({ boundary: z.array(z.tuple([z.number(), z.number()])).nullable() })) }).parse(JSON.parse(readFileSync(resPath, "utf8")));
  polys = k.lines.map((l) => (l.boundary ?? []).map(([x, y]) => ({ x: x / gt.width, y: y / gt.height })));
} else {
  const r = z.object({ segments: z.array(z.object({ kind: z.string(), polygon: z.array(P) })) }).parse(JSON.parse(readFileSync(resPath, "utf8")));
  polys = r.segments.filter((s) => s.kind === "line").map((s) => s.polygon);
}
const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}'>${gt.lines.map((l) => path(l.polygon, "#0a0")).join("")}${polys.map((p) => path(p, "#d00")).join("")}</svg>`;
await sharp(jpg).resize(W, H).composite([{ input: Buffer.from(svg) }]).png().toFile(out);
