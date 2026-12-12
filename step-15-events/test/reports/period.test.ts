// A report's period (specs/step-14-tasks/research.md R8; FR-005, FR-013), with a fixed "now".
import { describe, expect, it } from "vitest";
import {
  calendarYear,
  choosePeriod,
  currentMonth,
  firstDay,
  isLong,
  isWellFormed,
  monthCount,
  monthName,
  monthsOf,
  periodLabel,
  periodText,
  yearPeriod,
} from "../../src/reports/period";

/** 10 December 2026, late in the day in UTC. */
const NOW = new Date("2026-12-10T23:30:00Z");

describe("the current month", () => {
  it("is the UTC month, even where the local date is already the next month", () => {
    expect(currentMonth(NOW)).toBe("2026-12");
    expect(currentMonth(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12");
    expect(currentMonth(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01");
  });
});

describe("choosing a period", () => {
  it("defaults to January of the current UTC year through the current UTC month", () => {
    expect(choosePeriod(undefined, undefined, NOW)).toEqual({ ok: true, period: { start: "2026-01", end: "2026-12" } });
    expect(choosePeriod(undefined, undefined, new Date("2027-03-05T00:00:00Z"))).toEqual({
      ok: true,
      period: { start: "2027-01", end: "2027-03" },
    });
  });

  it("fills in whichever month is missing", () => {
    expect(choosePeriod("2026-06", undefined, NOW)).toEqual({ ok: true, period: { start: "2026-06", end: "2026-12" } });
    expect(choosePeriod(undefined, "2026-03", NOW)).toEqual({ ok: true, period: { start: "2026-01", end: "2026-03" } });
  });

  it("allows one month, 24 months, and periods across a year boundary", () => {
    expect(choosePeriod("2026-05", "2026-05", NOW)).toEqual({ ok: true, period: { start: "2026-05", end: "2026-05" } });
    expect(choosePeriod("2025-01", "2026-12", NOW)).toEqual({ ok: true, period: { start: "2025-01", end: "2026-12" } });
    expect(choosePeriod("2000-01", "2001-06", NOW)).toEqual({ ok: true, period: { start: "2000-01", end: "2001-06" } });
  });

  const START_RULE = "start_month must be a month (YYYY-MM) from 2000-01 to 2026-12, no later than end_month, and the period at most 24 months.";
  const END_RULE = "end_month must be from 2000-01 to 2026-12, not before start_month, and the period at most 24 months.";

  it.each([
    ["a start before 2000-01", "1999-12", "2000-06", START_RULE],
    ["a start after the current month", "2027-01", "2027-02", START_RULE],
    ["a start that isn't YYYY-MM", "2026-13", "2026-12", START_RULE],
    ["a start with a day", "2026-01-01", "2026-12", START_RULE],
    ["an end after the current month", "2026-06", "2027-01", END_RULE],
    ["an end before 2000-01", "2000-01", "1999-12", END_RULE],
    ["an end that isn't YYYY-MM", "2026-01", "26-12", END_RULE],
    ["an end before the start", "2026-06", "2026-05", `end_month 2026-05 is before start_month 2026-06: ${END_RULE}`],
    ["25 months", "2024-12", "2026-12", `2024-12 to 2026-12 is 25 months: ${END_RULE}`],
    ["a default end that makes it too long", "2024-01", undefined, `2024-01 to 2026-12 is 36 months: ${END_RULE}`],
    ["a default start after the given end", undefined, "2025-06", `end_month 2025-06 is before start_month 2026-01: ${END_RULE}`],
  ])("refuses %s, naming the allowed periods", (_name, start, end, message) => {
    expect(choosePeriod(start, end, NOW)).toEqual({ ok: false, message });
  });

  it("never repeats a month that isn't YYYY-MM", () => {
    const chosen = choosePeriod("<b>2026</b>", undefined, NOW);
    expect(chosen.ok).toBe(false);
    if (!chosen.ok) expect(chosen.message).not.toContain("<b>");
  });
});

describe("a period's months", () => {
  it("lists every month in order, across a year boundary", () => {
    expect(monthsOf({ start: "2025-11", end: "2026-02" })).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(monthsOf({ start: "2026-03", end: "2026-03" })).toEqual(["2026-03"]);
    expect(monthsOf({ start: "2025-01", end: "2026-12" })).toHaveLength(24);
  });

  it("counts them", () => {
    expect(monthCount({ start: "2026-01", end: "2026-12" })).toBe(12);
    expect(monthCount({ start: "2025-07", end: "2026-12" })).toBe(18);
    expect(monthCount({ start: "2026-04", end: "2026-04" })).toBe(1);
  });

  it("is long only above 12 months", () => {
    expect(isLong({ start: "2026-01", end: "2026-12" })).toBe(false);
    expect(isLong({ start: "2025-12", end: "2026-12" })).toBe(true);
    expect(isLong({ start: "2025-01", end: "2026-12" })).toBe(true);
  });

  it("names months in full and gives each month's first day", () => {
    expect(monthName("2026-03")).toBe("March 2026");
    expect(monthName("2025-12")).toBe("December 2025");
    expect(firstDay("2026-03")).toBe("2026-03-01");
  });
});

describe("calendar years", () => {
  it("gives January to December for a year", () => {
    expect(yearPeriod(2026)).toEqual({ start: "2026-01", end: "2026-12" });
  });

  it("knows a period that is a calendar year, and one that isn't", () => {
    expect(calendarYear({ start: "2026-01", end: "2026-12" })).toBe(2026);
    expect(calendarYear({ start: "2025-07", end: "2026-06" })).toBeNull();
    expect(calendarYear({ start: "2026-01", end: "2026-11" })).toBeNull();
  });

  it("says a period as the texts do, a calendar year keeping step 13's words", () => {
    expect(periodText({ start: "2025-07", end: "2026-06" })).toBe("2025-07 to 2026-06");
    expect(periodText({ start: "2026-01", end: "2026-12" })).toBe("2026-01 to 2026-12");
    expect(periodText({ start: "2026-03", end: "2026-03" })).toBe("2026-03");
    expect(periodLabel({ start: "2026-01", end: "2026-12" })).toBe("2026");
    expect(periodLabel({ start: "2025-01", end: "2026-06" })).toBe("2025-01 to 2026-06");
    expect(periodLabel({ start: "2026-03", end: "2026-03" })).toBe("2026-03");
  });
});

describe("a well-formed period, at any time later", () => {
  it("keeps the rules that don't depend on today", () => {
    expect(isWellFormed({ start: "2025-01", end: "2026-12" })).toBe(true);
    expect(isWellFormed({ start: "2031-01", end: "2031-12" })).toBe(true);
    expect(isWellFormed({ start: "1999-12", end: "2000-01" })).toBe(false);
    expect(isWellFormed({ start: "2026-06", end: "2026-05" })).toBe(false);
    expect(isWellFormed({ start: "2024-12", end: "2026-12" })).toBe(false);
    expect(isWellFormed({ start: "2026-1", end: "2026-12" })).toBe(false);
  });
});
