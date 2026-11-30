// Thin command line over the markup library: wires the process to runMarkup (command.ts).
import { processPlace } from "../workspace/local.ts";
import { runMarkup } from "./command.ts";
import { openBllaSegmenter, sharpCodec } from "./node.ts";

process.exitCode = await runMarkup(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  now: () => new Date().toISOString(),
  openSegmenter: openBllaSegmenter,
  openCodec: sharpCodec,
});
