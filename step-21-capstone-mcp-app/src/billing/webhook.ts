// Step 20: Stripe's webhook, POST /stripe/webhook (spec.md FR-009 and FR-010; plan.md, decisions 6 and 7).
// The only way a company's plan ever changes.
//
// Anyone on the internet can post to this address, so nothing in a request is believed until Stripe's
// signature over the raw body has been checked. Then:
//
// 1. Whose event is it? The company comes only from our own record of the Checkout session (or of the
//    subscription that session started), through the one narrow database lookup that returns a company's
//    ID and nothing else. Never from the event's metadata, its customer or anything else a person could
//    have typed: an event can name any company it likes, and it changes only the one that paid.
// 2. One ordinary transaction for that company, with the company set by the tenant helper, so row-level
//    security holds the webhook to that company's rows like everyone else.
// 3. In it, applyPlanEvent (src/billing/store.ts) handles each event once, and ignores one older than the
//    change already applied.
//
// The answers are for Stripe, which sends an event again later unless it gets a 2xx. So: 200 for
// everything that is finished, whether or not it changed a plan, and 503 only when trying later can help.

import { companyForCheckout, type SharedDatabaseEnv, withSharedDatabase } from "../tenancy/router";
import { readUpTo } from "../tasks/gate";
import { applyPlanEvent } from "./store";
import { type StripeEnv, paymentsReady, readStripeMessage } from "./stripe";

/** The most this endpoint reads. Stripe's events about a session or a subscription are a few kilobytes. */
const MAX_BODY = 256 * 1024;

/** What the webhook needs from the Worker. */
export interface WebhookEnv extends SharedDatabaseEnv, StripeEnv {}

/** Handles one delivery. */
export async function handleStripeWebhook(request: Request, env: WebhookEnv): Promise<Response> {
  if (request.method !== "POST") return answer(405, "Use POST.", { Allow: "POST" });
  const requestId = crypto.randomUUID();
  // One line per delivery: the company once it is known, then IDs and outcomes. Never the body.
  const log = (org: string | null, outcome: string, more: Record<string, string | undefined> = {}) =>
    console.log(JSON.stringify({ org, request: requestId, event: "stripe.webhook", outcome, ...more }));

  if (!paymentsReady(env)) {
    log(null, "not_set_up");
    return answer(503, "Payments aren't set up.");
  }
  const body = await readUpTo(request, MAX_BODY);
  const signature = request.headers.get("Stripe-Signature");
  if (body === null || signature === null) {
    log(null, body === null ? "too_large" : "not_signed");
    return answer(400, "Not a signed event.");
  }

  const message = await readStripeMessage(env, body, signature);
  if (message.kind === "not_signed" || message.kind === "live") {
    log(null, message.kind);
    return answer(400, message.kind === "live" ? "Test mode only." : "Not a signed event.");
  }
  if (message.kind === "unused") {
    log(null, "unused", { stripe_event: message.id, type: message.type });
    return answer(200, "Not used.");
  }

  const { event, reference } = message;
  const about = { stripe_event: event.id, type: event.type };
  try {
    const orgId = await companyForCheckout(env, reference, requestId);
    if (orgId === null) {
      // A subscription to one of our prices that no session of ours started yet: the event about the
      // payment hasn't been handled, so this one must come again. Anything else isn't ours.
      const early = event.kind === "subscription" && message.ours;
      log(null, early ? "too_early" : "unknown", about);
      return early ? answer(503, "Not known yet. Send it again.") : answer(200, "Not ours.");
    }
    const result = await withSharedDatabase({ orgId, requestId }, env, (db) => applyPlanEvent(db, event), "write");
    const changed = result.outcome === "applied" ? { plan: result.plan, status: result.status } : {};
    log(orgId, result.outcome, { ...about, ...changed, why: result.outcome === "ignored" ? result.why : undefined });
    if ("second" in result) {
      // Two admins paid at the same moment. The newer payment counts; a person must cancel the other.
      console.error(JSON.stringify({ org: orgId, request: requestId, event: "stripe.second_subscription", stripe_event: event.id }));
    }
    return answer(200, "Handled.");
  } catch (error) {
    // The database didn't answer, or the save's outcome is unknown. Nothing was half saved, and an event
    // that was saved is recognised when it comes again.
    console.error(
      JSON.stringify({ org: null, request: requestId, event: "stripe.webhook", outcome: "failed", ...about, error: error instanceof Error ? error.name : typeof error }),
    );
    return answer(503, "Try again later.");
  }
}

function answer(status: number, text: string, headers: Record<string, string> = {}): Response {
  return new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}
