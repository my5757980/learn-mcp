import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { STEP } from "../../src/reports/names";
import { reportInstanceId } from "../../src/reports/params";
import { expireRun } from "../../src/reports/store";
import { withTenant } from "../../src/tenancy/router";
import { approveReport } from "../../src/tools/approve-report";
import { reportStatus } from "../../src/tools/get-report-status";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { realSend, reportCtx, runRow, saveTestRun, waitingTestRun } from "../helpers/reports";
import type { TestPerson } from "../helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// A report nobody approves ends on its own (User Story 7; research R7), in both tiers. The local
// engine doesn't wait 7 days: forceEventTimeout makes the wait time out at once, as if the window had
// passed. The runs cover a year without orders, so the Workflow saves them in a moment. Step 14: the
// year is any period of whole months, here 12 months across a year boundary.

const PERIOD = { start: "2001-03", end: "2002-02" };

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("a report nobody approves, in $tier (User Story 7)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let starter: string;
  let admin: TestPerson;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    starter = (await personIn(company.orgId, "member")).identity.userId;
    admin = await personIn(company.orgId, "admin");
  });

  afterAll(async () => {
    await owner.end();
  });

  it("ends expired when its window passes, publishes nothing, and an approval afterwards changes nothing", async () => {
    const { runId, run } = await saveTestRun(company.orgId, starter, PERIOD);
    const id = reportInstanceId(company.orgId, runId);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await instance.modify(async (m) => {
      await m.forceEventTimeout({ name: STEP.wait });
    });
    await env.SALES_REPORT.create({ id, params: run });

    await instance.waitForStatus("complete");
    expect(await instance.getOutput()).toEqual({ runId, state: "expired" });
    const row = await runRow(owner, company.orgId, runId);
    expect(row).toMatchObject({ state: "expired", step: "expired", approved_by: null, published_at: null, refusal_reason: null });
    expect(row?.ended_at).toBeInstanceOf(Date);

    const send = vi.fn(async () => {});
    const late = await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, send);
    expect(late.isError ?? false).toBe(false);
    expect(late.structuredContent).toEqual({ run_id: runId, state: "expired" });
    expect(late.content[0]?.text).toBe(`Report \`${runId}\` has ended (expired): nobody approved it within 7 days. Start a new report to try again.`);
    expect(send).not.toHaveBeenCalled();
    expect(await runRow(owner, company.orgId, runId)).toEqual(row);

    const status = await reportStatus(await reportCtx(company.orgId, admin, "admin"), env, runId, env.SALES_REPORT);
    expect(status.structuredContent).toMatchObject({ run_id: runId, state: "expired", published_at: null });
    expect(status.content[0]?.text).toContain("expired: nobody approved it within 7 days. Start a new report to try again.");
  });

  it("ends expired when an admin's claim never gets its event to the run, and keeps who claimed it", async () => {
    const { runId, run } = await saveTestRun(company.orgId, starter, PERIOD);
    const id = reportInstanceId(company.orgId, runId);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    // The first wait gets an event that isn't the claim's, so the run waits again; that wait times out.
    await instance.modify(async (m) => {
      await m.forceEventTimeout({ name: STEP.wait, index: 2 });
    });
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStepResult({ name: STEP.save });

    const stranger = (await personIn(company.orgId, "admin")).identity.userId;
    await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, (target, event) =>
      realSend(target, { ...event, payload: { approverId: stranger } }),
    );
    await instance.waitForStatus("complete");
    expect(await instance.getOutput()).toEqual({ runId, state: "expired" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "expired", approved_by: admin.identity.userId, published_at: null });
  });

  it("expires a run once: record expiry run again, or on a published run, changes nothing (store level)", async () => {
    const { runId, scope } = await waitingTestRun(company.orgId, starter, PERIOD);
    expect(await withTenant(scope, env, "write", (db) => expireRun(db, runId))).toEqual({ state: "expired" });
    const expired = await runRow(owner, company.orgId, runId);
    expect(await withTenant(scope, env, "write", (db) => expireRun(db, runId))).toEqual({ state: "expired" });
    expect(await runRow(owner, company.orgId, runId)).toEqual(expired);

    const published = await waitingTestRun(company.orgId, starter, PERIOD);
    await owner.query(
      `UPDATE public.sales_reports SET state = 'published', step = 'published', approved_by = $3, approved_at = now(),
         published_at = now(), ended_at = now() WHERE org_id = $1 AND run_id = $2`,
      [company.orgId, published.runId, admin.identity.userId],
    );
    const before = await runRow(owner, company.orgId, published.runId);
    expect(await withTenant(published.scope, env, "write", (db) => expireRun(db, published.runId))).toEqual({ state: "published" });
    expect(await runRow(owner, company.orgId, published.runId)).toEqual(before);
  });
});
