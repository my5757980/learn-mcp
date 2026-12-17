import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { DEFAULT_MONTHS_AHEAD, MAX_MONTHS_AHEAD, MAX_PARTS, PART_NAMES, partsList } from "../dashboard/catalog";
import { type DraftRead, readDashboard } from "../dashboard/parts";
import { DEFAULT_PRESET, MAX_MONTHS, PERIOD_PRESETS, currentMonth, monthCount, presetRange } from "../dashboard/periods";
import { DashboardOutput } from "../dashboard/schema";
import { dashboardText } from "../dashboard/text";
import type { RunRecord } from "../reports/store";
import { FROM_AFTER_TO, MONTH_PATTERN } from "../sales/periods";
import { userState } from "../state/user-state-client";
import { withTenant } from "../tenancy/router";
import { type SettingsEnv, readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { logStateUnreachable } from "./draft-view";
import { ON_ITS_WAY, type ReportInstances, stoppedInstance } from "./get-report-status";
import { IN_COMPANY_CURRENCY, type ToolResult, errorResult, failedCallResult } from "./results";

// Step 19: the intent-driven sales dashboard (specs/step-19-generative-ui-dashboard/spec.md US4). An
// "approved parts" screen (book lesson 20.10): the model chooses the parts that answer the person's
// question, the server fills each one with the caller's company's live data, and the dashboard screen
// draws them with its widget library. The company and the person come from the verified token; the
// input names neither, and is strict, so an extra field such as a company is refused. It takes no free
// text either: every input is a name from a list, a month or a number (test/contract.test.ts).

const NAME = "show_sales_dashboard";
const TITLE = "Sales dashboard";
const MONTH_ERROR = (field: string) => `${field} must be a month written YYYY-MM, such as 2026-07`;
const PARTS_ERROR = `parts must name 1 to ${MAX_PARTS} of: ${PART_NAMES.join(", ")}`;

export const ShowSalesDashboardInput = z.strictObject({
  parts: z
    .array(z.enum(PART_NAMES, { error: PARTS_ERROR }), { error: PARTS_ERROR })
    .min(1, { error: PARTS_ERROR })
    .max(MAX_PARTS, { error: PARTS_ERROR })
    .refine((parts) => new Set(parts).size === parts.length, { error: "Name each part only once." })
    .describe(`The parts to show, in the order to show them, 1 to ${MAX_PARTS}: ${partsList()}.`),
  period: z
    .enum(PERIOD_PRESETS, { error: `period must be one of: ${PERIOD_PRESETS.join(", ")}` })
    .optional()
    .describe(
      "The months to cover, worked out from today in UTC: this_month and this_quarter and year_to_date run to the current " +
        "month, which isn't over; last_month, last_quarter (calendar quarters) and last_12_months are whole months; " +
        `all_time is the company's first to last order. The default is ${DEFAULT_PRESET}. Leave it out when you give from_month and to_month.`,
    ),
  from_month: z
    .string({ error: MONTH_ERROR("from_month") })
    .regex(MONTH_PATTERN, { error: MONTH_ERROR("from_month") })
    .optional()
    .describe("The first month to cover, as YYYY-MM, with to_month, in place of period."),
  to_month: z
    .string({ error: MONTH_ERROR("to_month") })
    .regex(MONTH_PATTERN, { error: MONTH_ERROR("to_month") })
    .optional()
    .describe(`The last month to cover, as YYYY-MM, at most ${MAX_MONTHS} months after from_month.`),
  months_ahead: z
    .int({ error: `months_ahead must be a whole number from 1 to ${MAX_MONTHS_AHEAD}` })
    .min(1, { error: `months_ahead must be a whole number from 1 to ${MAX_MONTHS_AHEAD}` })
    .max(MAX_MONTHS_AHEAD, { error: `months_ahead must be a whole number from 1 to ${MAX_MONTHS_AHEAD}` })
    .optional()
    .describe(`For the forecast part: how many months ahead, 1 to ${MAX_MONTHS_AHEAD}. The default is ${DEFAULT_MONTHS_AHEAD}.`),
});
export type ShowSalesDashboardArgs = z.infer<typeof ShowSalesDashboardInput>;

/** The refusal of a period that can't be shown, or null when it is fine. */
function periodProblem(args: ShowSalesDashboardArgs): string | null {
  const { period, from_month, to_month } = args;
  if (period !== undefined && (from_month !== undefined || to_month !== undefined)) {
    return "Give either period or from_month and to_month, not both.";
  }
  if ((from_month === undefined) !== (to_month === undefined)) {
    return "Give both from_month and to_month, or a period such as last_quarter.";
  }
  if (from_month !== undefined && to_month !== undefined) {
    if (from_month > to_month) return FROM_AFTER_TO;
    const months = monthCount({ from_month, to_month });
    if (months > MAX_MONTHS) {
      return `A dashboard covers at most ${MAX_MONTHS} months, and ${from_month} to ${to_month} is ${months}. Give a shorter range.`;
    }
  }
  return null;
}

/**
 * The tool's work: the caller's draft from their own Durable Object when the draft is asked for, then
 * every other part in one read transaction of their company, then, for a report run still on its way,
 * its Workflow instance (as get_report_status asks it). `instances` and `now` are parameters, so a test
 * can make a run's instance stop and fix the current month.
 */
export async function showDashboard(
  ctx: TenantContext,
  settingsEnv: SettingsEnv,
  args: ShowSalesDashboardArgs,
  instances: ReportInstances,
  now: Date = new Date(),
): Promise<ToolResult> {
  const problem = periodProblem(args);
  if (problem !== null) return errorResult(problem);

  const current = currentMonth(now);
  const preset = args.from_month === undefined ? (args.period ?? DEFAULT_PRESET) : null;
  const range =
    args.from_month !== undefined && args.to_month !== undefined
      ? { from_month: args.from_month, to_month: args.to_month }
      : presetRange(preset ?? DEFAULT_PRESET, current);

  let draft: DraftRead = { ok: true, draft: null };
  if (args.parts.includes("my_draft")) {
    try {
      draft = { ok: true, draft: await userState(ctx).getDraft() };
    } catch (error) {
      const ref = logStateUnreachable(NAME, ctx, error);
      draft = { ok: false, message: `Your draft couldn't be read just now. Ask again in a few seconds. (ref ${ref})` };
    }
  }

  try {
    const { currency } = await readSettings(ctx, settingsEnv);
    const dashboard = await withTenant(ctx, settingsEnv, "read", (db) =>
      readDashboard(db, {
        title: TITLE,
        parts: args.parts,
        range,
        preset,
        monthsAhead: args.months_ahead ?? DEFAULT_MONTHS_AHEAD,
        current,
        userId: ctx.userId,
        currency,
        draft,
      }),
    );
    for (const part of dashboard.parts) {
      if (part.kind !== "latest_report" || part.run === null) continue;
      if (!ON_ITS_WAY.has(part.run.state as RunRecord["state"])) continue;
      const stopped = await stoppedInstance(instances, ctx.orgId, part.run.run_id);
      if (stopped !== null) part.run = { ...part.run, state: "failed", step: "failed", error: stopped };
    }
    // What the model chose, for every client (ChatGPT doesn't show a call's arguments), so the manual
    // pass and a support question can see each screen's design in the logs. Part names and months
    // only: no figure, name or row of the company's data (OBSERVABILITY.md).
    console.log(
      JSON.stringify({
        org: ctx.orgId,
        request: ctx.requestId,
        event: "dashboard.shown",
        user: ctx.userId,
        parts: args.parts,
        period: `${dashboard.period.from_month} to ${dashboard.period.to_month}`,
        preset: dashboard.period.preset,
        ...(args.parts.includes("forecast") ? { monthsAhead: args.months_ahead ?? DEFAULT_MONTHS_AHEAD } : {}),
      }),
    );
    return { content: [{ type: "text", text: dashboardText(dashboard) }], structuredContent: dashboard };
  } catch (error) {
    return failedCallResult(NAME, ctx, error);
  }
}

/** Registers `show_sales_dashboard`, for every member of the caller's company, linked to the dashboard screen. */
export function registerShowSalesDashboard(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      // Written for the model: what appears, when it fits better than the one-view tools, and what each
      // part is (src/dashboard/catalog.ts). The manual and automated evals check the choice (DASHBOARD.md).
      description:
        "Shows a sales dashboard for this company, built from the parts you choose, each filled with live data, so one " +
        "screen answers the person's question. Use it for an overview (\"how did we do last quarter?\"), several views " +
        "at once, a comparison with the months before, a forecast, or a person's own work in progress (their draft " +
        "order, their latest import, the latest report). Choose only the parts the question needs, 1 to " +
        `${MAX_PARTS}, in the order to show them. For one grouping the person can switch between month, product and ` +
        "customer, use get_sales_summary; to page through orders, use list_orders; to fill in a new order, use " +
        "open_order_form; for the draft on its own, view_draft; for one report's progress, get_report_status. The period is a preset (period) or a range (from_month and to_month, YYYY-MM, both " +
        `included, at most ${MAX_MONTHS} months); the default is the last 12 full months. The draft, import and report ` +
        "parts don't depend on the period. The forecast is a straight-line trend, not a promise, and the answer names " +
        "the method and the months it used. The text answer gives every number, for clients that show no screen. " +
        IN_COMPANY_CURRENCY,
      inputSchema: ShowSalesDashboardInput,
      outputSchema: DashboardOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS.dashboard.uri } },
    },
    async (args) => showDashboard(ctx, env, args, env.SALES_REPORT),
  );
}
