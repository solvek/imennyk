// Fictional test pages for the probe: SVG of the ink layer plus the bands where each text line
// lies, so that the ground truth can be measured from the rendered ink. All names are invented.

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const pick = <T>(r: Rand, xs: readonly T[]): T => {
  const x = xs[Math.floor(r() * xs.length)];
  if (x === undefined) throw new Error("empty list");
  return x;
};

const FIRST_M = ["Іван", "Петро", "Василь", "Михайло", "Григорій", "Стефан", "Андрій", "Теодор", "Яків", "Онуфрій", "Дмитро", "Лука"];
const FIRST_F = ["Марія", "Анна", "Параскева", "Євдокія", "Тетяна", "Ксенія", "Агафія", "Пелагея", "Мотрона", "Ірина", "Феодосія"];
const SYL = ["Бо", "ри", "ла", "ве", "ден", "ко", "ста", "ну", "ми", "ро", "па", "ще", "ту", "го", "лі", "ва"];
const END = ["чук", "енко", "ишин", "ак", "ич", "ук", "ський", "ець", "ан"];
const VILLAGES = ["Вербівці", "Кам'янка", "Дубрівка", "Залісся", "Ставище", "Береги", "Липовець"];
const WORDS = (
  "і що в на року того місяця дня селі жителі просили записати дитину законну батько мати хрещена хрещений " +
  "парох священик церкві при свідках поховано помер від старості гарячки народився охрещено селянин " +
  "міщанин козак вдова син дочка брат сестра земля хата дві десятини поле під лісом межа сусід заява " +
  "волосний суд розглянув справу про спадщину покійного з відома громади постановили передати сину"
).split(" ");

const surname = (r: Rand): string => pick(r, SYL) + pick(r, SYL).toLowerCase() + pick(r, END);
const name = (r: Rand, female: boolean): string => `${pick(r, female ? FIRST_F : FIRST_M)} ${surname(r)}`;
const words = (r: Rand, n: number): string => Array.from({ length: n }, () => pick(r, WORDS)).join(" ");

/** One line of text: where it starts, its baseline, the x-range it may occupy and the font size. */
export interface LineBand {
  readonly x0: number;
  readonly x1: number;
  readonly baseline: number;
  readonly size: number;
  readonly cell?: string;
}

export interface PageSpec {
  readonly id: string;
  readonly kind: "metric" | "confession" | "prose" | "spread";
  readonly width: number;
  readonly height: number;
  /** Whole-page rotation in degrees around the centre (a scan laid slightly askew). */
  readonly skew: number;
  readonly inkSvg: string;
  readonly bands: readonly LineBand[];
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/'/g, "&#39;");

class Ink {
  readonly parts: string[] = [];
  readonly bands: LineBand[] = [];
  constructor(private readonly r: Rand) {}

  /** Handwritten-looking line: italic serif, words jittered up and down and slightly rotated. */
  hand(x: number, baseline: number, size: number, text: string, maxX: number, cell?: string): void {
    const ws = text.split(" ");
    let cx = x;
    const slope = (this.r() - 0.5) * 0.012;
    const out: string[] = [];
    for (const w of ws) {
      const width = w.length * size * 0.6;
      if (cx + width > maxX && out.length > 0) break;
      const dy = (this.r() - 0.5) * size * 0.12 + (cx - x) * slope;
      const rot = (this.r() - 0.5) * 4;
      const sz = size * (0.92 + this.r() * 0.16);
      out.push(
        `<text x='${cx.toFixed(1)}' y='${(baseline + dy).toFixed(1)}' font-size='${sz.toFixed(1)}' transform='rotate(${rot.toFixed(2)} ${cx.toFixed(1)} ${baseline.toFixed(1)})'>${esc(w)}</text>`,
      );
      cx += width + size * (0.25 + this.r() * 0.2);
    }
    this.parts.push(`<g class='h'>${out.join("")}</g>`);
    this.bands.push(cell === undefined ? { x0: x, x1: maxX, baseline, size } : { x0: x, x1: maxX, baseline, size, cell });
  }

  /** Printed header text of a form (upright sans), also a line of the ground truth. */
  print(x: number, baseline: number, size: number, text: string, maxX: number, cell?: string): void {
    this.parts.push(`<text class='p' x='${x}' y='${baseline}' font-size='${size}'>${esc(text)}</text>`);
    this.bands.push(cell === undefined ? { x0: x, x1: maxX, baseline, size } : { x0: x, x1: maxX, baseline, size, cell });
  }

  rule(x0: number, y0: number, x1: number, y1: number, w = 3): void {
    this.parts.push(`<line x1='${x0}' y1='${y0}' x2='${x1}' y2='${y1}' stroke='#222' stroke-width='${w}'/>`);
  }

  svg(width: number, height: number, seed: number): string {
    return (
      `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}'>` +
      `<defs><filter id='w' x='0' y='0' width='100%' height='100%'>` +
      `<feTurbulence type='fractalNoise' baseFrequency='0.02' numOctaves='2' seed='${seed}'/>` +
      `<feDisplacementMap in='SourceGraphic' scale='9' xChannelSelector='R' yChannelSelector='G'/></filter></defs>` +
      `<style>.h text{font-family:'DejaVu Serif';font-style:italic;fill:#000}.p{font-family:'DejaVu Sans';fill:#000}</style>` +
      `<rect width='100%' height='100%' fill='#fff'/><g filter='url(#w)'>${this.parts.join("")}</g></svg>`
    );
  }
}

function metric(seed: number): PageSpec {
  const r = rng(seed);
  const W = 2400;
  const H = 3400;
  const ink = new Ink(r);
  const cols = [0.06, 0.1, 0.15, 0.27, 0.27, 0.15];
  const left = 120;
  const right = W - 120;
  const xs = [left];
  for (const c of cols) xs.push((xs[xs.length - 1] ?? left) + c * (right - left));
  const heads = [["№"], ["Дата", "хрещення"], ["Ім'я", "дитини"], ["Батьки, їх", "стан і віра"], ["Хрещені", "батьки"], ["Хто", "хрестив"]];
  let y = 160;
  ink.rule(left, y, right, y);
  heads.forEach((hl, i) => {
    hl.forEach((t, j) => {
      ink.print((xs[i] ?? 0) + 16, y + 60 + j * 50, 38, t, (xs[i + 1] ?? 0) - 8, `h${i}`);
    });
  });
  y += 180;
  ink.rule(left, y, right, y);
  const size = 46;
  const lh = 78;
  for (let rec = 1; y < H - 400; rec++) {
    const female = r() < 0.5;
    const father = name(r, false);
    const mother = pick(r, FIRST_F);
    const cells: string[][] = [
      [String(rec)],
      [`${1 + Math.floor(r() * 28)} травня`, `${1870 + Math.floor(r() * 9)}`],
      [pick(r, female ? FIRST_F : FIRST_M), female ? "дочка" : "син"],
      [`селянин ${father}`, `і законна жона його`, `${mother} ${words(r, 2)}`, `з села ${pick(r, VILLAGES)}`],
      [name(r, false), "селянин", name(r, true), words(r, 2)].slice(0, 2 + Math.floor(r() * 3)),
      ["парох", `${pick(r, FIRST_M)}`, `${surname(r)}`],
    ];
    const rows = Math.max(...cells.map((c) => c.length));
    cells.forEach((c, i) => {
      c.forEach((t, j) => {
        ink.hand((xs[i] ?? 0) + 18, y + 70 + j * lh, size, t, (xs[i + 1] ?? 0) - 10, `r${rec}c${i}`);
      });
    });
    y += 40 + rows * lh;
    ink.rule(left, y, right, y, 2);
  }
  for (const x of xs) ink.rule(x, 160, x, y);
  return { id: "metric", kind: "metric", width: W, height: H, skew: 0.4, inkSvg: ink.svg(W, H, seed), bands: ink.bands };
}

function confession(seed: number): PageSpec {
  const r = rng(seed);
  const W = 2400;
  const H = 3400;
  const ink = new Ink(r);
  const left = 110;
  const right = W - 110;
  const fr = [0.08, 0.5, 0.1, 0.1, 0.11, 0.11];
  const xs = [left];
  for (const c of fr) xs.push((xs[xs.length - 1] ?? left) + c * (right - left));
  const heads = ["Двір", "Імена і прізвища", "Літа ч.", "Літа ж.", "Сповідь", "Причастя"];
  let y = 150;
  ink.rule(left, y, right, y);
  heads.forEach((t, i) => {
    ink.print((xs[i] ?? 0) + 14, y + 70, 36, t, (xs[i + 1] ?? 0) - 8, `h${i}`);
  });
  y += 110;
  ink.rule(left, y, right, y);
  const size = 42;
  const lh = 64;
  let house = 1;
  while (y < H - 300) {
    const sur = surname(r);
    const n = 2 + Math.floor(r() * 5);
    ink.hand((xs[0] ?? 0) + 16, y + 55, size, String(house), (xs[1] ?? 0) - 8, `d${house}c0`);
    for (let k = 0; k < n && y + 55 + k * lh < H - 200; k++) {
      const female = k === 1 || (k > 1 && r() < 0.5);
      const base = y + 55 + k * lh;
      const label = k === 0 ? `${pick(r, FIRST_M)} ${sur}` : `${female ? "дочка" : "син"} ${pick(r, female ? FIRST_F : FIRST_M)}`;
      ink.hand((xs[1] ?? 0) + 16, base, size, k === 1 ? `жона його ${pick(r, FIRST_F)}` : label, (xs[2] ?? 0) - 8, `d${house}p${k}`);
      const age = String(k < 2 ? 25 + Math.floor(r() * 30) : 1 + Math.floor(r() * 20));
      const col = female ? 3 : 2;
      ink.hand((xs[col] ?? 0) + 30, base, size, age, (xs[col + 1] ?? 0) - 8, `d${house}p${k}a`);
      if (k < 2 || r() < 0.6) {
        ink.hand((xs[4] ?? 0) + 30, base, size, "був", (xs[5] ?? 0) - 8, `d${house}p${k}s`);
        if (r() < 0.8) ink.hand((xs[5] ?? 0) + 30, base, size, "був", (xs[6] ?? 0) - 8, `d${house}p${k}c`);
      }
    }
    y += 20 + n * lh;
    ink.rule(left, y, right, y, 2);
    house++;
  }
  for (const x of xs) ink.rule(x, 150, x, y);
  return { id: "confession", kind: "confession", width: W, height: H, skew: -0.3, inkSvg: ink.svg(W, H, seed), bands: ink.bands };
}

function proseBlock(ink: Ink, r: Rand, x0: number, x1: number, y0: number, y1: number, size: number, lh: number): void {
  let y = y0;
  let para = true;
  while (y < y1) {
    const indent = para ? size * 2 : 0;
    ink.hand(x0 + indent, y, size, words(r, 40), x1);
    para = r() < 0.15;
    y += lh;
  }
}

function prose(seed: number): PageSpec {
  const r = rng(seed);
  const W = 2400;
  const H = 3400;
  const ink = new Ink(r);
  ink.hand(820, 220, 62, `Справа ${pick(r, VILLAGES)} року 1874`, 1700);
  proseBlock(ink, r, 200, W - 200, 380, H - 220, 50, 104);
  return { id: "prose", kind: "prose", width: W, height: H, skew: 0, inkSvg: ink.svg(W, H, seed), bands: ink.bands };
}

function spread(seed: number): PageSpec {
  const r = rng(seed);
  const W = 4600;
  const H = 3200;
  const ink = new Ink(r);
  proseBlock(ink, r, 260, 2050, 260, H - 220, 46, 92);
  proseBlock(ink, r, 2560, 4200, 260, H - 220, 46, 92);
  ink.hand(4260, 600, 34, "див. арк. 12", 4560);
  ink.rule(W / 2, 0, W / 2, H, 6);
  return { id: "spread", kind: "spread", width: W, height: H, skew: 0.8, inkSvg: ink.svg(W, H, seed), bands: ink.bands };
}

export function allPages(): PageSpec[] {
  return [metric(11), confession(22), prose(33), spread(44)];
}
