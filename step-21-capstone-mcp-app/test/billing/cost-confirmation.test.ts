import type { Client } from "@modelcontextprotocol/client";
import { introspectWorkflow } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LARGE_SHARE_PERCENT, isLargeShare } from "../../src/billing/cost-confirmation";
import type { Charge } from "../../src/billing/gate";
import { companyUsage } from "../../src/billing/usage-client";
import { STEP } from "../../src/reports/names";
import { currentMonth, monthName } from "../../src/reports/period";
import { CONFIRM_INPUT } from "../../src/security/confirm";
import { GENERATE_TOOL } from "../../src/tasks/names";
import { callOnce, confirmationIn, connectClient } from "../helpers/mcp-client";
import { ownerClient } from "../helpers/pg";
import { putOnPlan } from "../helpers/plans";
import { type RpcAnswer, type TasksClient, tasksClient } from "../helpers/tasks-client";
import { newSharedCompany, personIn } from "../helpers/tenancy";

// Step 20: a call that uses a large share of the month asks the person first, with its cost
// (src/billing/cost-confirmation.ts; specs/step-20-billing-and-distribution/spec.md, FR-016). On the free
// plan (100 credits) a year's report costs 24, which is over the share that asks. test/security/confirm.test.ts
// checks the confirmation itself; these tests check when it is asked, what it says and what it costs.

const YEAR = new Date().getUTCFullYear() - 1;
const MONTH = monthName(currentMonth(new Date()));

let owner: pg.Client;
const opened: Client[] = [];
beforeAll(async () => {
  owner = await ownerClient();
});
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  await owner.end();
});

const usageOf = (orgId: string) => companyUsage({ orgId, userId: "anyone" });
const usedBy = async (orgId: string) => (await usageOf(orgId).read()).used;

/** The company's report runs. `answer` is the confirmation a run over 12 months began with. */
async function runsOf(orgId: string): Promise<{ plan_id: string; answer: string | null; state: string }[]> {
  const { rows } = await owner.query("SELECT plan_id, answer, state FROM public.sales_reports WHERE org_id = $1 ORDER BY created_at", [orgId]);
  return rows as { plan_id: string; answer: string | null; state: string }[];
}

/** A company on the free plan, one of its members, and a raw client for them that shows forms and follows tasks. */
async function freeCompany() {
  const { orgId } = await newSharedCompany("A", "free");
  const member = await personIn(orgId, "member");
  return { orgId, member, client: await tasksClient({ token: member.token }) };
}

/** The same call again, with the form's answer and the sealed state. */
function retry(client: TasksClient, name: string, args: Record<string, unknown>, typed: string | null, requestState: unknown) {
  const form = typed === null ? { action: "decline" } : { action: "accept", content: { typed } };
  return client.request("tools/call", { name, arguments: args, inputResponses: { [CONFIRM_INPUT]: form }, requestState });
}

const textOf = ({ result }: RpcAnswer) => ((result?.content as { text?: string }[] | undefined) ?? []).map((block) => block.text ?? "").join("\n");

/** The form's message. */
function questionOf(asked: RpcAnswer): string {
  expect(asked.result, asked.raw).toMatchObject({ resultType: "input_required", requestState: expect.any(String) });
  const requests = asked.result?.inputRequests as Record<string, { params: { message: string } }>;
  expect(Object.keys(requests)).toEqual([CONFIRM_INPUT]);
  return requests[CONFIRM_INPUT].params.message;
}

describe("a large share of the month", () => {
  it("is a fifth of the plan's credits or more", () => {
    expect(LARGE_SHARE_PERCENT).toBe(20);
    const charge = (credits: number, monthlyCredits: number) => ({ credits, plan: { monthlyCredits } }) as Charge;
    expect(isLargeShare(charge(19, 100))).toBe(false);
    expect(isLargeShare(charge(20, 100))).toBe(true);
    expect(isLargeShare(charge(48, 5000))).toBe(false);
    expect(isLargeShare(charge(1000, 5000))).toBe(true);
  });
});

describe("a year's report on the free plan", () => {
  it("asks first, with how much of the month it uses, and starts only after the person agrees", async () => {
    const { orgId, client } = await freeCompany();
    await usageOf(orgId).spend(10, 100);
    const args = { year: YEAR };

    const asked = await client.callTool("start_sales_report", args);
    expect(questionOf(asked)).toBe(
      `This starts the year-end sales report for ${YEAR}. It uses 24 of your company's 100 credits for ${MONTH} (24%) and leaves 66. ` +
        "Type REPORT to confirm.",
    );
    // A question costs nothing, and starts nothing.
    expect(await usedBy(orgId)).toBe(10);
    expect(await runsOf(orgId)).toEqual([]);

    const refused = await retry(client, "start_sales_report", args, null, asked.result?.requestState);
    expect(textOf(refused)).toBe("Not done: the person didn't confirm. Nothing was changed.");
    expect(await usedBy(orgId)).toBe(10);
    expect(await runsOf(orgId)).toEqual([]);

    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const started = await retry(client, "start_sales_report", args, "report", asked.result?.requestState);
    expect(started.result?.structuredContent, started.raw).toMatchObject({ year: YEAR, state: "building" });
    expect(await usedBy(orgId)).toBe(34);
    const [instance] = await workflow.get();
    await instance.waitForStepResult({ name: STEP.save });
    expect(await runsOf(orgId)).toEqual([{ plan_id: "free", answer: null, state: "waiting" }]);
  });

  it("asks with a second call instead, where the client shows no forms", async () => {
    const { orgId, member } = await freeCompany();
    const client = await connectClient("modern", { token: member.token });
    opened.push(client);

    const asked = await callOnce(client, "start_sales_report", { year: YEAR });
    expect(asked.isError).toBe(true);
    expect(asked.text).toContain("Not done yet: this needs the person's confirmation.");
    expect(asked.text).toContain(`It uses 24 of your company's 100 credits for ${MONTH} (24%) and leaves 76.`);
    expect(await usedBy(orgId)).toBe(0);

    // The confirmation is for this year only.
    const confirmation = confirmationIn(asked);
    const moved = await callOnce(client, "start_sales_report", { year: YEAR - 1, confirmation });
    expect(moved.text).toContain("Not done: the confirmation was made for a different call");
    expect(await usedBy(orgId)).toBe(0);

    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    expect((await callOnce(client, "start_sales_report", { year: YEAR, confirmation })).isError).toBe(false);
    expect(await usedBy(orgId)).toBe(24);
    const [instance] = await workflow.get();
    await instance.waitForStepResult({ name: STEP.save });
  });

  it("is counted again when the answer comes: if a colleague used the credits meanwhile, the limit answers", async () => {
    const { orgId, client } = await freeCompany();
    const asked = await client.callTool("start_sales_report", { year: YEAR });
    questionOf(asked);
    await usageOf(orgId).spend(80, 100);
    const refused = await retry(client, "start_sales_report", { year: YEAR }, "REPORT", asked.result?.requestState);
    expect(textOf(refused)).toContain("Monthly limit reached: start_sales_report needs 24 credits, and your company has 20 left");
    expect(await usedBy(orgId)).toBe(80);
    expect(await runsOf(orgId)).toEqual([]);
  });

  it("starts one report for one answer, however often the call is sent again", async () => {
    const { orgId, client } = await freeCompany();
    const asked = await client.callTool("start_sales_report", { year: YEAR });
    const agree = () => retry(client, "start_sales_report", { year: YEAR }, "REPORT", asked.result?.requestState);

    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    // Three at the same moment, as from a client that lost an answer, and one a little later.
    const answers = [...(await Promise.all([agree(), agree(), agree()])), await agree()];
    expect(answers.filter((answer) => answer.result?.structuredContent !== undefined)).toHaveLength(1);
    expect(answers.map(textOf).filter((text) => text.startsWith("Not done again: this confirmation was used already"))).toHaveLength(3);
    expect(await runsOf(orgId)).toHaveLength(1);
    expect(await usedBy(orgId)).toBe(24);
    const [instance] = await workflow.get();
    await instance.waitForStepResult({ name: STEP.save });
  });

  it("starts nothing after a no, also when the company moved to a bigger plan in the meantime", async () => {
    const { orgId, client } = await freeCompany();
    const asked = await client.callTool("start_sales_report", { year: YEAR });
    questionOf(asked);
    // 24 credits are no large share of Pro's month any more, but the person was asked, and said no.
    await putOnPlan(orgId, "pro");
    const refused = await retry(client, "start_sales_report", { year: YEAR }, null, asked.result?.requestState);
    expect(textOf(refused)).toBe("Not done: the person didn't confirm. Nothing was changed.");
    expect(await runsOf(orgId)).toEqual([]);
    expect(await usedBy(orgId)).toBe(0);
  });

  it("binds the year it chose, when the call left it out", async () => {
    const { client } = await freeCompany();
    const asked = await client.callTool("start_sales_report", {});
    expect(questionOf(asked)).toMatch(/^This starts the year-end sales report for \d{4}\. It uses 24 /);
    const other = await retry(client, "start_sales_report", { year: YEAR - 2 }, "REPORT", asked.result?.requestState);
    expect(textOf(other)).toContain("Not done: the confirmation was made for a different call");
  });
});

describe("a report for a period, as a task", () => {
  it("asks for a year and not for half of one", async () => {
    const { orgId, client } = await freeCompany();
    const year = await client.callTool(GENERATE_TOOL, { start_month: `${YEAR}-01`, end_month: `${YEAR}-12` });
    expect(questionOf(year)).toContain(`This starts a sales report for ${YEAR}-01 to ${YEAR}-12 (12 months). It uses 24 of your company's 100 credits`);
    expect(await runsOf(orgId)).toEqual([]);

    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const half = await client.callTool(GENERATE_TOOL, { start_month: `${YEAR}-01`, end_month: `${YEAR}-06` });
    expect(half.result, half.raw).toMatchObject({ resultType: "task" });
    expect(await usedBy(orgId)).toBe(12);
    const [instance] = await workflow.get();
    await instance.waitForStepResult({ name: STEP.save });
  });

  it("asks once for two years: the job doesn't ask again for what was confirmed with its cost", async () => {
    const { orgId, client } = await freeCompany();
    const args = { start_month: `${YEAR - 1}-01`, end_month: `${YEAR}-12` };
    const asked = await client.callTool(GENERATE_TOOL, args);
    expect(questionOf(asked)).toContain("(24 months). It uses 48 of your company's 100 credits");

    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const started = await retry(client, GENERATE_TOOL, args, "REPORT", asked.result?.requestState);
    expect(started.result, started.raw).toMatchObject({ resultType: "task" });
    const [instance] = await workflow.get();
    // Straight to the report: no 24-hour wait for a second answer.
    await instance.waitForStepResult({ name: STEP.save });
    expect(await runsOf(orgId)).toEqual([{ plan_id: "free", answer: "confirmed", state: "waiting" }]);
    expect(await usedBy(orgId)).toBe(48);
  });
});

describe("on a bigger plan", () => {
  it("the same report is a small share, so nobody is asked", async () => {
    const { orgId, client } = await freeCompany();
    await putOnPlan(orgId, "pro");
    await using workflow = await introspectWorkflow(env.SALES_REPORT);
    const started = await client.callTool("start_sales_report", { year: YEAR });
    expect(started.result?.structuredContent, started.raw).toMatchObject({ year: YEAR, state: "building" });
    const [instance] = await workflow.get();
    await instance.waitForStepResult({ name: STEP.save });
    expect(await runsOf(orgId)).toEqual([{ plan_id: "pro", answer: null, state: "waiting" }]);
  });
});

describe("a large import", () => {
  it("asks one question only, which says both what it does and what it costs", async () => {
    const { orgId } = await freeCompany();
    const admin = await personIn(orgId, "admin");
    const client = await tasksClient({ token: admin.token });
    // 1,000 rows: 20 credits, a fifth of the free plan's month.
    const csv = `order_date,customer_id,product_code,quantity\n${"2026-01-05,1,P-1,1\n".repeat(1000)}`;
    const question = questionOf(await client.callTool("bulk_import_orders", { csv }));
    expect(question).toContain("This imports 1000 rows of past orders into this company");
    expect(question).toContain(`It uses 20 of your company's 100 credits for ${MONTH} (20%) and leaves 80.`);
    expect(question).toMatch(/Type IMPORT to confirm\.$/);
    expect(await usedBy(orgId)).toBe(0);
  });
});
