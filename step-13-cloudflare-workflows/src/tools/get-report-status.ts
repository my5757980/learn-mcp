import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { reportInstanceId } from "../reports/params";
import { type RunRecord, readStatus } from "../reports/store";
import { type Report, money, summarize } from "../reports/totals";
import { withTenant } from "../tenancy/router";
import { CURRENCIES, type Currency, type SettingsEnv, readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { IN_COMPANY_CURRENCY, type ToolResult, asData, errorResult, failedCallResult, formatMoney } from "./results";

// Step 13: a report run's state, step, error and, once saved, its summary (User Story 2;
// contracts/mcp-tools.md; research R10). Neon is the record, so the run is read there, under the
// caller's company: another company's run is not found, the same as an ID that exists nowhere. Only
// for a run still building or approved is its Workflow instance asked too, so a job that stopped
// without reaching the records shows as failed. Status only reads.

const NAME = "get_report_status";
const TITLE = "Check a sales report";

/** The answers that show no run: the same words for another company's run as for an unknown ID. */
export const RUN_NOT_FOUND = "No report run with that ID in this company.";
export const NO_RUNS = "No report runs yet in this company.";
/** A run still building or approved whose instance is no longer there. */
export const RUN_LOST = "The report's job was lost before it finished. Start a new report.";

const STATES = ["building", "waiting", "approved", "published", "refused", "expired", "failed"] as const;

export const GetReportStatusInput = z.strictObject({
  run_id: z
    .uuid({ error: "run_id must be a run ID from start_sales_report." })
    .optional()
    .describe("The run's ID, from start_sales_report. Leave it out for the company's latest run."),
});

const Money = z.string().describe("An amount in the company's currency, with two decimals.");

export const GetReportStatusOutput = z.object({
  run_id: z.uuid().describe("The run's ID."),
  year: z.int().describe("The year the report covers."),
  state: z
    .enum(STATES)
    .describe("building, waiting (for an admin's approval), approved, published, refused, expired or failed."),
  step: z.string().describe("What the run is doing now, or how it ended."),
  started_by_you: z.boolean().describe("Whether the caller started this run."),
  started_at: z.string().describe("When the run was started (UTC)."),
  approve_by: z.string().nullable().describe("The end of the approval window (UTC), once the report is saved."),
  error: z.string().nullable().describe("Why the run failed, and what to do next."),
  refusal_reason: z.string().nullable().describe("Why publishing was refused."),
  approved_at: z.string().nullable().describe("When an admin approved it (UTC)."),
  published_at: z.string().nullable().describe("When it was published (UTC)."),
  currency: z.enum(CURRENCIES).describe("The company's currency, which every amount is in. Nothing is converted."),
  summary: z
    .object({
      orders: z.int(),
      units: z.int(),
      revenue: Money,
      months: z.array(z.object({ month: z.string(), orders: z.int(), units: z.int(), revenue: Money })),
      top_products: z.array(z.object({ product_code: z.string(), name: z.string(), units: z.int(), revenue: Money })),
      top_customers: z.array(z.object({ customer_id: z.int(), name: z.string(), orders: z.int(), revenue: Money })),
    })
    .optional()
    .describe("Once the report is saved: the year's totals, all 12 months, and the top 5 products and customers by revenue."),
});

/** Asks SALES_REPORT how a run's instance is going: the binding, or a test's stand-in. */
export type ReportInstances = { get(id: string): Promise<{ status(): Promise<InstanceStatus> }> };

/** Registers `get_report_status`, for every member and admin. */
export function registerGetReportStatus(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Shows one of this company's year-end sales report runs: its state, the step it is on, any error, and, once the " +
        "report is saved, a short summary (the year's totals, each month, and the top 5 products and customers). Give the " +
        "run ID from start_sales_report, or leave it out for the company's latest run. Any member or admin can check any " +
        `of the company's runs. ${IN_COMPANY_CURRENCY}`,
      inputSchema: GetReportStatusInput,
      outputSchema: GetReportStatusOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ run_id }) => reportStatus(ctx, env, run_id, env.SALES_REPORT),
  );
}

/** A time as the structured content gives it. */
const iso = (time: Date | null) => (time === null ? null : time.toISOString());
/** A time as the text gives it: "2026-12-16 14:03 UTC". */
const when = (time: Date) => `${time.toISOString().slice(0, 16).replace("T", " ")} UTC`;
/** A count with its word, in the singular for 1: "1 order", "1,250 units". */
const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/**
 * The tool's work: the run and its summary from the records, the company's currency, and, for a run
 * still building or approved, its instance. `instances` is a parameter so a test can make an
 * instance running, errored or gone.
 */
export async function reportStatus(
  ctx: TenantContext,
  settingsEnv: SettingsEnv,
  runId: string | undefined,
  instances: ReportInstances,
): Promise<ToolResult> {
  let found: Awaited<ReturnType<typeof readStatus>>;
  let currency: Currency;
  try {
    const [settings, record] = await Promise.all([
      readSettings(ctx, settingsEnv),
      withTenant(ctx, settingsEnv, "read", (db) => readStatus(db, runId)),
    ]);
    found = record;
    currency = settings.currency;
  } catch (error) {
    return failedCallResult(NAME, ctx, error);
  }
  if (found === null) return errorResult(runId === undefined ? NO_RUNS : RUN_NOT_FOUND);

  const { run, report } = found;
  // A run still on its way: its instance may have stopped without reaching the records.
  const stopped = run.state === "building" || run.state === "approved" ? await stoppedInstance(instances, ctx.orgId, run.run_id) : null;
  const state = stopped === null ? run.state : "failed";
  const view = {
    run_id: run.run_id,
    year: run.report_year,
    state,
    step: stopped === null ? run.step : "failed",
    started_by_you: run.created_by === ctx.userId,
    started_at: run.created_at.toISOString(),
    approve_by: iso(run.approve_by),
    error: stopped ?? run.error,
    refusal_reason: run.refusal_reason,
    approved_at: iso(run.approved_at),
    published_at: iso(run.published_at),
    currency,
    ...(report === null ? {} : { summary: summarize(report) }),
  };
  const text = [stateText(run, state, view.error), report === null ? null : summaryText(report, currency)].filter(Boolean).join(" ");
  return { content: [{ type: "text", text }], structuredContent: view };
}

/** Null if the instance is fine; otherwise why the run is shown as failed (research R10). */
async function stoppedInstance(instances: ReportInstances, orgId: string, runId: string): Promise<string | null> {
  try {
    const status = await (await instances.get(reportInstanceId(orgId, runId))).status();
    if (status.status !== "errored" && status.status !== "terminated") return null;
    const message = status.error?.message.trim() || "it was ended by hand";
    return `The report's job stopped: ${/[.!?]$/.test(message) ? message : `${message}.`} Start a new report.`;
  } catch {
    return RUN_LOST;
  }
}

/** One or two sentences for the state. */
function stateText(run: RunRecord, state: RunRecord["state"], error: string | null): string {
  const report = `Report \`${run.run_id}\` for ${run.report_year}`;
  switch (state) {
    case "building":
      return `${report} is being built: ${run.step}.`;
    case "waiting":
      return `${report} is ready. An admin of this company has to approve it with approve_report, by ${run.approve_by === null ? "the end of its window" : when(run.approve_by)}.`;
    case "approved":
      return `${report} was approved, and is being re-checked and published.`;
    case "published":
      return `${report} was published${run.published_at === null ? "" : ` on ${when(run.published_at)}`}.`;
    case "refused":
      return `${report} was not published: ${run.refusal_reason}. Start a new report to try again.`;
    case "expired":
      return `${report} expired: nobody approved it within 7 days. Start a new report to try again.`;
    case "failed":
      return `${report} failed. ${error ?? "Start a new report."}`;
  }
}

/** The summary in one sentence: the totals, the best month, and the top 3 products and customers. */
function summaryText(report: Report, currency: Currency): string {
  const totals = `Totals: ${count(report.orders, "order")}, ${count(report.units, "unit")}, revenue ${formatMoney(money(report.cents), currency)}`;
  if (report.orders === 0) return `${totals}: no orders in that year.`;
  const best = report.months.reduce((top, month) => (month.cents > top.cents ? month : top));
  const names = (lines: Report["products"]) => lines.slice(0, 3).map((line) => asData(line.label)).join(", ");
  return (
    `${totals}; best month ${best.label} (${formatMoney(money(best.cents))}); top products: ${names(report.products)}; ` +
    `top customers: ${names(report.customers)}.`
  );
}
