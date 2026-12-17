import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { yearPeriod } from "../src/reports/period";
import { ASKING_STEP, CANCELLED_BY_STARTER, askConfirmation, cancelRun, readPage, saveReport, startRun } from "../src/reports/store";
import { type Sum, mergePages } from "../src/reports/totals";
import { withTenant } from "../src/tenancy/router";
import { resolveTier } from "../src/tenancy/tier";
import type { Role, TenantContext } from "../src/tenant";
import { taskHandle } from "../src/tasks/handle";
import { NO_RUNS, RUN_LOST, RUN_NOT_FOUND, type ReportInstances, count, reportStatus, when } from "../src/tools/get-report-status";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "./helpers/pg";
import { samePlan } from "./helpers/plans";
import { saveTestRun, waitingTestRun } from "./helpers/reports";
import type { TestPerson } from "./helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// get_report_status (specs/step-13-cloudflare-workflows/contracts/mcp-tools.md; research R10), in both
// tiers. Most tests call reportStatus with stand-ins for the Workflow binding, so a run's instance can
// be running, errored or gone without starting one; one test goes through a real MCP client.
//
// Step 14 (specs/step-14-tasks/contracts/report-tools.md): a run covers a period of whole months and
// may be started as a task, so the status also gives the run's task handle, its period, its progress
// while building, the answer window while it waits for its starter's answer, and the reason it was
// cancelled; the instance is asked for a run waiting for the answer too.

const YEAR = 2025;

/** Stand-ins for SALES_REPORT: only get(id).status() is used, and only for building or approved runs. */
const instanceIs = (status: InstanceStatus): ReportInstances => ({ get: async () => ({ status: async () => status }) });
const running = instanceIs({ status: "running" });
const errored = instanceIs({ status: "errored", error: { name: "Error", message: "The sales database isn't reachable right now." } });
const gone: ReportInstances = {
  get: async () => {
    throw new Error("instance.not_found");
  },
};

/** 13 orders in March: 7 products and 7 customers, so the summary has more than its top 5 of each. */
function bigReport(year: number) {
  const sums: Sum[] = [
    { kind: "month", key: `${year}-03`, label: `${year}-03`, orders: 13, units: 56, cents: 2_800_000 },
    ...Array.from({ length: 7 }, (_, i): Sum => ({ kind: "product", key: `P-${i + 1}`, label: `Product ${i + 1}`, orders: 2, units: 5 + i, cents: (7 - i) * 100_000 })),
    ...Array.from({ length: 7 }, (_, i): Sum => ({ kind: "customer", key: String(i + 1), label: `Customer ${i + 1}`, orders: 2, units: 8, cents: (7 - i) * 100_000 })),
  ];
  return mergePages(yearPeriod(year), [{ lastOrderId: 13, orders: 13, sums }]);
}

const opened: Client[] = [];
const owners: pg.Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  for (const owner of owners) await owner.end().catch(() => {});
});

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("get_report_status in $tier (User Story 2)", ({ make, connect }) => {
  let company: NewCompany;
  let starter: TestPerson;
  let colleague: TestPerson;

  beforeAll(async () => {
    company = await make();
    owners.push(await connect());
    starter = await personIn(company.orgId, "member");
    colleague = await personIn(company.orgId, "member");
  });

  /** The tenant context of a call by `person`, as the token would give it. */
  async function ctxFor(person: TestPerson, role: Role = "member", orgId = company.orgId): Promise<TenantContext> {
    const requestId = crypto.randomUUID();
    return { orgId, userId: person.identity.userId, role, tier: await resolveTier(env, { orgId, requestId }), requestId, clientId: "test-client" };
  }

  /** A saved report, waiting for approval, started by the starter. */
  async function waitingRun() {
    const { runId, scope } = await saveTestRun(company.orgId, starter.identity.userId, YEAR);
    const saved = await withTenant(scope, env, "write", (db) => saveReport(db, runId, bigReport(YEAR)));
    return { runId, approveBy: saved?.approveBy as string };
  }

  it("shows a building run with its step, and asks its instance how it is going", async () => {
    const { runId } = await saveTestRun(company.orgId, starter.identity.userId, YEAR);
    const result = await reportStatus(await ctxFor(starter), env, runId, running);
    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent).toMatchObject({
      run_id: runId,
      year: YEAR,
      state: "building",
      step: "starting",
      started_by_you: true,
      approve_by: null,
      error: null,
      refusal_reason: null,
      approved_at: null,
      published_at: null,
    });
    expect(result.structuredContent).not.toHaveProperty("summary");
    expect((result.structuredContent as { started_at: string }).started_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/);
    expect(result.content[0]?.text).toBe(`Report \`${runId}\` for ${YEAR} is being built: starting.`);
  });

  it("shows a waiting run with its deadline, the note that an admin must approve it, and the summary", async () => {
    const { runId, approveBy } = await waitingRun();
    const result = await reportStatus(await ctxFor(starter), env, runId, gone);
    // A waiting run is in its final place in the records: its instance isn't asked, so even a lost one doesn't matter.
    expect(result.structuredContent).toMatchObject({ run_id: runId, state: "waiting", step: "waiting for an admin's approval", approve_by: approveBy });
    // The amounts are in the company's currency, as every tool that shows amounts says (step 07, FR-026).
    expect((result.structuredContent as { currency: string }).currency).toMatch(/^(PKR|USD|EUR|GBP|AED|SAR)$/);
    const text = result.content[0]?.text ?? "";
    expect(text).toContain(`Report \`${runId}\` for ${YEAR} is ready. An admin of this company has to approve it with approve_report, by `);

    const summary = (result.structuredContent as { summary: Record<string, unknown> }).summary;
    expect(summary).toMatchObject({ orders: 13, units: 56, revenue: "28000.00" });
    const months = summary.months as { month: string }[];
    expect(months).toHaveLength(12);
    expect(months[0]).toEqual({ month: `${YEAR}-01`, orders: 0, units: 0, revenue: "0.00" });
    expect(months[2]).toEqual({ month: `${YEAR}-03`, orders: 13, units: 56, revenue: "28000.00" });
    expect(summary.top_products).toHaveLength(5);
    expect((summary.top_products as unknown[])[0]).toEqual({ product_code: "P-1", name: "Product 1", units: 5, revenue: "7000.00" });
    expect(summary.top_customers).toHaveLength(5);
    expect((summary.top_customers as unknown[])[0]).toEqual({ customer_id: 1, name: "Customer 1", orders: 2, revenue: "7000.00" });
    // The text gives the totals, the best month, and the top 3 products and customers.
    expect(text).toMatch(/13 orders, 56 units, revenue 28,000\.00 (PKR|USD|EUR|GBP|AED|SAR)/);
    expect(text).toContain(`best month March ${YEAR}`);
    expect(text).toContain('top products: "Product 1", "Product 2", "Product 3"');
    expect(text).toContain('top customers: "Customer 1", "Customer 2", "Customer 3"');
  });

  it("shows a colleague's run too, without saying who started it", async () => {
    const { runId } = await waitingRun();
    const result = await reportStatus(await ctxFor(colleague), env, runId, gone);
    expect(result.structuredContent).toMatchObject({ run_id: runId, started_by_you: false });
    expect(JSON.stringify(result)).not.toContain(starter.identity.userId);
  });

  it("shows the company's latest run when no run ID is given", async () => {
    await waitingRun();
    const { runId: latest } = await saveTestRun(company.orgId, colleague.identity.userId, 2024);
    const result = await reportStatus(await ctxFor(starter), env, undefined, running);
    expect(result.structuredContent).toMatchObject({ run_id: latest, year: 2024, started_by_you: false });
  });

  it("shows a building run whose instance errored as failed, with the instance's error, and writes nothing", async () => {
    const { runId } = await saveTestRun(company.orgId, starter.identity.userId, YEAR);
    const result = await reportStatus(await ctxFor(starter), env, runId, errored);
    expect(result.structuredContent).toMatchObject({ state: "failed", error: "The report's job stopped: The sales database isn't reachable right now. Start a new report." });
    // Status only reads: the run is still building in the records.
    const again = await reportStatus(await ctxFor(starter), env, runId, running);
    expect(again.structuredContent).toMatchObject({ state: "building" });
  });

  it("shows a building run whose instance is gone as failed: the run was lost", async () => {
    const { runId } = await saveTestRun(company.orgId, starter.identity.userId, YEAR);
    const result = await reportStatus(await ctxFor(starter), env, runId, gone);
    expect(result.structuredContent).toMatchObject({ state: "failed", error: RUN_LOST });
  });

  it("gives the same not-found answer for another company's run and an unknown ID", async () => {
    const other = await make();
    const theirs = await saveTestRun(other.orgId, (await personIn(other.orgId, "member")).identity.userId, YEAR);
    for (const runId of [theirs.runId, crypto.randomUUID()]) {
      const result = await reportStatus(await ctxFor(starter), env, runId, running);
      expect(result, runId).toEqual({ isError: true, content: [{ type: "text", text: RUN_NOT_FOUND }] });
    }
  });

  it("says so when the company has no runs yet", async () => {
    const empty = await make();
    const person = await personIn(empty.orgId, "member");
    const result = await reportStatus(await ctxFor(person, "member", empty.orgId), env, undefined, running);
    expect(result).toEqual({ isError: true, content: [{ type: "text", text: NO_RUNS }] });
  });

  it("answers through the tool with structured content that matches its output schema", async () => {
    const { runId } = await waitingRun();
    const client = await connectClient("modern", { token: starter.token });
    opened.push(client);
    const result = await call(client, "get_report_status", { run_id: runId });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({ run_id: runId, state: "waiting", started_by_you: true });
  });

  /** Step 14: a period that isn't a calendar year, and one of more than 12 months, which asks first. */
  const SIX_MONTHS = { start: "2025-01", end: "2025-06" };
  const LONG = { start: "2025-01", end: "2026-06" };

  it("gives any run's task handle and period, and its progress while building (step 14)", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, starter.identity.userId, SIX_MONTHS);
    const before = await reportStatus(await ctxFor(starter), env, runId, running);
    expect(before.structuredContent).toMatchObject({
      run_id: runId,
      task_id: taskHandle(company.orgId, runId),
      year: null,
      period: { start: "2025-01", end: "2025-06", months: 6 },
      state: "building",
      step: "starting",
      // start run hasn't counted the orders yet, so the pages it needs aren't known.
      progress: { pages_read: 0, pages_total: null },
      answer_by: null,
      cancel_reason: null,
    });
    expect(before.content[0]?.text).toBe(`Report \`${runId}\` for 2025-01 to 2025-06 is being built: starting.`);

    const started = await withTenant(scope, env, "write", (db) => startRun(db, runId, SIX_MONTHS, samePlan));
    if (!("pages" in started)) throw new Error(`start run: ${JSON.stringify(started)}`);
    await withTenant(scope, env, "write", (db) => readPage(db, runId, SIX_MONTHS, 0, 1, started.pages, samePlan));
    const reading = await reportStatus(await ctxFor(starter), env, runId, running);
    expect(reading.structuredContent).toMatchObject({
      state: "building",
      step: `reading orders, page 1 of ${started.pages}`,
      progress: { pages_read: 1, pages_total: started.pages },
    });
  });

  it("shows a run waiting for its starter's answer with its window and the question's words, and asks its instance (step 14)", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, starter.identity.userId, LONG);
    const started = await withTenant(scope, env, "write", (db) => startRun(db, runId, LONG, samePlan));
    if (!("orders" in started)) throw new Error(`start run: ${JSON.stringify(started)}`);
    const asked = await withTenant(scope, env, "write", (db) => askConfirmation(db, runId));
    const answerBy = asked?.answerBy as string;
    expect(answerBy).toMatch(/Z$/);

    const result = await reportStatus(await ctxFor(colleague), env, runId, running);
    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent).toMatchObject({
      run_id: runId,
      task_id: taskHandle(company.orgId, runId),
      year: null,
      period: { start: "2025-01", end: "2026-06", months: 18 },
      state: "awaiting_confirmation",
      step: ASKING_STEP,
      started_by_you: false,
      progress: null,
      answer_by: answerBy,
      cancel_reason: null,
      approve_by: null,
      error: null,
    });
    expect(result.structuredContent).not.toHaveProperty("summary");
    expect(result.content[0]?.text).toBe(
      `Report \`${runId}\` for 2025-01 to 2026-06 is waiting for the answer of the person who started it, until ${when(new Date(answerBy))}. ` +
        `It covers 18 months and reads ${count(started.orders, "order")}.`,
    );

    // Its instance is asked as well: one gone while the run waits for the answer reads as failed, and
    // nothing is written.
    const lost = await reportStatus(await ctxFor(starter), env, runId, gone);
    expect(lost.structuredContent).toMatchObject({ state: "failed", step: "failed", error: RUN_LOST, progress: null, answer_by: null });
    const stopped = await reportStatus(await ctxFor(starter), env, runId, errored);
    expect(stopped.structuredContent).toMatchObject({ state: "failed", error: "The report's job stopped: The sales database isn't reachable right now. Start a new report." });
    expect((await reportStatus(await ctxFor(starter), env, runId, running)).structuredContent).toMatchObject({ state: "awaiting_confirmation" });
  });

  it("shows a cancelled run with its reason, and doesn't ask its instance (step 14)", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, starter.identity.userId, LONG);
    expect(await withTenant(scope, env, "write", (db) => cancelRun(db, runId, starter.identity.userId, CANCELLED_BY_STARTER))).toBe(true);
    const result = await reportStatus(await ctxFor(starter), env, runId, gone);
    expect(result.structuredContent).toMatchObject({
      run_id: runId,
      task_id: taskHandle(company.orgId, runId),
      period: { start: "2025-01", end: "2026-06", months: 18 },
      state: "cancelled",
      step: "cancelled",
      progress: null,
      answer_by: null,
      cancel_reason: CANCELLED_BY_STARTER,
      error: null,
    });
    expect(result.content[0]?.text).toBe(
      `Report \`${runId}\` for 2025-01 to 2026-06 was cancelled: ${CANCELLED_BY_STARTER}. Start a new report to try again.`,
    );
  });

  it("gives a period's summary month by month, and keeps a calendar year's words (step 14)", async () => {
    const period = await waitingTestRun(company.orgId, starter.identity.userId, SIX_MONTHS);
    const result = await reportStatus(await ctxFor(starter), env, period.runId, gone);
    expect(result.structuredContent).toMatchObject({ year: null, period: { start: "2025-01", end: "2025-06", months: 6 }, state: "waiting", progress: null });
    const months = (result.structuredContent as { summary: { months: { month: string }[] } }).summary.months;
    expect(months.map((month) => month.month)).toEqual(["2025-01", "2025-02", "2025-03", "2025-04", "2025-05", "2025-06"]);
    expect(result.content[0]?.text).toContain(`Report \`${period.runId}\` for 2025-01 to 2025-06 is ready.`);
    expect(result.content[0]?.text).toContain("no orders in that period.");

    const year = await waitingTestRun(company.orgId, starter.identity.userId, YEAR);
    const yearly = await reportStatus(await ctxFor(starter), env, year.runId, gone);
    expect(yearly.structuredContent).toMatchObject({
      task_id: taskHandle(company.orgId, year.runId),
      year: YEAR,
      period: { start: `${YEAR}-01`, end: `${YEAR}-12`, months: 12 },
    });
    expect(yearly.content[0]?.text).toContain(`Report \`${year.runId}\` for ${YEAR} is ready.`);
    expect(yearly.content[0]?.text).toContain("no orders in that year.");
  });

  it("answers for a cancelled run through the tool, with the new fields in its output schema (step 14)", async () => {
    const { runId, scope } = await saveTestRun(company.orgId, starter.identity.userId, SIX_MONTHS);
    await withTenant(scope, env, "write", (db) => cancelRun(db, runId, starter.identity.userId, CANCELLED_BY_STARTER));
    const client = await connectClient("modern", { token: starter.token });
    opened.push(client);
    const result = await call(client, "get_report_status", { run_id: runId });
    expect(result.isError, result.text).toBe(false);
    expect(result.structured).toMatchObject({
      run_id: runId,
      task_id: taskHandle(company.orgId, runId),
      year: null,
      period: { start: "2025-01", end: "2025-06", months: 6 },
      state: "cancelled",
      progress: null,
      answer_by: null,
      cancel_reason: CANCELLED_BY_STARTER,
    });
  });
});
