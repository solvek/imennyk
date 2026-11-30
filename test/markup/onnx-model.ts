// A tiny ONNX model written byte by byte for the tests of the onnxruntime adapter: one Conv with a
// 4×4 kernel and stride 4 from 3 channels to 4, so it answers like blla does (a quarter of the
// input, four channels). No real weights anywhere.

function varint(n: number): number[] {
  const out: number[] = [];
  let v = n;
  while (v >= 0x80) {
    out.push((v % 0x80) | 0x80);
    v = Math.floor(v / 0x80);
  }
  out.push(v);
  return out;
}

const key = (field: number, wire: number): number[] => varint(field * 8 + wire);
const int = (field: number, n: number): number[] => [...key(field, 0), ...varint(n)];
const bytes = (field: number, b: readonly number[]): number[] => [
  ...key(field, 2),
  ...varint(b.length),
  ...b,
];
const str = (field: number, s: string): number[] => bytes(field, [...new TextEncoder().encode(s)]);

function valueInfo(name: string, dims: readonly (number | string)[]): number[] {
  const shape = dims.flatMap((d) => bytes(1, typeof d === "number" ? int(1, d) : str(2, d)));
  const tensor = [...int(1, 1), ...bytes(2, shape)];
  return [...str(1, name), ...bytes(2, bytes(1, tensor))];
}

/** The weight of the stand-in Conv for output o, input channel c, kernel position k. */
export function tinyWeight(o: number, c: number, k: number): number {
  return (((o * 3 + c) * 16 + k) % 7) / 7 - 0.4;
}

export function tinyConvModel(): Uint8Array {
  const weights = new Float32Array(4 * 3 * 16);
  for (let o = 0; o < 4; o++)
    for (let c = 0; c < 3; c++)
      for (let k = 0; k < 16; k++) weights[(o * 3 + c) * 16 + k] = tinyWeight(o, c, k);
  const ints = (name: string, values: readonly number[]): number[] => [
    ...str(1, name),
    ...values.flatMap((v) => int(8, v)),
    ...int(20, 7),
  ];
  const node = [
    ...str(1, "image"),
    ...str(1, "w"),
    ...str(2, "logits"),
    ...str(3, "conv"),
    ...str(4, "Conv"),
    ...bytes(5, ints("kernel_shape", [4, 4])),
    ...bytes(5, ints("strides", [4, 4])),
  ];
  const initializer = [
    ...[4, 3, 4, 4].flatMap((d) => int(1, d)),
    ...int(2, 1),
    ...str(8, "w"),
    ...bytes(9, [...new Uint8Array(weights.buffer)]),
  ];
  const graph = [
    ...bytes(1, node),
    ...str(2, "tiny"),
    ...bytes(5, initializer),
    ...bytes(11, valueInfo("image", [1, 3, "h", "w"])),
    ...bytes(12, valueInfo("logits", [1, 4, "oh", "ow"])),
  ];
  return new Uint8Array([
    ...int(1, 8),
    ...str(2, "imennyk-test"),
    ...bytes(7, graph),
    ...bytes(8, int(2, 17)),
  ]);
}
