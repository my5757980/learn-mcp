// The period a question covers (FR-016): whole months, both ends included.
//
// The tool takes optional from_month and to_month as YYYY-MM. The queries need the first day and
// the day after the last month, as a half-open range [firstDay, dayAfter), so a date is never
// counted twice and no month length is needed. Months written YYYY-MM sort correctly as text.

/** A YYYY-MM month, January to December. The tool's input schema uses the same pattern. */
export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export const FROM_AFTER_TO = "from_month must not be after to_month";

/** The months covered, and the dates the queries use. */
export interface Period {
  fromMonth: string;
  toMonth: string;
  /** The first day, as YYYY-MM-DD. */
  firstDay: string;
  /** The day after the last month, as YYYY-MM-DD. */
  dayAfter: string;
}

export class PeriodError extends Error {
  override name = "PeriodError";
}

/**
 * Works out the period from the requested months and the company's own first and last order
 * months. A missing end defaults to the company's data. If only one end is given and it lies
 * outside the data, the other end moves to meet it, so the period is empty rather than refused.
 */
export function resolvePeriod(
  requested: { from_month?: string; to_month?: string },
  data: { firstMonth: string; lastMonth: string },
): Period {
  const { from_month: from, to_month: to } = requested;
  const fromMonth = from ?? (to !== undefined && to < data.firstMonth ? to : data.firstMonth);
  const toMonth = to ?? (from !== undefined && from > data.lastMonth ? from : data.lastMonth);
  if (fromMonth > toMonth) throw new PeriodError(FROM_AFTER_TO);
  return { fromMonth, toMonth, firstDay: `${fromMonth}-01`, dayAfter: `${monthAfter(toMonth)}-01` };
}

/** The month after a YYYY-MM month. */
export function monthAfter(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
}
