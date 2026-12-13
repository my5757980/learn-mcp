import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "../../src/events/cursor";
import { NEXT_POLL_MS, ORDER_CREATED, RETENTION_MS, THRESHOLD_REACHED } from "../../src/events/names";
import { type EventsClient, eventsClient } from "../helpers/events-client";
import { lastSeq, outboxRows, waitForPublished } from "../helpers/events";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 15: events/poll (specs/step-15-events/tasks.md T026; contracts/events-extension.md
// "events/poll"), in both tiers, through the Worker with a raw 2026-07-28 client. The orders are placed
// with create_order through the same client, so each raises one order.created.

const LINES = [{ product_code: "P-1", quantity: 1 }];
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type Polled = { eventId: string; name: string; timestamp: string; data: Record<string, unknown> };
type PollResult = { events: Polled[]; cursor: string; truncated: boolean; hasMore: boolean; nextPollMs: number };

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("events/poll in $tier", ({ make, connect }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let client: EventsClient;

  /** Places one order as the member; it raises one order.created. */
  async function order(customer_id = 1): Promise<number> {
    const answer = await client.callTool("create_order", { customer_id, lines: LINES });
    expect(answer.result?.isError, answer.raw).not.toBe(true);
    return (answer.result?.structuredContent as { order_id: number }).order_id;
  }

  /** A poll of order.created that must succeed. */
  async function poll(params: Record<string, unknown>): Promise<PollResult> {
    const answer = await client.poll({ name: ORDER_CREATED, arguments: {}, ...params });
    expect(answer.status, answer.raw).toBe(200);
    return answer.result as unknown as PollResult;
  }

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    client = await eventsClient({ token: (await personIn(company.orgId)).token });
  });

  afterAll(async () => {
    await waitForPublished(owner, company.orgId);
    await owner.end();
  });

  it("gives no events for cursor null, and the cursor at the newest event", async () => {
    await order();
    const newest = await lastSeq(owner, company.orgId);
    const result = await poll({ cursor: null });
    expect(result).toMatchObject({ events: [], truncated: false, hasMore: false, nextPollMs: NEXT_POLL_MS });
    expect(decodeCursor(result.cursor)?.seq).toBe(newest);
    // An absent cursor is the same as null.
    expect(decodeCursor((await poll({})).cursor)?.seq).toBe(newest);
  });

  it("gives an order's event after it: its ID, name, ISO timestamp and data", async () => {
    const { cursor } = await poll({ cursor: null });
    const orderId = await order();
    const result = await poll({ cursor });
    expect(result.events).toHaveLength(1);
    const [event] = result.events;
    const [row] = (await outboxRows(owner, company.orgId)).filter((outbox) => outbox.event_id === event.eventId);
    expect(event).toEqual({ eventId: row.event_id, name: ORDER_CREATED, timestamp: expect.stringMatching(ISO_UTC), data: row.data });
    expect(event.data.order_id).toBe(orderId);
    expect(result).toMatchObject({ truncated: false, hasMore: false, nextPollMs: NEXT_POLL_MS });
    expect(decodeCursor(result.cursor)?.seq).toBe(row.seq);
  });

  it("gives events oldest first, a page at a time, with hasMore", async () => {
    const { cursor } = await poll({ cursor: null });
    const first = await order(1);
    const second = await order(2);
    const page = await poll({ cursor, maxEvents: 1 });
    expect(page.events.map((event) => event.data.order_id)).toEqual([first]);
    expect(page.hasMore).toBe(true);
    expect(page.nextPollMs).toBe(NEXT_POLL_MS);
    const next = await poll({ cursor: page.cursor, maxEvents: 1 });
    expect(next.events.map((event) => event.data.order_id)).toEqual([second]);
    expect(next.hasMore).toBe(false);
    // Nothing more: the same cursor back, and no events.
    const after = await poll({ cursor: next.cursor });
    expect(after.events).toEqual([]);
    expect(decodeCursor(after.cursor)?.seq).toBe(decodeCursor(next.cursor)?.seq);
  });

  it("says truncated for a cursor issued more than 30 days ago", async () => {
    const newest = await lastSeq(owner, company.orgId);
    const old = encodeCursor(Math.max(newest - 1, 0), Date.now() - RETENTION_MS - 60_000);
    const result = await poll({ cursor: old });
    expect(result.truncated).toBe(true);
  });

  it("says truncated when maxAgeMs leaves an event out", async () => {
    const { cursor } = await poll({ cursor: null });
    // An event from two hours ago, after the cursor, as if its message had waited: the owner adds it.
    const { rows } = await owner.query<{ seq: number }>(
      `INSERT INTO public.event_sequences AS s (org_id, last_seq) VALUES ($1, 1)
       ON CONFLICT (org_id) DO UPDATE SET last_seq = s.last_seq + 1 RETURNING s.last_seq::int AS seq`,
      [company.orgId],
    );
    await owner.query(
      `INSERT INTO public.event_outbox (org_id, seq, name, data, created_by, request_id, occurred_at, published_at)
       VALUES ($1, $2, 'order.created', '{"order_id": 1, "order_date": "2026-01-01", "total": "1.00", "currency": "PKR", "customer_name": "Old"}'::jsonb,
               'poll_test', 'poll-test', now() - interval '2 hours', now())`,
      [company.orgId, rows[0].seq],
    );
    const result = await poll({ cursor, maxAgeMs: 60 * 60 * 1000 });
    expect(result.events).toEqual([]);
    expect(result.truncated).toBe(true);
    // Without maxAgeMs it is there.
    const all = await poll({ cursor });
    expect(all.events.map((event) => event.data.customer_name)).toEqual(["Old"]);
    expect(all.truncated).toBe(false);
  });

  it("refuses a bad cursor, and arguments that aren't empty, with -32602", async () => {
    for (const params of [{ cursor: "not-a-cursor!" }, { cursor: "eyJ2IjoyfQ" }, { arguments: { org_id: "other" } }, { maxEvents: 101 }]) {
      const answer = await client.poll({ name: ORDER_CREATED, arguments: {}, ...params });
      expect(answer.error?.code, JSON.stringify(params)).toBe(-32602);
      expect(answer.error?.message).not.toContain("other");
    }
  });

  it("gives only the events of the name polled", async () => {
    const before = await poll({ cursor: null });
    const threshold = await client.poll({ name: THRESHOLD_REACHED, arguments: {}, cursor: null });
    await order();
    const after = await client.poll({ name: THRESHOLD_REACHED, arguments: {}, cursor: (threshold.result as unknown as PollResult).cursor });
    expect((after.result as unknown as PollResult).events).toEqual([]);
    expect((await poll({ cursor: before.cursor })).events).toHaveLength(1);
  });

  it("gives a sales.threshold_reached event to a poll by its name, with its data, and not to order.created", async () => {
    // Step 15, User Story 2 (tasks T039): a target just above this month's sales, so the next order crosses it.
    const orders = await poll({ cursor: null });
    const threshold = await client.poll({ name: THRESHOLD_REACHED, arguments: {}, cursor: null });
    const { rows } = await owner.query<{ total: string }>(
      `SELECT coalesce(sum(i.quantity * i.unit_price), 0)::numeric(14, 2)::text AS total
         FROM public.orders AS o JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
        WHERE o.org_id = $1 AND to_char(o.order_date, 'YYYY-MM') = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM')`,
      [company.orgId],
    );
    const target = (Number(rows[0].total) + 1).toFixed(2);
    await owner.query(
      `INSERT INTO public.company_playbooks (org_id, monthly_revenue_target, updated_by) VALUES ($1, $2::numeric, 'poll_test')
       ON CONFLICT (org_id) DO UPDATE SET monthly_revenue_target = EXCLUDED.monthly_revenue_target`,
      [company.orgId, target],
    );
    try {
      await order();
    } finally {
      await owner.query("UPDATE public.company_playbooks SET monthly_revenue_target = NULL WHERE org_id = $1", [company.orgId]);
    }
    const raised = (await outboxRows(owner, company.orgId)).filter((row) => row.name === THRESHOLD_REACHED);
    expect(raised).toHaveLength(1);
    const after = await client.poll({ name: THRESHOLD_REACHED, arguments: {}, cursor: (threshold.result as unknown as PollResult).cursor });
    expect(after.status, after.raw).toBe(200);
    expect((after.result as unknown as PollResult).events).toEqual([
      { eventId: raised[0].event_id, name: THRESHOLD_REACHED, timestamp: expect.any(String), data: raised[0].data },
    ]);
    expect(raised[0].data).toMatchObject({ threshold: target, currency: "PKR" });
    // The order.created poll gives the order only.
    expect((await poll({ cursor: orders.cursor })).events.map((event) => event.name)).toEqual([ORDER_CREATED]);
  });
});
