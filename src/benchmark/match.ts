// Pairs of the benchmark: records of the run with records of the reference on the same scan, then
// the scored members of each pair of records one to one.
import type { BankRecord, Frame, Member } from "./members.ts";
import { NAME_FIELDS, nameKey, nameLikeness, type NameCanon } from "./names.ts";

/** Records whose frames overlap less than this (intersection over union) are not one record. */
export const RECORD_IOU = 0.3;
/** Records without a frame pair when their main persons are at least this alike. */
export const RECORD_NAME_LIKENESS = 0.6;
/** Members less alike than this are a missing person and an extra one, not a pair. */
export const MEMBER_LIKENESS = 0.5;
/** What a different gender takes off the likeness of two members. */
const GENDER_PENALTY = 0.3;

export interface RecordPair {
  readonly reference: BankRecord;
  readonly run: BankRecord;
  readonly by: "markup" | "name";
}

export interface RecordMatch {
  readonly pairs: readonly RecordPair[];
  readonly missing: readonly BankRecord[];
  readonly extra: readonly BankRecord[];
}

function iou(a: Frame, b: Frame): number {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  const area = (f: Frame): number => (f.x1 - f.x0) * (f.y1 - f.y0);
  return inter / (area(a) + area(b) - inter);
}

/** How alike two members are by their names (and gender), 0…1. */
export function memberLikeness(canon: NameCanon, a: Member, b: Member): number {
  let sum = 0;
  let fields = 0;
  for (const field of NAME_FIELDS) {
    const left = a[field];
    const right = b[field];
    if (left === null && right === null) continue;
    fields += 1;
    if (left === null || right === null) continue;
    sum += nameLikeness(nameKey(canon, field, left), nameKey(canon, field, right));
  }
  const names = fields === 0 ? 0 : sum / fields;
  const gender = a.gender !== null && b.gender !== null && a.gender !== b.gender;
  return Math.max(0, names - (gender ? GENDER_PENALTY : 0));
}

/** Greedy pairs of the best scores first; ties are broken by the order of the inputs. */
function greedy<T, U>(
  left: readonly T[],
  right: readonly U[],
  score: (a: T, b: U) => number,
  threshold: number,
): [number, number][] {
  const candidates: [number, number, number][] = [];
  left.forEach((a, i) => {
    right.forEach((b, j) => {
      const s = score(a, b);
      if (s > 0 && s >= threshold) candidates.push([s, i, j]);
    });
  });
  candidates.sort((x, y) => y[0] - x[0] || x[1] - y[1] || x[2] - y[2]);
  const usedLeft = new Set<number>();
  const usedRight = new Set<number>();
  const pairs: [number, number][] = [];
  for (const [, i, j] of candidates) {
    if (usedLeft.has(i) || usedRight.has(j)) continue;
    usedLeft.add(i);
    usedRight.add(j);
    pairs.push([i, j]);
  }
  return pairs;
}

/** Records of the run paired with records of the reference, scan by scan. */
export function matchRecords(
  canon: NameCanon,
  reference: readonly BankRecord[],
  run: readonly BankRecord[],
): RecordMatch {
  const pairs: RecordPair[] = [];
  const scans = [...new Set([...reference, ...run].map((r) => r.scan))];
  for (const scan of scans) {
    const refs = reference.filter((r) => r.scan === scan);
    const runs = run.filter((r) => r.scan === scan);
    const byFrame = greedy(
      refs,
      runs,
      (a, b) => (a.frame === undefined || b.frame === undefined ? 0 : iou(a.frame, b.frame)),
      RECORD_IOU,
    );
    for (const [i, j] of byFrame) {
      const a = refs[i];
      const b = runs[j];
      if (a !== undefined && b !== undefined) pairs.push({ reference: a, run: b, by: "markup" });
    }
    const leftRefs = refs.filter((_, i) => !byFrame.some(([x]) => x === i));
    const leftRuns = runs.filter((_, j) => !byFrame.some(([, y]) => y === j));
    const main = (r: BankRecord): Member | undefined => r.members.find((m) => m.main);
    const byName = greedy(
      leftRefs,
      leftRuns,
      (a, b) => {
        const x = main(a);
        const y = main(b);
        return x === undefined || y === undefined ? 0 : memberLikeness(canon, x, y);
      },
      RECORD_NAME_LIKENESS,
    );
    for (const [i, j] of byName) {
      const a = leftRefs[i];
      const b = leftRuns[j];
      if (a !== undefined && b !== undefined) pairs.push({ reference: a, run: b, by: "name" });
    }
  }
  const pairedRefs = new Set(pairs.map((p) => p.reference));
  const pairedRuns = new Set(pairs.map((p) => p.run));
  return {
    pairs,
    missing: reference.filter((r) => !pairedRefs.has(r)),
    extra: run.filter((r) => !pairedRuns.has(r)),
  };
}

/**
 * The assignment of rows to columns with the least total cost (Hungarian method) for a square
 * matrix; returns for every row its column.
 */
export function assign(cost: readonly (readonly number[])[]): number[] {
  const n = cost.length;
  const at = (i: number, j: number): number => cost[i - 1]?.[j - 1] ?? 0;
  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(n + 1).fill(0);
  const p = new Array<number>(n + 1).fill(0);
  const way = new Array<number>(n + 1).fill(0);
  const get = (xs: number[], k: number): number => xs[k] ?? 0;
  for (let i = 1; i <= n; i += 1) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(n + 1).fill(Infinity);
    const used = new Array<boolean>(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = get(p, j0);
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j += 1) {
        if (used[j] === true) continue;
        const cur = at(i0, j) - get(u, i0) - get(v, j);
        if (cur < get(minv, j)) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (get(minv, j) < delta) {
          delta = get(minv, j);
          j1 = j;
        }
      }
      for (let j = 0; j <= n; j += 1) {
        if (used[j] === true) {
          u[get(p, j)] = get(u, get(p, j)) + delta;
          v[j] = get(v, j) - delta;
        } else minv[j] = get(minv, j) - delta;
      }
      j0 = j1;
    } while (get(p, j0) !== 0);
    do {
      const j1 = get(way, j0);
      p[j0] = get(p, j1);
      j0 = j1;
    } while (j0 !== 0);
  }
  const result = new Array<number>(n).fill(-1);
  for (let j = 1; j <= n; j += 1) {
    const row = get(p, j);
    if (row > 0) result[row - 1] = j - 1;
  }
  return result;
}

export interface MemberPair {
  readonly reference: Member;
  readonly run: Member;
  readonly likeness: number;
}

export interface MemberMatch {
  readonly pairs: readonly MemberPair[];
  readonly missing: readonly Member[];
  readonly extra: readonly Member[];
}

/** The members of two paired records, one to one, by the most total likeness. */
export function matchMembers(
  canon: NameCanon,
  reference: readonly Member[],
  run: readonly Member[],
): MemberMatch {
  const n = Math.max(reference.length, run.length);
  const like = reference.map((a) => run.map((b) => memberLikeness(canon, a, b)));
  const cost = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => 1 - (like[i]?.[j] ?? 0)),
  );
  const columns = assign(cost);
  const pairs: MemberPair[] = [];
  const pairedRun = new Set<number>();
  const missing: Member[] = [];
  reference.forEach((a, i) => {
    const j = columns[i] ?? -1;
    const b = run[j];
    const score = like[i]?.[j] ?? 0;
    if (b === undefined || score < MEMBER_LIKENESS) {
      missing.push(a);
      return;
    }
    pairs.push({ reference: a, run: b, likeness: score });
    pairedRun.add(j);
  });
  return { pairs, missing, extra: run.filter((_, j) => !pairedRun.has(j)) };
}
