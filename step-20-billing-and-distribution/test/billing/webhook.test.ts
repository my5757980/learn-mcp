import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleStripeWebhook } from "../../src/billing/webhook";
import { sql } from "../../src/sales/db";
import { companyForCheckout, withSharedDatabase } from "../../src/tenancy/router";
import { type LogWatch, watchLogs } from "../helpers/events";
import { withDatabaseDown } from "../helpers/imports";
import { send } from "../helpers/oauth-flow";
import { uniqueOrgId } from "../helpers/pg";
import { putOnPlan } from "../helpers/plans";
import {
  type TestEvent,
  checkoutRows,
  deliverEvent,
  handledEvents,
  paidEvent,
  planRow,
  recordCheckout,
  seconds,
  signatureFor,
  stripeId,
  subscriptionEvent,
  webhookRequest,
} from "../helpers/stripe";

// Step 20: Stripe's webhook, the only way a plan changes (src/billing/webhook.ts, src/billing/store.ts;
// specs/step-20-billing-and-distribution/spec.md, FR-009 to FR-012 and the billing tests BT-2 to BT-4).
// Every event goes to the Worker's own address, signed as Stripe signs it, and the plan is read back from
// the database as its owner. No test reaches Stripe.

/** Each test's companies are new, and start on the free plan with no row. */
const newCompany = () => uniqueOrgId("billing");

/** A company that has just paid for a plan, with Stripe's IDs for it. `at` is when, in seconds. */
async function paidCompany(planId: "pro" | "team" = "pro", at = seconds(-3600)) {
  const orgId = newCompany();
  const ids = { session: await recordCheckout(orgId, planId), subscription: stripeId("sub"), customer: stripeId("cus") };
  const event = paidEvent(ids, { created: at });
  expect((await deliverEvent(event)).status).toBe(200);
  return { orgId, ids, event, at };
}

/** A subscription's price changed in Stripe's portal, at this second. */
const priceChange = (subscription: string, plan: "pro" | "team", created: number) =>
  subscriptionEvent({ id: subscription, price: `stockroom_${plan}_monthly` }, { created });

let logs: LogWatch;
beforeEach(() => {
  logs = watchLogs();
});
afterEach(() => logs.restore());

/** The webhook's own log lines so far. */
const webhookLines = () => logs.lines().filter((line) => line.event === "stripe.webhook");

describe("a paid Checkout session", () => {
  it("puts its company on the plan the session was made for, with Stripe's IDs", async () => {
    const orgId = newCompany();
    const ids = { session: await recordCheckout(orgId, "team"), subscription: stripeId("sub"), customer: stripeId("cus") };
    expect(await planRow(orgId)).toBeUndefined();

    const event = paidEvent(ids);
    expect((await deliverEvent(event)).status).toBe(200);
    expect(await planRow(orgId)).toMatchObject({
      plan_id: "team",
      status: "active",
      stripe_customer_id: ids.customer,
      stripe_subscription_id: ids.subscription,
      ends_at: null,
      last_event_at: new Date(event.created * 1000),
    });
    expect(await checkoutRows(orgId)).toEqual([
      { session_id: ids.session, plan_id: "team", created_by: "test_admin", state: "paid", subscription_id: ids.subscription },
    ]);
    expect(await handledEvents(orgId)).toEqual([{ event_id: event.id, outcome: "applied" }]);
  });

  it("recorded against company A can't change company B's plan, even when its metadata names B (BT-2)", async () => {
    const a = newCompany();
    const b = newCompany();
    await putOnPlan(b, "pro");
    const before = await planRow(b);
    const session = await recordCheckout(a, "pro");

    // Everything a person could have put in it names B and a bigger plan.
    const naming = { org_id: b, orgId: b, organization: b, company: b, plan: "team", plan_id: "team" };
    const event = paidEvent({ session, subscription: stripeId("sub"), customer: stripeId("cus") }, {}, {
      metadata: naming,
      client_reference_id: b,
      customer_details: { email: `admin@${b}.example`, name: b },
      custom_fields: [{ key: "company", text: { value: b } }],
    });
    expect((await deliverEvent(event)).status).toBe(200);

    expect(await planRow(a)).toMatchObject({ plan_id: "pro", status: "active" });
    expect(await planRow(b)).toEqual(before);
    expect(await handledEvents(b)).toHaveLength(1); // only the one its own plan came from
  });

  it("with a later event whose metadata names B still changes only A", async () => {
    const { orgId: a, ids, at } = await paidCompany("pro");
    const b = newCompany();
    const named = subscriptionEvent({ id: ids.subscription, price: "stockroom_team_monthly", metadata: { org_id: b, orgId: b } }, { created: at + 60 });
    expect((await deliverEvent(named)).status).toBe(200);
    expect(await planRow(a)).toMatchObject({ plan_id: "team" });
    expect(await planRow(b)).toBeUndefined();
  });

  it("that this server never made changes nothing, and Stripe isn't asked to send it again", async () => {
    const event = paidEvent({ session: stripeId("cs_test"), subscription: stripeId("sub"), customer: stripeId("cus") });
    expect((await deliverEvent(event)).status).toBe(200);
    expect(webhookLines()).toEqual([expect.objectContaining({ org: null, outcome: "unknown", stripe_event: event.id })]);
  });

  it("that isn't paid yet changes nothing", async () => {
    const orgId = newCompany();
    const ids = { session: await recordCheckout(orgId), subscription: stripeId("sub"), customer: stripeId("cus") };
    expect((await deliverEvent(paidEvent(ids, {}, { payment_status: "unpaid" }))).status).toBe(200);
    expect(await planRow(orgId)).toBeUndefined();
  });
});

describe("the same event, delivered more than once", () => {
  it("changes the plan once (BT-3)", async () => {
    const { orgId, event } = await paidCompany();
    const first = await planRow(orgId);

    expect((await deliverEvent(event)).status).toBe(200);
    expect(await planRow(orgId)).toEqual(first); // updated_at too: nothing was written
    expect(await handledEvents(orgId)).toEqual([{ event_id: event.id, outcome: "applied" }]);
    expect(webhookLines().map((line) => line.outcome)).toEqual(["applied", "repeat"]);
  });

  it("changes it once when five deliveries arrive at the same moment", async () => {
    const orgId = newCompany();
    const ids = { session: await recordCheckout(orgId), subscription: stripeId("sub"), customer: stripeId("cus") };
    const event = paidEvent(ids);
    const answers = await Promise.all(Array.from({ length: 5 }, () => deliverEvent(event)));
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 200, 200]);
    expect(webhookLines().map((line) => line.outcome).sort()).toEqual(["applied", "repeat", "repeat", "repeat", "repeat"]);
    expect(await handledEvents(orgId)).toHaveLength(1);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", status: "active" });
  });

  it("can't bring an old plan back after a newer change", async () => {
    const { orgId, ids, event, at } = await paidCompany("pro");
    await deliverEvent(priceChange(ids.subscription, "team", at + 60));
    await deliverEvent(event);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "team" });
  });
});

describe("an older event that arrives after a newer one", () => {
  it("doesn't undo it (BT-4)", async () => {
    const { orgId, ids, at } = await paidCompany("pro");
    const newer = priceChange(ids.subscription, "team", at + 120);
    const older = priceChange(ids.subscription, "pro", at + 60);

    expect((await deliverEvent(newer)).status).toBe(200);
    const after = await planRow(orgId);
    expect((await deliverEvent(older)).status).toBe(200);
    expect(await planRow(orgId)).toEqual(after);
    expect(after).toMatchObject({ plan_id: "team", last_event_at: new Date((at + 120) * 1000) });
    expect((await handledEvents(orgId)).slice(1)).toEqual([
      { event_id: newer.id, outcome: "applied" },
      { event_id: older.id, outcome: "older" },
    ]);
  });

  it("can't bring back a subscription that has ended, even from the same second", async () => {
    const { orgId, ids, at } = await paidCompany("pro");
    await deliverEvent(subscriptionEvent({ id: ids.subscription }, { created: at + 60 }, true));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "free", status: "ended" });

    await deliverEvent(priceChange(ids.subscription, "team", at + 30));
    await deliverEvent(priceChange(ids.subscription, "team", at + 60));
    // Nor can the payment that started it, should Stripe make a second event about the same session.
    await deliverEvent(paidEvent(ids, { created: at + 60 }));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "free", status: "ended" });
    expect(webhookLines().slice(2).map((line) => line.why ?? line.outcome)).toEqual(["already_ended", "already_ended", "already_ended"]);
  });

  it("still counts when it is from the same second as the one before, which Stripe's clock can't tell apart", async () => {
    const { orgId, ids, at } = await paidCompany("pro");
    await deliverEvent(priceChange(ids.subscription, "team", at));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "team" });
  });
});

describe("a subscription's later events", () => {
  it("keep the plan while Stripe tries the card again, end it when Stripe gives up, and bring it back once paid", async () => {
    const { orgId, ids, at } = await paidCompany("pro");
    const now = (status: string, after: number) => deliverEvent(subscriptionEvent({ id: ids.subscription, status }, { created: at + after }));
    await now("past_due", 10);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", status: "past_due" });
    await now("unpaid", 20);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "free", status: "unpaid", stripe_customer_id: ids.customer });
    await now("active", 30);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", status: "active" });
  });

  it("keep a cancelled plan until the day it ends, and then end it", async () => {
    const { orgId, ids, at } = await paidCompany("pro");
    const ends = seconds(14 * 86_400);
    await deliverEvent(subscriptionEvent({ id: ids.subscription, cancelAtPeriodEnd: true, periodEnd: ends }, { created: at + 10 }));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", status: "active", ends_at: new Date(ends * 1000) });

    // Changed their mind: the end is gone again.
    await deliverEvent(subscriptionEvent({ id: ids.subscription }, { created: at + 20 }));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", ends_at: null });

    await deliverEvent(subscriptionEvent({ id: ids.subscription, cancelAt: ends }, { created: at + 30 }));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", ends_at: new Date(ends * 1000) });
    await deliverEvent(subscriptionEvent({ id: ids.subscription }, { created: at + 40 }, true));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "free", status: "ended", ends_at: null });
  });

  it("change nothing for a price that isn't one of our plans", async () => {
    const { orgId, ids, at } = await paidCompany("pro");
    for (const [index, price] of [null, "someone_elses_price", "stockroom_gold_monthly", "stockroom_professional"].entries()) {
      expect((await deliverEvent(subscriptionEvent({ id: ids.subscription, price }, { created: at + 10 + index }))).status).toBe(200);
    }
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", status: "active" });
    expect(webhookLines().slice(1).map((line) => line.why)).toEqual(["unknown_price", "unknown_price", "unknown_price", "unknown_price"]);
  });

  it("keep the plan of a company that pays an older price of it, through a failed payment too", async () => {
    const { orgId, ids, at } = await paidCompany("pro");
    // The price list has another key for Pro by now. Stripe never changes the price a company already pays.
    const now = (status: string, after: number) =>
      deliverEvent(subscriptionEvent({ id: ids.subscription, status, price: "stockroom_pro_2025" }, { created: at + after }));
    await now("active", 10);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", status: "active" });
    await now("unpaid", 20);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "free", status: "unpaid" });
    await now("active", 30);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", status: "active" });
  });

  it("change nothing for a subscription the company had before", async () => {
    const { orgId, ids, at } = await paidCompany("pro");
    await deliverEvent(subscriptionEvent({ id: ids.subscription }, { created: at + 10 }, true));
    // The company buys again: a new session and a new subscription.
    const second = { session: await recordCheckout(orgId, "team"), subscription: stripeId("sub"), customer: ids.customer };
    await deliverEvent(paidEvent(second, { created: at + 20 }));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "team", stripe_subscription_id: second.subscription });

    await deliverEvent(subscriptionEvent({ id: ids.subscription }, { created: at + 30 }, true));
    expect(await planRow(orgId)).toMatchObject({ plan_id: "team", status: "active" });
    expect(webhookLines().at(-1)).toMatchObject({ outcome: "ignored", why: "another_subscription" });
    expect(logs.lines().filter((line) => line.event === "stripe.second_subscription")).toEqual([]);
  });

  it("are asked for again when they come before the payment they follow, and count once it is handled", async () => {
    const orgId = newCompany();
    const ids = { session: await recordCheckout(orgId, "pro"), subscription: stripeId("sub"), customer: stripeId("cus") };
    const early = priceChange(ids.subscription, "team", seconds(-10));
    expect((await deliverEvent(early)).status).toBe(503);
    expect(webhookLines()).toEqual([expect.objectContaining({ org: null, outcome: "too_early" })]);

    await deliverEvent(paidEvent(ids, { created: seconds(-20) }));
    expect((await deliverEvent(early)).status).toBe(200);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "team" });
    // A subscription to something else that this Stripe account sells is none of our business.
    expect((await deliverEvent(subscriptionEvent({ id: stripeId("sub"), price: "another_product" }))).status).toBe(200);
  });
});

describe("a company that paid twice", () => {
  it("is on the newer plan, and the log says that a person must look at it", async () => {
    const orgId = newCompany();
    const first = { session: await recordCheckout(orgId, "pro"), subscription: stripeId("sub"), customer: stripeId("cus") };
    const second = { session: await recordCheckout(orgId, "team"), subscription: stripeId("sub"), customer: stripeId("cus") };
    const newer = paidEvent(second, { created: seconds(-10) });
    await deliverEvent(newer);
    // The older payment's event comes late: it changes nothing, but somebody has paid for nothing.
    const older = paidEvent(first, { created: seconds(-20) });
    await deliverEvent(older);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "team", stripe_subscription_id: second.subscription });
    expect(logs.lines().filter((line) => line.event === "stripe.second_subscription")).toEqual([
      { org: orgId, request: expect.any(String), event: "stripe.second_subscription", stripe_event: older.id },
    ]);
  });
});

describe("a request that isn't Stripe's", () => {
  /** Sends a body as it is, with this signature header, and checks that nothing was believed. */
  async function refused(orgId: string, body: string, signature: string | null): Promise<void> {
    const headers = new Headers({ "Content-Type": "application/json" });
    if (signature !== null) headers.set("Stripe-Signature", signature);
    const answer = await send("/stripe/webhook", { method: "POST", headers, body });
    expect(answer.status).toBe(400);
    expect(await planRow(orgId)).toBeUndefined();
    expect(await handledEvents(orgId)).toEqual([]);
  }

  it("is refused: no signature, a wrong secret, a changed body, or a signature from ten minutes ago", async () => {
    const orgId = newCompany();
    const body = JSON.stringify(paidEvent({ session: await recordCheckout(orgId), subscription: stripeId("sub"), customer: stripeId("cus") }));
    await refused(orgId, body, null);
    await refused(orgId, body, "");
    await refused(orgId, body, "t=1,v1=00");
    await refused(orgId, body, await signatureFor(body, { secret: ["whsec", "SomebodyElses"].join("_") }));
    await refused(orgId, `${body} `, await signatureFor(body));
    await refused(orgId, body, await signatureFor(body, { time: seconds(-600) }));
    await refused(orgId, "not json", await signatureFor("not json"));
  });

  it("is refused when it says it is a live event: this server is in test mode only", async () => {
    const orgId = newCompany();
    const live = paidEvent({ session: await recordCheckout(orgId), subscription: stripeId("sub"), customer: stripeId("cus") }, { livemode: true });
    expect((await deliverEvent(live)).status).toBe(400);
    expect(await planRow(orgId)).toBeUndefined();
  });

  it("is refused when it is far bigger than any event of Stripe's", async () => {
    const body = JSON.stringify({ filler: "x".repeat(300 * 1024) });
    const answer = await send("/stripe/webhook", { method: "POST", headers: { "Stripe-Signature": await signatureFor(body) }, body });
    expect(answer.status).toBe(400);
  });

  it("gets 405 for anything but a POST, and 200 for a signed event that changes no plan", async () => {
    const get = await send("/stripe/webhook");
    expect(get.status).toBe(405);
    expect(get.headers.get("Allow")).toBe("POST");
    const invoice: TestEvent = { id: stripeId("evt"), object: "event", type: "invoice.paid", created: seconds(), livemode: false, data: { object: { id: "in_test" } } };
    expect((await deliverEvent(invoice)).status).toBe(200);
  });
});

describe("when something is missing", () => {
  it("answers 503 before Stripe is set up, and believes nothing", async () => {
    const orgId = newCompany();
    const event = paidEvent({ session: await recordCheckout(orgId), subscription: stripeId("sub"), customer: stripeId("cus") });
    for (const missing of [{ STRIPE_SECRET_KEY: "change-me" }, { STRIPE_WEBHOOK_SECRET: "change-me" }]) {
      expect((await handleStripeWebhook(await webhookRequest(event), { ...env, ...missing })).status).toBe(503);
    }
    expect(await planRow(orgId)).toBeUndefined();
  });

  it("answers 503 while the database is down, and handles the same event in full when it comes again", async () => {
    const orgId = newCompany();
    const event = paidEvent({ session: await recordCheckout(orgId), subscription: stripeId("sub"), customer: stripeId("cus") });
    expect((await handleStripeWebhook(await webhookRequest(event), withDatabaseDown("HYPERDRIVE"))).status).toBe(503);
    expect((await deliverEvent(event)).status).toBe(200);
    expect(await planRow(orgId)).toMatchObject({ plan_id: "pro", status: "active" });
  });
});

describe("the lookup from a payment to its company", () => {
  it("gives a company's ID and nothing else, by the session or the subscription it started", async () => {
    const { orgId, ids } = await paidCompany();
    expect(await companyForCheckout(env, ids.session, "test-lookup")).toBe(orgId);
    expect(await companyForCheckout(env, ids.subscription, "test-lookup")).toBe(orgId);
    for (const other of [stripeId("cs_test"), stripeId("sub"), ids.customer, orgId, "", "%"]) {
      expect(await companyForCheckout(env, other, "test-lookup"), other).toBeNull();
    }
  });

  it("is the only way past the rules: a company sees only its own sessions, events and plan", async () => {
    const { orgId: paid } = await paidCompany();
    const other = newCompany();
    const seen = await withSharedDatabase({ orgId: other, requestId: "test-lookup" }, env, async ({ query }) => [
      await query(sql`SELECT org_id FROM public.checkout_sessions WHERE $1::text IS NOT NULL`),
      await query(sql`SELECT org_id FROM public.stripe_events WHERE $1::text IS NOT NULL`),
      await query(sql`SELECT org_id FROM public.company_plans WHERE $1::text IS NOT NULL`),
      await query(sql`SELECT org_id FROM public.company_plans WHERE org_id = $2 AND $1::text IS NOT NULL`, paid),
    ]);
    expect(seen).toEqual([[], [], [], []]);
  });
});

describe("the log", () => {
  it("has one line for each delivery, with IDs and outcomes and nothing about a person", async () => {
    const orgId = newCompany();
    const ids = { session: await recordCheckout(orgId), subscription: stripeId("sub"), customer: stripeId("cus") };
    const event = paidEvent(ids, {}, { customer_details: { email: "buyer@example.com", name: "Amna Buyer" } });
    await deliverEvent(event);
    expect(webhookLines()).toEqual([
      { org: orgId, request: expect.any(String), event: "stripe.webhook", outcome: "applied", stripe_event: event.id, type: "checkout.session.completed", plan: "pro", status: "active" },
    ]);
    expect(JSON.stringify(logs.lines())).not.toMatch(/buyer@|Amna/);
  });
});
