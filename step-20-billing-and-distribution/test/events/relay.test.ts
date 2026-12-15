import { createExecutionContext, createScheduledController } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import worker from "../../src/index";
import { ORDER_CREATED } from "../../src/events/names";
import { RELAY_CRON } from "../../src/events/queue-names";
import { RELAY_ACTOR, runRelay } from "../../src/events/relay";
import { type LogWatch, outboxRows, waitForPublished, watchLogs } from "../helpers/events";
import { type Send, call, connectClient } from "../helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 15, User Story 3: the outbox relay (specs/step-15-events/tasks.md T044; contracts/
// event-delivery.md "Publishing"; research R7), in both tiers. A message that couldn't be sent after
// commit is sent again by the hourly relay once the event is 2 minutes old, and events past the 30
// days kept are deleted. The owner ages rows with SQL, as time would. Rows the owner adds without a
// message are deleted again at the end, so the file waits only for events that have one.

const LINES = [{ product_code: "P-1", quantity: 1 }];

/** An events queue whose sends always fail, as a queue that is down would. */
const failingQueue = {
  send: () => Promise.reject(new Error("queue down")),
  sendBatch: () => Promise.reject(new Error("queue down")),
} as unknown as Queue;

/** Adds an event as the owner: `age` old, published or not, set aside or not. Gives its ID. */
async function addEvent(owner: pg.Client, orgId: string, age: string, options: { published?: boolean; setAside?: boolean } = {}): Promise<string> {
  const { rows } = await owner.query<{ seq: number }>(
    `INSERT INTO public.event_sequences AS s (org_id, last_seq) VALUES ($1, 1)
     ON CONFLICT (org_id) DO UPDATE SET last_seq = s.last_seq + 1 RETURNING s.last_seq::int AS seq`,
    [orgId],
  );
  const inserted = await owner.query<{ event_id: string }>(
    `INSERT INTO public.event_outbox (org_id, seq, name, data, created_by, request_id, occurred_at, published_at, set_aside_at, set_aside_reason)
     VALUES ($1, $2, 'order.created', '{"order_id": 1, "order_date": "2026-12-01", "total": "1.00", "currency": "PKR", "customer_name": "Relay"}'::jsonb,
             'relay_test', 'relay-test', now() - $3::interval,
             CASE WHEN $4 THEN now() END, CASE WHEN $5 THEN now() END, CASE WHEN $5 THEN 'delivery failed after 5 tries' END)
     RETURNING event_id::text`,
    [orgId, rows[0].seq, age, options.published === true, options.setAside === true],
  );
  return inserted.rows[0].event_id;
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("the outbox relay in $tier", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let logs: LogWatch;

  /** The relay's line for this company in this run. */
  const relayLine = () => logs.lines().find((line) => line.event === "outbox.relay" && line.org === company.orgId);

  beforeAll(async () => {
    company = await make();
    owner = await connect();
  });

  beforeEach(() => {
    logs = watchLogs();
  });

  afterEach(() => logs.restore());

  afterAll(async () => {
    await waitForPublished(owner, company.orgId);
    await owner.end();
  });

  it("leaves the event waiting when its message can't be sent, and the order still saved", async () => {
    const person = await personIn(company.orgId);
    const ctx = createExecutionContext();
    const send: Send = (request) =>
      withEnv({ ...env, EVENTS: failingQueue }, () => worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), env, ctx)) as Promise<Response>;
    const client = await connectClient("modern", { token: person.token, send });
    try {
      const answer = await call(client, "create_order", { customer_id: 1, lines: LINES });
      expect(answer.isError, answer.text).toBe(false);
      const orderId = (answer.structured as { order_id: number }).order_id;
      const row = (await outboxRows(owner, company.orgId)).find((outbox) => outbox.data.order_id === orderId);
      expect(row).toMatchObject({ name: ORDER_CREATED, published: false });
      expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "event.publish_failed", org: company.orgId }));

      // Young: the relay leaves it, since its message may still be on the way.
      await runRelay(env, env.EVENTS);
      expect(relayLine()).toMatchObject({ actor: RELAY_ACTOR, resent: 0 });

      // Once it is 2 minutes old, the relay sends its message, and the consumer takes it.
      await owner.query("UPDATE public.event_outbox SET occurred_at = now() - interval '3 minutes' WHERE org_id = $1 AND event_id = $2", [
        company.orgId,
        row?.event_id,
      ]);
      logs.restore();
      logs = watchLogs();
      await runRelay(env, env.EVENTS);
      expect(relayLine()).toMatchObject({ actor: RELAY_ACTOR, resent: 1 });
      const published = await waitForPublished(owner, company.orgId);
      expect(published.find((outbox) => outbox.event_id === row?.event_id)?.published).toBe(true);
    } finally {
      await client.close();
    }
  });

  it("sends nothing again for a set-aside event, and deletes only the events past 30 days", async () => {
    const setAside = await addEvent(owner, company.orgId, "10 minutes", { setAside: true });
    const old = await addEvent(owner, company.orgId, "31 days", { published: true });
    const kept = await addEvent(owner, company.orgId, "29 days", { published: true });
    await runRelay(env, env.EVENTS);
    expect(relayLine()).toMatchObject({ actor: RELAY_ACTOR, resent: 0, deleted: 1 });
    const left = (await outboxRows(owner, company.orgId)).map((row) => row.event_id);
    expect(left).toContain(setAside);
    expect(left).toContain(kept);
    expect(left).not.toContain(old);
  });

  it("runs from the scheduled handler as its own service identity, naming no person", async () => {
    // The handler awaits the relay itself, so its work is done when the call returns.
    await worker.scheduled(createScheduledController({ cron: RELAY_CRON, scheduledTime: Date.now() }), env);
    const lines = logs.lines().filter((line) => line.actor === RELAY_ACTOR);
    expect(lines.map((line) => line.org)).toContain(company.orgId);
    for (const line of lines) {
      expect(Object.keys(line).sort()).toEqual(["actor", "deleted", "event", "org", "request", "resent"]);
      expect(String(line.request)).toMatch(/^relay-/);
    }
  });

  it("ignores a schedule that isn't the relay's", async () => {
    await worker.scheduled(createScheduledController({ cron: "0 0 * * *", scheduledTime: Date.now() }), env);
    expect(logs.lines().filter((line) => line.event === "outbox.relay")).toEqual([]);
    expect(logs.lines()).toContainEqual(expect.objectContaining({ event: "cron.unknown", actor: RELAY_ACTOR }));
  });
});
