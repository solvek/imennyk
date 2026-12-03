// `imennyk units`: the state of units, the rows for the chart and the submissions, from the tool
// `units` of Predok (docs/changes/contracts/predok-api.md, section 3).
import { z } from "zod";
import type { CommandContext, CommandSpec } from "../io.ts";

const HELP = `usage: imennyk units [--days] [--json]
Says how many units are left in the monthly limit and how many are saved, when the limit renews,
and lists your submissions with their states (and the reason of a rejected, returned or reversed
one, or the note of Predok on another). The text about the units is Predok's own, as it came; the
states of the submissions are put in words.
Does not cost units and works when the limit is spent. Needs a login (\`imennyk login\`).
--days   also print the last 30 days: spent from the limit, spent from saved, available
--json   one JSON object on stdout: points, days, submissions (the text on stderr)`;

const Event = z.looseObject({ kind: z.string(), amount: z.number(), label: z.string() });

const Units = z.looseObject({
  points: z.looseObject({
    limit: z.number().int(),
    limit_left: z.number().int(),
    saved: z.number().int(),
    period_started_at: z.string().nullable(),
    renews_at: z.string().nullable(),
    warning: z.boolean(),
    awards_enabled: z.boolean(),
    page: z.string(),
  }),
  days: z.array(
    z.looseObject({
      date: z.string(),
      spent_limit: z.number().int(),
      spent_saved: z.number().int(),
      available: z.number().int(),
      events: z.array(Event),
    }),
  ),
  submissions: z.array(
    z.looseObject({
      id: z.number().int(),
      kind: z.string(),
      state: z.string(),
      sent_at: z.string(),
      title: z.string(),
      units: z.number().int().optional(),
      reason: z.string().optional(),
      reason_text: z.string().optional(),
    }),
  ),
});

/** The words for the states and kinds a person reads; a code the table lacks is printed as it came. */
const STATES: Readonly<Record<string, string>> = {
  uploading: "uploading",
  received: "received",
  accepted: "accepted",
  returned: "returned",
  rejected: "rejected",
  resolved: "resolved",
  reversed: "reversed",
};
const KINDS: Readonly<Record<string, string>> = { bank: "bank", tree: "tree" };

/**
 * The text beside a submission is its reason for a returned, rejected or reversed one; for an
 * accepted one Predok writes a note there (which scans were skipped as already loaded), and that is
 * not a reason (docs/changes/contracts/predok-api.md, section 3).
 */
const REASON_STATES: ReadonlySet<string> = new Set(["returned", "rejected", "reversed"]);

async function run(context: CommandContext): Promise<number> {
  const { out, values } = context;
  const { data, text } = await context.client().callTool("units", {}, Units);
  for (const line of text) out.say(line);
  if (data.submissions.length > 0) {
    out.say("Submissions:");
    for (const item of data.submissions) {
      out.say(
        `  #${String(item.id)} ${KINDS[item.kind] ?? item.kind}, ${STATES[item.state] ?? item.state}, ` +
          `${item.sent_at.slice(0, 10)} ${item.title}` +
          (item.units === undefined ? "" : ` — units awarded: ${String(item.units)}`),
      );
      const why = item.reason_text ?? item.reason;
      if (why !== undefined) {
        out.say(`    ${REASON_STATES.has(item.state) ? "Reason" : "Note"}: ${why}`);
      }
    }
  }
  if (values.days === true) {
    out.say("Day         from limit  from saved  available");
    for (const day of data.days) {
      out.say(
        `${day.date}  ${String(day.spent_limit).padStart(10)}  ${String(day.spent_saved).padStart(10)}  ${String(day.available).padStart(9)}`,
      );
    }
  }
  out.result({ points: data.points, days: data.days, submissions: data.submissions });
  return 0;
}

export const unitsCommand: CommandSpec = {
  help: HELP,
  options: ["days", "mcp"],
  args: { min: 0, max: 0 },
  run,
};
