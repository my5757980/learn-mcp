import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { DEMO_COMPANY } from "../scripts/sample-data-plan.ts";
import { COMPARABLE, compareDesigns } from "../src/sales/compare";
import { type TenantDb, forTenant, sql } from "../src/sales/db";
import { ANY_CUSTOMER, FIND_CUSTOMER, FIND_PRODUCTS, NEXT_ORDER_NUMBER, type OrderFilters, listOrders } from "../src/sales/orders";
import { QUESTIONS, SUMMARY_GROUPINGS, answerQuestion, salesSummary } from "../src/sales/questions";
import { embed } from "../src/retrieval/embed";
import { productsByCode, searchPolicies, searchProducts } from "../src/retrieval/search";
import { orderFormData } from "../src/sales/order-form-data";
import { describeDraft } from "../src/sales/drafts";
import { describeSchema } from "../src/sales/schema-info";
import { settingsFrom } from "../src/tenancy/settings";

// The query check (FR-027, research R15). The rules hide a query's mistakes: a query that forgot
// its company filter still sees only the company that was set, so the data matrix can't catch it.
// So each tool's work runs twice for the same company, and the answers must be equal:
// - with the rules on, as stockroom_app through the binding, as the Worker runs it
// - with the rules off, as stockroom_owner, which bypasses them, as Neon's owner does
// With the rules off, a query that forgot its filter also sees the other companies' rows, and the
// answers differ. Both sides set the same company in the same way, through forTenant.
//
// It runs for fixture-a, as the task asks, and for the demo company, because only the demo has
// rows in the spreadsheet tables for compare_designs to compare.

const COMPANIES = [
  { orgId: "fixture-a", product: "P-2", from: "2026-02-01", to: "2026-03-31" },
  { orgId: DEMO_COMPANY, product: "P-05", from: "2026-03-01", to: "2026-05-31" },
];

/** Runs `work` for the company with the rules on, then off, and returns both answers. */
async function bothWays<T>(orgId: string, work: (db: TenantDb) => Promise<T>): Promise<{ on: T; off: T }> {
  const on = await forTenant({ connectionString: env.HYPERDRIVE.connectionString, orgId, mode: "read" }, work);
  const off = await forTenant({ connectionString: env.TEST_OWNER_DATABASE_URL, orgId, mode: "read" }, work);
  return { on, off };
}

/** Checks that the two answers are equal, and returns one of them. */
async function sameBothWays<T>(orgId: string, work: (db: TenantDb) => Promise<T>): Promise<T> {
  const { on, off } = await bothWays(orgId, work);
  expect(on).toEqual(off);
  return on;
}

describe.each(COMPANIES)("each tool's queries for $orgId, with the rules on and off", ({ orgId, product, from, to }) => {
  it("runs the rules-off side as an account that really sees the other companies", async () => {
    // Without this guard, a broken setup with the rules on both sides would pass every check.
    const { on, off } = await bothWays(orgId, ({ query }) =>
      query<{ n: number }>(sql`SELECT count(*)::int AS n FROM public.orders WHERE org_id <> $1`),
    );
    expect(on).toEqual([{ n: 0 }]);
    expect(off[0].n).toBeGreaterThan(0);
  });

  const filterSets: [string, OrderFilters][] = [
    ["no filters", {}],
    ["from_date", { from_date: from }],
    ["to_date", { to_date: to }],
    ["both dates", { from_date: from, to_date: to }],
    ["customer 1", { customer_id: 1 }],
    [`product ${product}`, { product_code: product }],
    ["a customer it doesn't have", { customer_id: 99 }],
  ];
  it.each(filterSets)("list_orders, %s", async (_name, filters) => {
    const page = await sameBothWays(orgId, (db) => listOrders(db, filters, 20));
    if (Object.keys(filters).length === 0) expect(page.orders.length).toBeGreaterThan(0);
  });

  it("list_orders, the second page", async () => {
    const first = await sameBothWays(orgId, (db) => listOrders(db, {}, 2));
    expect(first.last).toBeDefined();
    const second = await sameBothWays(orgId, (db) => listOrders(db, {}, 2, first.last));
    expect(second.orders.length).toBeGreaterThan(0);
  });

  it.each(SUMMARY_GROUPINGS)("get_sales_summary by %s", async (group_by) => {
    await sameBothWays(orgId, (db) => salesSummary(db, { group_by, limit: 50 }));
  });

  it.each(QUESTIONS)("answer_business_question %s", async (question) => {
    await sameBothWays(orgId, (db) => answerQuestion(db, { question, limit: 50 }));
  });

  // Step 09: the order form's customers, products and counts.
  it("open_order_form", async () => {
    const data = await sameBothWays(orgId, (db) => orderFormData(db));
    expect(data.customers.length).toBeGreaterThan(0);
    expect(data.products.length).toBeGreaterThan(0);
  });

  it.each(COMPARABLE)("compare_designs %s", async (question) => {
    await sameBothWays(orgId, (db) => compareDesigns(db, { question }));
  });

  it("describe_schema's counts and dates", async () => {
    await sameBothWays(orgId, async (db) => {
      const schema = await describeSchema(db);
      return {
        first: schema.company_first_order,
        last: schema.company_last_order,
        counts: schema.tables.map((table) => [table.table, table.rows_in_your_company]),
      };
    });
  });

  // Step 08. fixture-b holds Saffron's policies under the same document IDs and lines, and Saffron's
  // products, so a search that forgot its company filter would find them with the rules off. The
  // threshold is 0, so each search returns its full top three or five.
  it("search_sales_policy's search", async () => {
    const [question] = await embed({ EMBEDDINGS: "test" }, ["Can I give a 15% discount to a new customer?"]);
    await sameBothWays(orgId, (db) => searchPolicies(db, question ?? [], 0));
  });

  it("find_products' search", async () => {
    const [need] = await embed({ EMBEDDINGS: "test" }, ["something spicy that makes curries hot"]);
    await sameBothWays(orgId, (db) => searchProducts(db, need ?? [], 0));
  });

  it("find_products' search by code", async () => {
    // P-2 and P-9 are fixture-b's codes too, so a lookup that forgot its filter would find them.
    await sameBothWays(orgId, (db) => productsByCode(db, ["P-1", "P-2", "P-9", "P-05"]));
  });

  it("get_company_settings", async () => {
    // fixture-b has a settings row (test/global-setup.ts), so a read that forgot its filter would
    // find it with the rules off.
    await sameBothWays(orgId, (db) => settingsFrom(db));
  });

  it("create_order's lookups: customers, products, the next number", async () => {
    await sameBothWays(orgId, async (db) => ({
      customers: [
        await db.query(FIND_CUSTOMER, 1),
        await db.query(FIND_CUSTOMER, 2),
        await db.query(FIND_CUSTOMER, 9),
        await db.query(FIND_CUSTOMER, 99),
      ],
      anyCustomer: await db.query(ANY_CUSTOMER),
      // No ORDER BY in the lookup, so the codes are sorted here before comparing.
      products: (await db.query<{ product_code: string }>(FIND_PRODUCTS, ["P-1", "P-2", "P-3", "P-9", product, "P-99"]))
        .map((row) => row.product_code)
        .sort(),
      nextNumber: await db.query(NEXT_ORDER_NUMBER),
    }));
  });

  it("the draft tools' lookups: the customer, and each line's name and today's price", async () => {
    // Step 11: add_to_draft checks a draft's customer and products with them, and every draft tool
    // shows a draft with them. P-99 is in no company's catalog.
    const lines = [
      { product_code: "P-1", quantity: 2 },
      { product_code: product, quantity: 3 },
      { product_code: "P-99", quantity: 1 },
    ];
    for (const customer_id of [1, 9, 99]) {
      await sameBothWays(orgId, (db) => describeDraft(db, { customer_id, lines }));
    }
  });
});
