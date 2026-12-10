import { counted, money } from "../shared/format";

// The sales chart's bars (FR-011; contracts/screens-and-ci.md, "Sales chart"). Pure functions, so
// test/widgets/bars.test.ts checks them in Node. Amounts arrive as text with two decimals, so bar
// lengths are worked out in whole cents with BigInt, never with floating-point amounts.

export const GROUPINGS = ["month", "product", "customer"] as const;
export type Grouping = (typeof GROUPINGS)[number];

export interface MonthGroup {
  month: string;
  revenue: string;
  orders: number;
  units: number;
}
export interface ProductGroup {
  product_code: string;
  product: string;
  category: string;
  revenue: string;
  orders: number;
  units: number;
}
export interface CustomerGroup {
  customer_id: number;
  customer: string;
  city: string;
  revenue: string;
  orders: number;
  units: number;
}
export type SalesGroup = MonthGroup | ProductGroup | CustomerGroup;

/** get_sales_summary's structured result: the part the chart reads (test/helpers/screen-types.ts checks it). */
export interface SalesSummaryView {
  group_by: Grouping;
  period: { from_month: string | null; to_month: string | null };
  currency: string;
  groups: SalesGroup[];
  total: { revenue: string; orders: number; units: number };
  groups_left_out: number;
  message?: string;
}

/**
 * One bar: its group's numbers, its key (unique even when two names match), its label in full and
 * shortened, and its length from 0 to 1.
 */
export interface Bar {
  key: string;
  label: string;
  short: string;
  revenue: string;
  orders: number;
  units: number;
  share: number;
}

/** The longest label the chart draws; the table and the tooltip keep the full one. */
const LABEL_LENGTH = 24;

/** An amount such as "13800.00" in whole cents. Anything else counts as nothing, so it gets no bar. */
function cents(amount: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount);
  if (match === null) return 0n;
  const value = BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
  return match[1] === "-" ? -value : value;
}

/** A group's name: the month, the product and its code, or the customer's number, name and city. */
function groupLabel(group: SalesGroup): string {
  if ("month" in group) return group.month;
  if ("product_code" in group) return `${group.product} (${group.product_code})`;
  return `#${group.customer_id} ${group.customer}, ${group.city}`;
}

/**
 * A group's React key, from what makes it unique: two customers may share a name and a city (only
 * their email is unique), and a repeated key would leave a stale row behind when the grouping changes.
 */
function groupKey(group: SalesGroup): string {
  if ("month" in group) return `month:${group.month}`;
  if ("product_code" in group) return `product:${group.product_code}`;
  return `customer:${group.customer_id}`;
}

/** A label short enough for the chart, ending in "…" when it was cut. */
export function shortLabel(label: string): string {
  return label.length <= LABEL_LENGTH ? label : `${label.slice(0, LABEL_LENGTH - 1).trimEnd()}…`;
}

/**
 * The bars, in the chart's order: months in calendar order, products and customers biggest first
 * (a stable sort, so a tie keeps the server's order). Each bar's length is its share of the
 * biggest revenue; a group with no revenue gets a length of 0, and so no bar.
 */
export function toBars(view: SalesSummaryView): Bar[] {
  const rows = view.groups.map((group) => ({ group, amount: cents(group.revenue), label: groupLabel(group) }));
  if (view.group_by === "month") rows.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  else rows.sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));
  const biggest = rows.reduce((most, row) => (row.amount > most ? row.amount : most), 0n);
  return rows.map(({ group, amount, label }) => ({
    key: groupKey(group),
    label,
    short: shortLabel(label),
    revenue: group.revenue,
    orders: group.orders,
    units: group.units,
    share: biggest > 0n && amount > 0n ? Number((amount * 10_000n) / biggest) / 10_000 : 0,
  }));
}

/** The months shown, in words. */
export function periodText(period: SalesSummaryView["period"]): string {
  if (period.from_month === null && period.to_month === null) return "all months";
  if (period.from_month === period.to_month) return `${period.from_month}`;
  return `${period.from_month ?? "the first month"} to ${period.to_month ?? "the last month"}`;
}

/** The chart's name for screen readers: the grouping, the months, the biggest group and the total. */
export function chartLabel(view: SalesSummaryView): string {
  const bars = toBars(view);
  const heading = `Revenue by ${view.group_by}, ${periodText(view.period)}.`;
  if (bars.length === 0) return `${heading} No sales.`;
  const biggest = bars.reduce((most, bar) => (cents(bar.revenue) > cents(most.revenue) ? bar : most));
  return (
    `${heading} Biggest: ${biggest.label}, ${money(biggest.revenue, view.currency)}. ` +
    `Total: ${money(view.total.revenue, view.currency)} from ${counted(view.total.orders, "order", "orders")}.`
  );
}

/** "N more groups not shown", for the groups the limit left out. */
export function leftOutText(count: number): string {
  return `${counted(count, "more group", "more groups")} not shown`;
}

/** The status line after a chart arrives. */
export function shownMessage(view: SalesSummaryView): string {
  if (view.groups.length === 0) return view.message ?? "No sales in this period.";
  const leftOut = view.groups_left_out > 0 ? `, ${leftOutText(view.groups_left_out)}` : "";
  return `Sales by ${view.group_by} shown: ${counted(view.groups.length, "group", "groups")}${leftOut}.`;
}

/**
 * The arguments for another grouping: the new group_by, the months shown, and the limit the model's
 * own call gave (`limit`, from its arguments), so every grouping shows as many groups. The tool
 * checks the limit again.
 */
export function nextSummaryArguments(view: SalesSummaryView, groupBy: Grouping, limit?: unknown): Record<string, unknown> {
  const args: Record<string, unknown> = { group_by: groupBy };
  if (view.period.from_month !== null) args.from_month = view.period.from_month;
  if (view.period.to_month !== null) args.to_month = view.period.to_month;
  if (typeof limit === "number") args.limit = limit;
  return args;
}
