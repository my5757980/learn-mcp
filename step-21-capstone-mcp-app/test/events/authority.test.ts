import { createExecutionContext, runInDurableObject } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import worker from "../../src/index";
import { ORDER_CREATED } from "../../src/events/names";
import { DELIVERY_KEY_PREFIX } from "../../src/state/deliveries";
import { SUBSCRIPTION_KEY_PREFIX } from "../../src/state/subscriptions";
import type { UserState } from "../../src/state/user-state";
import { userState } from "../../src/state/user-state-client";
import type { Role } from "../../src/tenant";
import { type EventsClient, eventsClient } from "../helpers/events-client";
import { type LogWatch, type OutboxRow, outboxRows, waitForPublished, watchLogs } from "../helpers/events";
import { type Send, call, connectClient } from "../helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { type TestPerson, addMembership, removeMembership, setRole } from "../helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";
import { type WebhookFake, installWebhookFake } from "../helpers/webhook-fake";

// Step 15, User Story 5: authority at delivery time (specs/step-15-events/tasks.md T056; spec FR on
// removal; AGENTS.md "Authority at run time"), in both tiers. The consumer reads the company's members
// from D1 right before each delivery, so a person removed since subscribing gets nothing, whatever
// their object still holds. remove_member also clears the removed person's subscriptions and ledger,
// as a best effort that never fails the removal.

const LINES = [{ product_code: "P-1", quantity: 1 }];

/** A Standard Webhooks secret: whsec_ and the base64 of 32 random bytes. */
function newSecret(): string {
  return `whsec_${btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))}`;
}

/** A seeded person's email, as seedPerson stores it. */
const emailOf = (someone: TestPerson) => `${someone.identity.userId}@stockroom.test`;

/** A subscriber: a person of the company, their client, their endpoint and their subscription's ID. */
interface Subscriber {
  person: TestPerson;
  client: EventsClient;
  url: string;
  id: string;
}

/** What a person's object in their company holds for events: subscription and ledger keys. */
async function storedKeys(person: TestPerson): Promise<string[]> {
  return runInDurableObject(userState(person.identity), (_instance, state) => [
    ...[...state.storage.kv.list({ prefix: SUBSCRIPTION_KEY_PREFIX })].map(([key]) => key),
    ...[...state.storage.kv.list({ prefix: DELIVERY_KEY_PREFIX })].map(([key]) => key),
  ]);
}

/** The person's role in the company in D1, or null when they aren't a member. */
async function roleIn(person: TestPerson, orgId: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2")
    .bind(person.identity.userId, orgId)
    .first<{ role: string }>();
  return row?.role ?? null;
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("a person's events after a change of membership, in $tier", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let fake: WebhookFake & { restore: () => void };
  let logs: LogWatch;
  let buyer: EventsClient;
  let admin: TestPerson;
  let adminClient: EventsClient;

  /** A new person of the company, subscribed to order.created at their own endpoint. */
  async function subscriber(role: Role = "member"): Promise<Subscriber> {
    const person = await personIn(company.orgId, role);
    const client = await eventsClient({ token: person.token });
    const url = `https://hooks-${crypto.randomUUID().slice(0, 8)}.example.com/stockroom`;
    fake.endpoint(url);
    const answer = await client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url, secret: newSecret() } });
    expect(answer.status, answer.raw).toBe(200);
    return { person, client, url, id: (answer.result as { id: string }).id };
  }

  /**
   * Step 16: remove_member asks first. The admin's client declares forms, so the first call answers
   * input_required, and the retry with the typed word and the sealed state removes, as an admin who
   * agreed would. test/security/confirm.test.ts checks the confirmation itself.
   */
  async function removeConfirmed(email: string) {
    const asked = await adminClient.callTool("remove_member", { email });
    expect(asked.result?.resultType, asked.raw).toBe("input_required");
    return adminClient.request("tools/call", {
      name: "remove_member",
      arguments: { email },
      inputResponses: { confirm: { action: "accept", content: { typed: "REMOVE" } } },
      requestState: asked.result?.requestState,
    });
  }

  /** Places an order as the buyer, and waits until the consumer has handled its event. */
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
    admin = await personIn(company.orgId, "admin");
    adminClient = await eventsClient({ token: admin.token });
  });

  afterAll(async () => {
    await waitForPublished(owner, company.orgId);
    logs.restore();
    fake.restore();
    await owner.end();
  });

  it("sends nothing to a member removed after subscribing, though their object still holds the subscription", async () => {
    const sub = await subscriber();
    // Removed in D1 only, so the subscription stays stored: only the consumer's member check can stop it.
    await removeMembership(sub.person.identity.userId, company.orgId);
    await orderAndWait();
    expect(fake.deliveries(sub.url)).toEqual([]);
    expect(await storedKeys(sub.person)).not.toEqual([]);
  });

  it("clears the removed person's subscriptions and ledger when an admin uses remove_member", async () => {
    const sub = await subscriber();
    await orderAndWait();
    expect(fake.deliveries(sub.url)).toHaveLength(1);
    expect(await storedKeys(sub.person)).toHaveLength(2);
    const answer = await removeConfirmed(emailOf(sub.person));
    expect(answer.result?.isError, answer.raw).not.toBe(true);
    expect(await roleIn(sub.person, company.orgId)).toBeNull();
    expect(await storedKeys(sub.person)).toEqual([]);
    await orderAndWait();
    expect(fake.deliveries(sub.url)).toHaveLength(1);
  });

  it("removes the person even when their subscriptions can't be cleared, and logs that, naming no person", async () => {
    const sub = await subscriber();
    // The admin's own object still counts the change; only the removed person's clear fails. The real
    // binding is taken here, outside withEnv, where env.USER_STATE would be this stand-in itself.
    const realObjects = env.USER_STATE;
    const failingClear = {
      getByName: (name: string) => {
        const real = realObjects.getByName(name);
        return {
          takeWriteSlot: () => real.takeWriteSlot(),
          useConfirmation: (id: string) => real.useConfirmation(id),
          clearSubscriptions: async () => {
            throw new Error("the object couldn't be reached");
          },
        };
      },
    } as unknown as DurableObjectNamespace<UserState>;
    const ctx = createExecutionContext();
    const send: Send = (request) =>
      withEnv({ ...env, USER_STATE: failingClear }, () => worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx)) as Promise<Response>;
    const client = await connectClient("modern", { token: admin.token, send });
    try {
      const result = await call(client, "remove_member", { email: emailOf(sub.person) });
      expect(result.isError, result.text).toBe(false);
    } finally {
      await client.close();
    }
    expect(await roleIn(sub.person, company.orgId)).toBeNull();
    const failed = logs.lines().filter((line) => line.event === "member.subscriptions_clear_failed" && line.org === company.orgId);
    expect(failed).toHaveLength(1);
    expect(Object.keys(failed[0]).sort()).toEqual(["error", "event", "org", "request"]);
    // The subscription is still stored, and still nothing reaches it.
    expect(await storedKeys(sub.person)).not.toEqual([]);
    await orderAndWait();
    expect(fake.deliveries(sub.url)).toEqual([]);
  });

  it("still sends to an admin demoted to member", async () => {
    const sub = await subscriber("admin");
    await setRole(sub.person.identity.userId, company.orgId, "member");
    const row = await orderAndWait();
    expect(fake.deliveries(sub.url).map((request) => (request.json as { eventId: string }).eventId)).toEqual([row.event_id]);
  });

  it("starts a re-invited person with no subscriptions", async () => {
    const sub = await subscriber();
    const answer = await removeConfirmed(emailOf(sub.person));
    expect(answer.result?.isError, answer.raw).not.toBe(true);
    // Back in the company, as accepting a new invitation makes them.
    await addMembership(sub.person.identity.userId, company.orgId, "member");
    expect(await storedKeys(sub.person)).toEqual([]);
    await orderAndWait();
    expect(fake.deliveries(sub.url)).toEqual([]);
    // They subscribe again from the start: the next event reaches them.
    const again = await sub.client.subscribe({ name: ORDER_CREATED, arguments: {}, delivery: { mode: "webhook", url: sub.url, secret: newSecret() } });
    expect(again.status, again.raw).toBe(200);
    const row = await orderAndWait();
    expect(fake.deliveries(sub.url).map((request) => (request.json as { eventId: string }).eventId)).toEqual([row.event_id]);
  });
});
