// Scores readings of the agent-read probe against a reference reading of the same scans, after the
// adjudication of the reference (fields where the reference was wrong, fields nobody can read).
// Persons are aligned in order, page by page, as tools/cmp.mjs of the case does. A person counts as a
// name error when the given name, the patronymic or the surname differs after old letters are folded;
// spelling-only differences (ь/і, -ій/-ѣй) and a plural patronymic («Симеоновы») are counted apart.
//   node probes/agent-read/score.ts --ref <dir> --adj <adjudication.json> <scan>… -- <dir> [<dir> …]

import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

const Adjudication = z.object({
  fix: z.array(z.object({ scan: z.string(), page: z.string(), y: z.number(), field: z.string(), value: z.string() })),
  ignore: z.array(z.object({ scan: z.string(), page: z.string(), y: z.number(), field: z.string() })),
  gender: z.array(z.object({ scan: z.string(), page: z.string(), y: z.number() })),
});

const argv = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = argv.indexOf(name);
  if (at === -1) return undefined;
  const value = argv[at + 1];
  argv.splice(at, 2);
  return value;
};
const refDir = option("--ref");
const adjFile = option("--adj");
const split = argv.indexOf("--");
const scans = split === -1 ? [] : argv.slice(0, split);
const dirs = split === -1 ? [] : argv.slice(split + 1).filter((d) => !d.startsWith("--"));
if (refDir === undefined || adjFile === undefined || scans.length === 0 || dirs.length === 0) {
  console.error("usage: node probes/agent-read/score.ts --ref <dir> --adj <file> <scan>… -- <dir>…");
  process.exit(2);
}
const adj = Adjudication.parse(JSON.parse(fs.readFileSync(adjFile, "utf8")));

const FIELDS = ["given", "patronymic", "surname"] as const;
type Field = (typeof FIELDS)[number];
interface Person { page: string; y: number; role: string; gender: string; given: string; patronymic: string; surname: string; age: string }

function persons(file: string): Person[] {
  const rows: Person[] = [];
  let page = "";
  for (const raw of fs.readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (line.startsWith("page ")) page = line.slice(5).trim();
    if (!/^\d/u.test(line)) continue;
    const f = line.split(";").map((part) => part.trim());
    rows.push({ page, y: Number.parseInt(f[0] ?? "0", 10), role: f[1] ?? "", gender: f[2] ?? "", given: f[3] ?? "", patronymic: f[4] ?? "", surname: f[5] ?? "", age: f[6] ?? "" });
  }
  return rows;
}

const fold = (w: string): string =>
  w.toLowerCase().replace(/ъ(?=$|[\s-])/gu, "").replace(/ѣ/gu, "е").replace(/[іїѵ]/gu, "и").replace(/ѳ/gu, "ф").trim();
/** Spellings of one name: ь / і / й before a vowel (Игнатьева, Игнатіева, Игнатева; Михайловъ, Михаиловъ), -ій / -ѣй at the end. */
const spelling = (w: string): string => fold(w).replace(/[ьй]/gu, "и").replace(/ие/gu, "е").replace(/ии$/u, "ей").replace(/еи$/u, "ей");
/** «Симеоновы» and «Симеоновъ» / «Симеонова» are one patronymic in another form. */
const singular = (w: string): string => fold(w).replace(/ы$/u, "").replace(/[аъ]$/u, "");
/** A child of the head in any notation (S, D, C, s@…, d@…, c@…) is one tie; the row after @ is the mother. */
const childRole = (r: string): string => { const letter = r.split("@")[0] ?? ""; return ["S", "D", "C", "s", "d", "c"].includes(letter) ? "C" : r; };

const key = (scan: string, page: string, y: number): string => `${scan}/${page}/${String(y)}`;
const fixes = new Map(adj.fix.map((f) => [`${key(f.scan, f.page, f.y)}/${f.field}`, f.value]));
const ignored = new Set(adj.ignore.map((f) => `${key(f.scan, f.page, f.y)}/${f.field}`));
const eitherGender = new Set(adj.gender.map((g) => key(g.scan, g.page, g.y)));

function reference(scan: string): Person[] {
  return persons(path.join(refDir, `${scan}.txt`)).map((p) => {
    const fixed = { ...p };
    for (const field of [...FIELDS, "age"] as const) {
      const value = fixes.get(`${key(scan, p.page, p.y)}/${field}`);
      if (value !== undefined) fixed[field] = value;
    }
    return fixed;
  });
}

interface Score { persons: number; aligned: number; onlyRef: number; onlyRead: number; nameErrors: number; spellingOnly: number; formOnly: number; ageErrors: number; roleDiffs: number; genderDiffs: number; lines: string[] }

function score(scan: string, dir: string): Score {
  const a = reference(scan);
  const b = persons(path.join(dir, `${scan}.txt`));
  const same = (x: Person, y: Person): boolean => x.page === y.page && (fold(x.given) === fold(y.given) || (x.age !== "" && x.age === y.age) || Math.abs(x.y - y.y) < 40);
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  const at = (i: number, j: number): number => lcs[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const row = lcs[i];
      const x = a[i];
      const y = b[j];
      if (row === undefined || x === undefined || y === undefined) continue;
      row[j] = same(x, y) ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const s: Score = { persons: a.length, aligned: 0, onlyRef: 0, onlyRead: 0, nameErrors: 0, spellingOnly: 0, formOnly: 0, ageErrors: 0, roleDiffs: 0, genderDiffs: 0, lines: [] };
  const show = (p: Person): string => `${scan} ${p.page} y${String(p.y)} ${p.role} ${[p.given, p.patronymic, p.surname].filter((w) => w !== "").join(" ")} ${p.age}`.trim();
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const x = a[i];
    const y = b[j];
    if (x !== undefined && y !== undefined && same(x, y)) {
      s.aligned += 1;
      const k = key(scan, x.page, x.y);
      const name: string[] = [];
      let spell = false;
      let form = false;
      for (const field of FIELDS) {
        if (ignored.has(`${k}/${field}`) || fold(x[field]) === fold(y[field])) continue;
        if (spelling(x[field]) === spelling(y[field])) spell = true;
        else if (field === "patronymic" && x[field] !== "" && singular(x[field]) === singular(y[field])) form = true;
        else name.push(`${field} «${x[field]}» | «${y[field]}»`);
      }
      if (name.length > 0) {
        s.nameErrors += 1;
        s.lines.push(`  name  ${show(x)}: ${name.join("; ")}`);
      } else if (form) s.formOnly += 1;
      else if (spell) s.spellingOnly += 1;
      if (!ignored.has(`${k}/age`) && x.age !== y.age) {
        s.ageErrors += 1;
        s.lines.push(`  age   ${show(x)}: «${x.age}» | «${y.age}»`);
      }
      if (childRole(x.role) !== childRole(y.role)) {
        s.roleDiffs += 1;
        s.lines.push(`  role  ${show(x)}: ${x.role} | ${y.role}`);
      }
      if (!eitherGender.has(k) && x.gender !== y.gender) {
        s.genderDiffs += 1;
        s.lines.push(`  sex   ${show(x)}: ${x.gender} | ${y.gender}`);
      }
      i += 1;
      j += 1;
    } else if (x !== undefined && (y === undefined || at(i + 1, j) >= at(i, j + 1))) {
      s.onlyRef += 1;
      s.lines.push(`  only reference: ${show(x)}`);
      i += 1;
    } else if (y !== undefined) {
      s.onlyRead += 1;
      s.lines.push(`  only reading:   ${show(y)}`);
      j += 1;
    }
  }
  return s;
}

const verbose = !argv.includes("--quiet");
for (const dir of dirs) {
  const total: Omit<Score, "lines"> = { persons: 0, aligned: 0, onlyRef: 0, onlyRead: 0, nameErrors: 0, spellingOnly: 0, formOnly: 0, ageErrors: 0, roleDiffs: 0, genderDiffs: 0 };
  console.log(`== ${dir}`);
  for (const scan of scans) {
    if (!fs.existsSync(path.join(dir, `${scan}.txt`))) {
      console.log(`  ${scan}: no reading`);
      continue;
    }
    const s = score(scan, dir);
    if (verbose) for (const line of s.lines) console.log(line);
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += s[k];
  }
  const pct = total.persons === 0 ? 0 : (100 * total.nameErrors) / total.persons;
  console.log(
    `  TOTAL ${String(total.persons)} persons, aligned ${String(total.aligned)}, missing ${String(total.onlyRef)}, extra ${String(total.onlyRead)}; ` +
      `name errors ${String(total.nameErrors)} (${pct.toFixed(1)} %), form ${String(total.formOnly)}, spelling ${String(total.spellingOnly)}; ` +
      `age ${String(total.ageErrors)}, role ${String(total.roleDiffs)}, sex ${String(total.genderDiffs)}`,
  );
}
