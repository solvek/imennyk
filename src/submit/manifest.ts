// `manifest.json` of the submission package (docs/changes/contracts/submission-package.md,
// section 3). The manifest is a hint: the server counts everything again from the bank.
import { z } from "zod";

export const PACKAGE_FORMAT = "imennyk-submission";
export const PACKAGE_FORMAT_VERSION = 1;
export const MANIFEST_FILE = "manifest.json";
export const BANK_ENTRY = "case.sqlite";

export const Manifest = z
  .object({
    format: z.literal(PACKAGE_FORMAT),
    format_version: z.literal(PACKAGE_FORMAT_VERSION),
    created_at: z.iso.datetime(),
    tool: z.object({ name: z.string(), version: z.string() }),
    bank: z.object({
      file: z.literal(BANK_ENTRY),
      user_version: z.number().int().positive(),
      size: z.number().int().nonnegative(),
      sha256: z.string().regex(/^[0-9a-f]{64}$/u),
    }),
    case: z.object({
      repository: z.string().optional(),
      callno: z.string().optional(),
      title: z.string(),
    }),
    contributor: z.object({ credit: z.string() }).optional(),
    counts: z.object({
      scans: z.number().int(),
      persons: z.number().int(),
      events: z.number().int(),
      ties: z.number().int(),
    }),
    run: z.object({
      id: z.number().int(),
      model: z.string(),
      wer: z.number(),
      sample_size: z.number().int(),
      sample_errors: z.number().int(),
    }),
  })
  .loose();

export type Manifest = z.infer<typeof Manifest>;
