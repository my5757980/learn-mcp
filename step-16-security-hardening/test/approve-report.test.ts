import type { Client } from "@modelcontextprotocol/client";
import { introspectWorkflow } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EVENT_TYPE, STEP } from "../src/reports/names";
import { reportInstanceId } from "../src/reports/params";
import { COULD_NOT_REACH, approveReport } from "../src/tools/approve-report";
import { GENERATE_TOOL } from "../src/tasks/names";
import { RUN_NOT_FOUND } from "../src/tools/get-report-status";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "./helpers/pg";
import { realSend, reportCtx, runRow, saveTestRun, setRunState, waitingTestRun } from "./helpers/reports";
import type { TestPerson } from "./helpers/seed";
import { tasksClient } from "./helpers/tasks-client";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// approve_report (specs/step-13-cloudflare-workflows/contracts/mcp-tools.md; research R11), in both
// tiers. The tests call approveReport with a `send` of their own, so no instance is needed: the claim
// in Neon and the event it would send are what is checked here. test/reports/workflow.test.ts sends
// the real event to a real run. Step 14: one test approves the report of a run started as a task, with
// its real instance, so the job's re-check and publishing run too (FR-022).

const YEAR = 2025;
const opened: Client[] = [];
const owners: pg.Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  for (const owner of owners) await owner.end().catch(() => {});
});

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("approve_report in $tier (User Story 3)", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let starter: TestPerson;
  let admin: TestPerson;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    owners.push(owner);
    starter = await personIn(company.orgId, "member");
    admin = await personIn(company.orgId, "admin");
  });

  const asAdmin = () => reportCtx(company.orgId, admin, "admin");
  const noSend = vi.fn(async () => {});

  it("refuses a member with the admin refusal, and changes nothing", async () => {
    const { runId } = await waitingTestRun(company.orgId, starter.identity.userId, YEAR);
    const send = vi.fn(async () => {});
    const result = await approveReport(await reportCtx(company.orgId, starter, "member"), env, runId, send);
    expect(result).toEqual({
      isError: true,
      content: [{ type: "text", text: "Only company admins can approve reports. Your role in this company is member." }],
    });
    expect(send).not.toHaveBeenCalled();
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", approved_by: null });
  });

  it("claims a waiting run for the admin and sends the event with the approver only", async () => {
    const { runId } = await waitingTestRun(company.orgId, starter.identity.userId, YEAR);
    const send = vi.fn(async (_id: string, _event: unknown) => {});
    const result = await approveReport(await asAdmin(), env, runId, send);

    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent).toEqual({ run_id: runId, state: "approved" });
    expect(result.content[0]?.text).toBe(
      `Approved. Report \`${runId}\` is re-checked and published in a few seconds; ask get_report_status to see it.`,
    );
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(reportInstanceId(company.orgId, runId), { type: EVENT_TYPE, payload: { approverId: admin.identity.userId } });
    const row = await runRow(owner, company.orgId, runId);
    expect(row).toMatchObject({ state: "approved", approved_by: admin.identity.userId });
    expect(row?.approved_at).toBeInstanceOf(Date);
  });

  it("lets an admin approve a report they started themselves", async () => {
    const { runId } = await waitingTestRun(company.orgId, admin.identity.userId, YEAR);
    const result = await approveReport(await asAdmin(), env, runId, noSend);
    expect(result.structuredContent).toEqual({ run_id: runId, state: "approved" });
  });

  it("answers a second approval with 'already approved', and sends nothing", async () => {
    const { runId } = await waitingTestRun(company.orgId, starter.identity.userId, YEAR);
    await approveReport(await asAdmin(), env, runId, noSend);
    const other = await personIn(company.orgId, "admin");
    const send = vi.fn(async () => {});
    const result = await approveReport(await reportCtx(company.orgId, other, "admin"), env, runId, send);
    expect(result).toMatchObject({ structuredContent: { run_id: runId, state: "approved" } });
    expect(result.isError ?? false).toBe(false);
    expect(result.content[0]?.text).toBe(`Report \`${runId}\` is already approved.`);
    expect(send).not.toHaveBeenCalled();
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ approved_by: admin.identity.userId });
  });

  it("says a building run isn't ready yet", async () => {
    const { runId } = await saveTestRun(company.orgId, starter.identity.userId, YEAR);
    const result = await approveReport(await asAdmin(), env, runId, noSend);
    expect(result.structuredContent).toEqual({ run_id: runId, state: "building" });
    expect(result.content[0]?.text).toBe("The report isn't ready yet. Check get_report_status and approve it once it says it is waiting.");
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "building", approved_by: null });
  });

  it("says a run waiting for its starter's answer isn't ready yet, and one that was cancelled has ended (step 14)", async () => {
    const waiting = await saveTestRun(company.orgId, starter.identity.userId, { start: "2025-01", end: "2026-06" });
    await owner.query(
      `UPDATE public.sales_reports SET state = 'awaiting_confirmation', asked_at = now(), answer_by = now() + interval '1 day'
        WHERE org_id = $1 AND run_id = $2`,
      [company.orgId, waiting.runId],
    );
    const asked = await approveReport(await asAdmin(), env, waiting.runId, noSend);
    expect(asked.structuredContent).toEqual({ run_id: waiting.runId, state: "awaiting_confirmation" });
    expect(asked.content[0]?.text).toBe("The report isn't ready yet. Check get_report_status and approve it once it says it is waiting.");

    const cancelled = await saveTestRun(company.orgId, starter.identity.userId, YEAR);
    await owner.query(
      `UPDATE public.sales_reports SET state = 'cancelled', step = 'cancelled', cancel_reason = 'cancelled by an admin', ended_at = now()
        WHERE org_id = $1 AND run_id = $2`,
      [company.orgId, cancelled.runId],
    );
    const before = await runRow(owner, company.orgId, cancelled.runId);
    const ended = await approveReport(await asAdmin(), env, cancelled.runId, noSend);
    expect(ended.structuredContent).toEqual({ run_id: cancelled.runId, state: "cancelled" });
    expect(ended.content[0]?.text).toBe(
      `Report \`${cancelled.runId}\` has ended (cancelled): cancelled by an admin. Start a new report to try again.`,
    );
    expect(await runRow(owner, company.orgId, cancelled.runId)).toEqual(before);
  });

  it.each([
    ["published", (id: string) => `Report \`${id}\` is already published.`],
    ["refused", (id: string) => `Report \`${id}\` has ended (refused): the approver is no longer an admin. Start a new report to try again.`],
    ["expired", (id: string) => `Report \`${id}\` has ended (expired): nobody approved it within 7 days. Start a new report to try again.`],
    ["failed", (id: string) => `Report \`${id}\` has ended (failed): A step of the report failed 4 times in a row. Start a new report.`],
  ] as const)("says how a %s run ended, and leaves it as it is", async (state, text) => {
    const { runId } = await waitingTestRun(company.orgId, starter.identity.userId, YEAR);
    await setRunState(owner, company.orgId, runId, state);
    const before = await runRow(owner, company.orgId, runId);
    const send = vi.fn(async () => {});
    const result = await approveReport(await asAdmin(), env, runId, send);
    expect(result.isError ?? false).toBe(false);
    expect(result.structuredContent).toEqual({ run_id: runId, state });
    expect(result.content[0]?.text).toBe(text(runId));
    expect(send).not.toHaveBeenCalled();
    expect(await runRow(owner, company.orgId, runId)).toEqual(before);
  });

  it("approves a completed task's report, which is published after step 13's re-check (step 14)", async () => {
    // Six months, so the job asks nothing: the report is saved and the task completes. approve_report
    // claims it and sends the real event; the job re-checks the approver and the starter, then publishes.
    const tasks = await tasksClient({ token: starter.token });
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const started = await tasks.callTool(GENERATE_TOOL, { start_month: "2025-01", end_month: "2025-06" });
    const taskId = started.result?.taskId as string;
    expect(taskId?.startsWith(`${company.orgId}-`), started.raw).toBe(true);
    const [instance] = await workflow.get();
    await instance!.waitForStepResult({ name: STEP.save });
    const done = await tasks.getTask(taskId);
    expect(done.result?.status, done.raw).toBe("completed");

    const runId = taskId.slice(-36);
    const result = await approveReport(await asAdmin(), env, runId, realSend);
    expect(result.structuredContent).toEqual({ run_id: runId, state: "approved" });
    await instance!.waitForStatus("complete");
    expect(await instance!.getOutput()).toMatchObject({ runId, state: "published" });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({
      state: "published",
      approved_by: admin.identity.userId,
      period_start: "2025-01",
      period_end: "2025-06",
    });
    // The task stays completed, with its report.
    expect((await tasks.getTask(taskId)).result?.status).toBe("completed");
  }, 60_000);

  it("undoes the claim when the event can't be sent, and says to try again", async () => {
    const { runId } = await waitingTestRun(company.orgId, starter.identity.userId, YEAR);
    const result = await approveReport(await asAdmin(), env, runId, async () => {
      throw new Error("Workflow sendEvent failed (test)");
    });
    expect(result).toEqual({ isError: true, content: [{ type: "text", text: COULD_NOT_REACH }] });
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", approved_by: null, approved_at: null });
    // The run can be approved again.
    expect((await approveReport(await asAdmin(), env, runId, noSend)).structuredContent).toEqual({ run_id: runId, state: "approved" });
  });

  it("gives the same not-found answer for another company's run and an unknown ID", async () => {
    const other = await make();
    const theirs = await waitingTestRun(other.orgId, (await personIn(other.orgId, "member")).identity.userId, YEAR);
    const send = vi.fn(async () => {});
    for (const runId of [theirs.runId, crypto.randomUUID()]) {
      const result = await approveReport(await asAdmin(), env, runId, send);
      expect(result, runId).toEqual({ isError: true, content: [{ type: "text", text: RUN_NOT_FOUND }] });
    }
    expect(send).not.toHaveBeenCalled();
    expect(await runRow(owner, other.orgId, theirs.runId)).toMatchObject({ state: "waiting", approved_by: null });
  });

  it("checks the step 11 limit first: over it, nothing is claimed", async () => {
    const { runId } = await waitingTestRun(company.orgId, starter.identity.userId, YEAR);
    const busy = await personIn(company.orgId, "admin");
    const client = await connectClient("modern", { token: busy.token });
    opened.push(client);
    for (let index = 0; index < 20; index += 1) expect((await call(client, "clear_draft")).isError).toBe(false);
    const result = await call(client, "approve_report", { run_id: runId });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^Too many changes: you can make 20 changes a minute/);
    expect(await runRow(owner, company.orgId, runId)).toMatchObject({ state: "waiting", approved_by: null });
  });
});
