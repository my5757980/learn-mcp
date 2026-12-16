import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Buyer, type CheckoutEnv, openPortal, startPayment } from "../../src/billing/checkout";
import { plansAddress } from "../../src/billing/links";
import type { PlanStatus } from "../../src/billing/store";
import { StripeSetupError } from "../../src/billing/stripe";
import { MAX_CHANGES } from "../../src/state/limit";
import { userState } from "../../src/state/user-state-client";
import { stripeIds } from "../fixtures/plans";
import { type LogWatch, watchLogs } from "../helpers/events";
import { ownerClient, uniqueOrgId } from "../helpers/pg";
import { putOnPlan } from "../helpers/plans";
import { addMembership, removeMembership, setRole } from "../helpers/seed";
import { PORTAL_PAGE, checkoutPage, checkoutRows, deliverEvent, installStripeFake, paidEvent, planRow, seconds, stripeId } from "../helpers/stripe";
import { personIn } from "../helpers/tenancy";

// Step 20: starting a payment (src/billing/checkout.ts; specs/step-20-billing-and-distribution/spec.md,
// FR-007 to FR-010 and the billing test BT-1). The server's real Stripe library runs here against a fake of
// Stripe's API (test/helpers/stripe.ts), which keeps every request, so a test can check that Stripe was
// asked nothing. test/billing/plans-page.test.ts checks the same through the page itself.

const RETURN_TO = plansAddress(env);
const CREATE = "POST /v1/checkout/sessions";
const expire = (sessionId: string) => `POST /v1/checkout/sessions/${sessionId}/expire`;

let stripe: ReturnType<typeof installStripeFake>;
let logs: LogWatch;
beforeEach(() => {
  stripe = installStripeFake();
  logs = watchLogs();
});
afterEach(() => {
  stripe.restore();
  logs.restore();
});

/** A new company that never paid, and one of its people, ready to pay. */
async function buyerIn(role: "admin" | "member", orgId = uniqueOrgId("checkout")): Promise<Buyer> {
  const { identity } = await personIn(orgId, role);
  return { userId: identity.userId, orgId, companyName: "Al-Noor [Traders](https://example.com)", requestId: "test-checkout" };
}

/** Sets what Stripe last said about the company's subscription, as its event would. */
async function setStatus(orgId: string, status: PlanStatus, planId: string): Promise<void> {
  const owner = await ownerClient();
  try {
    await owner.query("UPDATE public.company_plans SET status = $2, plan_id = $3 WHERE org_id = $1", [orgId, status, planId]);
  } finally {
    await owner.end();
  }
}

describe("who may pay for a company", () => {
  it("a member who isn't an owner or admin tries to upgrade the company and is refused (BT-1)", async () => {
    const member = await buyerIn("member");
    expect(await startPayment(env, member, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "not_admin" });
    expect(await openPortal(env, member, RETURN_TO)).toEqual({ kind: "refused", why: "not_admin" });
    expect(stripe.asked).toEqual([]);
    expect(await checkoutRows(member.orgId)).toEqual([]);
    expect(await planRow(member.orgId)).toBeUndefined();
  });

  it("an admin of another company, a person with no company here, and a role this server doesn't know are refused too", async () => {
    const { orgId } = await buyerIn("admin");
    const outsider = await buyerIn("admin");
    expect(await startPayment(env, { ...outsider, orgId }, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "not_admin" });
    expect(await startPayment(env, { ...outsider, userId: "nobody" }, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "not_admin" });
    // The roles here are admin and member (step 4). A stray "owner" in the database grants nothing.
    await addMembership(outsider.userId, orgId, "owner");
    expect(await startPayment(env, { ...outsider, orgId }, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "not_admin" });
    expect(stripe.asked).toEqual([]);
  });

  it("an admin who was demoted or removed a moment ago is refused: the role is read now", async () => {
    const buyer = await buyerIn("admin");
    await setRole(buyer.userId, buyer.orgId, "member");
    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "not_admin" });
    await removeMembership(buyer.userId, buyer.orgId);
    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "not_admin" });
    expect(stripe.asked).toEqual([]);
  });

  it("an admin who has made too many changes in a minute waits", async () => {
    const buyer = await buyerIn("admin");
    for (let change = 0; change < MAX_CHANGES; change++) await userState(buyer).takeWriteSlot();
    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "too_many" });
    expect(stripe.asked).toEqual([]);
  });
});

describe("a new payment", () => {
  it("is made on the server, recorded against the company, and only then given its address", async () => {
    const buyer = await buyerIn("admin");
    const started = await startPayment(env, buyer, "pro", RETURN_TO);

    const [row, ...others] = await checkoutRows(buyer.orgId);
    expect(others).toEqual([]);
    expect(row).toMatchObject({ plan_id: "pro", created_by: buyer.userId, state: "open", subscription_id: null });
    expect(started).toEqual({ kind: "go", url: checkoutPage(row.session_id) });

    const fields = stripe.fieldsOf(CREATE);
    expect(fields).toMatchObject({
      mode: "subscription",
      "line_items[0][price]": "price_pro",
      "line_items[0][quantity]": "1",
      // Cards only: a card is paid or refused at once, so a session that is done is one that is paid.
      "allowed_payment_method_types[0]": "card",
      success_url: `${RETURN_TO}?paid=1`,
      cancel_url: RETURN_TO,
    });
    const minutes = (Number(fields.expires_at) * 1000 - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(55);
    expect(minutes).toBeLessThanOrEqual(60);
    // The company's name is shown, without what Stripe's page would turn into a link. Neither the
    // company's ID nor the person's goes to Stripe: our own record says whose session it is.
    expect(fields["custom_text[submit][message]"]).toBe("Stockroom Pro plan for Al-Noor Traders https://example.com.");
    expect(JSON.stringify(fields)).not.toContain(buyer.orgId);
    expect(JSON.stringify(fields)).not.toContain(buyer.userId);
    expect(logs.lines()).toContainEqual({ org: buyer.orgId, request: "test-checkout", event: "checkout.started", user: buyer.userId, plan: "pro" });
    // Nothing has changed yet. Only Stripe's event does that.
    expect(await planRow(buyer.orgId)).toBeUndefined();

    const ids = { session: row.session_id, subscription: stripeId("sub"), customer: stripeId("cus") };
    expect((await deliverEvent(paidEvent(ids))).status).toBe(200);
    expect(await planRow(buyer.orgId)).toMatchObject({ plan_id: "pro", status: "active", stripe_subscription_id: ids.subscription });
  });

  it("closes the company's earlier payment page first, so only the newest can be paid", async () => {
    const buyer = await buyerIn("admin");
    await startPayment(env, buyer, "pro", RETURN_TO);
    // Another admin of the same company chooses another plan.
    const colleague = { ...buyer, userId: (await personIn(buyer.orgId, "admin")).identity.userId };
    await startPayment(env, colleague, "team", RETURN_TO);

    const [first, second] = await checkoutRows(buyer.orgId);
    expect(first).toMatchObject({ plan_id: "pro", state: "closed", created_by: buyer.userId });
    expect(second).toMatchObject({ plan_id: "team", state: "open", created_by: colleague.userId });
    expect(stripe.sessions.get(first.session_id)).toBe("expired");
    expect(stripe.sessions.get(second.session_id)).toBe("open");
    expect(stripe.asked.indexOf(expire(first.session_id))).toBeLessThan(stripe.asked.lastIndexOf(CREATE));
  });

  it("isn't started while an earlier one was just paid and Stripe's event is on its way", async () => {
    const buyer = await buyerIn("admin");
    await startPayment(env, buyer, "pro", RETURN_TO);
    const [{ session_id: paid }] = await checkoutRows(buyer.orgId);
    stripe.sessions.set(paid, "complete");

    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "payment_on_its_way" });
    expect(stripe.asked.filter((what) => what === CREATE)).toHaveLength(1);
    // Still open in our records, so the event that is coming finds it.
    expect(await checkoutRows(buyer.orgId)).toMatchObject([{ session_id: paid, state: "open" }]);
  });

  it("isn't started either when Stripe's event about an earlier one never came, and the log says so", async () => {
    const buyer = await buyerIn("admin");
    await startPayment(env, buyer, "pro", RETURN_TO);
    const [{ session_id: paid }] = await checkoutRows(buyer.orgId);
    stripe.sessions.set(paid, "complete");
    const owner = await ownerClient();
    try {
      await owner.query("UPDATE public.checkout_sessions SET expires_at = now() - interval '1 day' WHERE session_id = $1", [paid]);
    } finally {
      await owner.end();
    }

    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "payment_unconfirmed" });
    expect(logs.lines()).toContainEqual({ org: buyer.orgId, request: "test-checkout", event: "checkout.paid_unconfirmed", session: paid });
    // Asking Stripe changed no plan. The event, once it is sent again (scripts/stripe-events.ts), does.
    expect(await planRow(buyer.orgId)).toBeUndefined();
    const ids = { session: paid, subscription: stripeId("sub"), customer: stripeId("cus") };
    expect((await deliverEvent(paidEvent(ids, { created: seconds(-86_400) }))).status).toBe(200);
    expect(await planRow(buyer.orgId)).toMatchObject({ plan_id: "pro", status: "active" });
  });

  it("is closed again when it can't be recorded, so nobody can pay for something we can't place", async () => {
    const buyer = await buyerIn("admin");
    // The table takes test-mode sessions only (migration 0021), so this one can't be saved.
    stripe.nextSession = ["cs", "live", "abc123"].join("_");
    await expect(startPayment(env, buyer, "pro", RETURN_TO)).rejects.toThrow();
    expect(stripe.sessions.get(stripe.nextSession)).toBe("expired");
    expect(await checkoutRows(buyer.orgId)).toEqual([]);
  });

  it("uses the same Stripe customer when the company has paid before", async () => {
    const buyer = await buyerIn("admin");
    await putOnPlan(buyer.orgId, "pro");
    await setStatus(buyer.orgId, "ended", "free");
    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toMatchObject({ kind: "go" });
    expect(stripe.fieldsOf(CREATE).customer).toBe(stripeIds(buyer.orgId).customer);
  });
});

describe("a company that has a subscription", () => {
  it("is told when it is on that plan already", async () => {
    const buyer = await buyerIn("admin");
    await putOnPlan(buyer.orgId, "pro");
    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "already_on_plan" });
    expect(stripe.asked).toEqual([]);
  });

  it("changes it in Stripe's portal, so it never pays for two", async () => {
    const buyer = await buyerIn("admin");
    await putOnPlan(buyer.orgId, "pro");
    expect(await startPayment(env, buyer, "team", RETURN_TO)).toEqual({ kind: "go", url: PORTAL_PAGE });
    const { customer, subscription } = stripeIds(buyer.orgId);
    expect(stripe.fieldsOf("POST /v1/billing_portal/sessions")).toEqual({
      customer,
      configuration: "bpc_ours",
      return_url: RETURN_TO,
      "flow_data[type]": "subscription_update",
      "flow_data[subscription_update][subscription]": subscription,
    });
    expect(stripe.asked).not.toContain(CREATE);
  });

  it.each([
    ["past_due", "pro"],
    ["unpaid", "free"],
  ] as const)("goes to the portal to change the card when it is %s", async (status, planId) => {
    const buyer = await buyerIn("admin");
    await putOnPlan(buyer.orgId, "pro");
    await setStatus(buyer.orgId, status, planId);
    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toEqual({ kind: "go", url: PORTAL_PAGE });
    expect(stripe.fieldsOf("POST /v1/billing_portal/sessions")).not.toHaveProperty("flow_data[type]");
    expect(stripe.asked).not.toContain(CREATE);
  });

  it("opens the portal for its own customer only", async () => {
    const buyer = await buyerIn("admin");
    expect(await openPortal(env, buyer, RETURN_TO)).toEqual({ kind: "refused", why: "never_paid" });
    expect(stripe.asked).toEqual([]);
    await putOnPlan(buyer.orgId, "team");
    expect(await openPortal(env, buyer, RETURN_TO)).toEqual({ kind: "go", url: PORTAL_PAGE });
    expect(stripe.fieldsOf("POST /v1/billing_portal/sessions").customer).toBe(stripeIds(buyer.orgId).customer);
  });
});

describe("after a move to another Stripe test account, which knows nothing of the payments in the old one", () => {
  it("a payment page that was left open there is over, so a new payment starts", async () => {
    const buyer = await buyerIn("admin");
    await startPayment(env, buyer, "pro", RETURN_TO);
    const [{ session_id: left }] = await checkoutRows(buyer.orgId);
    stripe.moved();

    expect(await startPayment(env, buyer, "team", RETURN_TO)).toMatchObject({ kind: "go" });
    expect(await checkoutRows(buyer.orgId)).toMatchObject([
      { session_id: left, state: "closed" },
      { plan_id: "team", state: "open" },
    ]);
  });

  it("a company whose plan there has ended pays as a new customer", async () => {
    const buyer = await buyerIn("admin");
    await putOnPlan(buyer.orgId, "pro");
    await setStatus(buyer.orgId, "ended", "free");
    stripe.moved();
    expect(await startPayment(env, buyer, "pro", RETURN_TO)).toMatchObject({ kind: "go" });
    const customers = stripe.calls.filter((call) => call.what === CREATE).map((call) => call.fields.customer);
    expect(customers).toEqual([stripeIds(buyer.orgId).customer, undefined]);
  });

  it("a company still on a plan from there has nothing to manage, and moves to another plan by paying anew", async () => {
    const buyer = await buyerIn("admin");
    await putOnPlan(buyer.orgId, "pro");
    stripe.moved();
    expect(await openPortal(env, buyer, RETURN_TO)).toEqual({ kind: "refused", why: "not_known_to_stripe" });

    const started = await startPayment(env, buyer, "team", RETURN_TO);
    const [{ session_id: session }] = (await checkoutRows(buyer.orgId)).filter((row) => row.state === "open");
    expect(started).toEqual({ kind: "go", url: checkoutPage(session) });
    // Until it is paid, the company keeps the plan it has.
    expect(await planRow(buyer.orgId)).toMatchObject({ plan_id: "pro", status: "active" });
    const ids = { session, subscription: stripeId("sub"), customer: stripeId("cus") };
    await deliverEvent(paidEvent(ids, { created: seconds(60) }));
    expect(await planRow(buyer.orgId)).toMatchObject({ plan_id: "team", stripe_customer_id: ids.customer, stripe_subscription_id: ids.subscription });
  });

  it("but a customer Stripe does know never gets a second subscription because of some other mistake", async () => {
    const buyer = await buyerIn("admin");
    await putOnPlan(buyer.orgId, "pro");
    // The portal's settings went missing between two requests: that says nothing about the customer.
    const missing = { error: { type: "invalid_request_error", code: "resource_missing", param: "configuration", message: "No such configuration." } };
    stripe.portalAnswer = () => Response.json(missing, { status: 400 });
    await expect(startPayment(env, buyer, "team", RETURN_TO)).rejects.toThrow();
    expect(stripe.asked).not.toContain(CREATE);
  });
});

describe("when Stripe isn't set up as this server needs", () => {
  it.each([
    ["no key yet", { STRIPE_SECRET_KEY: "change-me" }],
    ["no webhook secret yet", { STRIPE_WEBHOOK_SECRET: "change-me" }],
    ["a live key, which this server never uses", { STRIPE_SECRET_KEY: ["sk", "live", "abc123"].join("_") }],
  ])("starts nothing: %s", async (_what, missing) => {
    const buyer = await buyerIn("admin");
    const unready: CheckoutEnv = { ...env, ...missing };
    expect(await startPayment(unready, buyer, "pro", RETURN_TO)).toEqual({ kind: "refused", why: "not_set_up" });
    expect(await openPortal(unready, buyer, RETURN_TO)).toEqual({ kind: "refused", why: "not_set_up" });
    expect(stripe.asked).toEqual([]);
  });

  it("makes no payment page when Stripe's price is missing, or isn't the one our own page shows", async () => {
    const buyer = await buyerIn("admin");
    stripe.prices[0].unit_amount = 1900;
    await expect(startPayment(env, buyer, "pro", RETURN_TO)).rejects.toThrow(StripeSetupError);
    stripe.prices[0].unit_amount = 2900;
    stripe.prices[0].recurring.interval = "year";
    await expect(startPayment(env, buyer, "pro", RETURN_TO)).rejects.toThrow(StripeSetupError);
    stripe.prices.shift();
    await expect(startPayment(env, buyer, "pro", RETURN_TO)).rejects.toThrow(StripeSetupError);
    expect(stripe.asked).not.toContain(CREATE);
    expect(await checkoutRows(buyer.orgId)).toEqual([]);
  });

  it("opens no portal without the settings that list our plans", async () => {
    const buyer = await buyerIn("admin");
    await putOnPlan(buyer.orgId, "pro");
    stripe.portals = stripe.portals.slice(0, 1);
    await expect(startPayment(env, buyer, "team", RETURN_TO)).rejects.toThrow(StripeSetupError);
  });
});
