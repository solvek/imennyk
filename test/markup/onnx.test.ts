// The onnxruntime adapter runs a model on the CPU with fixed threads: the right shape, the numbers
// of the model, the same numbers on every run; and the whole segmenter runs through it.
import { describe, expect, it } from "vitest";
import { createBllaSegmenter } from "../../src/markup/blla.ts";
import { onnxRunner, sha256Hex } from "../../src/markup/node.ts";
import { fakePage } from "./fixtures.ts";
import { tinyConvModel, tinyWeight } from "./onnx-model.ts";

const NOWHERE = "/nonexistent-runtime";

describe("onnxRunner", () => {
  it("returns a quarter-size map of four channels with the model's numbers", async () => {
    const { run, close } = await onnxRunner(tinyConvModel(), NOWHERE);
    try {
      const h = 8;
      const w = 12;
      const input = Float32Array.from({ length: 3 * h * w }, (_, i) => (i % 11) / 10);
      const out = await run(input, h, w);
      expect([out.channels, out.height, out.width]).toEqual([4, 2, 3]);
      // Output channel 2 at row 1, column 2 computed by hand.
      let expected = 0;
      for (let c = 0; c < 3; c++)
        for (let ky = 0; ky < 4; ky++)
          for (let kx = 0; kx < 4; kx++)
            expected +=
              tinyWeight(2, c, ky * 4 + kx) * (input[c * h * w + (4 + ky) * w + 8 + kx] ?? 0);
      expect(out.data[2 * 6 + 1 * 3 + 2]).toBeCloseTo(expected, 4);
      const again = await run(input, h, w);
      expect([...again.data]).toEqual([...out.data]);
    } finally {
      await close();
    }
  });

  it("drives the segmenter to the same result twice", { timeout: 30_000 }, async () => {
    const model = tinyConvModel();
    const { run, close } = await onnxRunner(model, NOWHERE);
    try {
      const seg = createBllaSegmenter(run, sha256Hex(model), { inputHeight: 64 });
      const a = await seg.segment(fakePage());
      const b = await seg.segment(fakePage());
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
      expect(a.tool).toMatch(/^imennyk-blla 1\.0 sha256:[0-9a-f]{12} h64$/u);
    } finally {
      await close();
    }
  });
});
