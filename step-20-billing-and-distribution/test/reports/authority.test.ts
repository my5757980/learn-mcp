import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { APPROVER_NOT_ADMIN, APPROVER_NOT_MEMBER, STARTER_NOT_MEMBER } from "../../src/reports/authority";
import { STEP } from "../../src/reports/names";
import { reportInstanceId } from "../../src/reports/params";
import { publishReport } from "../../src/reports/store";
import { withTenant } from "../../src/tenancy/router";
import { type SendApproval, approveReport } from "../../src/tools/approve-report";
import { reportStatus } from "../../src/tools/get-report-status";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { samePlan } from "../helpers/plans";
import { realSend, reportCtx, runRow, saveTestRun, waitingTestRun } from "../helpers/reports";
import { removeMembership, setRole } from "../helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Authority at run time (AGENTS.md; specs/step-13-cloudflare-workflows/research.md R11; User Story 4),
// in both tiers. A report is published days after it was started and approved, so the publish step
// reads the approver's and the starter's roles from D1 under the run's lock, right before it writes.
// The runs here cover a year without orders, so the Workflow saves them in a moment; the test's send
// takes a right away after the claim and before the real event reaches the run. Step 14: the year is
// any period of whole months, here 12 months across a year boundary.

const PERIOD = { start: "2001-03", end: "2002-02" };

/**
 * Waits until some session is waiting for a lock, within the connector role's 5-second statement
 * timeout. pg_locks shows every role's locks; pg_stat_activity hides another role's wait.
 */
async function waitForLockWait(watcher: pg.Client): Promise<void> {
  for (let i = 0; i < 40; i++) {
    const { rows } = await watcher.query("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted");
    if ((rows[0] as { n: number }).n > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The publish step never waited for the run's lock.");
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("a report whose people lose their rights, in $tier (User Story 4)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it.each([
    {
      change: "the approver is demoted to member",
      reason: APPROVER_NOT_ADMIN,
      take: (approver: string, _starter: string, orgId: string) => setRole(approver, orgId, "member"),
    },
    {
      change: "the approver is removed from the company",
      reason: APPROVER_NOT_MEMBER,
      take: (approver: string, _starter: string, orgId: string) => removeMembership(approver, orgId),
    },
    {
      change: "the person who started it is removed, the approver still an admin",
      reason: STARTER_NOT_MEMBER,
      take: (_approver: string, starter: string, orgId: string) => removeMembership(starter, orgId),
    },
  ])("publishes nothing when $change between the approval and the publish step", async ({ reason, take }) => {
    const starter = (await personIn(company.orgId, "member")).identity.userId;
    const admin = await personIn(company.orgId, "admin");
    const { runId, run } = await saveTestRun(company.orgId, starter, PERIOD);
    const id = reportInstanceId(company.orgId, runId);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStepResult({ name: STEP.save });

    // The claim is made while the admin is an admin; the right goes before the event is sent.
    const send: SendApproval = async (target, event) => {
      await take(admin.identity.userId, starter, company.orgId);
      return realSend(target, event);
    };
    const approved = await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, send);
    expect(approved.structuredContent).toEqual({ run_id: runId, state: "approved" });

    await instance.waitForStatus("complete");
    expect(await instance.getOutput()).toEqual({ runId, state: "refused" });
    const row = await runRow(owner, company.orgId, runId);
    expect(row).toMatchObject({ state: "refused", step: "refused", refusal_reason: reason, approved_by: admin.identity.userId, published_at: null });
    expect(row?.ended_at).toBeInstanceOf(Date);

    // Status says so, in the reason's words, to anyone in the company.
    const colleague = await personIn(company.orgId, "member");
    const status = await reportStatus(await reportCtx(company.orgId, colleague, "member"), env, runId, env.SALES_REPORT);
    expect(status.structuredContent).toMatchObject({ run_id: runId, state: "refused", refusal_reason: reason, published_at: null });
    expect(status.content[0]?.text).toContain(`was not published: ${reason}. Start a new report to try again.`);
  });

  it("reads the roles once it holds the run's lock: a demotion while the publish step waits for the lock refuses it", async () => {
    const starter = (await personIn(company.orgId, "member")).identity.userId;
    const admin = await personIn(company.orgId, "admin");
    const { runId, run } = await saveTestRun(company.orgId, starter, PERIOD);
    const id = reportInstanceId(company.orgId, runId);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await instance.modify(async (m) => {
      await m.disableRetryDelays();
    });
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStepResult({ name: STEP.save });

    const watcher = await connect();
    try {
      // Another transaction holds the run's row from before the event is sent, so the publish step
      // has to wait for its lock.
      const send: SendApproval = async (target, event) => {
        await owner.query("BEGIN");
        await owner.query("SELECT 1 FROM public.sales_reports WHERE org_id = $1 AND run_id = $2 FOR UPDATE", [company.orgId, runId]);
        return realSend(target, event);
      };
      await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, send);
      await waitForLockWait(watcher);
      // The approver is demoted while the step waits, then the lock is let go.
      await setRole(admin.identity.userId, company.orgId, "member");
      await owner.query("COMMIT");
      await instance.waitForStatus("complete");
    } finally {
      await owner.query("ROLLBACK").catch(() => undefined);
      await watcher.end();
    }

    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "refused", refusal_reason: APPROVER_NOT_ADMIN, published_at: null });
  });

  it("rolls back when a role can't be read, leaving the run approved for the step's next try", async () => {
    const starter = (await personIn(company.orgId, "member")).identity.userId;
    const admin = await personIn(company.orgId, "admin");
    const { runId, scope } = await waitingTestRun(company.orgId, starter, PERIOD);
    await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, async () => {});
    const before = await runRow(owner, company.orgId, runId);
    expect(before).toMatchObject({ state: "approved", approved_by: admin.identity.userId });

    const failing = async (): Promise<never> => {
      throw new Error("D1 didn't answer (test)");
    };
    await expect(withTenant(scope, env, "write", (db) => publishReport(db, runId, admin.identity.userId, failing, samePlan))).rejects.toThrow();
    expect(await runRow(owner, company.orgId, runId)).toEqual(before);
  });

  it("leaves a refused run as it is when it is approved, or its publish step runs, again", async () => {
    const starter = (await personIn(company.orgId, "member")).identity.userId;
    const admin = await personIn(company.orgId, "admin");
    const { runId, scope } = await waitingTestRun(company.orgId, starter, PERIOD);
    await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, async () => {});
    // D1 says the approver is a member now.
    const demoted = async () => "member" as const;
    expect(await withTenant(scope, env, "write", (db) => publishReport(db, runId, admin.identity.userId, demoted, samePlan))).toEqual({
      state: "refused",
      reason: APPROVER_NOT_ADMIN,
    });
    const refused = await runRow(owner, company.orgId, runId);

    const other = await personIn(company.orgId, "admin");
    const send = vi.fn(async () => {});
    const again = await approveReport(await reportCtx(company.orgId, other, "admin"), env, runId, send);
    expect(again.content[0]?.text).toBe(`Report \`${runId}\` has ended (refused): ${APPROVER_NOT_ADMIN}. Start a new report to try again.`);
    expect(again.structuredContent).toEqual({ run_id: runId, state: "refused" });
    expect(send).not.toHaveBeenCalled();

    const admins = async () => "admin" as const;
    expect(await withTenant(scope, env, "write", (db) => publishReport(db, runId, admin.identity.userId, admins, samePlan))).toEqual({
      state: "refused",
      reason: APPROVER_NOT_ADMIN,
    });
    expect(await runRow(owner, company.orgId, runId)).toEqual(refused);
  });
});
