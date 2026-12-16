import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TOOL_CREDITS, creditsFor, creditsText } from "../../src/billing/credits";
import { dayName, resetsOn } from "../../src/billing/month";
import { PAID_PLAN_IDS, PLAN_IDS, listPlans, planOfPrice, readCompanyPlan } from "../../src/billing/store";
import { PRICE_PREFIX } from "../../src/billing/stripe";
import { costText, creditsLeft, limitReached, priceText, shareText, statusText, usageText } from "../../src/billing/words";
import { parseOrdersCsv } from "../../src/imports/csv";
import { withSharedDatabase } from "../../src/tenancy/router";
import { connectClient } from "../helpers/mcp-client";
import { uniqueOrgId } from "../helpers/pg";

// Step 20: what a call costs, the price list, and the words about both (BILLING.md;
// specs/step-20-billing-and-distribution/spec.md, FR-001 to FR-003).

describe("the cost of a call", () => {
  it("is set for every tool the server lists, and for no other, so no new tool is free by accident", async () => {
    const client = await connectClient("modern");
    try {
      const { tools } = await client.listTools();
      expect(Object.keys(TOOL_CREDITS).sort()).toEqual(tools.map((tool) => tool.name).sort());
    } finally {
      await client.close();
    }
  });

  it("is nothing for the plan itself, for work already paid for, and for managing members", () => {
    for (const tool of ["get_my_plan", "upgrade_plan", "get_report_status", "approve_report", "get_import_status", "list_company_members", "remove_member"]) {
      expect(creditsFor(tool, {}), tool).toBe(0);
    }
  });

  it.each([
    ["one month", { start_month: "2026-06", end_month: "2026-06" }, 2],
    ["six months", { start_month: "2026-01", end_month: "2026-06" }, 12],
    ["a year", { start_month: "2025-07", end_month: "2026-06" }, 24],
    ["two years", { start_month: "2024-07", end_month: "2026-06" }, 48],
    ["a period the tool will refuse", { start_month: "2026-06", end_month: "2026-01" }, 0],
  ])("grows with a report's months: %s", (_name, input, credits) => {
    expect(creditsFor("generate_sales_report", input)).toBe(credits);
  });

  it("is the same for a year's report from either tool", () => {
    expect(creditsFor("start_sales_report", { year: 2025 })).toBe(creditsFor("generate_sales_report", { start_month: "2025-01", end_month: "2025-12" }));
  });

  it.each([
    [1, 1],
    [50, 1],
    [51, 2],
    [1000, 20],
  ])("grows with an import's lines: %i lines", (lines, credits) => {
    const csv = `order_date,customer_id,product_code,quantity\n${"2026-11-02,1,P-2,1\n".repeat(lines)}\n\n`;
    expect(creditsFor("bulk_import_orders", { csv })).toBe(credits);
    // The same file costs the same, however its lines end: the importer reads all three.
    for (const ending of ["\r\n", "\r"]) expect(creditsFor("bulk_import_orders", { csv: csv.replaceAll("\n", ending) }), JSON.stringify(ending)).toBe(credits);
  });

  it("counts every row that an import would add", () => {
    // Lines ended in all three ways, with a blank one, as a file that was edited on two computers has.
    const rows = Array.from({ length: 120 }, (_, row) => `2026-11-02,1,P-2,1${["\n", "\r", "\r\n"][row % 3]}${row === 60 ? "\r" : ""}`);
    const csv = `\uFEFForder_date,customer_id,product_code,quantity\r${rows.join("")}`;
    const parsed = parseOrdersCsv(csv);
    expect(parsed.ok && parsed.rows.length).toBe(120);
    expect(creditsFor("bulk_import_orders", { csv })).toBe(3);
  });

  it("is unknown for a tool nobody priced, whatever its name", () => {
    for (const tool of ["export_everything", "constructor", "toString", "__proto__"]) expect(creditsFor(tool, {}), tool).toBeUndefined();
  });
});

describe("the price list", () => {
  it("has the plans the code names, in its order, with a price found by our own name", async () => {
    const plans = await withSharedDatabase({ orgId: "fixture-a", requestId: "test-plans" }, env, listPlans);
    expect(plans).toEqual([
      { id: "free", rank: 0, name: "Free", monthlyPriceCents: 0, monthlyCredits: 100, priceLookupKey: null },
      { id: "pro", rank: 1, name: "Pro", monthlyPriceCents: 2900, monthlyCredits: 5000, priceLookupKey: "stockroom_pro_monthly" },
      { id: "team", rank: 2, name: "Team", monthlyPriceCents: 9900, monthlyCredits: 25_000, priceLookupKey: "stockroom_team_monthly" },
    ]);
    // Work in progress compares plans by their place in PLAN_IDS (src/billing/run-time-plan.ts).
    expect(plans.map((plan) => plan.id)).toEqual([...PLAN_IDS]);
    expect(plans.filter((plan) => plan.monthlyPriceCents > 0).map((plan) => plan.id)).toEqual([...PAID_PLAN_IDS]);
    for (const plan of plans.slice(1)) {
      expect(plan.priceLookupKey?.startsWith(PRICE_PREFIX)).toBe(true);
      expect(planOfPrice(plan.priceLookupKey)).toBe(plan.id);
    }
  });

  it("puts a company that never paid on the free plan, without a row of its own", async () => {
    const scope = { orgId: uniqueOrgId("never-paid"), requestId: "test-plans" };
    expect(await withSharedDatabase(scope, env, readCompanyPlan)).toMatchObject({
      plan: { id: "free", monthlyCredits: 100 },
      status: "none",
      customerId: null,
      subscriptionId: null,
      endsAt: null,
    });
  });
});

describe("the month", () => {
  it("starts again on the first day of the next one, over a year's end too", () => {
    expect(resetsOn("2026-11")).toBe("2026-12-01");
    expect(resetsOn("2026-12")).toBe("2027-01-01");
    expect(dayName("2027-01-01")).toBe("1 January 2027");
  });
});

describe("the words", () => {
  const december = { period: "2026-12", used: 52, limit: 100 };
  const plansUrl = "https://stockroom.example/plans";

  it("say what is used and left", () => {
    expect(usageText(december)).toBe("52 of 100 credits used in December 2026 (52%), 48 left.");
    expect(usageText({ period: "2026-12", used: 12, limit: 25_000 })).toBe("12 of 25,000 credits used in December 2026 (less than 1%), 24,988 left.");
    // A company that moved to a smaller plan may have used more than its new limit.
    expect(creditsLeft({ used: 480, limit: 100 })).toBe(0);
    expect(shareText(0, 100)).toBe("0%");
    expect(creditsText(1)).toBe("1 credit");
  });

  it("say a price", () => {
    expect(priceText({ monthlyPriceCents: 0 })).toBe("Free");
    expect(priceText({ monthlyPriceCents: 2900 })).toBe("$29 a month");
    expect(priceText({ monthlyPriceCents: 2950 })).toBe("$29.50 a month");
  });

  it("say what a call needed at the limit, when the credits start again, and where to upgrade", () => {
    expect(limitReached("start_sales_report", 24, { ...december, used: 90 }, "Free", plansUrl)).toBe(
      "Monthly limit reached: start_sales_report needs 24 credits, and your company has 10 left of its 100 credits for " +
        "December 2026 on the Free plan. Nothing was done. A smaller request may still fit. The credits start again on " +
        `1 January 2027 (UTC). To go on now, an admin of the company can upgrade, outside this chat: ${plansUrl}`,
    );
  });

  it("name no plan and give no link where this server may not show them, and keep the rest", () => {
    expect(limitReached("list_orders", 1, { ...december, used: 100 }, "Free", null)).toBe(
      "Monthly limit reached: list_orders needs 1 credit, and your company has 0 left of its 100 credits for December 2026. " +
        "Nothing was done. The credits start again on 1 January 2027 (UTC).",
    );
  });

  it("say what a costly call will use before it runs", () => {
    expect(costText(24, { ...december, used: 76 })).toBe("It uses 24 of your company's 100 credits for December 2026 (24%) and leaves 24.");
  });

  it("say what a person should know about the subscription", () => {
    const pro = { id: "pro", rank: 1, name: "Pro", monthlyPriceCents: 2900, monthlyCredits: 5000, priceLookupKey: null } as const;
    expect(statusText({ plan: pro, status: "active", endsAt: null })).toBeNull();
    expect(statusText({ plan: pro, status: "active", endsAt: new Date("2027-01-14T10:00:00Z") })).toContain("ends on 14 January 2027");
    expect(statusText({ plan: pro, status: "past_due", endsAt: null })).toContain("The company keeps the Pro plan while Stripe tries the card again.");
  });
});
