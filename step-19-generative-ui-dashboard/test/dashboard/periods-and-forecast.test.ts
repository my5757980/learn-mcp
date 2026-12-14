import { describe, expect, it } from "vitest";
import { amountOf, centsOf, forecast } from "../../src/dashboard/forecast";
import { addMonths, currentMonth, monthCount, monthsOf, periodLabel, presetRange, previousRange } from "../../src/dashboard/periods";

// The dashboard's periods and forecast (specs/step-19-generative-ui-dashboard/plan.md, decisions 3 and
// 4): pure functions, with the current month passed in, so no test depends on today's date.

describe("the dashboard's periods", () => {
  it("works out each preset from the current month, in calendar quarters", () => {
    const december = "2026-12";
    expect(presetRange("this_month", december)).toEqual({ from_month: "2026-12", to_month: "2026-12" });
    expect(presetRange("last_month", december)).toEqual({ from_month: "2026-11", to_month: "2026-11" });
    expect(presetRange("this_quarter", december)).toEqual({ from_month: "2026-10", to_month: "2026-12" });
    expect(presetRange("last_quarter", december)).toEqual({ from_month: "2026-07", to_month: "2026-09" });
    expect(presetRange("year_to_date", december)).toEqual({ from_month: "2026-01", to_month: "2026-12" });
    expect(presetRange("last_12_months", december)).toEqual({ from_month: "2025-12", to_month: "2026-11" });
    expect(presetRange("all_time", december)).toBeNull();
  });

  it("crosses the year back in January", () => {
    expect(presetRange("last_month", "2027-01")).toEqual({ from_month: "2026-12", to_month: "2026-12" });
    expect(presetRange("last_quarter", "2027-02")).toEqual({ from_month: "2026-10", to_month: "2026-12" });
    expect(presetRange("this_quarter", "2027-02")).toEqual({ from_month: "2027-01", to_month: "2027-02" });
  });

  it("compares a period with as many months just before it", () => {
    expect(previousRange({ from_month: "2026-07", to_month: "2026-09" })).toEqual({ from_month: "2026-04", to_month: "2026-06" });
    expect(previousRange({ from_month: "2026-01", to_month: "2026-01" })).toEqual({ from_month: "2025-12", to_month: "2025-12" });
  });

  it("counts, lists and moves months", () => {
    expect(monthCount({ from_month: "2025-12", to_month: "2026-11" })).toBe(12);
    expect(monthsOf({ from_month: "2025-11", to_month: "2026-02" })).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(addMonths("2026-01", -13)).toBe("2024-12");
    expect(currentMonth(new Date("2026-12-14T23:30:00Z"))).toBe("2026-12");
  });

  it("names a period in words", () => {
    expect(periodLabel({ from_month: "2026-07", to_month: "2026-09" }, "last_quarter")).toBe("2026-07 to 2026-09 (last quarter)");
    expect(periodLabel({ from_month: "2026-11", to_month: "2026-11" }, null)).toBe("2026-11");
  });
});

describe("the dashboard's forecast", () => {
  const months = (...amounts: string[]) => amounts.map((amount, index) => ({ month: addMonths("2026-01", index), cents: centsOf(amount) }));

  it("fits a straight line by least squares and carries it on", () => {
    // fixture-a's months: 5,800.00, 3,600.00 and 4,400.00. The line falls 700.00 a month from 5,300.00.
    const fitted = forecast(months("5800.00", "3600.00", "4400.00"), 3);
    expect(fitted?.slopeCents).toBe(-70_000);
    expect(fitted?.projected).toEqual([
      { month: "2026-04", cents: 320_000 },
      { month: "2026-05", cents: 250_000 },
      { month: "2026-06", cents: 180_000 },
    ]);
  });

  it("never forecasts a month below zero", () => {
    const fitted = forecast(months("3000.00", "2000.00", "1000.00"), 4);
    expect(fitted?.projected.map((month) => month.cents)).toEqual([0, 0, 0, 0]);
  });

  it("gives a flat line for flat sales, and nothing with fewer than three months", () => {
    expect(forecast(months("100.00", "100.00", "100.00"), 1)?.projected).toEqual([{ month: "2026-04", cents: 10_000 }]);
    expect(forecast(months("100.00", "200.00"), 3)).toBeNull();
  });

  it("writes cents as amounts and back, without floating-point drift", () => {
    expect(centsOf("13800.00")).toBe(1_380_000);
    expect(centsOf("0.10")).toBe(10);
    expect(amountOf(1_380_005)).toBe("13800.05");
    expect(amountOf(-70_000)).toBe("-700.00");
    expect(() => centsOf("12,00")).toThrow();
  });
});
