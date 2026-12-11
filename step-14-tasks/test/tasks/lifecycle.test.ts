import type { Client } from "@modelcontextprotocol/client";
import { introspectWorkflow, introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STEP } from "../../src/reports/names";
import { reportInstanceId } from "../../src/reports/params";
import { BUILD_FAILED } from "../../src/reports/store";
import { money } from "../../src/reports/totals";
import { taskHandle } from "../../src/tasks/handle";
import { GENERATE_TOOL, JOB_STOPPED, POLL_INTERVAL_MS, TASKS_EXTENSION, TASKS_REQUIRED, TASK_NOT_FOUND } from "../../src/tasks/names";
import { call, connectClient } from "../helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { expectedReport, runRow, saveTestRun, seedYearOrders, setRunState, waitingTestRun } from "../helpers/reports";
import type { TestPerson } from "../helpers/seed";
import { type TasksClient, tasksClient } from "../helpers/tasks-client";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 14: following a task with tasks/get, from its handle to the report (User Story 2;
// specs/step-14-tasks/contracts/tasks-extension.md "tasks/get"; research R7, R12), in both tiers,
// through the raw tasks client and the local Workflows engine. Every introspector is disposed
// (`await using`), so no instance outlives its test.

/** A calendar year with orders of this file's own, 12 months, so no question is asked. */
const YEAR = 2003;
const PERIOD = { start: "2003-01", end: "2003-12" };

/** The parts of a completed task's result these tests read. */
type Report = {
  content: { type: string; text: string }[];
  structuredContent?: {
    run_id: string;
    task_id: string;
    period: { start: string; end: string; months: number };
    currency: string;
    summary: { orders: number; units: number; revenue: string; months: { month: string; orders: number; units: number; revenue: string }[] };
  };
  isError?: boolean;
};

const opened: Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("tasks/get in $tier (User Story 2)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let member: TestPerson;
  let admin: TestPerson;
  let tasks: TasksClient;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    member = await personIn(company.orgId, "member");
    admin = await personIn(company.orgId, "admin");
    tasks = await tasksClient({ token: member.token });
    await seedYearOrders(owner, company.orgId, YEAR, 40);
  });

  afterAll(async () => {
    await owner.end();
  });

  /** An SDK client for `person`, closed when the file ends. */
  async function sdkClient(person: TestPerson): Promise<Client> {
    const client = await connectClient("modern", { token: person.token });
    opened.push(client);
    return client;
  }

  it("follows a task from its handle to the report, whose totals equal the owner's own sums (SC-003), and keeps it once published", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const started = await tasks.callTool(GENERATE_TOOL, { start_month: PERIOD.start, end_month: PERIOD.end });
    const taskId = started.result?.taskId as string;
    const runId = taskId.slice(company.orgId.length + 1);
    expect(taskId, started.raw).toBe(taskHandle(company.orgId, runId));

    // Right after the handle: still working, or already done.
    const first = await tasks.getTask(taskId);
    expect(first.status, first.raw).toBe(200);
    expect(["working", "completed"]).toContain(first.result?.status);
    expect(first.result).toMatchObject({
      resultType: "complete",
      taskId,
      createdAt: started.result?.createdAt,
      ttlMs: null,
      pollIntervalMs: POLL_INTERVAL_MS,
    });

    const [instance] = await workflow.get();
    expect(instance).toBeDefined();
    await instance!.waitForStepResult({ name: STEP.save });
    const done = await tasks.getTask(taskId);
    expect(done.result).toMatchObject({ taskId, status: "completed", statusMessage: "report saved" });
    expect(Date.parse(done.result?.lastUpdatedAt as string)).toBeGreaterThanOrEqual(Date.parse(done.result?.createdAt as string));

    // The report, summed by the owner straight from the orders.
    const report = done.result?.result as Report;
    const expected = await expectedReport(owner, company.orgId, PERIOD);
    expect(expected.orders).toBeGreaterThan(0);
    expect(report.isError).toBeUndefined();
    expect(report.structuredContent).toMatchObject({
      run_id: runId,
      task_id: taskId,
      period: { start: "2003-01", end: "2003-12", months: 12 },
      summary: { orders: expected.orders, units: expected.units, revenue: money(expected.cents) },
    });
    for (const month of report.structuredContent!.summary.months) {
      const line = expected.lines.find((candidate) => candidate.kind === "month" && candidate.key === month.month);
      expect(month, month.month).toEqual({ month: month.month, orders: line?.orders ?? 0, units: line?.units ?? 0, revenue: money(line?.cents ?? 0) });
    }
    expect(report.content).toHaveLength(1);
    expect(report.content[0]?.text).toMatch(/^Sales report for 2003-01 to 2003-12 \(12 months\): Totals: /);
    expect(report.content[0]?.text.endsWith(" An admin's approval publishes it (approve_report).")).toBe(true);
    // The same report get_report_status gives, in the company's currency.
    const status = await call(await sdkClient(member), "get_report_status", { run_id: runId });
    expect(report.structuredContent?.currency).toBe(status.structured?.currency);
    expect(report.structuredContent?.summary).toEqual(status.structured?.summary);

    // Published by an admin: the task's result doesn't change.
    const approved = await call(await sdkClient(admin), "approve_report", { run_id: runId });
    expect(approved.isError, approved.text).toBe(false);
    await instance!.waitForStepResult({ name: STEP.publish });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "published" });
    const published = await tasks.getTask(taskId);
    expect(published.result).toMatchObject({ status: "completed", statusMessage: "report saved" });
    expect(published.result?.result).toEqual(report);
  });

  it("keeps the same result after a refusal and an expiry (forced), for any member or admin who reads it", async () => {
    const { runId } = await waitingTestRun(company.orgId, member.identity.userId, PERIOD);
    const taskId = taskHandle(company.orgId, runId);
    const waiting = await tasks.getTask(taskId);
    expect(waiting.result, waiting.raw).toMatchObject({ status: "completed" });
    const colleague = await tasksClient({ token: (await personIn(company.orgId, "member")).token });
    const anAdmin = await tasksClient({ token: admin.token });
    for (const reader of [colleague, anAdmin]) expect((await reader.getTask(taskId)).result?.result).toEqual(waiting.result?.result);

    for (const state of ["refused", "expired"] as const) {
      await setRunState(owner, company.orgId, runId, state);
      const later = await tasks.getTask(taskId);
      expect(later.result?.status, state).toBe("completed");
      expect(later.result?.result, state).toEqual(waiting.result?.result);
    }
  });

  it("reads a run that failed with a reason as completed, with the reason as a tool error", async () => {
    const { runId } = await saveTestRun(company.orgId, member.identity.userId, PERIOD);
    await setRunState(owner, company.orgId, runId, "failed");
    const answer = await tasks.getTask(taskHandle(company.orgId, runId));
    expect(answer.result, answer.raw).toMatchObject({
      status: "completed",
      statusMessage: "report failed",
      result: { content: [{ type: "text", text: BUILD_FAILED }], isError: true },
    });
    expect(answer.result?.error).toBeUndefined();
  });

  it("reads a run whose instance was ended by hand while it was building as failed, with -32603", async () => {
    const { runId, run } = await saveTestRun(company.orgId, member.identity.userId, PERIOD);
    const id = reportInstanceId(company.orgId, runId);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    // The first page fails once, and the engine waits 10 seconds before trying it again, so the run is
    // still building when its instance is terminated.
    await instance.modify(async (m) => {
      await m.mockStepError({ name: STEP.page(1) }, new Error("Held for the test"), 1);
    });
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStepResult({ name: STEP.start });
    await (await env.SALES_REPORT.get(id)).terminate();
    await instance.waitForStatus("terminated");
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "building" });

    const answer = await tasks.getTask(id);
    expect(answer.status, answer.raw).toBe(200);
    expect(answer.error, answer.raw).toBeUndefined();
    expect(answer.result).toMatchObject({ taskId: id, status: "failed", statusMessage: JOB_STOPPED, error: { code: -32603, message: JOB_STOPPED } });
    expect(answer.result?.result).toBeUndefined();
  });

  it("reads a run building with no instance at all the same way", async () => {
    const { runId } = await saveTestRun(company.orgId, member.identity.userId, PERIOD);
    const answer = await tasks.getTask(taskHandle(company.orgId, runId));
    expect(answer.result, answer.raw).toMatchObject({ status: "failed", error: { code: -32603, message: JOB_STOPPED } });
  });

  it("reads a run started with start_sales_report as a task, by its handle", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const started = await call(await sdkClient(member), "start_sales_report", { year: YEAR });
    expect(started.isError, started.text).toBe(false);
    const runId = started.structured?.run_id as string;
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.save });

    const answer = await tasks.getTask(taskHandle(company.orgId, runId));
    expect(answer.result, answer.raw).toMatchObject({
      status: "completed",
      result: { structuredContent: { run_id: runId, task_id: taskHandle(company.orgId, runId), period: { start: "2003-01", end: "2003-12", months: 12 } } },
    });
  });

  it("refuses a read without Tasks with -32021, one without Mcp-Name with the SDK's 400, and any other handle as not found", async () => {
    const { runId } = await waitingTestRun(company.orgId, member.identity.userId, PERIOD);
    const taskId = taskHandle(company.orgId, runId);

    const without = await tasksClient({ token: member.token, withoutTasks: true });
    const refused = await without.getTask(taskId);
    expect(refused.status, refused.raw).toBe(400);
    expect(refused.error).toEqual({ code: -32021, message: TASKS_REQUIRED, data: { requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } } } });
    expect(TASKS_REQUIRED).toBe("Missing required client capability: io.modelcontextprotocol/tasks");

    const unnamed = await tasks.getTask(taskId, { name: null });
    expect(unnamed.status, unnamed.raw).toBe(400);
    expect(unnamed.result).toBeUndefined();

    // An unknown run, a malformed handle, a run ID in capitals, and one with a tail: the same answer.
    for (const handle of [taskHandle(company.orgId, crypto.randomUUID()), "nope", `${company.orgId}-${runId.toUpperCase()}`, `${taskId}-1`]) {
      const answer = await tasks.getTask(handle);
      expect(answer.status, handle).toBe(200);
      expect(answer.error, handle).toEqual({ code: -32602, message: TASK_NOT_FOUND });
    }
  });

  it("counts no change against the limit: 21 reads, then 20 changes, all go through", async () => {
    const person = await personIn(company.orgId, "member");
    const { runId } = await waitingTestRun(company.orgId, person.identity.userId, PERIOD);
    const reader = await tasksClient({ token: person.token });
    for (let index = 0; index < 21; index += 1) {
      expect((await reader.getTask(taskHandle(company.orgId, runId))).result?.status, `read ${index + 1}`).toBe("completed");
    }
    const client = await sdkClient(person);
    for (let index = 0; index < 20; index += 1) expect((await call(client, "clear_draft")).isError, `change ${index + 1}`).toBe(false);
  });
});
