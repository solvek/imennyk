import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseOperator } from "../../src/credits/operator.ts";
import {
  creditFromOperator,
  formatWorkspaceConfig,
  OperatorMigrationError,
  parseWorkspaceConfig,
  setWorkspaceCredit,
  WorkspaceConfigError,
} from "../../src/workspace/config.ts";

describe("parseWorkspaceConfig", () => {
  it("takes the default folders when only the version is given", () => {
    const config = parseWorkspaceConfig("version: 1\n");
    expect(config.cases).toBe("cases");
    expect(config.raw).toBe("raw");
    expect(config.contributor).toBeUndefined();
    expect(config.predok).toBeUndefined();
  });

  it("reads every field", () => {
    const config = parseWorkspaceConfig(
      [
        "version: 1",
        "contributor:",
        '  credit: "[Олена Вигадана](mailto:olena@example.org)"',
        "cases: справи",
        "raw: ~/imennyk-raw",
        "predok:",
        "  mcp: http://127.0.0.1:8080/mcp",
      ].join("\n"),
    );
    expect(config.contributor?.credit).toBe("[Олена Вигадана](mailto:olena@example.org)");
    expect(config.cases).toBe("справи");
    expect(config.raw).toBe("~/imennyk-raw");
    expect(config.predok?.mcp).toBe("http://127.0.0.1:8080/mcp");
  });

  it("names an unknown field", () => {
    expect(() => parseWorkspaceConfig("version: 1\ntoken: abc\n")).toThrow(/token: unknown field/);
  });

  it("refuses a token next to the Predok address", () => {
    expect(() =>
      parseWorkspaceConfig("version: 1\npredok:\n  mcp: https://api.predok.ai/mcp\n  token: abc\n"),
    ).toThrow(/predok\.token: unknown field/);
  });

  it("refuses an address that is not http(s)", () => {
    expect(() => parseWorkspaceConfig("version: 1\npredok:\n  mcp: ftp://x/mcp\n")).toThrow(
      WorkspaceConfigError,
    );
  });

  it("refuses another version, a blank credit and a missing version", () => {
    expect(() => parseWorkspaceConfig("version: 2\n")).toThrow(/version/);
    expect(() => parseWorkspaceConfig('version: 1\ncontributor:\n  credit: "  "\n')).toThrow(
      /contributor\.credit/,
    );
    expect(() => parseWorkspaceConfig("cases: x\n")).toThrow(/version/);
  });
});

describe("formatWorkspaceConfig", () => {
  it("writes a file that reads back to the same values", () => {
    const text = formatWorkspaceConfig({
      credit: "[Jane Doe](mailto:jane@example.org)",
      cases: "c",
      raw: "/data/raw",
      mcp: "https://api.predok.ai/mcp",
    });
    expect(parseWorkspaceConfig(text)).toEqual({
      version: 1,
      contributor: { credit: "[Jane Doe](mailto:jane@example.org)" },
      cases: "c",
      raw: "/data/raw",
      predok: { mcp: "https://api.predok.ai/mcp" },
    });
  });

  it("writes the defaults and no contributor when none is given", () => {
    expect(parseWorkspaceConfig(formatWorkspaceConfig({}))).toEqual({
      version: 1,
      cases: "cases",
      raw: "raw",
    });
  });
});

describe("setWorkspaceCredit", () => {
  it("sets the credit and keeps comments and other fields", () => {
    const text = "# my notes\nversion: 1\ncases: справи # here\n";
    const updated = setWorkspaceCredit(text, "[Jane Doe](mailto:jane@example.org)");
    expect(updated).toContain("# my notes");
    expect(updated).toContain("# here");
    const config = parseWorkspaceConfig(updated);
    expect(config.contributor?.credit).toBe("[Jane Doe](mailto:jane@example.org)");
    expect(config.cases).toBe("справи");
  });

  it("replaces a credit that is there", () => {
    const text = formatWorkspaceConfig({ credit: "Old Name" });
    expect(parseWorkspaceConfig(setWorkspaceCredit(text, "New Name")).contributor?.credit).toBe(
      "New Name",
    );
  });

  it("refuses a blank credit", () => {
    expect(() => setWorkspaceCredit("version: 1\n", " ")).toThrow();
  });
});

describe("creditFromOperator", () => {
  const credits = [
    "[Олена Вигадана](mailto:olena@example.org)",
    "Jane Doe",
    '[J. O\'Doe](https://example.org/~jane?x=1&y="2") — «редактор»: #1',
  ];

  it.each(credits)("moves %s word for word into the workspace", (credit) => {
    const operator = `# a comment\ncredit: ${JSON.stringify(credit)}\n`;
    const moved = creditFromOperator(operator);
    expect(moved).toBe(parseOperator(operator).credit);
    const config = parseWorkspaceConfig(formatWorkspaceConfig({ credit: moved }));
    expect(config.contributor?.credit).toBe(credit);
  });

  it("names the fields it would lose", () => {
    expect(() => creditFromOperator('credit: "X"\norcid: 0000\nnote: y\n')).toThrow(/orcid, note/);
    expect(() => creditFromOperator('credit: "X"\norcid: 0000\n')).toThrow(OperatorMigrationError);
  });

  it("refuses a file without a credit", () => {
    expect(() => creditFromOperator("credit: ''\n")).toThrow(/no credit/);
    expect(() => creditFromOperator("- a\n")).toThrow(OperatorMigrationError);
  });
});

describe("the sample workspace of the skill", () => {
  it("reads", () => {
    const text = readFileSync(
      new URL("../../skills/imennyk/assets/workspace.sample.yaml", import.meta.url),
      "utf8",
    );
    expect(parseWorkspaceConfig(text)).toEqual({
      version: 1,
      contributor: { credit: "[Jane Doe](mailto:jane@example.org)" },
      cases: "cases",
      raw: "raw",
    });
  });
});
