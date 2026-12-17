// Step 15: events/subscribe and events/unsubscribe (specs/step-15-events/contracts/events-extension.md;
// research R9 to R12). A member or admin asks for one event type to be sent to their webhook. The
// subscription is kept in their own UserState object, named from the verified token, so nobody can
// add to, see or remove another person's subscriptions.
//
// events/subscribe works in the contract's order: the change limit, the params (with the secret's form
// and the URL rules), the ID, the handshake unless this person already verified this URL, then the
// store. Nothing is stored unless every step passed, and no request reaches a URL that broke a rule.
import { ProtocolError, ProtocolErrorCode } from "@modelcontextprotocol/server";
import type { WriteSlot } from "../state/user-state";
import type { SubscribeAnswer, SubscribeChange, SubscriptionStatus } from "../state/subscriptions";
import { MAX_CHANGES } from "../state/limit";
import type { TenantContext } from "../tenant";
import { type RouterEnv, withTenant } from "../tenancy/router";
import { decodeCursor, encodeCursor } from "./cursor";
import { callbackEndpointError, invalidParams, subscriptionNotFound, tooManySubscriptions } from "./errors";
import { EVENT_ERRORS } from "./names";
import { newestSeq } from "./outbox";
import { checkedParams, eventsLog } from "./request";
import { SubscribeParams, UnsubscribeParams, subscriptionId } from "./subscription";
import { checkDestination, verifyEndpoint } from "./webhook/send";
import { checkWebhookUrl } from "./webhook/url";
import { isValidSecret } from "./webhook/sign";

/** What subscribe needs from the caller's own UserState object (src/state/user-state.ts). */
export interface SubscriptionStore {
  takeWriteSlot(): Promise<WriteSlot>;
  subscriptionStatus(id: string, url: string): Promise<SubscriptionStatus>;
  addSubscription(change: SubscribeChange): Promise<SubscribeAnswer>;
  removeSubscription(id: string): Promise<boolean>;
}

/** events/subscribe's result. The SDK adds `resultType: "complete"`. */
export type SubscribeResult = { id: string; refreshBefore: string; cursor: string; truncated: boolean };

/** The change limit: one of the person's 20 changes a minute, or -32025. It fails closed. */
async function takeChange(ctx: TenantContext, method: string, store: SubscriptionStore): Promise<void> {
  let slot: WriteSlot;
  try {
    slot = await store.takeWriteSlot();
  } catch {
    eventsLog(ctx, method, { outcome: "limit_unreachable" });
    throw new ProtocolError(ProtocolErrorCode.InternalError, "Your change limit couldn't be checked just now, so nothing was changed. Try again in a few seconds.");
  }
  if (slot.allowed) return;
  eventsLog(ctx, method, { outcome: "over_limit" });
  const wait = slot.retryAfterSeconds === 1 ? "1 second" : `${slot.retryAfterSeconds} seconds`;
  throw new ProtocolError(
    EVENT_ERRORS.resourceExhausted,
    `Too many changes: you can make ${MAX_CHANGES} changes a minute. Nothing was changed. Try again in ${wait}.`,
    { limit: "changes", max: MAX_CHANGES },
  );
}

/** events/subscribe for the caller. `store` is the caller's own object; `nowMs` changes only in tests. */
export async function subscribeEvents(
  ctx: TenantContext,
  routerEnv: RouterEnv,
  params: unknown,
  store: SubscriptionStore,
  nowMs = Date.now(),
): Promise<SubscribeResult> {
  const method = "events/subscribe";
  await takeChange(ctx, method, store);

  const request = checkedParams(ctx, method, SubscribeParams, params);
  if (!isValidSecret(request.delivery.secret)) {
    eventsLog(ctx, method, { name: request.name, outcome: "invalid_params", field: "delivery.secret" });
    throw invalidParams("delivery.secret", "must be whsec_ followed by the base64 of 24 to 64 random bytes");
  }
  const position = request.cursor === null ? null : decodeCursor(request.cursor);
  if (request.cursor !== null && position === null) {
    eventsLog(ctx, method, { name: request.name, outcome: "invalid_params", field: "cursor" });
    throw invalidParams("cursor");
  }
  const destination = await checkDestination(request.delivery.url);
  if (!destination.ok) {
    eventsLog(ctx, method, { name: request.name, outcome: "url_refused", check: destination.reason });
    // The resolver couldn't answer: the URL may be fine, so this isn't the client's mistake.
    if (destination.reason === "lookup_failed") throw callbackEndpointError("connection_refused");
    throw new ProtocolError(EVENT_ERRORS.invalidParams, destination.message, { field: "delivery.url" });
  }
  const url = destination.url.href;

  const id = await subscriptionId({ orgId: ctx.orgId, userId: ctx.userId, url, name: request.name, arguments: request.arguments });

  const status = await store.subscriptionStatus(id, url);
  if (status.full) {
    eventsLog(ctx, method, { name: request.name, outcome: "too_many", subscription: id });
    throw tooManySubscriptions();
  }
  if (!status.verified) {
    const verified = await verifyEndpoint(url, request.delivery.secret, id);
    if (!verified.ok) {
      eventsLog(ctx, method, { name: request.name, outcome: "handshake_failed", reason: verified.reason, subscription: id });
      throw callbackEndpointError(verified.reason);
    }
  }

  const newest = await withTenant(ctx, routerEnv, "read", newestSeq);
  const stored = await store.addSubscription({ id, name: request.name, url, secret: request.delivery.secret, ttlMs: request.ttlMs, newest });
  if (!stored.ok) {
    eventsLog(ctx, method, { name: request.name, outcome: "too_many", subscription: id });
    throw tooManySubscriptions();
  }
  // A new subscription starts from now: a cursor behind the newest number is reported as truncated,
  // since webhooks never replay (catch up with events/poll from it). A refresh goes on where it was.
  const truncated = !stored.refreshed && position !== null && position.seq < newest;
  eventsLog(ctx, method, { name: request.name, outcome: stored.refreshed ? "refreshed" : "subscribed", subscription: id, truncated });
  return { id, refreshBefore: new Date(stored.refreshBefore).toISOString(), cursor: encodeCursor(stored.watermark, nowMs), truncated };
}

/**
 * events/unsubscribe for the caller: the key is resolved with the caller as the person, so another
 * person's or another company's subscription is never found. Every miss gets the same NotFound.
 */
export async function unsubscribeEvents(ctx: TenantContext, params: unknown, store: SubscriptionStore): Promise<Record<string, never>> {
  const method = "events/unsubscribe";
  await takeChange(ctx, method, store);
  const request = checkedParams(ctx, method, UnsubscribeParams, params);
  const checked = checkWebhookUrl(request.delivery.url);
  if (!checked.ok) {
    eventsLog(ctx, method, { name: request.name, outcome: "not_found" });
    throw subscriptionNotFound();
  }
  const id = await subscriptionId({ orgId: ctx.orgId, userId: ctx.userId, url: checked.url.href, name: request.name, arguments: request.arguments });
  if (!(await store.removeSubscription(id))) {
    eventsLog(ctx, method, { name: request.name, outcome: "not_found" });
    throw subscriptionNotFound();
  }
  eventsLog(ctx, method, { name: request.name, outcome: "unsubscribed", subscription: id });
  return {};
}
