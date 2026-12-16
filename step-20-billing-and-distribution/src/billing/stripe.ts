// Step 20: the only file that loads Stripe's library and reads its two secrets (ARCHITECTURE.md, R7 and
// R9). The rest of the server works with the few words of our own below, so no other file can ask Stripe
// for anything, and nobody needs to know Stripe's objects to follow a payment through the code.
//
// Test mode only (spec.md FR-007): a key that isn't a test key counts as not set up, and an event that
// Stripe marks live is refused. Card details never reach this server at all: a person types them on
// Stripe's own page, and what comes back is an ID.

import Stripe from "stripe";
import type { Plan, PlanEvent, PlanStatus } from "./store";

/** The two secrets, set by the learner in their own terminal (BILLING.md, "Setting up Stripe"). */
export interface StripeEnv {
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
}

/** The path Stripe posts its events to (src/billing/webhook.ts). */
export const WEBHOOK_PATH = "/stripe/webhook";

/** The events readStripeMessage uses, and so the ones scripts/stripe-setup.ts asks Stripe to send. */
export const PLAN_EVENTS = ["checkout.session.completed", "customer.subscription.updated", "customer.subscription.deleted"] as const;

/**
 * A test-mode key: a whole one (sk), a restricted one (rk), or the one of a sandbox that Stripe's own
 * tool made without an account (rkcs). Never a live key.
 */
const TEST_KEY = /^(?:sk|rk|rkcs)_test_[A-Za-z0-9]+$/;
/** The webhook's signing secret. */
const SIGNING_SECRET = /^whsec_[A-Za-z0-9+/=]+$/;

/**
 * Whether this server can take test payments and hear about them: both secrets, or it takes none. The
 * first deploy writes placeholders, so the server runs, counts and limits usage before Stripe exists.
 */
export function paymentsReady(env: StripeEnv): boolean {
  return isTestKey(env.STRIPE_SECRET_KEY) && SIGNING_SECRET.test(env.STRIPE_WEBHOOK_SECRET);
}

/** Whether this is a test-mode key, so a live one is refused here and in scripts/stripe-setup.ts alike. */
export function isTestKey(key: string): boolean {
  return TEST_KEY.test(key);
}

// ---- Asking Stripe ----

/** Every price this server sells has a lookup key that starts with this (migration 0021). */
export const PRICE_PREFIX = "stockroom_";

/** How long a payment page stays open. Stripe's shortest is 30 minutes. */
const CHECKOUT_MINUTES = 60;

/** The mark on the portal settings that scripts/stripe-objects.ts makes, and its value. */
export const PORTAL_MARK = { key: "stockroom", value: "plans" } as const;

/** One company's order of one plan. */
export interface CheckoutOrder {
  plan: Plan;
  /** Shown beside the pay button, so the person sees whose plan it is. The company's ID isn't sent. */
  companyName: string;
  /** Stripe's customer, when the company has paid before. */
  customerId: string | null;
  /** Our plans page: where Stripe sends the person afterwards. */
  returnUrl: string;
}

/** A visit to Stripe's customer portal. */
export interface PortalVisit {
  customerId: string;
  /** The subscription whose plan the person wants to change, to go straight to that page. */
  changeSubscription: string | null;
  returnUrl: string;
}

/** What src/billing/checkout.ts asks of Stripe. A test passes a stand-in, so no test reaches Stripe. */
export interface Payments {
  /** Makes a payment page for one plan. */
  createCheckout(order: CheckoutOrder): Promise<{ sessionId: string; url: string; expiresAt: Date }>;
  /** Closes a payment page, so it can't be paid any more; "paid" when somebody already did. */
  endCheckout(sessionId: string): Promise<"ended" | "paid">;
  /**
   * Opens the customer portal, where an admin changes or cancels the plan, and gives its address. Null when
   * this Stripe account doesn't know the customer.
   */
  openPortal(visit: PortalVisit): Promise<string | null>;
}

/** Stripe isn't set up the way this server needs: run `npm run stripe:setup:production` again. */
export class StripeSetupError extends Error {
  override name = "StripeSetupError";
}

/**
 * What went wrong, for a log line. Stripe's errors are all named "Error" and carry their kind in `type`,
 * such as StripeAuthenticationError for a wrong key. Never the message: it can repeat what was sent.
 */
export function paymentErrorKind(error: unknown): string {
  if (error instanceof Stripe.errors.StripeError) return error.type;
  return error instanceof Error ? error.name : typeof error;
}

/**
 * Whether Stripe has nothing with an ID it was given, in one of the request's fields when `field` says which.
 * That happens when the server was moved to another test account, such as a new sandbox after the old one's 7
 * days (BILLING.md): our records still name the old one's payments. What an account doesn't know, nobody can
 * pay or change there.
 */
function isUnknown(error: unknown, field?: RegExp): boolean {
  if (!(error instanceof Stripe.errors.StripeError) || error.code !== "resource_missing") return false;
  return field === undefined || field.test(error.param ?? "");
}

/** The real thing. Call it only when paymentsReady. */
export function stripePayments(env: StripeEnv): Payments {
  // The library's own API version is pinned with the package, and so is the webhook's (stripe-setup.ts).
  const stripe = new Stripe(env.STRIPE_SECRET_KEY, { timeout: 15_000, maxNetworkRetries: 1, telemetry: false });
  return {
    async createCheckout({ plan, companyName, customerId, returnUrl }) {
      const order = {
        mode: "subscription",
        line_items: [{ price: await priceOf(stripe, plan), quantity: 1 }],
        // Cards only: a card is paid or refused at once. A bank payment can fail days after the page is done.
        allowed_payment_method_types: ["card"],
        custom_text: { submit: { message: `Stockroom ${plan.name} plan for ${plainText(companyName)}.` } },
        success_url: `${returnUrl}?paid=1`,
        cancel_url: returnUrl,
        expires_at: Math.floor(Date.now() / 1000) + CHECKOUT_MINUTES * 60,
      } satisfies Stripe.Checkout.SessionCreateParams;
      const session = await (customerId === null
        ? stripe.checkout.sessions.create(order)
        : stripe.checkout.sessions.create({ ...order, customer: customerId }).catch((error: unknown) => {
            if (isUnknown(error, /^customer$/)) return stripe.checkout.sessions.create(order);
            throw error;
          }));
      if (session.url === null) throw new Error("Stripe made a Checkout session without a page.");
      return { sessionId: session.id, url: session.url, expiresAt: new Date(session.expires_at * 1000) };
    },

    async endCheckout(sessionId) {
      try {
        await stripe.checkout.sessions.expire(sessionId);
        return "ended";
      } catch (error) {
        if (isUnknown(error)) return "ended";
        // Stripe ends only an open session. One that isn't was paid, or had ended by itself.
        const { status } = await stripe.checkout.sessions.retrieve(sessionId);
        if (status === "complete") return "paid";
        if (status === "expired") return "ended";
        throw error;
      }
    },

    async openPortal({ customerId, changeSubscription, returnUrl }) {
      const configuration = await portalSettings(stripe);
      try {
        const session = await stripe.billingPortal.sessions.create({
          customer: customerId,
          configuration,
          return_url: returnUrl,
          ...(changeSubscription === null
            ? {}
            : { flow_data: { type: "subscription_update" as const, subscription_update: { subscription: changeSubscription } } }),
        });
        return session.url;
      } catch (error) {
        if (isUnknown(error, /^(?:customer|flow_data)/)) return null;
        throw error;
      }
    },
  };
}

/** Stripe's price for a plan, found by its lookup key. It must ask for what our own page says. */
async function priceOf(stripe: Stripe, plan: Plan): Promise<string> {
  if (plan.priceLookupKey === null) throw new StripeSetupError(`The ${plan.name} plan has no price.`);
  const { data } = await stripe.prices.list({ lookup_keys: [plan.priceLookupKey], active: true, limit: 1 });
  const price = data[0];
  if (price === undefined) throw new StripeSetupError(`Stripe has no active price ${plan.priceLookupKey}.`);
  if (price.unit_amount !== plan.monthlyPriceCents || price.currency !== "usd" || price.recurring?.interval !== "month") {
    throw new StripeSetupError(`Stripe's price ${plan.priceLookupKey} isn't the plan's price.`);
  }
  return price.id;
}

/** The portal settings this server made: which plans a company may switch to, and that it may cancel. */
async function portalSettings(stripe: Stripe): Promise<string> {
  const { data } = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const ours = data.find((settings) => settings.metadata?.[PORTAL_MARK.key] === PORTAL_MARK.value);
  if (ours === undefined) throw new StripeSetupError("Stripe has no customer portal settings for this server.");
  return ours.id;
}

/** A name without the characters that Stripe's page reads as links or bold text. */
function plainText(name: string): string {
  return name.replace(/[[\]()*_`<>\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
}

// ---- Hearing from Stripe ----

/** What a webhook's body turned out to be. */
export type StripeMessage =
  /** Not signed with our secret, signed too long ago, or not an event at all. Nothing in it is believed. */
  | { kind: "not_signed" }
  /** From live mode, which this server never uses. */
  | { kind: "live" }
  /** Signed, but about something that changes no plan. */
  | { kind: "unused"; id: string; type: string }
  /**
   * About a plan. `reference` is what the company is looked up by: the Checkout session, or the
   * subscription it started. `ours` is whether it is about one of this server's prices.
   */
  | { kind: "plan"; reference: string; ours: boolean; event: PlanEvent };

/**
 * Checks Stripe's signature over the raw body, then reads the event. The library compares in constant
 * time and refuses a signature older than 5 minutes, so a recorded request can't be sent again later.
 * Metadata is never read, here or anywhere: it is text that other people can write.
 */
export async function readStripeMessage(env: StripeEnv, body: string, signature: string): Promise<StripeMessage> {
  let event: Stripe.Event;
  try {
    event = await Stripe.webhooks.constructEventAsync(body, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return { kind: "not_signed" };
  }
  if (event.livemode) return { kind: "live" };

  const unused: StripeMessage = { kind: "unused", id: event.id, type: event.type };
  const about = { id: event.id, type: event.type, createdAt: new Date(event.created * 1000) };
  switch (event.type) {
    // Cards only (createCheckout), so a session that is done is a session that is paid.
    case "checkout.session.completed": {
      const session = event.data.object;
      const subscriptionId = idOf(session.subscription);
      const customerId = idOf(session.customer);
      const paid = session.payment_status === "paid" || session.payment_status === "no_payment_required";
      if (session.mode !== "subscription" || !paid || subscriptionId === null || customerId === null) return unused;
      return { kind: "plan", reference: session.id, ours: true, event: { ...about, kind: "paid", sessionId: session.id, subscriptionId, customerId } };
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const subscription = event.data.object;
      const status = event.type === "customer.subscription.deleted" ? "ended" : statusOf(subscription.status);
      if (status === null) return unused;
      const item = subscription.items.data[0];
      const priceLookupKey = item?.price.lookup_key ?? null;
      const endsAt = subscription.cancel_at ?? (subscription.cancel_at_period_end ? (item?.current_period_end ?? null) : null);
      return {
        kind: "plan",
        reference: subscription.id,
        ours: priceLookupKey?.startsWith(PRICE_PREFIX) === true,
        event: {
          ...about,
          kind: "subscription",
          subscriptionId: subscription.id,
          status,
          priceLookupKey,
          endsAt: endsAt === null ? null : new Date(endsAt * 1000),
        },
      };
    }
    default:
      return unused;
  }
}

/**
 * A subscription's status in our words (migration 0021). Null changes nothing: a first payment that
 * isn't finished yet, or a status Stripe adds later and nobody has thought about here.
 */
function statusOf(status: string): Exclude<PlanStatus, "none"> | null {
  switch (status) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
      return "past_due";
    case "unpaid":
    case "paused":
      return "unpaid";
    case "canceled":
    case "incomplete_expired":
      return "ended";
    default:
      return null;
  }
}

/** Stripe gives a linked object as its ID, or as the whole object. */
function idOf(linked: string | { id: string } | null): string | null {
  return typeof linked === "string" ? linked : (linked?.id ?? null);
}
