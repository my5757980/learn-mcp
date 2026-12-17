// Step 20: starting a payment (specs/step-20-billing-and-distribution/plan.md, decisions 5 and 8).
//
// Only the plans page calls this (src/billing/plans-routes.ts), for the person signed in there and a
// company from their own memberships. The order matters:
//
// 1. Their role, read from D1 now: only an admin pays for the company. Nothing was asked of Stripe yet.
// 2. A company that already has a subscription goes to Stripe's customer portal and changes it there, so
//    it can never end up paying for two. If this Stripe account doesn't know the company (the server was
//    moved to a new test account), nobody is paying there, and it starts anew.
// 3. The company's other payment pages are closed first, so only the newest can be paid.
// 4. The new session is saved against the company before anyone sees its address. That record, and
//    nothing in Stripe's events, is how the webhook knows whose payment it was. If it can't be saved, the
//    session is closed again, because a payment nobody can place must not happen.
//
// Nothing here changes a plan. Only Stripe's signed event does (src/billing/webhook.ts).

import { lookupRole } from "../auth/companies";
import type { UserState } from "../state/user-state";
import { userState } from "../state/user-state-client";
import { type SharedDatabaseEnv, withSharedDatabase } from "../tenancy/router";
import { closeCheckout, type CompanyPlan, listPlans, openCheckouts, type PaidPlanId, readCompanyPlan, saveCheckout } from "./store";
import { type Payments, type StripeEnv, paymentsReady, stripePayments } from "./stripe";

/** Who is paying, and for which company. Both come from the signed-in session, never from a tool. */
export interface Buyer {
  userId: string;
  orgId: string;
  companyName: string;
  requestId: string;
}

/** Where a payment leads: to Stripe's page, or nowhere, with the reason. */
export type PaymentStart =
  | { kind: "go"; url: string }
  | {
      kind: "refused";
      why: "not_admin" | "too_many" | "not_set_up" | "already_on_plan" | "payment_on_its_way" | "payment_unconfirmed" | "never_paid" | "not_known_to_stripe";
    };

/** What starting a payment needs from the Worker. */
export interface CheckoutEnv extends SharedDatabaseEnv, StripeEnv {
  DB: D1Database;
  USER_STATE: DurableObjectNamespace<UserState>;
}

/** A subscription that is still there, paid up or not. Such a company changes it, and never buys another. */
const hasSubscription = ({ status }: CompanyPlan) => status === "active" || status === "past_due" || status === "unpaid";

/** The checks before anything is asked of Stripe: the role now, then step 11's limit on changes. */
async function refusal(env: CheckoutEnv, buyer: Buyer, payments: Payments | null): Promise<PaymentStart | null> {
  if ((await lookupRole(env.DB, buyer.userId, buyer.orgId)) !== "admin") return { kind: "refused", why: "not_admin" };
  if (payments === null) return { kind: "refused", why: "not_set_up" };
  const slot = await userState(buyer, env.USER_STATE).takeWriteSlot();
  return slot.allowed ? null : { kind: "refused", why: "too_many" };
}

/** Stripe, when it is set up. A test passes its own stand-in instead. */
export function paymentsFrom(env: StripeEnv): Payments | null {
  return paymentsReady(env) ? stripePayments(env) : null;
}

/** Starts the payment for one plan, and gives the address of Stripe's page to send the person to. */
export async function startPayment(
  env: CheckoutEnv,
  buyer: Buyer,
  planId: PaidPlanId,
  returnUrl: string,
  payments: Payments | null = paymentsFrom(env),
): Promise<PaymentStart> {
  const refused = await refusal(env, buyer, payments);
  if (refused !== null || payments === null) return refused ?? { kind: "refused", why: "not_set_up" };

  const { company, plan, open } = await withSharedDatabase(buyer, env, async (db) => ({
    company: await readCompanyPlan(db),
    plan: (await listPlans(db)).find((one) => one.id === planId),
    open: await openCheckouts(db),
  }));
  if (plan === undefined) throw new Error(`The plan ${planId} isn't in the price list.`);

  if (hasSubscription(company)) {
    if (company.status === "active" && company.plan.id === plan.id) return { kind: "refused", why: "already_on_plan" };
    const url = await portal(payments, company, returnUrl, company.status === "active");
    if (url !== null) return { kind: "go", url };
  }

  for (const { sessionId, pastItsTime } of open) {
    // Paid, and Stripe's event isn't here yet: a second payment would be a mistake.
    if ((await payments.endCheckout(sessionId)) === "paid") return unconfirmed(buyer, sessionId, pastItsTime);
    await withSharedDatabase(buyer, env, (db) => closeCheckout(db, sessionId), "write");
  }

  const session = await payments.createCheckout({ plan, companyName: buyer.companyName, customerId: company.customerId, returnUrl });
  try {
    const record = { sessionId: session.sessionId, planId, createdBy: buyer.userId, expiresAt: session.expiresAt };
    await withSharedDatabase(buyer, env, (db) => saveCheckout(db, record), "write");
  } catch (error) {
    await payments.endCheckout(session.sessionId).catch(() => {});
    throw error;
  }
  console.log(JSON.stringify({ org: buyer.orgId, request: buyer.requestId, event: "checkout.started", user: buyer.userId, plan: planId }));
  return { kind: "go", url: session.url };
}

/**
 * A session that was paid while our records still call it open. Stripe's event is usually a moment behind. If
 * the page's whole hour has passed the event is lost, and waiting won't help: the log says so, and the setup
 * sends lost events again (OBSERVABILITY.md). The plan isn't changed here, because only the webhook does that.
 */
function unconfirmed(buyer: Buyer, sessionId: string, pastItsTime: boolean): PaymentStart {
  if (!pastItsTime) return { kind: "refused", why: "payment_on_its_way" };
  console.error(JSON.stringify({ org: buyer.orgId, request: buyer.requestId, event: "checkout.paid_unconfirmed", session: sessionId }));
  return { kind: "refused", why: "payment_unconfirmed" };
}

/** Opens Stripe's customer portal, where an admin changes the plan or the card, or cancels. */
export async function openPortal(
  env: CheckoutEnv,
  buyer: Buyer,
  returnUrl: string,
  payments: Payments | null = paymentsFrom(env),
): Promise<PaymentStart> {
  const refused = await refusal(env, buyer, payments);
  if (refused !== null || payments === null) return refused ?? { kind: "refused", why: "not_set_up" };
  const company = await withSharedDatabase(buyer, env, readCompanyPlan);
  if (company.customerId === null) return { kind: "refused", why: "never_paid" };
  const url = await portal(payments, company, returnUrl, false);
  return url === null ? { kind: "refused", why: "not_known_to_stripe" } : { kind: "go", url };
}

/**
 * The portal's address for this company's own customer, straight on the plan change when one is wanted. Null
 * when Stripe doesn't know the customer.
 */
async function portal(payments: Payments, company: CompanyPlan, returnUrl: string, changePlan: boolean): Promise<string | null> {
  if (company.customerId === null) throw new Error("A company with a subscription has no Stripe customer.");
  return payments.openPortal({ customerId: company.customerId, changeSubscription: changePlan ? company.subscriptionId : null, returnUrl });
}
