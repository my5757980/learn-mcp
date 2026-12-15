// The dashboard's periods (specs/step-19-generative-ui-dashboard/plan.md, decision 3). A preset is
// worked out from the current month, which the caller passes in, so a test can fix the date. Months
// are YYYY-MM text, as everywhere in the sales tools (src/sales/periods.ts).

export const PERIOD_PRESETS = [
  "this_month",
  "last_month",
  "this_quarter",
  "last_quarter",
  "year_to_date",
  "last_12_months",
  "all_time",
] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

/** The period when the model gives none: the last 12 full months. */
export const DEFAULT_PRESET: PeriodPreset = "last_12_months";

/** The most months a dashboard covers, so a chart never has more than 24 bars (spec FR-008). */
export const MAX_MONTHS = 24;

/** A range of months, both ends included. */
export interface MonthRange {
  from_month: string;
  to_month: string;
}

/** Each preset in words, for the period's label. */
const PRESET_WORDS: Record<PeriodPreset, string> = {
  this_month: "this month so far",
  last_month: "last month",
  this_quarter: "this quarter so far",
  last_quarter: "last quarter",
  year_to_date: "this year so far",
  last_12_months: "the last 12 full months",
  all_time: "all time",
};

/** A month as a count of months, so ranges can be added and compared. */
function monthIndex(month: string): number {
  const [year, number] = month.split("-").map(Number);
  return year * 12 + (number - 1);
}

/** The month for a count of months. */
function monthOfIndex(index: number): string {
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** A month moved by `count` months, back when `count` is negative. */
export function addMonths(month: string, count: number): string {
  return monthOfIndex(monthIndex(month) + count);
}

/** How many months a range covers, both ends included. */
export function monthCount(range: MonthRange): number {
  return monthIndex(range.to_month) - monthIndex(range.from_month) + 1;
}

/** Every month of a range, in calendar order. */
export function monthsOf(range: MonthRange): string[] {
  return Array.from({ length: Math.max(0, monthCount(range)) }, (_, offset) => addMonths(range.from_month, offset));
}

/** The current month in UTC. */
export function currentMonth(now: Date): string {
  return now.toISOString().slice(0, 7);
}

/** The first month of a month's calendar quarter. */
function quarterStart(month: string): string {
  const number = Number(month.slice(5, 7));
  return `${month.slice(0, 4)}-${String(number - ((number - 1) % 3)).padStart(2, "0")}`;
}

/**
 * A preset's months, from the current month. "So far" presets end with the current month, which isn't
 * over yet. all_time has no fixed months: it is the company's own first to last order month, so it
 * gives null and the caller reads the company's dates.
 */
export function presetRange(preset: PeriodPreset, current: string): MonthRange | null {
  switch (preset) {
    case "this_month":
      return { from_month: current, to_month: current };
    case "last_month": {
      const last = addMonths(current, -1);
      return { from_month: last, to_month: last };
    }
    case "this_quarter":
      return { from_month: quarterStart(current), to_month: current };
    case "last_quarter": {
      const start = addMonths(quarterStart(current), -3);
      return { from_month: start, to_month: addMonths(start, 2) };
    }
    case "year_to_date":
      return { from_month: `${current.slice(0, 4)}-01`, to_month: current };
    case "last_12_months":
      return { from_month: addMonths(current, -12), to_month: addMonths(current, -1) };
    case "all_time":
      return null;
  }
}

/** The months just before a range, as many as it has: what the key figures compare with. */
export function previousRange(range: MonthRange): MonthRange {
  const length = monthCount(range);
  return { from_month: addMonths(range.from_month, -length), to_month: addMonths(range.from_month, -1) };
}

/** The period in words: "2026-07 to 2026-09 (last quarter)", or one month alone. */
export function periodLabel(range: MonthRange, preset: PeriodPreset | null): string {
  const months = range.from_month === range.to_month ? range.from_month : `${range.from_month} to ${range.to_month}`;
  return preset === null ? months : `${months} (${PRESET_WORDS[preset]})`;
}
