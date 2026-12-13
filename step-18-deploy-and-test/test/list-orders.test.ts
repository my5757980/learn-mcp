import type { Client } from "@modelcontextprotocol/client";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedCompany } from "../db/seed";
import { DEMO_COMPANY } from "../scripts/sample-data-plan.ts";
import { DATES_A } from "./fixtures/sales";
import { type ToolCall, call, connectClient } from "./helpers/mcp-client";
import { addOrder, loadManyOrders, orderIdsNewestFirst } from "./helpers/orders";
import { ownerClient, uniqueOrgId } from "./helpers/pg";
import { seedPerson } from "./helpers/seed";
import { SCREENS } from "../src/widgets/bundles.generated";

// list_orders (FR-010 to FR-012, FR-014, SC-001, SC-003), called through a real MCP client by
// members of fixture-a and fixture-b (worked out by hand in test/fixtures/sales.ts), of the demo
// company, and of companies made for a single test. No test here changes a shared company.

const INVALID_MARKER =
  "That page marker isn't valid for these filters. Call list_orders again without a cursor to start from the newest order.";

interface Order {
  order_id: number;
  order_date: string;
  customer_id: number;
  customer: string;
  city: string;
  lines: number;
  total: string;
  large: boolean;
}
interface Page {
  currency: string;
  sales_threshold: string | null;
  filters: Record<string, unknown>;
  page_size: number;
  orders: Order[];
  has_more: boolean;
  next_cursor: string | null;
  message?: string;
}

/** fixture-a's five orders, newest first, with the totals worked out in test/fixtures/sales.ts. */
const FIXTURE_A_ORDERS: Order[] = [
  { order_id: 105, order_date: "2026-03-20", customer_id: 1, customer: "Ali Traders", city: "Karachi", lines: 1, total: "1600.00", large: false },
  { order_id: 104, order_date: "2026-03-15", customer_id: 3, customer: "Chand Mart", city: "Karachi", lines: 2, total: "2800.00", large: false },
  { order_id: 103, order_date: "2026-02-05", customer_id: 1, customer: "Ali Traders", city: "Karachi", lines: 1, total: "3600.00", large: false },
  { order_id: 102, order_date: "2026-01-25", customer_id: 2, customer: "Bano Store", city: "Lahore", lines: 2, total: "2800.00", large: false },
  { order_id: 101, order_date: "2026-01-10", customer_id: 1, customer: "Ali Traders", city: "Karachi", lines: 2, total: "3000.00", large: false },
];
const NO_FILTERS = { from_date: null, to_date: null, customer_id: null, product_code: null };

const opened: Client[] = [];
let owner: pg.Client;
let repA: Client;
let repB: Client;
let demo: Client;

/** A member of `orgId`, connected through the MCP client. */
async function member(orgId: string, userId: string): Promise<Client> {
  const { token } = await seedPerson({ userId, orgId, role: "member" });
  const client = await connectClient("modern", { token });
  opened.push(client);
  return client;
}

beforeAll(async () => {
  owner = await ownerClient();
  repA = await member("fixture-a", "orders_rep_a");
  repB = await member("fixture-b", "orders_rep_b");
  demo = await member(DEMO_COMPANY, "orders_rep_demo");
});

afterAll(async () => {
  for (const client of opened) await client.close().catch(() => {});
  await owner.end();
});

const list = (client: Client, args: Record<string, unknown> = {}) => call(client, "list_orders", args);

/** One page, which must not be an error. */
async function page(client: Client, args: Record<string, unknown> = {}): Promise<Page> {
  const result = await list(client, args);
  expect(result.isError, result.text).toBe(false);
  return result.structured as unknown as Page;
}

/** Every page from the first one, or from `cursor`, with the same arguments. */
async function allPages(client: Client, args: Record<string, unknown> = {}, cursor?: string | null): Promise<Page[]> {
  const pages: Page[] = [];
  let next = cursor ?? undefined;
  for (let n = 0; n < 100; n++) {
    const current = await page(client, next === undefined ? args : { ...args, cursor: next });
    pages.push(current);
    if (!current.has_more) return pages;
    next = current.next_cursor ?? undefined;
  }
  throw new Error("list_orders never reached its last page.");
}

const idsOf = (pages: Page[]) => pages.flatMap((one) => one.orders.map((order) => order.order_id));
const today = () => new Date().toISOString().slice(0, 10);

describe("paging through every order (SC-001)", () => {
  it("gives the demo company's 200 orders in 10 pages of 20, newest first, each once", async () => {
    const expected = await orderIdsNewestFirst(owner, DEMO_COMPANY);
    expect(expected).toHaveLength(200);

    const pages = await allPages(demo);
    expect(pages.map((one) => one.orders.length)).toEqual(Array(10).fill(20));
    for (const one of pages.slice(0, 9)) {
      expect(one.has_more).toBe(true);
      expect(one.next_cursor).toEqual(expect.any(String));
    }
    expect(pages[9]).toMatchObject({ has_more: false, next_cursor: null });

    const seen = idsOf(pages);
    expect(new Set(seen).size).toBe(200);
    expect(seen).toEqual(expected);
    const orders = pages.flatMap((one) => one.orders);
    for (let index = 1; index < orders.length; index++) {
      const [newer, older] = [orders[index - 1], orders[index]];
      const inOrder =
        newer.order_date > older.order_date || (newer.order_date === older.order_date && newer.order_id > older.order_id);
      expect(inOrder, `#${newer.order_id} before #${older.order_id}`).toBe(true);
    }
  });

  it("neither repeats nor skips an order when a new one arrives between pages", async () => {
    const orgId = uniqueOrgId("paging");
    expect(await seedCompany(owner, orgId)).toMatchObject({ copied: true });
    const original = await orderIdsNewestFirst(owner, orgId);
    const client = await member(orgId, "orders_rep_paging");

    const firstThree = [await page(client)];
    for (let n = 1; n < 3; n++) firstThree.push(await page(client, { cursor: firstThree[n - 1].next_cursor }));
    const added = await addOrder(owner, orgId, today());
    const rest = await allPages(client, {}, firstThree[2].next_cursor);

    const seen = idsOf([...firstThree, ...rest]);
    expect(seen).toEqual(original); // the original orders, with 0 repeats and 0 gaps
    expect(seen).not.toContain(added);
    expect((await page(client)).orders[0].order_id).toBe(added); // a new first page starts with it
  });

  it("says in its text whether more orders follow", async () => {
    const first = await list(demo);
    expect(first.text.split("\n")[0]).toBe("Orders 1 to 20, newest first (PKR):");
    expect(first.text.split("\n").at(-1)).toBe("More orders follow: pass next_cursor.");
    const next = await list(demo, { cursor: (first.structured as unknown as Page).next_cursor });
    expect(next.text.split("\n")[0]).toBe("The next 20 orders, newest first (PKR):");
  });
});

describe("a page", () => {
  it("shows each order's number, date, customer, city, lines and full total", async () => {
    const result = await list(repA);
    expect(result.isError).toBe(false);
    expect(result.structured).toEqual({
      currency: "PKR",
      sales_threshold: null,
      filters: NO_FILTERS,
      page_size: 20,
      orders: FIXTURE_A_ORDERS,
      has_more: false,
      next_cursor: null,
    });
  });

  it("sums the page up in its text, with stored names quoted as data", async () => {
    const { text } = await list(repA);
    expect(text.split("\n")).toEqual([
      "Orders 1 to 5, newest first (PKR):",
      '#105 on 2026-03-20, "Ali Traders", "Karachi", 1 line, 1,600.00',
      '#104 on 2026-03-15, "Chand Mart", "Karachi", 2 lines, 2,800.00',
      '#103 on 2026-02-05, "Ali Traders", "Karachi", 1 line, 3,600.00',
      '#102 on 2026-01-25, "Bano Store", "Lahore", 2 lines, 2,800.00',
      '#101 on 2026-01-10, "Ali Traders", "Karachi", 2 lines, 3,000.00',
      "That's the last page.",
    ]);
  });

  it("never shows an email field or an email address", async () => {
    for (const result of [await list(repA), await list(repB), await list(demo, { page_size: 50 })]) {
      expect(JSON.stringify(result.structured)).not.toMatch(/email|@/i);
      expect(result.text).not.toMatch(/email|@/i);
    }
  });
});

describe("filters", () => {
  it.each<[string, Record<string, unknown>, number[]]>([
    ["customer 1", { customer_id: 1 }, [105, 103, 101]],
    ["product P-3", { product_code: "P-3" }, [105, 104, 102]],
    ["January 2026", { from_date: "2026-01-01", to_date: "2026-01-31" }, [102, 101]],
    ["one day, both ends included", { from_date: "2026-03-15", to_date: "2026-03-15" }, [104]],
    ["only a start date", { from_date: "2026-03-01" }, [105, 104]],
    ["only an end date", { to_date: "2026-01-25" }, [102, 101]],
    ["customer 1 and product P-2", { customer_id: 1, product_code: "P-2" }, [103, 101]],
    ["customer 1, product P-2 and January", { customer_id: 1, product_code: "P-2", to_date: "2026-01-31" }, [101]],
  ])("keeps only the orders matching %s", async (_case, filters, expected) => {
    const result = await page(repA, filters);
    expect(result.orders.map((order) => order.order_id)).toEqual(expected);
    expect(result.filters).toEqual({ ...NO_FILTERS, ...filters });
  });

  it("still shows each order's full total under a product filter", async () => {
    const result = await page(repA, { product_code: "P-3" });
    expect(result.orders.map(({ order_id, lines, total }) => ({ order_id, lines, total }))).toEqual([
      { order_id: 105, lines: 1, total: "1600.00" },
      { order_id: 104, lines: 2, total: "2800.00" },
      { order_id: 102, lines: 2, total: "2800.00" },
    ]);
  });

  it("keeps the filters from page to page", async () => {
    expect(idsOf(await allPages(repA, { customer_id: 1, page_size: 1 }))).toEqual([105, 103, 101]);
  });
});

describe("page sizes", () => {
  it("gives 20 orders by default", async () => {
    const result = await page(demo);
    expect(result.page_size).toBe(20);
    expect(result.orders).toHaveLength(20);
  });

  it.each([1, 50])("gives %i orders when asked", async (size) => {
    const result = await page(demo, { page_size: size });
    expect(result.page_size).toBe(size);
    expect(result.orders).toHaveLength(size);
    expect(result.has_more).toBe(true);
  });

  it("may change between pages", async () => {
    const first = await page(repA, { page_size: 1 });
    expect(first.orders.map((order) => order.order_id)).toEqual([105]);
    const rest = await page(repA, { page_size: 50, cursor: first.next_cursor });
    expect(rest.orders.map((order) => order.order_id)).toEqual([104, 103, 102, 101]);
    expect(rest).toMatchObject({ has_more: false, next_cursor: null });
  });

  it.each([0, 51, 2.5])("refuses a page size of %s in the input schema", async (size) => {
    const result = await list(repA, { page_size: size });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("page_size");
  });
});

describe("page markers", () => {
  /** The marker after the first order of a one-order page. */
  async function markerFrom(client: Client, args: Record<string, unknown> = {}): Promise<string> {
    const first = await page(client, { ...args, page_size: 1 });
    expect(first.next_cursor).toEqual(expect.any(String));
    return first.next_cursor as string;
  }

  it("refuses a marker used with other filters", async () => {
    const cursor = await markerFrom(repA);
    expect(await list(repA, { cursor, customer_id: 1 })).toMatchObject({ isError: true, text: INVALID_MARKER });
  });

  it("refuses a marker with one character changed", async () => {
    const cursor = await markerFrom(repA);
    const changed = `${cursor.slice(0, 5)}${cursor[5] === "A" ? "B" : "A"}${cursor.slice(6)}`;
    expect(await list(repA, { cursor: changed })).toMatchObject({ isError: true, text: INVALID_MARKER });
  });

  it("refuses a marker issued to another company", async () => {
    const cursor = await markerFrom(repB);
    expect(await list(repA, { cursor })).toMatchObject({ isError: true, text: INVALID_MARKER });
  });

  it("refuses a marker the server never made", async () => {
    // {"d":"2026-03-20","o":105}, with a made-up signature.
    const forged = "eyJkIjoiMjAyNi0wMy0yMCIsIm8iOjEwNX0.bm90LWEtc2lnbmF0dXJlLWF0LWFsbA";
    expect(await list(repA, { cursor: forged })).toMatchObject({ isError: true, text: INVALID_MARKER });
  });

  it("refuses a marker over 200 characters in the input schema", async () => {
    const result = await list(repA, { cursor: "a".repeat(201) });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("cursor");
  });
});

describe("when nothing matches", () => {
  it("says so, with the company's first and last order dates", async () => {
    const message = `No orders match these filters. This company's orders run from ${DATES_A.first} to ${DATES_A.last}.`;
    const result = await list(repA, { customer_id: 999 });
    expect(result.isError).toBe(false);
    expect(result.structured).toEqual({
      currency: "PKR",
      sales_threshold: null,
      filters: { ...NO_FILTERS, customer_id: 999 },
      page_size: 20,
      orders: [],
      has_more: false,
      next_cursor: null,
      message,
    });
    expect(result.text).toBe(message);
  });

  it("answers a filter on another company's customer or product exactly as one that exists nowhere", async () => {
    // fixture-b has customers 1, 2 and 9 and products P-2 and P-9. Customer 3 and P-1 are fixture-a's.
    const withoutFilters = (result: ToolCall) => ({ ...result, structured: { ...result.structured, filters: undefined } });
    expect(withoutFilters(await list(repB, { customer_id: 3 }))).toEqual(withoutFilters(await list(repB, { customer_id: 99 })));
    expect(withoutFilters(await list(repB, { product_code: "P-1" }))).toEqual(
      withoutFilters(await list(repB, { product_code: "P-99" })),
    );
  });

  it("says when the company has no orders at all", async () => {
    const empty = await member(uniqueOrgId("no-orders"), "orders_rep_empty");
    const result = await list(empty);
    expect(result.isError).toBe(false);
    expect(result.structured).toMatchObject({ orders: [], has_more: false, next_cursor: null, message: "This company has no orders yet." });
  });
});

describe("refused inputs", () => {
  it("refuses from_date after to_date, before any query", async () => {
    const result = await list(repA, { from_date: "2026-03-01", to_date: "2026-02-01" });
    expect(result).toMatchObject({ isError: true, text: "from_date must not be after to_date" });
  });

  it.each<[string, unknown]>([
    ["from_date", "2026-02-30"],
    ["to_date", "2026-13-01"],
    ["from_date", "2026-1-5"],
    ["to_date", "yesterday"],
    ["customer_id", 0],
    ["customer_id", 2_147_483_648],
    ["customer_id", "1"],
    ["product_code", "P 1"],
    ["product_code", "X".repeat(33)],
    ["sql", "SELECT 1"],
  ])("refuses %s %j in the input schema, naming the field", async (field, value) => {
    const result = await list(repA, { [field]: value });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(field);
  });
});

describe("a company with 1,100 orders (SC-003)", () => {
  it("gives at most 50 orders a page, newest first", async () => {
    const orgId = uniqueOrgId("bulk");
    await loadManyOrders(owner, orgId, 1_100);
    const client = await member(orgId, "orders_rep_bulk");
    const result = await page(client, { page_size: 50 });
    expect(result.orders).toHaveLength(50);
    expect(result.has_more).toBe(true);
    expect(result.orders[0].order_id).toBe(1_100);
  });
});

// Step 07: the large mark (FR-027; research R10). An order is large when the company has a sales
// threshold and the order's total is at or above it, compared exactly, in whole paisa.
describe("the large mark", () => {
  /** A company of three one-line orders, totalling 10000.00, 9999.99 and 10000.01, oldest first. */
  async function thresholdCompany(threshold: string | null): Promise<Client> {
    const orgId = uniqueOrgId("large");
    await owner.query("BEGIN");
    try {
      await owner.query("INSERT INTO public.categories (org_id, category_code, name) VALUES ($1, 'C-1', 'Bulk goods')", [orgId]);
      await owner.query(
        "INSERT INTO public.products (org_id, product_code, name, category_code, list_price) VALUES ($1, 'P-1', 'Rice sack', 'C-1', 1.00)",
        [orgId],
      );
      await owner.query(
        "INSERT INTO public.customers (org_id, customer_id, name, email, city) VALUES ($1, 1, 'Large Buyer', 'large@example.com', 'Karachi')",
        [orgId],
      );
      await owner.query(
        `INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_at)
         VALUES ($1, 1, date '2026-05-01', 1, NULL), ($1, 2, date '2026-05-02', 1, NULL), ($1, 3, date '2026-05-03', 1, NULL)`,
        [orgId],
      );
      await owner.query(
        `INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
         VALUES ($1, 1, 'P-1', 1, 10000.00), ($1, 2, 'P-1', 1, 9999.99), ($1, 3, 'P-1', 1, 10000.01)`,
        [orgId],
      );
      // Written before the company's first call, so no cached copy can hide it.
      if (threshold !== null) {
        await owner.query(
          "INSERT INTO public.company_settings (org_id, sales_threshold, updated_by) VALUES ($1, $2::numeric, 'test_owner')",
          [orgId, threshold],
        );
      }
      await owner.query("COMMIT");
    } catch (error) {
      await owner.query("ROLLBACK");
      throw error;
    }
    return member(orgId, uniqueOrgId("large_rep"));
  }

  it("marks exactly the orders at or above a threshold of 10000.00", async () => {
    const client = await thresholdCompany("10000.00");
    const result = await page(client);
    expect(result.sales_threshold).toBe("10000.00");
    expect(result.orders.map((order) => [order.order_id, order.total, order.large])).toEqual([
      [3, "10000.01", true],
      [2, "9999.99", false],
      [1, "10000.00", true],
    ]);
    const { text } = await list(client);
    expect(text.split("\n").slice(1, 4)).toEqual([
      '#3 on 2026-05-03, "Large Buyer", "Karachi", 1 line, 10,000.01 (large)',
      '#2 on 2026-05-02, "Large Buyer", "Karachi", 1 line, 9,999.99',
      '#1 on 2026-05-01, "Large Buyer", "Karachi", 1 line, 10,000.00 (large)',
    ]);
  });

  it("marks no order when the company has no threshold", async () => {
    const client = await thresholdCompany(null);
    const result = await page(client);
    expect(result.sales_threshold).toBeNull();
    expect(result.orders.map((order) => order.large)).toEqual([false, false, false]);
    expect((await list(client)).text).not.toContain("(large)");
  });
});

describe("the orders table screen (step 09)", () => {
  // FR-004, FR-014: list_orders links the orders table, and its description says first what appears.
  // Its text and structured result stay as in step 08: the tests above are step 08's, unchanged.
  it("links list_orders to the orders table, and says so first in its description", async () => {
    const { tools } = await repA.listTools();
    const listed = tools.find((tool) => tool.name === "list_orders");
    // The standard key, and the older flat key, which registerAppTool also sets for hosts that read it.
    expect(listed?._meta).toMatchObject({
      ui: { resourceUri: SCREENS["orders-table"].uri },
      "ui/resourceUri": SCREENS["orders-table"].uri,
    });
    expect(listed?.description).toMatch(/^Shows the orders in a table, newest first/);
  });
});
