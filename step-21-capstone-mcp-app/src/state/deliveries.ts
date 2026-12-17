import type { EventName } from "../events/names";
import { type DueSubscription, type StoredSubscription, isLive, signingSecrets } from "./subscriptions";

// Step 15: the delivery ledger in each person's UserState object (specs/step-15-events/data-model.md
// "Keys added to each person's UserState"; research R12). One entry per event and subscription says
// whether that delivery is leased, delivered or failed, so a message the queue hands over twice, or
// two copies at once, never sends a subscriber the same event twice. These are the pure rules;
// src/state/user-state.ts keeps the entries with the synchronous KV API.
//
// Each subscription also keeps what its safe cursor needs: the events still pending for it, and the
// highest event it finished. Its watermark is never past a pending delivery, so a receiver that keeps
// the cursor from each body skips nothing, even when retries arrive out of order.

/** The prefix of every ledger entry's key. */
export const DELIVERY_KEY_PREFIX = "events:delivery:";

/** A ledger entry's key. */
export function deliveryKey(eventId: string, subscriptionId: string): string {
  return `${DELIVERY_KEY_PREFIX}${eventId}:${subscriptionId}`;
}

/** How long a claimed delivery is held before another try may take it. */
export const LEASE_MS = 60_000;

/** How long entries are kept. */
export const LEDGER_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

/** One delivery's state. */
export type LedgerEntry = {
  seq: number;
  state: "leased" | "delivered" | "failed";
  /** The same on every try of this delivery. */
  webhookId: string;
  attempts: number;
  leaseUntil: number;
  /** The last failure's reason, or null. */
  lastError: string | null;
  /** A failure that no try may change: a 410 or 413, or the dead-letter consumer giving up. */
  final: boolean;
  updatedAt: number;
};

/** The event a delivery is for. */
export type DeliveryEvent = { eventId: string; seq: number; name: EventName };

/** A claimed delivery: the subscription to send to, with the webhook-id every try of it uses. */
export type ClaimedDelivery = DueSubscription & { webhookId: string };

/** How a delivery ended this time. */
export type DeliveryResult = { ok: true } | { ok: false; reason: string; final: boolean };

/**
 * The entry after a claim, or null when this delivery isn't due: it was delivered, failed for good,
 * or another try holds its lease.
 */
export function claimEntry(entry: LedgerEntry | undefined, event: DeliveryEvent, newWebhookId: () => string, now: number): LedgerEntry | null {
  if (entry === undefined) {
    return { seq: event.seq, state: "leased", webhookId: newWebhookId(), attempts: 1, leaseUntil: now + LEASE_MS, lastError: null, final: false, updatedAt: now };
  }
  if (entry.state === "delivered" || (entry.state === "failed" && entry.final)) return null;
  if (entry.state === "leased" && entry.leaseUntil > now) return null;
  return { ...entry, state: "leased", attempts: entry.attempts + 1, leaseUntil: now + LEASE_MS, updatedAt: now };
}

/** The entry after a try's outcome. A failure that may pass frees the delivery for the next try. */
export function recordEntry(entry: LedgerEntry, result: DeliveryResult, now: number): LedgerEntry {
  if (result.ok) return { ...entry, state: "delivered", leaseUntil: 0, lastError: null, final: false, updatedAt: now };
  return { ...entry, state: "failed", leaseUntil: 0, lastError: result.reason, final: result.final, updatedAt: now };
}

/** Whether an entry still waits for a try: leased, or failed in a way that may pass. */
export function isPending(entry: LedgerEntry): boolean {
  return entry.state === "leased" || (entry.state === "failed" && !entry.final);
}

/** Whether the subscription takes this event: its name, and raised after the subscription started. */
export function takesEvent(subscription: StoredSubscription, event: DeliveryEvent, now: number): boolean {
  return isLive(subscription, now) && subscription.name === event.name && event.seq > subscription.startSeq;
}

/** The delivery a claim hands back. */
export function claimed(subscription: StoredSubscription, entry: LedgerEntry, now: number): ClaimedDelivery {
  return {
    id: subscription.id,
    url: subscription.url,
    secrets: signingSecrets(subscription, now),
    watermark: subscription.watermark,
    webhookId: entry.webhookId,
  };
}

/**
 * The subscription's bookkeeping after one of its deliveries changed: the pending events, the highest
 * finished one, and the watermark. With anything pending, the watermark is just before the lowest
 * pending event (never below where the subscription started); with nothing pending, it is the highest
 * finished event, and never moves back.
 */
export function withDelivery(subscription: StoredSubscription, entry: LedgerEntry): StoredSubscription {
  const others = subscription.pending.filter((seq) => seq !== entry.seq);
  const pending = isPending(entry) ? [...others, entry.seq].sort((a, b) => a - b) : others;
  const highestDone = isPending(entry) ? subscription.highestDone : Math.max(subscription.highestDone, entry.seq);
  const [lowest] = pending;
  const watermark = lowest !== undefined ? Math.max(subscription.startSeq, lowest - 1) : Math.max(subscription.watermark, highestDone);
  return { ...subscription, pending, highestDone, watermark };
}
