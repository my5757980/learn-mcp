import { type ChartBar, type KpiCardProps, cents, shares, shortLabel } from "../lib/data";
import { counted, groupDigits, money } from "../shared/format";

// The dashboard screen's view of show_sales_dashboard's result (step 19), and the pure functions that
// turn its parts into the library's widgets, checked in Node by test/widgets/dashboard-view.test.ts.
// The types are the screen's own, so it never imports the server's code;
// test/helpers/screen-types.ts checks that the tool's output still fits them.

export const PRESETS = ["this_month", "last_month", "this_quarter", "last_quarter", "year_to_date", "last_12_months", "all_time"] as const;
export type Preset = (typeof PRESETS)[number];

/** Each preset as the period picker shows it. */
export const PRESET_LABELS: Record<Preset, string> = {
  this_month: "This month so far",
  last_month: "Last month",
  this_quarter: "This quarter so far",
  last_quarter: "Last quarter",
  year_to_date: "This year so far",
  last_12_months: "Last 12 months",
  all_time: "All time",
};

export type PartName =
  | "kpis"
  | "sales_by_month"
  | "top_products"
  | "top_customers"
  | "recent_orders"
  | "forecast"
  | "my_draft"
  | "my_latest_import"
  | "latest_report";

export interface KpiItem {
  key: string;
  label: string;
  unit: "money" | "count";
  value: string;
  previous: string;
  change_percent: number | null;
}

export interface MonthSales {
  month: string;
  revenue: string;
  orders: number;
  units: number;
}

export interface DraftView {
  customer: { customer_id: number; customer: string | null; city: string | null } | null;
  lines: { product_code: string; product: string | null; quantity: number; unit_price: string | null; line_total: string | null }[];
  estimated_total: string;
  currency: string;
  updated_at: string | null;
}

export type PartView =
  | { kind: "kpis"; title: string; compared_with: { from_month: string; to_month: string }; items: KpiItem[]; note?: string }
  | { kind: "sales_by_month"; title: string; months: MonthSales[]; total: Omit<MonthSales, "month">; note?: string }
  | {
      kind: "top_products";
      title: string;
      rows: { product_code: string; product: string; category: string; revenue: string; orders: number; units: number }[];
      left_out: number;
      note?: string;
    }
  | {
      kind: "top_customers";
      title: string;
      rows: { customer_id: number; customer: string; city: string; revenue: string; orders: number; units: number }[];
      left_out: number;
      note?: string;
    }
  | {
      kind: "recent_orders";
      title: string;
      orders: { order_id: number; order_date: string; customer_id: number; customer: string; city: string; lines: number; total: string }[];
      has_more: boolean;
      note?: string;
    }
  | {
      kind: "forecast";
      title: string;
      method: string;
      history: { month: string; revenue: string }[];
      projected: { month: string; revenue: string }[];
      trend_per_month: string | null;
      note?: string;
    }
  | { kind: "my_draft"; title: string; draft: DraftView }
  | {
      kind: "my_latest_import";
      title: string;
      import: {
        import_id: string;
        status: string;
        started_at: string;
        finished_at: string | null;
        rows_total: number;
        rows_done: number;
        rows_failed: number;
        rows_waiting: number;
        stop_reason: string | null;
      } | null;
      note?: string;
    }
  | {
      kind: "latest_report";
      title: string;
      run: {
        run_id: string;
        from_month: string;
        to_month: string;
        state: string;
        step: string;
        started_by_you: boolean;
        started_at: string;
        orders: number | null;
        units: number | null;
        revenue: string | null;
        error: string | null;
      } | null;
      note?: string;
    }
  | { kind: "unavailable"; part: PartName; title: string; message: string };

/** show_sales_dashboard's structured result. */
export interface DashboardView {
  title: string;
  period: { from_month: string; to_month: string; preset: Preset | null; label: string };
  currency: string;
  parts: PartView[];
}

/** A change in words: "up 12.3%", "down 4%" or "no change", with its direction; null with nothing to compare with. */
export function changeOf(percent: number | null): KpiCardProps["change"] {
  if (percent === null) return null;
  if (percent === 0) return { text: "no change", direction: "flat" };
  return percent > 0 ? { text: `up ${percent}%`, direction: "up" } : { text: `down ${-percent}%`, direction: "down" };
}

/** The key figures as KPI cards: amounts in the company's currency, counts with their digits grouped. */
export function kpiCards(part: Extract<PartView, { kind: "kpis" }>, currency: string): (KpiCardProps & { key: string })[] {
  return part.items.map((item) => ({
    key: item.key,
    label: item.label,
    value: item.unit === "money" ? money(item.value, currency) : groupDigits(item.value),
    change: changeOf(item.change_percent),
  }));
}

/** The months as bars, in calendar order, each as long as its share of the biggest month. */
export function monthBars(months: MonthSales[], currency: string): ChartBar[] {
  const lengths = shares(months.map((month) => month.revenue));
  return months.map((month, index) => ({
    key: month.month,
    label: `${month.month}: ${money(month.revenue, currency)}, ${counted(month.orders, "order", "orders")}`,
    short: month.month,
    value: money(month.revenue, currency),
    share: lengths[index],
  }));
}

/** The forecast's bars: the months it was fitted through, then the months ahead, drawn hollow. */
export function forecastBars(part: Extract<PartView, { kind: "forecast" }>, currency: string): ChartBar[] {
  const all = [...part.history.map((month) => ({ ...month, ahead: false })), ...part.projected.map((month) => ({ ...month, ahead: true }))];
  const lengths = shares(all.map((month) => month.revenue));
  return all.map((month, index) => ({
    key: `${month.ahead ? "ahead" : "actual"}:${month.month}`,
    label: `${month.month}: ${money(month.revenue, currency)}${month.ahead ? ", forecast" : ""}`,
    short: shortLabel(month.ahead ? `${month.month} (forecast)` : month.month),
    value: money(month.revenue, currency),
    share: lengths[index],
    forecast: month.ahead,
  }));
}

/** A chart's name for screen readers: what it shows, its biggest bar and its total. */
export function monthsChartLabel(part: Extract<PartView, { kind: "sales_by_month" }>, currency: string): string {
  const biggest = part.months.reduce<MonthSales | null>(
    (most, month) => (most === null || cents(month.revenue) > cents(most.revenue) ? month : most),
    null,
  );
  const heading = `Revenue by month, ${part.months[0]?.month ?? ""} to ${part.months.at(-1)?.month ?? ""}.`;
  if (biggest === null || part.total.orders === 0) return `${heading} No sales.`;
  return `${heading} Biggest: ${biggest.month}, ${money(biggest.revenue, currency)}. Total: ${money(part.total.revenue, currency)}.`;
}

/** The forecast chart's name for screen readers. */
export function forecastChartLabel(part: Extract<PartView, { kind: "forecast" }>, currency: string): string {
  const ahead = part.projected.map((month) => `${month.month} ${money(month.revenue, currency)}`).join(", ");
  return `Revenue by month with a forecast. Forecast: ${ahead}.`;
}

/** The part names of a dashboard, in its order, including any part that couldn't be read. */
export function partNames(view: DashboardView): PartName[] {
  return view.parts.map((part) => (part.kind === "unavailable" ? part.part : part.kind));
}

/**
 * The arguments for the same dashboard over another period: the parts shown, the model's months ahead
 * when its call gave them (`input`), and the preset chosen. The tool checks them again.
 */
export function nextDashboardArguments(view: DashboardView, preset: Preset, input?: Record<string, unknown>): Record<string, unknown> {
  const args: Record<string, unknown> = { parts: partNames(view), period: preset };
  if (typeof input?.months_ahead === "number") args.months_ahead = input.months_ahead;
  return args;
}

/** The status line after a dashboard arrives. */
export function shownMessage(view: DashboardView): string {
  return `Dashboard shown: ${counted(view.parts.length, "part", "parts")} for ${view.period.label}.`;
}
