// Probe: reading a confession scan with an agent loop on the Messages API (Opus with tools), the
// variant «own agent loop» of Predok docs/ideas/cheaper-reading.md. One conversation per scan: the
// first message has the strips and the name column (as the batch), and the model asks for zoomed
// crops, dictionary counts and the family read on earlier scans, then submits the compact notation,
// which is checked by `indexing.mjs compact` in a chain bank before it is accepted.
//
// It is a measurement, not a command of Imennyk: the case (paths, columns, rules, which readings are
// verified) is the config file, and nothing here is wired into src/. Run with Node 24:
//   node probes/agent-read/agent-read.ts <config.json> <scan> [<scan> …] [--fresh]
// The key is IMENNYK_ANTHROPIC_KEY (environment or .env of Imennyk).

import Anthropic from "@anthropic-ai/sdk";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { openCaseDb } from "../../src/indexing/db.ts";
import { type MarkupLine, modelLines } from "../../src/indexing/reading-segments.ts";
import { sharpOpener } from "../../src/read/batch-node.ts";
import { type BatchCrop, cropPlan } from "../../src/read/confession-batch.ts";
import { applyEnv, parseEnvFile } from "../../src/read/env.ts";

// ---------------------------------------------------------------- config

const Config = z.object({
  rawDir: z.string(),
  bank: z.string(),
  indexing: z.string(),
  recipe: z.string(),
  notes: z.array(z.string()),
  year: z.number(),
  cols: z.record(z.string(), z.tuple([z.number(), z.number()])),
  /** Verified readings that come before the scans read here: written into the chain bank first. */
  chain: z.object({ dir: z.string(), scans: z.array(z.string()) }),
  /** Readings that make the dictionary of the case; `exclude` are scans the reader must not see. */
  corpus: z.object({ dir: z.string(), exclude: z.array(z.string()) }),
  /** The scans of the parish in order (the family tool looks only at these). */
  parish: z.array(z.string()),
  lists: z.object({ given: z.string(), patronymic: z.string() }),
  out: z.string(),
  work: z.string(),
  model: z.string(),
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]),
  maxTurns: z.number().int().positive(),
  maxUsd: z.number().positive(),
  stripZoom: z.number().positive(),
  columnZoom: z.number().positive(),
  /** A .env file with IMENNYK_ANTHROPIC_KEY, besides the one of Imennyk. */
  envFile: z.string().optional(),
  /** stream: scans one after another, each turn a streamed request; batch: every turn of all scans
   *  is one Message Batch (half price), and the files are accepted into the chain in order. */
  mode: z.enum(["stream", "batch"]).default("stream"),
  /** A verified scan of the same hand (its column crops and its file) put before every scan, in
   *  the cached prefix: the same for all scans of the parish. */
  example: z.string().optional(),
  /** The cache time of the conversation (the system and the example are cached for an hour). */
  convTtl: z.enum(["5m", "1h"]).default("5m"),
});
type Config = z.infer<typeof Config>;

const argv = process.argv.slice(2);
const fresh = argv.includes("--fresh");
const positional = argv.filter((arg, i) => !arg.startsWith("--") && argv[i - 1] !== "--resume");
const configFile = positional[0];
const scansToRead = positional.slice(1);
if (configFile === undefined || scansToRead.length === 0) {
  console.error("usage: node probes/agent-read/agent-read.ts <config.json> <scan> [<scan> …] [--fresh]");
  process.exit(2);
}
const baseDir = path.dirname(path.resolve(configFile));
const rel = (p: string): string => path.resolve(baseDir, p);
const config: Config = Config.parse(JSON.parse(fs.readFileSync(configFile, "utf8")));
const IMENNYK = path.resolve(import.meta.dirname, "../..");
applyEnv(parseEnvFile(fs.existsSync(path.join(IMENNYK, ".env")) ? fs.readFileSync(path.join(IMENNYK, ".env"), "utf8") : ""), process.env);
if (config.envFile !== undefined) applyEnv(parseEnvFile(fs.readFileSync(rel(config.envFile), "utf8")), process.env);
const apiKey = process.env.IMENNYK_ANTHROPIC_KEY;
if (apiKey === undefined || apiKey === "") throw new Error("no IMENNYK_ANTHROPIC_KEY");
const client = new Anthropic({ apiKey, baseURL: "https://api.anthropic.com", maxRetries: 4 });

const outDir = rel(config.out);
const workDir = rel(config.work);
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(workDir, { recursive: true });

// ---------------------------------------------------------------- prices (dollars per million)

// List prices of the models measured here; a batch costs half of each.
const LIST: Record<string, { input: number; output: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
};
const list = LIST[config.model];
if (list === undefined) throw new Error(`no price for ${config.model}`);
const half = config.mode === "batch" ? 0.5 : 1;
const PRICE = {
  input: list.input * half,
  output: list.output * half,
  cacheRead: list.cacheRead * half,
  cacheWrite5m: list.input * 1.25 * half,
  cacheWrite1h: list.input * 2 * half,
};
interface Tokens { input: number; output: number; cacheRead: number; write5m: number; write1h: number }
const noTokens = (): Tokens => ({ input: 0, output: 0, cacheRead: 0, write5m: 0, write1h: 0 });
function tokensOf(usage: Anthropic.Beta.BetaUsage): Tokens {
  const creation = usage.cache_creation;
  const write1h = creation?.ephemeral_1h_input_tokens ?? 0;
  const write5m = creation?.ephemeral_5m_input_tokens ?? Math.max(0, (usage.cache_creation_input_tokens ?? 0) - write1h);
  return {
    input: usage.input_tokens,
    output: usage.output_tokens,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    write5m,
    write1h,
  };
}
const costOf = (t: Tokens): number =>
  (t.input * PRICE.input + t.output * PRICE.output + t.cacheRead * PRICE.cacheRead + t.write5m * PRICE.cacheWrite5m + t.write1h * PRICE.cacheWrite1h) / 1e6;
const addTokens = (a: Tokens, b: Tokens): Tokens => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  write5m: a.write5m + b.write5m,
  write1h: a.write1h + b.write1h,
});

// ---------------------------------------------------------------- notation files

interface Row {
  readonly scan: string;
  readonly page: string;
  readonly y: number;
  readonly role: string;
  readonly gender: string;
  readonly given: string;
  readonly patronymic: string;
  readonly surname: string;
  readonly age: string;
}

function parseRows(text: string, scan: string): Row[] {
  const rows: Row[] = [];
  let page = "";
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const pageMatch = /^page\s+(\S+)/u.exec(line);
    if (pageMatch !== null) {
      page = pageMatch[1] ?? "";
      continue;
    }
    if (!/^\d/u.test(line)) continue;
    const f = line.split(";").map((part) => part.trim());
    rows.push({
      scan,
      page,
      y: Number.parseInt(f[0] ?? "0", 10),
      role: f[1] ?? "",
      gender: f[2] ?? "",
      given: f[3] ?? "",
      patronymic: f[4] ?? "",
      surname: f[5] ?? "",
      age: f[6] ?? "",
    });
  }
  return rows;
}

/** Old letters, the hard sign at the end and marks do not make a different word. */
function fold(word: string): string {
  return word
    .toLowerCase()
    .replace(/[ʼ'’`\-\s.]/gu, "")
    .replace(/ъ$/u, "")
    .replace(/ѣ/gu, "е")
    .replace(/[іїѵ]/gu, "и")
    .replace(/ѳ/gu, "ф");
}

function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      const v = Math.min((prev[j] ?? 99) + 1, (next[j - 1] ?? 99) + 1, (prev[j - 1] ?? 99) + (a[i - 1] === b[j - 1] ? 0 : 1));
      next.push(v);
      if (v < best) best = v;
    }
    if (best > limit) return limit + 1;
    prev = next;
  }
  return prev[b.length] ?? limit + 1;
}

/** Counts of spellings by folded key, with the most frequent spelling to show. */
class Counter {
  private readonly byKey = new Map<string, Map<string, number>>();
  add(word: string, n = 1): void {
    const w = word.trim();
    if (w === "") return;
    const key = fold(w);
    const spellings = this.byKey.get(key) ?? new Map<string, number>();
    spellings.set(w, (spellings.get(w) ?? 0) + n);
    this.byKey.set(key, spellings);
  }
  count(word: string): number {
    let total = 0;
    for (const n of this.byKey.get(fold(word))?.values() ?? []) total += n;
    return total;
  }
  spellings(word: string): string {
    const s = this.byKey.get(fold(word));
    if (s === undefined) return "";
    return [...s.entries()].sort((a, b) => b[1] - a[1]).map(([w, n]) => `${w} ${String(n)}`).join(", ");
  }
  neighbours(word: string, limit: number): { key: string; shown: string; n: number }[] {
    const key = fold(word);
    const max = key.length < 5 ? 1 : 2;
    const hits: { key: string; shown: string; n: number }[] = [];
    for (const [other, spellings] of this.byKey) {
      if (other === key) continue;
      if (distance(key, other, max) > max) continue;
      let n = 0;
      let shown = "";
      let top = -1;
      for (const [w, c] of spellings) {
        n += c;
        if (c > top) {
          top = c;
          shown = w;
        }
      }
      hits.push({ key: other, shown, n });
    }
    return hits.sort((a, b) => b.n - a.n).slice(0, limit);
  }
}

const scanFiles = (dir: string): string[] =>
  fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^\d+\.txt$/u.test(f)).map((f) => f.replace(/\.txt$/u, "")) : [];

// The dictionary of the case: verified readings except the excluded scans. Fresh readings of this
// run are counted apart, so the tools can say which is which.
const corpusDir = rel(config.corpus.dir);
const excluded = new Set(config.corpus.exclude);
const parishSet = new Set(config.parish);
const caseSurnames = new Counter();
const parishSurnames = new Counter();
const caseGiven = new Counter();
const casePatronymic = new Counter();
for (const scan of scanFiles(corpusDir)) {
  if (excluded.has(scan)) continue;
  for (const row of parseRows(fs.readFileSync(path.join(corpusDir, `${scan}.txt`), "utf8"), scan)) {
    caseSurnames.add(row.surname);
    if (parishSet.has(scan)) parishSurnames.add(row.surname);
    caseGiven.add(row.given);
    casePatronymic.add(row.patronymic);
  }
}
function listCounter(file: string): Counter {
  const counter = new Counter();
  for (const line of fs.readFileSync(rel(file), "utf8").split("\n")) {
    const [word, , n] = line.split("|");
    if (word !== undefined && word.trim() !== "") counter.add(word, Number(n ?? "1") || 1);
  }
  return counter;
}
const listGiven = listCounter(config.lists.given);
const listPatronymic = listCounter(config.lists.patronymic);

function freshRows(): Row[] {
  const rows: Row[] = [];
  for (const scan of config.parish) {
    const file = path.join(outDir, `${scan}.txt`);
    if (fs.existsSync(file)) rows.push(...parseRows(fs.readFileSync(file, "utf8"), scan));
  }
  return rows;
}

// ---------------------------------------------------------------- chain bank and the check

const chainDir = path.join(workDir, "chain");
const runFile = path.join(chainDir, "run.txt");
interface Summary { persons: number; households: number; lastHousehold: string; lastHeadHasSpouse: boolean; counters: { m: number; f: number } }
const indexing = (...args: string[]): string =>
  execFileSync("node", [rel(config.indexing), ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 });

function compactInto(dir: string, run: string, file: string): Summary {
  const parsed = z.object({ summary: z.any() }).parse(JSON.parse(indexing("compact", dir, run, file)));
  return parsed.summary as Summary;
}

let lastSummary: Summary | undefined;
function setUpChain(): string {
  if (!fresh && fs.existsSync(runFile)) {
    const saved = JSON.parse(fs.readFileSync(path.join(chainDir, "last.json"), "utf8")) as Summary | null;
    lastSummary = saved ?? undefined;
    return fs.readFileSync(runFile, "utf8").trim();
  }
  fs.rmSync(chainDir, { recursive: true, force: true });
  fs.mkdirSync(chainDir, { recursive: true });
  fs.copyFileSync(rel(config.bank), path.join(chainDir, "case.sqlite"));
  const run = (/\d+/u.exec(indexing("run-start", chainDir, "--model", `anthropic:${config.model}`, "--note", "agent-read probe")) ?? [])[0];
  if (run === undefined) throw new Error("run-start printed no run id");
  for (const scan of config.chain.scans) {
    lastSummary = compactInto(chainDir, run, path.join(rel(config.chain.dir), `${scan}.txt`));
  }
  fs.writeFileSync(runFile, run);
  fs.writeFileSync(path.join(chainDir, "last.json"), JSON.stringify(lastSummary ?? null));
  return run;
}

function errorText(error: unknown): string {
  const e = error as { stderr?: unknown; message?: unknown };
  const lines = String(e.stderr ?? e.message ?? error).split("\n").map((l) => l.trim()).filter((l) => l !== "");
  return lines.find((l) => /Error: /u.test(l)) ?? lines.slice(0, 4).join(" ") ?? "unknown error";
}

/** Writes the draft into a copy of the chain bank; on success the copy becomes the chain. */
function tryDraft(run: string, scan: string, text: string, accept: boolean): { ok: true; summary: Summary } | { ok: false; error: string } {
  const tryDir = path.join(workDir, "try");
  fs.rmSync(tryDir, { recursive: true, force: true });
  fs.cpSync(chainDir, tryDir, { recursive: true });
  const file = path.join(workDir, `draft-${scan}.txt`);
  fs.writeFileSync(file, text);
  try {
    const summary = compactInto(tryDir, run, file);
    if (accept) {
      fs.rmSync(chainDir, { recursive: true, force: true });
      fs.renameSync(tryDir, chainDir);
      fs.writeFileSync(path.join(chainDir, "last.json"), JSON.stringify(summary));
    }
    return { ok: true, summary };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  }
}

// ---------------------------------------------------------------- images

// The markup lines are read from a copy of the bank (openCaseDb migrates what it opens).
const linesCopy = path.join(workDir, "lines.sqlite");
fs.copyFileSync(rel(config.bank), linesCopy);
const linesDb = openCaseDb(linesCopy);
const opener = await sharpOpener(path.join(IMENNYK, ".runtime"), 85);
const RULER = 90;
const IDS = 120;
const MAX_EDGE = 2576;
const MAX_PIXELS = 3_600_000;

function zoomCrop(name: string, lines: readonly MarkupLine[], box: { x0: number; y0: number; x1: number; y1: number; zoom: number }, scan: { width: number; height: number }): BatchCrop {
  const x0 = Math.max(0, Math.min(scan.width - 2, Math.round(Math.min(box.x0, box.x1))));
  const y0 = Math.max(0, Math.min(scan.height - 2, Math.round(Math.min(box.y0, box.y1))));
  const x1 = Math.max(x0 + 1, Math.min(scan.width, Math.round(Math.max(box.x0, box.x1))));
  const y1 = Math.max(y0 + 1, Math.min(scan.height, Math.round(Math.max(box.y0, box.y1))));
  const w = x1 - x0;
  const h = y1 - y0;
  const zoom = Math.min(4, Math.max(0.2, box.zoom));
  let scale = Math.min(zoom, (MAX_EDGE - RULER - IDS) / w, MAX_EDGE / h);
  if ((w * scale + RULER + IDS) * (h * scale) > MAX_PIXELS) {
    // Solve (w·s + m)·h·s = P for s.
    const m = RULER + IDS;
    scale = Math.min(scale, (-m * h + Math.sqrt(m * m * h * h + 4 * w * h * MAX_PIXELS)) / (2 * w * h));
  }
  const shown = lines
    .filter((l) => {
      const c = l.y + l.h / 2;
      return c >= y0 && c < y1 && l.x < x1 && l.x + l.w > x0;
    })
    .map((l) => ({ id: l.id, x0: l.x, x1: l.x + l.w, y0: l.y, y1: l.y + l.h }));
  return {
    name,
    kind: "column",
    page: "",
    x: x0,
    y: y0,
    w,
    h,
    scale,
    outW: Math.max(1, Math.round(w * scale)),
    outH: Math.max(1, Math.round(h * scale)),
    left: RULER,
    right: IDS,
    lines: shown,
  };
}

const imageBlock = (bytes: Uint8Array): Anthropic.Beta.BetaImageBlockParam => ({
  type: "image",
  source: { type: "base64", media_type: "image/jpeg", data: Buffer.from(bytes).toString("base64") },
});
const describe = (c: BatchCrop): string =>
  `${c.name}: x ${String(c.x)}–${String(c.x + c.w)}, y ${String(c.y)}–${String(c.y + c.h)}, ×${c.scale.toFixed(2)}`;

// ---------------------------------------------------------------- prompt

const PREFACE = `Ти читаєш один скан сповідної відомості (розворот книги) і здаєш файл компактної нотації цього скана інструментом submit. Рецепт форми й правила справи — нижче. Команди з них (crops.mjs, surn.mjs, chk.mjs, indexing.mjs, strips.sh, crop.sh, zc.sh, wide.sh, seqids.mjs) не для тебе: їх замінюють інструменти цієї розмови.

Перше повідомлення:
- Смуги L1–L3 і R1–R3 — уся сторінка зверху вниз, зменшено: будова таблиці, розділи, заголовки сіл, лічильники чоловіків і жінок (ліворуч від колонки імен), вік (праворуч), позначки.
- Вирізки колонки імен L-1, L-2 … і R-1 … — збільшено. На кожному зображенні червона лінійка ліворуч — y у пікселях скана (риска кожні 50, число кожні 100); синє число праворуч — id рядка розмітки моделі на цій висоті.
- Кінець попереднього скана (останній двір і лічильники) — з позначкою, чи це перевірене читання, чи прочитане цим прогоном.

Інструменти:
- crop — ділянки скана (x0, y0, x1, y1 у пікселях скана) зі збільшенням до 4×, до 6 за виклик. Для сумнівного слова бери вузьку ділянку (лише слово чи рядок, висота 120–250 px скана) і збільшення 3–4×, а не півсторінки.
- surname — частота прізвищ у справі й парафії та схожі за одну-дві літери. Кілька слів за виклик.
- given — те саме для імен чи по батькові: списки написань 1912 року і прочитане в справі.
- family — як уже прочитано родини з таким прізвищем на попередніх сканах цієї парафії. Перевірене читання — надійне; прочитане цим прогоном не перевірено і може мати ті самі помилки.
- submit — увесь файл скана. Інструмент пише його в копію банки так само, як запише справжня (схема, лічильники, printed, cont), і або приймає файл (тоді робота над сканом закінчена), або повертає помилку — тоді виправ і надішли весь файл знову.

Як читати:
1. За смугами й вирізками колонки прочитай увесь скан: сторінка за сторінкою, двір за двором, з лічильниками й віком.
2. Одним викликом surname — прізвища всіх голів скана (і членів, що мають власне прізвище); одним викликом given — рідкісні чи незвичні імена й по батькові. Прізвища немає в справі або воно рідкісне (менше 20), а за одну-дві літери є частотне (понад 100), — подивись на слово ще раз вирізкою 3–4×: літери дозволяють частотне — пиши його; не дозволяють — пиши як прочитав і став сумнів із другим варіантом. Під словник не підганяй: у селі бувають схожі різні прізвища.
3. Двір чи рід, що тягнеться з попередніх сканів (продовження двору, батько й сини, брати), — family: однакове прізвище роду пиши однаково, якщо літери це дозволяють.
4. Кожне слово, у якому вагаєшся (ім'я, по батькові, прізвище, вік, скорочення), — вирізка 3–4× до того, як його записати. «?» чи сумнів лишається лише там, де вирізка не допомогла.
5. Пиши літери, які бачиш, а не звичне написання. Найчастіші помилки читання цієї форми: подвоєння, якого немає (Агрипина, а не Агриппина; Калиниковъ, а не Калинниковъ), чи навпаки; «и» / «у» / «і» всередині слова (Кипріанъ / Купріанъ); кінець прізвища («-нь» / «-къ»); велика перша літера імені чи по батькові (Д / Р, Ф / Ѳ, Ф-имя: Филимонъ / Филиппъ — дочитай слово до кінця). Словник і family кажуть, куди подивитись ще раз, а не що писати. Імена й по батькові голів і дружин, де перша літера чи довжина слова не певні, — вирізка 3×.
6. По батькові дитини пиши лише тоді, коли воно написане для неї: у її рядку, розділене на два рядки («Симе-» / «-оновы») чи дописане збоку вертикально на кілька рядків дітей («Вячеславовы»: шукай такий текст праворуч від імен дітей). З імені батька чи голови по батькові не виводь: нема написаного — поле порожнє. У полі по батькові — однина в роді особи («Симеоновы» в рядку — у полі сина «Симеоновъ», доньки «Симеонова»); у тексті \`=\` — як написано.
7. Звір лічильники: перший чоловік і перша жінка кожної сторінки — явний номер, printed у кінці кожної сторінки; номер пропущено чи повторено писарем — номер тієї особи явно і нотатка.
8. submit.

Ощадність: кожен крок заново читає всю розмову, тож кроків має бути мало — зазвичай 4–8. Збирай питання пачками: усі сумнівні слова однієї сторінки — одним викликом crop з кількома ділянками; кілька інструментів — в одному кроці. Не проси вирізок, які вже бачив; не пиши пояснень у тексті відповіді.

Файл:
- Перші рядки — \`scan <ім'я скана>\`, \`year <рік>\`, \`cols L x0 x1\` і \`cols R x0 x1\` — точно ті числа, що дано в повідомленні.
- Скан у банці йде одразу за попереднім. Те, що тягнеться з попереднього скана, пиши знаком \`-\`: \`place -\` і \`section -\` перед першим двором, коли на цьому скані перед ним немає заголовка села чи розділу; \`cont -\` (або \`cont - spouse\`, коли дружина голови вже записана на попередньому скані), коли перші рядки сторінки — члени двору без голови.
- \`y\` рядка особи — з лінійки, на висоті рядка. Коли на цій висоті є рядок моделі (синє число), допиши його id: \`1203#5123;H;m;…\`. Рядок моделі не на тій висоті — не пиши \`#\`.
- Після кожної особи — рядок \`= <текст колонки імен цього рядка літера в літеру>\`: формула спорідненості, ім'я, по батькові, прізвище, скорочення й знаки повтору, як написано; без лічильників, віку й позначок. Нерозібране слово в тексті — \`…\`.
- Заголовки сіл і розділів, підсумки, підписи, примітки на полях — \`line <y> <текст як написано>\` (\`line #<id> …\` для рядка моделі).
- Сумнів \`!\` іде лише одразу після рядка особи (і після її \`=\`) і лише про слово, що стоїть у полі цієї особи. Слово, якого не розібрано зовсім, — порожнє поле, а видимі літери — у нотатці особи.
- Текст \`=\` і поля особи — одне прочитання: якщо в полі є слово, у тексті на його місці те саме слово, як написано (скорочене — скороченим).
- Нічого не домислюй: чого не видно, того в файлі немає.`;

const recipe = fs.readFileSync(rel(config.recipe), "utf8");
const notes = config.notes.map((n) => fs.readFileSync(rel(n), "utf8")).join("\n\n");
const SYSTEM = `${PREFACE}\n\n# Рецепт форми\n\n${recipe.trim()}\n\n# Правила цієї справи\n\n${notes.trim()}`;

const tools: Anthropic.Beta.BetaToolUnion[] = [
  {
    name: "crop",
    description: "Вирізки ділянок скана зі збільшенням, з лінійкою y скана ліворуч і id рядків розмітки праворуч. До 6 ділянок за виклик. Зображення не більше 2576 px по довшій стороні: завелика ділянка отримає менше збільшення, ніж попрошено.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["regions"],
      properties: {
        regions: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["x0", "y0", "x1", "y1", "zoom"],
            properties: {
              x0: { type: "integer" },
              y0: { type: "integer" },
              x1: { type: "integer" },
              y1: { type: "integer" },
              zoom: { type: "number", description: "збільшення, 1–4" },
            },
          },
        },
      },
    },
  },
  {
    name: "surname",
    description: "Частота кожного прізвища в прочитаному справи (перевірене) і в цій парафії, написання, і схожі за одну-дві літери з частотами. Прочитане цим прогоном — окремо.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["words"],
      properties: { words: { type: "array", items: { type: "string" } } },
    },
  },
  {
    name: "given",
    description: "Частота кожного імені чи по батькові в списках написань 1912 року і в прочитаному справи, і схожі написання.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["words", "kind"],
      properties: {
        words: { type: "array", items: { type: "string" } },
        kind: { type: "string", enum: ["given", "patronymic"] },
      },
    },
  },
  {
    name: "family",
    description: "Двори цієї парафії на попередніх сканах, чия голова має це прізвище чи схоже (одна літера): склад двору як прочитано, з позначкою, перевірене це читання чи прочитане цим прогоном.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["surnames"],
      properties: { surnames: { type: "array", items: { type: "string" } } },
    },
  },
  {
    name: "submit",
    description: "Увесь файл компактної нотації скана. Перевіряється записом у копію банки; прийнятий файл закінчує роботу над сканом, інакше повертається помилка.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      required: ["text"],
      properties: { text: { type: "string" } },
    },
  },
];

// ---------------------------------------------------------------- tools

const CropInput = z.object({ regions: z.array(z.object({ x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number(), zoom: z.number() })).min(1) });
const WordsInput = z.object({ words: z.array(z.string()) });
const GivenInput = z.object({ words: z.array(z.string()), kind: z.enum(["given", "patronymic"]) });
const FamilyInput = z.object({ surnames: z.array(z.string()) });
const SubmitInput = z.object({ text: z.string() });

function surnameReport(words: readonly string[], fresh: Counter): string {
  return words
    .map((word) => {
      const near = caseSurnames.neighbours(word, 6).map((h) => `${h.shown} ${String(h.n)} (парафія ${String(parishSurnames.count(h.shown))})`);
      const f = fresh.count(word);
      return `${word}: справа ${String(caseSurnames.count(word))}${caseSurnames.count(word) > 0 ? ` [${caseSurnames.spellings(word)}]` : ""}, парафія ${String(parishSurnames.count(word))}${f > 0 ? `, цим прогоном ${String(f)}` : ""}; схожі: ${near.length > 0 ? near.join("; ") : "немає"}`;
    })
    .join("\n");
}

function givenReport(words: readonly string[], kind: "given" | "patronymic"): string {
  const list = kind === "given" ? listGiven : listPatronymic;
  const read = kind === "given" ? caseGiven : casePatronymic;
  return words
    .map((word) => {
      const near = list.neighbours(word, 5).map((h) => `${h.shown} ${String(h.n)}`);
      return `${word}: списки 1912 ${String(list.count(word))}${list.count(word) > 0 ? ` [${list.spellings(word)}]` : ""}, справа ${String(read.count(word))}; схожі у списках: ${near.length > 0 ? near.join(", ") : "немає"}`;
    })
    .join("\n");
}

interface Household { scan: string; verified: boolean; rows: Row[] }
function households(before: string): Household[] {
  const result: Household[] = [];
  const freshScans = new Set(scanFiles(outDir));
  for (const scan of config.parish) {
    if (scan === before) break;
    const verified = config.chain.scans.includes(scan) || !freshScans.has(scan);
    if (verified && excluded.has(scan)) continue;
    const dir = verified ? corpusDir : outDir;
    const file = path.join(dir, `${scan}.txt`);
    if (!fs.existsSync(file)) continue;
    for (const row of parseRows(fs.readFileSync(file, "utf8"), scan)) {
      const last = result.at(-1);
      if (row.role === "H" || last === undefined) result.push({ scan, verified, rows: [row] });
      else last.rows.push(row);
    }
  }
  return result;
}

function familyReport(surnames: readonly string[], scan: string): string {
  const all = households(scan);
  const out: string[] = [];
  for (const word of surnames) {
    const key = fold(word);
    const hits = all.filter((h) => {
      const head = h.rows[0];
      if (head === undefined || head.surname === "") return false;
      return distance(key, fold(head.surname), key.length < 5 ? 0 : 1) <= (key.length < 5 ? 0 : 1);
    });
    out.push(`${word}: ${hits.length === 0 ? "дворів немає" : `${String(hits.length)} дв.`}`);
    for (const h of hits.slice(0, 8)) {
      const members = h.rows
        .map((r) => `${r.role} ${[r.given, r.patronymic, r.surname].filter((x) => x !== "").join(" ")} ${r.age}`.trim())
        .join("; ");
      out.push(`  скан ${h.scan} ${h.rows[0]?.page ?? ""} (${h.verified ? "перевірене" : "прочитано цим прогоном"}): ${members}`);
    }
  }
  return out.join("\n");
}

// ---------------------------------------------------------------- the example of the hand

type Block = Anthropic.Beta.BetaContentBlockParam;

/** The column crops of a verified scan of the same hand and its file: the cached prefix of every
 *  first message, the same for all scans (the reader sees how this hand writes its letters). */
async function exampleBlocks(): Promise<Block[]> {
  if (config.example === undefined) return [];
  const scan = config.example;
  const opened = await opener(new Uint8Array(fs.readFileSync(path.join(rel(config.rawDir), `${scan}.jpg`))));
  const lines = modelLines(linesDb, scan);
  const plan = cropPlan(
    { width: opened.width, height: opened.height },
    { cols: config.cols, stripZoom: config.stripZoom, columnZoom: config.columnZoom, lines },
  ).filter((c) => c.kind === "column");
  const cut = await opened.cut(plan);
  const blocks: Block[] = [
    {
      type: "text",
      text: `Приклад цієї руки — скан ${scan} цієї парафії, перевірене читання: вирізки колонки імен (як для твого скана) і прийнятий файл. За ним дивись, як ця рука пише літери, скорочення й знаки повтору і як рядок скана стає рядком файла. Люди на твоєму скані інші: написання з прикладу не підказка для них.`,
    },
  ];
  for (const img of cut) blocks.push({ type: "text", text: `приклад ${describe(img.crop)}` }, imageBlock(img.bytes));
  const file = fs.readFileSync(path.join(rel(config.chain.dir), `${scan}.txt`), "utf8");
  blocks.push({
    type: "text",
    text: `Прийнятий файл скана ${scan}:\n${file.trim()}\n\nКінець прикладу. Далі — твій скан.`,
    cache_control: { type: "ephemeral", ttl: "1h" },
  });
  return blocks;
}

// ---------------------------------------------------------------- one scan

interface TurnLog { turn: number; tools: string[]; tokens: Tokens; usd: number; stop: string | null; batchMinutes?: number }
type Status = "active" | "pending" | "accepted" | "failed";
interface ScanState {
  readonly scan: string;
  readonly opened: Awaited<ReturnType<typeof opener>>;
  readonly lines: MarkupLine[];
  readonly messages: Anthropic.Beta.BetaMessageParam[];
  readonly logs: TurnLog[];
  readonly freshSurnames: Counter;
  readonly started: number;
  total: Tokens;
  cropCount: number;
  status: Status;
  /** A file that passed the check against a placeholder of the previous scan, waiting for the real one. */
  pending?: { id: string; text: string; others: Block[] };
}

const reading = (): readonly string[] => scansToRead;
const stateOf = new Map<string, ScanState>();
const isFable = config.model.startsWith("claude-fable");

/** The request of one turn: the same for a stream and for a batch, but for the fallback beta. */
function turnParams(messages: Anthropic.Beta.BetaMessageParam[], maxTokens = 32000): Anthropic.Beta.MessageCreateParamsNonStreaming {
  return {
    model: config.model,
    max_tokens: maxTokens,
    ...(isFable ? {} : { thinking: { type: "adaptive" as const } }),
    output_config: { effort: config.effort },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral", ttl: "1h" } }],
    tools,
    messages,
  };
}

function prevTextFor(scan: string): string {
  const index = config.parish.indexOf(scan);
  const prev = index > 0 ? config.parish[index - 1] : undefined;
  if (prev === undefined) return "попереднього скана немає";
  const prevState = stateOf.get(prev);
  const prevRead = fs.existsSync(path.join(outDir, `${prev}.txt`)) || fs.existsSync(path.join(corpusDir, `${prev}.txt`));
  if ((prevState !== undefined && prevState.status !== "accepted") || !prevRead) {
    return `Попередній скан ${prev} читається одночасно з цим, його кінця ще немає. Перші рядки сторінки без голови — \`cont -\` (\`cont - spouse\`, коли слова показують, що дружина голови вже записана: «дѣти ихъ» тощо). Лічильники першого чоловіка й першої жінки кожної сторінки пиши явно, з номерів скана.`;
  }
  const freshPrev = path.join(outDir, `${prev}.txt`);
  const isFresh = fs.existsSync(freshPrev) && !config.chain.scans.includes(prev);
  const file = isFresh ? freshPrev : path.join(corpusDir, `${prev}.txt`);
  const all = fs.readFileSync(file, "utf8").split("\n");
  let start = all.length - 1;
  while (start > 0 && !/^\d+[^;]*;H;/u.test(all[start] ?? "")) start -= 1;
  const tail = all.slice(Math.max(0, start)).filter((l) => l.trim() !== "");
  return `Попередній скан ${prev} (${isFresh ? "прочитано цим прогоном, не перевірено" : "перевірене читання"}) закінчився так:\n${tail.join("\n")}\nЛічильники після нього: ч. ${String(lastSummary?.counters.m ?? "?")}, ж. ${String(lastSummary?.counters.f ?? "?")}; останній двір має дружину голови: ${lastSummary?.lastHeadHasSpouse === true ? "так" : "ні"}.`;
}

async function startScan(run: string, scan: string, example: Block[]): Promise<ScanState | undefined> {
  const rawFile = path.join(rel(config.rawDir), `${scan}.jpg`);
  const opened = await opener(new Uint8Array(fs.readFileSync(rawFile)));
  const lines = modelLines(linesDb, scan);
  const plan = cropPlan(
    { width: opened.width, height: opened.height },
    { cols: config.cols, stripZoom: config.stripZoom, columnZoom: config.columnZoom, lines },
  );
  const first = await opened.cut(plan);
  const content: Block[] = [...example];
  const colsText = Object.entries(config.cols).map(([p, [a, b]]) => `cols ${p} ${String(a)} ${String(b)}`).join("\n");
  content.push({
    type: "text",
    text: `Скан ${scan}, ${String(opened.width)}×${String(opened.height)} px, рік ${String(config.year)}.\nРядки cols для файла:\n${colsText}\nРядків розмітки моделі на скані: ${String(lines.length)}.\n\n${prevTextFor(scan)}`,
  });
  for (const img of first) {
    content.push({ type: "text", text: describe(img.crop) });
    content.push(imageBlock(img.bytes));
  }
  if (argv.includes("--dry")) {
    // No API call: the images of the first message, the size of the request and the tools on words.
    const dryDir = path.join(workDir, `dry-${scan}`);
    fs.mkdirSync(dryDir, { recursive: true });
    let pixels = 0;
    for (const img of first) {
      fs.writeFileSync(path.join(dryDir, `${img.crop.name}.jpg`), img.bytes);
      pixels += (img.crop.outW + img.crop.left + img.crop.right) * img.crop.outH;
    }
    console.log(`${scan}: ${String(first.length)} images, ≈${String(Math.round(pixels / 750))} image tokens; system ${String(SYSTEM.length)} chars; lines ${String(lines.length)}; example blocks ${String(example.length)}`);
    console.log(content.find((b): b is Anthropic.Beta.BetaTextBlockParam => b.type === "text" && b.text.startsWith("Скан"))?.text);
    const counted = await client.beta.messages.countTokens({ model: config.model, system: [{ type: "text", text: SYSTEM }], tools, messages: [{ role: "user", content }] });
    console.log(`  counted input tokens of the first request: ${String(counted.input_tokens)}`);
    const ref = path.join(corpusDir, `${scan}.txt`);
    if (fs.existsSync(ref)) console.log("check of the verified reading:", JSON.stringify(tryDraft(run, scan, fs.readFileSync(ref, "utf8"), false)));
    return undefined;
  }
  const freshSurnames = new Counter();
  for (const row of freshRows()) freshSurnames.add(row.surname);
  const state: ScanState = {
    scan,
    opened,
    lines,
    messages: [{ role: "user", content }],
    logs: [],
    freshSurnames,
    started: Date.now(),
    total: noTokens(),
    cropCount: 0,
    status: "active",
  };
  stateOf.set(scan, state);
  return state;
}

/** Every scan read in this run before this one is in the chain already. */
function predecessorsAccepted(scan: string): boolean {
  for (const other of reading()) {
    if (other === scan) return true;
    if (stateOf.get(other)?.status !== "accepted") return false;
  }
  return true;
}

/** A placeholder of every scan read in this run before this one and not yet accepted: one
 *  household per page, with or without the spouse as the draft's first `cont` needs. It names a
 *  place of its own, so a draft's `place -` has something to continue even when the chain has none. */
function placeholder(scan: string, withSpouse: boolean): string {
  const rows = (page: string, y: number, spouse: boolean): string[] => [
    `page ${page}`,
    "place Пробное",
    "section -",
    `${String(y)};H;m;Иванъ;;Пробный;40`,
    "= Пробный Иванъ",
    ...(spouse ? [`${String(y + 100)};W;f;Анна;;;38`, "= Жена его Анна"] : []),
  ];
  const [l, r] = Object.keys(config.cols);
  return [`scan ${scan}`, `year ${String(config.year)}`, ...Object.entries(config.cols).map(([p, [a, b]]) => `cols ${p} ${String(a)} ${String(b)}`), ...rows(l ?? "L", 1300, true), ...rows(r ?? "R", 1300, withSpouse), ""].join("\n");
}

/** The check of a draft whose previous scans are not in the chain yet: on a copy of the chain with
 *  placeholders of them. It finds errors of the file itself; the real check comes in order. */
function tryWithPlaceholders(run: string, scan: string, text: string): { ok: true } | { ok: false; error: string } {
  const tryDir = path.join(workDir, `try-${scan}`);
  fs.rmSync(tryDir, { recursive: true, force: true });
  fs.cpSync(chainDir, tryDir, { recursive: true });
  const withSpouse = /^cont\s+-\s+spouse/mu.test(text) || !/^cont\s+-/mu.test(text);
  try {
    for (const other of reading()) {
      if (other === scan) break;
      if (stateOf.get(other)?.status === "accepted") continue;
      const file = path.join(workDir, `placeholder-${other}.txt`);
      fs.writeFileSync(file, placeholder(other, withSpouse));
      try {
        compactInto(tryDir, run, file);
      } catch (error) {
        // A placeholder that does not fit the chain says nothing of the draft: leave it to the check in order.
        console.log(`  ${scan}: placeholder of ${other} not accepted (${errorText(error)}), the draft waits unchecked`);
        return { ok: true };
      }
    }
    const file = path.join(workDir, `draft-${scan}.txt`);
    fs.writeFileSync(file, text);
    compactInto(tryDir, run, file);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: errorText(error) };
  } finally {
    fs.rmSync(tryDir, { recursive: true, force: true });
  }
}

function accept(state: ScanState, text: string, summary: Summary): void {
  fs.writeFileSync(path.join(outDir, `${state.scan}.txt`), text);
  lastSummary = summary;
  state.status = "accepted";
  delete state.pending;
  console.log(`  ${state.scan}: accepted ${JSON.stringify(summary)}`);
}

/** Takes one reply of the model: runs its tools and either ends the scan or adds the next user turn. */
async function takeReply(run: string, state: ScanState, reply: Anthropic.Beta.BetaMessage, batchMinutes?: number): Promise<void> {
  const { scan } = state;
  const turn = state.logs.length + 1;
  const tokens = tokensOf(reply.usage);
  state.total = addTokens(state.total, tokens);
  state.messages.push({ role: "assistant", content: reply.content as Block[] });
  const uses = reply.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
  state.logs.push({ turn, tools: uses.map((u) => u.name), tokens, usd: costOf(tokens), stop: reply.stop_reason, ...(batchMinutes === undefined ? {} : { batchMinutes }) });
  console.log(`  ${scan} turn ${String(turn)}: ${uses.map((u) => u.name).join(", ") || reply.stop_reason} — $${costOf(tokens).toFixed(3)} (in ${String(tokens.input)}, read ${String(tokens.cacheRead)}, write ${String(tokens.write5m + tokens.write1h)}, out ${String(tokens.output)})`);
  if (reply.stop_reason === "refusal" || reply.stop_reason === "max_tokens") {
    console.log(`  ${scan}: stopped (${reply.stop_reason})`);
    state.status = "failed";
    return;
  }
  const results: Block[] = [];
  let submitted: { id: string; text: string } | undefined;
  if (uses.length === 0) results.push({ type: "text", text: "Надішли файл скана інструментом submit." });
  for (const use of uses) {
    try {
      if (use.name === "crop") {
        const { regions } = CropInput.parse(use.input);
        const crops = regions.slice(0, 6).map((r) => {
          state.cropCount += 1;
          return zoomCrop(`c${String(state.cropCount)}`, state.lines, r, state.opened);
        });
        const cut = await state.opened.cut(crops);
        const blocks: (Anthropic.Beta.BetaTextBlockParam | Anthropic.Beta.BetaImageBlockParam)[] = [];
        if (regions.length > 6) blocks.push({ type: "text", text: `Показано перші 6 ділянок з ${String(regions.length)}.` });
        for (const img of cut) blocks.push({ type: "text", text: describe(img.crop) }, imageBlock(img.bytes));
        results.push({ type: "tool_result", tool_use_id: use.id, content: blocks });
      } else if (use.name === "surname") {
        results.push({ type: "tool_result", tool_use_id: use.id, content: surnameReport(WordsInput.parse(use.input).words, state.freshSurnames) });
      } else if (use.name === "given") {
        const input = GivenInput.parse(use.input);
        results.push({ type: "tool_result", tool_use_id: use.id, content: givenReport(input.words, input.kind) });
      } else if (use.name === "family") {
        results.push({ type: "tool_result", tool_use_id: use.id, content: familyReport(FamilyInput.parse(use.input).surnames, scan) });
      } else if (use.name === "submit") {
        let text = SubmitInput.parse(use.input).text.replace(/^```[^\n]*\n|\n```\s*$/gu, "");
        if (!text.endsWith("\n")) text += "\n";
        const named = (/^scan\s+(\S+)/mu.exec(text) ?? [])[1];
        if (named !== scan) {
          results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: `Не прийнято: файл каже «scan ${named ?? ""}», а скан ${scan}` });
        } else if (predecessorsAccepted(scan)) {
          const checked = tryDraft(run, scan, text, true);
          if (checked.ok) {
            accept(state, text, checked.summary);
            return;
          }
          results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: `Не прийнято: ${checked.error}` });
          console.log(`  ${scan}: rejected — ${checked.error}`);
        } else {
          const checked = tryWithPlaceholders(run, scan, text);
          if (checked.ok) submitted = { id: use.id, text };
          else {
            results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: `Не прийнято: ${checked.error}` });
            console.log(`  ${scan}: rejected (with placeholders) — ${checked.error}`);
          }
        }
      } else {
        results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: `немає інструмента ${use.name}` });
      }
    } catch (error) {
      results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: `помилка: ${errorText(error)}` });
    }
  }
  if (submitted !== undefined) {
    // The file is right by itself; it goes into the chain when the scans before it are there.
    state.status = "pending";
    state.pending = { ...submitted, others: results };
    console.log(`  ${scan}: passed with placeholders, waits for the previous scans`);
    return;
  }
  addNextTurn(state, results, turn);
}

function addNextTurn(state: ScanState, results: Block[], turn: number): void {
  const spent = costOf(state.total);
  if (turn >= config.maxTurns || spent > config.maxUsd * 1.3) {
    console.log(`  ${state.scan}: out of turns or budget ($${spent.toFixed(2)}), stopped`);
    state.status = "failed";
    return;
  }
  if (turn >= config.maxTurns - 2 || spent > config.maxUsd * 0.8) {
    results.push({ type: "text", text: `Лишилось ${String(config.maxTurns - turn)} кроків і мало бюджету: надішли файл submit зараз, з тим, що вже прочитано (сумніви — \`!\`).` });
  }
  state.messages.push({ role: "user", content: results });
  state.status = "active";
}

/** Files that passed with placeholders go into the chain in the order of the scans; a file the real
 *  chain refuses goes back to its reader with the error. */
function acceptInOrder(run: string): void {
  for (const scan of reading()) {
    const state = stateOf.get(scan);
    if (state === undefined || state.status === "accepted") continue;
    if (state.status !== "pending" || state.pending === undefined) return;
    const { id, text, others } = state.pending;
    const checked = tryDraft(run, scan, text, true);
    if (checked.ok) {
      accept(state, text, checked.summary);
      continue;
    }
    console.log(`  ${scan}: refused after the previous scan — ${checked.error}`);
    delete state.pending;
    addNextTurn(state, [...others, { type: "tool_result", tool_use_id: id, is_error: true, content: `Не прийнято після запису попереднього скана: ${checked.error}` }], state.logs.length);
    return;
  }
}

function finish(state: ScanState): void {
  const usd = costOf(state.total);
  const done = state.status === "accepted";
  const report = { scan: state.scan, model: config.model, mode: config.mode, example: config.example ?? null, done, turns: state.logs.length, crops: state.cropCount, minutes: (Date.now() - state.started) / 60000, usd, tokens: state.total, turnsLog: state.logs };
  fs.writeFileSync(path.join(outDir, `${state.scan}.cost.json`), `${JSON.stringify(report, null, 2)}\n`);
  // The transcript without image data, to see what the model asked and thought.
  const light = state.messages.map((m) => ({
    role: m.role,
    content: typeof m.content === "string" ? m.content : (m.content ?? []).map((b) => {
      if (b.type === "image") return { type: "image" };
      if (b.type === "tool_result" && Array.isArray(b.content)) return { ...b, content: b.content.map((c) => (c.type === "image" ? { type: "image" } : c)) };
      return b;
    }),
  }));
  fs.writeFileSync(path.join(workDir, `transcript-${state.scan}.json`), JSON.stringify(light, null, 1));
  console.log(`${state.scan}: ${done ? "done" : `NOT done (${state.status})`}, ${String(state.logs.length)} turns, ${String(state.cropCount)} crops, $${usd.toFixed(3)}, ${report.minutes.toFixed(1)} min`);
}

// ---------------------------------------------------------------- the two modes

async function readStreamed(run: string, example: Block[]): Promise<void> {
  for (const scan of scansToRead) {
    const state = await startScan(run, scan, example);
    if (state === undefined) continue;
    while (state.status === "active") {
      const stream = client.beta.messages.stream({
        ...turnParams(state.messages),
        cache_control: { type: "ephemeral", ...(config.convTtl === "1h" ? { ttl: "1h" as const } : {}) },
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      await takeReply(run, state, await stream.finalMessage());
    }
    finish(state);
  }
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** The prefix shared by the first turn of every scan (system, tools, the example) written into the
 *  cache once, before the batch, so the batch reads it instead of writing it per scan. */
async function warm(example: Block[]): Promise<Tokens> {
  if (example.length === 0) return noTokens();
  const reply = await client.beta.messages.create({
    ...turnParams([{ role: "user", content: [...example, { type: "text", text: "warmup" }] }], 0),
  });
  const tokens = tokensOf(reply.usage);
  console.log(`warm: write ${String(tokens.write5m + tokens.write1h)}, read ${String(tokens.cacheRead)}, in ${String(tokens.input)}`);
  return tokens;
}

async function readBatched(run: string, example: Block[]): Promise<void> {
  const states: ScanState[] = [];
  for (const scan of scansToRead) {
    const state = await startScan(run, scan, example);
    if (state !== undefined) states.push(state);
  }
  if (states.length === 0) return;
  // The warm request is not a batch: full price, but only the write of the shared prefix.
  const warmTokens = await warm(example);
  const warmUsd = costOf(warmTokens) / half;
  const batches: { id: string; step: number; requests: number; minutes: number }[] = [];
  const errorsOf = new Map<string, number>();
  // --resume <id,id…>: steps sent by a run that stopped; their results are taken from the batches
  // (kept 29 days) instead of sending them again, turn by turn in the order of the first run, so the
  // tool results come out the same as the model saw them.
  const resumeAt = argv.indexOf("--resume");
  const resumed = resumeAt === -1 ? [] : (argv[resumeAt + 1] ?? "").split(",").filter((id) => id !== "");
  const replies: { scan: string; turn: number; message: Anthropic.Beta.BetaMessage }[] = [];
  for (const id of resumed) {
    while ((await client.beta.messages.batches.retrieve(id)).processing_status !== "ended") await pause(15000);
    for await (const item of await client.beta.messages.batches.results(id)) {
      const match = /^s(.+)-t(\d+)$/u.exec(item.custom_id);
      if (match?.[1] === undefined || item.result.type !== "succeeded") continue;
      replies.push({ scan: match[1], turn: Number(match[2]), message: item.result.message });
    }
    batches.push({ id, step: 0, requests: 0, minutes: 0 });
    console.log(`resumed ${id}`);
  }
  const lastTurn = replies.reduce((m, r) => Math.max(m, r.turn), 0);
  for (let turn = 1; turn <= lastTurn; turn += 1) {
    for (const reply of replies.filter((r) => r.turn === turn)) {
      const state = stateOf.get(reply.scan);
      if (state?.status === "active" && state.logs.length + 1 === turn) await takeReply(run, state, reply.message);
    }
    acceptInOrder(run);
  }
  for (let step = lastTurn + 1; step <= config.maxTurns + 2; step += 1) {
    const active = states.filter((s) => s.status === "active");
    if (active.length === 0) break;
    const requests = active.map((s) => ({
      custom_id: `s${s.scan}-t${String(s.logs.length + 1)}`,
      params: {
        ...turnParams(s.messages),
        cache_control: { type: "ephemeral" as const, ...(config.convTtl === "1h" ? { ttl: "1h" as const } : {}) },
      },
    }));
    // A batch takes at most 256 MB: the images make a request of several megabytes, so a long
    // parish goes as several batches of one step.
    const groups: (typeof requests)[] = [];
    let size = 0;
    for (const request of requests) {
      const bytes = JSON.stringify(request).length;
      const last = groups.at(-1);
      if (last === undefined || size + bytes > 150_000_000) {
        groups.push([request]);
        size = bytes;
      } else {
        last.push(request);
        size += bytes;
      }
    }
    const sent = Date.now();
    const ids: string[] = [];
    for (const group of groups) ids.push((await client.beta.messages.batches.create({ requests: group })).id);
    console.log(`step ${String(step)}: batches ${ids.join(", ")}, ${String(active.length)} requests`);
    const counts: unknown[] = [];
    for (const id of ids) {
      let batch = await client.beta.messages.batches.retrieve(id);
      while (batch.processing_status !== "ended") {
        await pause(15000);
        batch = await client.beta.messages.batches.retrieve(id);
      }
      counts.push(batch.request_counts);
    }
    const minutes = (Date.now() - sent) / 60000;
    batches.push({ id: ids.join(","), step, requests: active.length, minutes });
    console.log(`step ${String(step)}: ended in ${minutes.toFixed(1)} min ${JSON.stringify(counts)}`);
    for (const id of ids) for await (const item of await client.beta.messages.batches.results(id)) {
      const scan = /^s(.+)-t\d+$/u.exec(item.custom_id)?.[1];
      const state = scan === undefined ? undefined : stateOf.get(scan);
      if (state === undefined) continue;
      if (item.result.type === "succeeded") await takeReply(run, state, item.result.message, minutes);
      else {
        // A request that fails twice (a bad conversation, not a busy server) stops its scan.
        const errors = (errorsOf.get(state.scan) ?? 0) + 1;
        errorsOf.set(state.scan, errors);
        if (errors >= 2) state.status = "failed";
        console.log(`  ${state.scan}: ${item.result.type}${item.result.type === "errored" ? ` ${JSON.stringify(item.result.error)}` : ""} — ${errors >= 2 ? "stopped" : "sent again next step"}`);
      }
    }
    acceptInOrder(run);
  }
  for (const state of states) finish(state);
  const total = states.reduce((sum, s) => sum + costOf(s.total), warmUsd);
  fs.writeFileSync(path.join(outDir, "run.json"), `${JSON.stringify({ model: config.model, mode: config.mode, example: config.example ?? null, warm: { tokens: warmTokens, usd: warmUsd }, batches, usd: total }, null, 2)}\n`);
  console.log(`run: $${total.toFixed(3)} (warm $${warmUsd.toFixed(3)}), ${String(batches.length)} batches, ${batches.reduce((m, b) => m + b.minutes, 0).toFixed(1)} min of batches`);
}

const run = setUpChain();
console.log(`chain run ${run}, counters ${JSON.stringify(lastSummary?.counters)}`);
const example = await exampleBlocks();
if (config.mode === "batch" && !argv.includes("--dry")) await readBatched(run, example);
else await readStreamed(run, example);
linesDb.close();
