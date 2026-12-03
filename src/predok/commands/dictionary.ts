// `imennyk dictionary pull | list`: the dictionary snapshots of Predok for a case
// (docs/changes/contracts/dictionary-snapshot.md). They are kept in the case folder, under
// `dictionaries/`, and lie under the dictionary of the case when it is read and indexed.
import { existsSync } from "node:fs";
import { caseSnapshotStore } from "../../dictionary/fs.ts";
import { pullSnapshot, SnapshotMismatch, type PullResult } from "../../dictionary/pull.ts";
import {
  DICTIONARY_KINDS,
  isDictionaryKind,
  PLACE_ID,
  type DictionaryKind,
} from "../../dictionary/snapshot.ts";
import { pullIndex } from "../../dictionary/store.ts";
import { localCase } from "../../workspace/local.ts";
import { PredokError } from "../errors.ts";
import { send } from "../http.ts";
import { type CommandContext, type CommandSpec, UsageError } from "../io.ts";

const HELP = `usage: imennyk dictionary pull <case> <place> [--kind surnames|places|sources] [--force]
                                [--workspace DIR] [--mcp URL] [--json]
       imennyk dictionary list <case> [--workspace DIR] [--json]
pull  takes from Predok the dictionary snapshots of a place (its public id, e.g. P256, from the
      address of its page at Predok) for the case: surnames, places, sources (all three unless
      --kind names one). Each file is checked (size, sha256) and kept in <case>/dictionaries/.
      A pair «place + kind» pulled today (the day of Kyiv) is not asked for again (--force asks
      anyway), and a version already kept is not fetched again. Snapshots cost no units, but
      Predok gives at most so many new pairs a day: past that the exit code is 5. Needs a login.
list  the snapshots of the case, without the network.
The snapshots are the base under the dictionary of the case: hints, reading and ingest see them,
and a word of the case overrides the same word of a snapshot.
--json   one JSON object on stdout, the text on stderr`;

const KIND_TITLES: Readonly<Record<DictionaryKind, string>> = {
  surnames: "surnames",
  places: "places",
  sources: "cases",
};

const STATUS_TEXT: Readonly<Record<PullResult["status"], string>> = {
  fetched: "fetched",
  kept: "the same version is already here",
  today: "already taken today, Predok was not asked",
};

function caseFolder(context: CommandContext, arg: string): string {
  const { io, values } = context;
  const location = localCase(arg, io.workspace(values.workspace), io.cwd);
  if (!existsSync(location.dir)) throw new PredokError("failed", `no such case: ${location.dir}`);
  return location.dir;
}

async function pull(context: CommandContext, caseArg: string, placeArg: string): Promise<number> {
  const { io, out, values } = context;
  const place = placeArg.toUpperCase();
  if (!PLACE_ID.test(place)) {
    throw new UsageError(`a place is its public id at Predok, e.g. P256: ${placeArg}`);
  }
  let kinds: readonly DictionaryKind[] = DICTIONARY_KINDS;
  if (values.kind !== undefined) {
    if (!isDictionaryKind(values.kind)) {
      throw new UsageError(`--kind is surnames, places or sources: ${values.kind}`);
    }
    kinds = [values.kind];
  }
  const store = caseSnapshotStore(caseFolder(context, caseArg));
  const download = async (url: string): Promise<Uint8Array> => {
    const response = await send(io.fetch, url, { method: "GET" });
    if (!response.ok) {
      throw new PredokError(
        "failed",
        `the snapshot did not download: response ${String(response.status)}`,
      );
    }
    return new Uint8Array(await response.arrayBuffer());
  };
  const pulled = [];
  for (const kind of kinds) {
    let result: PullResult;
    try {
      result = await pullSnapshot({
        place,
        kind,
        tool: context.client(),
        download,
        store,
        now: io.now(),
        force: values.force === true,
      });
    } catch (error) {
      if (error instanceof SnapshotMismatch) {
        throw new PredokError("failed", error.message, { reason: "checksum" });
      }
      throw error;
    }
    const { entry } = result;
    out.say(
      `${place} ${KIND_TITLES[kind]}: version ${entry.version}, ${String(entry.count)} records — ${STATUS_TEXT[result.status]}`,
    );
    pulled.push({
      place,
      kind,
      version: entry.version,
      count: entry.count,
      created_at: entry.created_at,
      status: result.status,
      file: entry.file,
    });
  }
  out.result({ pulled });
  return 0;
}

function list(context: CommandContext, caseArg: string): number {
  const { out } = context;
  const index = pullIndex(caseSnapshotStore(caseFolder(context, caseArg)));
  const snapshots = Object.keys(index.pulls)
    .toSorted()
    .flatMap((key) => {
      const entry = index.pulls[key];
      return entry === undefined ? [] : [entry];
    });
  if (snapshots.length === 0) out.say("The case has no dictionary snapshots of Predok.");
  for (const entry of snapshots) {
    out.say(
      `${entry.place} ${KIND_TITLES[entry.kind]}: version ${entry.version}, ${String(entry.count)} records, taken ${entry.pulled_on}`,
    );
  }
  out.result({
    snapshots: snapshots.map((entry) => ({
      place: entry.place,
      kind: entry.kind,
      version: entry.version,
      count: entry.count,
      created_at: entry.created_at,
      pulled_on: entry.pulled_on,
      file: entry.file,
    })),
  });
  return 0;
}

async function run(context: CommandContext): Promise<number> {
  const [action, caseArg, placeArg] = context.args;
  if (action === "pull") {
    if (caseArg === undefined || placeArg === undefined) {
      throw new UsageError("dictionary pull needs a case and a place");
    }
    return pull(context, caseArg, placeArg);
  }
  if (action === "list") {
    if (caseArg === undefined || placeArg !== undefined) {
      throw new UsageError("dictionary list needs a case and nothing else");
    }
    if (context.values.kind !== undefined || context.values.force === true) {
      throw new UsageError("dictionary list takes only --workspace and --json");
    }
    return Promise.resolve(list(context, caseArg));
  }
  throw new UsageError(`dictionary takes pull or list: ${action ?? ""}`);
}

export const dictionaryCommand: CommandSpec = {
  help: HELP,
  options: ["kind", "force", "workspace", "mcp"],
  args: { min: 2, max: 3 },
  run,
};
