import { env } from "cloudflare:workers";
import { vi } from "vitest";
import { type PaidPlanId, saveCheckout } from "../../src/billing/store";
import { PORTAL_MARK, WEBHOOK_PATH } from "../../src/billing/stripe";
import { withSharedDatabase } from "../../src/tenancy/router";
import { send } from "./oauth-flow";
import { ownerClient } from "./pg";

// Step 20: a stand-in for Stripe, so no test reaches it (specs/step-20-billing-and-distribution/
// tasks.md, T011). Two halves:
//
// - hearing from Stripe: events as Stripe sends them, signed with the test's own webhook secret. The
//   signature is made here with WebCrypto, apart from Stripe's library, so a mistake in how the server
//   checks it can't be matched by the same mistake here.
// - asking Stripe: a fake of the few API calls src/billing/stripe.ts makes, put in place of the Worker's
//   fetch. The server's real Stripe library talks to it, so its requests are checked too.

/** A new ID as Stripe writes one: a prefix and letters and digits. */
export function stripeId(prefix: "cs_test" | "sub" | "cus" | "evt" | "price" | "bpc"): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

/** Seconds since 1970, as Stripe gives every time. `offset` moves it. */
export function seconds(offset = 0): number {
  return Math.floor(Date.now() / 1000) + offset;
}

// ---- Hearing from Stripe ----

/** An event's envelope; `data.object` is what it is about. */
export interface TestEvent {
  id: string;
  object: "event";
  type: string;
  created: number;
  livemode: boolean;
  data: { object: Record<string, unknown> };
}

type Envelope = Partial<Pick<TestEvent, "id" | "created" | "livemode">>;

function event(type: string, object: Record<string, unknown>, { id = stripeId("evt"), created = seconds(), livemode = false }: Envelope): TestEvent {
  return { id, object: "event", type, created, livemode, data: { object } };
}

/** "checkout.session.completed": a Checkout session was paid. `more` adds to the session, such as metadata. */
export function paidEvent(
  ids: { session: string; subscription: string; customer: string },
  envelope: Envelope = {},
  more: Record<string, unknown> = {},
): TestEvent {
  const { session, subscription, customer } = ids;
  return event(
    "checkout.session.completed",
    { id: session, object: "checkout.session", mode: "subscription", payment_status: "paid", status: "complete", subscription, customer, metadata: {}, ...more },
    envelope,
  );
}

/** What a subscription is now, for the events below. */
export interface SubscriptionNow {
  id: string;
  /** Stripe's own status; "active" unless given. */
  status?: string;
  /** The lookup key of its price, or null for a price without one. */
  price?: string | null;
  cancelAt?: number | null;
  /** Set to end when the period that is paid for ends. */
  cancelAtPeriodEnd?: boolean;
  periodEnd?: number;
  metadata?: Record<string, string>;
}

/** "customer.subscription.updated", or with `ended` "customer.subscription.deleted". */
export function subscriptionEvent(now: SubscriptionNow, envelope: Envelope = {}, ended = false): TestEvent {
  const { id, status = "active", price = "stockroom_pro_monthly", cancelAt = null, cancelAtPeriodEnd = false, periodEnd = seconds(20 * 86_400), metadata = {} } = now;
  return event(
    ended ? "customer.subscription.deleted" : "customer.subscription.updated",
    {
      id,
      object: "subscription",
      status: ended ? "canceled" : status,
      cancel_at: cancelAt,
      cancel_at_period_end: cancelAtPeriodEnd,
      metadata,
      items: { object: "list", data: [{ id: "si_test", object: "subscription_item", current_period_end: periodEnd, price: { id: "price_test", object: "price", lookup_key: price } }] },
    },
    envelope,
  );
}

/** Stripe's signature header for a body: an HMAC-SHA256, in hex, of `<time>.<body>` with the whole secret as the key. */
export async function signatureFor(body: string, { secret = env.STRIPE_WEBHOOK_SECRET, time = seconds() } = {}): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(`${time}.${body}`)));
  return `t=${time},v1=${[...mac].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

/** One delivery of an event, signed, as a request to the webhook. */
export async function webhookRequest(sent: TestEvent): Promise<Request> {
  const body = JSON.stringify(sent);
  return new Request(new URL(WEBHOOK_PATH, env.BETTER_AUTH_URL), {
    method: "POST",
    headers: { "Content-Type": "application/json", "Stripe-Signature": await signatureFor(body) },
    body,
  });
}

/** Delivers an event to the Worker's webhook, signed, as Stripe does. */
export async function deliverEvent(sent: TestEvent): Promise<Response> {
  const body = JSON.stringify(sent);
  return send(WEBHOOK_PATH, { method: "POST", headers: { "Content-Type": "application/json", "Stripe-Signature": await signatureFor(body) }, body });
}

// ---- What the database holds ----

/** Records a Checkout session for the company, as src/billing/checkout.ts does after making one. */
export async function recordCheckout(orgId: string, planId: PaidPlanId = "pro", sessionId = stripeId("cs_test")): Promise<string> {
  const record = { sessionId, planId, createdBy: "test_admin", expiresAt: new Date(Date.now() + 3_600_000) };
  await withSharedDatabase({ orgId, requestId: "test-checkout" }, env, (db) => saveCheckout(db, record), "write");
  return sessionId;
}

/** A company's row in company_plans, as its owner reads it, or undefined when it never paid. */
export async function planRow(orgId: string) {
  const owner = await ownerClient();
  try {
    const { rows } = await owner.query(
      `SELECT plan_id, status, stripe_customer_id, stripe_subscription_id, ends_at, last_event_at, updated_at
         FROM public.company_plans WHERE org_id = $1`,
      [orgId],
    );
    return rows[0] as
      | {
          plan_id: string;
          status: string;
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          ends_at: Date | null;
          last_event_at: Date | null;
          updated_at: Date;
        }
      | undefined;
  } finally {
    await owner.end();
  }
}

/** The company's handled events, by the order they arrived. */
export async function handledEvents(orgId: string): Promise<{ event_id: string; outcome: string }[]> {
  const owner = await ownerClient();
  try {
    const { rows } = await owner.query("SELECT event_id, outcome FROM public.stripe_events WHERE org_id = $1 ORDER BY received_at", [orgId]);
    return rows as { event_id: string; outcome: string }[];
  } finally {
    await owner.end();
  }
}

/** The company's Checkout sessions, oldest first. */
export async function checkoutRows(orgId: string): Promise<{ session_id: string; plan_id: string; created_by: string; state: string; subscription_id: string | null }[]> {
  const owner = await ownerClient();
  try {
    const { rows } = await owner.query(
      "SELECT session_id, plan_id, created_by, state, subscription_id FROM public.checkout_sessions WHERE org_id = $1 ORDER BY created_at, session_id",
      [orgId],
    );
    return rows as { session_id: string; plan_id: string; created_by: string; state: string; subscription_id: string | null }[];
  } finally {
    await owner.end();
  }
}

// ---- Asking Stripe ----

/** One request Stripe got: what was asked, and the form's fields. */
export interface StripeCall {
  /** Such as "POST /v1/checkout/sessions". */
  what: string;
  fields: Record<string, string>;
}

/** A fake Stripe account with the two prices and the portal settings that `npm run stripe:setup` makes. */
export class StripeFake {
  /** Every request, in order. */
  readonly calls: StripeCall[] = [];
  /** The payment pages it made or was told about, and what became of each. */
  readonly sessions = new Map<string, "open" | "complete" | "expired">();
  readonly prices = [
    { id: "price_pro", lookup_key: "stockroom_pro_monthly", unit_amount: 2900, currency: "usd", recurring: { interval: "month" } },
    { id: "price_team", lookup_key: "stockroom_team_monthly", unit_amount: 9900, currency: "usd", recurring: { interval: "month" } },
  ];
  portals: { id: string; metadata: Record<string, string> }[] = [
    { id: "bpc_default", metadata: {} },
    { id: "bpc_ours", metadata: { [PORTAL_MARK.key]: PORTAL_MARK.value } },
  ];
  /** The next session's ID, when a test wants a special one. */
  nextSession: string | undefined;
  /** True while Stripe can't be reached at all. */
  down = false;
  /** What opening the portal answers, when a test wants something else than its page. */
  portalAnswer: (() => Response) | undefined;
  /** False once the server was moved here from another account: then every customer it names is unknown. */
  private knowsCustomers = true;

  /** What the server finds after a move to a new test account, as when a sandbox ended: none of its payments. */
  moved(): void {
    this.sessions.clear();
    this.knowsCustomers = false;
  }

  /** What was asked, in order, with each session's ID. */
  get asked(): string[] {
    return this.calls.map((call) => call.what);
  }

  /** The fields of the one call to `what`. */
  fieldsOf(what: string): Record<string, string> {
    const found = this.calls.filter((call) => call.what === what);
    if (found.length !== 1) throw new Error(`Stripe got ${found.length} calls to ${what}.`);
    return found[0].fields;
  }

  readonly fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.origin !== "https://api.stripe.com") throw new Error(`A test reached for ${url.origin}.`);
    if (this.down) throw new TypeError("Network connection lost.");
    const what = `${request.method} ${url.pathname}`;
    const fields = Object.fromEntries(request.method === "POST" ? new URLSearchParams(await request.text()) : url.searchParams);
    this.calls.push({ what, fields });
    return this.answer(what, fields);
  };

  private answer(what: string, fields: Record<string, string>): Response {
    if (what === "GET /v1/prices") {
      const data = this.prices.filter((price) => price.lookup_key === fields["lookup_keys[0]"]);
      return Response.json({ object: "list", data, has_more: false });
    }
    if (what.startsWith("POST ") && fields.customer !== undefined && !this.knowsCustomers) return unknownId("customer");
    if (what === "POST /v1/checkout/sessions") {
      const id = this.nextSession ?? stripeId("cs_test");
      this.sessions.set(id, "open");
      return Response.json({ id, object: "checkout.session", url: checkoutPage(id), expires_at: Number(fields.expires_at) });
    }
    if (what === "GET /v1/billing_portal/configurations") return Response.json({ object: "list", data: this.portals, has_more: false });
    if (what === "POST /v1/billing_portal/sessions") {
      if (this.portalAnswer !== undefined) return this.portalAnswer();
      return Response.json({ id: "bps_test", object: "billing_portal.session", url: PORTAL_PAGE });
    }
    const [, id, expire] = /^(?:GET|POST) \/v1\/checkout\/sessions\/(cs_[A-Za-z0-9_]+)(\/expire)?$/.exec(what) ?? [];
    const status = id === undefined ? undefined : this.sessions.get(id);
    if (id === undefined || status === undefined) return unknownId("session", 404);
    if (expire === undefined) return Response.json({ id, object: "checkout.session", status });
    if (status !== "open") return stripeError(400, "Only open sessions can be expired.");
    this.sessions.set(id, "expired");
    return Response.json({ id, object: "checkout.session", status: "expired" });
  }
}

/** The address of the payment page the fake gives a session. */
export const checkoutPage = (sessionId: string) => `https://checkout.stripe.com/c/pay/${sessionId}`;
/** The address of the fake's customer portal. */
export const PORTAL_PAGE = "https://billing.stripe.com/p/session/test";

function stripeError(status: number, message: string, more: { code?: string; param?: string } = {}): Response {
  return Response.json({ error: { type: "invalid_request_error", message, ...more } }, { status });
}

/** Stripe's answer to an ID it doesn't have: 404 when the address names it, 400 when a field does. */
function unknownId(param: string, status = 400): Response {
  return stripeError(status, `No such ${param}.`, { code: "resource_missing", param });
}

/**
 * Puts a fresh fake in place of the Worker's fetch, which Stripe's library takes when it is made for each
 * payment, and gives it back with a way to remove it.
 */
export function installStripeFake(): StripeFake & { restore: () => void } {
  const fake = new StripeFake();
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(fake.fetch as typeof fetch);
  return Object.assign(fake, { restore: () => spy.mockRestore() });
}
