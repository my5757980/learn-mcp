import { describe, expect, it } from "vitest";
import {
  type SalesSummaryView,
  chartLabel,
  leftOutText,
  nextSummaryArguments,
  shortLabel,
  shownMessage,
  toBars,
} from "../../widgets/sales-chart/bars.ts";

// The sales chart's bars (FR-011; contracts/screens-and-ci.md, "Sales chart"): pure functions,
// checked in Node. Amounts stay text: bar lengths are worked out in whole cents, never in floats.

const MONTHS: SalesSummaryView = {
  group_by: "month",
  period: { from_month: "2026-01", to_month: "2026-04" },
  currency: "PKR",
  groups: [
    { month: "2026-01", revenue: "5800.00", orders: 2, units: 7 },
    { month: "2026-02", revenue: "11600.00", orders: 1, units: 4 },
    { month: "2026-03", revenue: "0.00", orders: 0, units: 0 },
    { month: "2026-04", revenue: "2900.00", orders: 2, units: 3 },
  ],
  total: { revenue: "20300.00", orders: 5, units: 14 },
  groups_left_out: 0,
};

const PRODUCTS: SalesSummaryView = {
  group_by: "product",
  period: { from_month: "2026-01", to_month: "2026-03" },
  currency: "PKR",
  groups: [
    { product_code: "P-02", product: "Basmati Rice", category: "Rice", revenue: "8200.00", orders: 2, units: 5 },
    { product_code: "P-01", product: "Green Tea", category: "Tea", revenue: "13800.00", orders: 3, units: 12 },
    { product_code: "P-03", product: "Black Tea", category: "Tea", revenue: "8200.00", orders: 1, units: 2 },
  ],
  total: { revenue: "30200.00", orders: 6, units: 19 },
  groups_left_out: 2,
};

describe("the sales chart's bars", () => {
  it("scales each bar to the biggest revenue", () => {
    expect(toBars(MONTHS).map((bar) => bar.share)).toEqual([0.5, 1, 0, 0.25]);
  });

  it("keeps months in calendar order, even when they arrive out of order", () => {
    const shuffled = { ...MONTHS, groups: [MONTHS.groups[2], MONTHS.groups[0], MONTHS.groups[3], MONTHS.groups[1]] };
    expect(toBars(shuffled).map((bar) => bar.label)).toEqual(["2026-01", "2026-02", "2026-03", "2026-04"]);
  });

  it("puts products and customers biggest first, keeping the server's order for a tie", () => {
    expect(toBars(PRODUCTS).map((bar) => bar.label)).toEqual(["Green Tea (P-01)", "Basmati Rice (P-02)", "Black Tea (P-03)"]);
    const customers: SalesSummaryView = {
      ...PRODUCTS,
      group_by: "customer",
      groups: [
        { customer_id: 2, customer: "Bano Store", city: "Lahore", revenue: "2800.00", orders: 1, units: 3 },
        { customer_id: 1, customer: "Ali Traders", city: "Karachi", revenue: "8200.00", orders: 3, units: 9 },
      ],
    };
    expect(toBars(customers).map((bar) => bar.label)).toEqual(["#1 Ali Traders, Karachi", "#2 Bano Store, Lahore"]);
  });

  it("keys each bar by its month, product code or customer number, so two customers of one name stay apart", () => {
    const twins: SalesSummaryView = {
      ...PRODUCTS,
      group_by: "customer",
      groups: [
        { customer_id: 4, customer: "Ayesha Khan", city: "Karachi", revenue: "900.00", orders: 1, units: 2 },
        { customer_id: 7, customer: "Ayesha Khan", city: "Karachi", revenue: "500.00", orders: 1, units: 1 },
      ],
    };
    expect(toBars(twins).map((bar) => [bar.key, bar.label])).toEqual([
      ["customer:4", "#4 Ayesha Khan, Karachi"],
      ["customer:7", "#7 Ayesha Khan, Karachi"],
    ]);
    expect(toBars(PRODUCTS).map((bar) => bar.key)).toEqual(["product:P-01", "product:P-02", "product:P-03"]);
    expect(toBars(MONTHS).map((bar) => bar.key)).toEqual(["month:2026-01", "month:2026-02", "month:2026-03", "month:2026-04"]);
  });

  it("gives a group with no revenue no bar, and every bar none when nothing sold", () => {
    expect(toBars(MONTHS)[2]).toMatchObject({ label: "2026-03", share: 0 });
    const nothing = { ...MONTHS, groups: MONTHS.groups.map((group) => ({ ...group, revenue: "0.00" })) };
    expect(toBars(nothing).map((bar) => bar.share)).toEqual([0, 0, 0, 0]);
  });

  it("shortens a long label for the chart and keeps the full one", () => {
    const long = "Premium Basmati Rice, Extra Long Grain";
    expect(shortLabel(long)).toBe("Premium Basmati Rice, E…");
    expect(shortLabel(long)).toHaveLength(24);
    expect(shortLabel("Green Tea (P-01)")).toBe("Green Tea (P-01)");
    const bars = toBars({ ...PRODUCTS, groups: [{ ...PRODUCTS.groups[0], product: long }] });
    expect(bars[0]).toMatchObject({ label: `${long} (P-02)`, short: "Premium Basmati Rice, E…" });
  });

  it("asks for another grouping over the same months", () => {
    expect(nextSummaryArguments(MONTHS, "product")).toEqual({ group_by: "product", from_month: "2026-01", to_month: "2026-04" });
    const noPeriod = { ...MONTHS, period: { from_month: null, to_month: null } };
    expect(nextSummaryArguments(noPeriod, "customer")).toEqual({ group_by: "customer" });
  });

  it("keeps the limit the model asked for, so another grouping shows as many groups", () => {
    expect(nextSummaryArguments(MONTHS, "month", 24)).toEqual({ group_by: "month", from_month: "2026-01", to_month: "2026-04", limit: 24 });
    // Only a number from the model's own call; the tool checks its range again.
    expect(nextSummaryArguments(MONTHS, "product", "24")).not.toHaveProperty("limit");
    expect(nextSummaryArguments(MONTHS, "product", undefined)).not.toHaveProperty("limit");
  });

  it("names the biggest group and the total for screen readers", () => {
    expect(chartLabel(MONTHS)).toBe(
      "Revenue by month, 2026-01 to 2026-04. Biggest: 2026-02, PKR 11,600.00. Total: PKR 20,300.00 from 5 orders.",
    );
    expect(chartLabel(PRODUCTS)).toBe(
      "Revenue by product, 2026-01 to 2026-03. Biggest: Green Tea (P-01), PKR 13,800.00. Total: PKR 30,200.00 from 6 orders.",
    );
  });

  it("says how many groups are shown and how many were left out", () => {
    expect(leftOutText(1)).toBe("1 more group not shown");
    expect(leftOutText(2)).toBe("2 more groups not shown");
    expect(shownMessage(MONTHS)).toBe("Sales by month shown: 4 groups.");
    expect(shownMessage(PRODUCTS)).toBe("Sales by product shown: 3 groups, 2 more groups not shown.");
  });
});
