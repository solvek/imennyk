// Builds the submission package from a bank: a clean snapshot (`VACUUM INTO`), the local check,
// the manifest and the archive. The bank itself is opened read-only and never changed: a bank of
// an older version stays that version. The snapshot leaves out the marks «checked by a human». Where the snapshot lives is given by the caller.
import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  type Accept,
  checkBank,
  KNOWN_SOURCE_NOTICE,
  type Problem,
  type SampleFacts,
} from "./check.ts";
import {
  BANK_ENTRY,
  MANIFEST_FILE,
  Manifest,
  PACKAGE_FORMAT,
  PACKAGE_FORMAT_VERSION,
} from "./manifest.ts";
import { writeZip } from "./zip.ts";

export interface PackInput {
  /** The bank file; opened read-only. */
  readonly bankPath: string;
  /** An existing folder for the snapshot; the snapshot is removed when the work is done. */
  readonly scratchDir: string;
  /** What the server accepts; undefined when it could not be asked. */
  readonly accept: Accept | undefined;
  /** Let a sample worse than the threshold pass. */
  readonly allowWeakSample: boolean;
  readonly now: Date;
  readonly tool: { readonly name: string; readonly version: string };
  /** The credit line of the person who sends the bank. */
  readonly credit: string | undefined;
}

export type PackResult =
  | {
      readonly ok: true;
      readonly zip: Uint8Array;
      readonly manifest: Manifest;
      /** The measure of the bank, summed over the runs that left data. */
      readonly sample: SampleFacts | undefined;
      /** What the person should know before sending; not a refusal. */
      readonly notices: readonly string[];
      /** Problems that were let pass (a weak sample). */
      readonly warnings: readonly Problem[];
      readonly unverified: readonly string[];
    }
  | {
      readonly ok: false;
      readonly problems: readonly Problem[];
      readonly unverified: readonly string[];
      /** The version of the bank (`pragma user_version`). */
      readonly bankVersion: number;
    };

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** A clean snapshot of the bank: no free pages, no journal files, not in WAL mode. */
function snapshot(bankPath: string, scratchDir: string): { bytes: Uint8Array; file: string } {
  const file = join(scratchDir, `snapshot-${String(process.pid)}.sqlite`);
  rmSync(file, { force: true });
  const source = new DatabaseSync(bankPath, { readOnly: true });
  try {
    source.prepare("vacuum into ?").run(file);
  } finally {
    source.close();
  }
  // The copy is ours; if the bank was in WAL mode the copy is too, and a package must not be.
  const copy = new DatabaseSync(file);
  try {
    copy.exec("pragma journal_mode = delete");
    // The marks «checked by a human» (bank v20) and «corrected by a human» (v21) stay in the bank:
    // Predok gets the case without them.
    let cleared = false;
    for (const table of ["verification", "correction"]) {
      const marks = copy
        .prepare("select 1 from sqlite_master where type = 'table' and name = ?")
        .get(table);
      if (marks === undefined) continue;
      copy.exec(`delete from ${table}`);
      cleared = true;
    }
    if (cleared) copy.exec("vacuum");
  } finally {
    copy.close();
  }
  return { bytes: new Uint8Array(readFileSync(file)), file };
}

/** Checks the bank and, when it passes, builds the package. */
export function packBank(input: PackInput): PackResult {
  const { bytes, file } = snapshot(input.bankPath, input.scratchDir);
  try {
    const db = new DatabaseSync(file, { readOnly: true });
    let check;
    try {
      check = checkBank(db, bytes, input.accept);
    } finally {
      db.close();
    }
    const problems = [...check.problems];
    if (
      input.accept?.maxUnpackedBytes !== undefined &&
      bytes.length > input.accept.maxUnpackedBytes
    ) {
      problems.push({
        code: "format",
        message: `the bank is too large: ${String(bytes.length)} bytes, the limit is ${String(input.accept.maxUnpackedBytes)}`,
      });
    }
    const blocking = problems.filter((p) => p.weakSample !== true || !input.allowWeakSample);
    const warnings = problems.filter((p) => p.weakSample === true && input.allowWeakSample);
    const run = check.facts.run;
    if (blocking.length > 0 || run === undefined || run.wer === null) {
      return {
        ok: false,
        problems: blocking,
        unverified: check.unverified,
        bankVersion: check.facts.userVersion,
      };
    }
    const manifest: Manifest = {
      format: PACKAGE_FORMAT,
      format_version: PACKAGE_FORMAT_VERSION,
      created_at: input.now.toISOString().replace(/\.\d{3}Z$/u, "Z"),
      tool: { name: input.tool.name, version: input.tool.version },
      bank: {
        file: BANK_ENTRY,
        user_version: check.facts.userVersion,
        size: bytes.length,
        sha256: sha256Hex(bytes),
      },
      case: check.facts.case,
      ...(input.credit === undefined ? {} : { contributor: { credit: input.credit } }),
      counts: check.facts.counts,
      run: {
        id: run.id,
        model: run.model,
        wer: run.wer,
        sample_size: run.sample_size ?? 0,
        sample_errors: run.sample_errors ?? 0,
      },
    };
    const zip = writeZip(
      [
        {
          name: MANIFEST_FILE,
          data: new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
        },
        { name: BANK_ENTRY, data: bytes },
      ],
      input.now,
    );
    if (input.accept !== undefined && zip.length > input.accept.maxBytes) {
      return {
        ok: false,
        problems: [
          {
            code: "format",
            message: `the package is too large: ${String(zip.length)} bytes, the limit is ${String(input.accept.maxBytes)}`,
          },
        ],
        unverified: check.unverified,
        bankVersion: check.facts.userVersion,
      };
    }
    return {
      ok: true,
      zip,
      manifest,
      sample: check.facts.sample,
      notices: check.facts.knownSource ? [KNOWN_SOURCE_NOTICE] : [],
      warnings,
      unverified: check.unverified,
    };
  } finally {
    rmSync(file, { force: true });
  }
}
