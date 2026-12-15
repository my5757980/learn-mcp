import type { Client } from "@modelcontextprotocol/client";
import { introspectWorkflow } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { STEP } from "../../src/reports/names";
import { CANCELLED_BY_ADMIN, CANCELLED_BY_STARTER } from "../../src/reports/store";
import { taskHandle } from "../../src/tasks/handle";
import { CANNOT_CANCEL, GENERATE_TOOL, TASKS_EXTENSION, TASKS_REQUIRED, TASK_NOT_FOUND } from "../../src/tasks/names";
import { call, connectClient } from "../helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { lineCount, runRow, saveTestRun, seedYearOrders, setRunState, waitingTestRun } from "../helpers/reports";
import type { TestPerson } from "../helpers/seed";
import { type RpcAnswer, type TasksClient, tasksClient } from "../helpers/tasks-client";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 14: cancelling a task stops its job (User Story 5; specs/step-14-tasks/contracts/
// tasks-extension.md "tasks/cancel"; research R11; SC-005), in both tiers, through the raw tasks
// client and the local Workflows engine. The run is cancelled in Neon first, then its instance is
// terminated. A held page step (one mocked failure, then the engine's 10-second wait) keeps a task
// working long enough to cancel it. Every introspector is disposed (`await using`), so no instance
// outlives its test.

/** 12 months with orders of this file's own. */
const TWELVE = { start: "2008-01", end: "2008-12" };
/** 18 months: the task asks first. */
const LONG = { start: "2008-01", end: "2009-06" };

/** A cancel made in the records only, as if the terminate after it never happened. */
const CANCEL_BY_HAND = `
  UPDATE public.sales_reports SET state = 'cancelled', step = 'cancelled', cancel_reason = 'cancelled by an admin',
      cancelled_by = 'someone_admin', ended_at = now(), updated_at = now()
    WHERE org_id = $1 AND run_id = $2`;

/** The empty acknowledgement: nothing but the SDK's result type, and its own _meta. */
function expectAcknowledged(answer: RpcAnswer): void {
  expect(answer.status, answer.raw).toBe(200);
  expect(answer.error, answer.raw).toBeUndefined();
  const { _meta: _ignored, ...rest } = answer.result ?? {};
  expect(rest, answer.raw).toEqual({ resultType: "complete" });
}

const opened: Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("cancelling a task in $tier (User Story 5)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let starter: TestPerson;
  let tasks: TasksClient;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    starter = await personIn(company.orgId, "member");
    tasks = await tasksClient({ token: starter.token });
    await seedYearOrders(owner, company.orgId, 2008, 30);
  });

  afterAll(async () => {
    await owner.end();
  });

  /** Starts a report task for `period` as the starter, and gives its handle and run. */
  async function start(period: { start: string; end: string }) {
    const started = await tasks.callTool(GENERATE_TOOL, { start_month: period.start, end_month: period.end });
    const taskId = started.result?.taskId;
    expect(typeof taskId, started.raw).toBe("string");
    return { taskId: taskId as string, runId: (taskId as string).slice(company.orgId.length + 1) };
  }

  it("lets the starter cancel a working task: acknowledged, cancelled, the instance terminated within 10 seconds, no report (SC-005)", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    await workflow.modifyAll(async (m) => {
      await m.mockStepError({ name: STEP.page(1) }, new Error("Held for the test"), 1);
    });
    const { taskId, runId } = await start(TWELVE);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.start });
    expect((await tasks.getTask(taskId)).result?.status).toBe("working");

    const sent = Date.now();
    expectAcknowledged(await tasks.cancelTask(taskId));
    await instance!.waitForStatus("terminated");
    expect(Date.now() - sent).toBeLessThan(10_000);

    const read = await tasks.getTask(taskId);
    expect(read.result, read.raw).toMatchObject({ status: "cancelled", statusMessage: CANCELLED_BY_STARTER });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "cancelled",
      cancelled_by: starter.identity.userId,
      cancel_reason: CANCELLED_BY_STARTER,
      ready_at: null,
      orders: null,
    });
    expect(await lineCount(owner, company.orgId, runId)).toBe(0);
  });

  it("lets the starter cancel a task waiting for its answer the same way", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const { taskId, runId } = await start(LONG);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.ask });
    expect((await tasks.getTask(taskId)).result?.status).toBe("input_required");

    expectAcknowledged(await tasks.cancelTask(taskId));
    await instance!.waitForStatus("terminated");
    expect((await tasks.getTask(taskId)).result).toMatchObject({ status: "cancelled", statusMessage: CANCELLED_BY_STARTER });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "cancelled", answer: null, ready_at: null });
    expect(await lineCount(owner, company.orgId, runId)).toBe(0);
  });

  it("lets an admin who didn't start it cancel it, and refuses a member who didn't, while the task goes on", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const { taskId, runId } = await start(LONG);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.ask });

    const colleague = await tasksClient({ token: (await personIn(company.orgId, "member")).token });
    const refused = await colleague.cancelTask(taskId);
    expect(refused.status, refused.raw).toBe(200);
    expect(refused.error).toEqual({ code: -32602, message: CANNOT_CANCEL });
    expect(CANNOT_CANCEL).toBe("Only the person who started this report, or an admin of the company, can cancel it.");
    expect((await tasks.getTask(taskId)).result?.status).toBe("input_required");
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "awaiting_confirmation", cancelled_by: null });

    const admin = await personIn(company.orgId, "admin");
    expectAcknowledged(await (await tasksClient({ token: admin.token })).cancelTask(taskId));
    await instance!.waitForStatus("terminated");
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "cancelled",
      cancelled_by: admin.identity.userId,
      cancel_reason: CANCELLED_BY_ADMIN,
    });
    expect((await tasks.getTask(taskId)).result).toMatchObject({ status: "cancelled", statusMessage: CANCELLED_BY_ADMIN });
  });

  it("acknowledges a cancel of a completed, failed or cancelled task and changes nothing; and a cancel whose terminate throws", async () => {
    const completed = await waitingTestRun(company.orgId, starter.identity.userId, TWELVE);
    const failed = await waitingTestRun(company.orgId, starter.identity.userId, TWELVE);
    await setRunState(owner, company.orgId, failed.runId, "failed");
    const cancelled = await saveTestRun(company.orgId, starter.identity.userId, TWELVE);
    await owner.query(CANCEL_BY_HAND, [company.orgId, cancelled.runId]);
    for (const { runId } of [completed, failed, cancelled]) {
      const row = await runRow(owner, company.orgId, runId);
      expectAcknowledged(await tasks.cancelTask(taskHandle(company.orgId, runId)));
      expect(await runRow(owner, company.orgId, runId), row?.state).toEqual(row);
    }

    // A run building with no instance at all: cancelled in the records, and the terminate that
    // throws is only logged.
    const orphan = await saveTestRun(company.orgId, starter.identity.userId, TWELVE);
    expectAcknowledged(await tasks.cancelTask(taskHandle(company.orgId, orphan.runId)));
    expect(await runRow(owner, company.orgId, orphan.runId)).toMatchObject({ state: "cancelled", cancel_reason: CANCELLED_BY_STARTER });
  });

  it("counts no change against the limit: 21 cancels, then 20 changes, all go through; refuses one without Tasks, and another handle", async () => {
    const person = await personIn(company.orgId, "member");
    const { runId } = await waitingTestRun(company.orgId, person.identity.userId, TWELVE);
    const taskId = taskHandle(company.orgId, runId);
    const canceller = await tasksClient({ token: person.token });
    for (let index = 0; index < 21; index += 1) expectAcknowledged(await canceller.cancelTask(taskId));
    const client = await connectClient("modern", { token: person.token });
    opened.push(client);
    for (let index = 0; index < 20; index += 1) expect((await call(client, "clear_draft")).isError, `change ${index + 1}`).toBe(false);

    const without = await tasksClient({ token: person.token, withoutTasks: true });
    const refused = await without.cancelTask(taskId);
    expect(refused.status, refused.raw).toBe(400);
    expect(refused.error).toEqual({ code: -32021, message: TASKS_REQUIRED, data: { requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } } } });
    const unknown = await canceller.cancelTask(taskHandle(company.orgId, crypto.randomUUID()));
    expect(unknown.error).toEqual({ code: -32602, message: TASK_NOT_FOUND });
  });

  it("ends the job with the run's state when the run was cancelled but its instance went on: no page is read, no report saved", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    await workflow.modifyAll(async (m) => {
      await m.mockStepError({ name: STEP.page(1) }, new Error("Held for the test"), 1);
    });
    const { runId } = await start(TWELVE);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.start });
    await owner.query(CANCEL_BY_HAND, [company.orgId, runId]);

    await instance!.waitForStatus("complete");
    expect(await instance!.getOutput()).toEqual({ runId, state: "cancelled" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "cancelled", pages_read: 0, ready_at: null });
    expect(await lineCount(owner, company.orgId, runId)).toBe(0);
  }, 60_000);
});
