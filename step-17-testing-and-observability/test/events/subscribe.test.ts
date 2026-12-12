import { runInDurableObject } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "../../src/events/cursor";
import { DEFAULT_TTL_MS, MIN_TTL_MS, ORDER_CREATED, THRESHOLD_REACHED } from "../../src/events/names";
import { ResolveError } from "../../src/events/webhook/resolve";
import { SUBSCRIPTION_KEY_PREFIX, type StoredSubscription } from "../../src/state/subscriptions";
import { userState } from "../../src/state/user-state-client";
import { type EventsClient, eventsClient } from "../helpers/events-client";
import type { TestPerson } from "../helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";
import { type WebhookFake, installWebhookFake, isVerification, verifyStandardWebhook } from "../helpers/webhook-fake";

// Step 15: events/subscribe and events/unsubscribe (specs/step-15-events/tasks.md T027; contracts/
// events-extension.md), in both tiers, through the Worker with a raw 2026-07-28 client, against the
// fake network (test/helpers/webhook-fake.ts): nothing leaves the test. Each test has its own person,
// so each starts with no subscriptions and a full change limit.

/** A Standard Webhooks secret: whsec_ and the base64 of 32 random bytes. */
function newSecret(): string {
  return `whsec_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
}

/** The person's stored subscriptions, read inside their own object. */
async function storedFor(person: TestPerson): Promise<StoredSubscription[]> {
  return runInDurableObject(userState(person.identity), (_instance, state) =>
    [...state.storage.kv.list<StoredSubscription>({ prefix: SUBSCRIPTION_KEY_PREFIX })].map(([, value]) => value),
  );
}

type SubscribeResult = { id: string; refreshBefore: string; cursor: string; truncated: boolean };

describe.each([
  { tier: "a shared company", make: () => newSharedCompany() },
  { tier: "a dedicated company", make: () => newDedicatedCompany() },
])("events/subscribe in $tier", ({ make }) => {
  let company: NewCompany;
  let fake: ReturnType<typeof installWebhookFake>;
  let person: TestPerson;
  let client: EventsClient;
  let url: string;

  /** Subscribes the person's client: the event's name, the URL and a secret, plus any params. */
  const subscribe = (params: Record<string, unknown> = {}, as: EventsClient = client) =>
    as.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret: newSecret() }, ...params });

  beforeAll(async () => {
    company = await make();
  });

  beforeEach(async () => {
    fake = installWebhookFake();
    person = await personIn(company.orgId);
    client = await eventsClient({ token: person.token });
    url = `https://hooks-${crypto.randomUUID().slice(0, 8)}.example.com/stockroom`;
    fake.endpoint(url);
  });

  afterEach(() => fake.restore());

  it("subscribes a member after a signed handshake, in that member's own object only", async () => {
    const secret = newSecret();
    const before = Date.now();
    const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret } });
    expect(answer.status, answer.raw).toBe(200);
    const result = answer.result as unknown as SubscribeResult;
    expect(result.id).toMatch(/^sub_[0-9a-f]{32}$/);
    expect(result.truncated).toBe(false);
    expect(decodeCursor(result.cursor)).not.toBeNull();
    const refreshBefore = Date.parse(result.refreshBefore);
    expect(refreshBefore).toBeGreaterThanOrEqual(before + DEFAULT_TTL_MS);
    expect(refreshBefore).toBeLessThanOrEqual(Date.now() + DEFAULT_TTL_MS);
    // The secret is never in the result.
    expect(answer.raw).not.toContain(secret);

    const [handshake] = fake.verifications(url);
    expect(fake.verifications(url)).toHaveLength(1);
    expect(handshake.redirect).toBe("manual");
    expect(handshake.headers["webhook-id"]).toMatch(/^msg_verification_/);
    expect(handshake.headers["x-mcp-subscription-id"]).toBe(result.id);
    expect(await verifyStandardWebhook(handshake, secret)).toBe(true);

    expect((await storedFor(person)).map((subscription) => [subscription.id, subscription.url, subscription.name])).toEqual([
      [result.id, url, ORDER_CREATED],
    ]);
    expect(await storedFor(await personIn(company.orgId))).toEqual([]);
  });

  it.each([
    ["a wrong echo", { verification: "wrong-echo" as const }, "challenge_failed"],
    ["a redirect, which isn't followed", { verification: { redirect: "https://elsewhere.example.com/" } }, "challenge_failed"],
    ["a 500", { verification: { status: 500 } }, "http_5xx"],
    ["no answer in 5 seconds", { verification: "timeout" as const }, "timeout"],
  ])("refuses the subscription after %s, and stores nothing", async (_what, behaviour, reason) => {
    fake.behave(url, behaviour);
    const answer = await subscribe();
    expect(answer.error).toEqual({ code: -32027, message: expect.any(String), data: { reason } });
    expect(await storedFor(person)).toEqual([]);
    expect(fake.sent.every((request) => request.url === url)).toBe(true);
  }, 15_000);

  it.each([
    ["http", "http://hooks.example.com/stockroom"],
    ["an IP address", "https://104.16.0.1/stockroom"],
    ["localhost", "https://localhost/stockroom"],
    ["a name that resolves to a private address", "https://inside.example.com/stockroom"],
  ])("refuses %s with -32602, and sends nothing", async (_what, address) => {
    fake.dns("inside.example.com", ["10.0.0.5"]);
    const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url: address, secret: newSecret() } });
    expect(answer.error?.code).toBe(-32602);
    expect(answer.error?.data).toEqual({ field: "delivery.url" });
    expect(fake.sent).toEqual([]);
    expect(await storedFor(person)).toEqual([]);
  });

  it("refuses a bad secret with -32602", async () => {
    for (const secret of ["not-a-secret", "whsec_short", `whsec_${btoa("x".repeat(23))}`]) {
      const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret } });
      expect(answer.error?.code).toBe(-32602);
      expect(answer.error?.message).not.toContain(secret);
    }
    expect(fake.sent).toEqual([]);
  });

  it("keeps one subscription when the same one is made twice: refreshed, with no second handshake", async () => {
    const first = (await subscribe()).result as unknown as SubscribeResult;
    const second = (await subscribe()).result as unknown as SubscribeResult;
    expect(second.id).toBe(first.id);
    expect(Date.parse(second.refreshBefore)).toBeGreaterThanOrEqual(Date.parse(first.refreshBefore));
    expect(fake.verifications(url)).toHaveLength(1);
    expect(await storedFor(person)).toHaveLength(1);
  });

  it("says truncated for a new subscription given a cursor behind the newest, and ignores the cursor on a refresh", async () => {
    // One order first, so the company has an event to be behind.
    expect((await client.callTool("create_order", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] })).result?.isError).not.toBe(true);
    const behind = encodeCursor(0, Date.now());
    const made = (await subscribe({ cursor: behind })).result as unknown as SubscribeResult;
    expect(made.truncated).toBe(true);
    expect(decodeCursor(made.cursor)?.seq).toBeGreaterThan(0);
    const refreshed = (await subscribe({ cursor: behind })).result as unknown as SubscribeResult;
    expect(refreshed.truncated).toBe(false);
    expect(decodeCursor(refreshed.cursor)?.seq).toBe(decodeCursor(made.cursor)?.seq);
    // An absent cursor is null: a new subscription to the other event starts at the newest, not truncated.
    const other = (await subscribe({ name: THRESHOLD_REACHED })).result as unknown as SubscribeResult;
    expect(other.truncated).toBe(false);
  });

  it("challenges a URL once per person: not again for the other event, but again for another person", async () => {
    expect((await subscribe()).status).toBe(200);
    expect((await subscribe({ name: THRESHOLD_REACHED })).status).toBe(200);
    expect(fake.verifications(url)).toHaveLength(1);
    const other = await eventsClient({ token: (await personIn(company.orgId)).token });
    expect((await subscribe({}, other)).status).toBe(200);
    expect(fake.verifications(url)).toHaveLength(2);
  });

  it("clamps a short ttlMs up to 60 seconds instead of refusing it", async () => {
    const before = Date.now();
    const result = (await subscribe({ ttlMs: 1000 })).result as unknown as SubscribeResult;
    const granted = Date.parse(result.refreshBefore);
    expect(granted).toBeGreaterThanOrEqual(before + MIN_TTL_MS);
    expect(granted).toBeLessThanOrEqual(Date.now() + MIN_TTL_MS);
  });

  it("refuses a fifth subscription with -32025", async () => {
    for (let n = 0; n < 4; n += 1) {
      const address = `https://hooks-${n}-${crypto.randomUUID().slice(0, 6)}.example.com/x`;
      fake.endpoint(address);
      const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url: address, secret: newSecret() } });
      expect(answer.status, answer.raw).toBe(200);
    }
    const fifth = await subscribe();
    expect(fifth.error).toEqual({ code: -32025, message: expect.any(String), data: { limit: "subscriptions", max: 4 } });
    expect(await storedFor(person)).toHaveLength(4);
  });

  it("refuses a change over the person's limit with -32025", async () => {
    // Twenty changes a minute: the first subscribe and 19 refreshes, then one too many.
    for (let n = 0; n < 20; n += 1) expect((await subscribe()).status).toBe(200);
    const over = await subscribe();
    expect(over.error).toEqual({ code: -32025, message: expect.any(String), data: { limit: "changes", max: 20 } });
  });

  it("removes a subscription on unsubscribe, and gives -32023 the second time", async () => {
    const made = (await subscribe()).result as unknown as SubscribeResult;
    const gone = await client.unsubscribe({ name: ORDER_CREATED, arguments: {}, delivery: { url } });
    expect(gone.status, gone.raw).toBe(200);
    expect(await storedFor(person)).toEqual([]);
    const again = await client.unsubscribe({ name: ORDER_CREATED, arguments: {}, delivery: { url } });
    expect(again.error).toEqual({ code: -32023, message: expect.any(String), data: { kind: "subscription" } });
    expect(made.id).toMatch(/^sub_/);
  });

  it("refuses a host whose lookup fails, with -32027 and nothing sent", async () => {
    const address = "https://unknown-host.example.com/x";
    fake.dns("unknown-host.example.com", new ResolveError("resolver_error"));
    const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url: address, secret: newSecret() } });
    expect(answer.error?.code).toBe(-32027);
    expect(fake.sent.filter((request) => isVerification(request.json))).toEqual([]);
  });
});

describe("the subscriptions stay in the caller's object", () => {
  let fake: WebhookFake & { restore: () => void };
  beforeEach(() => {
    fake = installWebhookFake();
  });
  afterEach(() => fake.restore());

  it("never lets one person remove another's subscription to the same URL and event", async () => {
    const company = await newSharedCompany();
    const url = "https://shared-hook.example.com/x";
    fake.endpoint(url);
    const [first, second] = [await personIn(company.orgId), await personIn(company.orgId)];
    const firstClient = await eventsClient({ token: first.token });
    const secondClient = await eventsClient({ token: second.token });
    expect((await firstClient.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret: newSecret() } })).status).toBe(200);
    const theirs = await secondClient.unsubscribe({ name: ORDER_CREATED, arguments: {}, delivery: { url } });
    expect(theirs.error?.data).toEqual({ kind: "subscription" });
    expect(await storedFor(first)).toHaveLength(1);
  });
});
