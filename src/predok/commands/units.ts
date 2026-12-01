// `imennyk units`: the state of units, the rows for the chart and the submissions, from the tool
// `units` of Predok (docs/changes/contracts/predok-api.md, section 3).
import { z } from "zod";
import type { CommandContext, CommandSpec } from "../io.ts";

const HELP = `usage: imennyk units [--days] [--json]
Says how many units are left in the monthly limit and how many are saved, when the limit renews,
and lists your submissions with their states. The text of the state is Predok's own, as it came.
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
    }),
  ),
});

async function run(context: CommandContext): Promise<number> {
  const { out, values } = context;
  const { data, text } = await context.client().callTool("units", {}, Units);
  for (const line of text) out.say(line);
  if (data.submissions.length > 0) {
    out.say("Внески:");
    for (const item of data.submissions) {
      out.say(
        `  №${String(item.id)} ${item.kind} ${item.state} ${item.sent_at.slice(0, 10)} ${item.title}` +
          (item.units === undefined ? "" : ` — нараховано юнітів: ${String(item.units)}`),
      );
    }
  }
  if (values.days === true) {
    out.say("Доба        з ліміту  з накопичених  доступно");
    for (const day of data.days) {
      out.say(
        `${day.date}  ${String(day.spent_limit).padStart(8)}  ${String(day.spent_saved).padStart(13)}  ${String(day.available).padStart(8)}`,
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
