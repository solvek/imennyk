// The ratchet of «English for models» (AGENTS.md): everything a model reads in the skill and in the
// prompts is English. Cyrillic costs two to three times the tokens, and these texts are loaded in
// every reading session. Words of a document stay as written, inside «», `code` or a fenced block.
// Do not weaken these tests: wrap a document word, or translate the line.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  batchInstructions,
  CONFESSION_BATCH_PREFACE,
  scanContent,
} from "../../src/read/confession-batch.ts";
import { ANSWER_LANGUAGE } from "../../src/read/language.ts";
import { MARRIAGE_INSTRUCTIONS, pagePrompt } from "../../src/read/prompt.ts";
import { RECHECK_PREFACE, recheckInstructions } from "../../src/read/recheck.ts";
import { EMPTY_STATE } from "../../src/read/state.ts";
import { cyrillicProse, cyrillicProseInMarkdown, hasCyrillic } from "./language.ts";

const ROOT = join(import.meta.dirname, "../..");
const SKILL = join(ROOT, "skills/imennyk");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function report(found: readonly { line: number; text: string }[], file: string): string[] {
  return found.map(({ line, text }) => `${file}:${String(line)}: ${text.slice(0, 120)}`);
}

describe("the language check itself", () => {
  it("finds a Ukrainian sentence and lets document words, code, anchors and fences pass", () => {
    const text = [
      "---",
      "description: Use for «індексувати справу», сповідний розпис",
      "---",
      "# Reading («Читання»)",
      "The form says «Женихъ»; write `Сидорукъ`; see [above](#reading-читання).",
      "Читай збільшеними вирізками.",
      "```",
      "place Владимиръ settlement",
      "```",
      "A word ѣ outside quotes.",
    ].join("\n");
    expect(cyrillicProseInMarkdown(text).map((l) => l.line)).toEqual([6, 10]);
    expect(cyrillicProse("Return «Іван» and nothing else.")).toEqual([]);
    expect(cyrillicProse("Поверни JSON.")).toHaveLength(1);
  });
});

describe("the skill's documents", () => {
  const files = walk(SKILL).filter((path) => path.endsWith(".md"));

  it("are found", () => {
    expect(files.map((f) => relative(SKILL, f))).toContain(
      "references/document-types/confession.md",
    );
  });

  it("are English: Cyrillic only in «», code, fences, link targets and the front matter", () => {
    const found = files.flatMap((file) =>
      report(cyrillicProseInMarkdown(readFileSync(file, "utf8")), relative(ROOT, file)),
    );
    expect(found, "translate these lines or wrap the document words in «» or `code`").toEqual([]);
  });

  it("keep Ukrainian trigger words next to the English description of SKILL.md", () => {
    const head =
      /^---\n([\s\S]*?)\n---\n/u.exec(readFileSync(join(SKILL, "SKILL.md"), "utf8"))?.[1] ?? "";
    const description = /^description: (.*)$/mu.exec(head)?.[1] ?? "";
    expect(description).toMatch(/^[A-Z][a-z]/u);
    expect(description).toContain("«сповідний розпис»");
  });

  it("keep the old Ukrainian titles of the sections other repositories cite", () => {
    const read = (path: string): string => readFileSync(join(SKILL, "references", path), "utf8");
    expect(read("document-types/confession.md")).toMatch(
      /^## Compact reading notation \(«Компактна нотація читання»/mu,
    );
    expect(read("workflow.md")).toMatch(/^## Reading with markup \(«Читання з розміткою»\)$/mu);
    expect(read("markup.md")).toMatch(/^# Scan markup \(«Розмітка скана»\)$/mu);
  });
});

describe("the sample Ordo order", () => {
  it("is English, with no Cyrillic at all", () => {
    const text = readFileSync(join(SKILL, "assets/ordo-order.sample.yaml"), "utf8");
    expect(hasCyrillic(text)).toBe(false);
  });
});

describe("the prompts to reading models", () => {
  const prompts: Record<string, string> = {
    MARRIAGE_INSTRUCTIONS,
    CONFESSION_BATCH_PREFACE,
    RECHECK_PREFACE,
    ANSWER_LANGUAGE,
    pagePrompt: pagePrompt("s1", { ...EMPTY_STATE, pending: "a witness" }, ["L1", "R1"], []),
    batchInstructions: batchInstructions({
      recipe: "# Recipe",
      notes: "Rules.",
      dictionaries: { surnames: [], lists: [] },
    }),
    batchInstructionsWithSurnames: batchInstructions({
      recipe: "# Recipe",
      dictionaries: { surnames: ["Smith"], lists: [] },
    }),
    recheckInstructions: recheckInstructions("Rules."),
    scanContent: scanContent({
      scan: "s1",
      width: 4000,
      height: 3000,
      pages: [
        { name: "L", x0: 0, x1: 2000 },
        { name: "R", x0: 2000, x1: 4000 },
      ],
      modelLines: 0,
      images: [],
    })
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n"),
  };

  it("are English: Cyrillic only in «» (document words, literal values for the bank)", () => {
    const found = Object.entries(prompts).flatMap(([name, text]) =>
      report(cyrillicProse(text), name),
    );
    expect(found).toEqual([]);
  });

  it("keep the words of the document as written and the person's language in notes", () => {
    // Only a model reads the prompt; a person reads the notes in the Gortach (AGENTS.md).
    expect(ANSWER_LANGUAGE).toContain("Words of the document stay exactly as written");
    expect(ANSWER_LANGUAGE).toContain(
      "Notes and doubt comments in your own words are in Ukrainian",
    );
    expect(ANSWER_LANGUAGE).not.toMatch(/answer in English|notes[^.]*in English/iu);
    for (const [name, text] of Object.entries({
      MARRIAGE_INSTRUCTIONS,
      CONFESSION_BATCH_PREFACE,
      RECHECK_PREFACE,
    })) {
      expect(text, name).toContain(ANSWER_LANGUAGE);
    }
  });
});
