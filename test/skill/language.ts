// What counts as Cyrillic prose in a text a model reads (AGENTS.md, «English for models»). The
// skill and the prompts are English; Cyrillic may stay only as data: words of a document,
// notation examples and literal values for the bank. Such data sits in «guillemets», in `code`,
// in a fenced block, in the target of a Markdown link (a heading anchor) or in the front matter
// of SKILL.md (the Ukrainian trigger words of its description).

const CYRILLIC = /\p{Script=Cyrillic}/u;

/** One line with Cyrillic outside the places where data may stand. */
export interface ProseLine {
  readonly line: number;
  readonly text: string;
}

/** Strips what is allowed to be Cyrillic from one line of prose. */
function outsideData(line: string): string {
  return line
    .replace(/\]\([^)]*\)/gu, "]")
    .replace(/`[^`]*`/gu, "")
    .replace(/«[^»]*»/gu, "");
}

/** The lines of a plain text (a prompt) with Cyrillic outside «» and `code`. */
export function cyrillicProse(text: string): ProseLine[] {
  return text
    .split("\n")
    .flatMap((line, index) =>
      CYRILLIC.test(outsideData(line)) ? [{ line: index + 1, text: line }] : [],
    );
}

/** The lines of a Markdown document with Cyrillic outside front matter, fences, code and «». */
export function cyrillicProseInMarkdown(text: string): ProseLine[] {
  const lines = text.split("\n");
  const found: ProseLine[] = [];
  let front = lines[0] === "---";
  let fence = false;
  lines.forEach((line, index) => {
    if (front) {
      if (index > 0 && line === "---") front = false;
      return;
    }
    if (/^\s*(```|~~~)/u.test(line)) {
      fence = !fence;
      return;
    }
    if (!fence && CYRILLIC.test(outsideData(line))) found.push({ line: index + 1, text: line });
  });
  return found;
}

/** Whether a text has any Cyrillic at all. */
export function hasCyrillic(text: string): boolean {
  return CYRILLIC.test(text);
}
