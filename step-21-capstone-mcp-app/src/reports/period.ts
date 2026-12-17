// A report's period: whole months, from a start month to an end month (specs/step-14-tasks/
// research.md R8). Pure: no database, and no clock but the "now" passed in, so the rules are tested
// with a fixed date.

/** A month as YYYY-MM, such as 2026-03. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
/** The first month a report may cover. */
export const EARLIEST_MONTH = "2000-01";
/** The most months one report covers. */
export const MAX_MONTHS = 24;
/** A report of more than this many months asks its starter first (research R9). */
export const ASK_ABOVE_MONTHS = 12;

/** A report's period: its first and last months, both YYYY-MM. */
export interface Period {
  start: string;
  end: string;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** A month counted from year 0, so months can be compared, counted and walked across years. */
function monthNumber(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

/** The month a count from year 0 names. */
function monthFrom(count: number): string {
  return `${String(Math.floor(count / 12)).padStart(4, "0")}-${String((count % 12) + 1).padStart(2, "0")}`;
}

/** The current month in UTC, such as 2026-12. */
export function currentMonth(now = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** How many months a period covers: 2026-01 to 2026-12 is 12. */
export function monthCount(period: Period): number {
  return monthNumber(period.end) - monthNumber(period.start) + 1;
}

/** Every month of a period, in order, across a year boundary. */
export function monthsOf(period: Period): string[] {
  const months: string[] = [];
  for (let count = monthNumber(period.start); count <= monthNumber(period.end); count++) months.push(monthFrom(count));
  return months;
}

/** A month in full: 2026-03 is "March 2026". */
export function monthName(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** More than 12 months: the report asks its starter before it reads any order (FR-013). */
export function isLong(period: Period): boolean {
  return monthCount(period) > ASK_ABOVE_MONTHS;
}

/** A calendar year as a period: January to December, as start_sales_report starts it. */
export function yearPeriod(year: number): Period {
  return { start: `${year}-01`, end: `${year}-12` };
}

/** The calendar year a period is, or null for any other run of months. */
export function calendarYear(period: Period): number | null {
  const year = period.start.slice(0, 4);
  return period.start === `${year}-01` && period.end === `${year}-12` ? Number(year) : null;
}

/** A period as the texts give it: "2025-07 to 2026-06", or "2026-03" for one month. */
export function periodText(period: Period): string {
  return period.start === period.end ? period.start : `${period.start} to ${period.end}`;
}

/** The same, except that a calendar year keeps step 13's words: "2026". */
export function periodLabel(period: Period): string {
  const year = calendarYear(period);
  return year === null ? periodText(period) : String(year);
}

/** The first day of a month, as the database stores it: 2026-03 is 2026-03-01. */
export function firstDay(month: string): string {
  return `${month}-01`;
}

/**
 * The rules a period keeps at any time after its report started: whole months from 2000-01, the end
 * not before the start, at most 24 months. The run's params are checked with this; the current month
 * is checked only when a report starts, so a run read later still passes.
 */
export function isWellFormed(period: Period): boolean {
  return (
    MONTH_PATTERN.test(period.start) &&
    MONTH_PATTERN.test(period.end) &&
    period.start >= EARLIEST_MONTH &&
    period.end >= period.start &&
    monthCount(period) <= MAX_MONTHS
  );
}

/**
 * The period a report covers, or why it can't (FR-005). The start defaults to January of the current
 * UTC year, and the end to the current UTC month. Every refusal names the allowed periods, so the
 * model can choose again, and repeats a month only once it is a well-formed YYYY-MM.
 */
export function choosePeriod(
  startMonth: string | undefined,
  endMonth: string | undefined,
  now = new Date(),
): { ok: true; period: Period } | { ok: false; message: string } {
  const current = currentMonth(now);
  const start = startMonth ?? `${current.slice(0, 4)}-01`;
  const end = endMonth ?? current;
  const endRule = `end_month must be from ${EARLIEST_MONTH} to ${current}, not before start_month, and the period at most ${MAX_MONTHS} months.`;
  const refuse = (message: string) => ({ ok: false as const, message });

  if (!MONTH_PATTERN.test(start) || start < EARLIEST_MONTH || start > current) {
    return refuse(
      `start_month must be a month (YYYY-MM) from ${EARLIEST_MONTH} to ${current}, no later than end_month, and the period at most ${MAX_MONTHS} months.`,
    );
  }
  if (!MONTH_PATTERN.test(end) || end < EARLIEST_MONTH || end > current) return refuse(endRule);
  if (end < start) return refuse(`end_month ${end} is before start_month ${start}: ${endRule}`);
  const months = monthCount({ start, end });
  if (months > MAX_MONTHS) return refuse(`${start} to ${end} is ${months} months: ${endRule}`);
  return { ok: true, period: { start, end } };
}
