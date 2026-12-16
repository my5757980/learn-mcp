import type { Client } from "@modelcontextprotocol/client";
import { createExecutionContext } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import { afterAll, describe, expect, it } from "vitest";
import { plansAddress } from "../../src/billing/links";
import { dayName, resetsOn } from "../../src/billing/month";
import worker from "../../src/index";
import { currentMonth, monthName } from "../../src/reports/period";
import type { Role } from "../../src/tenant";
import { GetMyPlanOutput } from "../../src/tools/get-my-plan";
import { stripeIds } from "../fixtures/plans";
import { withDatabaseDown } from "../helpers/imports";
import { type Send, callOnce, connectClient } from "../helpers/mcp-client";
import { uniqueOrgId } from "../helpers/pg";
import { putOnPlan } from "../helpers/plans";
import { deliverEvent, paidEvent, recordCheckout, seconds, stripeId, subscriptionEvent } from "../helpers/stripe";
import { newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 20: get_my_plan (src/tools/get-my-plan.ts; specs/step-20-billing-and-distribution/spec.md,
// FR-013). What it shows comes from Neon and the company's counter at the moment it is asked.
// test/widgets/plan-usage.test.tsx checks the screen that shows the same answer.

const PLANS_PAGE = plansAddress(env);
const FREE = { id: "free", name: "Free", monthly_price_usd: 0, monthly_credits: 100 };
const PRO = { id: "pro", name: "Pro", monthly_price_usd: 29, monthly_credits: 5000 };
const TEAM = { id: "team", name: "Team", monthly_price_usd: 99, monthly_credits: 25_000 };

const opened: Client[] = [];
afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
});

/** A client for a new person in the company. */
async function clientIn(orgId: string, role: Role = "member", send?: Send): Promise<Client> {
  const { token } = await personIn(orgId, role);
  const client = await connectClient("modern", { token, ...(send === undefined ? {} : { send }) });
  opened.push(client);
  return client;
}

/** The structured answer, checked against the tool's own output schema. */
async function planOf(client: Client) {
  const { isError, text, structured } = await callOnce(client, "get_my_plan");
  expect(isError, text).toBe(false);
  return { text, view: GetMyPlanOutput.parse(structured) };
}

describe("get_my_plan", () => {
  it("shows a member the free plan of a company that never paid, its month, and the bigger plans", async () => {
    const period = currentMonth(new Date());
    const { text, view } = await planOf(await clientIn(uniqueOrgId("plan")));
    expect(view).toEqual({
      period,
      credits: { used: 0, limit: 100, left: 100 },
      resets_on: resetsOn(period),
      plan: FREE,
      note: null,
      bigger_plans: [PRO, TEAM],
      can_upgrade: false,
      plans_page: PLANS_PAGE,
    });
    expect(text).toBe(
      `Your company is on the Free plan: Free, 100 credits a month. 0 of 100 credits used in ${monthName(period)} (0%), 100 left. ` +
        `The credits start again on ${dayName(resetsOn(period))} (UTC). ` +
        "Bigger plans: Pro ($29 a month, 5,000 credits a month) and Team ($99 a month, 25,000 credits a month). " +
        `An admin of the company manages the plan on the plans page, outside this chat: ${PLANS_PAGE}`,
    );
  });

  it("tells an admin how to upgrade, until there is no bigger plan", async () => {
    const orgId = uniqueOrgId("plan");
    const admin = await clientIn(orgId, "admin");
    const free = await planOf(admin);
    expect(free.view.can_upgrade).toBe(true);
    expect(free.text).toContain("An admin, like you, can upgrade with upgrade_plan or on the plans page, outside this chat:");

    await putOnPlan(orgId, "team");
    const team = await planOf(admin);
    expect(team.view).toMatchObject({ plan: TEAM, bigger_plans: [], can_upgrade: false });
    expect(team.text).not.toContain("Bigger plans");
    expect(team.text).not.toContain("upgrade_plan");
  });

  it("counts what the whole company used, and costs nothing itself", async () => {
    const { orgId } = await newSharedCompany("A", "free");
    const [one, two] = [await clientIn(orgId), await clientIn(orgId, "admin")];
    await callOnce(one, "list_orders");
    await callOnce(two, "answer_business_question", { question: "top_products" });
    for (const client of [one, two, one]) expect((await planOf(client)).view.credits).toEqual({ used: 3, limit: 100, left: 97 });
  });

  it("shows the new plan in the first answer after Stripe's event, and not before", async () => {
    const orgId = uniqueOrgId("plan");
    const client = await clientIn(orgId);
    const ids = { session: await recordCheckout(orgId, "pro"), subscription: stripeId("sub"), customer: stripeId("cus") };
    // A payment page is open, and nobody has paid.
    expect((await planOf(client)).view.plan).toEqual(FREE);
    await deliverEvent(paidEvent(ids));
    const { view, text } = await planOf(client);
    expect(view).toMatchObject({ plan: PRO, credits: { used: 0, limit: 5000, left: 5000 }, bigger_plans: [TEAM] });
    expect(text).toContain("Your company is on the Pro plan: $29 a month, 5,000 credits a month.");
  });

  it("says when a cancelled plan ends, and when a payment failed", async () => {
    const orgId = uniqueOrgId("plan");
    const client = await clientIn(orgId);
    await putOnPlan(orgId, "pro");
    const { subscription } = stripeIds(orgId);
    const end = seconds(10 * 86_400);
    await deliverEvent(subscriptionEvent({ id: subscription, cancelAt: end }, { created: seconds(-60) }));
    const day = dayName(new Date(end * 1000).toISOString().slice(0, 10));
    expect((await planOf(client)).view).toMatchObject({ plan: PRO, note: `It was cancelled and ends on ${day}. After that the company is on the Free plan.` });

    await deliverEvent(subscriptionEvent({ id: subscription, status: "past_due" }, { created: seconds(-30) }));
    expect((await planOf(client)).view).toMatchObject({ plan: PRO, note: expect.stringContaining("The last payment failed.") });
    await deliverEvent(subscriptionEvent({ id: subscription, status: "unpaid" }, { created: seconds(-10) }));
    expect((await planOf(client)).view).toMatchObject({ plan: FREE, note: expect.stringContaining("The payments failed") });
  });

  it("works the same for a company with a database of its own", async () => {
    const { orgId } = await newDedicatedCompany();
    expect((await planOf(await clientIn(orgId))).view).toMatchObject({ plan: TEAM, credits: { used: 0, limit: 25_000 } });
  });

  it("gives away none of Stripe's IDs, and no company's or person's", async () => {
    const orgId = uniqueOrgId("plan");
    await putOnPlan(orgId, "pro");
    const { text, view } = await planOf(await clientIn(orgId, "admin"));
    const answer = text + JSON.stringify(view);
    for (const id of Object.values(stripeIds(orgId))) expect(answer).not.toContain(id);
    expect(answer).not.toContain(orgId);
  });

  it("says to try again when the plan can't be read", async () => {
    const down: Send = (request) => {
      const broken = withDatabaseDown("HYPERDRIVE");
      return withEnv(broken, () =>
        worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), broken, createExecutionContext()),
      ) as Promise<Response>;
    };
    const { isError, text, structured } = await callOnce(await clientIn(uniqueOrgId("plan"), "member", down), "get_my_plan");
    expect(isError).toBe(true);
    expect(structured).toBeUndefined();
    expect(text).toMatch(/^The sales database isn't reachable right now\. Try again in a moment\. \(ref [0-9a-f-]{36}\)$/);
  }, 20_000);
});
