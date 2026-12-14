import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { inSpan } from "../observability/spans";
import { reportInstanceId } from "../reports/params";
import { type Period, calendarYear, monthCount, periodLabel } from "../reports/period";
import { type RunRecord, readStatus } from "../reports/store";
import { type Report, money, summarize } from "../reports/totals";
import { taskHandle } from "../tasks/handle";
import { withTenant } from "../tenancy/router";
import { CURRENCIES, type Currency, type SettingsEnv, readSettings } from "../tenancy/settings";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { IN_COMPANY_CURRENCY, type ToolResult, asData, errorResult, failedCallResult, formatMoney } from "./results";

// Step 13: a report run's state, step, error and, once saved, its summary (User Story 2;
// contracts/mcp-tools.md; research R10). Neon is the record, so the run is read there, under the
// caller's company: another company's run is not found, the same as an ID that exists nowhere. Only
// for a run still on its way (building, waiting for its starter's answer, or approved) is its Workflow
// instance asked too, so a job that stopped without reaching the records shows as failed. Status only
// reads. Step 14 (specs/step-14-tasks/contracts/report-tools.md): a run covers a period of whole
// months, and a calendar-year run keeps step 13's words ("for 2026"); the status also gives the run's
// task handle, however it was started, its period, its progress while building, the answer window
// while it waits for its starter's answer, and why it was cancelled.

const NAME = "get_report_status";
const TITLE = "Check a sales report";

/** The answers that show no run: the same words for another company's run as for an unknown ID. */
export const RUN_NOT_FOUND = "No report run with that ID in this company.";
export const NO_RUNS = "No report runs yet in this company.";
/** A run still on its way whose instance is no longer there. */
export const RUN_LOST = "The report's job was lost before it finished. Start a new report.";

const STATES = [
  "building",
  "awaiting_confirmation",
  "waiting",
  "approved",
  "published",
  "refused",
  "expired",
  "failed",
  "cancelled",
] as const;

export const GetReportStatusInput = z.strictObject({
  run_id: z
    .uuid({ error: "run_id must be a run ID from start_sales_report." })
    .optional()
    .describe("The run's ID, from start_sales_report. Leave it out for the company's latest run."),
});

const Money = z.string().describe("An amount in the company's currency, with two decimals.");

export const GetReportStatusOutput = z.object({
  run_id: z.uuid().describe("The run's ID."),
  task_id: z
    .string()
    .describe("The run's task handle, so a client with Tasks can follow it with tasks/get, however it was started."),
  year: z.int().nullable().describe("The calendar year the report covers, or null for a period that isn't one calendar year."),
  period: z
    .object({ start: z.string(), end: z.string(), months: z.int() })
    .describe("The period the report covers: its first and last months (YYYY-MM) and how many months it has."),
  state: z
    .enum(STATES)
    .describe(
      "building, awaiting_confirmation (for its starter's answer), waiting (for an admin's approval), approved, published, " +
        "refused, expired, failed or cancelled.",
    ),
  step: z.string().describe("What the run is doing now, or how it ended."),
  progress: z
    .object({ pages_read: z.int(), pages_total: z.int().nullable() })
    .nullable()
    .describe(
      "While building: the pages of orders read so far, and the pages the job expects (null until it has counted the " +
        "period's orders). Otherwise null.",
    ),
  started_by_you: z.boolean().describe("Whether the caller started this run."),
  started_at: z.string().describe("When the run was started (UTC)."),
  answer_by: z
    .string()
    .nullable()
    .describe("While awaiting_confirmation: the end of the window for its starter's answer (UTC). Otherwise null."),
  approve_by: z.string().nullable().describe("The end of the approval window (UTC), once the report is saved."),
  error: z.string().nullable().describe("Why the run failed, and what to do next."),
  cancel_reason: z.string().nullable().describe("Why the run was cancelled, once it is cancelled. Otherwise null."),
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
    .describe("Once the report is saved: the period's totals, each of its months, and the top 5 products and customers by revenue."),
});

/** Asks SALES_REPORT how a run's instance is going: the binding, or a test's stand-in. */
export type ReportInstances = { get(id: string): Promise<{ status(): Promise<InstanceStatus> }> };

/**
 * Registers `get_report_status`, for every member and admin. Step 14 registers it with registerAppTool,
 * which links the TaskStatus screen under the standard `_meta.ui.resourceUri` and the older flat key.
 */
export function registerGetReportStatus(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Shows one of this company's sales report runs, started with start_sales_report or as a task: its state, the step " +
        "it is on, its progress, any error, and, once the report is saved, a short summary (the period's totals, each " +
        "month, and the top 5 products and customers). Give the " +
        "run ID from start_sales_report, or leave it out for the company's latest run. Any member or admin can check any " +
        `of the company's runs. ${IN_COMPANY_CURRENCY}`,
      inputSchema: GetReportStatusInput,
      outputSchema: GetReportStatusOutput,
      annotations: { title: TITLE, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["task-status"].uri } },
    },
    async ({ run_id }) => reportStatus(ctx, env, run_id, env.SALES_REPORT),
  );
}

/**
 * The states of a run still on its way, whose instance is asked how it is going (step 14 adds the question).
 * Step 19: show_sales_dashboard asks the same for its latest_report part.
 */
export const ON_ITS_WAY: ReadonlySet<RunRecord["state"]> = new Set(["building", "awaiting_confirmation", "approved"]);

/** A time as the structured content gives it. */
const iso = (time: Date | null) => (time === null ? null : time.toISOString());
/** A time as the text gives it: "2026-12-16 14:03 UTC". Step 14: a task's answer deadline too. */
export const when = (time: Date) => `${time.toISOString().slice(0, 16).replace("T", " ")} UTC`;
/** A count with its word, in the singular for 1: "1 order", "1,250 units". Step 14: the question's orders too. */
export const count = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/**
 * The tool's work: the run and its summary from the records, the company's currency, and, for a run
 * still on its way, its instance. `instances` is a parameter so a test can make an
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
  const period: Period = { start: run.period_start, end: run.period_end };
  // A run still on its way: its instance may have stopped without reaching the records.
  const stopped = ON_ITS_WAY.has(run.state) ? await stoppedInstance(instances, ctx.orgId, run.run_id) : null;
  const state = stopped === null ? run.state : "failed";
  const view = {
    run_id: run.run_id,
    task_id: taskHandle(ctx.orgId, run.run_id),
    year: calendarYear(period),
    period: { ...period, months: monthCount(period) },
    state,
    step: stopped === null ? run.step : "failed",
    progress: state === "building" ? { pages_read: run.pages_read, pages_total: run.pages_total } : null,
    started_by_you: run.created_by === ctx.userId,
    started_at: run.created_at.toISOString(),
    answer_by: state === "awaiting_confirmation" ? iso(run.answer_by) : null,
    approve_by: iso(run.approve_by),
    error: stopped ?? run.error,
    cancel_reason: state === "cancelled" ? run.cancel_reason : null,
    refusal_reason: run.refusal_reason,
    approved_at: iso(run.approved_at),
    published_at: iso(run.published_at),
    currency,
    ...(report === null ? {} : { summary: summarize(report) }),
  };
  const text = [stateText(run, period, state, view.error), report === null ? null : summaryText(report, period, currency)]
    .filter(Boolean)
    .join(" ");
  return { content: [{ type: "text", text }], structuredContent: view };
}

/** Null if the instance is fine; otherwise why the run is shown as failed (research R10). */
export async function stoppedInstance(instances: ReportInstances, orgId: string, runId: string): Promise<string | null> {
  try {
    // Step 17: a workflow.status span (src/observability/spans.ts).
    const status = await inSpan("workflow.status", { workflow: "sales-report", "tenant.org": orgId }, async () =>
      (await instances.get(reportInstanceId(orgId, runId))).status(),
    );
    if (status.status !== "errored" && status.status !== "terminated") return null;
    const message = status.error?.message.trim() || "it was ended by hand";
    return `The report's job stopped: ${/[.!?]$/.test(message) ? message : `${message}.`} Start a new report.`;
  } catch {
    return RUN_LOST;
  }
}

/** One or two sentences for the state. */
function stateText(run: RunRecord, period: Period, state: RunRecord["state"], error: string | null): string {
  const report = `Report \`${run.run_id}\` for ${periodLabel(period)}`;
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
    // Step 14 (specs/step-14-tasks/contracts/report-tools.md).
    case "awaiting_confirmation":
      return (
        `${report} is waiting for the answer of the person who started it, until ${run.answer_by === null ? "the end of its window" : when(run.answer_by)}. ` +
        `It covers ${monthCount(period)} months and reads ${count(run.orders_to_read ?? 0, "order")}.`
      );
    case "cancelled":
      return `${report} was cancelled: ${run.cancel_reason ?? "no reason given"}. Start a new report to try again.`;
  }
}

/**
 * The summary in one sentence: the totals, the best month, and the top 3 products and customers.
 * Step 14: a completed task's result repeats it (src/tasks/view.ts).
 */
export function summaryText(report: Report, period: Period, currency: Currency): string {
  const totals = `Totals: ${count(report.orders, "order")}, ${count(report.units, "unit")}, revenue ${formatMoney(money(report.cents), currency)}`;
  if (report.orders === 0) return `${totals}: no orders in that ${calendarYear(period) === null ? "period" : "year"}.`;
  const best = report.months.reduce((top, month) => (month.cents > top.cents ? month : top));
  const names = (lines: Report["products"]) => lines.slice(0, 3).map((line) => asData(line.label)).join(", ");
  return (
    `${totals}; best month ${best.label} (${formatMoney(money(best.cents))}); top products: ${names(report.products)}; ` +
    `top customers: ${names(report.customers)}.`
  );
}
