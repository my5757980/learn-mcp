import { CLIENT_CAPABILITIES_META_KEY } from "@modelcontextprotocol/client";
import { introspectWorkflow } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { STEP } from "../../src/reports/names";
import { reportInstanceId } from "../../src/reports/params";
import { currentMonth } from "../../src/reports/period";
import { GENERATE_TOOL, NEEDS_TASKS, POLL_INTERVAL_MS, TASKS_EXTENSION } from "../../src/tasks/names";
import { resolveTier } from "../../src/tenancy/tier";
import type { Role, TenantContext } from "../../src/tenant";
import { generateReport } from "../../src/tools/generate-sales-report";
import { call, connectClient } from "../helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { runRow } from "../helpers/reports";
import type { TestPerson } from "../helpers/seed";
import { tasksClient } from "../helpers/tasks-client";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 14: generate_sales_report (specs/step-14-tasks/contracts/tasks-extension.md, "Order of work"
// steps 1, 2, 3, 5 and 6; User Story 1), in both tiers. Most tests call generateReport with a
// `create` of their own, so no Workflow runs; the one that goes through the real Workflow waits for
// it and disposes it before the file ends. Task calls go through the raw tasks client, because the
// SDK client refuses a task handle (research R14).

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** A request envelope that declares Tasks, as a client that follows tasks sends it. */
const WITH_TASKS = { [CLIENT_CAPABILITIES_META_KEY]: { extensions: { [TASKS_EXTENSION]: {} } } };

const opened: { close(): Promise<void> }[] = [];
const owners: pg.Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  for (const owner of owners) await owner.end().catch(() => {});
});

async function runCount(owner: pg.Client, orgId: string): Promise<number> {
  return (await owner.query("SELECT count(*)::int AS n FROM public.sales_reports WHERE org_id = $1", [orgId])).rows[0].n;
}

/** A run's saved times and request, which runRow leaves out. */
async function savedRun(owner: pg.Client, orgId: string, runId: string) {
  const { rows } = await owner.query("SELECT created_at, updated_at, request_id FROM public.sales_reports WHERE org_id = $1 AND run_id = $2", [
    orgId,
    runId,
  ]);
  return rows[0] as { created_at: Date; updated_at: Date; request_id: string } | undefined;
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("generate_sales_report in $tier (User Story 1)", ({ make, connect }) => {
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

  /** The run ID inside a task handle, after checking that the handle names this company. */
  function runIdOf(taskId: unknown): string {
    const prefix = `${company.orgId}-`;
    expect(typeof taskId === "string" && taskId.startsWith(prefix), String(taskId)).toBe(true);
    const runId = (taskId as string).slice(prefix.length);
    expect(runId).toMatch(RUN_ID);
    return runId;
  }

  it("through the tasks client: answers in under 5 seconds with the task handle, and the real Workflow builds the report (SC-001)", async () => {
    const client = await tasksClient({ token: member.token });
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const begun = Date.now();
    const answer = await client.callTool(GENERATE_TOOL, { start_month: "2025-01", end_month: "2025-12" });
    expect(Date.now() - begun).toBeLessThan(5_000);
    expect(answer.status, answer.raw).toBe(200);
    expect(answer.error, answer.raw).toBeUndefined();

    // The flat CreateTaskResult: the extension's fields, and the `content: []` the SDK adds.
    const { _meta, ...handle } = answer.result ?? {};
    const runId = runIdOf(handle.taskId);
    expect(handle).toEqual({
      resultType: "task",
      taskId: `${company.orgId}-${runId}`,
      status: "working",
      statusMessage: "starting",
      createdAt: expect.stringMatching(ISO_TIME),
      lastUpdatedAt: expect.stringMatching(ISO_TIME),
      ttlMs: null,
      pollIntervalMs: POLL_INTERVAL_MS,
      content: [],
    });
    // The handle comes only once the run and its instance exist (contract, step 6), with the saved
    // run's own times.
    const saved = await savedRun(owner, company.orgId, runId);
    expect(handle.createdAt).toBe(saved?.created_at.toISOString());
    expect(handle.lastUpdatedAt).toBe(handle.createdAt);
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      created_by: member.identity.userId,
      period_start: "2025-01",
      period_end: "2025-12",
    });
    const instance = await env.SALES_REPORT.get(reportInstanceId(company.orgId, runId));
    expect(instance.id).toBe(reportInstanceId(company.orgId, runId));

    const [introspected] = await workflow.get();
    expect(introspected).toBeDefined();
    await introspected!.waitForStepResult({ name: STEP.save });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting" });
  });

  it("saves the run `building` with the period and the envelope, then creates its instance with them", async () => {
    const ctx = await ctxFor(member, "member");
    const create = vi.fn(async (_options: { id: string; params: unknown }) => {});
    const result = await generateReport(ctx, env, { startMonth: "2025-07", endMonth: "2026-06" }, WITH_TASKS, create);

    expect(result).toMatchObject({ resultType: "task", status: "working", statusMessage: "starting" });
    const runId = runIdOf((result as { taskId?: unknown }).taskId);
    // The run carries the envelope, its ID and the period: no role, no token, nothing else (FR-006).
    expect(create).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledWith({
      id: reportInstanceId(company.orgId, runId),
      params: {
        envelope: { orgId: company.orgId, userId: member.identity.userId, requestId: ctx.requestId },
        runId,
        period: { start: "2025-07", end: "2026-06" },
      },
    });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "building",
      step: "starting",
      created_by: member.identity.userId,
      period_start: "2025-07",
      period_end: "2026-06",
      error: null,
      answer: null,
      cancelled_by: null,
    });
    const saved = await savedRun(owner, company.orgId, runId);
    expect(saved?.request_id).toBe(ctx.requestId);
    expect(result).toMatchObject({ createdAt: saved?.created_at.toISOString(), lastUpdatedAt: saved?.updated_at.toISOString() });
  });

  it("lets an admin start one too", async () => {
    const admin = await personIn(company.orgId, "admin");
    const result = await generateReport(await ctxFor(admin, "admin"), env, { startMonth: "2025-01", endMonth: "2025-03" }, WITH_TASKS, async () => {});
    expect(result).toMatchObject({ resultType: "task", status: "working" });
  });

  it("covers January to this month (UTC) when no period is given", async () => {
    const current = currentMonth();
    const create = vi.fn(async (_options: { id: string; params: unknown }) => {});
    await generateReport(await ctxFor(member, "member"), env, {}, WITH_TASKS, create);
    expect(create.mock.calls[0]?.[0].params).toMatchObject({ period: { start: `${current.slice(0, 4)}-01`, end: current } });
  });

  describe("refuses a period it can't build, naming the allowed periods, and saves and starts nothing", () => {
    const current = currentMonth();
    const endRule = `end_month must be from 2000-01 to ${current}, not before start_month, and the period at most 24 months.`;
    const startRule = `start_month must be a month (YYYY-MM) from 2000-01 to ${current}, no later than end_month, and the period at most 24 months.`;
    const nextYear = `${Number(current.slice(0, 4)) + 1}-01`;

    it.each([
      { label: "a start before 2000", startMonth: "1999-12", endMonth: "2000-06", text: startRule },
      { label: "a start after this month", startMonth: nextYear, endMonth: undefined, text: startRule },
      { label: "an end after this month", startMonth: "2025-01", endMonth: nextYear, text: endRule },
      { label: "an end before the start", startMonth: "2025-06", endMonth: "2025-05", text: `end_month 2025-05 is before start_month 2025-06: ${endRule}` },
      { label: "25 months", startMonth: "2023-01", endMonth: "2025-01", text: `2023-01 to 2025-01 is 25 months: ${endRule}` },
    ])("$label", async ({ startMonth, endMonth, text }) => {
      const before = await runCount(owner, company.orgId);
      const create = vi.fn(async () => {});
      const result = await generateReport(await ctxFor(member, "member"), env, { startMonth, endMonth }, WITH_TASKS, create);
      expect(result).toEqual({ isError: true, content: [{ type: "text", text }] });
      expect(create).not.toHaveBeenCalled();
      expect(await runCount(owner, company.orgId)).toBe(before);
    });
  });

  it("refuses a month that isn't YYYY-MM at the input check, through the tasks client", async () => {
    const before = await runCount(owner, company.orgId);
    const client = await tasksClient({ token: member.token });
    const answer = await client.callTool(GENERATE_TOOL, { start_month: "2026-13" });
    expect(answer.result?.isError, answer.raw).toBe(true);
    expect(JSON.stringify(answer.result?.content)).toContain("start_month must be a month as YYYY-MM");
    expect(answer.result?.resultType ?? "complete").toBe("complete");
    expect(await runCount(owner, company.orgId)).toBe(before);
  });

  it("counts as one of the person's 20 changes a minute", async () => {
    const person = await personIn(company.orgId, "member");
    const result = await generateReport(await ctxFor(person, "member"), env, { startMonth: "2025-01", endMonth: "2025-02" }, WITH_TASKS, async () => {});
    expect(result).toMatchObject({ resultType: "task" });
    const client = await connectClient("modern", { token: person.token });
    opened.push(client);
    // The report took one change, so 19 are left.
    for (let index = 0; index < 19; index += 1) expect((await call(client, "clear_draft")).isError, `change ${index + 2}`).toBe(false);
    expect((await call(client, "clear_draft")).text).toMatch(/^Too many changes: /);
  });

  it("checks the step 11 limit before the period: over it, nothing is saved", async () => {
    const person = await personIn(company.orgId, "member");
    const client = await connectClient("modern", { token: person.token });
    opened.push(client);
    for (let index = 0; index < 20; index += 1) expect((await call(client, "clear_draft")).isError).toBe(false);
    const before = await runCount(owner, company.orgId);
    const tasks = await tasksClient({ token: person.token });
    // An end before the start: the limit still answers first.
    const answer = await tasks.callTool(GENERATE_TOOL, { start_month: "2025-06", end_month: "2025-05" });
    expect(answer.result?.isError, answer.raw).toBe(true);
    expect(JSON.stringify(answer.result?.content)).toMatch(/Too many changes: you can make 20 changes a minute/);
    expect(await runCount(owner, company.orgId)).toBe(before);
  });

  it("marks the run failed when its instance can't be created, and says to try again", async () => {
    const before = await runCount(owner, company.orgId);
    const result = await generateReport(await ctxFor(member, "member"), env, { startMonth: "2025-01", endMonth: "2025-12" }, WITH_TASKS, async () => {
      throw new Error("Workflow create failed (test)");
    });
    expect(result).toMatchObject({ isError: true });
    const text = (result as { content: { text: string }[] }).content[0]?.text ?? "";
    const runId = /^Report `([0-9a-f-]{36})`/.exec(text)?.[1] as string;
    expect(text).toBe(`Report \`${runId}\` couldn't be started, so it was marked failed. Try again.`);
    expect(result).not.toHaveProperty("resultType");
    expect(await runCount(owner, company.orgId)).toBe(before + 1);
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "failed",
      error: "The report couldn't be started. Start a new report.",
    });
  });

  it("answers a request that didn't declare Tasks with the fallback tools' names, and saves and starts nothing", async () => {
    const before = await runCount(owner, company.orgId);
    const create = vi.fn(async () => {});
    for (const envelope of [undefined, {}, { [CLIENT_CAPABILITIES_META_KEY]: { extensions: {} } }]) {
      const result = await generateReport(await ctxFor(member, "member"), env, { startMonth: "2025-01" }, envelope, create);
      expect(result).toEqual({ isError: true, content: [{ type: "text", text: NEEDS_TASKS }] });
    }
    expect(NEEDS_TASKS).toBe(
      "generate_sales_report runs as an MCP task, and this client didn't say it supports Tasks. Use start_sales_report, then get_report_status.",
    );
    expect(create).not.toHaveBeenCalled();
    expect(await runCount(owner, company.orgId)).toBe(before);
  });

  it("gives a 2025-era client the same words as a tool result, and saves nothing", async () => {
    const before = await runCount(owner, company.orgId);
    const client = await connectClient("legacy", { token: member.token });
    opened.push(client);
    const result = await call(client, GENERATE_TOOL, { start_month: "2025-01", end_month: "2025-12" });
    expect(result).toEqual({ isError: true, text: NEEDS_TASKS, structured: undefined });
    expect(await runCount(owner, company.orgId)).toBe(before);
  });
});
