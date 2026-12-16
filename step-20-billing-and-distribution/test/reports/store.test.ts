import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lookupRole } from "../../src/auth/companies";
import { type RoleReader, STARTER_NOT_MEMBER } from "../../src/reports/authority";
import { PAGE_SIZE } from "../../src/reports/names";
import { yearPeriod } from "../../src/reports/period";
import {
  ASKING_STEP,
  CANCELLED_BY_ADMIN,
  CANCELLED_BY_STARTER,
  CONFIRMED_STEP,
  DECLINED,
  NO_ANSWER,
  askConfirmation,
  cancelRun,
  endWait,
  readPage,
  recordAnswer,
  recordFailure,
  saveReport,
  startRun,
  type Stopped,
  takeAnswer,
  undoAnswer,
} from "../../src/reports/store";
import { type PageResult, mergePages } from "../../src/reports/totals";
import type { TenantDb } from "../../src/sales/db";
import { withTenant } from "../../src/tenancy/router";
import { samePlan } from "../helpers/plans";
import { expectedReport, lineCount, runRow, saveTestRun, savedLines, seedYearOrders, setRunState, waitingTestRun } from "../helpers/reports";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// The report's SQL (specs/step-13-cloudflare-workflows/research.md R6, data-model.md), in both tiers:
// pages read by order number within the year, summed in cents, and a save that a second call
// doesn't change. Step 14 (specs/step-14-tasks/data-model.md): any period of whole months, the
// orders to read and the pages read saved for the task's progress, and updated_at set by each write;
// and the question for a period over 12 months, asked, answered and taken (User Story 3); and
// cancelling, which a save never races past (User Story 5).

const YEAR = 2025;
/** Step 13's year as a period. */
const PERIOD = yearPeriod(YEAR);
/** 12 months across a year boundary: the second half of YEAR and the first half of the next. */
const ACROSS = { start: "2025-07", end: "2026-06" };

/** A page the run read. A run that stopped instead (step 14: cancelled meanwhile) fails the test here. */
function pageOf(result: PageResult | Stopped): PageResult {
  if ("stopped" in result) throw new Error(`The run stopped instead: ${result.stopped}`);
  return result;
}

/** A run's updated_at, which runRow leaves out. */
async function updatedAt(owner: pg.Client, orgId: string, runId: string): Promise<number> {
  const { rows } = await owner.query<{ at: Date }>("SELECT updated_at AS at FROM public.sales_reports WHERE org_id = $1 AND run_id = $2", [
    orgId,
    runId,
  ]);
  return (rows[0] as { at: Date }).at.getTime();
}

describe.each([
  ["a shared company", newSharedCompany, ownerClient],
  ["a dedicated company", () => newDedicatedCompany(), saffronOwnerClient],
] as const)("the report store, in %s", (_name, makeCompany, connect) => {
  let owner: pg.Client;
  let company: NewCompany;
  let member: string;
  beforeAll(async () => {
    owner = await connect();
    company = await makeCompany();
    member = (await personIn(company.orgId, "member")).identity.userId;
    await seedYearOrders(owner, company.orgId, YEAR, 1100);
  });
  afterAll(async () => {
    await owner.end();
  });

  /** Reads every page of a run, as the Workflow's loop does. */
  async function readAll(runId: string, scope: Awaited<ReturnType<typeof saveTestRun>>["scope"]): Promise<PageResult[]> {
    const pages: PageResult[] = [];
    let after = 0;
    for (let n = 1; n <= 10; n++) {
      const page = pageOf(await withTenant(scope, env, "write", (db) => readPage(db, runId, PERIOD, after, n, 3, samePlan)));
      pages.push(page);
      after = page.lastOrderId;
      if (page.orders < PAGE_SIZE) break;
    }
    return pages;
  }

  it("counts the year's orders and the pages they need, and says so in the run's step", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const started = await withTenant(scope, env, "write", (db) => startRun(db, runId, PERIOD, samePlan));
    expect(started).toEqual({ found: true, orders: 1101, pages: 3 });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "building",
      step: "counting orders",
      period_start: "2025-01",
      period_end: "2025-12",
      // Step 14: saved for the question and the progress.
      orders_to_read: 1101,
      pages_total: 3,
      pages_read: 0,
    });
  });

  it("counts the orders of a period across a year boundary, and only those (step 14)", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, ACROSS);
    const started = await withTenant(scope, env, "write", (db) => startRun(db, runId, ACROSS, samePlan));
    const expected = await expectedReport(owner, company.orgId, ACROSS);
    expect(started).toEqual({ found: true, orders: expected.orders, pages: Math.max(1, Math.ceil(expected.orders / PAGE_SIZE)) });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ orders_to_read: expected.orders, period_start: "2025-07", period_end: "2026-06" });
  });

  it("finds no run whose period isn't the one asked for (step 14)", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    expect(await withTenant(scope, env, "write", (db) => startRun(db, runId, ACROSS, samePlan))).toEqual({ found: false });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ step: "starting", orders_to_read: null });
  });

  it("sets updated_at on each write, and saves the pages read while building (step 14)", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const saved = await updatedAt(owner, company.orgId, runId);
    await withTenant(scope, env, "write", (db) => startRun(db, runId, PERIOD, samePlan));
    const counted = await updatedAt(owner, company.orgId, runId);
    expect(counted).toBeGreaterThanOrEqual(saved);
    await withTenant(scope, env, "write", (db) => readPage(db, runId, PERIOD, 0, 1, 3, samePlan));
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ step: "reading orders, page 1 of 3", pages_read: 1 });
    expect(await updatedAt(owner, company.orgId, runId)).toBeGreaterThanOrEqual(counted);

    // A run that is no longer building keeps its step and pages, whatever a late page step does.
    await owner.query("UPDATE public.sales_reports SET state = 'failed', step = 'failed', error = 'Failed.', ended_at = now() WHERE org_id = $1 AND run_id = $2", [
      company.orgId,
      runId,
    ]);
    await withTenant(scope, env, "write", (db) => readPage(db, runId, PERIOD, 0, 2, 3, samePlan));
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ step: "failed", pages_read: 1 });
  });

  it("records a failure for a run waiting for its starter's answer, and never for a cancelled one (step 14)", async () => {
    const long = { start: "2025-01", end: "2026-06" };
    const waiting = await saveTestRun(company.orgId, member, long);
    await owner.query(
      `UPDATE public.sales_reports SET state = 'awaiting_confirmation', asked_at = now(), answer_by = now() + interval '1 day'
        WHERE org_id = $1 AND run_id = $2`,
      [company.orgId, waiting.runId],
    );
    expect(await withTenant(waiting.scope, env, "write", (db) => recordFailure(db, waiting.runId, "Failed."))).toEqual({ state: "failed" });
    expect(await runRow(owner, company.orgId, waiting.runId)).toMatchObject({ state: "failed", error: "Failed.", ended_at: expect.any(Date) });

    const cancelled = await saveTestRun(company.orgId, member, YEAR);
    await owner.query(
      `UPDATE public.sales_reports SET state = 'cancelled', step = 'cancelled', cancel_reason = 'cancelled by an admin', ended_at = now()
        WHERE org_id = $1 AND run_id = $2`,
      [company.orgId, cancelled.runId],
    );
    expect(await withTenant(cancelled.scope, env, "write", (db) => recordFailure(db, cancelled.runId, "Failed."))).toEqual({ state: "cancelled" });
  });

  it("changes nothing when it runs again: the same count, and the run as it was", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const first = await withTenant(scope, env, "write", (db) => startRun(db, runId, PERIOD, samePlan));
    const row = await runRow(owner, company.orgId, runId);
    // A second "start run" (the step run again) gives back the same and leaves the run as it was.
    const again = await withTenant(scope, env, "write", (db) => startRun(db, runId, PERIOD, samePlan));
    expect(again).toEqual(first);
    expect(await runRow(owner, company.orgId, runId)).toEqual(row);
  });

  it("finds no run that isn't this company's, or isn't building", async () => {
    const { scope } = await saveTestRun(company.orgId, member, YEAR);
    expect(await withTenant(scope, env, "write", (db) => startRun(db, crypto.randomUUID(), PERIOD, samePlan))).toEqual({ found: false });
  });

  it("reads 500 orders a page by order number, within the year only, and sums them as Postgres does", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const pages = await readAll(runId, scope);
    expect(pages.map((page) => page.orders)).toEqual([500, 500, 101]);
    expect(pages[0]?.lastOrderId).toBe(1499);
    // 1 January and 31 December are in; the days either side of the year are not.
    const report = mergePages(PERIOD, pages);
    const expected = await expectedReport(owner, company.orgId, YEAR);
    expect(report).toMatchObject({ orders: expected.orders, units: expected.units, cents: expected.cents });
    expect(expected.orders).toBe(1101);
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ step: "reading orders, page 3 of 3" });
  });

  it("counts an order added between two pages at most once", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const first = pageOf(await withTenant(scope, env, "write", (db) => readPage(db, runId, PERIOD, 0, 1, 3, samePlan)));
    // The company's next order number, dated in the year, arrives while the run reads.
    await owner.query("INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_at) VALUES ($1, 9000, make_date($2::int, 6, 1), 1, NULL)", [
      company.orgId,
      YEAR,
    ]);
    await owner.query("INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price) VALUES ($1, 9000, 'P-1', 1, 1.00)", [
      company.orgId,
    ]);
    try {
      const rest: PageResult[] = [];
      let after = first.lastOrderId;
      for (let n = 2; n <= 10; n++) {
        const page = pageOf(await withTenant(scope, env, "write", (db) => readPage(db, runId, PERIOD, after, n, 3, samePlan)));
        rest.push(page);
        after = page.lastOrderId;
        if (page.orders < PAGE_SIZE) break;
      }
      const report = mergePages(PERIOD, [first, ...rest]);
      expect(report.orders).toBe(1102);
      expect(report).toMatchObject(await expectedReport(owner, company.orgId, YEAR).then(({ orders, units, cents }) => ({ orders, units, cents })));
    } finally {
      await owner.query("DELETE FROM public.order_items WHERE org_id = $1 AND order_id = 9000", [company.orgId]);
      await owner.query("DELETE FROM public.orders WHERE org_id = $1 AND order_id = 9000", [company.orgId]);
    }
  });

  it("saves the report once: lines for every month and for what sold, the totals, and a 7-day window", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const report = mergePages(PERIOD, await readAll(runId, scope));
    const saved = await withTenant(scope, env, "write", (db) => saveReport(db, runId, report));
    expect(saved).not.toBeNull();

    const row = await runRow(owner, company.orgId, runId);
    expect(row).toMatchObject({ state: "waiting", orders: 1101, error: null, approved_by: null });
    const expected = await expectedReport(owner, company.orgId, YEAR);
    expect(row).toMatchObject({ units: expected.units, revenue_cents: String(expected.cents) });
    expect(row!.approve_by!.getTime() - row!.ready_at!.getTime()).toBe(7 * 24 * 60 * 60 * 1000);
    expect(saved?.approveBy).toBe(row!.approve_by!.toISOString());
    expect(await savedLines(owner, company.orgId, runId)).toEqual(expected.lines);
    // 12 months, 3 products and 3 customers.
    expect(await lineCount(owner, company.orgId, runId)).toBe(18);

    // A second save (a step run again) changes nothing.
    const again = await withTenant(scope, env, "write", (db) => saveReport(db, runId, report));
    expect(again).toEqual(saved);
    expect(await lineCount(owner, company.orgId, runId)).toBe(18);
    expect(await runRow(owner, company.orgId, runId)).toEqual(row);
  });

  it("saves zeros for a year without orders: 12 empty months, no products, no customers", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, 2001);
    const page = pageOf(await withTenant(scope, env, "write", (db) => readPage(db, runId, yearPeriod(2001), 0, 1, 1, samePlan)));
    expect(page).toEqual({ lastOrderId: 0, orders: 0, sums: [] });
    await withTenant(scope, env, "write", (db) => saveReport(db, runId, mergePages(yearPeriod(2001), [page])));
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", orders: 0, units: 0, revenue_cents: "0" });
    expect(await lineCount(owner, company.orgId, runId)).toBe(12);
  });

  describe("the question for a period over 12 months (step 14, User Story 3)", () => {
    /** 18 months: the job asks before it reads a page. */
    const LONG = { start: "2025-01", end: "2026-06" };
    type Scope = Awaited<ReturnType<typeof saveTestRun>>["scope"];
    const inRun = <T>(scope: Scope, work: (db: TenantDb) => Promise<T>) => withTenant(scope, env, "write", work);
    /** The starter's role, read from D1 as the job reads it (User Story 4). */
    const readRole: RoleReader = (userId) => lookupRole(env.DB, userId, company.orgId);

    /** A long run, counted and asked, as the job leaves it when it starts to wait. */
    async function askedRun() {
      const saved = await saveTestRun(company.orgId, member, LONG);
      await inRun(saved.scope, (db) => startRun(db, saved.runId, LONG, samePlan));
      const asked = await inRun(saved.scope, (db) => askConfirmation(db, saved.runId));
      return { ...saved, asked };
    }

    /** Ends a run as a cancel from an admin would. */
    async function cancelByHand(runId: string): Promise<void> {
      await owner.query(
        `UPDATE public.sales_reports SET state = 'cancelled', step = 'cancelled', cancel_reason = 'cancelled by an admin',
            cancelled_by = 'someone_admin', ended_at = now(), updated_at = now()
          WHERE org_id = $1 AND run_id = $2`,
        [company.orgId, runId],
      );
    }

    it("asks: building to awaiting_confirmation, with asked_at and answer_by 24 hours later; asked again, nothing changes", async () => {
      const { runId, scope, asked } = await askedRun();
      const row = await runRow(owner, company.orgId, runId);
      expect(row).toMatchObject({ state: "awaiting_confirmation", step: ASKING_STEP, pages_read: 0, answer: null, answered_at: null });
      expect(ASKING_STEP).toBe("waiting for the answer of the person who started it");
      expect(row!.answer_by!.getTime() - row!.asked_at!.getTime()).toBe(24 * 60 * 60 * 1000);
      expect(asked).toEqual({ state: "awaiting_confirmation", answerBy: row!.answer_by!.toISOString() });
      // The step run again: the same window, and the run as it was.
      expect(await inRun(scope, (db) => askConfirmation(db, runId))).toEqual(asked);
      expect(await runRow(owner, company.orgId, runId)).toEqual(row);
    });

    it("never asks about 12 months or fewer: the table refuses it", async () => {
      const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
      await expect(inRun(scope, (db) => askConfirmation(db, runId))).rejects.toThrow();
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "building", asked_at: null, answer_by: null });
    });

    it("records an answer only while the run waits with none: a second record, or one for a run building, matches nothing", async () => {
      const { runId, scope } = await askedRun();
      const asked = await updatedAt(owner, company.orgId, runId);
      expect(await inRun(scope, (db) => recordAnswer(db, runId, "confirmed"))).toBe(true);
      const row = await runRow(owner, company.orgId, runId);
      expect(row).toMatchObject({ state: "awaiting_confirmation", answer: "confirmed", answered_at: expect.any(Date) });
      expect(await updatedAt(owner, company.orgId, runId)).toBeGreaterThanOrEqual(asked);
      expect(await inRun(scope, (db) => recordAnswer(db, runId, "declined"))).toBe(false);
      expect(await runRow(owner, company.orgId, runId)).toEqual(row);

      const building = await saveTestRun(company.orgId, member, LONG);
      expect(await inRun(building.scope, (db) => recordAnswer(db, building.runId, "confirmed"))).toBe(false);
      expect(await runRow(owner, company.orgId, building.runId)).toMatchObject({ state: "building", answer: null, answered_at: null });
    });

    it("records no answer once the 24 hours are over, while the run still waits for its job to end the wait (FR-014, FR-015)", async () => {
      // Found in the review round: "end wait" runs a moment after the window ends and takes any answer
      // recorded by then, so a yes sent in that moment would build a report after the window closed.
      const { runId, scope } = await askedRun();
      await owner.query(
        "UPDATE public.sales_reports SET asked_at = now() - interval '25 hours', answer_by = now() - interval '1 hour' WHERE org_id = $1 AND run_id = $2",
        [company.orgId, runId],
      );
      const row = await runRow(owner, company.orgId, runId);
      expect(await inRun(scope, (db) => recordAnswer(db, runId, "confirmed"))).toBe(false);
      expect(await runRow(owner, company.orgId, runId)).toEqual(row);
      expect(await inRun(scope, (db) => endWait(db, runId, readRole))).toEqual({ state: "cancelled" });
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "cancelled", cancel_reason: NO_ANSWER, answer: null });
    });

    it("undoes a record of the same answer while the run still waits, so the starter can answer again", async () => {
      const { runId, scope } = await askedRun();
      await inRun(scope, (db) => recordAnswer(db, runId, "declined"));
      // Not the answer recorded: nothing changes.
      await inRun(scope, (db) => undoAnswer(db, runId, "confirmed"));
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ answer: "declined" });
      await inRun(scope, (db) => undoAnswer(db, runId, "declined"));
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "awaiting_confirmation", answer: null, answered_at: null });
      expect(await inRun(scope, (db) => recordAnswer(db, runId, "confirmed"))).toBe(true);
    });

    it("takes a confirmation under the run's lock: back to building, and a report can then be saved", async () => {
      const { runId, scope } = await askedRun();
      // No answer yet: the run keeps waiting.
      expect(await inRun(scope, (db) => takeAnswer(db, runId, readRole))).toEqual({ state: "awaiting_confirmation" });
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "awaiting_confirmation", step: ASKING_STEP });

      await inRun(scope, (db) => recordAnswer(db, runId, "confirmed"));
      expect(await inRun(scope, (db) => takeAnswer(db, runId, readRole))).toEqual({ state: "building" });
      const row = await runRow(owner, company.orgId, runId);
      expect(row).toMatchObject({ state: "building", step: CONFIRMED_STEP, answer: "confirmed", cancel_reason: null, ended_at: null });
      // Taken again (the step run again): the run as it is.
      expect(await inRun(scope, (db) => takeAnswer(db, runId, readRole))).toEqual({ state: "building" });
      expect(await runRow(owner, company.orgId, runId)).toEqual(row);
      expect(await inRun(scope, (db) => saveReport(db, runId, mergePages(LONG, [])))).not.toBeNull();
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting" });
    });

    it("takes a refusal: cancelled with the reason, and no report is ever saved", async () => {
      const { runId, scope } = await askedRun();
      await inRun(scope, (db) => recordAnswer(db, runId, "declined"));
      expect(await inRun(scope, (db) => takeAnswer(db, runId, readRole))).toEqual({ state: "cancelled" });
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({
        state: "cancelled",
        step: "cancelled",
        cancel_reason: DECLINED,
        cancelled_by: null,
        ended_at: expect.any(Date),
        ready_at: null,
      });
      expect(DECLINED).toBe("the person who started it declined the report");
      expect(await inRun(scope, (db) => saveReport(db, runId, mergePages(LONG, [])))).toBeNull();
      expect(await lineCount(owner, company.orgId, runId)).toBe(0);
    });

    it("ends the wait: an answer recorded is taken, and no answer cancels the run, no answer in time", async () => {
      const answered = await askedRun();
      await inRun(answered.scope, (db) => recordAnswer(db, answered.runId, "confirmed"));
      expect(await inRun(answered.scope, (db) => endWait(db, answered.runId, readRole))).toEqual({ state: "building" });

      const declined = await askedRun();
      await inRun(declined.scope, (db) => recordAnswer(db, declined.runId, "declined"));
      expect(await inRun(declined.scope, (db) => endWait(db, declined.runId, readRole))).toEqual({ state: "cancelled" });
      expect(await runRow(owner, company.orgId, declined.runId)).toMatchObject({ cancel_reason: DECLINED });

      const silent = await askedRun();
      expect(await inRun(silent.scope, (db) => endWait(db, silent.runId, readRole))).toEqual({ state: "cancelled" });
      expect(await runRow(owner, company.orgId, silent.runId)).toMatchObject({
        state: "cancelled",
        step: "cancelled",
        cancel_reason: NO_ANSWER,
        cancelled_by: null,
        answer: null,
        ended_at: expect.any(Date),
      });
      expect(NO_ANSWER).toBe("no answer in time");
    });

    it("cancels instead when the starter is no longer a member, whatever the answer, woken or when the wait ends (User Story 4)", async () => {
      let reads = 0;
      const gone: RoleReader = async () => {
        reads++;
        return null;
      };
      for (const answer of ["confirmed", "declined"] as const) {
        const { runId, scope } = await askedRun();
        await inRun(scope, (db) => recordAnswer(db, runId, answer));
        expect(await inRun(scope, (db) => takeAnswer(db, runId, gone)), answer).toEqual({ state: "cancelled" });
        expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "cancelled", cancel_reason: STARTER_NOT_MEMBER, ready_at: null });
      }
      expect(reads).toBe(2);

      // Woken with no answer recorded, the job reads no role and keeps waiting; when the wait ends, it does.
      const silent = await askedRun();
      expect(await inRun(silent.scope, (db) => takeAnswer(db, silent.runId, gone))).toEqual({ state: "awaiting_confirmation" });
      expect(reads).toBe(2);
      expect(await inRun(silent.scope, (db) => endWait(db, silent.runId, gone))).toEqual({ state: "cancelled" });
      expect(reads).toBe(3);
      expect(await runRow(owner, company.orgId, silent.runId)).toMatchObject({ state: "cancelled", cancel_reason: STARTER_NOT_MEMBER });
    });

    it("leaves an ended run untouched, and finds no run that isn't this company's", async () => {
      const { runId, scope } = await askedRun();
      await cancelByHand(runId);
      const row = await runRow(owner, company.orgId, runId);
      expect(await inRun(scope, (db) => recordAnswer(db, runId, "confirmed"))).toBe(false);
      expect(await inRun(scope, (db) => takeAnswer(db, runId, readRole))).toEqual({ state: "cancelled" });
      expect(await inRun(scope, (db) => endWait(db, runId, readRole))).toEqual({ state: "cancelled" });
      expect((await inRun(scope, (db) => askConfirmation(db, runId)))?.state).toBe("cancelled");
      await inRun(scope, (db) => undoAnswer(db, runId, "confirmed"));
      expect(await runRow(owner, company.orgId, runId)).toEqual(row);

      const unknown = crypto.randomUUID();
      expect(await inRun(scope, (db) => askConfirmation(db, unknown))).toBeNull();
      expect(await inRun(scope, (db) => takeAnswer(db, unknown, readRole))).toBeNull();
      expect(await inRun(scope, (db) => endWait(db, unknown, readRole))).toBeNull();
      expect(await inRun(scope, (db) => recordAnswer(db, unknown, "confirmed"))).toBe(false);
    });
  });

  describe("cancelling a run (step 14, User Story 5)", () => {
    const LONG = { start: "2025-01", end: "2026-06" };
    type Scope = Awaited<ReturnType<typeof saveTestRun>>["scope"];
    const inRun = <T>(scope: Scope, work: (db: TenantDb) => Promise<T>) => withTenant(scope, env, "write", work);

    /**
     * Runs `first` in a transaction that stays open until `second`, in its own transaction, has had
     * time to reach the run's row; then lets the first commit. Both answers come back, in that order.
     */
    async function takeTurns<A, B>(scope: Scope, first: (db: TenantDb) => Promise<A>, second: (db: TenantDb) => Promise<B>): Promise<[A, B]> {
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let holding = () => {};
      const held = new Promise<void>((resolve) => {
        holding = resolve;
      });
      const one = inRun(scope, async (db) => {
        const result = await first(db);
        holding();
        await gate;
        return result;
      });
      await held;
      const two = inRun(scope, second);
      // Long enough for the second to wait on the row's lock, well inside the 5-second statement timeout.
      await new Promise((resolve) => setTimeout(resolve, 300));
      release();
      return [await one, await two];
    }

    it("cancels a run building or waiting for its answer, with who, why and the end time; a second cancel changes nothing", async () => {
      const building = await saveTestRun(company.orgId, member, YEAR);
      const saved = await updatedAt(owner, company.orgId, building.runId);
      expect(await inRun(building.scope, (db) => cancelRun(db, building.runId, member, CANCELLED_BY_STARTER))).toBe(true);
      const row = await runRow(owner, company.orgId, building.runId);
      expect(row).toMatchObject({
        state: "cancelled",
        step: "cancelled",
        cancelled_by: member,
        cancel_reason: CANCELLED_BY_STARTER,
        ended_at: expect.any(Date),
        ready_at: null,
      });
      expect(CANCELLED_BY_STARTER).toBe("cancelled by the person who started it");
      expect(await updatedAt(owner, company.orgId, building.runId)).toBeGreaterThanOrEqual(saved);
      expect(await inRun(building.scope, (db) => cancelRun(db, building.runId, "someone_admin", CANCELLED_BY_ADMIN))).toBe(false);
      expect(await runRow(owner, company.orgId, building.runId)).toEqual(row);

      const asked = await saveTestRun(company.orgId, member, LONG);
      await inRun(asked.scope, (db) => startRun(db, asked.runId, LONG, samePlan));
      await inRun(asked.scope, (db) => askConfirmation(db, asked.runId));
      expect(await inRun(asked.scope, (db) => cancelRun(db, asked.runId, "someone_admin", CANCELLED_BY_ADMIN))).toBe(true);
      expect(await runRow(owner, company.orgId, asked.runId)).toMatchObject({
        state: "cancelled",
        cancelled_by: "someone_admin",
        cancel_reason: CANCELLED_BY_ADMIN,
        answer: null,
        ended_at: expect.any(Date),
      });
      expect(CANCELLED_BY_ADMIN).toBe("cancelled by an admin");
      expect(await inRun(asked.scope, (db) => cancelRun(db, crypto.randomUUID(), member, CANCELLED_BY_STARTER))).toBe(false);
    });

    it("changes no run in any other state: waiting, approved, published, refused, expired or failed", async () => {
      for (const state of ["waiting", "approved", "published", "refused", "expired", "failed"] as const) {
        const { runId, scope } = await waitingTestRun(company.orgId, member, 2001);
        if (state === "approved") {
          await owner.query(
            `UPDATE public.sales_reports SET state = 'approved', step = 'approved', approved_by = 'someone_admin', approved_at = now()
              WHERE org_id = $1 AND run_id = $2`,
            [company.orgId, runId],
          );
        } else if (state !== "waiting") {
          await setRunState(owner, company.orgId, runId, state);
        }
        const row = await runRow(owner, company.orgId, runId);
        expect(row?.state).toBe(state);
        expect(await inRun(scope, (db) => cancelRun(db, runId, member, CANCELLED_BY_STARTER)), state).toBe(false);
        expect(await runRow(owner, company.orgId, runId)).toEqual(row);
      }
    });

    it("lets a save and a cancel take turns on the run's row: the first to commit wins, and a cancelled run never has a report", async () => {
      const empty = mergePages(yearPeriod(2001), []);
      // The save first: the cancel then matches no row.
      const first = await saveTestRun(company.orgId, member, 2001);
      const [report, lateCancel] = await takeTurns(
        first.scope,
        (db) => saveReport(db, first.runId, empty),
        (db) => cancelRun(db, first.runId, member, CANCELLED_BY_STARTER),
      );
      expect(report).not.toBeNull();
      expect(lateCancel).toBe(false);
      expect(await runRow(owner, company.orgId, first.runId)).toMatchObject({ state: "waiting", cancel_reason: null });
      expect(await lineCount(owner, company.orgId, first.runId)).toBe(12);

      // The cancel first: the save then finds the run cancelled, and saves nothing.
      const second = await saveTestRun(company.orgId, member, 2001);
      const [cancelled, lateSave] = await takeTurns(
        second.scope,
        (db) => cancelRun(db, second.runId, member, CANCELLED_BY_STARTER),
        (db) => saveReport(db, second.runId, empty),
      );
      expect(cancelled).toBe(true);
      expect(lateSave).toBeNull();
      expect(await runRow(owner, company.orgId, second.runId)).toMatchObject({ state: "cancelled", ready_at: null, orders: null });
      expect(await lineCount(owner, company.orgId, second.runId)).toBe(0);
    });

    it("stops reading pages for a run cancelled meanwhile: the page step writes nothing and gives back the run's state", async () => {
      const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
      await inRun(scope, (db) => startRun(db, runId, PERIOD, samePlan));
      await inRun(scope, (db) => cancelRun(db, runId, member, CANCELLED_BY_STARTER));
      const row = await runRow(owner, company.orgId, runId);
      expect(await inRun(scope, (db) => readPage(db, runId, PERIOD, 0, 1, 3, samePlan))).toEqual({ stopped: "cancelled" });
      expect(await runRow(owner, company.orgId, runId)).toEqual(row);
      // And "start run" finds it ended too.
      expect(await inRun(scope, (db) => startRun(db, runId, PERIOD, samePlan))).toEqual({ stopped: "cancelled" });
    });
  });
});
