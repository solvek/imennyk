// The core of the markup runs anywhere (Node, a browser, a hosted version): it imports no local
// programs, no file system and none of the heavy packages; those live in node.ts and the CLI.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve(import.meta.dirname, "../../src/markup");
const CORE = [
  "segmenter.ts",
  "raster.ts",
  "blla.ts",
  "kraken/vectorize.ts",
  "kraken/polygon.ts",
  "kraken/order.ts",
];
const IMPORT =
  /(?:^|\n)\s*(?:import|export)\s[^"']*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gu;

/** Every module a file reaches through its imports, relative ones followed. */
function reach(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  for (const m of readFileSync(file, "utf8").matchAll(IMPORT)) {
    const spec = m[1] ?? m[2];
    if (spec === undefined) continue;
    if (spec.startsWith(".")) reach(join(dirname(file), spec), seen);
    else seen.add(spec);
  }
  return seen;
}

describe("imports of the markup", () => {
  it.each(CORE)("%s reaches no local program, file system or heavy package", (file) => {
    const reached = [...reach(join(SRC, file))].filter((m) => !m.startsWith("/"));
    expect(
      reached.filter((m) =>
        /^(node:)?(child_process|fs|fs\/promises|os|net|http|https)$|^sharp$|^onnxruntime/u.test(m),
      ),
    ).toEqual([]);
    expect(reached).toEqual([]);
  });

  it.each(["bank.ts", "command.ts", "node.ts", "cli.ts"])("%s starts no local program", (file) => {
    expect([...reach(join(SRC, file))].filter((m) => m.includes("child_process"))).toEqual([]);
  });
});
