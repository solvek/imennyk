// The logo of Imennyk in Gortach is the one in docs/assets.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FAVICON, IMENNYK_LOGO, IMENNYK_MARK } from "../../src/gortach/brand.ts";

const file = readFileSync(new URL("../../docs/assets/imennyk-logo.svg", import.meta.url), "utf8");
const drawing = (svg: string): string | undefined => /\sd="([^"]+)"/u.exec(svg)?.[1];

describe("the logo of Imennyk", () => {
  it("is green: the mark and the icon draw the logo of docs/assets", () => {
    const path = drawing(file);
    expect(path).toBeDefined();
    expect(drawing(IMENNYK_LOGO)).toBe(path);
    expect(file).toContain('stop-color="#155914"');
    expect(file).toContain('stop-color="#3ca92c"');
    for (const svg of [IMENNYK_MARK, decodeURIComponent(FAVICON)]) {
      expect(svg).toContain(IMENNYK_LOGO);
      expect(svg).not.toContain("#1668ff");
    }
  });
});
