// The widget library's data shapes and the pure functions behind its widgets (step 19). No JSX here,
// so the server's type check can read the screens' view types (test/helpers/screen-types.ts), and
// the tests in test/widgets check these functions in Node.

/** One bar. */
export interface ChartBar {
  key: string;
  /** The full label, in the bar's tooltip. */
  label: string;
  /** The label drawn above the bar, short enough to fit. */
  short: string;
  /** The value written at the end of the row, such as "PKR 1,200.00". */
  value: string;
  /** The bar's length, from 0 to 1. A bar of 0 draws no bar. */
  share: number;
  /** A forecast bar is drawn hollow, and its short label says so in words too. */
  forecast?: boolean;
}

/** The longest label drawn; the table and the tooltip keep the whole one. */
const LABEL_LENGTH = 24;

/** A label short enough for the chart, ending in "…" when it was cut. */
export function shortLabel(label: string): string {
  return label.length <= LABEL_LENGTH ? label : `${label.slice(0, LABEL_LENGTH - 1).trimEnd()}…`;
}

/** An amount such as "13800.00" in whole cents; anything else counts as nothing, so it gets no bar. */
export function cents(amount: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount);
  if (match === null) return 0n;
  const value = BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
  return match[1] === "-" ? -value : value;
}

/**
 * Each amount's share of the biggest, from 0 to 1, worked out in whole cents (amounts arrive as text
 * with two decimals, never as floating-point numbers). An amount of 0 or less gets 0.
 */
export function shares(amounts: string[]): number[] {
  const values = amounts.map(cents);
  const biggest = values.reduce((most, value) => (value > most ? value : most), 0n);
  return values.map((value) => (biggest > 0n && value > 0n ? Number((value * 10_000n) / biggest) / 10_000 : 0));
}

// The KPI card's props.

export type Direction = "up" | "down" | "flat";

export interface KpiCardProps {
  /** What the figure is, such as "Revenue". */
  label: string;
  /** The figure, written for people, such as "PKR 1,234.00". */
  value: string;
  /** The change in words, such as "up 12.3% on 2026-04 to 2026-06", or null with nothing to compare with. */
  change: { text: string; direction: Direction } | null;
}
