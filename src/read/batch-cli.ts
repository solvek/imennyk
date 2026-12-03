// Thin command line over the batch reading: wires the process to runReadBatch (batch-command.ts).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { processPlace } from "../workspace/local.ts";
import { runReadBatch } from "./batch-command.ts";
import { sharpOpener } from "./batch-node.ts";

// The recipe of the skill: beside the built script (skills/imennyk/scripts/ → ../references/), or
// from src/read/ in the repository.
const recipes = [
  join(import.meta.dirname, "../references/document-types/confession.md"),
  join(import.meta.dirname, "../../skills/imennyk/references/document-types/confession.md"),
];
const recipe = recipes.find((path) => existsSync(path));

process.exitCode = await runReadBatch(process.argv.slice(2), {
  ...processPlace(),
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  openScans: sharpOpener,
  recipe: recipe === undefined ? "" : readFileSync(recipe, "utf8"),
});
