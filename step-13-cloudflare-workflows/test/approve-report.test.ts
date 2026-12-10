import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { EVENT_TYPE } from "../src/reports/names";
import { reportInstanceId } from "../src/reports/params";
import { COULD_NOT_REACH, approveReport } from "../src/tools/approve-report";
import { RUN_NOT_FOUND } from "../src/tools/get-report-status";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "./helpers/pg";
import { reportCtx, runRow, saveTestRun, setRunState, waitingTestRun } from "./helpers/reports";
import type { TestPerson } from "./helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// approve_report (specs/step-13-cloudflare-workflows/contracts/mcp-tools.md; research R11), in both
// tiers. The tests call approveReport with a `send` of their own, so no instance is needed: the claim
// in Neon and the event it would send are what is checked here. test/reports/workflow.test.ts sends
// the real event to a real run.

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
