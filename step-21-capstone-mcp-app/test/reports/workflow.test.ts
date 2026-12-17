import { introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EVENT_TYPE, MAX_PAGES, PAGE_SIZE, STEP } from "../../src/reports/names";
import { reportInstanceId } from "../../src/reports/params";
import { yearPeriod } from "../../src/reports/period";
import { lookupRole } from "../../src/auth/companies";
import type { RoleReader } from "../../src/reports/authority";
import { BUILD_FAILED, TOO_MANY_ORDERS, publishReport } from "../../src/reports/store";
import type { PageResult } from "../../src/reports/totals";
import { withTenant } from "../../src/tenancy/router";
import { approveReport } from "../../src/tools/approve-report";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import {
  expectedReport,
  lineCount,
  realSend,
  reportCtx,
  runRow,
  saveTestRun,
  savedLines,
  seedYearOrders,
  waitingTestRun,
} from "../helpers/reports";
import { samePlan } from "../helpers/plans";
import type { TestPerson } from "../helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// The sales-report Workflow (specs/step-13-cloudflare-workflows/contracts/sales-report-workflow.md),
// run by the local Workflows engine in both tiers. Each test saves a run as start_sales_report does,
// then creates the instance itself, with a known ID, so it can watch and change it. Every
// introspector is disposed (`await using`), so no instance outlives its test. Step 14: a run covers a
// period of whole months (specs/step-14-tasks/data-model.md), a year's run its January to December.

const YEAR = 2025;
/** 12 months across a year boundary: no question is asked for 12 months or fewer. */
const ACROSS = { start: "2025-07", end: "2026-06" };

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("the sales-report Workflow in $tier", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let member: string;
  let admin: TestPerson;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    member = (await personIn(company.orgId, "member")).identity.userId;
    admin = await personIn(company.orgId, "admin");
    await seedYearOrders(owner, company.orgId, YEAR, 1100);
  });
  afterAll(async () => {
    await owner.end();
  });

  /** A saved run and its instance ID, ready to be created. */
  async function newRun(span: number | { start: string; end: string } = YEAR, starter = member) {
    const saved = await saveTestRun(company.orgId, starter, span);
    return { ...saved, id: reportInstanceId(company.orgId, saved.runId) };
  }

  async function runCount(): Promise<number> {
    return (await owner.query("SELECT count(*)::int AS n FROM public.sales_reports WHERE org_id = $1", [company.orgId])).rows[0].n;
  }

  describe("building the report (User Story 1)", () => {
    it("names its instance <company>-<run>, which the platform accepts (research R3)", async () => {
      const { id, run } = await newRun();
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });
      const status = await (await env.SALES_REPORT.get(id)).status();
      expect(["queued", "running", "waiting", "complete"]).toContain(status.status);
      await instance.waitForStepResult({ name: STEP.save });
    });

    it("walks the year's 3 pages, saves a report equal to the owner's own sums, and waits", async () => {
      const { id, run, runId } = await newRun();
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });

      expect(await instance.waitForStepResult({ name: STEP.start })).toEqual({ found: true, orders: 1101, pages: 3 });
      const last = (await instance.waitForStepResult({ name: STEP.page(3) })) as PageResult;
      expect(last.orders).toBe(101);
      await instance.waitForStepResult({ name: STEP.save });

      const expected = await expectedReport(owner, company.orgId, YEAR);
      const row = await runRow(owner, company.orgId, runId);
      expect(row).toMatchObject({ state: "waiting", orders: expected.orders, units: expected.units, revenue_cents: String(expected.cents) });
      expect(row?.step).toBe("waiting for an admin's approval");
      expect(row!.approve_by!.getTime() - row!.ready_at!.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
      expect(await savedLines(owner, company.orgId, runId)).toEqual(expected.lines);
      expect(await lineCount(owner, company.orgId, runId)).toBe(18);
    });

    it("builds a 12-month period across a year boundary: its months in order, and only its orders (step 14)", async () => {
      const { id, run, runId } = await newRun(ACROSS);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStepResult({ name: STEP.save });

      const expected = await expectedReport(owner, company.orgId, ACROSS);
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({
        state: "waiting",
        period_start: "2025-07",
        period_end: "2026-06",
        orders: expected.orders,
        units: expected.units,
        revenue_cents: String(expected.cents),
      });
      expect(await savedLines(owner, company.orgId, runId)).toEqual(expected.lines);
      const { rows } = await owner.query<{ key: string }>(
        "SELECT line_key AS key FROM public.sales_report_lines WHERE org_id = $1 AND run_id = $2 AND kind = 'month' ORDER BY line_key",
        [company.orgId, runId],
      );
      expect(rows.map((row) => row.key)).toEqual([
        "2025-07", "2025-08", "2025-09", "2025-10", "2025-11", "2025-12",
        "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06",
      ]);
    });

    it("saves zeros for a year without orders", async () => {
      const { id, run, runId } = await newRun(2001);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStepResult({ name: STEP.save });
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", orders: 0, units: 0, revenue_cents: "0" });
      expect(await lineCount(owner, company.orgId, runId)).toBe(12);
    });
  });

  describe("approving and publishing (User Story 3)", () => {
    it("publishes the report once its admin's approval arrives, and ends", async () => {
      const { id, run, runId } = await newRun(2001);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStepResult({ name: STEP.save });

      const approved = await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, realSend);
      expect(approved.structuredContent).toEqual({ run_id: runId, state: "approved" });
      await instance.waitForStatus("complete");
      expect(await instance.getOutput()).toEqual({ runId, state: "published" });
      const row = await runRow(owner, company.orgId, runId);
      expect(row).toMatchObject({ state: "published", step: "published", approved_by: admin.identity.userId, refusal_reason: null });
      expect(row?.published_at).toBeInstanceOf(Date);
      expect(row?.ended_at).toBeInstanceOf(Date);
    });

    it("lets an admin approve and publish a report they started themselves", async () => {
      const { id, run, runId } = await newRun(2001, admin.identity.userId);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStepResult({ name: STEP.save });
      await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, realSend);
      await instance.waitForStatus("complete");
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "published", approved_by: admin.identity.userId });
    });

    it("publishes nothing for an event that names someone other than the run's approver, and waits for the right one", async () => {
      const { id, run, runId } = await newRun(2001);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStepResult({ name: STEP.save });

      // The claim is the admin's, but the event names another admin: the publish step writes nothing and
      // gives back the run as it is, still approved by the admin, and the run waits for the next event.
      const stranger = (await personIn(company.orgId, "admin")).identity.userId;
      await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, (target, event) =>
        realSend(target, { ...event, payload: { approverId: stranger } }),
      );
      expect(await instance.waitForStepResult({ name: STEP.publish, index: 1 })).toEqual({ state: "approved" });
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "approved", approved_by: admin.identity.userId, published_at: null });

      // The admin's own event publishes it.
      await realSend(id, { type: EVENT_TYPE, payload: { approverId: admin.identity.userId } });
      await instance.waitForStatus("complete");
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "published", approved_by: admin.identity.userId });
    });
  });

  describe("publishing once (User Story 3, store level)", () => {
    it("publishes once when its step runs twice: the second run gives back the run as it is", async () => {
      const { runId, scope } = await waitingTestRun(company.orgId, member, 2001);
      await approveReport(await reportCtx(company.orgId, admin, "admin"), env, runId, async () => {});
      const readRole: RoleReader = (userId) => lookupRole(env.DB, userId, company.orgId);
      const publish = () => withTenant(scope, env, "write", (db) => publishReport(db, runId, admin.identity.userId, readRole, samePlan));

      expect(await publish()).toEqual({ state: "published" });
      const published = await runRow(owner, company.orgId, runId);
      expect(published).toMatchObject({ state: "published", approved_by: admin.identity.userId });
      expect(await publish()).toEqual({ state: "published" });
      expect(await runRow(owner, company.orgId, runId)).toEqual(published);
    });
  });

  describe("surviving failures (User Story 5)", () => {
    it("tries a page that failed once again, and saves the same report as a clean run", async () => {
      const { id, run, runId } = await newRun();
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await instance.modify(async (m) => {
        await m.disableRetryDelays();
        await m.mockStepError({ name: STEP.page(1) }, new Error("The database blinked (test)"), 1);
      });
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStepResult({ name: STEP.save });
      const expected = await expectedReport(owner, company.orgId, YEAR);
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({
        state: "waiting",
        orders: expected.orders,
        units: expected.units,
        revenue_cents: String(expected.cents),
      });
      expect(await savedLines(owner, company.orgId, runId)).toEqual(expected.lines);
    });

    it("ends the run failed when its save keeps failing, saying to start a new report, with nothing saved or published", async () => {
      const { id, run, runId } = await newRun(2001);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await instance.modify(async (m) => {
        await m.disableRetryDelays();
        await m.mockStepError({ name: STEP.save }, new Error("The database is down (test)"));
      });
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStatus("errored");
      const row = await runRow(owner, company.orgId, runId);
      expect(row).toMatchObject({ state: "failed", error: BUILD_FAILED, ready_at: null, published_at: null });
      expect(row?.error).toContain("Start a new report");
      expect(row?.ended_at).toBeInstanceOf(Date);
      expect(await lineCount(owner, company.orgId, runId)).toBe(0);
    });

    it("stops at once, without a retry, when its params don't parse, and writes nothing", async () => {
      const id = `${company.orgId}-${crypto.randomUUID()}`;
      const before = await runCount();
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: { envelope: { orgId: company.orgId, userId: member, requestId: "test" }, runId: "not-a-uuid", period: yearPeriod(YEAR) } });
      await instance.waitForStatus("errored");
      // The engine gives its own words for an instance ended by a NonRetryableError, which stops it at
      // once, with no retry; the run's own reason goes to the log ("report.params_invalid").
      expect(JSON.stringify(await instance.getError())).toContain("NonRetryableError");
      expect(await runCount()).toBe(before);
    });
  });
});

describe("the sales-report Workflow and a period of more than 100,000 orders (step 14)", () => {
  it("fails at start run with the reason, before it reads a page", async () => {
    const company = await newSharedCompany();
    const owner = await ownerClient();
    try {
      const member = (await personIn(company.orgId, "member")).identity.userId;
      // seedYearOrders adds one order more than it is asked for in the year, so one more than a report reads.
      await seedYearOrders(owner, company.orgId, 2004, MAX_PAGES * PAGE_SIZE);
      const { run, runId } = await saveTestRun(company.orgId, member, 2004);
      const id = reportInstanceId(company.orgId, runId);
      await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
      await env.SALES_REPORT.create({ id, params: run });
      await instance.waitForStatus("errored");
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({
        state: "failed",
        step: "failed",
        error: TOO_MANY_ORDERS,
        pages_read: 0,
        ended_at: expect.any(Date),
      });
      expect(await lineCount(owner, company.orgId, runId)).toBe(0);
    } finally {
      await owner.end();
    }
  }, 120_000);
});
