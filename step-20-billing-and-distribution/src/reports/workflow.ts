// The sales report Workflow (specs/step-13-cloudflare-workflows/contracts/sales-report-workflow.md;
// research R4 to R9; step 14: a period of whole months, the question for a period over 12 months, and
// a run cancelled meanwhile, specs/step-14-tasks/contracts/report-task-workflow.md).
//
// Defined and bound in the same Worker that serves /mcp (cloudflare.config.ts, exports.workflow and bindings.workflow), and started
// only by start_sales_report and generate_sales_report. Each step is a step.do whose result the platform saves, so a crash or a
// redeploy resumes after the last finished step, and each step is safe to run again (the contract's
// table says why). A run carries only the tenant envelope, its ID and the period: every query goes
// through the tenant router for the envelope's company, and nothing else.

import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { lookupRole } from "../auth/companies";
import { planReader } from "../billing/run-time-plan";
import type { TenantDb } from "../sales/db";
import { type RouterEnv, withTenant } from "../tenancy/router";
import { type TierEnv, resolveTier } from "../tenancy/tier";
import type { TenantEnvelope } from "../tenant";
import type { RoleReader } from "./authority";
import { ANSWER_EVENT_TYPE, ANSWER_WINDOW, APPROVAL_WINDOW, EVENT_TYPE, MAX_PAGES, PAGE_SIZE, STEP, STEP_CONFIG } from "./names";
import { ApprovalEvent, ReportParams, reportInstanceId } from "./params";
import { monthCount } from "./period";
import {
  BUILD_FAILED,
  TOO_MANY_ORDERS,
  askConfirmation,
  endWait,
  expireRun,
  publishReport,
  readPage,
  recordFailure,
  runState,
  saveReport,
  startRun,
  takeAnswer,
} from "./store";
import { type PageResult, mergePages, nextPage } from "./totals";

/** What the Workflow needs: the tenant databases, the tier cache and the sign-in database. */
export interface ReportEnv extends RouterEnv, TierEnv {
  DB: D1Database;
}

/** What a finished instance keeps: the run and its state, never report figures (the contract's Output). */
export interface RunOutput {
  runId: string;
  state: string;
}

/** Why a step stops at once: trying again can't fix it (research R8). */
export const NOT_IN_RECORDS = "The run isn't in this company's records, or isn't building.";
const NOT_SAVABLE = "The run isn't there to save: another company's, or it ended meanwhile.";
const RUN_GONE = "The run isn't in this company's records.";

/** More orders than a run may read: counted at the start, or a full last page (research R5, a known limit). */
class TooManyOrdersError extends NonRetryableError {
  constructor() {
    super(TOO_MANY_ORDERS, "TooManyOrdersError");
  }
}

/** What every log line about a run starts with: the company first, then what traces it. */
type About = { org: string; request: string; run: string };

/** Runs `work` in one write transaction for the envelope's company, in its own database. */
async function inCompany<T>(env: ReportEnv, envelope: TenantEnvelope, work: (db: TenantDb) => Promise<T>): Promise<T> {
  const tier = await resolveTier(env, { orgId: envelope.orgId, requestId: envelope.requestId });
  return withTenant({ orgId: envelope.orgId, tier, requestId: envelope.requestId }, env, "write", work);
}

/** Runs a step's work and logs its outcome: one JSON line, never a person's email or report figures. */
async function logged<T>(about: About, step: string, attempt: number, work: () => Promise<T>): Promise<T> {
  try {
    const result = await work();
    console.log(JSON.stringify({ ...about, step, attempt, event: "report.step.done" }));
    return result;
  } catch (error) {
    const kind = error instanceof Error ? error.name : typeof error;
    console.error(JSON.stringify({ ...about, step, attempt, event: "report.step.error", kind }));
    throw error;
  }
}

/** What is left of a window (approval, or step 14's answer), for a wait after the first: at least 1 second, the shortest wait. */
function secondsLeft(windowEnd: string): `${number} seconds` {
  return `${Math.max(Math.ceil((Date.parse(windowEnd) - Date.now()) / 1000), 1)} seconds`;
}

/**
 * The sales report job: the period's orders in pages, the totals, the saved report, then an admin's
 * approval and the publication, or the run's expiry.
 */
export class SalesReportWorkflow extends WorkflowEntrypoint<ReportEnv, ReportParams> {
  override async run(event: Readonly<WorkflowEvent<ReportParams>>, step: WorkflowStep): Promise<RunOutput> {
    // 1. The params, first (research R4). Only the two report tools create instances, so a run that
    // doesn't parse, or whose ID isn't its company's and run's, is a bug: it stops at once.
    const parsed = ReportParams.safeParse(event.payload);
    if (!parsed.success || event.instanceId !== reportInstanceId(parsed.data.envelope.orgId, parsed.data.runId)) {
      console.error(JSON.stringify({ org: null, request: null, instance: event.instanceId, event: "report.params_invalid" }));
      throw new NonRetryableError("The run's params are not valid.");
    }
    const { envelope, runId, period } = parsed.data;
    const about: About = { org: envelope.orgId, request: envelope.requestId, run: runId };
    const company = <T>(work: (db: TenantDb) => Promise<T>) => inCompany(this.env, envelope, work);
    // A person's current role in the run's company, read from D1 right before a write that acts for
    // them: the starter's answer (step 14) and the approval (research R11).
    const readRole: RoleReader = (userId) => lookupRole(this.env.DB, userId, envelope.orgId);
    // Step 20: the company's plan now, read before each page and right before the publication. A company
    // that cancelled or moved to a smaller plan meanwhile gets no more of the report.
    const readPlan = planReader(this.env, envelope);

    let approveBy: string;
    try {
      // 2. Find the run in the company's records, and count the period's orders. More than one report
      // reads fails at once (step 14, research R8), and the count stays saved. Step 14: from here on, a
      // step that finds the run no longer building (cancelled, and the terminate didn't happen) writes
      // nothing, and the job ends with the run's state (contracts/report-task-workflow.md).
      const started = await step.do(STEP.start, STEP_CONFIG, (ctx) =>
        logged(about, STEP.start, ctx.attempt, async () => {
          const result = await company((db) => startRun(db, runId, period, readPlan));
          if ("stopped" in result) return result;
          if (!result.found) throw new NonRetryableError(NOT_IN_RECORDS);
          return result;
        }),
      );
      if ("stopped" in started) return { runId, state: started.stopped };
      if (started.orders > MAX_PAGES * PAGE_SIZE) throw new TooManyOrdersError();

      // 2b. Step 14: a period over 12 months asks the person who started it first, for 24 hours
      // (research R9, R10). tasks/update records the answer in the run, then its event wakes the job,
      // which takes the answer from the run under its lock, if the starter is still a member then. An
      // event with no answer recorded waits again, for what is left of the window; when the window
      // ends, an answer recorded is still taken, and none cancels the run. A refusal, no answer, a
      // starter no longer a member or a cancel ends the job here. Step 20: a starter who confirmed the
      // period with its cost, before the run began, isn't asked a second time.
      if (monthCount(period) > 12) {
        const asked = await step.do(STEP.ask, STEP_CONFIG, (ctx) =>
          logged(about, STEP.ask, ctx.attempt, async () => {
            const result = await company((db) => askConfirmation(db, runId));
            if (result === null) throw new NonRetryableError(RUN_GONE);
            return result;
          }),
        );
        let state = asked.state;
        for (let round = 1; state === "awaiting_confirmation"; round++) {
          let woken = true;
          try {
            const timeout = round === 1 || asked.answerBy === null ? ANSWER_WINDOW : secondsLeft(asked.answerBy);
            await step.waitForEvent(STEP.answer, { type: ANSWER_EVENT_TYPE, timeout });
          } catch {
            woken = false;
          }
          const name = woken ? STEP.take : STEP.endWait;
          ({ state } = await step.do(name, STEP_CONFIG, (ctx) =>
            logged(about, name, ctx.attempt, async () => {
              const result = await company((db) => (woken ? takeAnswer(db, runId, readRole) : endWait(db, runId, readRole)));
              if (result === null) throw new NonRetryableError(RUN_GONE);
              return result;
            }),
          ));
        }
        if (state !== "building") return { runId, state };
      }

      // 3. The pages, by order number. On a replay each page step gives back its saved result, so
      // the same pages are walked.
      const pages: PageResult[] = [];
      let after = 0;
      for (let n = 1; ; n++) {
        const name = STEP.page(n);
        const page = await step.do(name, STEP_CONFIG, (ctx) =>
          logged(about, name, ctx.attempt, () => company((db) => readPage(db, runId, period, after, n, started.pages, readPlan))),
        );
        if ("stopped" in page) return { runId, state: page.stopped };
        pages.push(page);
        const next = nextPage(n, page.orders);
        if (next === "done") break;
        if (next === "too_many") throw new TooManyOrdersError();
        after = page.lastOrderId;
      }

      // 4. The totals: pure, so running it again gives the same report.
      const report = await step.do(STEP.compute, STEP_CONFIG, async () => mergePages(period, pages));

      // 5. The report saved, and the run waiting for an admin. Nothing is saved for a run that ended
      // meanwhile: the job ends with its state.
      const saved = await step.do(STEP.save, STEP_CONFIG, (ctx) =>
        logged(about, STEP.save, ctx.attempt, async () => {
          const result = await company((db) => saveReport(db, runId, report));
          if (result !== null) return result;
          const state = await company((db) => runState(db, runId));
          if (state === null || state === "building") throw new NonRetryableError(NOT_SAVABLE);
          return { stopped: state };
        }),
      );
      if ("stopped" in saved) return { runId, state: saved.stopped };
      ({ approveBy } = saved);
    } catch (error) {
      // A step failed for good: the run says so, and the instance shows as errored too (research R5).
      const reason = error instanceof TooManyOrdersError ? TOO_MANY_ORDERS : BUILD_FAILED;
      await step.do(STEP.fail, STEP_CONFIG, (ctx) => logged(about, STEP.fail, ctx.attempt, () => company((db) => recordFailure(db, runId, reason))));
      throw error;
    }

    // 6. An admin's approval, for 7 days (research R7). The event names the admin whose claim it
    // was; "publish report" writes only for that admin. An event that names anyone else publishes
    // nothing, and the run waits for the next one, for what is left of its window.
    for (let round = 1; ; round++) {
      let approverId: string;
      try {
        const timeout = round === 1 ? APPROVAL_WINDOW : secondsLeft(approveBy);
        // The payload is checked here, whatever its type says: only approve_report sends it.
        const event = await step.waitForEvent<{ approverId: string }>(STEP.wait, { type: EVENT_TYPE, timeout });
        const approval = ApprovalEvent.safeParse(event.payload);
        if (!approval.success) continue;
        approverId = approval.data.approverId;
      } catch {
        // 7b. The window ended without an approval: the run expires, and nothing is published.
        const ended = await step.do(STEP.expire, STEP_CONFIG, (ctx) =>
          logged(about, STEP.expire, ctx.attempt, async () => {
            const result = await company((db) => expireRun(db, runId));
            if (result === null) throw new NonRetryableError(RUN_GONE);
            return result;
          }),
        );
        return { runId, state: ended.state };
      }

      // 7a. Published, or refused if a right is gone: both roles, and from step 20 the plan, are read
      // under the run's lock, right before the write (research R11).
      const outcome = await step.do(STEP.publish, STEP_CONFIG, (ctx) =>
        logged(about, STEP.publish, ctx.attempt, async () => {
          const result = await company((db) => publishReport(db, runId, approverId, readRole, readPlan));
          if (result === null) throw new NonRetryableError(RUN_GONE);
          return result;
        }),
      );
      if (outcome.state !== "waiting" && outcome.state !== "approved") return { runId, state: outcome.state };
    }
  }
}
