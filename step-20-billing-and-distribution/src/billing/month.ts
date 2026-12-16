// Step 20: when a month's credits start again. Usage is counted by the calendar month in UTC, the same
// for every company (currentMonth in src/reports/period.ts), so a limit starts again at one moment that
// anyone can work out: the first day of the next month, at 00:00 UTC.

import { monthName } from "../reports/period";

/** The first day of the month after `month` (YYYY-MM), as YYYY-MM-DD. */
export function resetsOn(month: string): string {
  const [year, number] = month.split("-").map(Number);
  // Date.UTC counts months from 0, so the month's own number is already the next one.
  return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
}

/** A day (YYYY-MM-DD) as people write it: "1 January 2027". */
export function dayName(day: string): string {
  return `${Number(day.slice(8, 10))} ${monthName(day.slice(0, 7))}`;
}
