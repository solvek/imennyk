import { describe, expect, it } from "vitest";
import { readZip, writeZip, ZipError } from "../../src/submit/zip.ts";

const AT = new Date("2026-11-30T12:00:00Z");
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const LIMITS = { maxFileBytes: 1_000_000 };

describe("zip", () => {
  it("writes what it reads back, deflating only when it is smaller", () => {
    const files = [
      { name: "manifest.json", data: text("{}".repeat(500)) },
      { name: "case.sqlite", data: Uint8Array.from({ length: 64 }, (_, i) => (i * 37) % 251) },
    ];
    const zip = writeZip(files, AT);
    expect(readZip(zip, LIMITS)).toEqual(files);
  });

  it("is the same bytes for the same input", () => {
    const files = [{ name: "a", data: text("hello") }];
    expect(writeZip(files, AT)).toEqual(writeZip(files, AT));
  });

  it("refuses names with a separator or .., a wrong checksum and a cut file", () => {
    for (const name of ["a/b", "a\\b", "..", "x..y"]) {
      expect(() => readZip(writeZip([{ name, data: text("x") }], AT), LIMITS)).toThrow(ZipError);
    }
    const zip = writeZip([{ name: "a", data: text("hello") }], AT);
    const flipped = Uint8Array.from(zip);
    flipped[31] = (flipped[31] ?? 0) ^ 0xff; // the data of the stored file
    expect(() => readZip(flipped, LIMITS)).toThrow(ZipError);
    expect(() => readZip(zip.subarray(0, zip.length - 5), LIMITS)).toThrow(ZipError);
    expect(() => readZip(text("not a zip at all, but long enough to pass"), LIMITS)).toThrow(
      ZipError,
    );
  });

  it("refuses a file bigger than the limit", () => {
    const zip = writeZip([{ name: "a", data: new Uint8Array(100) }], AT);
    expect(() => readZip(zip, { maxFileBytes: 50 })).toThrow(ZipError);
  });
});
