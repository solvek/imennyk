// `imennyk submit <package>`: the consent of the person, a new submission, the file straight into
// the storage by the signed address, the confirmation (docs/changes/contracts/predok-api.md, 4).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hasKnownSource, KNOWN_SOURCE_NOTICE } from "../../submit/check.ts";
import { BANK_ENTRY } from "../../submit/manifest.ts";
import { PackageError, readPackage } from "../../submit/package.ts";
import { PredokError } from "../errors.ts";
import { type CommandContext, type CommandSpec, UsageError } from "../io.ts";
import { completeSubmission, openSubmission, putFile, readConsent } from "../submissions.ts";

const HELP = `usage: imennyk submit <package> [--accept-terms VERSION] [--lang uk|en] [--json]
Sends a package made by \`imennyk pack\` to Predok. Needs a login (\`imennyk login\`).
It shows the terms of sending (the consent text) and asks you to confirm. Without a terminal the
terms must be accepted by the flag --accept-terms with their current version: a person reads the
terms first, an agent never accepts them on its own. The file goes straight into the storage by
a signed address; sending costs no units. Predok says what it did in its own words, and that is
what is printed: units for a contribution appear only after it is accepted, and only when Predok
says that it awards them.
Exit codes: 0 sent, 1 error, 2 wrong arguments, 3 login needed, 5 Predok did not accept the
request (sending is off, the file is too big, the terms changed, the bank version is not accepted).
--json   one JSON object on stdout, the text on stderr`;

const YES = /^(так|т|yes|y)$/iu;

async function run(context: CommandContext): Promise<number> {
  const { io, out, values } = context;
  const [arg] = context.args;
  if (arg === undefined) throw new UsageError("submit needs a package file");
  const lang = values.lang ?? "uk";
  if (lang !== "uk" && lang !== "en") throw new UsageError("--lang is uk or en");

  const path = resolve(io.cwd, arg);
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(path));
  } catch {
    throw new PredokError("failed", `could not read ${path}`);
  }
  let pack;
  try {
    pack = readPackage(bytes);
  } catch (error) {
    if (error instanceof PackageError) {
      throw new PredokError("failed", `${path} is not a package of Imennyk: ${error.message}`);
    }
    throw error;
  }

  const client = context.client();
  // Without a login there is nothing to send: say so before the terms are shown.
  await client.mcp();
  const consent = await readConsent(client, lang);
  if (!consent.uploadsEnabled) {
    throw new PredokError("rejected", "Predok does not take submissions now", {
      reason: "uploads_disabled",
    });
  }
  const version = pack.manifest.bank.user_version;
  if (!consent.accept.bankVersions.includes(version)) {
    throw new PredokError(
      "rejected",
      `Predok accepts banks of version ${consent.accept.bankVersions.join(", ")} for now, and the package holds a bank of version ${String(version)}. ` +
        "Imennyk does not downgrade a bank: this package cannot be sent now.",
      { reason: "version", accepted_versions: consent.accept.bankVersions, bank_version: version },
    );
  }
  if (pack.size > consent.accept.maxBytes) {
    throw new PredokError(
      "rejected",
      `the package is too large: ${String(pack.size)} bytes, the limit is ${String(consent.accept.maxBytes)}`,
      { reason: "too_large", max_bytes: consent.accept.maxBytes },
    );
  }

  const unpacked = consent.accept.maxUnpackedBytes;
  if (unpacked !== undefined && pack.manifest.bank.size > unpacked) {
    throw new PredokError(
      "rejected",
      `the bank is too large: ${String(pack.manifest.bank.size)} bytes, the limit is ${String(unpacked)}`,
      { reason: "too_large", max_unpacked_bytes: unpacked },
    );
  }

  const notices = knownSourceNotices(pack.bank);
  for (const line of notices) out.note(`! ${line}`);

  out.say(`Terms of sending (version ${consent.version}):`);
  out.say(consent.text);
  if (consent.url !== undefined) out.say(consent.url);
  const given = values["accept-terms"];
  if (given !== undefined) {
    if (given !== consent.version) {
      throw new PredokError(
        "rejected",
        `you accepted version ${given}, but the current one is ${consent.version}: read the terms above and repeat with --accept-terms ${consent.version}`,
        { reason: "consent_version", version: consent.version },
      );
    }
  } else if (io.interactive) {
    const answer = await io.ask("Confirm? [yes/no] ");
    if (!YES.test(answer.trim())) {
      throw new PredokError("failed", "No consent given: nothing was sent");
    }
  } else {
    throw new UsageError(
      `no terminal to ask: read the terms above and repeat with --accept-terms ${consent.version}`,
    );
  }

  const ticket = await openSubmission(client, {
    filename: basename(path),
    size: pack.size,
    sha256: pack.sha256,
    consentVersion: consent.version,
  });
  await putFile(io.fetch, ticket, bytes);
  const done = await completeSubmission(client, ticket.id, lang);
  if (done.state === "rejected") {
    throw new PredokError("rejected", done.message ?? `Submission #${String(ticket.id)} rejected`, {
      reason: done.reason ?? "rejected",
      id: ticket.id,
      state: done.state,
    });
  }
  out.say(done.message ?? `Submission #${String(ticket.id)} received.`);
  out.result({
    submitted: true,
    id: ticket.id,
    state: done.state,
    awards_enabled: done.awards_enabled ?? consent.awardsEnabled,
    ...(done.message === undefined ? {} : { message: done.message }),
    ...(done.page === undefined ? {} : { page: done.page }),
    consent_version: consent.version,
    notices,
    known_source: notices.length > 0,
  });
  return 0;
}

/** Opens the bank of the package (a copy in a scratch folder) and warns about a case Predok knows. */
function knownSourceNotices(bank: Uint8Array): string[] {
  const dir = mkdtempSync(join(tmpdir(), "imennyk-submit-"));
  try {
    const file = join(dir, BANK_ENTRY);
    writeFileSync(file, bank);
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return hasKnownSource(db) ? [KNOWN_SOURCE_NOTICE] : [];
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const submitCommand: CommandSpec = {
  help: HELP,
  options: ["accept-terms", "lang", "mcp"],
  args: { min: 1, max: 1 },
  run,
};
