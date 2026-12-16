import { introspectWorkflow } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ANSWER_EVENT_TYPE, MAX_PAGES, PAGE_SIZE, STEP } from "../../src/reports/names";
import { ASKING_STEP, DECLINED, NO_ANSWER, TOO_MANY_ORDERS, askConfirmation, recordAnswer, startRun } from "../../src/reports/store";
import { money } from "../../src/reports/totals";
import { taskHandle } from "../../src/tasks/handle";
import {
  ANSWER_NOT_SENT,
  BAD_ANSWER,
  CONFIRM_KEY,
  GENERATE_TOOL,
  NEEDS_FORMS,
  NOT_THE_STARTER,
  TASKS_EXTENSION,
  TASKS_REQUIRED,
  TASK_NOT_FOUND,
} from "../../src/tasks/names";
import { type TenantScope, withTenant } from "../../src/tenancy/router";
import { resolveTier } from "../../src/tenancy/tier";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { samePlan } from "../helpers/plans";
import { expectedReport, lineCount, runRow, saveTestRun, seedYearOrders } from "../helpers/reports";
import type { TestPerson } from "../helpers/seed";
import { type RpcAnswer, type TasksClient, tasksClient } from "../helpers/tasks-client";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 14: a report over 12 months asks the person who started it first (User Story 3;
// specs/step-14-tasks/research.md R9, R10; contracts/report-task-workflow.md steps 2 to 4b;
// contracts/tasks-extension.md "tasks/update"), in both tiers, through the raw tasks client and the
// local Workflows engine. The engine doesn't wait 24 hours: forceEventTimeout ends the wait at once,
// as if the window had passed. Every introspector is disposed (`await using`), so no instance
// outlives its test.

/** 18 months with orders of this file's own, across a year boundary. */
const LONG = { start: "2006-01", end: "2007-06" };
/** 12 months: never asked. */
const TWELVE = { start: "2006-01", end: "2006-12" };

const ACCEPT = { [CONFIRM_KEY]: { action: "accept", content: { confirm: true } } };
const DECLINE = { [CONFIRM_KEY]: { action: "decline" } };

/** A cancel from an admin, made by hand: tasks/cancel comes with User Story 5. */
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

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("a report over 12 months asks first, in $tier (User Story 3)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let member: TestPerson;
  let tasks: TasksClient;
  /** The orders of LONG, counted by the owner. */
  let longOrders: number;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    member = await personIn(company.orgId, "member");
    tasks = await tasksClient({ token: member.token });
    await seedYearOrders(owner, company.orgId, 2006, 30, 1000);
    await seedYearOrders(owner, company.orgId, 2007, 20, 2000);
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1 AND order_date >= DATE '2006-01-01' AND order_date < DATE '2007-07-01'",
      [company.orgId],
    );
    longOrders = (rows[0] as { n: number }).n;
  });

  afterAll(async () => {
    await owner.end();
  });

  /** Starts a report task for `period`, and gives its handle and run. */
  async function start(period: { start: string; end: string }) {
    const started = await tasks.callTool(GENERATE_TOOL, { start_month: period.start, end_month: period.end });
    const taskId = started.result?.taskId;
    expect(typeof taskId, started.raw).toBe("string");
    return { taskId: taskId as string, runId: (taskId as string).slice(company.orgId.length + 1) };
  }

  /** The company's scope, for a write as the server makes it. */
  async function scopeOf(): Promise<TenantScope> {
    const requestId = `test-${crypto.randomUUID()}`;
    return { orgId: company.orgId, requestId, tier: await resolveTier(env, { orgId: company.orgId, requestId }) };
  }

  /** A long run counted and asked by hand, with no instance: tasks/update reaches it, but no job does. */
  async function askedByHand() {
    const saved = await saveTestRun(company.orgId, member.identity.userId, LONG);
    await withTenant(saved.scope, env, "write", (db) => startRun(db, saved.runId, LONG, samePlan));
    await withTenant(saved.scope, env, "write", (db) => askConfirmation(db, saved.runId));
    return { ...saved, taskId: taskHandle(company.orgId, saved.runId) };
  }

  async function runCount(): Promise<number> {
    const { rows } = await owner.query("SELECT count(*)::int AS n FROM public.sales_reports WHERE org_id = $1", [company.orgId]);
    return (rows[0] as { n: number }).n;
  }

  it("asks before it reads a page, with a form stating 18 months and the orders; a malformed answer leaves it waiting; a confirmation builds it", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const { taskId, runId } = await start(LONG);
    const [instance] = await workflow.get();
    expect(instance).toBeDefined();
    expect(await instance!.waitForStepResult({ name: STEP.ask })).toMatchObject({ state: "awaiting_confirmation" });

    const row = await runRow(owner, company.orgId, runId);
    expect(row).toMatchObject({ state: "awaiting_confirmation", step: ASKING_STEP, orders_to_read: longOrders, pages_read: 0, answer: null });
    expect(longOrders).toBeGreaterThan(1);
    const deadline = `${row!.answer_by!.toISOString().slice(0, 16).replace("T", " ")} UTC`;
    const asked = await tasks.getTask(taskId);
    expect(asked.result, asked.raw).toMatchObject({
      status: "input_required",
      statusMessage: `waiting for the answer of the person who started it, until ${deadline}`,
      inputRequests: {
        [CONFIRM_KEY]: {
          method: "elicitation/create",
          params: {
            mode: "form",
            message: `Build the sales report for 2006-01 to 2007-06? It covers 18 months and reads ${longOrders} orders.`,
            requestedSchema: { type: "object", required: ["confirm"] },
          },
        },
      },
    });

    // A malformed answer: refused, nothing recorded, and the task still waits.
    const malformed = await tasks.updateTask(taskId, { [CONFIRM_KEY]: { action: "accept", content: { confirm: "yes" } } });
    expect(malformed.status, malformed.raw).toBe(200);
    expect(malformed.error).toEqual({ code: -32602, message: BAD_ANSWER });
    expect(BAD_ANSWER).toBe("The answer must accept with confirm true or false, or decline.");
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "awaiting_confirmation", answer: null, answered_at: null });
    expect((await tasks.getTask(taskId)).result?.status).toBe("input_required");

    // The confirmation: the empty acknowledgement, then working, then the report.
    expectAcknowledged(await tasks.updateTask(taskId, ACCEPT));
    expect(["working", "completed"]).toContain((await tasks.getTask(taskId)).result?.status);
    await instance!.waitForStepResult({ name: STEP.save });
    const expected = await expectedReport(owner, company.orgId, LONG);
    const done = await tasks.getTask(taskId);
    expect(done.result, done.raw).toMatchObject({
      status: "completed",
      statusMessage: "report saved",
      result: {
        structuredContent: {
          period: { start: "2006-01", end: "2007-06", months: 18 },
          summary: { orders: expected.orders, units: expected.units, revenue: money(expected.cents) },
        },
      },
    });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", answer: "confirmed", pages_read: 1 });
  });

  it("ends cancelled when the starter declines, with no report and no lines; a second answer changes nothing", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const { taskId, runId } = await start(LONG);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.ask });

    expectAcknowledged(await tasks.updateTask(taskId, DECLINE));
    await instance!.waitForStatus("complete");
    expect(await instance!.getOutput()).toEqual({ runId, state: "cancelled" });
    const ended = await tasks.getTask(taskId);
    expect(ended.result, ended.raw).toMatchObject({ status: "cancelled", statusMessage: DECLINED });
    const row = await runRow(owner, company.orgId, runId);
    expect(row).toMatchObject({ state: "cancelled", cancel_reason: DECLINED, answer: "declined", ready_at: null, orders: null });
    expect(await lineCount(owner, company.orgId, runId)).toBe(0);

    // Answered again once it ended: acknowledged, and nothing changes.
    expectAcknowledged(await tasks.updateTask(taskId, ACCEPT));
    expect(await runRow(owner, company.orgId, runId)).toEqual(row);
  });

  it("ends cancelled, no answer in time, when the window passes without an answer, with no report (SC-004)", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    await workflow.modifyAll(async (m) => {
      await m.forceEventTimeout({ name: STEP.answer });
    });
    const { taskId, runId } = await start(LONG);
    const [instance] = await workflow.get();
    await instance!.waitForStatus("complete");
    expect(await instance!.getOutput()).toEqual({ runId, state: "cancelled" });
    expect((await tasks.getTask(taskId)).result).toMatchObject({ status: "cancelled", statusMessage: NO_ANSWER });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "cancelled", cancel_reason: NO_ANSWER, answer: null, ready_at: null });
    expect(await lineCount(owner, company.orgId, runId)).toBe(0);
  });

  it("takes an answer that was recorded but whose event never came, when the wait ends", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    await workflow.modifyAll(async (m) => {
      await m.forceEventTimeout({ name: STEP.answer });
      // end wait's first try fails, and the engine waits 10 seconds before the next: the answer is
      // recorded meanwhile, as tasks/update records it, and no event is sent.
      await m.mockStepError({ name: STEP.endWait }, new Error("Held for the test"), 1);
    });
    const { taskId, runId } = await start(LONG);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.ask });
    const scope = await scopeOf();
    expect(await withTenant(scope, env, "write", (db) => recordAnswer(db, runId, "confirmed"))).toBe(true);

    await instance!.waitForStepResult({ name: STEP.save });
    expect((await tasks.getTask(taskId)).result).toMatchObject({ status: "completed", statusMessage: "report saved" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", answer: "confirmed" });
  }, 60_000);

  it("waits again when it is woken with no answer recorded, and takes the answer of the next round", async () => {
    // Asked in the review round: every round uses the same step names ("wait for answer", "take
    // answer"). The engine tells them apart by their count, so the second round waits for a new event.
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const { taskId, runId } = await start(LONG);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.ask });
    // An event with nothing recorded, as only a lost record could leave it.
    await (await env.SALES_REPORT.get(taskId)).sendEvent({ type: ANSWER_EVENT_TYPE, payload: {} });
    expect(await instance!.waitForStepResult({ name: STEP.take })).toEqual({ state: "awaiting_confirmation" });
    expect((await tasks.getTask(taskId)).result).toMatchObject({ status: "input_required" });

    expectAcknowledged(await tasks.updateTask(taskId, ACCEPT));
    await instance!.waitForStepResult({ name: STEP.save });
    expect((await tasks.getTask(taskId)).result).toMatchObject({ status: "completed", statusMessage: "report saved" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", answer: "confirmed" });
  }, 60_000);

  it("never asks about 12 months", async () => {
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const { taskId, runId } = await start(TWELVE);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.save });
    expect((await tasks.getTask(taskId)).result).toMatchObject({ status: "completed", statusMessage: "report saved" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", asked_at: null, answer_by: null, answer: null });
  });

  it("refuses over 12 months from a client that can't show a form, and saves nothing", async () => {
    const noForms = await tasksClient({ token: member.token, withoutForms: true });
    const before = await runCount();
    const refused = await noForms.callTool(GENERATE_TOOL, { start_month: LONG.start, end_month: LONG.end });
    expect(refused.result, refused.raw).toMatchObject({ isError: true, content: [{ type: "text", text: NEEDS_FORMS }] });
    expect(refused.result?.taskId).toBeUndefined();
    expect(NEEDS_FORMS).toBe("This client can't show the confirmation a report over 12 months needs. Choose 12 months or fewer.");
    expect(await runCount()).toBe(before);
  });

  it("acknowledges an answer to a run that no longer waits for one, or with no confirm-period, and changes nothing", async () => {
    // An answer already recorded: a second one matches nothing.
    const answered = await askedByHand();
    await withTenant(answered.scope, env, "write", (db) => recordAnswer(db, answered.runId, "declined"));
    const recorded = await runRow(owner, company.orgId, answered.runId);
    expectAcknowledged(await tasks.updateTask(answered.taskId, ACCEPT));
    expect(await runRow(owner, company.orgId, answered.runId)).toEqual(recorded);

    // A cancelled run, even with a malformed answer.
    const cancelled = await askedByHand();
    await owner.query(CANCEL_BY_HAND, [company.orgId, cancelled.runId]);
    const ended = await runRow(owner, company.orgId, cancelled.runId);
    expectAcknowledged(await tasks.updateTask(cancelled.taskId, ACCEPT));
    expectAcknowledged(await tasks.updateTask(cancelled.taskId, { [CONFIRM_KEY]: "yes" }));
    expect(await runRow(owner, company.orgId, cancelled.runId)).toEqual(ended);

    // No confirm-period key: nothing to take.
    const waiting = await askedByHand();
    expectAcknowledged(await tasks.updateTask(waiting.taskId, { other: { action: "accept", content: { confirm: true } } }));
    expect(await runRow(owner, company.orgId, waiting.runId)).toMatchObject({ state: "awaiting_confirmation", answer: null });
  });

  it("undoes the record and answers -32603 when the answer can't reach the job, so the starter can send it again", async () => {
    // No instance: the event can't be sent.
    const { runId, taskId } = await askedByHand();
    const failed = await tasks.updateTask(taskId, ACCEPT);
    expect(failed.status, failed.raw).toBe(200);
    expect(failed.error).toEqual({ code: -32603, message: ANSWER_NOT_SENT });
    expect(ANSWER_NOT_SENT).toBe("The answer couldn't reach the report's job. Send it again.");
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "awaiting_confirmation", answer: null, answered_at: null });
  });

  it("refuses tasks/update without Tasks with -32021, and another handle as not found", async () => {
    const { runId, taskId } = await askedByHand();
    const without = await tasksClient({ token: member.token, withoutTasks: true });
    const refused = await without.updateTask(taskId, ACCEPT);
    expect(refused.status, refused.raw).toBe(400);
    expect(refused.error).toEqual({ code: -32021, message: TASKS_REQUIRED, data: { requiredCapabilities: { extensions: { [TASKS_EXTENSION]: {} } } } });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ answer: null });

    for (const other of [taskHandle(company.orgId, crypto.randomUUID()), "nope"]) {
      const unknown = await tasks.updateTask(other, ACCEPT);
      expect(unknown.status, unknown.raw).toBe(200);
      expect(unknown.error, other).toEqual({ code: -32602, message: TASK_NOT_FOUND });
    }
  });

  it("refuses an answer from anyone but the starter, another member or an admin, and records nothing (User Story 4)", async () => {
    const { runId, taskId } = await askedByHand();
    for (const role of ["member", "admin"] as const) {
      const other = await tasksClient({ token: (await personIn(company.orgId, role)).token });
      const refused = await other.updateTask(taskId, ACCEPT);
      expect(refused.status, refused.raw).toBe(200);
      expect(refused.error, role).toEqual({ code: -32602, message: NOT_THE_STARTER });
    }
    expect(NOT_THE_STARTER).toBe("Only the person who started this report can answer its question.");
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "awaiting_confirmation", answer: null, answered_at: null });
  });
});

describe("a report over 12 months of more than 100,000 orders (User Story 3)", () => {
  it("fails at start run, before it asks", async () => {
    const company = await newSharedCompany();
    const owner = await ownerClient();
    try {
      const member = await personIn(company.orgId, "member");
      // seedYearOrders adds one order more than it is asked for in the year, and one on 1 January after it.
      await seedYearOrders(owner, company.orgId, 2004, MAX_PAGES * PAGE_SIZE);
      const tasks = await tasksClient({ token: member.token });
      await using workflow = await introspectWorkflow(env.SALES_REPORT);
      const started = await tasks.callTool(GENERATE_TOOL, { start_month: "2004-01", end_month: "2005-01" });
      const taskId = started.result?.taskId as string;
      expect(typeof taskId, started.raw).toBe("string");
      const runId = taskId.slice(company.orgId.length + 1);
      const [instance] = await workflow.get();
      await instance!.waitForStatus("errored");
      expect(await runRow(owner, company.orgId, runId)).toMatchObject({
        state: "failed",
        error: TOO_MANY_ORDERS,
        asked_at: null,
        answer_by: null,
        pages_read: 0,
      });
      expect((await tasks.getTask(taskId)).result).toMatchObject({
        status: "completed",
        result: { content: [{ type: "text", text: TOO_MANY_ORDERS }], isError: true },
      });
    } finally {
      await owner.end();
    }
  }, 120_000);
});
