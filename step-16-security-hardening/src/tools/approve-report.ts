import type { McpServer } from "@modelcontextprotocol/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import { EVENT_TYPE } from "../reports/names";
import { reportInstanceId } from "../reports/params";
import { type Claim, type RunEnd, claimApproval, undoClaim } from "../reports/store";
import { type RouterEnv, withTenant } from "../tenancy/router";
import type { TenantContext } from "../tenant";
import { RUN_NOT_FOUND } from "./get-report-status";
import { type ToolResult, errorResult, failedCallResult, needsAdmin } from "./results";
import { refuseOverLimit } from "./write-limit";

// Step 13: an admin approves a saved report, so the Workflow publishes it (User Story 3;
// contracts/mcp-tools.md; research R11). The tool claims the approval in Neon in one statement, so two
// admins can't both approve, then sends the event to the run's instance. The rights are checked again
// by the Workflow, under the run's lock, right before it publishes (src/reports/authority.ts): the
// role this request was given is never what publishes.

const NAME = "approve_report";
const TITLE = "Approve a sales report";

/** The approval couldn't reach the run's instance; the claim was undone, so it can be approved again. */
export const COULD_NOT_REACH = "Couldn't reach the run. Try again.";

const STATES = ["building", "waiting", "approved", "published", "refused", "expired", "failed"] as const;

export const ApproveReportInput = z.strictObject({
  run_id: z
    .uuid({ error: "run_id must be a run ID from start_sales_report." })
    .describe("The run's ID, from start_sales_report or get_report_status."),
});

export const ApproveReportOutput = z.object({
  run_id: z.uuid().describe("The run's ID."),
  state: z.enum(STATES).describe("approved when this call approved it; otherwise the run's state, which this call left as it was."),
});

/** Sends the approval event to a run's instance: the binding's sendEvent, or a test's stand-in. */
export type SendApproval = (instanceId: string, event: { type: string; payload: { approverId: string } }) => Promise<unknown>;

/** Registers `approve_report`, listed to everyone and refused to anyone but an admin. */
export function registerApproveReport(server: McpServer, ctx: TenantContext): void {
  server.registerTool(
    NAME,
    {
      title: TITLE,
      description:
        "Approves one of this company's year-end sales reports, so it is published. Only an admin can. A report can be " +
        "approved once it is ready (get_report_status says it is waiting), within 7 days. Right before publishing, the " +
        "server checks again that you are still an admin and that the person who started the report is still a member; " +
        "if not, the report is refused and not published. Approving a report that is already approved, published or " +
        "ended changes nothing and says how it stands.",
      inputSchema: ApproveReportInput,
      outputSchema: ApproveReportOutput,
      // The same call twice approves once; it removes nothing; only the company's own data.
      annotations: { title: TITLE, readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ run_id }) => approveReport(ctx, env, run_id, async (id, event) => (await env.SALES_REPORT.get(id)).sendEvent(event)),
  );
}

/**
 * The tool's work, in the contract's order: the change limit, the role, then the run in the company,
 * its state and the claim (one statement), then the send. A send that fails undoes the claim. `send`
 * is a parameter so a test can make it fail, or catch the event.
 */
export async function approveReport(ctx: TenantContext, routerEnv: RouterEnv, runId: string, send: SendApproval): Promise<ToolResult> {
  // Step 11: the change limit first (src/tools/write-limit.ts).
  const refused = await refuseOverLimit(ctx, NAME);
  if (refused) return refused;
  if (ctx.role !== "admin") return errorResult(needsAdmin("approve reports", ctx.role));

  let claim: Claim;
  try {
    claim = await withTenant(ctx, routerEnv, "write", (db) => claimApproval(db, runId, ctx.userId));
  } catch (error) {
    return failedCallResult(NAME, ctx, error);
  }
  if (!claim.claimed) return claim.run === null ? errorResult(RUN_NOT_FOUND) : unchanged(runId, claim.run);

  try {
    await send(reportInstanceId(ctx.orgId, runId), { type: EVENT_TYPE, payload: { approverId: ctx.userId } });
  } catch (error) {
    // Only the error's kind is logged: its message could say anything.
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(JSON.stringify({ org: ctx.orgId, request: ctx.requestId, run: runId, event: "report.approval_not_sent", kind }));
    await withTenant(ctx, routerEnv, "write", (db) => undoClaim(db, runId, ctx.userId)).catch(() => {
      // Left approved, the run expires at the end of its window, as a claim whose event never came.
    });
    return errorResult(COULD_NOT_REACH);
  }

  return {
    content: [{ type: "text", text: `Approved. Report \`${runId}\` is re-checked and published in a few seconds; ask get_report_status to see it.` }],
    structuredContent: { run_id: runId, state: "approved" },
  };
}

/** The answer for a run the claim left as it was: not ready, already approved or published, or ended. */
function unchanged(runId: string, run: RunEnd): ToolResult {
  // Only a claim being undone at this very moment leaves a run waiting here: trying again approves it.
  if (run.state === "waiting") return errorResult(COULD_NOT_REACH);
  const report = `Report \`${runId}\``;
  const texts: Record<Exclude<RunEnd["state"], "waiting">, string> = {
    building: "The report isn't ready yet. Check get_report_status and approve it once it says it is waiting.",
    // Step 14: a report of more than 12 months waits for its starter's answer before it is built.
    awaiting_confirmation: "The report isn't ready yet. Check get_report_status and approve it once it says it is waiting.",
    approved: `${report} is already approved.`,
    published: `${report} is already published.`,
    refused: `${report} has ended (refused): ${run.refusal_reason}. Start a new report to try again.`,
    expired: `${report} has ended (expired): nobody approved it within 7 days. Start a new report to try again.`,
    // The error already says what to do next.
    failed: `${report} has ended (failed): ${run.error}`,
    cancelled: `${report} has ended (cancelled): ${run.cancel_reason}. Start a new report to try again.`,
  };
  return { content: [{ type: "text", text: texts[run.state] }], structuredContent: { run_id: runId, state: run.state } };
}
