import { createExecutionContext, createMessageBatch, getQueueResult, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import worker from "../../src/index";
import { decodeCursor } from "../../src/events/cursor";
import { ORDER_CREATED, THRESHOLD_REACHED } from "../../src/events/names";
import { messagesFor } from "../../src/events/publish";
import { RETRY_DELAYS_SECONDS } from "../../src/events/queue-names";
import { queueNames } from "../../src/shared/resource-names";
import { transport } from "../../src/events/webhook/transport";
import { SUBSCRIPTION_KEY_PREFIX, type StoredSubscription, subscriptionKey } from "../../src/state/subscriptions";
import { userState } from "../../src/state/user-state-client";
import { type EventsClient, eventsClient } from "../helpers/events-client";
import { type LogWatch, type OutboxRow, outboxRows, waitForPublished, watchLogs } from "../helpers/events";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import type { TestPerson } from "../helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";
import { type WebhookFake, installWebhookFake, verifyStandardWebhook } from "../helpers/webhook-fake";

/** This environment's events queues (step 18: the names start with WORKER_NAME). */
const { events: EVENTS_QUEUE, eventsDlq: EVENTS_DLQ } = queueNames(env.WORKER_NAME);

// Step 15: delivery to webhook subscribers, the happy path (specs/step-15-events/tasks.md T028;
// contracts/event-delivery.md), in both tiers, against the fake network. An order placed through the
// Worker sends its message to the local events queue, whose broker runs the consumer in the background:
// each test waits for the consumer's "event.handled" line for its event. A test that needs a failure
// runs the consumer itself on a message it chose, for an event the owner added, so no retry is left
// running in the background. One fake serves the whole company, so every subscriber's endpoint keeps
// answering while later tests place orders.

const LINES = [{ product_code: "P-1", quantity: 1 }];
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** A Standard Webhooks secret: whsec_ and the base64 of 32 random bytes. */
function newSecret(): string {
  return `whsec_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
}

/** Runs the Worker's queue handler on one message the test chose, as the queue would on try `attempts`. */
async function runQueue(queue: string, body: unknown, attempts = 1) {
  const batch = createMessageBatch(queue, [{ id: crypto.randomUUID(), timestamp: new Date(), attempts, body }]);
  const [retry] = batch.messages.map((message) => vi.spyOn(message, "retry"));
  const ctx = createExecutionContext();
  await worker.queue(batch, env);
  return { result: await getQueueResult(batch, ctx), retry };
}

/** Adds an event as the owner, with no message sent for it, and gives the message that would carry it. */
async function addEvent(owner: pg.Client, orgId: string, userId: string, name = ORDER_CREATED) {
  const { rows } = await owner.query<{ seq: number }>(
    `INSERT INTO public.event_sequences AS s (org_id, last_seq) VALUES ($1, 1)
     ON CONFLICT (org_id) DO UPDATE SET last_seq = s.last_seq + 1 RETURNING s.last_seq::int AS seq`,
    [orgId],
  );
  const data =
    name === ORDER_CREATED
      ? { order_id: 1, order_date: "2026-12-01", total: "1.00", currency: "PKR", customer_name: "Test" }
      : { month: "2026-12", total: "1.00", threshold: "1.00", currency: "PKR" };
  const inserted = await owner.query<{ event_id: string }>(
    `INSERT INTO public.event_outbox (org_id, seq, name, data, dedup_key, created_by, request_id)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, 'delivery-test') RETURNING event_id::text`,
    [orgId, rows[0].seq, name, JSON.stringify(data), name === ORDER_CREATED ? null : `${name}:x:${crypto.randomUUID()}`, userId],
  );
  const eventId = inserted.rows[0].event_id;
  return { eventId, seq: rows[0].seq, body: { v: 1, envelope: { orgId, userId, requestId: "delivery-test" }, event_id: eventId, continued: 0 } };
}

/** A subscriber: a member, their client, their endpoint, their secret and their subscription's ID. */
interface Subscriber {
  person: TestPerson;
  client: EventsClient;
  url: string;
  secret: string;
  id: string;
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("delivery in $tier", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let fake: WebhookFake & { restore: () => void };
  let logs: LogWatch;
  let buyer: EventsClient;

  /** A new member subscribed to order.created at their own endpoint. */
  async function subscriber(secret = newSecret()): Promise<Subscriber> {
    const person = await personIn(company.orgId);
    const client = await eventsClient({ token: person.token });
    const url = `https://hooks-${crypto.randomUUID().slice(0, 8)}.example.com/stockroom`;
    fake.endpoint(url);
    const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret } });
    expect(answer.status, answer.raw).toBe(200);
    return { person, client, url, secret, id: (answer.result as { id: string }).id };
  }

  /** Places an order as the buyer, and waits until the consumer has handled its event. Gives the event's row. */
  async function orderAndWait(): Promise<OutboxRow> {
    const answer = await buyer.callTool("create_order", { customer_id: 1, lines: LINES });
    expect(answer.result?.isError, answer.raw).not.toBe(true);
    const orderId = (answer.result?.structuredContent as { order_id: number }).order_id;
    const row = (await outboxRows(owner, company.orgId)).find((outbox) => outbox.name === ORDER_CREATED && outbox.data.order_id === orderId);
    if (row === undefined) throw new Error("The order raised no event.");
    await logs.waitFor((line) => line.event === "event.handled" && line.event_id === row.event_id);
    return row;
  }

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    fake = installWebhookFake();
    logs = watchLogs();
    buyer = await eventsClient({ token: (await personIn(company.orgId)).token });
  });

  afterAll(async () => {
    await waitForPublished(owner, company.orgId);
    logs.restore();
    fake.restore();
    await owner.end();
  });

  it("puts one message on the queue for the event: the envelope and the event's ID, nothing else", async () => {
    expect(messagesFor({ orgId: "org-1", userId: "user_1", requestId: "req-1" }, ["00000000-0000-4000-8000-000000000001"])).toEqual([
      { v: 1, envelope: { orgId: "org-1", userId: "user_1", requestId: "req-1" }, event_id: "00000000-0000-4000-8000-000000000001", continued: 0 },
    ]);
    const row = await orderAndWait();
    expect(logs.lines().filter((line) => line.event === "event.published" && line.event_id === row.event_id)).toEqual([
      { org: company.orgId, request: row.request_id, event: "event.published", event_id: row.event_id },
    ]);
  });

  it("sends one signed POST with the contract's headers and body, whose cursor is a safe watermark", async () => {
    const sub = await subscriber();
    const row = await orderAndWait();
    const deliveries = fake.deliveries(sub.url);
    expect(deliveries).toHaveLength(1);
    const [request] = deliveries;
    expect(request.method).toBe("POST");
    expect(request.redirect).toBe("manual");
    expect(request.timed).toBe(true);
    expect(request.headers["content-type"]).toMatch(/^application\/json/);
    expect(request.headers["webhook-id"]).toMatch(/^msg_[A-Za-z0-9_-]+$/);
    expect(Math.abs(Number(request.headers["webhook-timestamp"]) - Date.now() / 1000)).toBeLessThan(60);
    expect(request.headers["x-mcp-subscription-id"]).toBe(sub.id);
    // Step 16: a delivery carries the server's signature, never a person's access token (SECURITY.md).
    expect(request.headers.authorization).toBeUndefined();
    expect(JSON.stringify(request.headers)).not.toMatch(/bearer/i);
    expect(await verifyStandardWebhook(request, sub.secret)).toBe(true);
    expect(await verifyStandardWebhook(request, newSecret())).toBe(false);

    const body = request.json as { eventId: string; name: string; timestamp: string; data: unknown; cursor: string };
    expect(body).toEqual({ eventId: row.event_id, name: ORDER_CREATED, timestamp: expect.stringMatching(ISO_UTC), data: row.data, cursor: expect.any(String) });
    // Never the event's own position: everything before it was handed over, so the cursor is just before it.
    expect(decodeCursor(body.cursor)?.seq).toBe(row.seq - 1);

    // The next event's body moves the cursor on to the first event, now delivered.
    const next = await orderAndWait();
    const [, second] = fake.deliveries(sub.url);
    expect((second.json as { eventId: string; cursor: string }).eventId).toBe(next.event_id);
    expect(decodeCursor((second.json as { cursor: string }).cursor)?.seq).toBe(row.seq);
    expect((await outboxRows(owner, company.orgId)).find((outbox) => outbox.event_id === row.event_id)?.published).toBe(true);
  });

  it("signs with both secrets for 10 minutes after a refresh brings a new one", async () => {
    const sub = await subscriber();
    const replacement = newSecret();
    const refreshed = await sub.client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url: sub.url, secret: replacement } });
    expect((refreshed.result as { id: string }).id).toBe(sub.id);
    await orderAndWait();
    const [request] = fake.deliveries(sub.url);
    expect(request.headers["webhook-signature"].split(" ")).toHaveLength(2);
    expect(await verifyStandardWebhook(request, replacement)).toBe(true);
    expect(await verifyStandardWebhook(request, sub.secret)).toBe(true);
  });

  it("sends nothing to a member who unsubscribed, or to one with no subscription", async () => {
    const sub = await subscriber();
    expect((await sub.client.unsubscribe({ name: ORDER_CREATED, arguments: {}, delivery: { url: sub.url } })).status).toBe(200);
    const sentBefore = fake.sent.length;
    const kept = await subscriber();
    await orderAndWait();
    expect(fake.deliveries(sub.url)).toEqual([]);
    // Only the subscribers still subscribed got it: the endpoints of earlier tests, and the new one.
    expect(fake.sent.slice(sentBefore).every((request) => request.url !== sub.url)).toBe(true);
    expect(fake.deliveries(kept.url)).toHaveLength(1);
  });

  it("skips an expired subscription and removes it", async () => {
    const sub = await subscriber();
    const stub = userState(sub.person.identity);
    await runInDurableObject(stub, (_instance, state) => {
      const stored = state.storage.kv.get<StoredSubscription>(subscriptionKey(sub.id));
      if (stored === undefined) throw new Error("No subscription stored.");
      state.storage.kv.put(subscriptionKey(sub.id), { ...stored, refreshBefore: Date.now() - 1000 });
    });
    await orderAndWait();
    expect(fake.deliveries(sub.url)).toEqual([]);
    const left = await runInDurableObject(stub, (_instance, state) => [...state.storage.kv.list({ prefix: SUBSCRIPTION_KEY_PREFIX })].length);
    expect(left).toBe(0);
  });

  it("sends a threshold event only to the subscribers of sales.threshold_reached, and poll by name gives it", async () => {
    const watcher = await subscriber();
    fake.endpoint(`${watcher.url}/target`);
    const answer = await watcher.client.subscribe({
      name: THRESHOLD_REACHED,
      arguments: {},
      delivery: { mode: "webhook", url: `${watcher.url}/target`, secret: watcher.secret },
    });
    expect(answer.status, answer.raw).toBe(200);
    const from = (await watcher.client.poll({ name: THRESHOLD_REACHED, arguments: {}, cursor: null })).result as { cursor: string };
    // A target just above this month's sales, so the next order crosses it.
    const { rows } = await owner.query<{ total: string }>(
      `SELECT coalesce(sum(i.quantity * i.unit_price), 0)::numeric(14, 2)::text AS total
         FROM public.orders AS o JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
        WHERE o.org_id = $1 AND to_char(o.order_date, 'YYYY-MM') = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM')`,
      [company.orgId],
    );
    const target = (Number(rows[0].total) + 1).toFixed(2);
    await owner.query(
      `INSERT INTO public.company_playbooks (org_id, monthly_revenue_target, updated_by) VALUES ($1, $2::numeric, 'delivery_test')
       ON CONFLICT (org_id) DO UPDATE SET monthly_revenue_target = EXCLUDED.monthly_revenue_target`,
      [company.orgId, target],
    );
    await orderAndWait();
    const threshold = (await outboxRows(owner, company.orgId)).find((row) => row.name === THRESHOLD_REACHED);
    if (threshold === undefined) throw new Error("No threshold event was raised.");
    await logs.waitFor((line) => line.event === "event.handled" && line.event_id === threshold.event_id);
    // The threshold subscription got it; the same person's order.created subscription got the order only.
    expect(fake.deliveries(`${watcher.url}/target`).map((request) => (request.json as { eventId: string }).eventId)).toEqual([threshold.event_id]);
    expect(fake.deliveries(watcher.url).map((request) => (request.json as { name: string }).name)).toEqual([ORDER_CREATED]);
    const polled = (await watcher.client.poll({ name: THRESHOLD_REACHED, arguments: {}, cursor: from.cursor })).result as {
      events: { eventId: string; data: unknown }[];
    };
    expect(polled.events).toEqual([expect.objectContaining({ eventId: threshold.event_id, data: threshold.data })]);
    // The body's event is the one poll gives: the same ID and content.
    expect(fake.deliveries(`${watcher.url}/target`)[0].json).toMatchObject({ eventId: polled.events[0].eventId, data: polled.events[0].data });
    await owner.query("UPDATE public.company_playbooks SET monthly_revenue_target = NULL WHERE org_id = $1", [company.orgId]);
  });

  it("answers create_order before any endpoint has answered: the call only sends the queue message", async () => {
    const sub = await subscriber();
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const send = transport.fetch;
    transport.fetch = async (url, init) => {
      await gate;
      return send(url, init);
    };
    try {
      const answer = await buyer.callTool("create_order", { customer_id: 1, lines: LINES });
      expect(answer.result?.isError, answer.raw).not.toBe(true);
      // The order is saved and answered while every endpoint is still waiting.
      expect(fake.deliveries(sub.url)).toEqual([]);
    } finally {
      release();
      transport.fetch = send;
    }
    await waitForPublished(owner, company.orgId);
    await vi.waitUntil(() => fake.deliveries(sub.url).length === 1, { timeout: 30_000, interval: 50 });
  });

  it("sends each subscriber one POST when the same message comes twice, one after the other or at once", async () => {
    const sub = await subscriber();
    const first = await addEvent(owner, company.orgId, sub.person.identity.userId);
    await runQueue(EVENTS_QUEUE, first.body);
    await runQueue(EVENTS_QUEUE, first.body);
    const second = await addEvent(owner, company.orgId, sub.person.identity.userId);
    await Promise.all([runQueue(EVENTS_QUEUE, second.body), runQueue(EVENTS_QUEUE, second.body)]);
    const ids = fake.deliveries(sub.url).map((request) => (request.json as { eventId: string }).eventId);
    expect(ids.filter((id) => id === first.eventId)).toHaveLength(1);
    expect(ids.filter((id) => id === second.eventId)).toHaveLength(1);
  });

  it("checks the address again just before sending: a host that now resolves to a private address gets nothing", async () => {
    const sub = await subscriber();
    fake.dns(new URL(sub.url).hostname, ["10.0.0.5"]);
    // An event the owner adds, delivered by this test itself, so the retry it asks for doesn't run later.
    const { rows } = await owner.query<{ seq: number }>(
      `INSERT INTO public.event_sequences AS s (org_id, last_seq) VALUES ($1, 1)
       ON CONFLICT (org_id) DO UPDATE SET last_seq = s.last_seq + 1 RETURNING s.last_seq::int AS seq`,
      [company.orgId],
    );
    const inserted = await owner.query<{ event_id: string }>(
      `INSERT INTO public.event_outbox (org_id, seq, name, data, created_by, request_id)
       VALUES ($1, $2, 'order.created', '{"order_id": 1, "order_date": "2026-12-01", "total": "1.00", "currency": "PKR", "customer_name": "Test"}'::jsonb,
               $3, 'delivery-test') RETURNING event_id::text`,
      [company.orgId, rows[0].seq, sub.person.identity.userId],
    );
    const eventId = inserted.rows[0].event_id;
    const body = { v: 1, envelope: { orgId: company.orgId, userId: sub.person.identity.userId, requestId: "delivery-test" }, event_id: eventId, continued: 0 };
    const batch = createMessageBatch(EVENTS_QUEUE, [{ id: crypto.randomUUID(), timestamp: new Date(), attempts: 1, body }]);
    const [retry] = batch.messages.map((message) => vi.spyOn(message, "retry"));
    const ctx = createExecutionContext();
    await worker.queue(batch, env);
    const result = await getQueueResult(batch, ctx);
    expect(fake.requests(sub.url)).toHaveLength(1);
    expect(fake.deliveries(sub.url)).toEqual([]);
    // The failure may pass (the address may change back), so the message is tried again in 30 seconds.
    expect(result.retryMessages.map((message) => message.msgId)).toHaveLength(1);
    expect(retry).toHaveBeenCalledWith({ delaySeconds: 30 });
    expect(logs.lines()).toContainEqual(
      expect.objectContaining({ event: "event.delivery_failed", event_id: eventId, subscription: sub.id, reason: "connection_refused", final: false }),
    );
    // Put the address back and unsubscribe, so no later test sees this subscriber fail.
    fake.dns(new URL(sub.url).hostname, ["104.16.0.1"]);
    await sub.client.unsubscribe({ name: ORDER_CREATED, arguments: {}, delivery: { url: sub.url } });
  });
});

// Step 15, User Stories 3 and 4: retries, the dead-letter queue and the ledger (tasks T045 and T051),
// in a company of its own with one or two subscribers, each try run by the test itself.
describe("retries and the dead-letter queue", () => {
  let company: NewCompany;
  let owner: pg.Client;
  let fake: WebhookFake & { restore: () => void };
  let logs: LogWatch;

  /** A new member of the company subscribed to order.created at a new endpoint. */
  async function subscriber(): Promise<Subscriber> {
    const person = await personIn(company.orgId);
    const client = await eventsClient({ token: person.token });
    const url = `https://retry-${crypto.randomUUID().slice(0, 8)}.example.com/hook`;
    const secret = newSecret();
    fake.endpoint(url);
    const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret } });
    expect(answer.status, answer.raw).toBe(200);
    return { person, client, url, secret, id: (answer.result as { id: string }).id };
  }

  /** Removes a subscriber, so the next test's events go to its own only. */
  async function leave(sub: Subscriber): Promise<void> {
    await sub.client.unsubscribe({ name: ORDER_CREATED, arguments: {}, delivery: { url: sub.url } });
  }

  beforeAll(async () => {
    company = await newSharedCompany();
    owner = await ownerClient();
    fake = installWebhookFake();
    logs = watchLogs();
  });

  afterAll(async () => {
    await waitForPublished(owner, company.orgId);
    logs.restore();
    fake.restore();
    await owner.end();
  });

  it("tries a 500 again after 30 seconds, and the next try delivers with the same webhook-id", async () => {
    const sub = await subscriber();
    fake.behave(sub.url, { delivery: { status: 500 } });
    const event = await addEvent(owner, company.orgId, sub.person.identity.userId);
    const first = await runQueue(EVENTS_QUEUE, event.body, 1);
    expect(first.retry).toHaveBeenCalledWith({ delaySeconds: 30 });
    fake.behave(sub.url, { delivery: "echo" });
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const second = await runQueue(EVENTS_QUEUE, event.body, 2);
    expect(second.retry).not.toHaveBeenCalled();
    expect(second.result.explicitAcks).toHaveLength(1);
    const [failed, delivered] = fake.deliveries(sub.url);
    expect(delivered.headers["webhook-id"]).toBe(failed.headers["webhook-id"]);
    expect(delivered.headers["webhook-timestamp"]).not.toBe(failed.headers["webhook-timestamp"]);
    expect(delivered.headers["webhook-signature"]).not.toBe(failed.headers["webhook-signature"]);
    expect(await verifyStandardWebhook(delivered, sub.secret)).toBe(true);
    await leave(sub);
  });

  it("waits 30, 60, 120 and 240 seconds between the tries", async () => {
    const sub = await subscriber();
    fake.behave(sub.url, { delivery: { status: 503 } });
    const event = await addEvent(owner, company.orgId, sub.person.identity.userId);
    const delays: unknown[] = [];
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const { retry } = await runQueue(EVENTS_QUEUE, event.body, attempt);
      delays.push(retry.mock.calls[0]?.[0]);
    }
    expect(delays).toEqual(RETRY_DELAYS_SECONDS.map((delaySeconds) => ({ delaySeconds })));
    await leave(sub);
  });

  it.each([410, 413])("doesn't try a %i again, and keeps the subscription", async (status) => {
    const sub = await subscriber();
    fake.behave(sub.url, { delivery: { status } });
    const event = await addEvent(owner, company.orgId, sub.person.identity.userId);
    const { retry, result } = await runQueue(EVENTS_QUEUE, event.body);
    expect(retry).not.toHaveBeenCalled();
    expect(result.explicitAcks).toHaveLength(1);
    expect(fake.deliveries(sub.url)).toHaveLength(1);
    const status_ = await userState(sub.person.identity).subscriptionStatus(sub.id, sub.url);
    expect(status_.live).toBe(true);
    // A later try of the same message sends nothing more to it.
    await runQueue(EVENTS_QUEUE, event.body, 2);
    expect(fake.deliveries(sub.url)).toHaveLength(1);
    await leave(sub);
  });

  it.each([
    ["a timeout", "timeout" as const],
    ["a refused connection", "refuse" as const],
    ["a redirect", { redirect: "https://elsewhere.example.com/" }],
  ])("tries again after %s", async (_what, delivery) => {
    const sub = await subscriber();
    fake.behave(sub.url, { delivery });
    const event = await addEvent(owner, company.orgId, sub.person.identity.userId);
    const { retry } = await runQueue(EVENTS_QUEUE, event.body);
    expect(retry).toHaveBeenCalledWith({ delaySeconds: 30 });
    await leave(sub);
  }, 15_000);

  it("retries only the subscriber that failed, with the same webhook-id and a new timestamp and signature", async () => {
    const [good, bad] = [await subscriber(), await subscriber()];
    fake.behave(bad.url, { delivery: { status: 500 } });
    const event = await addEvent(owner, company.orgId, good.person.identity.userId);
    await runQueue(EVENTS_QUEUE, event.body, 1);
    fake.behave(bad.url, { delivery: "echo" });
    // Over a second later, so the retry's timestamp (in seconds) is a new one.
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await runQueue(EVENTS_QUEUE, event.body, 2);
    expect(fake.deliveries(good.url)).toHaveLength(1);
    const [failed, retried] = fake.deliveries(bad.url);
    expect(fake.deliveries(bad.url)).toHaveLength(2);
    expect(retried.headers["webhook-id"]).toBe(failed.headers["webhook-id"]);
    expect(retried.headers["webhook-timestamp"]).not.toBe(failed.headers["webhook-timestamp"]);
    expect(retried.headers["webhook-signature"]).not.toBe(failed.headers["webhook-signature"]);
    // One eventId everywhere: both subscribers' bodies carry the event's own.
    for (const request of [...fake.deliveries(good.url), retried]) expect((request.json as { eventId: string }).eventId).toBe(event.eventId);
    await Promise.all([leave(good), leave(bad)]);
  });

  it("sets the event aside after the last try, marks its deliveries failed, and poll still gives it", async () => {
    const sub = await subscriber();
    fake.behave(sub.url, { delivery: { status: 500 } });
    const from = (await sub.client.poll({ name: ORDER_CREATED, arguments: {}, cursor: null })).result as { cursor: string };
    const event = await addEvent(owner, company.orgId, sub.person.identity.userId);
    await runQueue(EVENTS_QUEUE, event.body, 5);
    const { result } = await runQueue(EVENTS_DLQ, event.body, 1);
    expect(result.explicitAcks).toHaveLength(1);
    const row = (await outboxRows(owner, company.orgId)).find((outbox) => outbox.event_id === event.eventId);
    expect(row?.set_aside_reason).toBe("delivery failed after 5 tries");
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "event.set_aside", event_id: event.eventId, changed: true, failed: 1 }));
    // The ledger entry is failed for good: another copy of the message sends nothing.
    fake.behave(sub.url, { delivery: "echo" });
    await runQueue(EVENTS_QUEUE, event.body, 1);
    expect(fake.deliveries(sub.url)).toHaveLength(1);
    const polled = (await sub.client.poll({ name: ORDER_CREATED, arguments: {}, cursor: from.cursor })).result as { events: { eventId: string }[] };
    expect(polled.events.map((polledEvent) => polledEvent.eventId)).toContain(event.eventId);
    await leave(sub);
  });
});

// Step 15, User Story 4: one invocation sends at most 15 requests, then hands on (research R12).
describe("the send budget", () => {
  it("hands the rest to a continuation after 15 sends, sending nothing twice, and stops after 20 continuations", async () => {
    const company = await newSharedCompany();
    const owner = await ownerClient();
    const fake = installWebhookFake();
    const logs = watchLogs();
    try {
      // Sixteen subscriptions: four people with four endpoints each.
      const urls: string[] = [];
      let userId = "";
      for (let person = 0; person < 4; person += 1) {
        const member = await personIn(company.orgId);
        userId = member.identity.userId;
        const client = await eventsClient({ token: member.token });
        for (let n = 0; n < 4; n += 1) {
          const url = `https://budget-${person}-${n}-${crypto.randomUUID().slice(0, 6)}.example.com/hook`;
          fake.endpoint(url);
          urls.push(url);
          const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret: newSecret() } });
          expect(answer.status, answer.raw).toBe(200);
        }
      }
      const event = await addEvent(owner, company.orgId, userId);
      await runQueue(EVENTS_QUEUE, event.body);
      // Read from the log, since the continuation may already be running in the background.
      const handled = (continued: number) =>
        logs.lines().find((line) => line.event === "event.handled" && line.event_id === event.eventId && line.continued === continued);
      expect(handled(0)).toMatchObject({ delivered: 15, failed: 0, retry: false, budget_left: 0 });
      expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "event.continued", event_id: event.eventId, continued: 0 }));
      // The continuation goes through the queue, and its consumer sends the sixteenth.
      await logs.waitFor((line) => line.event === "event.handled" && line.event_id === event.eventId && line.continued === 1);
      expect(handled(1)).toMatchObject({ delivered: 1, failed: 0, retry: false, budget_left: 14 });
      expect(urls.map((url) => fake.deliveries(url).length)).toEqual(urls.map(() => 1));

      // The twentieth continuation sends no other: it says so instead.
      const last = await addEvent(owner, company.orgId, userId);
      await runQueue(EVENTS_QUEUE, { ...last.body, continued: 20 });
      expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "event.budget_exhausted", event_id: last.eventId }));
      expect(logs.lines().filter((line) => line.event === "event.continued" && line.event_id === last.eventId)).toEqual([]);
      await waitForPublished(owner, company.orgId);
    } finally {
      logs.restore();
      fake.restore();
      await owner.end();
    }
  }, 60_000);
});
