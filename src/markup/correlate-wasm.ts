// The inner loop of `correlate1d` in WebAssembly SIMD. The ridge filter of the segmenter does over
// 15 billion multiplications per wide spread, and plain JavaScript does them one at a time; here
// two go at once, on numbers that stay in registers for the whole kernel.
//
// Doubles are used and added in the very order of the scalar loop, so every output is the same to
// the last bit: the speed changes no markup. The module is assembled below instead of being shipped
// as a binary, so there is nothing to build and the source is all there is.

/** The part of the WebAssembly API used here (the project does not load the DOM types). */
declare const WebAssembly: {
  readonly Module: new (bytes: Uint8Array) => object;
  readonly Instance: new (module: object) => { readonly exports: Record<string, unknown> };
};

/** Pixels a kernel computes at once. */
export const BLOCK = 8;

/** Runs a kernel over `blocks` blocks of BLOCK pixels; all but `blocks` and `radius` are in bytes. */
type Kernel = (
  src: number,
  srcStep: number,
  out: number,
  outStep: number,
  blocks: number,
  stride: number,
  weights: number,
  radius: number,
) => void;

/**
 * How the two taps at the same distance from the centre are added up, `b` being mirrored with the
 * sign of the weights: `apart` is s + w·a ± w·b, `paired` is s + w·(a ± b). They round differently.
 */
export type TapOrder = "apart" | "paired";

// --- The assembler: the few instructions the kernels need ------------------------------------

type Code = readonly number[];

function leb(value: number): Code {
  const out: number[] = [];
  let rest = value;
  while (rest > 127) {
    out.push((rest & 127) | 128);
    rest >>>= 7;
  }
  return [...out, rest];
}

const I32 = 0x7f;
const V128 = 0x7b;
const get = (local: number): Code => [0x20, local];
const set = (local: number): Code => [0x21, local];
const i32Const = (value: number): Code => [0x41, value]; // 0–63 only: one byte of signed LEB128
const I32_ADD: Code = [0x6a];
const I32_SUB: Code = [0x6b];
const simd = (op: number): Code => [0xfd, ...leb(op)];
const loadPair = (offset: number): Code => [...simd(0x00), 3, ...leb(offset)];
const LOAD_SPLAT: Code = [...simd(0x0a), 3, 0];
const storeFour = (offset: number): Code => [...simd(0x0b), 2, ...leb(offset)];
/** Two vectors into one: the low halves of both. */
const LOW_HALVES: Code = [
  ...simd(0x0d),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 16, 17, 18, 19, 20, 21, 22, 23],
];
const F64_ADD = simd(0xf0);
const F64_SUB = simd(0xf1);
const F64_MUL = simd(0xf2);
const TO_F32 = simd(0x5e);

/** `local += value` and `local -= value` for an i32 on the stack made by `value`. */
const increase = (local: number, value: Code): Code => [
  ...get(local),
  ...value,
  ...I32_ADD,
  ...set(local),
];
const decrease = (local: number, value: Code): Code => [
  ...get(local),
  ...value,
  ...I32_SUB,
  ...set(local),
];

/** Repeats `body` while `counter` is not zero, one less each time. */
const countdown = (counter: number, body: Code): Code => [
  ...[0x02, 0x40, 0x03, 0x40], // block, loop
  ...[...get(counter), 0x45, 0x0d, 1], // leave the block when the counter is zero
  ...body,
  ...decrease(counter, i32Const(1)),
  ...[0x0c, 0, 0x0b, 0x0b], // back to the loop; end, end
];

/** The body of one kernel. */
function kernelCode(order: TapOrder, minus: boolean): Code {
  const [src, srcStep, out, outStep, blocks, stride, weights, radius] = [0, 1, 2, 3, 4, 5, 6, 7];
  const [ahead, behind, weight, left] = [8, 9, 10, 11];
  const w = 12;
  const sums = [13, 14, 15, 16];
  const join = minus ? F64_SUB : F64_ADD;
  const at = (pointer: number, k: number): Code => [...get(pointer), ...loadPair(k * 16)];
  const tap = (sum: number, k: number): Code =>
    order === "apart"
      ? [
          ...[...get(sum), ...get(w), ...at(ahead, k), ...F64_MUL, ...F64_ADD],
          ...[...get(w), ...at(behind, k), ...F64_MUL, ...join, ...set(sum)],
        ]
      : [
          ...[...get(sum), ...get(w), ...at(ahead, k), ...at(behind, k), ...join],
          ...[...F64_MUL, ...F64_ADD, ...set(sum)],
        ];
  const store = (low: number, high: number, offset: number): Code => [
    ...get(out),
    ...[...get(low), ...TO_F32, ...get(high), ...TO_F32, ...LOW_HALVES],
    ...storeFour(offset),
  ];
  return countdown(blocks, [
    ...[...get(weights), ...LOAD_SPLAT, ...set(w)],
    ...sums.flatMap((sum, k) => [...get(w), ...at(src, k), ...F64_MUL, ...set(sum)]),
    ...[...get(src), ...get(stride), ...I32_ADD, ...set(ahead)],
    ...[...get(src), ...get(stride), ...I32_SUB, ...set(behind)],
    ...[...get(weights), ...i32Const(8), ...I32_ADD, ...set(weight)],
    ...[...get(radius), ...set(left)],
    ...countdown(left, [
      ...[...get(weight), ...LOAD_SPLAT, ...set(w)],
      ...sums.flatMap(tap),
      ...increase(ahead, get(stride)),
      ...decrease(behind, get(stride)),
      ...increase(weight, i32Const(8)),
    ]),
    ...store(13, 14, 0),
    ...store(15, 16, 16),
    ...increase(src, get(srcStep)),
    ...increase(out, get(outStep)),
  ]);
}

const KERNELS = [
  { name: "apart+", order: "apart", minus: false },
  { name: "apart-", order: "apart", minus: true },
  { name: "paired+", order: "paired", minus: false },
  { name: "paired-", order: "paired", minus: true },
] as const;

function moduleBytes(): Uint8Array {
  const section = (id: number, content: Code): Code => [id, ...leb(content.length), ...content];
  const vector = (items: readonly Code[]): Code => [...leb(items.length), ...items.flat()];
  const text = (s: string): Code => vector(Array.from(s, (c) => [c.charCodeAt(0)]));
  const params = Array.from({ length: 8 }, () => [I32]);
  const bodies = KERNELS.map((k) => {
    const locals = vector([
      [4, I32],
      [5, V128],
    ]);
    const body = [...locals, ...kernelCode(k.order, k.minus), 0x0b];
    return [...leb(body.length), ...body];
  });
  return Uint8Array.from([
    ...[0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0],
    ...section(1, vector([[0x60, ...vector(params), 0]])),
    ...section(3, vector(KERNELS.map(() => [0]))),
    ...section(5, vector([[0, 1]])), // one memory of one page, grown on demand
    ...section(
      7,
      vector([[...text("memory"), 2, 0], ...KERNELS.map((k, i) => [...text(k.name), 0, i])]),
    ),
    ...section(10, vector(bodies)),
  ]);
}

// --- The interface ---------------------------------------------------------------------------

interface Memory {
  readonly buffer: ArrayBuffer;
  grow(pages: number): number;
}

const isMemory = (value: unknown): value is Memory =>
  typeof value === "object" && value !== null && "buffer" in value && "grow" in value;
const isKernel = (value: unknown): value is Kernel => typeof value === "function";

interface Kernels {
  readonly memory: Memory;
  readonly run: (order: TapOrder, minus: boolean) => Kernel;
}

let loaded: Kernels | undefined;

function kernels(): Kernels {
  if (loaded !== undefined) return loaded;
  const { exports } = new WebAssembly.Instance(new WebAssembly.Module(moduleBytes()));
  const { memory } = exports;
  if (!isMemory(memory)) throw new Error("the correlation module exports no memory");
  loaded = {
    memory,
    run(order, minus) {
      const kernel = exports[`${order}${minus ? "-" : "+"}`];
      if (!isKernel(kernel)) throw new Error("the correlation module lacks a kernel");
      return kernel;
    },
  };
  return loaded;
}

const PAGE = 65536;

/** Buffers of the module: the caller fills `input`, calls `run` and reads `output`. */
export interface Correlator {
  /** Rows of BLOCK pixels (`down`) or one line of pixels (`along`), `radius` more on both ends. */
  readonly input: Float64Array;
  readonly output: Float32Array;
  readonly run: () => void;
}

/**
 * A correlation of `blocks` blocks of BLOCK pixels with the symmetric (or, with `minus`,
 * antisymmetric) weights whose centre and one side are `half`. `down`: taps are whole blocks apart,
 * the blocks lie one under another; `along`: taps are pixels apart, the blocks make up one line.
 * The buffers are shared: they are good until the next call of this function.
 */
export function correlator(
  half: Float64Array,
  minus: boolean,
  direction: "down" | "along",
  blocks: number,
): Correlator {
  const { memory, run } = kernels();
  const radius = half.length - 1;
  const step = direction === "down" ? BLOCK : 1;
  const inputLength = blocks * BLOCK + 2 * radius * step;
  const weightsBytes = Math.ceil(half.length / 8) * 64; // the buffers start on cache lines
  const inputBytes = Math.ceil(inputLength / 8) * 64;
  const outputLength = blocks * BLOCK;
  const missing = weightsBytes + inputBytes + outputLength * 4 - memory.buffer.byteLength;
  if (missing > 0) memory.grow(Math.ceil(missing / PAGE));
  new Float64Array(memory.buffer, 0, half.length).set(half);
  const kernel = run(direction === "down" ? "apart" : "paired", minus);
  const centre = weightsBytes + radius * step * 8;
  const output = weightsBytes + inputBytes;
  return {
    input: new Float64Array(memory.buffer, weightsBytes, inputLength),
    output: new Float32Array(memory.buffer, output, outputLength),
    run: () => {
      kernel(centre, BLOCK * 8, output, BLOCK * 4, blocks, step * 8, 0, radius);
    },
  };
}
