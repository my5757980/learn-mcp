import type { Client } from "@modelcontextprotocol/client";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_COMPANY } from "../scripts/sample-data-plan.ts";
import { DATES_A, PERIOD_A } from "./fixtures/sales";
import { call, connectClient } from "./helpers/mcp-client";
import { loadManyOrders } from "./helpers/orders";
import { ownerClient, uniqueOrgId } from "./helpers/pg";
import { seedPerson } from "./helpers/seed";
import { SCREENS } from "../src/widgets/bundles.generated";

// get_sales_summary (FR-013, FR-014, SC-002, SC-003), called through a real MCP client. Its groups
// must equal answer_business_question's answers for the same period, to the paisa, because both run
// the same SQL (research R11), and fixture-a's groups were worked out by hand.

type Row = Record<string, string | number>;
interface Summary {
  group_by: string;
  period: { from_month: string | null; to_month: string | null };
  currency: string;
  groups: Row[];
  total: { revenue: string; orders: number; units: number };
  groups_left_out: number;
  message?: string;
}
interface Answer {
  period: { from_month: string | null; to_month: string | null };
  rows: Row[];
  summary?: Row;
}

/** fixture-a's whole period: 13,800.00 from 5 orders and 17 units (test/fixtures/sales.ts). */
const TOTAL_A = { revenue: "13800.00", orders: 5, units: 17 };
const NO_SALES = { revenue: "0.00", orders: 0, units: 0 };

const opened: Client[] = [];
let owner: pg.Client;
let repA: Client;
let bulk: Client; // 1,100 generated orders in 109 months, 60 products and 60 customers
let people = 0;

async function member(orgId: string): Promise<Client> {
  const { token } = await seedPerson({ userId: `summary_rep_${++people}`, orgId, role: "member" });
  const client = await connectClient("modern", { token });
  opened.push(client);
  return client;
}

beforeAll(async () => {
  owner = await ownerClient();
  repA = await member("fixture-a");
  const bulkOrg = uniqueOrgId("bulk");
  await loadManyOrders(owner, bulkOrg, 1_100);
  bulk = await member(bulkOrg);
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  await owner.end();
});

/** A summary, which must not be an error. */
async function summary(client: Client, args: Record<string, unknown>): Promise<Summary> {
  const result = await call(client, "get_sales_summary", args);
  expect(result.isError, result.text).toBe(false);
  return result.structured as unknown as Summary;
}

/** Step 05's answer to the same question, which must not be an error. */
async function answer(client: Client, args: Record<string, unknown>): Promise<Answer> {
  const result = await call(client, "answer_business_question", args);
  expect(result.isError, result.text).toBe(false);
  return result.structured as unknown as Answer;
}

/** An amount as whole paisa, so adding amounts up is exact. */
const paisa = (amount: string | number) => BigInt(String(amount).replace(".", ""));

/**
 * When no group was left out, the groups add up to the total: revenue and units always, and orders
 * by month or by customer. By product, an order with two products counts under both.
 */
function expectGroupsAddUp(result: Summary): void {
  if (result.groups_left_out !== 0) return;
  expect(result.groups.reduce((sum, group) => sum + paisa(group.revenue), 0n)).toBe(paisa(result.total.revenue));
  expect(result.groups.reduce((sum, group) => sum + Number(group.units), 0)).toBe(result.total.units);
  const orders = result.groups.reduce((sum, group) => sum + Number(group.orders), 0);
  if (result.group_by === "product") expect(orders).toBeGreaterThanOrEqual(result.total.orders);
  else expect(orders).toBe(result.total.orders);
}

describe.each<[string, Record<string, string>]>([
  ["fixture-a", {}],
  [DEMO_COMPANY, {}],
  [DEMO_COMPANY, { from_month: "2026-03", to_month: "2026-08" }],
])("agrees with answer_business_question for %s %j (SC-002)", (company, period) => {
  let client: Client;
  beforeAll(async () => {
    client = await member(company);
  });

  it("by month: the rows and totals of monthly_revenue", async () => {
    const months = await summary(client, { group_by: "month", limit: 50, ...period });
    const step05 = await answer(client, { question: "monthly_revenue", ...period });
    expect(months.groups).toEqual(step05.rows);
    expect(months.total).toEqual(step05.summary);
    expect(months.period).toEqual(step05.period);
    expect(months.groups_left_out).toBe(0);
    expectGroupsAddUp(months);
  });

  it("by product: the revenue and units of top_products, in the same order", async () => {
    const products = await summary(client, { group_by: "product", limit: 50, ...period });
    const step05 = await answer(client, { question: "top_products", limit: 20, ...period });
    const shown = products.groups
      .slice(0, step05.rows.length)
      .map(({ product_code, product, category, revenue, units }) => ({ product_code, product, category, revenue, units }));
    expect(shown).toEqual(step05.rows.map(({ rank: _rank, ...rest }) => rest));
    expect(products.groups.length).toBeGreaterThanOrEqual(step05.rows.length);
    expectGroupsAddUp(products);
  });

  it("by customer: the spending and orders of best_customers, in the same order", async () => {
    const customers = await summary(client, { group_by: "customer", limit: 50, ...period });
    const step05 = await answer(client, { question: "best_customers", limit: 20, ...period });
    const shown = customers.groups
      .slice(0, step05.rows.length)
      .map(({ customer, city, revenue, orders }) => ({ customer, city, spent: revenue, orders }));
    expect(shown).toEqual(step05.rows.map(({ rank: _rank, ...rest }) => rest));
    expectGroupsAddUp(customers);
  });
});

describe("fixture-a, worked out by hand", () => {
  it("by product, biggest first", async () => {
    expect(await summary(repA, { group_by: "product" })).toEqual({
      group_by: "product",
      period: PERIOD_A,
      currency: "PKR",
      groups: [
        { product_code: "P-2", product: "Basmati Rice", category: "Rice", revenue: "5600.00", orders: 2, units: 3 },
        { product_code: "P-1", product: "Green Tea", category: "Tea", revenue: "5000.00", orders: 3, units: 10 },
        { product_code: "P-3", product: "Black Tea", category: "Tea", revenue: "3200.00", orders: 3, units: 4 },
      ],
      total: TOTAL_A,
      groups_left_out: 0,
    });
  });

  it("by customer, biggest first, and a tie by name", async () => {
    expect((await summary(repA, { group_by: "customer" })).groups).toEqual([
      { customer_id: 1, customer: "Ali Traders", city: "Karachi", revenue: "8200.00", orders: 3, units: 7 },
      { customer_id: 2, customer: "Bano Store", city: "Lahore", revenue: "2800.00", orders: 1, units: 5 },
      { customer_id: 3, customer: "Chand Mart", city: "Karachi", revenue: "2800.00", orders: 1, units: 5 },
    ]);
  });

  it("by month, in calendar order", async () => {
    const months = await summary(repA, { group_by: "month" });
    expect(months.groups).toEqual([
      { month: "2026-01", revenue: "5800.00", orders: 2, units: 8 },
      { month: "2026-02", revenue: "3600.00", orders: 1, units: 2 },
      { month: "2026-03", revenue: "4400.00", orders: 2, units: 7 },
    ]);
    expect(months.total).toEqual(TOTAL_A);
  });

  it("sums the answer up in its text, with stored names quoted as data", async () => {
    const { text } = await call(repA, "get_sales_summary", { group_by: "product" });
    expect(text.split("\n")).toEqual([
      "Sales by product, 2026-01 to 2026-03 (PKR): total 13,800.00 from 5 orders, 17 units.",
      '1. "P-2" "Basmati Rice" ("Rice"): 5,600.00, 2 orders, 3 units',
      '2. "P-1" "Green Tea" ("Tea"): 5,000.00, 3 orders, 10 units',
      '3. "P-3" "Black Tea" ("Tea"): 3,200.00, 3 orders, 4 units',
    ]);
  });

  it("never shows an email field or an email address", async () => {
    const result = await call(repA, "get_sales_summary", { group_by: "customer" });
    expect(JSON.stringify(result.structured)).not.toMatch(/email|@/i);
    expect(result.text).not.toMatch(/email|@/i);
  });
});

describe("limits and what was left out", () => {
  it("lists 12 groups by default", async () => {
    const months = await summary(bulk, { group_by: "month" });
    expect(months.groups).toHaveLength(12);
    expect(months.groups_left_out).toBe(109 - 12);
  });

  it("lists a single group with limit 1", async () => {
    expect((await summary(repA, { group_by: "customer", limit: 1 })).groups).toHaveLength(1);
  });

  it("counts the groups left out, and keeps the whole period's total", async () => {
    const products = await summary(repA, { group_by: "product", limit: 2 });
    expect(products.groups.map((group) => group.product_code)).toEqual(["P-2", "P-1"]);
    expect(products.groups_left_out).toBe(1);
    expect(products.total).toEqual(TOTAL_A);
    expect(products.message).toContain("1 more product was left out");
  });

  it("lists months from the start of the period, and says how many later months were left out", async () => {
    const months = await summary(repA, { group_by: "month", limit: 2 });
    expect(months.groups.map((group) => group.month)).toEqual(["2026-01", "2026-02"]);
    expect(months.groups_left_out).toBe(1);
    expect(months.message).toContain("1 later month was left out");
    expect(months.message).toContain("from_month");
  });

  it.each<[string, unknown]>([
    ["limit", 0],
    ["limit", 51],
    ["limit", 1.5],
    ["group_by", "category"],
    ["from_month", "2026-13"],
    ["to_month", "2026-1"],
    ["sql", "SELECT 1"],
  ])("refuses %s %j in the input schema, naming the field", async (field, value) => {
    const result = await call(repA, "get_sales_summary", { group_by: "month", [field]: value });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(field);
  });
});

describe("periods", () => {
  it.each<[Record<string, string>, { from_month: string; to_month: string }]>([
    [{}, { from_month: "2026-01", to_month: "2026-03" }],
    [{ from_month: "2026-02" }, { from_month: "2026-02", to_month: "2026-03" }],
    [{ to_month: "2026-02" }, { from_month: "2026-01", to_month: "2026-02" }],
  ])("fills a missing end from the company's data: %j", async (asked, covered) => {
    expect((await summary(repA, { group_by: "month", ...asked })).period).toEqual(covered);
  });

  it("refuses from_month after to_month", async () => {
    const result = await call(repA, "get_sales_summary", { group_by: "month", from_month: "2026-03", to_month: "2026-01" });
    expect(result).toMatchObject({ isError: true, text: "from_month must not be after to_month" });
  });

  it("gives empty groups and a message for a period with no sales", async () => {
    expect(await summary(repA, { group_by: "customer", from_month: "2025-01", to_month: "2025-06" })).toEqual({
      group_by: "customer",
      period: { from_month: "2025-01", to_month: "2025-06" },
      currency: "PKR",
      groups: [],
      total: NO_SALES,
      groups_left_out: 0,
      message: `No sales in this period. This company's orders run from ${DATES_A.first} to ${DATES_A.last}, so ask about months in that range.`,
    });
  });

  it("says when the company has no sales data yet", async () => {
    const empty = await member(uniqueOrgId("no-sales"));
    const result = await summary(empty, { group_by: "product" });
    expect(result).toMatchObject({
      period: { from_month: null, to_month: null },
      groups: [],
      total: NO_SALES,
      groups_left_out: 0,
    });
    expect(result.message).toContain("no sales data yet");
  });
});

describe("a company with 1,100 orders (SC-003)", () => {
  it.each([
    ["month", 109 - 50],
    ["product", 60 - 50],
    ["customer", 60 - 50],
  ])("gives at most 50 groups by %s", async (groupBy, leftOut) => {
    const result = await summary(bulk, { group_by: groupBy, limit: 50 });
    expect(result.groups).toHaveLength(50);
    expect(result.groups_left_out).toBe(leftOut);
    expect(result.total).toEqual({ revenue: "110000.00", orders: 1_100, units: 1_100 });
  });
});

describe("the sales chart screen (step 09)", () => {
  // FR-004, FR-014: get_sales_summary links the sales chart, and its description says first what
  // appears. Its text and structured result stay as in step 08: the tests above are step 08's.
  it("links get_sales_summary to the sales chart, and says so first in its description", async () => {
    const { tools } = await repA.listTools();
    const listed = tools.find((tool) => tool.name === "get_sales_summary");
    expect(listed?._meta).toMatchObject({
      ui: { resourceUri: SCREENS["sales-chart"].uri },
      "ui/resourceUri": SCREENS["sales-chart"].uri,
    });
    expect(listed?.description).toMatch(/^Shows a bar chart of this company's sales/);
  });
});
