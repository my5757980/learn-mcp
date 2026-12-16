import type { InputRequiredResult, McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { type CostApproval, confirmCost } from "../billing/cost-confirmation";
import { planOfCall } from "../billing/gate";
import type { PlanId } from "../billing/store";
import { inSpan } from "../observability/spans";
import { type ReportParams, reportInstanceId, reportYear } from "../reports/params";
import { type Period, yearPeriod } from "../reports/period";
import { type NewRun, markStartFailed, saveRun } from "../reports/store";
import { OrderOutcomeUnknownError } from "../sales/db";
import { confirmationInput } from "../security/confirm";
import { type RouterEnv, withTenant } from "../tenancy/router";
import { type TenantContext, envelopeFor } from "../tenant";
import { type ToolResult, errorResult, failedCallResult, unexpectedErrorResult } from "./results";
import { refuseOverLimit } from "./write-limit";

// Step 13: starts a year-end sales report in the background (User Story 1; contracts/mcp-tools.md;
// research R12). The tool only checks the year, saves the run and creates its Workflow instance, so
// it answers at once. The Workflow (src/reports/workflow.ts) reads the year's orders in pages, saves
// the report and waits for an admin's approval. The company and the starter come from the verified
// token and travel in the run's envelope; no argument names either. Step 20: a year's report costs 24
// credits, so on a small plan the person is told its share of the month and asked first.

const NAME = "start_sales_report";
const TITLE = "Start a year-end sales report";

/** The year refusal, with this year in UTC, so it is right on the first day of a new year too. */
const yearRange = () => `year must be from 2000 to ${new Date().getUTCFullYear()}.`;

export const StartSalesReportInput = z.strictObject({
  year: z
    .int({ error: "year must be a whole year, such as 2026." })
    .min(2000, { error: yearRange })
    .max(2100, { error: yearRange })
    .optional()
    .describe("The year to report on, from 2000 to this year (UTC). Leave it out for this year."),
  // Step 20: for clients without forms, the second call's confirmation (src/billing/cost-confirmation.ts).
  confirmation: confirmationInput,
});

export const StartSalesReportOutput = z.object({
  run_id: z.uuid().describe("The run's ID, for get_report_status and approve_report."),
  year: z.int().describe("The year the report covers."),
  state: z.literal("building").describe("Always building: the report is built in the background."),
});

/** Creates the run's Workflow instance: the binding's create, or a test's stand-in. */
export type CreateRun = (options: { id: string; params: ReportParams }) => Promise<unknown>;

/** The word the person types when a report's cost is confirmed, for both report tools. */
export const REPORT_WORD = "REPORT";

/**
 * Step 20: what a report tool's MCP call brings with it: the plan it was counted on, which the run keeps,
 * and how to ask the person about its cost. The tools always pass it; a test of the work may leave it out.
 */
export interface ReportCall {
  planId: PlanId;
  /** Asks when the cost is a large share of the month. `args` is what the report will really cover. */
  approve: (args: Record<string, unknown>, summary: string) => Promise<CostApproval>;
}

/** Registers `start_sales_report`, for every member and admin. */
export function registerStartSalesReport(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Starts this company's year-end sales report for one year, built in the background from the company's orders: " +
        "the year's totals, each month, and every product and customer by revenue. Any member or admin can start one. " +
        "The answer comes at once with a run ID; the report is usually ready within a minute or two, then waits up to 7 " +
        "days for an admin of this company to approve it with approve_report before it is published. Ask for its " +
        "progress with get_report_status. Each call starts a new run. When it would use a large share of the " +
        "company's monthly credits, the person is asked to confirm the cost first.",
      inputSchema: StartSalesReportInput,
      outputSchema: StartSalesReportOutput,
      // Each call starts a new run, so not idempotent; it only adds one, so not destructive; only the
      // company's own data, so not open world.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async ({ year, confirmation }, extra) =>
      startReport(
        ctx,
        env,
        year,
        (options) =>
          // Step 17: a workflow.create span (src/observability/spans.ts).
          inSpan("workflow.create", { workflow: "sales-report", "request.id": ctx.requestId }, () => env.SALES_REPORT.create(options)),
        {
          planId: planOfCall(extra),
          approve: (args, summary) => confirmCost(extra, ctx, { tool: NAME, args, confirmation, word: REPORT_WORD, summary }),
        },
      ),
  );
}

/**
 * The tool's work, in research R12's order: the change limit, the year, the cost (step 20), then the run
 * saved as `building` and its Workflow instance created. Nothing is saved for a refused call. `create`
 * is a parameter so a test can watch it, or make it fail.
 */
// Without `call` (a test of the work) the answer is always a tool result.
export function startReport(ctx: TenantContext, routerEnv: RouterEnv, year: number | undefined, create: CreateRun): Promise<ToolResult>;
export function startReport(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  year: number | undefined,
  create: CreateRun,
  call: ReportCall,
): Promise<ToolResult | InputRequiredResult>;
export async function startReport(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  year: number | undefined,
  create: CreateRun,
  call?: ReportCall,
): Promise<ToolResult | InputRequiredResult> {
  // Step 11: the change limit first (src/tools/write-limit.ts).
  const refused = await refuseOverLimit(ctx, NAME);
  if (refused) return refused;
  const checked = reportYear(year);
  if (!checked.ok) return errorResult(checked.message);

  // Step 20: the year itself is bound, so a call that left it out can't be confirmed for another one.
  const approval = await call?.approve({ year: checked.year }, `This starts the year-end sales report for ${checked.year}.`);
  if (approval?.confirmed === false) return approval.result;

  // Step 14: a run covers a period; a year's run covers its January to December, so it never asks a question.
  const launched = await launchRun(NAME, ctx, routerEnv, yearPeriod(checked.year), create, { planId: call?.planId ?? "free", confirmed: false });
  if (!launched.ok) return launched.result;
  const { runId } = launched;

  return {
    content: [
      {
        type: "text",
        text:
          `Report \`${runId}\` for ${checked.year} started. It is built in the background, usually within a minute or two, ` +
          "then waits for an admin's approval. Ask for its progress with get_report_status.",
      },
    ],
    structuredContent: { run_id: runId, year: checked.year, state: "building" },
  };
}

/** A run saved and its instance created, with the saved run's times; or the answer that says why not. */
export type Launch = { ok: true; runId: string; createdAt: Date; updatedAt: Date } | { ok: false; result: ToolResult };

/**
 * Saves a new `building` run for a period, then creates its Workflow instance (research R12). Step
 * 14's generate_sales_report starts its runs this way too, so both tools save and fail alike. `tool`
 * names the caller in the log lines. Step 20: the run's record keeps the plan and whether the starter
 * confirmed it already; the Workflow reads both from there, so its params stay as they were.
 */
export async function launchRun(
  tool: string,
  ctx: TenantContext,
  routerEnv: RouterEnv,
  period: Period,
  create: CreateRun,
  start: Pick<NewRun, "planId" | "confirmed">,
): Promise<Launch> {
  // A new random ID: it needs no lock and can't be guessed.
  const runId = crypto.randomUUID();
  const params: ReportParams = { envelope: envelopeFor(ctx), runId, period };
  let id: string;
  try {
    id = reportInstanceId(ctx.orgId, runId);
  } catch (error) {
    return { ok: false, result: unexpectedErrorResult(tool, ctx, error) };
  }

  // Saved before its instance exists, so get_report_status can always find it.
  let saved: { createdAt: Date; updatedAt: Date };
  try {
    saved = await withTenant(ctx, routerEnv, "write", (db) => saveRun(db, { ...params, ...start }));
  } catch (error) {
    if (error instanceof OrderOutcomeUnknownError) {
      // The save may have committed before the answer was lost. No instance was created either way,
      // so the run is marked failed if it exists.
      await withTenant(ctx, routerEnv, "write", (db) => markStartFailed(db, runId)).catch(() => {});
      return { ok: false, result: errorResult(`The sales database isn't reachable right now. Try again in a moment. (ref ${error.reference})`) };
    }
    return { ok: false, result: failedCallResult(tool, ctx, error) };
  }

  try {
    await create({ id, params });
  } catch (error) {
    return { ok: false, result: await createFailedResult(ctx, routerEnv, runId, error) };
  }
  return { ok: true, runId, ...saved };
}

/**
 * The instance couldn't be created. The run is marked failed, so nothing waits on it; if an instance
 * was created anyway, its first step finds the run failed and stops (research R12).
 */
async function createFailedResult(ctx: TenantContext, routerEnv: RouterEnv, runId: string, error: unknown): Promise<ToolResult> {
  const kind = error instanceof Error ? error.name : typeof error;
  console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "report.start_failed", run: runId, kind }));
  try {
    await withTenant(ctx, routerEnv, "write", (db) => markStartFailed(db, runId));
  } catch {
    // The database didn't answer either, so the run couldn't be marked; the answer doesn't claim it was.
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, event: "report.mark_failed_error", run: runId }));
    return errorResult(`Report \`${runId}\` couldn't be started. Try again.`);
  }
  return errorResult(`Report \`${runId}\` couldn't be started, so it was marked failed. Try again.`);
}
