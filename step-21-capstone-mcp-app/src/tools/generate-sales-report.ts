import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { InputRequiredResult, McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { confirmCost } from "../billing/cost-confirmation";
import { planOfCall } from "../billing/gate";
import { inSpan } from "../observability/spans";
import { MONTH_PATTERN, choosePeriod, isLong, monthCount, periodText } from "../reports/period";
import { confirmationInput } from "../security/confirm";
import { declaresForms, declaresTasks } from "../tasks/declared";
import { taskHandle } from "../tasks/handle";
import { GENERATE_TOOL, NEEDS_FORMS, NEEDS_TASKS, POLL_INTERVAL_MS } from "../tasks/names";
import type { RouterEnv } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { SCREENS } from "../widgets/bundles.generated";
import { type ToolResult, errorResult } from "./results";
import { type CreateRun, REPORT_WORD, type ReportCall, launchRun } from "./start-sales-report";
import { refuseOverLimit } from "./write-limit";

// Step 14: a sales report for a period of whole months, as an MCP task (User Story 1;
// specs/step-14-tasks/contracts/tasks-extension.md; research R1, R3, R4). The tool saves the run and
// creates its Workflow instance, as start_sales_report does, then answers at once with a task handle
// the client follows with tasks/get. A client that didn't declare Tasks gets the fallback tools'
// names, and nothing starts. The tool has no output schema: its answer is a task, not a result
// (research R3). It links the TaskStatus screen, which follows the run (contracts/report-tools.md).
// Step 20: 2 credits for each month covered, and a question first when that is a large share of the month.

const NAME = GENERATE_TOOL;
const TITLE = "Generate a sales report as a task";

export const GenerateSalesReportInput = z.strictObject({
  start_month: z
    .string()
    .regex(MONTH_PATTERN, { error: "start_month must be a month as YYYY-MM, such as 2025-07." })
    .optional()
    .describe("The report's first month, as YYYY-MM, from 2000-01. Leave it out for January of this year (UTC)."),
  end_month: z
    .string()
    .regex(MONTH_PATTERN, { error: "end_month must be a month as YYYY-MM, such as 2026-06." })
    .optional()
    .describe(
      "The report's last month, as YYYY-MM: not after this month (UTC), not before start_month, and at most 24 months " +
        "in all. Leave it out for this month.",
    ),
  // Step 20: for clients without forms, the second call's confirmation (src/billing/cost-confirmation.ts).
  confirmation: confirmationInput,
});

/** The extension's CreateTaskResult, flat (contracts/tasks-extension.md). The SDK adds `content: []`. */
export interface TaskHandle {
  [field: string]: unknown;
  resultType: "task";
  taskId: string;
  status: "working";
  statusMessage: string;
  createdAt: string;
  lastUpdatedAt: string;
  ttlMs: null;
  pollIntervalMs: number;
  content: [];
}

/**
 * Registers `generate_sales_report`, for every member and admin, with registerAppTool, which links the
 * TaskStatus screen under the standard `_meta.ui.resourceUri` and the older flat key some hosts still read.
 */
export function registerGenerateSalesReport(server: McpServer, ctx: TenantContext): void {
  registerAppTool(
    server,
    NAME,
    {
      title: TITLE,
      description:
        "Builds this company's sales report for a period of whole months, as an MCP task: the answer comes at once with " +
        "a task handle, which the client follows until the report is ready. A period of more than 12 months asks the " +
        "person to confirm first. The report covers the period's totals, each month, and every product and customer by " +
        "revenue; publishing it still needs an admin's approval with approve_report. Any member or admin can start one, " +
        "and each call starts a new report. When it would use a large share of the company's monthly credits, the " +
        "person is asked to confirm the cost first. Clients without Tasks use start_sales_report, then get_report_status.",
      inputSchema: GenerateSalesReportInput,
      // A new run every call, so not idempotent; it only adds one, so not destructive; only the
      // company's own data, so not open world.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: SCREENS["task-status"].uri } },
    },
    async ({ start_month, end_month, confirmation }, request) =>
      generateReport(
        ctx,
        env,
        { startMonth: start_month, endMonth: end_month },
        request.mcpReq.envelope,
        (options) =>
          // Step 17: a workflow.create span (src/observability/spans.ts).
          inSpan("workflow.create", { workflow: "sales-report", "request.id": ctx.requestId }, () => env.SALES_REPORT.create(options)),
        {
          planId: planOfCall(request),
          approve: (args, summary) => confirmCost(request, ctx, { tool: NAME, args, confirmation, word: REPORT_WORD, summary }),
        },
      ),
  );
}

/**
 * The tool's work, in the contract's order: Tasks declared, the change limit, the period, a form for
 * a period over 12 months, the cost (step 20), then the run saved as `building` and its instance created, and the handle. Nothing is saved for a refused
 * call. `envelope` is the request's 2026-07-28 `_meta` envelope, absent for a 2025 request; `create`
 * is a parameter so a test can watch it, or make it fail.
 */
// Without `call` (a test of the work) the answer is never a question.
export function generateReport(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  months: { startMonth?: string; endMonth?: string },
  envelope: unknown,
  create: CreateRun,
): Promise<ToolResult | TaskHandle>;
export function generateReport(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  months: { startMonth?: string; endMonth?: string },
  envelope: unknown,
  create: CreateRun,
  call: ReportCall,
): Promise<ToolResult | TaskHandle | InputRequiredResult>;
export async function generateReport(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  months: { startMonth?: string; endMonth?: string },
  envelope: unknown,
  create: CreateRun,
  call?: ReportCall,
): Promise<ToolResult | TaskHandle | InputRequiredResult> {
  const declared = declaresTasks(envelope);
  const log = (outcome: string) =>
    console.log(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, method: "tools/call", tool: NAME, tasks_declared: declared, outcome }));

  // 1. Only a client that follows tasks gets one (FR-008). A 2026-07-28 request never gets here: the
  // gate before the MCP handler answers it with -32021 (src/tasks/gate.ts).
  if (!declared) {
    log("needs_tasks");
    return errorResult(NEEDS_TASKS);
  }
  // 2. Step 11's change limit (src/tools/write-limit.ts).
  const refused = await refuseOverLimit(ctx, NAME);
  if (refused) {
    log("over_limit");
    return refused;
  }
  // 3. The period (FR-005).
  const chosen = choosePeriod(months.startMonth, months.endMonth);
  if (!chosen.ok) {
    log("bad_period");
    return errorResult(chosen.message);
  }
  // 4. A period over 12 months asks its starter with a form, so the request must say it can show one
  // (FR-013, research R9): refused up front, so no task waits 24 hours for a form nobody can see.
  if (isLong(chosen.period) && !declaresForms(envelope)) {
    log("needs_forms");
    return errorResult(NEEDS_FORMS);
  }

  // 5. Step 20: the cost, when it is a large share of the month. The question names the whole period, so
  // a starter who confirms one over 12 months here isn't asked about it again by the job.
  const { start, end } = chosen.period;
  const count = monthCount(chosen.period);
  const approval = await call?.approve(
    { start_month: start, end_month: end },
    `This starts a sales report for ${periodText(chosen.period)} (${count} ${count === 1 ? "month" : "months"}).`,
  );
  if (approval?.confirmed === false) {
    log("cost_not_confirmed");
    return approval.result;
  }

  // 6. The run saved, then its instance created, as start_sales_report does.
  const launched = await launchRun(NAME, ctx, routerEnv, chosen.period, create, {
    planId: call?.planId ?? "free",
    confirmed: approval?.asked === true,
  });
  if (!launched.ok) {
    log("not_started");
    return launched.result;
  }

  // 7. The handle, now that tasks/get finds the run and its instance.
  log("task_created");
  return {
    resultType: "task",
    taskId: taskHandle(ctx.orgId, launched.runId),
    status: "working",
    statusMessage: "starting",
    createdAt: launched.createdAt.toISOString(),
    lastUpdatedAt: launched.updatedAt.toISOString(),
    ttlMs: null,
    pollIntervalMs: POLL_INTERVAL_MS,
    content: [],
  };
}
