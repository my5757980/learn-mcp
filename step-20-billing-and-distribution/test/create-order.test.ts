import type { Client } from "@modelcontextprotocol/client";
import { createExecutionContext } from "cloudflare:test";
import { env, withEnv } from "cloudflare:workers";
import pg from "pg";
import { type MockInstance, afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DatabaseUnavailableError,
  type FixedSql,
  OrderOutcomeUnknownError,
  type TenantDb,
  type TransactionClient,
  forTenant,
  runInTenantTransaction,
} from "../src/sales/db";
import { INSERT_LINES, INSERT_ORDER, createOrder } from "../src/sales/orders";
import worker from "../src/index";
import { failedOrderResult } from "../src/tools/create-order";
import { loadFixtureCompany } from "./fixtures/sales";
import { withDatabaseDown } from "./helpers/imports";
import { type Send, call, connectClient } from "./helpers/mcp-client";
import { ownerClient, uniqueOrgId } from "./helpers/pg";
import { NOT_CHECKED } from "./helpers/plans";
import { seedPerson } from "./helpers/seed";
import { newDedicatedCompany, personIn } from "./helpers/tenancy";

// create_order (FR-015 to FR-019, SC-004), called through a real MCP client, in companies made for
// this file from the fixtures (test/fixtures/sales.ts), never in fixture-a, fixture-b or the demo
// company. The owner checks what was, or wasn't, saved.

interface CreatedOrder {
  order_id: number;
  order_date: string;
  customer_id: number;
  customer: string;
  city: string;
  currency: string;
  lines: { product_code: string; product: string; quantity: number; unit_price: string; line_total: string }[];
  total: string;
  created_at: string;
}

const REFERENCE = "\\(ref [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\)";
const NOT_SAVED = new RegExp(
  `^The order was not saved: the sales database isn't reachable right now\\. Try again in a moment\\. ${REFERENCE}$`,
);
const MAYBE_SAVED = new RegExp(
  "^The sales database stopped answering while the order was being saved, so it may or may not have been saved\\. " +
    `Check list_orders for this customer before trying again\\. ${REFERENCE}$`,
);
const customerNotFound = (number: number) =>
  `customer_id: no customer with number ${number} was found. Use a customer number from list_orders.`;
const productsNotFound = (codes: string) =>
  `${codes}. Use product codes from get_sales_summary (by product) or answer_business_question (unsold_products).`;

const opened: Client[] = [];
let owner: pg.Client;
let orgA: string; // loaded from fixture A: customers 1 to 3, products P-1 to P-4, orders 101 to 105
let orgB: string; // loaded from fixture B: customers 1 and 2, products P-2 and P-9
let repA: Client;
let repB: Client;

async function member(orgId: string, userId: string): Promise<Client> {
  const { token } = await seedPerson({ userId, orgId, role: "member" });
  const client = await connectClient("modern", { token });
  opened.push(client);
  return client;
}

beforeAll(async () => {
  owner = await ownerClient();
  orgA = uniqueOrgId("orders-a");
  orgB = uniqueOrgId("orders-b");
  await loadFixtureCompany(owner, orgA, "A");
  await loadFixtureCompany(owner, orgB, "B");
  repA = await member(orgA, "order_rep_a");
  repB = await member(orgB, "order_rep_b");
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  await owner.end();
});

const create = (client: Client, args: Record<string, unknown>) => call(client, "create_order", args);
const today = () => new Date().toISOString().slice(0, 10);
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

/** The company's number of orders and its highest order number, read as the owner. */
async function orders(orgId: string): Promise<{ count: number; highest: number }> {
  const { rows } = await owner.query(
    "SELECT count(*)::int AS count, coalesce(max(order_id), 0)::int AS highest FROM public.orders WHERE org_id = $1",
    [orgId],
  );
  return { count: rows[0].count, highest: rows[0].highest };
}

describe("a valid order", () => {
  it("is saved at catalog prices, with the next number and the person who made it, and listed first", async () => {
    const { highest } = await orders(orgA);
    const result = await create(repA, {
      customer_id: 2,
      lines: [
        { product_code: "P-2", quantity: 1 },
        { product_code: "P-3", quantity: 2 },
      ],
    });
    expect(result.isError, result.text).toBe(false);
    const order = result.structured as unknown as CreatedOrder;
    const number = highest + 1;
    expect(order).toEqual({
      order_id: number,
      order_date: today(),
      customer_id: 2,
      customer: "Bano Store",
      city: "Lahore",
      currency: "PKR",
      // In the order given. P-2 was once sold at 1800.00, but the catalog price is 2000.00.
      lines: [
        { product_code: "P-2", product: "Basmati Rice", quantity: 1, unit_price: "2000.00", line_total: "2000.00" },
        { product_code: "P-3", product: "Black Tea", quantity: 2, unit_price: "800.00", line_total: "1600.00" },
      ],
      total: "3600.00",
      created_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
    });
    expect(result.text).toBe(
      `Order #${number} saved for "Bano Store", "Lahore", dated ${today()} (PKR): ` +
        '1 × P-2 "Basmati Rice" at 2,000.00 = 2,000.00; 2 × P-3 "Black Tea" at 800.00 = 1,600.00. Total 3,600.00.',
    );

    const saved = await owner.query(
      `SELECT o.created_by, o.created_at IS NOT NULL AS stamped,
              count(*)::int AS lines, bool_and(i.unit_price = p.list_price) AS catalog_prices
       FROM public.orders AS o
       JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
       JOIN public.products AS p ON p.org_id = i.org_id AND p.product_code = i.product_code
       WHERE o.org_id = $1 AND o.order_id = $2
       GROUP BY o.created_by, o.created_at`,
      [orgA, number],
    );
    expect(saved.rows).toEqual([{ created_by: "order_rep_a", stamped: true, lines: 2, catalog_prices: true }]);

    const listed = await call(repA, "list_orders", { page_size: 1 });
    expect((listed.structured as { orders: unknown[] }).orders[0]).toMatchObject({ order_id: number, lines: 2, total: "3600.00" });
  });

  it("is dated today in UTC when no date is given, and keeps an earlier date", async () => {
    const line = { product_code: "P-4", quantity: 5 };
    const todays = await create(repA, { customer_id: 3, lines: [line] });
    expect((todays.structured as unknown as CreatedOrder).order_date).toBe(today());
    const earlier = await create(repA, { customer_id: 3, lines: [line], order_date: "2026-01-15" });
    const order = earlier.structured as unknown as CreatedOrder;
    expect(order.order_date).toBe("2026-01-15");
    const { rows } = await owner.query(
      "SELECT to_char(order_date, 'YYYY-MM-DD') AS order_date FROM public.orders WHERE org_id = $1 AND order_id = $2",
      [orgA, order.order_id],
    );
    expect(rows).toEqual([{ order_date: "2026-01-15" }]);
  });
});

describe("refused inputs, with nothing saved", () => {
  const one = [{ product_code: "P-1", quantity: 1 }];
  it.each<[string, Record<string, unknown>, () => string]>([
    ["no lines", { customer_id: 1, lines: [] }, () => "lines"],
    [
      "21 lines",
      { customer_id: 1, lines: Array.from({ length: 21 }, (_, n) => ({ product_code: `P-${n + 1}`, quantity: 1 })) },
      () => "lines",
    ],
    [
      "a product twice",
      { customer_id: 1, lines: [{ product_code: "P-1", quantity: 2 }, { product_code: "P-3", quantity: 1 }, { product_code: "P-1", quantity: 1 }] },
      () => "lines: each product may appear only once, and P-1 appears twice. Put its whole quantity on one line.",
    ],
    ["a quantity of 0", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 0 }] }, () => "quantity"],
    ["a quantity of 1,001", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1_001 }] }, () => "quantity"],
    [
      "a date after today",
      { customer_id: 1, lines: one, order_date: tomorrow() },
      () => `order_date: ${tomorrow()} is after today (${today()}, UTC). Leave it out for today, or give an earlier date.`,
    ],
    ["an unknown customer", { customer_id: 99, lines: one }, () => customerNotFound(99)],
    ["an unknown product", { customer_id: 1, lines: [{ product_code: "P-99", quantity: 1 }] }, () => productsNotFound("lines: no product with code P-99 was found")],
    ["a price", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1, unit_price: "1.00" }] }, () => "unit_price"],
    ["a company", { customer_id: 1, lines: one, org_id: "fixture-b" }, () => "org_id"],
    ["a person", { customer_id: 1, lines: one, created_by: "someone_else" }, () => "created_by"],
  ])("refuses %s", async (_case, args, expected) => {
    const before = await orders(orgA);
    const result = await create(repA, args);
    expect(result.isError).toBe(true);
    expect(result.text).toContain(expected());
    expect(await orders(orgA)).toEqual(before);
  });

  it("names every product code not found, in one message", async () => {
    const result = await create(repB, {
      customer_id: 1,
      lines: [
        { product_code: "P-1", quantity: 1 },
        { product_code: "P-2", quantity: 1 },
        { product_code: "P-77", quantity: 1 },
      ],
    });
    expect(result).toMatchObject({ isError: true, text: productsNotFound("lines: no products with codes P-1 and P-77 were found") });
  });

  it("names a missing customer and missing products together", async () => {
    const result = await create(repB, { customer_id: 99, lines: [{ product_code: "P-77", quantity: 1 }] });
    expect(result.text).toBe(`${customerNotFound(99)} ${productsNotFound("lines: no product with code P-77 was found")}`);
  });
});

describe("identical not found (FR-019)", () => {
  // orgB has customers 1 and 2 and products P-2 and P-9. Customer 3 and product P-1 are orgA's.
  it("answers another company's customer in the same words and fields as one that exists nowhere", async () => {
    const line = [{ product_code: "P-2", quantity: 1 }];
    const theirs = await create(repB, { customer_id: 3, lines: line });
    const nowhere = await create(repB, { customer_id: 99, lines: line });
    expect(theirs).toEqual({ isError: true, text: customerNotFound(3), structured: undefined });
    expect(nowhere).toEqual({ isError: true, text: customerNotFound(99), structured: undefined });
  });

  it("answers another company's product in the same words and fields as one that exists nowhere", async () => {
    const theirs = await create(repB, { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] });
    const nowhere = await create(repB, { customer_id: 1, lines: [{ product_code: "P-77", quantity: 1 }] });
    expect(theirs).toEqual({ isError: true, text: productsNotFound("lines: no product with code P-1 was found"), structured: undefined });
    expect(nowhere).toEqual({ isError: true, text: productsNotFound("lines: no product with code P-77 was found"), structured: undefined });
  });

  it("adds that a company with no customers has none yet", async () => {
    const empty = await member(uniqueOrgId("no-customers"), "order_rep_empty");
    const result = await create(empty, { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(`${customerNotFound(1)} This company has no customers yet.`);
  });
});

describe("all or nothing", () => {
  it("saves nothing when the lines fail after the order's row was written", async () => {
    const before = await orders(orgA);
    const sent: FixedSql[] = [];
    const work = (db: TenantDb) => {
      const failing: TenantDb = {
        query: async <R extends Record<string, unknown>>(text: FixedSql, ...rest: unknown[]) => {
          sent.push(text);
          if (text === INSERT_LINES) throw new Error("planted failure in the lines statement");
          return db.query<R>(text, ...rest);
        },
        catalog: <R extends Record<string, unknown>>(text: FixedSql) => db.catalog<R>(text),
      };
      return createOrder(failing, "order_rep_a", {
        customer_id: 1,
        lines: [{ product_code: "P-1", quantity: 1 }],
        order_date: today(),
      });
    };
    const ctx = { connectionString: env.HYPERDRIVE.connectionString, orgId: orgA, mode: "write" as const };
    await expect(forTenant(ctx, work)).rejects.toThrow("planted failure");
    expect(sent).toContain(INSERT_ORDER); // the order's row was written before the lines failed
    expect(await orders(orgA)).toEqual(before);
  });

  it("gives 20 orders made at the same moment 20 different, consecutive numbers", async () => {
    const orgId = uniqueOrgId("orders-race");
    await loadFixtureCompany(owner, orgId, "A");
    const client = await member(orgId, "order_rep_race");
    const results = await Promise.all(
      Array.from({ length: 20 }, () => create(client, { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] })),
    );
    for (const result of results) expect(result.isError, result.text).toBe(false);
    const numbers = results.map((result) => (result.structured as unknown as CreatedOrder).order_id).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, n) => 106 + n));
    expect(await orders(orgId)).toEqual({ count: 25, highest: 125 });
  });
});

describe("when the connection fails while saving", () => {
  let logged: MockInstance<typeof console.error>;
  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** A connection as the connector role, through the tests' binding, closed afterwards. */
  async function withConnection<T>(use: (client: pg.Client) => Promise<T>): Promise<T> {
    const client = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString });
    client.on("error", () => {});
    await client.connect();
    try {
      return await use(client);
    } finally {
      await client.end().catch(() => {});
    }
  }

  /** The connection, except that it drops, as a network can, when it is sent a matching statement. */
  function droppingAt(client: pg.Client, statement: RegExp): TransactionClient {
    return {
      async query(text: string, values?: unknown[]) {
        if (statement.test(text)) throw new Error("Connection terminated unexpectedly");
        return client.query(text, values);
      },
    };
  }

  const saveOne = (db: TenantDb) =>
    createOrder(db, "order_rep_a", { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }], order_date: today() });

  it("says the order may or may not have been saved when it dropped after COMMIT was sent", async () => {
    const error = await withConnection((client) =>
      runInTenantTransaction(droppingAt(client, /^COMMIT$/), { orgId: orgA, mode: "write" }, saveOne).catch((caught) => caught),
    );
    expect(error).toBeInstanceOf(OrderOutcomeUnknownError);
    expect(error.message).toMatch(MAYBE_SAVED);
    expect(failedOrderResult(error, { orgId: orgA, requestId: crypto.randomUUID() })).toEqual({ isError: true, content: [{ type: "text", text: error.message }] });
    const line = logged.mock.calls.map(([text]) => JSON.parse(String(text))).find((entry) => entry.ref === error.reference);
    expect(line).toMatchObject({ org: orgA, event: "db_error", kind: "dropped", outcome: "unknown" });
  });

  it("says the order was not saved when it dropped before COMMIT", async () => {
    const before = await orders(orgA);
    const error = await withConnection((client) =>
      runInTenantTransaction(droppingAt(client, /INSERT INTO public\.orders/), { orgId: orgA, mode: "write" }, saveOne).catch(
        (caught) => caught,
      ),
    );
    expect(error).toBeInstanceOf(DatabaseUnavailableError);
    expect(failedOrderResult(error, { orgId: orgA, requestId: crypto.randomUUID() }).content[0].text).toMatch(NOT_SAVED);
    expect(await orders(orgA)).toEqual(before);
  });

  /** create_order's answer for a new member of the company, while one of the two databases is down. */
  async function orderWithout(binding: "HYPERDRIVE" | "HYPERDRIVE_SAFFRON", orgId: string) {
    const down = withDatabaseDown(binding);
    const send: Send = (request) =>
      withEnv(down, () =>
        worker.fetch(new Request<unknown, IncomingRequestCfProperties>(request), down, createExecutionContext()),
      ) as Promise<Response>;
    const client = await connectClient("modern", { token: (await personIn(orgId, "member")).token, send });
    try {
      return await create(client, { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] });
    } finally {
      await client.close();
    }
  }

  it("says the order was not saved when its database can't be reached at all", async () => {
    // A dedicated company: its plan is in the shared database (step 20), which answers, so the call gets
    // as far as the company's own.
    const result = await orderWithout("HYPERDRIVE_SAFFRON", (await newDedicatedCompany()).orgId);
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(NOT_SAVED);
  }, 60_000);

  it("doesn't start when the shared database can't be reached, because the month can't be checked (step 20)", async () => {
    const before = await orders(orgA);
    const result = await orderWithout("HYPERDRIVE", orgA);
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(NOT_CHECKED);
    expect(result.text).toContain("so create_order didn't run");
    expect(await orders(orgA)).toEqual(before);
  }, 60_000);
});

describe("the order form (step 09)", () => {
  // Research R7: create_order points to the form for a person who wants to pick from a list. It
  // shows no screen itself: the order form calls it, and its text and result stay as in step 08.
  it("points to open_order_form for a person who wants to pick from a list, and links no screen", async () => {
    const { tools } = await repA.listTools();
    const listed = tools.find((tool) => tool.name === "create_order");
    expect(listed?.description).toContain("If the person wants to pick from a list, call `open_order_form` instead.");
    expect(listed?._meta?.ui).toBeUndefined();
  });
});
