import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO_COMPANY } from "../scripts/sample-data-plan.ts";
import { DATES_A, EXPECTED_A, PERIOD_A } from "./fixtures/sales";
import { call, connectClient } from "./helpers/mcp-client";
import { uniqueOrgId } from "./helpers/pg";
import { seedPerson } from "./helpers/seed";

// answer_business_question (FR-016, FR-020 to FR-023, SC-005), called through a real MCP client by
// a member of fixture-a, whose answers were worked out by hand in test/fixtures/sales.ts.

const QUESTIONS = Object.keys(EXPECTED_A) as (keyof typeof EXPECTED_A)[];
type Rows = Record<string, unknown>[];

let client: Client;
beforeAll(async () => {
  const { token } = await seedPerson({ userId: "rep_a", orgId: "fixture-a", role: "member" });
  client = await connectClient("modern", { token });
});
afterAll(async () => {
  await client.close();
});

const ask = (args: Record<string, unknown>, on: Client = client) => call(on, "answer_business_question", args);

describe("the ten questions", () => {
  it.each(QUESTIONS)("answers %s with the numbers worked out by hand", async (question) => {
    const expected: { rows: Rows; summary?: Record<string, unknown> } = EXPECTED_A[question];
    const result = await ask({ question });
    expect(result.isError).toBe(false);
    expect(result.structured).toMatchObject({ question, currency: "PKR", period: PERIOD_A });
    expect(result.structured?.columns).toEqual(Object.keys(expected.rows[0]));
    expect(result.structured?.rows).toEqual(expected.rows);
    expect(result.structured?.summary).toEqual(expected.summary);
    expect(result.structured?.message).toBeUndefined();
  });

  it.each(QUESTIONS)("states the period of %s in its text, and gives no email address", async (question) => {
    const result = await ask({ question });
    expect(result.text).toContain("2026-01 to 2026-03");
    expect(result.text + JSON.stringify(result.structured)).not.toContain("@");
  });
});

describe("the arguments", () => {
  it("narrows an answer to from_month and to_month, and states that period", async () => {
    const result = await ask({ question: "monthly_revenue", from_month: "2026-02", to_month: "2026-03" });
    expect(result.structured).toMatchObject({
      period: { from_month: "2026-02", to_month: "2026-03" },
      rows: EXPECTED_A.monthly_revenue.rows.slice(1),
      summary: { revenue: "8000.00", orders: 3, units: 9 },
    });
    expect(result.text).toContain("2026-02 to 2026-03");
  });

  it("finds the products unsold in the period, not just the ones never sold", async () => {
    const result = await ask({ question: "unsold_products", from_month: "2026-02", to_month: "2026-02" });
    expect((result.structured?.rows as Rows).map((row) => row.product_code)).toEqual(["P-1", "P-3", "P-4"]);
  });

  it("uses limit, and says when a list is cut short", async () => {
    const result = await ask({ question: "top_products", limit: 2 });
    expect(result.structured?.rows).toEqual(EXPECTED_A.top_products.rows.slice(0, 2));
    expect(result.structured?.message).toMatch(/2 of 3/);
  });

  it("never lists more than 20 rows", async () => {
    const { token } = await seedPerson({ userId: "rep_demo", orgId: DEMO_COMPANY, role: "member" });
    const demo = await connectClient("modern", { token });
    try {
      for (const args of [{ question: "top_products", limit: 20 }, { question: "price_paid_vs_catalog" }]) {
        const result = await ask(args, demo);
        expect(result.structured?.rows).toHaveLength(20);
        expect(result.structured?.message).toMatch(/20 of 25/);
      }
      const months = await ask({ question: "monthly_revenue" }, demo);
      expect(months.structured?.rows).toHaveLength(12);
    } finally {
      await demo.close();
    }
  });
});

describe("the edge cases", () => {
  it("tells a company with no data that it has no sales yet, without an error", async () => {
    const { token } = await seedPerson({ userId: "rep_empty", orgId: uniqueOrgId("empty"), role: "member" });
    const empty = await connectClient("modern", { token });
    try {
      const result = await ask({ question: "best_customers" }, empty);
      expect(result.isError).toBe(false);
      expect(result.structured).toMatchObject({ rows: [], period: { from_month: null, to_month: null } });
      expect(result.structured?.message).toMatch(/no sales data yet/);
    } finally {
      await empty.close();
    }
  });

  it("answers a period outside the data with the company's first and last order dates", async () => {
    const result = await ask({ question: "best_customers", from_month: "2025-01", to_month: "2025-02" });
    expect(result.isError).toBe(false);
    expect(result.structured).toMatchObject({ rows: [], period: { from_month: "2025-01", to_month: "2025-02" } });
    expect(result.structured?.message).toContain(DATES_A.first);
    expect(result.structured?.message).toContain(DATES_A.last);
  });

  it("says when no customer ordered twice, rather than that nothing sold", async () => {
    const result = await ask({ question: "repeat_customers", from_month: "2026-03", to_month: "2026-03" });
    expect(result.structured?.rows).toEqual([]);
    expect(result.structured?.message).toMatch(/two or more orders/);
  });
});

describe("the refusals", () => {
  it.each([
    ["from_month after to_month", { question: "monthly_revenue", from_month: "2026-03", to_month: "2026-01" }, /from_month must not be after to_month/],
    ["an unknown question", { question: "drop_all_tables" }, /question/],
    ["a malformed month", { question: "monthly_revenue", from_month: "2026-13" }, /from_month/],
    ["a limit above 20", { question: "top_products", limit: 21 }, /limit/],
    ["a limit of 0", { question: "top_products", limit: 0 }, /limit/],
    ["a field the tool doesn't have", { question: "top_products", sql: "SELECT 1" }, /sql|Unrecognized/i],
  ])("refuses %s, saying what is allowed", async (_case, args, message) => {
    const result = await ask(args);
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(message);
  });
});
