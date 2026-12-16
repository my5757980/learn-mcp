import { DurableObject } from "cloudflare:workers";
import { type AddOutcome, type ClearOutcome, type Draft, type DraftAddition, addToDraft, clearFromDraft } from "./draft";
import { WINDOW_MS, takeSlot } from "./limit";
import {
  type ClaimedDelivery,
  DELIVERY_KEY_PREFIX,
  type DeliveryEvent,
  type DeliveryResult,
  LEDGER_KEEP_MS,
  type LedgerEntry,
  claimEntry,
  claimed,
  deliveryKey,
  isPending,
  recordEntry,
  takesEvent,
  withDelivery,
} from "./deliveries";
import {
  SUBSCRIPTION_KEY_PREFIX,
  type StoredSubscription,
  type SubscribeAnswer,
  type SubscribeChange,
  type SubscriptionStatus,
  answerOf,
  applySubscribe,
  isLive,
  subscriptionKey,
  subscriptionStatus,
} from "./subscriptions";
import { newWebhookId } from "../events/webhook/sign";

// Step 11: one person's own state in one company (specs/step-11-durable-objects/data-model.md and
// contracts/user-state.md).
//
// Each object belongs to one person in one company, and only src/state/user-state-client.ts turns
// a verified context into an object, so no tool input can reach another person's object. Workers
// can run anywhere and keep nothing between requests, but every request for one name reaches this
// one object, which handles them one at a time. That makes it the place for small state that must
// be exact: the person's draft order, and the times of their recent changes for the change limit.
//
// It is a SQLite-backed object (cloudflare.config.ts, exports.durableObject with SQLite storage; step 11 created it as migration v1). It keeps its values in its own
// storage, never in a field of the class: the runtime may evict an idle object from memory at any
// time, and only what is in storage survives.
//
// Every method reads and writes storage with the synchronous KV API and no `await` in between
// (research R4). Each storage call runs in its own implicit transaction, and nothing else can run
// in the object while a method runs without awaiting, so two calls for one person never interleave.

/** The storage key of the person's draft. */
const DRAFT = "draft";

/** The storage key of the mark that says the draft is being sent (research R10). */
const SENDING = "sending";

/** The storage key of the times of the person's recent accepted changes, oldest first (research R5). */
const RECENT_WRITES = "recent_writes";

/** The storage key of the confirmations the person has used, oldest first (step 20). */
const USED_CONFIRMATIONS = "used_confirmations";

/**
 * How long a used confirmation is remembered: twice the 5 minutes it is good for (src/security/confirm.ts).
 * After that its seal has expired, so it is refused without being remembered.
 */
export const USED_CONFIRMATION_MS = 10 * 60_000;

/** A confirmation the person has used: its ID, and when. */
type UsedConfirmation = { id: string; at: number };

/** What takeWriteSlot returns: the change may go ahead, or the whole seconds to wait. */
export type WriteSlot = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * How long a send's mark lasts. A send still marked after this is treated as interrupted: the
 * Worker that began it stopped before saying how it ended. submit_draft rolls back a save that is
 * still running 40 seconds after it began, before COMMIT, so no save outlives its mark.
 */
export const SEND_TIMEOUT_MS = 60_000;

/**
 * How long a draft lives after its last change: the alarm clears it then, and until it runs no call
 * shows, changes or sends it (FR-020, research R11).
 */
export const DRAFT_LIFETIME_MS = 24 * 60 * 60 * 1000;

/** The mark a send leaves while it runs: its own token, and when it began. */
type Sending = { token: string; since: number };

/** The refusal while a send is under way: the draft is about to become an order. */
type SendingRefusal = { ok: false; reason: "sending" };

/** What addToDraft returns: the draft after the change, or why it was refused. */
export type AddResult = AddOutcome | SendingRefusal;

/** What clearFromDraft returns. */
export type ClearResult = ({ ok: true } & ClearOutcome) | SendingRefusal;

/** What beginSend returns: the draft to send and the send's token, or why it can't be sent. */
export type BeginResult =
  | { ok: true; token: string; draft: Draft & { customer_id: number } }
  | { ok: false; reason: "empty" | "no_customer" | "no_lines" | "busy" | "interrupted" };

export class UserState extends DurableObject<Env> {
  /** The object's own storage, in its synchronous form (SQLite-backed objects only). */
  private get kv(): SyncKvStorage {
    return this.ctx.storage.kv;
  }

  /**
   * Takes one of the person's 20 changes a minute (src/state/limit.ts). Every write tool calls it
   * first (src/tools/write-limit.ts). One object runs one call at a time, so 25 simultaneous calls
   * get exactly 20 slots. A refusal stores nothing, so it isn't counted.
   */
  takeWriteSlot(): WriteSlot {
    const slot = takeSlot(this.kv.get<number[]>(RECENT_WRITES) ?? [], Date.now());
    if (!slot.allowed) return slot;
    this.kv.put(RECENT_WRITES, slot.times);
    this.scheduleWake();
    return { allowed: true };
  }

  /**
   * Step 20: uses up one confirmation the person gave, by its ID (src/security/confirm.ts). True the first
   * time only. One object runs one call at a time, so of two calls with the same confirmation, at the same
   * moment or minutes apart, only one can act.
   */
  useConfirmation(id: string): boolean {
    const now = Date.now();
    const used = this.usedConfirmations(now);
    if (used.some((one) => one.id === id)) return false;
    this.kv.put(USED_CONFIRMATIONS, [...used, { id, at: now }] satisfies UsedConfirmation[]);
    this.scheduleWake();
    return true;
  }

  /** The used confirmations that could still be sent again, oldest first. */
  private usedConfirmations(now: number): UsedConfirmation[] {
    return (this.kv.get<UsedConfirmation[]>(USED_CONFIRMATIONS) ?? []).filter((one) => now - one.at < USED_CONFIRMATION_MS);
  }

  /**
   * The draft, or null. Reading changes nothing, so viewing never restarts the 24 hours. A draft
   * whose 24 hours ran out is null here even before the alarm deletes it.
   */
  getDraft(): Draft | null {
    return this.liveDraft();
  }

  /**
   * Sets the customer, adds lines, or both (src/state/draft.ts). The tool has already checked that
   * the customer and products are the company's own; only the 20-line total depends on the draft
   * stored here, so it is checked here.
   */
  addToDraft(addition: DraftAddition): AddResult {
    if (this.sendUnderWay()) return { ok: false, reason: "sending" };
    const outcome = addToDraft(this.liveDraft(), addition, Date.now());
    if (outcome.ok && outcome.changes.length > 0 && outcome.draft !== null) {
      this.kv.put(DRAFT, outcome.draft);
      this.scheduleWake();
    }
    return outcome;
  }

  /**
   * Removes the products named, or the whole draft. When no draft is left, the mark of an
   * interrupted send goes with it: there is nothing left that could be sent twice.
   */
  clearFromDraft(codes?: string[]): ClearResult {
    if (this.sendUnderWay()) return { ok: false, reason: "sending" };
    const before = this.liveDraft();
    const outcome = clearFromDraft(before, codes, Date.now());
    if (outcome.draft === null) {
      this.kv.delete(DRAFT);
      this.kv.delete(SENDING);
    } else if (outcome.draft !== before) this.kv.put(DRAFT, outcome.draft);
    this.scheduleWake();
    return { ok: true, ...outcome };
  }

  /**
   * The first of a send's two steps (research R10): checks that the draft is complete and that no
   * other send is under way, then marks it as being sent. The tool then saves the order, and ends
   * the send with finishSend or abortSend. One object runs one call at a time, so of two
   * simultaneous sends only one can pass here (SC-006).
   */
  beginSend(): BeginResult {
    const now = Date.now();
    const sending = this.kv.get<Sending>(SENDING);
    if (sending !== undefined) {
      if (now - sending.since < SEND_TIMEOUT_MS) return { ok: false, reason: "busy" };
      // An earlier send never said how it ended, so its order may or may not have been saved.
      // Refuse once, so the person checks list_orders before this draft can become a second order.
      this.kv.delete(SENDING);
      this.scheduleWake();
      return { ok: false, reason: "interrupted" };
    }
    const draft = this.liveDraft();
    if (draft === null) return { ok: false, reason: "empty" };
    const { customer_id } = draft;
    if (customer_id === null) return { ok: false, reason: "no_customer" };
    if (draft.lines.length === 0) return { ok: false, reason: "no_lines" };
    const token = crypto.randomUUID();
    this.kv.put(SENDING, { token, since: now } satisfies Sending);
    this.scheduleWake();
    return { ok: true, token, draft: { ...draft, customer_id } };
  }

  /**
   * Ends a send whose order was saved: deletes the draft and the mark. Only the send that holds
   * the mark can, and only while the mark lasts: after that, the person may have changed the draft,
   * and a change must never be lost to a late answer. The tool then tells the person to clear it.
   */
  finishSend(token: string): { cleared: boolean } {
    const sending = this.kv.get<Sending>(SENDING);
    if (sending?.token !== token || Date.now() - sending.since >= SEND_TIMEOUT_MS) return { cleared: false };
    this.kv.delete(DRAFT);
    this.kv.delete(SENDING);
    this.scheduleWake();
    return { cleared: true };
  }

  /**
   * Ends a send whose order wasn't saved, or may not have been: the mark goes, the draft stays.
   * If the draft's 24 hours ran out while it was being sent, it goes too, as the alarm would take it
   * at once, and `expired` says so, so the tool's answer never calls a vanished draft kept.
   */
  abortSend(token: string): { released: boolean; expired: boolean } {
    if (this.kv.get<Sending>(SENDING)?.token !== token) return { released: false, expired: false };
    this.kv.delete(SENDING);
    const draft = this.storedDraft();
    const expired = draft !== null && Date.now() - draft.updated_at >= DRAFT_LIFETIME_MS;
    if (expired) this.kv.delete(DRAFT);
    this.scheduleWake();
    return { released: true, expired };
  }

  /**
   * The object's one alarm (research R11). It drops change times older than a minute, used confirmations
   * that have expired (step 20), and deletes a draft 24 hours after its last change, unless a send began
   * less than a minute ago (that send's end decides). Then it sets itself for whatever goes stale next, or
   * for nothing. It throws nothing, so the runtime has no failed cleanup to retry.
   */
  override alarm(): void {
    const now = Date.now();
    const writes = this.kv.get<number[]>(RECENT_WRITES) ?? [];
    const recent = writes.filter((time) => time > now - WINDOW_MS);
    if (recent.length === 0) this.kv.delete(RECENT_WRITES);
    else if (recent.length !== writes.length) this.kv.put(RECENT_WRITES, recent);

    const used = this.usedConfirmations(now);
    if (used.length === 0) this.kv.delete(USED_CONFIRMATIONS);
    else this.kv.put(USED_CONFIRMATIONS, used);

    const draft = this.storedDraft();
    const dueOrGone = draft === null || now - draft.updated_at >= DRAFT_LIFETIME_MS;
    if (dueOrGone && !this.sendUnderWay()) {
      // A mark goes with its draft: nothing is left that could be sent twice.
      this.kv.delete(DRAFT);
      this.kv.delete(SENDING);
    }
    this.scheduleWake();
  }

  /**
   * Sets the one alarm for the next thing to go stale (research R11): the newest change time's
   * minute, the newest used confirmation's 10 minutes, or the draft's 24 hours, whichever comes first. A
   * draft that is due while a send began less than a minute ago waits for that send's minute. With nothing
   * stored, there is no alarm, so an idle person's object costs nothing.
   */
  private scheduleWake(): void {
    const wakes: number[] = [];
    const writes = this.kv.get<number[]>(RECENT_WRITES);
    if (writes !== undefined && writes.length > 0) wakes.push(writes[writes.length - 1] + WINDOW_MS);
    const newestUsed = this.kv.get<UsedConfirmation[]>(USED_CONFIRMATIONS)?.at(-1);
    if (newestUsed !== undefined) wakes.push(newestUsed.at + USED_CONFIRMATION_MS);
    // The stored draft, even one past its 24 hours: the alarm must still come to delete it.
    const draft = this.storedDraft();
    if (draft !== null) {
      const sending = this.kv.get<Sending>(SENDING);
      wakes.push(Math.max(draft.updated_at + DRAFT_LIFETIME_MS, sending === undefined ? 0 : sending.since + SEND_TIMEOUT_MS));
    }
    // Without await, as the storage writes above: the alarm is part of the same implicit
    // transaction, and the method's answer waits until it is stored (the output gate).
    if (wakes.length === 0) void this.ctx.storage.deleteAlarm();
    else void this.ctx.storage.setAlarm(Math.min(...wakes));
  }

  // Step 15: the person's event subscriptions and delivery ledger (specs/step-15-events/data-model.md
  // "Keys added to each person's UserState"). The rules are pure functions (src/state/subscriptions.ts
  // and src/state/deliveries.ts); these methods keep their values with the synchronous KV API and no
  // await, as the draft does, so one person's calls never interleave: two copies of one message claim
  // a delivery once. The person is always the object's own, from its name; no argument names anyone.

  /** Whether subscription `id` is live, whether this URL was verified, and whether the person is at the limit. */
  subscriptionStatus(id: string, url: string): SubscriptionStatus {
    return subscriptionStatus(this.subscriptions(), id, url, Date.now());
  }

  /** Stores a new subscription, or refreshes a live one with the same ID. The secret never comes back. */
  addSubscription(change: SubscribeChange): SubscribeAnswer {
    const now = Date.now();
    const stored = this.subscriptions();
    const existing = stored.find((subscription) => subscription.id === change.id);
    const otherLive = stored.filter((subscription) => subscription.id !== change.id && isLive(subscription, now)).length;
    const outcome = applySubscribe(existing, otherLive, change, now);
    if (outcome.ok) this.kv.put(subscriptionKey(outcome.subscription.id), outcome.subscription);
    return answerOf(outcome);
  }

  /** Removes one subscription and its ledger entries. False when the person holds no live one with this ID. */
  removeSubscription(id: string): boolean {
    const subscription = this.kv.get<StoredSubscription>(subscriptionKey(id));
    if (subscription === undefined) return false;
    this.forget(subscription.id);
    return isLive(subscription, Date.now());
  }

  /** Removes every subscription and ledger entry: the person was removed from the company (step 15, US5). */
  clearSubscriptions(): number {
    const ids = this.subscriptions().map((subscription) => subscription.id);
    for (const id of ids) this.forget(id);
    for (const [key] of this.kv.list({ prefix: DELIVERY_KEY_PREFIX })) this.kv.delete(key);
    return ids.length;
  }

  /**
   * Claims this person's due deliveries of one event, at most `max`: each live subscription to the
   * event's name, started before it, whose delivery isn't done or held by another try. Each claim is
   * leased for 60 seconds and keeps its webhook-id across tries. Expired subscriptions, and ledger
   * entries older than 7 days, are removed here, when the object next handles a delivery.
   */
  claimDeliveries(event: DeliveryEvent, max: number): ClaimedDelivery[] {
    const now = Date.now();
    this.removeStale(now);
    const claims: ClaimedDelivery[] = [];
    for (const subscription of this.subscriptions()) {
      if (claims.length >= max) break;
      if (!takesEvent(subscription, event, now)) continue;
      const key = deliveryKey(event.eventId, subscription.id);
      const entry = claimEntry(this.kv.get<LedgerEntry>(key), event, () => newWebhookId(), now);
      if (entry === null) continue;
      this.kv.put(key, entry);
      const updated = withDelivery(subscription, entry);
      this.kv.put(subscriptionKey(subscription.id), updated);
      claims.push(claimed(updated, entry, now));
    }
    return claims;
  }

  /** Records how one try of a claimed delivery ended. A delivery that is gone or done stays as it is. */
  recordDelivery(eventId: string, subscriptionId: string, result: DeliveryResult): void {
    const key = deliveryKey(eventId, subscriptionId);
    const entry = this.kv.get<LedgerEntry>(key);
    if (entry === undefined || entry.state === "delivered" || (entry.state === "failed" && entry.final)) return;
    const recorded = recordEntry(entry, result, Date.now());
    this.kv.put(key, recorded);
    const subscription = this.kv.get<StoredSubscription>(subscriptionKey(subscriptionId));
    if (subscription !== undefined) this.kv.put(subscriptionKey(subscriptionId), withDelivery(subscription, recorded));
  }

  /**
   * The dead-letter consumer gave up on an event: each of its deliveries still pending fails for
   * good, so each subscription's cursor can move past it. Gives how many it failed.
   */
  failDeliveries(eventId: string, reason: string): number {
    let failed = 0;
    for (const [key, entry] of this.kv.list<LedgerEntry>({ prefix: `${DELIVERY_KEY_PREFIX}${eventId}:` })) {
      if (!isPending(entry)) continue;
      const recorded = recordEntry(entry, { ok: false, reason, final: true }, Date.now());
      this.kv.put(key, recorded);
      const subscriptionId = key.slice(`${DELIVERY_KEY_PREFIX}${eventId}:`.length);
      const subscription = this.kv.get<StoredSubscription>(subscriptionKey(subscriptionId));
      if (subscription !== undefined) this.kv.put(subscriptionKey(subscriptionId), withDelivery(subscription, recorded));
      failed += 1;
    }
    return failed;
  }

  /** The person's subscriptions as stored, live or not. */
  private subscriptions(): StoredSubscription[] {
    return [...this.kv.list<StoredSubscription>({ prefix: SUBSCRIPTION_KEY_PREFIX })].map(([, subscription]) => subscription);
  }

  /** Deletes one subscription and its ledger entries. */
  private forget(id: string): void {
    this.kv.delete(subscriptionKey(id));
    for (const [key] of this.kv.list({ prefix: DELIVERY_KEY_PREFIX })) {
      if (key.endsWith(`:${id}`)) this.kv.delete(key);
    }
  }

  /** Removes the expired subscriptions, with their entries, and every ledger entry older than 7 days. */
  private removeStale(now: number): void {
    for (const subscription of this.subscriptions()) {
      if (!isLive(subscription, now)) this.forget(subscription.id);
    }
    for (const [key, entry] of this.kv.list<LedgerEntry>({ prefix: DELIVERY_KEY_PREFIX })) {
      if (now - entry.updatedAt > LEDGER_KEEP_MS) this.kv.delete(key);
    }
  }

  /** The draft as stored, even one whose 24 hours ran out and that the alarm hasn't deleted yet. */
  private storedDraft(): Draft | null {
    return this.kv.get<Draft>(DRAFT) ?? null;
  }

  /**
   * The draft, unless its 24 hours ran out. The alarm deletes such a draft, but an alarm can run
   * late, so meanwhile no call shows, changes or sends it (end-of-step review, round 2). A draft
   * whose send began less than a minute ago stays, as in the alarm: that send's end decides.
   */
  private liveDraft(): Draft | null {
    const draft = this.storedDraft();
    if (draft === null || Date.now() - draft.updated_at < DRAFT_LIFETIME_MS || this.sendUnderWay()) return draft;
    return null;
  }

  /**
   * Whether a send is under way: a mark younger than SEND_TIMEOUT_MS. An older mark doesn't block
   * changes; it stays until the next beginSend warns about it, or the draft is gone.
   */
  private sendUnderWay(): boolean {
    const sending = this.kv.get<Sending>(SENDING);
    return sending !== undefined && Date.now() - sending.since < SEND_TIMEOUT_MS;
  }
}
