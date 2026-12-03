// Built by `pnpm build:skill` from src/; do not edit by hand.
import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);
import {
  openBllaSegmenter,
  runMarkup,
  sharpCodec
} from "./chunk-VZFUOYVF.mjs";
import "./chunk-KJQVJ3YW.mjs";
import "./chunk-QWSU7RHB.mjs";
import "./chunk-MO7PCADM.mjs";
import {
  processPlace
} from "./chunk-DPMAV2L7.mjs";

// src/markup/cli.ts
import { existsSync } from "node:fs";
import { join } from "node:path";
var candidates = [
  join(import.meta.dirname, "../assets/blla.onnx"),
  join(import.meta.dirname, "../../skills/imennyk/assets/blla.onnx")
];
var bundledModel = candidates.find((path) => existsSync(path)) ?? candidates[0] ?? "blla.onnx";
process.exitCode = await runMarkup(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => (/* @__PURE__ */ new Date()).toISOString(),
  openSegmenter: openBllaSegmenter,
  openCodec: sharpCodec,
  bundledModel
});
