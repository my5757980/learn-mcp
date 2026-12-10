import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PAGE_SIZE } from "../../src/reports/names";
import { readPage, saveReport, startRun } from "../../src/reports/store";
import { type PageResult, mergePages } from "../../src/reports/totals";
import { withTenant } from "../../src/tenancy/router";
import { expectedReport, lineCount, runRow, saveTestRun, savedLines, seedYearOrders } from "../helpers/reports";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// The report's SQL (specs/step-13-cloudflare-workflows/research.md R6, data-model.md), in both tiers:
// pages read by order number within the year, summed in cents, and a save that a second call
// doesn't change.

const YEAR = 2025;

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
      const page = await withTenant(scope, env, "write", (db) => readPage(db, runId, YEAR, after, n, 3));
      pages.push(page);
      after = page.lastOrderId;
      if (page.orders < PAGE_SIZE) break;
    }
    return pages;
  }

  it("counts the year's orders and the pages they need, and says so in the run's step", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const started = await withTenant(scope, env, "write", (db) => startRun(db, runId, YEAR));
    expect(started).toEqual({ found: true, orders: 1101, pages: 3 });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "building", step: "counting orders" });
  });

  it("changes nothing when it runs again: the same count, and the run as it was", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const first = await withTenant(scope, env, "write", (db) => startRun(db, runId, YEAR));
    const row = await runRow(owner, company.orgId, runId);
    // A second "start run" (the step run again) gives back the same and leaves the run as it was.
    const again = await withTenant(scope, env, "write", (db) => startRun(db, runId, YEAR));
    expect(again).toEqual(first);
    expect(await runRow(owner, company.orgId, runId)).toEqual(row);
  });

  it("finds no run that isn't this company's, or isn't building", async () => {
    const { scope } = await saveTestRun(company.orgId, member, YEAR);
    expect(await withTenant(scope, env, "write", (db) => startRun(db, crypto.randomUUID(), YEAR))).toEqual({ found: false });
  });

  it("reads 500 orders a page by order number, within the year only, and sums them as Postgres does", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const pages = await readAll(runId, scope);
    expect(pages.map((page) => page.orders)).toEqual([500, 500, 101]);
    expect(pages[0]?.lastOrderId).toBe(1499);
    // 1 January and 31 December are in; the days either side of the year are not.
    const report = mergePages(YEAR, pages);
    const expected = await expectedReport(owner, company.orgId, YEAR);
    expect(report).toMatchObject({ orders: expected.orders, units: expected.units, cents: expected.cents });
    expect(expected.orders).toBe(1101);
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ step: "reading orders, page 3 of 3" });
  });

  it("counts an order added between two pages at most once", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const first = await withTenant(scope, env, "write", (db) => readPage(db, runId, YEAR, 0, 1, 3));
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
        const page = await withTenant(scope, env, "write", (db) => readPage(db, runId, YEAR, after, n, 3));
        rest.push(page);
        after = page.lastOrderId;
        if (page.orders < PAGE_SIZE) break;
      }
      const report = mergePages(YEAR, [first, ...rest]);
      expect(report.orders).toBe(1102);
      expect(report).toMatchObject(await expectedReport(owner, company.orgId, YEAR).then(({ orders, units, cents }) => ({ orders, units, cents })));
    } finally {
      await owner.query("DELETE FROM public.order_items WHERE org_id = $1 AND order_id = 9000", [company.orgId]);
      await owner.query("DELETE FROM public.orders WHERE org_id = $1 AND order_id = 9000", [company.orgId]);
    }
  });

  it("saves the report once: lines for every month and for what sold, the totals, and a 7-day window", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, member, YEAR);
    const report = mergePages(YEAR, await readAll(runId, scope));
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
    const page = await withTenant(scope, env, "write", (db) => readPage(db, runId, 2001, 0, 1, 1));
    expect(page).toEqual({ lastOrderId: 0, orders: 0, sums: [] });
    await withTenant(scope, env, "write", (db) => saveReport(db, runId, mergePages(2001, [page])));
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", orders: 0, units: 0, revenue_cents: "0" });
    expect(await lineCount(owner, company.orgId, runId)).toBe(12);
  });
});
