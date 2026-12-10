import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveReport } from "../src/reports/store";
import { type Sum, mergePages } from "../src/reports/totals";
import { withTenant } from "../src/tenancy/router";
import { resolveTier } from "../src/tenancy/tier";
import type { Role, TenantContext } from "../src/tenant";
import { NO_RUNS, RUN_LOST, RUN_NOT_FOUND, type ReportInstances, reportStatus } from "../src/tools/get-report-status";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "./helpers/pg";
import { saveTestRun } from "./helpers/reports";
import type { TestPerson } from "./helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// get_report_status (specs/step-13-cloudflare-workflows/contracts/mcp-tools.md; research R10), in both
// tiers. Most tests call reportStatus with stand-ins for the Workflow binding, so a run's instance can
// be running, errored or gone without starting one; one test goes through a real MCP client.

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
  return mergePages(year, [{ lastOrderId: 13, orders: 13, sums }]);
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
});
