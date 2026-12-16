// Step 20: the plans, each company's plan, its Checkout sessions and the Stripe events already handled
// (db/migrations/0021_plans.sql; specs/step-20-billing-and-distribution/plan.md, decisions 3, 6 and 7).
//
// Every function runs inside one transaction on the shared database with the company already set
// (withSharedDatabase in src/tenancy/router.ts), so row-level security keeps each company to its own
// rows here as everywhere else. ARCHITECTURE.md, R8: this is the only file that writes these tables, and
// only the webhook (src/billing/webhook.ts) calls applyPlanEvent, the one function that changes a plan.

import { type TenantDb, sql } from "../sales/db";

/** The plans' IDs, smallest first. migration 0021 has their names, prices and credits. */
export const PLAN_IDS = ["free", "pro", "team"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

/** The plans a company can buy. */
export const PAID_PLAN_IDS = ["pro", "team"] as const;
export type PaidPlanId = (typeof PAID_PLAN_IDS)[number];

/**
 * The plan that a price is for, from the price's lookup key: every key is stockroom_<plan>_ and then anything
 * (migration 0021). When a plan gets a new price the old one keeps its key, so a company that still pays it
 * stays on its plan (BILLING.md, "Changing a price").
 */
export function planOfPrice(lookupKey: string | null): PaidPlanId | null {
  return PAID_PLAN_IDS.find((id) => lookupKey?.startsWith(`stockroom_${id}_`)) ?? null;
}

/** One plan, as the price list has it. */
export interface Plan {
  id: PlanId;
  /** The order of the plans: a higher rank is a bigger plan. */
  rank: number;
  name: string;
  monthlyPriceCents: number;
  monthlyCredits: number;
  /** The name Stripe's price is found by; null for the free plan. */
  priceLookupKey: string | null;
}

/** What Stripe says about a company's subscription, in our own words (migration 0021). */
export type PlanStatus = "none" | "active" | "past_due" | "unpaid" | "ended";

/** The plan a company is on now, with Stripe's state of it. */
export interface CompanyPlan {
  plan: Plan;
  status: PlanStatus;
  /** Stripe's own IDs, once the company has paid: for the customer portal, never for the chat. */
  customerId: string | null;
  subscriptionId: string | null;
  /** When a cancelled subscription will end; the plan stays until then. */
  endsAt: Date | null;
}

type PlanRow = {
  plan_id: PlanId;
  rank: number;
  name: string;
  monthly_price_cents: number;
  monthly_credits: number;
  price_lookup_key: string | null;
};

const planFrom = (row: PlanRow): Plan => ({
  id: row.plan_id,
  rank: row.rank,
  name: row.name,
  monthlyPriceCents: row.monthly_price_cents,
  monthlyCredits: row.monthly_credits,
  priceLookupKey: row.price_lookup_key,
});

/** The company's plan, or the free plan for a company with no row. One row, always. */
const CURRENT_PLAN = sql`
  SELECT p.plan_id, p.rank, p.name, p.monthly_price_cents, p.monthly_credits, p.price_lookup_key,
    COALESCE(c.status, 'none') AS status, c.stripe_customer_id, c.stripe_subscription_id, c.ends_at
  FROM (SELECT $1::text AS org_id) AS company
  LEFT JOIN public.company_plans AS c ON c.org_id = company.org_id
  JOIN public.plans AS p ON p.plan_id = COALESCE(c.plan_id, 'free')`;

/** The company's plan now. */
export async function readCompanyPlan(db: TenantDb): Promise<CompanyPlan> {
  const [row] = await db.query<
    PlanRow & { status: PlanStatus; stripe_customer_id: string | null; stripe_subscription_id: string | null; ends_at: Date | null }
  >(CURRENT_PLAN);
  return {
    plan: planFrom(row),
    status: row.status,
    customerId: row.stripe_customer_id,
    subscriptionId: row.stripe_subscription_id,
    endsAt: row.ends_at,
  };
}

/** The price list, the same for every company. It names no company, so it is a catalog read. */
const ALL_PLANS = sql`
  SELECT plan_id, rank, name, monthly_price_cents, monthly_credits, price_lookup_key FROM public.plans ORDER BY rank`;

/** Every plan, smallest first. */
export async function listPlans(db: TenantDb): Promise<Plan[]> {
  return (await db.catalog<PlanRow>(ALL_PLANS)).map(planFrom);
}

// ---- Checkout sessions: made by the server, and saved before anyone sees their link ----

/** $2 the session, $3 the plan, $4 who started it, $5 when Stripe closes it. */
const INSERT_SESSION = sql`
  INSERT INTO public.checkout_sessions (org_id, session_id, plan_id, created_by, expires_at)
  VALUES ($1, $2, $3, $4, $5)`;

/** A new Checkout session, as src/billing/checkout.ts made it with Stripe. */
export interface NewCheckout {
  sessionId: string;
  planId: PaidPlanId;
  createdBy: string;
  expiresAt: Date;
}

/** Records the session against the company. Only then may its link be shown (plan.md, decision 6). */
export async function saveCheckout(db: TenantDb, checkout: NewCheckout): Promise<void> {
  await db.query(INSERT_SESSION, checkout.sessionId, checkout.planId, checkout.createdBy, checkout.expiresAt);
}

/**
 * The company's sessions we don't know the end of, oldest first. One past its time is listed too: it may
 * have been paid without Stripe's event reaching us, and only Stripe can say.
 */
const OPEN_SESSIONS = sql`
  SELECT session_id, expires_at < now() AS past_its_time FROM public.checkout_sessions
  WHERE org_id = $1 AND state = 'open'
  ORDER BY created_at, session_id`;

/** The company's Checkout sessions to end before a new one is made. */
export async function openCheckouts(db: TenantDb): Promise<{ sessionId: string; pastItsTime: boolean }[]> {
  const rows = await db.query<{ session_id: string; past_its_time: boolean }>(OPEN_SESSIONS);
  return rows.map((row) => ({ sessionId: row.session_id, pastItsTime: row.past_its_time }));
}

/** $2 the session. A session that was paid meanwhile stays paid. */
const CLOSE_SESSION = sql`
  UPDATE public.checkout_sessions SET state = 'closed'
  WHERE org_id = $1 AND session_id = $2 AND state = 'open'`;

/** Marks a session closed, once Stripe has ended it. */
export async function closeCheckout(db: TenantDb, sessionId: string): Promise<void> {
  await db.query(CLOSE_SESSION, sessionId);
}

// ---- Changing a plan: only from a Stripe event ----

/** What a Stripe event says, in our own words. src/billing/webhook.ts makes it, after the signature check. */
export type PlanEvent = {
  /** Stripe's event ID: each one is handled once. */
  id: string;
  type: string;
  /** When Stripe made the event, to the second. */
  createdAt: Date;
} & (
  | {
      /** A Checkout session was paid. Which plan it was for comes from our own record of the session. */
      kind: "paid";
      sessionId: string;
      subscriptionId: string;
      customerId: string;
    }
  | {
      /** A subscription changed, or ended. */
      kind: "subscription";
      subscriptionId: string;
      status: Exclude<PlanStatus, "none">;
      /** The lookup key of the price it is on now; null when the price has none. */
      priceLookupKey: string | null;
      /** When it will end, if it was cancelled. */
      endsAt: Date | null;
    }
);

/** What an event did. Only `applied` changed the plan. */
export type PlanEventOutcome =
  /** `second`: the company has paid for two subscriptions, which a person must look at. */
  | { outcome: "applied"; plan: PlanId; status: PlanStatus; second?: true }
  /** Handled before: the same event, delivered again. */
  | { outcome: "repeat" }
  /** Older than the change already applied. */
  | { outcome: "older"; second?: true }
  | { outcome: "ignored"; why: "unknown_session" | "another_subscription" | "already_ended" | "unknown_price" };

/** Makes sure the company has a row to lock. A new row says what no row says: the free plan, never paid. */
const ENSURE_ROW = sql`
  INSERT INTO public.company_plans (org_id) VALUES ($1) ON CONFLICT (org_id) DO NOTHING`;

/** Held until the transaction ends, so two events for one company take turns. */
const LOCK_ROW = sql`
  SELECT status, stripe_subscription_id, last_event_at FROM public.company_plans WHERE org_id = $1 FOR UPDATE`;

/** $2 the event. */
const EVENT_HANDLED = sql`
  SELECT 1 AS found FROM public.stripe_events WHERE org_id = $1 AND event_id = $2`;

/** $2 the event, $3 its type, $4 when Stripe made it, $5 what was done. */
const RECORD_EVENT = sql`
  INSERT INTO public.stripe_events (org_id, event_id, type, created_at, outcome) VALUES ($1, $2, $3, $4, $5)`;

/** $2 the session: the plan it was made for. */
const SESSION_PLAN = sql`
  SELECT plan_id FROM public.checkout_sessions WHERE org_id = $1 AND session_id = $2`;

/** $2 the session, $3 the subscription it started, which later events name instead of the session. */
const MARK_SESSION_PAID = sql`
  UPDATE public.checkout_sessions SET state = 'paid', subscription_id = $3
  WHERE org_id = $1 AND session_id = $2 AND subscription_id IS NULL`;

/** $2 the plan, $3 the status, $4 the customer (kept when null), $5 the subscription, $6 its end, $7 the event's time. */
const CHANGE_PLAN = sql`
  UPDATE public.company_plans
  SET plan_id = $2, status = $3, stripe_customer_id = COALESCE($4, stripe_customer_id), stripe_subscription_id = $5,
    ends_at = $6, last_event_at = $7, updated_at = now()
  WHERE org_id = $1`;

type LockedRow = { status: PlanStatus; stripe_subscription_id: string | null; last_event_at: Date | null };

/**
 * Changes the company's plan as one Stripe event says, at most once. Everything happens in one
 * transaction, under the lock of the company's row:
 *
 * 1. an event ID already recorded changes nothing (Stripe delivers an event at least once);
 * 2. an event older than the change already applied changes nothing (Stripe promises no order);
 * 3. otherwise the plan changes, and the event's ID is recorded with it. Both are saved, or neither is,
 *    so an event that failed halfway is handled in full when Stripe sends it again.
 *
 * The company isn't a parameter: it is the one this transaction was opened for, which the webhook found
 * from our own record of the Checkout session.
 */
export async function applyPlanEvent(db: TenantDb, event: PlanEvent): Promise<PlanEventOutcome> {
  await db.query(ENSURE_ROW);
  const [row] = await db.query<LockedRow>(LOCK_ROW);
  if ((await db.query(EVENT_HANDLED, event.id)).length > 0) return { outcome: "repeat" };

  const result = await decide(db, row, event);
  await db.query(RECORD_EVENT, event.id, event.type, event.createdAt, result.outcome);
  return result;
}

/** What the event does to the company's row, done under its lock. */
async function decide(db: TenantDb, row: LockedRow, event: PlanEvent): Promise<Exclude<PlanEventOutcome, { outcome: "repeat" }>> {
  const older = row.last_event_at !== null && event.createdAt < row.last_event_at;

  if (event.kind === "paid") {
    const [session] = await db.query<{ plan_id: PaidPlanId }>(SESSION_PLAN, event.sessionId);
    if (session === undefined) return { outcome: "ignored", why: "unknown_session" };
    // Recorded whatever comes next, so that later events about this subscription find the company.
    await db.query(MARK_SESSION_PAID, event.sessionId, event.subscriptionId);
    const another = row.stripe_subscription_id !== null && row.stripe_subscription_id !== event.subscriptionId;
    // An older payment changes nothing either. If it paid for another subscription than the one that
    // decides the plan, somebody has paid for nothing, and only a person can put that right.
    if (older) return { outcome: "older", ...(another ? { second: true } : {}) };
    // Ended is final, also for its own payment's event from the same second. Paying again starts a new one.
    if (!another && row.status === "ended") return { outcome: "ignored", why: "already_ended" };
    await db.query(CHANGE_PLAN, session.plan_id, "active", event.customerId, event.subscriptionId, null, event.createdAt);
    return { outcome: "applied", plan: session.plan_id, status: "active", ...(another && row.status !== "ended" ? { second: true } : {}) };
  }

  // The company may have had an earlier subscription. Only the current one decides the plan.
  if (event.subscriptionId !== row.stripe_subscription_id) return { outcome: "ignored", why: "another_subscription" };
  // Ended is final: an event from the same second can't bring a subscription back.
  if (row.status === "ended") return { outcome: "ignored", why: "already_ended" };
  if (older) return { outcome: "older" };

  let plan: PlanId = "free";
  if (event.status === "active" || event.status === "past_due") {
    const paid = planOfPrice(event.priceLookupKey);
    if (paid === null) return { outcome: "ignored", why: "unknown_price" };
    plan = paid;
  }
  await db.query(CHANGE_PLAN, plan, event.status, null, event.subscriptionId, event.status === "ended" ? null : event.endsAt, event.createdAt);
  return { outcome: "applied", plan, status: event.status };
}
