import { introspectWorkflow, introspectWorkflowInstance } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NOT_A_MEMBER } from "../../src/auth/mcp-guard";
import { STARTER_NOT_MEMBER } from "../../src/reports/authority";
import { ANSWER_EVENT_TYPE, STEP } from "../../src/reports/names";
import { reportInstanceId } from "../../src/reports/params";
import { recordAnswer } from "../../src/reports/store";
import { CONFIRM_KEY, GENERATE_TOOL } from "../../src/tasks/names";
import { withTenant } from "../../src/tenancy/router";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { lineCount, runRow, saveTestRun } from "../helpers/reports";
import { removeMembership, setRole } from "../helpers/seed";
import { type RpcAnswer, tasksClient } from "../helpers/tasks-client";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 14: authority at run time for the task's question (AGENTS.md "Authority at run time";
// specs/step-14-tasks/research.md R10; User Story 4; SC-004), in both tiers. The answer counts only if
// the person who started the report is still a member when the job takes it: take answer and end wait
// read the starter's role from D1 under the run's lock, right before they write. A demotion doesn't
// matter, since any member may start a report. The period has no orders, so a confirmed report is
// built in a moment. Every introspector is disposed (`await using`), so no instance outlives its test.

/** 18 months without orders. */
const LONG = { start: "2010-01", end: "2011-06" };

const ACCEPT = { [CONFIRM_KEY]: { action: "accept", content: { confirm: true } } };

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
])("the answer of a starter who loses a right, in $tier (User Story 4)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
  });

  afterAll(async () => {
    await owner.end();
  });

  it("cancels the run when the starter, having answered, is removed before the job takes the answer; the removed person's own call is refused", async () => {
    const starter = await personIn(company.orgId, "member");
    const { runId, run, scope } = await saveTestRun(company.orgId, starter.identity.userId, LONG);
    const id = reportInstanceId(company.orgId, runId);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await env.SALES_REPORT.create({ id, params: run });
    await instance.waitForStepResult({ name: STEP.ask });

    // The answer recorded, as tasks/update records it; then the starter removed; then the event.
    expect(await withTenant(scope, env, "write", (db) => recordAnswer(db, runId, "confirmed"))).toBe(true);
    await removeMembership(starter.identity.userId, company.orgId);
    // After the removal, the person's own answer never reaches tasks/update: the guard refuses it.
    const refused = await (await tasksClient({ token: starter.token })).updateTask(id, ACCEPT);
    expect(refused.status, refused.raw).toBe(403);
    expect(refused.error).toEqual({ code: -32001, message: NOT_A_MEMBER });
    await (await env.SALES_REPORT.get(id)).sendEvent({ type: ANSWER_EVENT_TYPE, payload: {} });

    await instance.waitForStatus("complete");
    expect(await instance.getOutput()).toEqual({ runId, state: "cancelled" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "cancelled",
      cancel_reason: STARTER_NOT_MEMBER,
      cancelled_by: null,
      answer: "confirmed",
      ready_at: null,
    });
    expect(STARTER_NOT_MEMBER).toBe("the person who started it is no longer a member");
    expect(await lineCount(owner, company.orgId, runId)).toBe(0);
    const admin = await personIn(company.orgId, "admin");
    const read = await (await tasksClient({ token: admin.token })).getTask(id);
    expect(read.result, read.raw).toMatchObject({ status: "cancelled", statusMessage: STARTER_NOT_MEMBER });
  });

  it("cancels the run, with the same reason, when the starter is removed and no answer comes before the wait ends", async () => {
    const starter = await personIn(company.orgId, "member");
    const { runId, run } = await saveTestRun(company.orgId, starter.identity.userId, LONG);
    const id = reportInstanceId(company.orgId, runId);
    await removeMembership(starter.identity.userId, company.orgId);
    await using instance = await introspectWorkflowInstance(env.SALES_REPORT, id);
    await instance.modify(async (m) => {
      await m.forceEventTimeout({ name: STEP.answer });
    });
    await env.SALES_REPORT.create({ id, params: run });

    await instance.waitForStatus("complete");
    expect(await instance.getOutput()).toEqual({ runId, state: "cancelled" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "cancelled",
      cancel_reason: STARTER_NOT_MEMBER,
      answer: null,
      ready_at: null,
    });
    expect(await lineCount(owner, company.orgId, runId)).toBe(0);
  });

  it("counts the answer of a starter demoted from admin to member while it waits, and the task completes", async () => {
    const starter = await personIn(company.orgId, "admin");
    const tasks = await tasksClient({ token: starter.token });
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const started = await tasks.callTool(GENERATE_TOOL, { start_month: LONG.start, end_month: LONG.end });
    const taskId = started.result?.taskId as string;
    expect(typeof taskId, started.raw).toBe("string");
    const runId = taskId.slice(company.orgId.length + 1);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.ask });

    await setRole(starter.identity.userId, company.orgId, "member");
    expectAcknowledged(await tasks.updateTask(taskId, ACCEPT));
    await instance!.waitForStepResult({ name: STEP.save });
    expect((await tasks.getTask(taskId)).result).toMatchObject({ status: "completed", statusMessage: "report saved" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", answer: "confirmed", orders: 0 });
  });
});
