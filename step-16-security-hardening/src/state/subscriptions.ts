import { MAX_SUBSCRIPTIONS, type EventName, SECRET_GRACE_MS } from "../events/names";
import { grantedTtlMs } from "../events/subscription";

// Step 15: one person's webhook subscriptions, kept in their own UserState object (specs/
// step-15-events/data-model.md "Keys added to each person's UserState"; contracts/events-extension.md
// "events/subscribe"). These are the pure rules. src/state/user-state.ts reads and writes the keys
// with the synchronous KV API and calls them without awaiting, so one person's calls never interleave.
// The person is the object's own: no subscription can be stored in, or removed from, anyone else's.

/** The prefix of every subscription's key. */
export const SUBSCRIPTION_KEY_PREFIX = "events:sub:";

/** A subscription's storage key. */
export function subscriptionKey(id: string): string {
  return `${SUBSCRIPTION_KEY_PREFIX}${id}`;
}

/** A subscription as stored. The secret is kept only here: never logged, never returned. */
export type StoredSubscription = {
  id: string;
  name: EventName;
  arguments: Record<string, never>;
  url: string;
  secret: string;
  /** The secret a refresh replaced, still signed with until previousSecretUntil; otherwise null. */
  previousSecret: string | null;
  previousSecretUntil: number | null;
  createdAt: number;
  /** When it lapses unless refreshed. */
  refreshBefore: number;
  /** When this person's endpoint passed the handshake, or the time a live subscription to the same URL vouched for it. */
  verifiedAt: number;
  /**
   * The company's event number up to which every event of this name handed to the subscription was
   * acknowledged or given up on: its safe cursor. It starts at the newest number.
   */
  watermark: number;
  /** The newest event number when the subscription started: it takes only later events. */
  startSeq: number;
  /** The numbers of its events still waiting for a try (src/state/deliveries.ts), lowest first. */
  pending: number[];
  /** The highest event number it finished: delivered, or failed for good. */
  highestDone: number;
};

/** Whether a subscription is still live at `now`. */
export function isLive(subscription: StoredSubscription, now: number): boolean {
  return subscription.refreshBefore > now;
}

/** What subscribe knows before the handshake, from the person's stored subscriptions. */
export type SubscriptionStatus = {
  /** A live subscription with this ID exists: this call refreshes it. */
  live: boolean;
  /** A live subscription of this person to the same URL exists, for either event: no handshake. */
  verified: boolean;
  /** This call would make a fifth live subscription. */
  full: boolean;
};

/** The status of a subscribe call for subscription `id` to `url`, among the person's subscriptions. */
export function subscriptionStatus(stored: readonly StoredSubscription[], id: string, url: string, now: number): SubscriptionStatus {
  const live = stored.filter((subscription) => isLive(subscription, now));
  const exists = live.some((subscription) => subscription.id === id);
  return {
    live: exists,
    verified: live.some((subscription) => subscription.url === url),
    full: !exists && live.length >= MAX_SUBSCRIPTIONS,
  };
}

/** What subscribe asks the object to store. */
export type SubscribeChange = {
  id: string;
  name: EventName;
  url: string;
  secret: string;
  ttlMs: number | null | undefined;
  /** The company's newest event number now: where a new subscription starts. */
  newest: number;
};

/** The stored subscription after a subscribe call, or why it was refused. */
export type SubscribeOutcome = { ok: true; subscription: StoredSubscription; refreshed: boolean } | { ok: false; reason: "limit" };

/**
 * A subscribe call's effect. A live subscription with the same ID is refreshed: a new refreshBefore,
 * the new secret (the old one is still signed with for 10 minutes when it changed), and the same
 * watermark, so delivery goes on. Otherwise a new one starts at the newest number, unless the person
 * already holds 4 live ones. `otherLive` counts the person's live subscriptions with other IDs.
 */
export function applySubscribe(
  existing: StoredSubscription | undefined,
  otherLive: number,
  change: SubscribeChange,
  now: number,
): SubscribeOutcome {
  const refreshBefore = now + grantedTtlMs(change.ttlMs);
  if (existing !== undefined && isLive(existing, now)) {
    const changed = existing.secret !== change.secret;
    const keep = !changed && existing.previousSecretUntil !== null && existing.previousSecretUntil > now;
    return {
      ok: true,
      refreshed: true,
      subscription: {
        ...existing,
        secret: change.secret,
        previousSecret: changed ? existing.secret : keep ? existing.previousSecret : null,
        previousSecretUntil: changed ? now + SECRET_GRACE_MS : keep ? existing.previousSecretUntil : null,
        refreshBefore,
      },
    };
  }
  if (otherLive >= MAX_SUBSCRIPTIONS) return { ok: false, reason: "limit" };
  return {
    ok: true,
    refreshed: false,
    subscription: {
      id: change.id,
      name: change.name,
      arguments: {},
      url: change.url,
      secret: change.secret,
      previousSecret: null,
      previousSecretUntil: null,
      createdAt: now,
      refreshBefore,
      verifiedAt: now,
      watermark: change.newest,
      startSeq: change.newest,
      pending: [],
      highestDone: change.newest,
    },
  };
}

/** What the object tells subscribe: never the secret, which stays in the object. */
export type SubscribeAnswer = { ok: true; refreshed: boolean; refreshBefore: number; watermark: number } | { ok: false; reason: "limit" };

/** The answer for an outcome. */
export function answerOf(outcome: SubscribeOutcome): SubscribeAnswer {
  if (!outcome.ok) return outcome;
  const { refreshBefore, watermark } = outcome.subscription;
  return { ok: true, refreshed: outcome.refreshed, refreshBefore, watermark };
}

/** The secrets a delivery is signed with: the current one, then the replaced one during its 10 minutes. */
export function signingSecrets(subscription: StoredSubscription, now: number): string[] {
  const previous = subscription.previousSecret;
  const until = subscription.previousSecretUntil;
  return previous !== null && until !== null && until > now ? [subscription.secret, previous] : [subscription.secret];
}

/**
 * What the delivery consumer gets for one subscription: where to send, the secrets to sign with and
 * the safe cursor. It stays inside the Worker: never logged, never in a result.
 */
export type DueSubscription = { id: string; url: string; secrets: string[]; watermark: number };
