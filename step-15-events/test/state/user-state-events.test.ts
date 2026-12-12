import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { ORDER_CREATED, THRESHOLD_REACHED } from "../../src/events/names";
import { subscriptionId } from "../../src/events/subscription";
import { DELIVERY_KEY_PREFIX, type DeliveryEvent, LEASE_MS, LEDGER_KEEP_MS, type LedgerEntry, deliveryKey } from "../../src/state/deliveries";
import { SUBSCRIPTION_KEY_PREFIX, type StoredSubscription, subscriptionKey } from "../../src/state/subscriptions";
import { userState } from "../../src/state/user-state-client";

// Step 15, User Story 4: the delivery ledger in each person's UserState object (specs/step-15-events/
// tasks.md T050; data-model.md "Keys added to each person's UserState"; research R12). Every test
// uses its own made-up person, so no object carries anything from one test to the next. The tests
// call the object's methods as the consumer does, and read or age its stored values directly.

/** A made-up person in a made-up company, different on every call. */
function newPerson() {
  return { orgId: `org-${crypto.randomUUID()}`, userId: `person-${crypto.randomUUID()}` };
}

/** The company's newest event number when each test's subscriptions start. */
const NEWEST = 10;

/** An event of `name`, numbered `seq`. */
function event(seq: number, name: DeliveryEvent["name"] = ORDER_CREATED): DeliveryEvent {
  return { eventId: crypto.randomUUID(), seq, name };
}

/** A person's object with one live subscription to `name` at a new URL. Gives the stub and the subscription's ID. */
async function subscribed(person = newPerson(), name: DeliveryEvent["name"] = ORDER_CREATED) {
  const stub = userState(person);
  const url = `https://hooks-${crypto.randomUUID().slice(0, 8)}.example.com/stockroom`;
  const id = await subscriptionId({ orgId: person.orgId, userId: person.userId, url, name, arguments: {} });
  const answer = await stub.addSubscription({ id, name, url, secret: "whsec_dGVzdA==", ttlMs: null, newest: NEWEST });
  expect(answer.ok).toBe(true);
  return { stub, id, url, person };
}

/** One ledger entry as stored. */
async function entryOf(stub: ReturnType<typeof userState>, eventId: string, id: string): Promise<LedgerEntry | undefined> {
  return runInDurableObject(stub, (_instance, state) => state.storage.kv.get<LedgerEntry>(deliveryKey(eventId, id)));
}

/** One subscription as stored. */
async function subscriptionOf(stub: ReturnType<typeof userState>, id: string): Promise<StoredSubscription | undefined> {
  return runInDurableObject(stub, (_instance, state) => state.storage.kv.get<StoredSubscription>(subscriptionKey(id)));
}

/** Changes one stored ledger entry, as time passing would. */
async function changeEntry(stub: ReturnType<typeof userState>, eventId: string, id: string, change: Partial<LedgerEntry>): Promise<void> {
  await runInDurableObject(stub, (_instance, state) => {
    const key = deliveryKey(eventId, id);
    const entry = state.storage.kv.get<LedgerEntry>(key);
    if (entry === undefined) throw new Error("No ledger entry stored.");
    state.storage.kv.put(key, { ...entry, ...change });
  });
}

describe("the lease (research R12)", () => {
  it("claims a due delivery for 60 seconds, with a webhook-id and the subscription's safe cursor, and returns it once", async () => {
    const { stub, id, url } = await subscribed();
    const raised = event(NEWEST + 1);
    const before = Date.now();
    const [claim, ...others] = await stub.claimDeliveries(raised, 15);
    expect(others).toEqual([]);
    expect(claim).toMatchObject({ id, url, secrets: ["whsec_dGVzdA=="], watermark: NEWEST });
    expect(claim.webhookId).toMatch(/^msg_[A-Za-z0-9_-]+$/);
    const entry = await entryOf(stub, raised.eventId, id);
    expect(entry).toMatchObject({ seq: raised.seq, state: "leased", webhookId: claim.webhookId, attempts: 1, lastError: null, final: false });
    expect(entry?.leaseUntil).toBeGreaterThanOrEqual(before + LEASE_MS);
    expect(entry?.leaseUntil).toBeLessThanOrEqual(Date.now() + LEASE_MS);
    // A second claim within the lease, as a second copy of the message would make, gets nothing.
    expect(await stub.claimDeliveries(raised, 15)).toEqual([]);
  });

  it("claims it again once the lease runs out, with the next attempt and the same webhook-id", async () => {
    const { stub, id } = await subscribed();
    const raised = event(NEWEST + 1);
    const [first] = await stub.claimDeliveries(raised, 15);
    await changeEntry(stub, raised.eventId, id, { leaseUntil: Date.now() - 1 });
    const [again] = await stub.claimDeliveries(raised, 15);
    expect(again.webhookId).toBe(first.webhookId);
    expect((await entryOf(stub, raised.eventId, id))?.attempts).toBe(2);
  });

  it("claims at most `max`, and leaves the rest for the next claim", async () => {
    const person = newPerson();
    const one = await subscribed(person);
    const two = await subscribed(person);
    const raised = event(NEWEST + 1);
    const first = await one.stub.claimDeliveries(raised, 1);
    expect(first).toHaveLength(1);
    const rest = await one.stub.claimDeliveries(raised, 15);
    expect(rest.map((claim) => claim.id)).toEqual([one.id, two.id].filter((id) => id !== first[0].id));
  });

  it("doesn't claim for a subscription to another event, or an event raised before the subscription started", async () => {
    const { stub } = await subscribed(newPerson(), THRESHOLD_REACHED);
    expect(await stub.claimDeliveries(event(NEWEST + 1, ORDER_CREATED), 15)).toEqual([]);
    expect(await stub.claimDeliveries(event(NEWEST, THRESHOLD_REACHED), 15)).toEqual([]);
    expect(await stub.claimDeliveries(event(NEWEST + 1, THRESHOLD_REACHED), 15)).toHaveLength(1);
  });
});

describe("recording a try", () => {
  it("never returns a delivered delivery again", async () => {
    const { stub, id } = await subscribed();
    const raised = event(NEWEST + 1);
    await stub.claimDeliveries(raised, 15);
    await stub.recordDelivery(raised.eventId, id, { ok: true });
    expect(await entryOf(stub, raised.eventId, id)).toMatchObject({ state: "delivered", leaseUntil: 0, final: false });
    expect(await stub.claimDeliveries(raised, 15)).toEqual([]);
    // A late failure for it, from an older try, changes nothing.
    await stub.recordDelivery(raised.eventId, id, { ok: false, reason: "http_5xx", final: false });
    expect(await entryOf(stub, raised.eventId, id)).toMatchObject({ state: "delivered" });
  });

  it("frees a failure that may pass for the next try, with attempts + 1 and the same webhook-id", async () => {
    const { stub, id } = await subscribed();
    const raised = event(NEWEST + 1);
    const [first] = await stub.claimDeliveries(raised, 15);
    await stub.recordDelivery(raised.eventId, id, { ok: false, reason: "http_5xx", final: false });
    expect(await entryOf(stub, raised.eventId, id)).toMatchObject({ state: "failed", lastError: "http_5xx", final: false, leaseUntil: 0, attempts: 1 });
    const [next] = await stub.claimDeliveries(raised, 15);
    expect(next.webhookId).toBe(first.webhookId);
    expect(await entryOf(stub, raised.eventId, id)).toMatchObject({ state: "leased", attempts: 2 });
  });

  it("treats a 410 as final: no try claims it again, and the subscription stays", async () => {
    const { stub, id } = await subscribed();
    const raised = event(NEWEST + 1);
    await stub.claimDeliveries(raised, 15);
    await stub.recordDelivery(raised.eventId, id, { ok: false, reason: "http_4xx", final: true });
    expect(await entryOf(stub, raised.eventId, id)).toMatchObject({ state: "failed", final: true });
    expect(await stub.claimDeliveries(raised, 15)).toEqual([]);
    expect(await subscriptionOf(stub, id)).toBeDefined();
  });

  it("keeps the safe cursor before a pending delivery, and moves it on once that delivery is done", async () => {
    const { stub, id } = await subscribed();
    const [first, second] = [event(NEWEST + 1), event(NEWEST + 2)];
    await stub.claimDeliveries(first, 15);
    await stub.recordDelivery(first.eventId, id, { ok: false, reason: "timeout", final: false });
    const [claim] = await stub.claimDeliveries(second, 15);
    // The first is still pending, so the second's body carries a cursor just before the first.
    expect(claim.watermark).toBe(NEWEST);
    await stub.recordDelivery(second.eventId, id, { ok: true });
    expect(await subscriptionOf(stub, id)).toMatchObject({ pending: [first.seq], highestDone: second.seq, watermark: NEWEST });
    await stub.claimDeliveries(first, 15);
    await stub.recordDelivery(first.eventId, id, { ok: true });
    expect(await subscriptionOf(stub, id)).toMatchObject({ pending: [], highestDone: second.seq, watermark: second.seq });
  });

  it("fails every pending delivery of an event for good when the dead-letter consumer gives up on it", async () => {
    const { stub, id } = await subscribed();
    const raised = event(NEWEST + 1);
    await stub.claimDeliveries(raised, 15);
    await stub.recordDelivery(raised.eventId, id, { ok: false, reason: "http_5xx", final: false });
    expect(await stub.failDeliveries(raised.eventId, "delivery failed after 5 tries")).toBe(1);
    expect(await entryOf(stub, raised.eventId, id)).toMatchObject({ state: "failed", final: true, lastError: "delivery failed after 5 tries" });
    expect(await subscriptionOf(stub, id)).toMatchObject({ pending: [], watermark: raised.seq });
    expect(await stub.claimDeliveries(raised, 15)).toEqual([]);
    // Nothing is pending any more, so a second call fails nothing.
    expect(await stub.failDeliveries(raised.eventId, "delivery failed after 5 tries")).toBe(0);
  });
});

describe("clean-up", () => {
  it("removes ledger entries older than 7 days at the next claim, and keeps younger ones", async () => {
    const { stub, id } = await subscribed();
    const [old, young] = [event(NEWEST + 1), event(NEWEST + 2)];
    for (const raised of [old, young]) {
      await stub.claimDeliveries(raised, 15);
      await stub.recordDelivery(raised.eventId, id, { ok: true });
    }
    await changeEntry(stub, old.eventId, id, { updatedAt: Date.now() - LEDGER_KEEP_MS - 1000 });
    await changeEntry(stub, young.eventId, id, { updatedAt: Date.now() - LEDGER_KEEP_MS + 60_000 });
    await stub.claimDeliveries(event(NEWEST + 3), 15);
    expect(await entryOf(stub, old.eventId, id)).toBeUndefined();
    expect(await entryOf(stub, young.eventId, id)).toBeDefined();
  });

  it("removes an expired subscription and its entries at the next claim, and claims nothing for it", async () => {
    const { stub, id } = await subscribed();
    const raised = event(NEWEST + 1);
    await stub.claimDeliveries(raised, 15);
    await runInDurableObject(stub, (_instance, state) => {
      const stored = state.storage.kv.get<StoredSubscription>(subscriptionKey(id));
      if (stored === undefined) throw new Error("No subscription stored.");
      state.storage.kv.put(subscriptionKey(id), { ...stored, refreshBefore: Date.now() - 1000 });
    });
    expect(await stub.claimDeliveries(event(NEWEST + 2), 15)).toEqual([]);
    expect(await subscriptionOf(stub, id)).toBeUndefined();
    expect(await entryOf(stub, raised.eventId, id)).toBeUndefined();
  });

  it("removes every subscription and ledger entry of a person removed from the company", async () => {
    const person = newPerson();
    const one = await subscribed(person);
    await subscribed(person, THRESHOLD_REACHED);
    await one.stub.claimDeliveries(event(NEWEST + 1), 15);
    expect(await one.stub.clearSubscriptions()).toBe(2);
    const left = await runInDurableObject(one.stub, (_instance, state) => [
      ...state.storage.kv.list({ prefix: SUBSCRIPTION_KEY_PREFIX }),
      ...state.storage.kv.list({ prefix: DELIVERY_KEY_PREFIX }),
    ]);
    expect(left).toEqual([]);
  });
});
