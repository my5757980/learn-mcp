import { describe, expect, it } from "vitest";
import { hasParts, periodOf, scoreDashboardCalls } from "../../evals/dashboard-score";

// The dashboard set's scorer (evals/dashboard-score.ts; plan.md, decision 7): a call is scored as the
// tool-choice set scores it, plus the parts the prompt needs and the months its period means. The date
// is fixed, so presets come to the same months on every run.

const NOW = new Date("2026-12-14T10:00:00Z");
const LAST_QUARTER = { tool: "show_sales_dashboard", arguments: { period: "last_quarter" }, parts: ["kpis"] };

describe("periodOf", () => {
  it("works a preset out from the date, as the tool does", () => {
    expect(periodOf({ period: "this_month" }, NOW)).toBe("2026-12 to 2026-12");
    expect(periodOf({ period: "last_month" }, NOW)).toBe("2026-11 to 2026-11");
    expect(periodOf({ period: "this_quarter" }, NOW)).toBe("2026-10 to 2026-12");
    expect(periodOf({ period: "last_quarter" }, NOW)).toBe("2026-07 to 2026-09");
    expect(periodOf({ period: "year_to_date" }, NOW)).toBe("2026-01 to 2026-12");
    expect(periodOf({ period: "last_12_months" }, NOW)).toBe("2025-12 to 2026-11");
    expect(periodOf({ period: "all_time" }, NOW)).toBe("all_time");
  });

  it("gives months as they are, and no period at all as the tool's default", () => {
    expect(periodOf({ from_month: "2026-07", to_month: "2026-09" }, NOW)).toBe("2026-07 to 2026-09");
    expect(periodOf({ parts: ["kpis"] }, NOW)).toBe("2025-12 to 2026-11");
  });

  it("gives null for a period the tool would refuse", () => {
    expect(periodOf({ period: "last_quarter", from_month: "2026-07", to_month: "2026-09" }, NOW)).toBeNull();
    expect(periodOf({ from_month: "2026-07" }, NOW)).toBeNull();
    expect(periodOf({ period: "next_year" }, NOW)).toBeNull();
  });
});

describe("hasParts", () => {
  it("needs every part, in any order, with more free", () => {
    expect(hasParts(["kpis", "top_products"], ["top_products", "forecast", "kpis"])).toBe(true);
    expect(hasParts(["kpis", "top_products"], ["kpis"])).toBe(false);
    expect(hasParts(["kpis"], undefined)).toBe(false);
  });
});

describe("scoreDashboardCalls", () => {
  it("passes the needed parts with the preset, or with the preset's months", () => {
    const pass = { chosen: "show_sales_dashboard", toolMatches: true, argumentsMatch: true, wrong: [], pass: true };
    const byPreset = { parts: ["kpis", "sales_by_month"], period: "last_quarter" };
    const byMonths = { parts: ["kpis"], from_month: "2026-07", to_month: "2026-09" };
    expect(scoreDashboardCalls(LAST_QUARTER, [{ name: "show_sales_dashboard", input: byPreset }], NOW)).toEqual(pass);
    expect(scoreDashboardCalls(LAST_QUARTER, [{ name: "show_sales_dashboard", input: byMonths }], NOW)).toEqual(pass);
  });

  it("fails another period or a missing part, and names which", () => {
    const otherPeriod = scoreDashboardCalls(LAST_QUARTER, [{ name: "show_sales_dashboard", input: { parts: ["kpis"], period: "this_quarter" } }], NOW);
    expect(otherPeriod).toMatchObject({ toolMatches: true, argumentsMatch: false, wrong: ["period"], pass: false });
    const missingPart = scoreDashboardCalls(LAST_QUARTER, [{ name: "show_sales_dashboard", input: { parts: ["sales_by_month"], period: "last_quarter" } }], NOW);
    expect(missingPart).toMatchObject({ wrong: ["parts"], pass: false });
  });

  it("fails another tool, or no call, with every stated check wrong", () => {
    expect(scoreDashboardCalls(LAST_QUARTER, [{ name: "get_sales_summary", input: { group_by: "month" } }], NOW)).toEqual({
      chosen: "get_sales_summary",
      toolMatches: false,
      argumentsMatch: false,
      wrong: ["period", "parts"],
      pass: false,
    });
    expect(scoreDashboardCalls(LAST_QUARTER, [], NOW)).toMatchObject({ chosen: null, wrong: ["period", "parts"], pass: false });
  });

  it("scores the first call of the expected tool, as the tool-choice set does", () => {
    const calls = [
      { name: "get_sales_summary", input: { group_by: "month" } },
      { name: "show_sales_dashboard", input: { parts: ["kpis"], period: "last_quarter" } },
    ];
    expect(scoreDashboardCalls(LAST_QUARTER, calls, NOW)).toMatchObject({ chosen: "show_sales_dashboard", pass: true });
  });

  it("counts the default period, and checks other stated arguments by value", () => {
    const board = { tool: "show_sales_dashboard", arguments: { period: "last_12_months" }, parts: ["kpis"] };
    expect(scoreDashboardCalls(board, [{ name: "show_sales_dashboard", input: { parts: ["kpis"] } }], NOW).pass).toBe(true);
    const sixMonths = { tool: "show_sales_dashboard", arguments: { months_ahead: 6 }, parts: ["forecast"] };
    expect(scoreDashboardCalls(sixMonths, [{ name: "show_sales_dashboard", input: { parts: ["forecast"], months_ahead: 6 } }], NOW).pass).toBe(true);
    expect(scoreDashboardCalls(sixMonths, [{ name: "show_sales_dashboard", input: { parts: ["forecast"] } }], NOW)).toMatchObject({
      wrong: ["months_ahead"],
      pass: false,
    });
  });

  it("scores a fixed-screen prompt as the tool-choice set does", () => {
    const orders = { tool: "list_orders", arguments: { customer_id: 7, from_date: "2026-10-01", to_date: "2026-10-31" } };
    const input = { customer_id: 7, from_date: "2026-10-01", to_date: "2026-10-31", page_size: 20 };
    expect(scoreDashboardCalls(orders, [{ name: "list_orders", input }], NOW).pass).toBe(true);
    expect(scoreDashboardCalls(orders, [{ name: "show_sales_dashboard", input: { parts: ["recent_orders"] } }], NOW)).toMatchObject({
      toolMatches: false,
      pass: false,
    });
  });
});
