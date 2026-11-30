// Thin command line over the markup library: wires the process to runMarkup (command.ts).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { processPlace } from "../workspace/local.ts";
import { runMarkup } from "./command.ts";
import { openBllaSegmenter, sharpCodec } from "./node.ts";

// The model of the skill: beside the built script (skills/imennyk/scripts/ → ../assets/), or from
// src/markup/ in the repository.
const candidates = [
  join(import.meta.dirname, "../assets/blla.onnx"),
  join(import.meta.dirname, "../../skills/imennyk/assets/blla.onnx"),
];
const bundledModel = candidates.find((path) => existsSync(path)) ?? candidates[0] ?? "blla.onnx";

process.exitCode = await runMarkup(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => new Date().toISOString(),
  openSegmenter: openBllaSegmenter,
  openCodec: sharpCodec,
  bundledModel,
});
