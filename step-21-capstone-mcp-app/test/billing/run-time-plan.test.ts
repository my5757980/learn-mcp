import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SMALLER_PLAN, planReader, planShrank } from "../../src/billing/run-time-plan";
import { PLAN_IDS } from "../../src/billing/store";
import type { ImportRow } from "../../src/imports/message";
import { ON_SMALLER_PLAN } from "../../src/imports/store";
import { STEP } from "../../src/reports/names";
import { reportInstanceId } from "../../src/reports/params";
import { readPage, startRun } from "../../src/reports/store";
import { withTenant } from "../../src/tenancy/router";
import { approveReport } from "../../src/tools/approve-report";
import { stripeIds } from "../fixtures/plans";
import { deliver, importState, lastOrder, orderCount, orderRow, recordedRows, saveTestImport, withDatabaseDown } from "../helpers/imports";
import { call, connectClient } from "../helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { putOnPlan } from "../helpers/plans";
import { lineCount, realSend, reportCtx, runRow, saveTestRun, seedYearOrders } from "../helpers/reports";
import type { TestPerson } from "../helpers/seed";
import { deliverEvent, seconds, subscriptionEvent } from "../helpers/stripe";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 20: work that runs later stops when the company's plan got smaller meanwhile (AGENTS.md, "Authority
// at run time"; specs/step-20-billing-and-distribution/spec.md, FR-017 and the billing test BT-6). The
// cancellation here is Stripe's own signed event, sent to the Worker's webhook, so this covers the whole
// way from Stripe to the stopped work. In both tiers: the plan is always in the shared database, and the
// work of a dedicated company is in its own.

const YEAR = 2025;

/** 120 valid rows for fixture A: three batches of 50, 50 and 20. */
const ROWS: ImportRow[] = Array.from({ length: 120 }, (_, i) => orderRow(i + 2, "2026-07-01", String((i % 3) + 1), `P-${(i % 3) + 1}`, "1"));

/** The company cancels its plan, and the subscription ends: Stripe tells the webhook. */
async function cancelPlan(orgId: string): Promise<void> {
  const { subscription } = stripeIds(orgId);
  expect((await deliverEvent(subscriptionEvent({ id: subscription }, { created: seconds() }, true))).status).toBe(200);
}

describe("a smaller plan", () => {
  it("is one that comes before the other in the price list", async () => {
    const isSmaller = (startedOn: (typeof PLAN_IDS)[number], now: (typeof PLAN_IDS)[number]) => planShrank(startedOn, async () => now);
    for (const [place, startedOn] of PLAN_IDS.entries()) {
      for (const [nowPlace, now] of PLAN_IDS.entries()) expect(await isSmaller(startedOn, now), `${startedOn} to ${now}`).toBe(nowPlace < place);
    }
  });
});

describe.each([
  { tier: "a shared company", make: () => newSharedCompany("A", "pro"), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("a cancellation while work is queued, in $tier (BT-6)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let admin: TestPerson;

  beforeAll(async () => {
    owner = await connect();
  });
  afterAll(async () => {
    await owner.end();
  });
  beforeEach(async () => {
    company = await make();
    await putOnPlan(company.orgId, "pro");
    admin = await personIn(company.orgId, "admin");
  });

  /** A report run saved on the Pro plan, and its instance's ID, ready to be created. */
  async function queuedRun(year = YEAR) {
    const saved = await saveTestRun(company.orgId, admin.identity.userId, year, { planId: "pro" });
    return { ...saved, id: reportInstanceId(company.orgId, saved.runId) };
  }

  it("a cancellation while an import is queued stops it at its next run-time check instead of finishing on a plan the company no longer has (BT-6)", async () => {
    const { importId, batches } = await saveTestImport(company.orgId, admin.identity.userId, ROWS, "pro");
    const before = await orderCount(owner, company.orgId);
    await deliver([batches[0]]);
    expect(await orderCount(owner, company.orgId)).toBe(before + 50);

    await cancelPlan(company.orgId);
    const second = await deliver([batches[1]]);
    expect(second.result.explicitAcks).toEqual(second.ids);
    expect(await importState(owner, company.orgId, importId)).toEqual({ status: "stopped", stop_reason: ON_SMALLER_PLAN, finished_at: null });

    // Buying the plan again doesn't start it again: the person who wants the rest imports the rest.
    await putOnPlan(company.orgId, "team");
    await deliver([batches[2]]);
    expect(await orderCount(owner, company.orgId)).toBe(before + 50);
    const rows = await recordedRows(owner, company.orgId, importId);
    expect(rows.slice(0, 50).every((row) => row.outcome === "done")).toBe(true);
    expect(rows.slice(50)).toHaveLength(70);
    for (const row of rows.slice(50)) expect(row).toMatchObject({ outcome: "failed", reason_code: "stopped", reason: ON_SMALLER_PLAN });

    // And the person who started it can see why.
    const client = await connectClient("modern", { token: admin.token });
    try {
      const status = await call(client, "get_import_status", { import_id: importId });
      expect(status.structured).toMatchObject({ status: "stopped", stop_reason: ON_SMALLER_PLAN });
      expect(status.text).toContain("moved to a smaller plan after this import started");
    } finally {
      await client.close();
    }
  });

  it("a cancellation while a report is queued stops it before it reads one order (BT-6)", async () => {
    await seedYearOrders(owner, company.orgId, YEAR, 20);
    const { id, run, runId } = await queuedRun();
    await cancelPlan(company.orgId);

    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStatus("complete");
    expect(await instance.getOutput()).toEqual({ runId, state: "cancelled" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "cancelled",
      cancel_reason: SMALLER_PLAN,
      // The job stopped itself, so the record names nobody.
      cancelled_by: null,
      orders: null,
      pages_read: 0,
      ended_at: expect.any(Date),
    });
    expect(await lineCount(owner, company.orgId, runId)).toBe(0);

    const client = await connectClient("modern", { token: admin.token });
    try {
      expect((await call(client, "get_report_status", { run_id: runId })).text).toContain(SMALLER_PLAN);
    } finally {
      await client.close();
    }
  });

  it("a cancellation between two pages of a report stops it at the next page (BT-6)", async () => {
    await seedYearOrders(owner, company.orgId, YEAR, 1100);
    const { run, runId, scope } = await queuedRun();
    const readPlan = planReader(env, scope);
    const step = <T>(work: Parameters<typeof withTenant<T>>[3]) => withTenant(scope, env, "write", work);

    expect(await step((db) => startRun(db, runId, run.period, readPlan))).toEqual({ found: true, orders: 1101, pages: 3 });
    const first = await step((db) => readPage(db, runId, run.period, 0, 1, 3, readPlan));
    expect(first).toMatchObject({ orders: 500 });

    await cancelPlan(company.orgId);
    const after = "lastOrderId" in first ? first.lastOrderId : 0;
    expect(await step((db) => readPage(db, runId, run.period, after, 2, 3, readPlan))).toEqual({ stopped: "cancelled" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "cancelled", cancel_reason: SMALLER_PLAN, pages_read: 1 });
  });

  it("a cancellation while a report waits for its approval stops it before it is published (BT-6)", async () => {
    const { id, run, runId } = await queuedRun(2001);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStepResult({ name: STEP.save });

    await cancelPlan(company.orgId);
    await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, realSend);
    await instance.waitForStatus("complete");
    expect(await instance.getOutput()).toEqual({ runId, state: "refused" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "refused", refusal_reason: SMALLER_PLAN, published_at: null });
  });

  it("an upgrade meanwhile changes nothing: the work goes on to its end", async () => {
    const started = await saveTestImport(company.orgId, admin.identity.userId, ROWS.slice(0, 60), "pro");
    const { id, run, runId } = await queuedRun(2001);
    await putOnPlan(company.orgId, "team");

    await deliver(started.batches);
    expect(await importState(owner, company.orgId, started.importId)).toMatchObject({ status: "finished", stop_reason: null });
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStepResult({ name: STEP.save });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting" });
  });

  it("an import waits when the plan can't be read, and goes on when it can", async () => {
    const { importId, batches } = await saveTestImport(company.orgId, admin.identity.userId, ROWS.slice(0, 2), "pro");
    const last = await lastOrder(owner, company.orgId);
    const down = await deliver(batches, 1, { env: withDatabaseDown("HYPERDRIVE") });
    expect(down.result.retryMessages).toHaveLength(1);
    expect(await lastOrder(owner, company.orgId)).toBe(last);
    expect(await recordedRows(owner, company.orgId, importId)).toEqual([]);

    await deliver(batches, 2);
    expect(await lastOrder(owner, company.orgId)).toBe(last + 2);
  });
});
