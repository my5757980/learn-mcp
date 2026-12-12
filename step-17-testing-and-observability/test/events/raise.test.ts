import type { Client } from "@modelcontextprotocol/client";
import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ORDER_CREATED, THRESHOLD_REACHED } from "../../src/events/names";
import { recordOrderEvents } from "../../src/events/outbox";
import { publishEvents } from "../../src/events/publish";
import { DatabaseUnavailableError } from "../../src/sales/db";
import { todayUtc } from "../../src/sales/periods";
import type { TenantContext, Tier } from "../../src/tenant";
import { withTenant } from "../../src/tenancy/router";
import { resolveTier } from "../../src/tenancy/tier";
import { saveOrder } from "../../src/tools/create-order";
import { lastSeq, outboxRows, waitForPublished } from "../helpers/events";
import { deliver, orderRow, saveTestImport } from "../helpers/imports";
import { call, connectClient } from "../helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import type { TestPerson } from "../helpers/seed";
import { type NewCompany, newDedicatedCompany, newSharedCompany, personIn } from "../helpers/tenancy";

// Step 15: order.created is raised with the order, in its own transaction (specs/step-15-events/
// tasks.md T025; contracts/events-extension.md "Event types"; research R7), in both tiers. The rows are
// read back as the owner, from the company's own database. The companies are new, with no playbook, so
// no monthly target event is raised here (test/events/threshold.test.ts covers that).

const LINES = [{ product_code: "P-1", quantity: 2 }];

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient(), route: { kind: "shared" } as Tier },
  {
    tier: "a dedicated company",
    make: () => newDedicatedCompany(),
    connect: () => saffronOwnerClient(),
    route: { kind: "dedicated", binding: "HYPERDRIVE_SAFFRON" } as Tier,
  },
])("order.created in $tier", ({ make, connect, route }) => {
  let company: NewCompany;
  let owner: pg.Client;
  let person: TestPerson;
  let client: Client;

  beforeAll(async () => {
    company = await make();
    owner = await connect();
    person = await personIn(company.orgId);
    client = await connectClient("modern", { token: person.token });
  });

  afterAll(async () => {
    await client.close();
    // The consumer takes each event in the background: wait for it before the file ends.
    await waitForPublished(owner, company.orgId);
    await owner.end();
  });

  it("create_order raises exactly one order.created, with the next number, the envelope and only the allowed fields", async () => {
    const before = await lastSeq(owner, company.orgId);
    const answer = await call(client, "create_order", { customer_id: 1, lines: LINES });
    expect(answer.isError, answer.text).toBe(false);
    const order = answer.structured as { order_id: number; order_date: string; total: string; currency: string; customer: string };

    const rows = (await outboxRows(owner, company.orgId)).filter((row) => row.seq > before);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({ seq: before + 1, name: ORDER_CREATED, dedup_key: null, created_by: person.identity.userId, set_aside_reason: null });
    expect(row.request_id).toMatch(/^\S{1,64}$/);
    expect(row.event_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    // Exactly these five: no email, phone, address, city or lines.
    expect(row.data).toEqual({
      order_id: order.order_id,
      order_date: order.order_date,
      total: order.total,
      currency: order.currency,
      customer_name: order.customer,
    });
  });

  it("submit_draft raises one order.created too", async () => {
    const before = await lastSeq(owner, company.orgId);
    expect((await call(client, "add_to_draft", { customer_id: 2, lines: LINES })).isError).toBe(false);
    const answer = await call(client, "submit_draft", {});
    expect(answer.isError, answer.text).toBe(false);
    const order = answer.structured as { order_id: number };
    const rows = (await outboxRows(owner, company.orgId)).filter((row) => row.seq > before);
    expect(rows.map((row) => [row.seq, row.name, row.data.order_id])).toEqual([[before + 1, ORDER_CREATED, order.order_id]]);
  });

  it("raises nothing when the save is rolled back after the event was written", async () => {
    // A save past its commit deadline is rolled back before COMMIT (tooSlowToCommit), after
    // recordOrderEvents ran in the same transaction: neither the order nor its event remains.
    const ctx: TenantContext = {
      orgId: company.orgId,
      userId: person.identity.userId,
      role: person.identity.role,
      tier: route,
      requestId: crypto.randomUUID(),
      clientId: "test-client",
    };
    const before = await lastSeq(owner, company.orgId);
    const rowsBefore = await outboxRows(owner, company.orgId);
    const orders = async () => (await owner.query("SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1", [company.orgId])).rows[0].n;
    const ordersBefore = await orders();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const error = await saveOrder(ctx, { customer_id: 1, lines: LINES, order_date: todayUtc() }, Date.now() - 1).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(DatabaseUnavailableError);
    } finally {
      logged.mockRestore();
    }
    expect(await orders()).toBe(ordersBefore);
    expect(await outboxRows(owner, company.orgId)).toEqual(rowsBefore.map((row) => ({ ...row, published: expect.any(Boolean) })));
    // The counter was rolled back too, so the next event takes the next number with no gap.
    expect(await lastSeq(owner, company.orgId)).toBe(before);
  });

  it("raises nothing for a refused order", async () => {
    const before = await lastSeq(owner, company.orgId);
    const answer = await call(client, "create_order", { customer_id: 99, lines: LINES });
    expect(answer.isError).toBe(true);
    expect(await lastSeq(owner, company.orgId)).toBe(before);
    expect((await outboxRows(owner, company.orgId)).filter((row) => row.seq > before)).toEqual([]);
  });
});

describe("event numbers", () => {
  it("count on their own in each company", async () => {
    const [first, second] = [await newSharedCompany(), await newSharedCompany()];
    const owner = await ownerClient();
    try {
      for (const company of [first, second, first]) {
        const client = await connectClient("modern", { token: company.token });
        try {
          expect((await call(client, "create_order", { customer_id: 1, lines: LINES })).isError).toBe(false);
        } finally {
          await client.close();
        }
      }
      expect((await outboxRows(owner, first.orgId)).map((row) => row.seq)).toEqual([1, 2]);
      expect((await outboxRows(owner, second.orgId)).map((row) => row.seq)).toEqual([1]);
      await waitForPublished(owner, first.orgId);
      await waitForPublished(owner, second.orgId);
    } finally {
      await owner.end();
    }
  });
});

// Step 15, User Story 2: sales.threshold_reached (specs/step-15-events/tasks.md T037 and T038; research
// R6). Each test has its own new company, whose orders (fixture A's) are all in early 2026, so the
// current month starts with no sales. P-1 costs 500.00, so two orders of one P-1 cross a target of
// 600.00. The target is set as the owner, as update_company_playbook would save it.

/** The month before `month` (YYYY-MM). */
function monthBefore(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, "0")}`;
}

/** Sets the company's monthly revenue target, or clears it with null. */
async function setTarget(owner: pg.Client, orgId: string, target: string | null): Promise<void> {
  await owner.query(
    `INSERT INTO public.company_playbooks (org_id, monthly_revenue_target, updated_by) VALUES ($1, $2::numeric, 'threshold_test')
     ON CONFLICT (org_id) DO UPDATE SET monthly_revenue_target = EXCLUDED.monthly_revenue_target`,
    [orgId, target],
  );
}

/** The month's sales, summed here apart from the code under test. */
async function monthTotal(owner: pg.Client, orgId: string, month: string): Promise<string> {
  const { rows } = await owner.query<{ total: string }>(
    `SELECT coalesce(sum(i.quantity * i.unit_price), 0)::numeric(14, 2)::text AS total
       FROM public.orders AS o JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
      WHERE o.org_id = $1 AND to_char(o.order_date, 'YYYY-MM') = $2`,
    [orgId, month],
  );
  return rows[0].total;
}

/** The company's threshold events, oldest first. */
async function thresholdRows(owner: pg.Client, orgId: string) {
  return (await outboxRows(owner, orgId)).filter((row) => row.name === THRESHOLD_REACHED);
}

describe.each([
  { tier: "a shared company", make: () => newSharedCompany(), connect: () => ownerClient() },
  { tier: "a dedicated company", make: () => newDedicatedCompany(), connect: () => saffronOwnerClient() },
])("sales.threshold_reached in $tier", ({ make, connect }) => {
  let owner: pg.Client;
  const companies: string[] = [];
  const month = todayUtc().slice(0, 7);

  /** A new company with its own member's client. */
  async function company(): Promise<{ orgId: string; client: Client; person: TestPerson }> {
    const made = await make();
    companies.push(made.orgId);
    const person = await personIn(made.orgId);
    return { orgId: made.orgId, client: await connectClient("modern", { token: person.token }), person };
  }

  /** One order of `quantity` P-1 (500.00 each), today unless dated. */
  async function order(client: Client, quantity = 1, order_date?: string): Promise<void> {
    const answer = await call(client, "create_order", { customer_id: 1, lines: [{ product_code: "P-1", quantity }], ...(order_date ? { order_date } : {}) });
    expect(answer.isError, answer.text).toBe(false);
  }

  beforeAll(async () => {
    owner = await connect();
  });

  afterAll(async () => {
    for (const orgId of companies) await waitForPublished(owner, orgId);
    await owner.end();
  });

  it("raises one event when an order takes the month's sales to the target, with the month, total, target and currency", async () => {
    const { orgId, client } = await company();
    await setTarget(owner, orgId, "600.00");
    await order(client);
    expect(await thresholdRows(owner, orgId)).toEqual([]);
    await order(client);
    const rows = await thresholdRows(owner, orgId);
    expect(rows).toHaveLength(1);
    expect(rows[0].data).toEqual({ month, total: await monthTotal(owner, orgId, month), threshold: "600.00", currency: "PKR" });
    expect(rows[0].data.total).toBe("1000.00");
    expect(rows[0].dedup_key).toBe(`${THRESHOLD_REACHED}:${month}:600.00`);
    // The order's own event comes first, in the same transaction.
    const all = await outboxRows(owner, orgId);
    expect(all.map((row) => row.name)).toEqual([ORDER_CREATED, ORDER_CREATED, THRESHOLD_REACHED]);
    await client.close();
  });

  it("raises nothing more for later orders in the same month", async () => {
    const { orgId, client } = await company();
    await setTarget(owner, orgId, "600.00");
    for (let n = 0; n < 4; n += 1) await order(client);
    expect(await thresholdRows(owner, orgId)).toHaveLength(1);
    await client.close();
  });

  it("raises nothing for an order dated in an earlier month, which still counts in that month", async () => {
    const { orgId, client } = await company();
    await setTarget(owner, orgId, "600.00");
    const earlier = monthBefore(month);
    await order(client, 3, `${earlier}-15`);
    expect(await monthTotal(owner, orgId, earlier)).toBe("1500.00");
    expect(await thresholdRows(owner, orgId)).toEqual([]);
    await client.close();
  });

  it("raises nothing for a company with no target", async () => {
    const { orgId, client } = await company();
    await order(client, 10);
    expect(await thresholdRows(owner, orgId)).toEqual([]);
    await client.close();
  });

  it("raises one more when a raised target is crossed again", async () => {
    const { orgId, client } = await company();
    await setTarget(owner, orgId, "600.00");
    await order(client);
    await order(client);
    await setTarget(owner, orgId, "1200.00");
    await order(client);
    const rows = await thresholdRows(owner, orgId);
    expect(rows.map((row) => [row.data.threshold, row.data.total])).toEqual([
      ["600.00", "1000.00"],
      ["1200.00", "1500.00"],
    ]);
    await client.close();
  });

  it("raises once, at the next order, when the target is lowered below the month's sales", async () => {
    const { orgId, client } = await company();
    await setTarget(owner, orgId, "5000.00");
    await order(client);
    await order(client);
    await setTarget(owner, orgId, "600.00");
    expect(await thresholdRows(owner, orgId)).toEqual([]);
    await order(client);
    await order(client);
    expect((await thresholdRows(owner, orgId)).map((row) => [row.data.threshold, row.data.total])).toEqual([["600.00", "1500.00"]]);
    await client.close();
  });

  it("raises one for another month, once", async () => {
    const { orgId, client, person } = await company();
    await setTarget(owner, orgId, "600.00");
    const earlier = monthBefore(month);
    await order(client, 2, `${earlier}-10`);
    // As if that month were the current one: recordOrderEvents with a "today" in it.
    const requestId = `test-${crypto.randomUUID()}`;
    const tier = await resolveTier(env, { orgId, requestId });
    const fake = { order_id: 1, order_date: `${earlier}-10`, customer_id: 1, customer: "Test", city: "Test", lines: [], total: "1000.00", created_at: "" };
    const raise = () =>
      withTenant({ orgId, tier, requestId }, env, "write", (db) => recordOrderEvents(db, { userId: person.identity.userId, requestId }, fake, "PKR", `${earlier}-28`));
    const first = await raise();
    const again = await raise();
    expect(first).toHaveLength(2);
    expect(again).toHaveLength(1);
    expect((await thresholdRows(owner, orgId)).map((row) => row.data.month)).toEqual([earlier]);
    // Sent as saveOrder would send them, so the consumer takes them before the file ends.
    await publishEvents(env.EVENTS, { orgId, userId: person.identity.userId, requestId }, [...first, ...again]);
    await client.close();
  });

  it("raises one when two orders cross the target at the same time", async () => {
    const { orgId, client } = await company();
    const second = await connectClient("modern", { token: (await personIn(orgId)).token });
    await setTarget(owner, orgId, "600.00");
    await order(client);
    await Promise.all([order(client), order(second)]);
    expect(await thresholdRows(owner, orgId)).toHaveLength(1);
    await Promise.all([client.close(), second.close()]);
  });

  it("raises one threshold event and no order.created for an import batch that crosses the target", async () => {
    const { orgId, client } = await company();
    const admin = (await personIn(orgId, "admin")).identity.userId;
    await setTarget(owner, orgId, "600.00");
    const before = await lastSeq(owner, orgId);
    const today = todayUtc();
    const { batches } = await saveTestImport(orgId, admin, [orderRow(2, today, "1", "P-1", "1"), orderRow(3, today, "2", "P-1", "1")]);
    await deliver(batches);
    const rows = (await outboxRows(owner, orgId)).filter((row) => row.seq > before);
    expect(rows.map((row) => [row.name, row.data.total, row.created_by])).toEqual([[THRESHOLD_REACHED, "1000.00", admin]]);
    // The consumer published it after commit: the events queue's consumer takes it.
    expect((await waitForPublished(owner, orgId)).find((row) => row.name === THRESHOLD_REACHED)?.published).toBe(true);
    await client.close();
  });

  it("raises nothing for an import batch dated only in earlier months", async () => {
    const { orgId, client } = await company();
    const admin = (await personIn(orgId, "admin")).identity.userId;
    await setTarget(owner, orgId, "600.00");
    const earlier = `${monthBefore(month)}-20`;
    const { batches } = await saveTestImport(orgId, admin, [orderRow(2, earlier, "1", "P-1", "2"), orderRow(3, earlier, "2", "P-1", "2")]);
    await deliver(batches);
    expect(await thresholdRows(owner, orgId)).toEqual([]);
    expect(await outboxRows(owner, orgId)).toEqual([]);
    await client.close();
  });
});
