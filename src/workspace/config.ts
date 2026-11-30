// The configuration of a workspace: `imennyk.yaml` at the top of the folder Imennyk runs from.
// It says who the contributor is, where the case folders and the raw scans are, and which Predok
// it talks to. It never holds secrets: the sign-in token lives in ~/.config/imennyk/.
import { Document, isMap, parse, parseDocument } from "yaml";
import { z } from "zod";

/** The name of the configuration file at the top of a workspace. */
export const WORKSPACE_FILE = "imennyk.yaml";

/** Where the case folders are when the configuration does not say. */
export const DEFAULT_CASES = "cases";

/** Where the raw scans are when the configuration does not say. */
export const DEFAULT_RAW = "raw";

const Credit = z.string().trim().min(1);

const WorkspaceConfigSchema = z.strictObject({
  version: z.literal(1),
  /** The person who sends what is indexed here; the same line goes into every run. */
  contributor: z.strictObject({ credit: Credit }).optional(),
  /** The folder of cases: relative to the workspace, absolute, or from `~/`. */
  cases: z.string().trim().min(1).default(DEFAULT_CASES),
  /** The folder of raw scans, kept out of git: relative to the workspace, absolute, or from `~/`. */
  raw: z.string().trim().min(1).default(DEFAULT_RAW),
  predok: z
    .strictObject({
      /** The MCP address of Predok (predok-api.md, section 1). */
      mcp: z.url({ protocol: /^https?$/ }).optional(),
    })
    .optional(),
});

export type WorkspaceConfig = z.infer<typeof WorkspaceConfigSchema>;

/** A configuration that does not pass the schema; the message names each wrong field. */
export class WorkspaceConfigError extends Error {}

function describe(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const unknown = issue.code === "unrecognized_keys" ? issue.keys : [];
      const base = issue.path.map(String);
      if (unknown.length > 0)
        return unknown.map((key) => `${[...base, key].join(".")}: unknown field`).join("; ");
      return `${base.join(".") || "(top)"}: ${issue.message}`;
    })
    .join("; ");
}

/** Parses the text of `imennyk.yaml`; throws `WorkspaceConfigError` naming the wrong fields. */
export function parseWorkspaceConfig(text: string): WorkspaceConfig {
  const result = WorkspaceConfigSchema.safeParse(parse(text));
  if (!result.success)
    throw new WorkspaceConfigError(`${WORKSPACE_FILE}: ${describe(result.error)}`);
  return result.data;
}

export interface NewWorkspace {
  readonly credit?: string;
  readonly cases?: string;
  readonly raw?: string;
  readonly mcp?: string;
}

/** The text of a new `imennyk.yaml`; it reads back to the same values. */
export function formatWorkspaceConfig(input: NewWorkspace): string {
  const config = WorkspaceConfigSchema.parse({
    version: 1,
    ...(input.credit === undefined ? {} : { contributor: { credit: input.credit } }),
    cases: input.cases ?? DEFAULT_CASES,
    raw: input.raw ?? DEFAULT_RAW,
    ...(input.mcp === undefined ? {} : { predok: { mcp: input.mcp } }),
  });
  const doc = new Document(config);
  doc.commentBefore =
    " The workspace of Imennyk: the tools run from this folder or below it.\n" +
    " contributor.credit: one line of Markdown that goes into the credits of every run.\n" +
    " cases: the folder of cases, one sub-folder <archive>-<call number> per case.\n" +
    " raw: the folder of raw scans, one sub-folder per case; keep it out of git.\n" +
    " No tokens or passwords here: the sign-in lives in ~/.config/imennyk/.";
  return doc.toString();
}

/** The text of `imennyk.yaml` with `contributor.credit` set; comments and other fields stay. */
export function setWorkspaceCredit(text: string, credit: string): string {
  const value = Credit.parse(credit);
  parseWorkspaceConfig(text);
  const doc = parseDocument(text);
  if (!isMap(doc.contents)) throw new WorkspaceConfigError(`${WORKSPACE_FILE}: not a map`);
  doc.setIn(["contributor", "credit"], value);
  const updated = doc.toString();
  parseWorkspaceConfig(updated);
  return updated;
}

/** An operator file that cannot be moved into a workspace without losing something. */
export class OperatorMigrationError extends Error {}

/**
 * The credit of an `operator.yaml`, to be moved into `contributor.credit` word for word. Any field
 * other than `credit` stops the move: nothing is dropped silently.
 */
export function creditFromOperator(text: string): string {
  const value: unknown = parse(text);
  const shape = z.record(z.string(), z.unknown()).safeParse(value);
  if (!shape.success) throw new OperatorMigrationError("operator.yaml is not a map of fields");
  const extra = Object.keys(shape.data).filter((key) => key !== "credit");
  if (extra.length > 0)
    throw new OperatorMigrationError(
      `operator.yaml has fields a workspace does not keep: ${extra.join(", ")}; ` +
        `move them by hand or remove them, then run init again`,
    );
  const credit = Credit.safeParse(shape.data.credit);
  if (!credit.success) throw new OperatorMigrationError("operator.yaml has no credit");
  return credit.data;
}
