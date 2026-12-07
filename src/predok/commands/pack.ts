// `imennyk pack <case>`: checks the bank of a case at home and builds the submission package.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readOperator } from "../../credits/local.ts";
import type { Accept, Problem } from "../../submit/check.ts";
import { packBank } from "../../submit/pack.ts";
import { VERSION } from "../../version.ts";
import { localCase } from "../../workspace/local.ts";
import { PredokError } from "../errors.ts";
import { type CommandContext, type CommandSpec, UsageError } from "../io.ts";
import { readConsent } from "../submissions.ts";

/** The name Imennyk puts into the manifest. */
export const TOOL = { name: "imennyk", version: VERSION } as const;

const HELP = `usage: imennyk pack <case> [--out FILE] [--force] [--offline] [--allow-weak-sample]
                    [--workspace DIR] [--json]
Checks the bank of the case (a case folder or the key of a case of the workspace) and builds the
package for Predok: one zip with manifest.json and the bank as case.sqlite. The bank is only read: it is not
migrated and not changed. The same checks the server makes are made here; a bank that fails one is
not packed, and the reason is named.
What Predok accepts (versions of the bank, the size, the threshold of the sample) is asked from
Predok (no login needed); without a network, or with --offline, the rest is checked and the output
says what was not checked.
A sample worse than the threshold is packed only with --allow-weak-sample (Predok will reject it
anyway unless the threshold changes). A version of the bank Predok does not accept is never packed.
--out FILE   where to write the package (default: <case key>.imennyk.zip here)
--force      overwrite the file
--json       one JSON object on stdout, the text on stderr`;

/** What Predok accepts, or why it could not be asked. */
async function acceptFromServer(
  context: CommandContext,
): Promise<{ accept: Accept | undefined; why: string | undefined }> {
  if (context.values.offline === true)
    return { accept: undefined, why: "asking Predok is off (--offline)" };
  try {
    const consent = await readConsent(context.client(), "uk");
    return { accept: consent.accept, why: undefined };
  } catch (error) {
    if (!(error instanceof PredokError)) throw error;
    return { accept: undefined, why: `Predok did not answer: ${error.message}` };
  }
}

function describe(problem: Problem): string {
  return `${problem.code}: ${problem.message}`;
}

async function run(context: CommandContext): Promise<number> {
  const { io, out, values } = context;
  const [arg] = context.args;
  if (arg === undefined) throw new UsageError("pack needs a case");
  const workspace = io.workspace(values.workspace);
  const location = localCase(arg, workspace, io.cwd);
  if (!existsSync(location.bank)) {
    throw new PredokError("failed", `the case has no bank: ${location.bank}`);
  }
  const target = resolve(io.cwd, values.out ?? `${location.key}.imennyk.zip`);
  if (existsSync(target) && values.force !== true) {
    throw new PredokError(
      "failed",
      `${target} already exists: --force overwrites it, --out names another place`,
    );
  }

  const { accept, why } = await acceptFromServer(context);
  const credit = readOperator(workspace, { env: io.env, home: io.home });
  const scratch = mkdtempSync(join(tmpdir(), "imennyk-pack-"));
  let result;
  try {
    result = packBank({
      bankPath: location.bank,
      scratchDir: scratch,
      accept,
      allowWeakSample: values["allow-weak-sample"] === true,
      now: io.now(),
      tool: TOOL,
      credit,
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const unverified = [...(why === undefined ? [] : [why]), ...result.unverified];

  if (!result.ok) {
    for (const problem of result.problems) out.note(`✗ ${describe(problem)}`);
    for (const line of unverified) out.note(`? not checked: ${line}`);
    const wrongVersion = result.problems.find((problem) => problem.code === "version");
    if (wrongVersion !== undefined) {
      throw new PredokError("rejected", wrongVersion.message, {
        reason: "version",
        ...(accept === undefined ? {} : { accepted_versions: accept.bankVersions }),
        bank_version: result.bankVersion,
        problems: result.problems,
        unverified,
      });
    }
    throw new PredokError("failed", "The bank is not packed: it does not pass the checks", {
      problems: result.problems,
      unverified,
    });
  }

  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, result.zip);
  const { manifest } = result;
  out.say(
    `Package ${target}: ${String(result.zip.length)} bytes, bank version ${String(manifest.bank.user_version)}, ` +
      `${String(manifest.counts.persons)} persons, ${String(manifest.counts.events)} events, ` +
      `${String(manifest.counts.ties)} ties; ` +
      (result.sample === undefined
        ? ""
        : `bank sample ${String(result.sample.size)} places, errors ${String(result.sample.percent)}%.`),
  );
  for (const warning of result.warnings)
    out.say(`! let through by --allow-weak-sample: ${describe(warning)}`);
  for (const line of result.notices) out.say(`! ${line}`);
  for (const line of unverified) out.say(`? not checked: ${line}`);
  out.result({
    packed: true,
    file: target,
    size: result.zip.length,
    manifest,
    ...(result.sample === undefined ? {} : { sample: result.sample }),
    warnings: result.warnings,
    notices: result.notices,
    known_source: result.notices.length > 0,
    unverified,
  });
  return 0;
}

export const packCommand: CommandSpec = {
  help: HELP,
  options: ["out", "force", "offline", "allow-weak-sample", "workspace", "mcp"],
  args: { min: 1, max: 1 },
  run,
};
