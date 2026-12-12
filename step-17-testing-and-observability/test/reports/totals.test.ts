import { describe, expect, it } from "vitest";
import { MAX_PAGES, PAGE_SIZE } from "../../src/reports/names";
import { type PageResult, type Sum, mergePages, money, nextPage, summarize } from "../../src/reports/totals";

// Merging the pages' sums into the report, and the short summary (specs/step-13-cloudflare-workflows/
// research.md R5, R6; contracts/mcp-tools.md; step 14: a period of whole months, research R8). Pure:
// no database, no Workflow.

/** Step 13's year as a period. */
const YEAR_2026 = { start: "2026-01", end: "2026-12" };

const sum = (kind: Sum["kind"], key: string, label: string, orders: number, units: number, cents: number): Sum => ({
  kind,
  key,
  label,
  orders,
  units,
  cents,
});

const page1: PageResult = {
  lastOrderId: 500,
  orders: 3,
  sums: [
    sum("month", "2026-01", "2026-01", 2, 5, 150000),
    sum("month", "2026-03", "2026-03", 1, 1, 20050),
    sum("product", "P-1", "Green Tea", 2, 4, 100000),
    sum("product", "P-2", "Basmati Rice", 1, 2, 70050),
    sum("customer", "1", "Ali Traders", 2, 3, 120000),
    sum("customer", "2", "Noor Store", 1, 3, 50050),
  ],
};
const page2: PageResult = {
  lastOrderId: 812,
  orders: 2,
  sums: [
    sum("month", "2026-03", "2026-03", 2, 6, 60000),
    sum("product", "P-1", "Green Tea", 1, 2, 50000),
    sum("product", "P-3", "Cooking Oil", 1, 4, 10000),
    sum("customer", "2", "Noor Store", 1, 2, 50000),
    sum("customer", "10", "Zain Mart", 1, 4, 10000),
  ],
};

describe("mergePages", () => {
  const report = mergePages(YEAR_2026, [page1, page2]);

  it("adds up the period: orders from the pages, units and revenue from the months", () => {
    expect(report).toMatchObject({ period: YEAR_2026, orders: 5, units: 12, cents: 230050 });
  });

  it("gives all 12 months, in order, with zeros for a month without orders, and their names", () => {
    expect(report.months).toHaveLength(12);
    expect(report.months.map((m) => m.key)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`));
    expect(report.months[0]).toEqual(sum("month", "2026-01", "January 2026", 2, 5, 150000));
    expect(report.months[1]).toEqual(sum("month", "2026-02", "February 2026", 0, 0, 0));
    // March is on both pages: its orders, units and revenue add up.
    expect(report.months[2]).toEqual(sum("month", "2026-03", "March 2026", 3, 7, 80050));
    expect(report.months[11]?.label).toBe("December 2026");
  });

  it("adds a product or customer found on two pages, and sorts by revenue, then by key", () => {
    expect(report.products).toEqual([
      sum("product", "P-1", "Green Tea", 3, 6, 150000),
      sum("product", "P-2", "Basmati Rice", 1, 2, 70050),
      sum("product", "P-3", "Cooking Oil", 1, 4, 10000),
    ]);
    expect(report.customers).toEqual([
      sum("customer", "1", "Ali Traders", 2, 3, 120000),
      sum("customer", "2", "Noor Store", 2, 5, 100050),
      sum("customer", "10", "Zain Mart", 1, 4, 10000),
    ]);
  });

  it("breaks a revenue tie by key, customer numbers as numbers", () => {
    const tied = mergePages(YEAR_2026, [
      {
        lastOrderId: 3,
        orders: 3,
        sums: [sum("customer", "10", "Ten", 1, 1, 500), sum("customer", "9", "Nine", 1, 1, 500), sum("customer", "2", "Two", 1, 1, 500)],
      },
    ]);
    expect(tied.customers.map((c) => c.key)).toEqual(["2", "9", "10"]);
  });

  it("gives zeros for a period without orders", () => {
    const empty = mergePages({ start: "2025-01", end: "2025-12" }, []);
    expect(empty).toMatchObject({ period: { start: "2025-01", end: "2025-12" }, orders: 0, units: 0, cents: 0, products: [], customers: [] });
    expect(empty.months.every((m) => m.orders === 0 && m.units === 0 && m.cents === 0)).toBe(true);
  });

  // Step 14: any period of whole months (specs/step-14-tasks/research.md R8).
  it("gives one line per month of a period across a year boundary, in order", () => {
    const report = mergePages({ start: "2025-11", end: "2026-02" }, [
      { lastOrderId: 9, orders: 2, sums: [sum("month", "2025-12", "2025-12", 1, 2, 1000), sum("month", "2026-02", "2026-02", 1, 3, 2000)] },
    ]);
    expect(report.months.map((m) => [m.key, m.label, m.orders])).toEqual([
      ["2025-11", "November 2025", 0],
      ["2025-12", "December 2025", 1],
      ["2026-01", "January 2026", 0],
      ["2026-02", "February 2026", 1],
    ]);
    expect(report).toMatchObject({ orders: 2, units: 5, cents: 3000 });
  });

  it("gives one month, and 24 months", () => {
    expect(mergePages({ start: "2026-04", end: "2026-04" }, []).months.map((m) => m.key)).toEqual(["2026-04"]);
    const long = mergePages({ start: "2025-01", end: "2026-12" }, []);
    expect(long.months).toHaveLength(24);
    expect([long.months[0]?.key, long.months[23]?.key]).toEqual(["2025-01", "2026-12"]);
  });

  it("treats a month outside the period as a bug", () => {
    expect(() => mergePages(YEAR_2026, [{ lastOrderId: 1, orders: 1, sums: [sum("month", "2025-12", "2025-12", 1, 1, 100)] }])).toThrow(
      /outside the period/,
    );
  });
});

describe("money", () => {
  it.each([
    [0, "0.00"],
    [5, "0.05"],
    [123450, "1234.50"],
    [100000000001, "1000000000.01"],
  ])("writes %d cents as %s", (cents, text) => {
    expect(money(cents)).toBe(text);
  });
});

describe("summarize: what get_report_status shows (SC-007)", () => {
  it("gives the totals, the 12 months and the top 5 products and customers", () => {
    const products = Array.from({ length: 8 }, (_, i) => sum("product", `P-${i + 1}`, `Product ${i + 1}`, 1, 1, (8 - i) * 100));
    const customers = Array.from({ length: 7 }, (_, i) => sum("customer", String(i + 1), `Customer ${i + 1}`, 1, 1, (7 - i) * 100));
    const report = { ...mergePages(YEAR_2026, [page1]), products, customers };
    const summary = summarize(report);
    expect(summary).toMatchObject({ orders: 3, units: 6, revenue: "1700.50" });
    expect(summary.months).toHaveLength(12);
    expect(summary.months[0]).toEqual({ month: "2026-01", orders: 2, units: 5, revenue: "1500.00" });
    expect(summary.top_products).toHaveLength(5);
    expect(summary.top_products[0]).toEqual({ product_code: "P-1", name: "Product 1", units: 1, revenue: "8.00" });
    expect(summary.top_customers).toHaveLength(5);
    expect(summary.top_customers[0]).toEqual({ customer_id: 1, name: "Customer 1", orders: 1, revenue: "7.00" });
  });
});

describe("nextPage: when the loop stops (research R5)", () => {
  it("goes on after a full page, and stops after a short one", () => {
    expect(nextPage(1, PAGE_SIZE)).toBe("next");
    expect(nextPage(1, PAGE_SIZE - 1)).toBe("done");
    expect(nextPage(3, 0)).toBe("done");
  });

  it("allows exactly MAX_PAGES full pages, and refuses any order past them (review round)", () => {
    expect(nextPage(MAX_PAGES - 1, PAGE_SIZE)).toBe("next");
    expect(nextPage(MAX_PAGES, 10)).toBe("done");
    // Exactly MAX_PAGES full pages (100,000 orders): one more page is read, and an empty one ends it.
    expect(nextPage(MAX_PAGES, PAGE_SIZE)).toBe("next");
    expect(nextPage(MAX_PAGES + 1, 0)).toBe("done");
    // Any order on that page means the year has more than MAX_PAGES * PAGE_SIZE orders.
    expect(nextPage(MAX_PAGES + 1, 1)).toBe("too_many");
    expect(nextPage(MAX_PAGES + 1, PAGE_SIZE)).toBe("too_many");
  });
});
