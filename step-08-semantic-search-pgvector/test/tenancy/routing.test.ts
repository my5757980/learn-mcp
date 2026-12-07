import type { Client } from "@modelcontextprotocol/client";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type ToolCall, call, connectClient } from "../helpers/mcp-client";
import { ownerClient, saffronOwnerClient } from "../helpers/pg";
import { DEDICATED_ORG, SHARED_ORG, newDedicatedCompany, newSharedCompany, tokenFor } from "../helpers/tenancy";

// The same tools, for a shared company and the dedicated one (FR-014 to FR-016, FR-038, SC-003):
// each gets its own data, from its own database, and no tool knows which database that is.
//
// fixture-a lives in stockroom_test, with fixture A's orders 101 to 105. saffron-retail lives in
// stockroom_test_saffron, with fixture B's orders 201 and 202 (test/global-setup.ts). The writes
// use companies made for this file, so the two fixture companies stay as other tests expect.

const opened: Client[] = [];
let shared: pg.Client;
let saffron: pg.Client;

beforeAll(async () => {
  shared = await ownerClient();
  saffron = await saffronOwnerClient();
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  await saffron.end();
  await shared.end();
});

/** A connected MCP client for this token. */
async function clientFor(token: string): Promise<Client> {
  const client = await connectClient("modern", { token });
  opened.push(client);
  return client;
}

/** The order numbers a list_orders page shows, in its order. */
function orderNumbers(result: ToolCall): number[] {
  return ((result.structured?.orders ?? []) as { order_id: number }[]).map((order) => order.order_id);
}

/** The company's orders in one database, counted by its owner. */
async function ordersIn(database: pg.Client, orgId: string): Promise<number> {
  return (await database.query<{ n: number }>("SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1", [orgId]))
    .rows[0].n;
}

/** The company's total sales in one database, worked out by its owner. */
async function revenueIn(database: pg.Client, orgId: string): Promise<string> {
  const { rows } = await database.query<{ total: string }>(
    "SELECT coalesce(sum(quantity * unit_price), 0)::numeric(14, 2)::text AS total FROM public.order_items WHERE org_id = $1",
    [orgId],
  );
  return rows[0].total;
}

describe("reads", () => {
  it("list_orders gives each company its own orders, from its own database", async () => {
    const asShared = await clientFor(await tokenFor(SHARED_ORG));
    const asSaffron = await clientFor(await tokenFor(DEDICATED_ORG));
    expect(orderNumbers(await call(asShared, "list_orders"))).toEqual([105, 104, 103, 102, 101]);
    expect(orderNumbers(await call(asSaffron, "list_orders"))).toEqual([202, 201]);
  });

  it("get_sales_summary agrees with the rows of each company's own database", async () => {
    for (const [orgId, database] of [
      [SHARED_ORG, shared],
      [DEDICATED_ORG, saffron],
    ] as const) {
      const client = await clientFor(await tokenFor(orgId));
      const result = await call(client, "get_sales_summary", { group_by: "month" });
      expect(result.isError, result.text).toBe(false);
      const total = (result.structured?.total as { revenue: string } | undefined)?.revenue;
      expect(total, orgId).toBe(await revenueIn(database, orgId));
    }
  });
});

describe("writes", () => {
  const ORDER = { customer_id: 1, lines: [{ product_code: "P-1", quantity: 1 }] };

  it("create_order for a dedicated company saves in its own database, and not in the shared one", async () => {
    const company = await newDedicatedCompany();
    const before = await ordersIn(saffron, company.orgId);
    const result = await call(await clientFor(company.token), "create_order", ORDER);
    expect(result.isError, result.text).toBe(false);
    expect(await ordersIn(saffron, company.orgId)).toBe(before + 1);
    expect(await ordersIn(shared, company.orgId)).toBe(0);
  });

  it("create_order for a shared company saves in the shared database, and not in the dedicated one", async () => {
    const company = await newSharedCompany();
    const before = await ordersIn(shared, company.orgId);
    const result = await call(await clientFor(company.token), "create_order", ORDER);
    expect(result.isError, result.text).toBe(false);
    expect(await ordersIn(shared, company.orgId)).toBe(before + 1);
    expect(await ordersIn(saffron, company.orgId)).toBe(0);
  });
});

describe("the dedicated database", () => {
  it("holds only dedicated companies' rows: no demo company and no shared company (FR-019)", async () => {
    for (const table of ["public.orders", "public.customers", "public.products", "staging.flat_sales"]) {
      // The table names are constants of this test, never input. The owner sees every company.
      const { rows } = await saffron.query<{ org_id: string }>(`SELECT DISTINCT org_id FROM ${table}`);
      for (const { org_id } of rows) expect(org_id === DEDICATED_ORG || org_id.startsWith("dedicated-"), `${table}: ${org_id}`).toBe(true);
    }
  });
});

describe("a tier record the router doesn't know", () => {
  it("gets the setup message with a reference, and no rows", async () => {
    const company = await newDedicatedCompany("HYPERDRIVE_UNKNOWN");
    const result = await call(await clientFor(company.token), "list_orders");
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(
      /^This company's data isn't set up correctly\. Contact Stockroom support\. \(ref [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\)$/,
    );
    expect(result.structured).toBeUndefined();
  });
});
