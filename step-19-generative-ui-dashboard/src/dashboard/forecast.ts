import { addMonths } from "./periods";

// The dashboard's forecast (spec FR-009; plan.md, decision 4): a straight line fitted through the
// monthly revenue by least squares, then carried on for the months ahead. It is simple on purpose, so
// the answer can name the method and a person can check it by hand. It works in whole cents, because
// amounts arrive as text with two decimals (Postgres numeric) and a sum of floating-point amounts
// drifts; a month's revenue in cents stays far below the largest whole number a double holds exactly.

/** The fewest months a line is fitted through: with fewer, a trend says nothing. */
export const FORECAST_MIN_MONTHS = 3;
/** The most months of history the line is fitted through. */
export const FORECAST_MAX_HISTORY = 12;

/** A month and its revenue in whole cents. */
export interface MonthCents {
  month: string;
  cents: number;
}

export interface Forecast {
  /** The months ahead, after the last month of history, never below zero. */
  projected: MonthCents[];
  /** How much the line rises (or falls, below zero) each month, in whole cents. */
  slopeCents: number;
}

/** An amount such as "13800.00" in whole cents. */
export function centsOf(amount: string): number {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount);
  if (match === null) throw new Error(`not an amount: ${amount}`);
  const value = Number(match[2]) * 100 + Number((match[3] ?? "").padEnd(2, "0"));
  return match[1] === "-" ? -value : value;
}

/** Whole cents as an amount with two decimals, such as "13800.00" or "-25.50". */
export function amountOf(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const size = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(size / 100)}.${String(size % 100).padStart(2, "0")}`;
}

/**
 * Fits the line through `history` (months in calendar order, one per month) and carries it on for
 * `monthsAhead` months. Null with fewer than FORECAST_MIN_MONTHS months, because a trend through one or
 * two points is no trend.
 */
export function forecast(history: MonthCents[], monthsAhead: number): Forecast | null {
  if (history.length < FORECAST_MIN_MONTHS) return null;
  const count = history.length;
  const meanX = (count - 1) / 2;
  const meanY = history.reduce((sum, month) => sum + month.cents, 0) / count;
  let covariance = 0;
  let variance = 0;
  history.forEach((month, x) => {
    covariance += (x - meanX) * (month.cents - meanY);
    variance += (x - meanX) ** 2;
  });
  const slope = covariance / variance;
  const intercept = meanY - slope * meanX;
  const last = history[count - 1].month;
  const projected = Array.from({ length: monthsAhead }, (_, ahead) => ({
    month: addMonths(last, ahead + 1),
    // A falling line can cross zero, and a month can't sell less than nothing.
    cents: Math.max(0, Math.round(intercept + slope * (count + ahead))),
  }));
  return { projected, slopeCents: Math.round(slope) };
}
