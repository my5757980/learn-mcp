import type { Client } from "@modelcontextprotocol/client";
import { introspectWorkflow } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { STEP } from "../src/reports/names";
import { reportInstanceId } from "../src/reports/params";
import { resolveTier } from "../src/tenancy/tier";
import type { Role, TenantContext } from "../src/tenant";
import { startReport } from "../src/tools/start-sales-report";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "./helpers/pg";
import { runRow } from "./helpers/reports";
import type { TestPerson } from "./helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// start_sales_report (specs/step-13-cloudflare-workflows/contracts/mcp-tools.md; research R12), in
// both tiers. Most tests call startReport with a `create` of their own, so no Workflow runs; the one
// that goes through the real Workflow waits for it and disposes it before the file ends.

const opened: Client[] = [];
const owners: pg.Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  for (const owner of owners) await owner.end().catch(() => {});
});

async function runCount(owner: pg.Client, orgId: string): Promise<number> {
  return (await owner.query("SELECT count(*)::int AS n FROM public.sales_reports WHERE org_id = $1", [orgId])).rows[0].n;
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("start_sales_report in $tier (User Story 1)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let member: TestPerson;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    owners.push(owner);
    member = await personIn(company.orgId, "member");
  });

  /** The tenant context of a call by `person`, as the token would give it. */
  async function ctxFor(person: TestPerson, role: Role): Promise<TenantContext> {
    const requestId = crypto.randomUUID();
    return {
      orgId: company.orgId,
      userId: person.identity.userId,
      role,
      tier: await resolveTier(env, { orgId: company.orgId, requestId }),
      requestId,
      clientId: "test-client",
    };
  }

  it("starts a member's report at once, with its run ID, the year and `building`, and saves the run", async () => {
    const ctx = await ctxFor(member, "member");
    const create = vi.fn(async (_options: { id: string; params: unknown }) => {});
    const result = await startReport(ctx, env, 2026, create);

    expect(result.isError ?? false).toBe(false);
    const runId = (result.structuredContent as { run_id: string }).run_id;
    expect(runId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(result.structuredContent).toEqual({ run_id: runId, year: 2026, state: "building" });
    expect(result.content[0]?.text).toBe(
      `Report \`${runId}\` for 2026 started. It is built in the background, usually within a minute or two, then waits ` +
        "for an admin's approval. Ask for its progress with get_report_status.",
    );
    // The run carries the envelope, its ID and the year: no role, no token, nothing else (FR-006).
    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith({
      id: reportInstanceId(company.orgId, runId),
      // Step 14: the run covers the year's January to December.
      params: {
        envelope: { orgId: company.orgId, userId: member.identity.userId, requestId: ctx.requestId },
        runId,
        period: { start: "2026-01", end: "2026-12" },
      },
    });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "building",
      step: "starting",
      created_by: member.identity.userId,
      period_start: "2026-01",
      period_end: "2026-12",
      error: null,
    });
  });

  it("lets an admin start one too", async () => {
    const admin = await personIn(company.orgId, "admin");
    const result = await startReport(await ctxFor(admin, "admin"), env, 2025, async () => {});
    expect(result.structuredContent).toMatchObject({ year: 2025, state: "building" });
  });

  it("takes the current year in UTC when none is given", async () => {
    const result = await startReport(await ctxFor(member, "member"), env, undefined, async () => {});
    expect(result.structuredContent).toMatchObject({ year: new Date().getUTCFullYear() });
  });

  it.each([1999, new Date().getUTCFullYear() + 1])("refuses %i, saving and starting nothing", async (year) => {
    const before = await runCount(owner, company.orgId);
    const create = vi.fn(async () => {});
    const result = await startReport(await ctxFor(member, "member"), env, year, create);
    expect(result).toMatchObject({ isError: true });
    expect(result.content[0]?.text).toBe(`year must be from 2000 to ${new Date().getUTCFullYear()}.`);
    expect(create).not.toHaveBeenCalled();
    expect(await runCount(owner, company.orgId)).toBe(before);
  });

  it("marks the run failed when the Workflow can't be started, and says to try again", async () => {
    const before = await runCount(owner, company.orgId);
    const result = await startReport(await ctxFor(member, "member"), env, 2026, async () => {
      throw new Error("Workflow create failed (test)");
    });
    expect(result.isError).toBe(true);
    const runId = /^Report `([0-9a-f-]{36})`/.exec(result.content[0]?.text ?? "")?.[1] as string;
    expect(result.content[0]?.text).toBe(`Report \`${runId}\` couldn't be started, so it was marked failed. Try again.`);
    expect(await runCount(owner, company.orgId)).toBe(before + 1);
    const saved = await runRow(owner, company.orgId, runId);
    expect(saved).toMatchObject({ state: "failed", error: "The report couldn't be started. Start a new report." });
    expect(saved?.ended_at).toBeInstanceOf(Date);
  });

  it("checks the step 11 limit first: over it, nothing is saved", async () => {
    const person = await personIn(company.orgId, "member");
    const client = await connectClient("modern", { token: person.token });
    opened.push(client);
    for (let index = 0; index < 20; index += 1) expect((await call(client, "clear_draft")).isError).toBe(false);
    const before = await runCount(owner, company.orgId);
    const result = await call(client, "start_sales_report", { year: 2026 });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^Too many changes: you can make 20 changes a minute/);
    expect(await runCount(owner, company.orgId)).toBe(before);
  });

  it("through the tool: answers in under 5 seconds, and the real Workflow builds the report (SC-001)", async () => {
    const client = await connectClient("modern", { token: member.token });
    opened.push(client);
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const begun = Date.now();
    const result = await call(client, "start_sales_report", { year: 2026 });
    expect(Date.now() - begun).toBeLessThan(5_000);
    expect(result.isError, result.text).toBe(false);
    const runId = result.structured?.run_id as string;

    const [instance] = await workflow.get();
    expect(instance).toBeDefined();
    await instance!.waitForStepResult({ name: STEP.save });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting" });
  });
});
