import type { Client } from "@modelcontextprotocol/client";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CLIENT_CAPABILITIES_META_KEY } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import { type EventName, ORDER_CREATED, THRESHOLD_REACHED } from "../src/events/names";
import { TASKS_EXTENSION } from "../src/tasks/names";
import { resolveTier } from "../src/tenancy/tier";
import { GenerateSalesReportInput, generateReport } from "../src/tools/generate-sales-report";
import { MAX_CHANGES } from "../src/state/limit";
import { INVALID_CURSOR, NO_EVENTS } from "../src/tools/list-recent-events";
import { asData } from "../src/tools/results";
import { eventsClient } from "./helpers/events-client";
import { outboxRows, waitForPublished } from "./helpers/events";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "./helpers/pg";
import type { TestPerson } from "./helpers/seed";
import { newDedicatedCompany, newSharedCompany, personIn } from "./helpers/tenancy";

// Step 15, User Story 6: list_recent_events, the fallback for clients without Events
// (specs/step-15-events/tasks.md T059; contracts/list-recent-events.md), in both tiers. Each test has
// its own new company, whose fixture orders are all in early 2026, so it starts with no events. The
// owner adds events, already published, where a test needs many, old or set-aside ones.

/** One listed event, as the tool's structured result gives it. */
type Listed = { eventId: string; name: EventName; timestamp: string; data: Record<string, unknown> };

/** The tool's structured result. */
type Page = { events: Listed[]; next_cursor: string | null };

/** An order event's data, numbered. */
const orderData = (orderId: number) => ({ order_id: orderId, order_date: "2026-12-01", total: "1.00", currency: "PKR", customer_name: "List" });

/** Adds an event as the owner, published: `age` old, set aside or not. Gives its ID. */
async function addEvent(
  owner: pg.Client,
  orgId: string,
  options: { name?: EventName; data?: Record<string, unknown>; age?: string; setAside?: boolean } = {},
): Promise<string> {
  const name = options.name ?? ORDER_CREATED;
  const { rows } = await owner.query<{ seq: number }>(
    `INSERT INTO public.event_sequences AS s (org_id, last_seq) VALUES ($1, 1)
     ON CONFLICT (org_id) DO UPDATE SET last_seq = s.last_seq + 1 RETURNING s.last_seq::int AS seq`,
    [orgId],
  );
  const inserted = await owner.query<{ event_id: string }>(
    `INSERT INTO public.event_outbox (org_id, seq, name, data, dedup_key, created_by, request_id, occurred_at, published_at, set_aside_at, set_aside_reason)
     VALUES ($1, $2, $3, $4::jsonb, $5, 'list_test', 'list-test', now() - $6::interval, now(),
             CASE WHEN $7 THEN now() END, CASE WHEN $7 THEN 'delivery failed after 5 tries' END)
     RETURNING event_id::text`,
    [
      orgId,
      rows[0].seq,
      name,
      JSON.stringify(options.data ?? orderData(rows[0].seq)),
      name === THRESHOLD_REACHED ? `${name}:test:${crypto.randomUUID()}` : null,
      options.age ?? "0 seconds",
      options.setAside === true,
    ],
  );
  return inserted.rows[0].event_id;
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("list_recent_events in $tier", ({ make, connect }) => {
  let owner: pg.Client;
  const companies: string[] = [];
  const opened: Client[] = [];

  /** A new company, and a member's client. */
  async function company(): Promise<{ orgId: string; client: Client; token: string; person: TestPerson }> {
    const { orgId } = await make();
    companies.push(orgId);
    const person = await personIn(orgId);
    const client = await connectClient("modern", { token: person.token });
    opened.push(client);
    return { orgId, client, token: person.token, person };
  }

  /** Calls the tool, which must answer. */
  async function list(client: Client, args: Record<string, unknown> = {}): Promise<{ page: Page; text: string }> {
    const result = await call(client, "list_recent_events", args);
    expect(result.isError, result.text).toBe(false);
    return { page: result.structured as unknown as Page, text: result.text };
  }

  beforeAll(async () => {
    owner = await connect();
  });

  afterAll(async () => {
    for (const client of opened) await client.close();
    for (const orgId of companies) await waitForPublished(owner, orgId);
    await owner.end();
  });

  it("says there are none for a company with no events", async () => {
    const { client } = await company();
    const { page, text } = await list(client);
    expect(page).toEqual({ events: [], next_cursor: null });
    expect(text).toBe(NO_EVENTS);
  });

  it("lists an order and the target it crossed, newest first, with the same IDs, timestamps and data as poll", async () => {
    const { orgId, client, token } = await company();
    const events = await eventsClient({ token });
    const fromOrders = ((await events.poll({ name: ORDER_CREATED, arguments: {}, cursor: null })).result as { cursor: string }).cursor;
    const fromTarget = ((await events.poll({ name: THRESHOLD_REACHED, arguments: {}, cursor: null })).result as { cursor: string }).cursor;
    // A target of 1.00 this month: the company's first order of the month crosses it.
    await owner.query(
      `INSERT INTO public.company_playbooks (org_id, monthly_revenue_target, updated_by) VALUES ($1, 1.00, 'list_test')
       ON CONFLICT (org_id) DO UPDATE SET monthly_revenue_target = EXCLUDED.monthly_revenue_target`,
      [orgId],
    );
    const placed = await call(client, "create_order", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] });
    expect(placed.isError, placed.text).toBe(false);

    const { page } = await list(client);
    expect(page.events.map((event) => event.name)).toEqual([THRESHOLD_REACHED, ORDER_CREATED]);
    expect(page.next_cursor).toBeNull();
    const polled = [
      ...((await events.poll({ name: ORDER_CREATED, arguments: {}, cursor: fromOrders })).result as { events: Listed[] }).events,
      ...((await events.poll({ name: THRESHOLD_REACHED, arguments: {}, cursor: fromTarget })).result as { events: Listed[] }).events,
    ];
    expect(page.events).toEqual([polled[1], polled[0]]);
    expect(page.events.map((event) => event.eventId)).toEqual((await outboxRows(owner, orgId)).map((row) => row.event_id).reverse());
  });

  it("gives the model what the next step needs: the month for the chart and the report task, the number for the order (US7)", async () => {
    const { orgId, client, person } = await company();
    await owner.query(
      `INSERT INTO public.company_playbooks (org_id, monthly_revenue_target, updated_by) VALUES ($1, 1.00, 'list_test')
       ON CONFLICT (org_id) DO UPDATE SET monthly_revenue_target = EXCLUDED.monthly_revenue_target`,
      [orgId],
    );
    const placed = await call(client, "create_order", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }] });
    expect(placed.isError, placed.text).toBe(false);
    const { page, text } = await list(client);
    const [threshold, order] = page.events;
    const month = String(threshold.data.month);
    const [thresholdLine, orderLine] = text.split("\n");
    expect(thresholdLine).toContain(`Next: get_sales_summary or generate_sales_report for ${month}.`);
    expect(orderLine).toContain(`order ${String(order.data.order_id)} `);
    expect(orderLine).toContain("Next: list_orders to show it.");

    // The chart for that month counts the same total as the event.
    const chart = await call(client, "get_sales_summary", { group_by: "month", from_month: month, to_month: month });
    expect(chart.isError, chart.text).toBe(false);
    expect((chart.structured as { total: { revenue: string } }).total.revenue).toBe(threshold.data.total);
    // The order is on list_orders' first page, by its number.
    const orders = await call(client, "list_orders", {});
    expect(orders.isError, orders.text).toBe(false);
    expect(JSON.stringify(orders.structured)).toContain(`"order_id":${String(order.data.order_id)}`);

    // generate_sales_report takes the event's month as its first and last month: its input check passes,
    // and the task starts with that period (a stand-in starts no Workflow, as step 14's tests do).
    expect(GenerateSalesReportInput.safeParse({ start_month: month, end_month: month }).success).toBe(true);
    const requestId = crypto.randomUUID();
    const ctx = { orgId, userId: person.identity.userId, role: "member" as const, tier: await resolveTier(env, { orgId, requestId }), requestId, clientId: "test-client" };
    const create = vi.fn(async (_options: { id: string; params: unknown }) => {});
    const task = await generateReport(ctx, env, { startMonth: month, endMonth: month }, { [CLIENT_CAPABILITIES_META_KEY]: { extensions: { [TASKS_EXTENSION]: {} } } }, create);
    expect(task).toMatchObject({ resultType: "task", status: "working" });
    expect(create.mock.calls[0]?.[0].params).toMatchObject({ period: { start: month, end: month } });
  });

  it("lists only the events of the name asked for", async () => {
    const { orgId, client } = await company();
    const order = await addEvent(owner, orgId);
    const target = await addEvent(owner, orgId, { name: THRESHOLD_REACHED, data: { month: "2026-12", total: "2.00", threshold: "1.00", currency: "PKR" } });
    expect((await list(client, { name: ORDER_CREATED })).page.events.map((event) => event.eventId)).toEqual([order]);
    expect((await list(client, { name: THRESHOLD_REACHED })).page.events.map((event) => event.eventId)).toEqual([target]);
    expect((await list(client)).page.events.map((event) => event.eventId)).toEqual([target, order]);
  });

  it("gives 20 by default and 50 at most, and pages with next_cursor with no repeats and no gaps", async () => {
    const { orgId, client } = await company();
    const added: string[] = [];
    for (let n = 0; n < 55; n += 1) added.push(await addEvent(owner, orgId));
    const newestFirst = added.toReversed();

    const first = await list(client);
    expect(first.page.events).toHaveLength(20);
    expect(first.page.events.map((event) => event.eventId)).toEqual(newestFirst.slice(0, 20));
    expect(first.page.next_cursor).not.toBeNull();

    const seen = [...first.page.events.map((event) => event.eventId)];
    let cursor = first.page.next_cursor;
    while (cursor !== null) {
      const next = await list(client, { cursor, limit: 50 });
      seen.push(...next.page.events.map((event) => event.eventId));
      cursor = next.page.next_cursor;
    }
    expect(seen).toEqual(newestFirst);
    expect((await list(client, { limit: 50 })).page.events).toHaveLength(50);

    const tooMany = await call(client, "list_recent_events", { limit: 51 });
    expect(tooMany.isError).toBe(true);
    expect(tooMany.text).toMatch(/^Input validation error: /);
  });

  it("lists only the last 30 days, leaving out an older event the purge hasn't deleted yet, and lists a set-aside event", async () => {
    const { orgId, client } = await company();
    await addEvent(owner, orgId, { age: "31 days" });
    const young = await addEvent(owner, orgId, { age: "29 days" });
    const setAside = await addEvent(owner, orgId, { setAside: true });
    expect((await list(client)).page.events.map((event) => event.eventId)).toEqual([setAside, young]);
  });

  it("writes one line per event, in the contract's form", async () => {
    const { orgId, client } = await company();
    await addEvent(owner, orgId, { data: { order_id: 1043, order_date: "2026-12-11", total: "12500.00", currency: "PKR", customer_name: "Al-Noor Traders" } });
    await addEvent(owner, orgId, { name: THRESHOLD_REACHED, data: { month: "2026-12", total: "512000.00", threshold: "500000.00", currency: "PKR" } });
    const { page, text } = await list(client);
    const when = (event: Listed) => `${event.timestamp.slice(0, 10)} ${event.timestamp.slice(11, 16)} UTC`;
    expect(text.split("\n")).toEqual([
      `${when(page.events[0])} · sales.threshold_reached · 2026-12: PKR 512,000.00 of the PKR 500,000.00 target. ` +
        "Next: get_sales_summary or generate_sales_report for 2026-12.",
      `${when(page.events[1])} · order.created · order 1043 on 2026-12-11 for ${asData("Al-Noor Traders")}: PKR 12,500.00. ` +
        "Next: list_orders to show it.",
    ]);
  });

  it("refuses a cursor that isn't one of its own with its error result", async () => {
    const { client } = await company();
    for (const cursor of ["not-a-cursor!", "eyJ2IjoyfQ"]) {
      const result = await call(client, "list_recent_events", { cursor });
      expect(result).toEqual({ isError: true, text: INVALID_CURSOR, structured: undefined });
    }
  });

  it("counts no change: past the change limit, it still answers, and a change still goes through", async () => {
    const { client } = await company();
    for (let n = 0; n <= MAX_CHANGES; n += 1) await list(client);
    const change = await call(client, "clear_draft", {});
    expect(change.isError, change.text).toBe(false);
  });
});
