// The model that comes with the skill: the file described beside it, and a blla network that
// onnxruntime opens and runs (four maps at a quarter of the input).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { onnxRunner, sha256Hex } from "../../src/markup/node.ts";

const ASSETS = join(import.meta.dirname, "../../skills/imennyk/assets");

describe("the model of the skill", () => {
  it("is the file its description names", () => {
    const bytes = new Uint8Array(readFileSync(join(ASSETS, "blla.onnx")));
    expect(readFileSync(join(ASSETS, "blla.onnx.md"), "utf8")).toContain(sha256Hex(bytes));
  });

  it(
    "runs in onnxruntime and answers with four quarter-size maps",
    { timeout: 30_000 },
    async () => {
      const { run, close } = await onnxRunner(
        new Uint8Array(readFileSync(join(ASSETS, "blla.onnx"))),
        "/nonexistent-runtime",
      );
      try {
        const out = await run(new Float32Array(3 * 64 * 48), 64, 48);
        expect([out.channels, out.height, out.width]).toEqual([4, 16, 12]);
      } finally {
        await close();
      }
    },
  );
});
