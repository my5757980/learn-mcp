import { readStatus as readImportStatus } from "../imports/store";
import { readStatus as readReportStatus } from "../reports/store";
import type { TenantDb } from "../sales/db";
import { describeDraft } from "../sales/drafts";
import { listOrders } from "../sales/orders";
import { COMPANY_DATES, NO_SALES_YET, PERIOD_TOTALS, type MonthGroup, type SummaryTotal, salesSummary } from "../sales/questions";
import { monthAfter } from "../sales/periods";
import type { Draft } from "../state/draft";
import type { Currency } from "../tenancy/settings";
import { draftView } from "../tools/draft-view";
import { MAX_PARTS, PARTS, type PartName, TOP_ROWS } from "./catalog";
import { FORECAST_MAX_HISTORY, FORECAST_MIN_MONTHS, amountOf, centsOf, forecast } from "./forecast";
import {
  MAX_MONTHS,
  type MonthRange,
  type PeriodPreset,
  addMonths,
  monthCount,
  monthsOf,
  periodLabel,
  previousRange,
} from "./periods";
import type { DashboardOutput, DashboardPart, DashboardPeriod } from "./schema";

// Fills the parts the model chose with the caller's company's data (plan.md, decision 2). Everything
// runs in one read transaction of the caller's company, which the tenant router opens with the company
// from the verified token, so row-level security scopes every query below (src/tenancy/router.ts).
// The draft comes from the caller's own Durable Object, read before the transaction; the person is the
// verified user, never an argument. Each sales part reuses the query its own tool runs
// (src/sales/questions.ts, src/sales/orders.ts), so the dashboard and those tools always agree.

/** One kind of part. */
type Part<K extends DashboardPart["kind"]> = Extract<DashboardPart, { kind: K }>;

/** The caller's draft, as read from their Durable Object, or why it couldn't be read. */
export type DraftRead = { ok: true; draft: Draft | null } | { ok: false; message: string };

export interface DashboardRequest {
  title: string;
  parts: PartName[];
  /** The months asked for, or null for all_time: the company's own first to last order month. */
  range: MonthRange | null;
  preset: PeriodPreset | null;
  monthsAhead: number;
  /** The current month in UTC: "so far" periods end with it, and the forecast stops before it. */
  current: string;
  userId: string;
  currency: Currency;
  draft: DraftRead;
}

/** The first and last days of a range, as list_orders takes them: both included. */
function dayRange(range: MonthRange): { from_date: string; to_date: string } {
  const after = new Date(`${monthAfter(range.to_month)}-01T00:00:00Z`);
  const last = new Date(after.getTime() - 86_400_000).toISOString().slice(0, 10);
  return { from_date: `${range.from_month}-01`, to_date: last };
}

/** The range's totals, from the same query get_sales_summary's total comes from. */
async function totals(db: TenantDb, range: MonthRange): Promise<SummaryTotal> {
  const [total] = await db.query<SummaryTotal>(PERIOD_TOTALS, `${range.from_month}-01`, `${monthAfter(range.to_month)}-01`);
  return total;
}

/** Each month of a range with its sales, 0 for a month with none, from get_sales_summary's own query. */
async function monthlySales(db: TenantDb, range: MonthRange): Promise<MonthGroup[]> {
  const summary = await salesSummary(db, { group_by: "month", ...range, limit: monthCount(range) });
  const found = new Map((summary.groups as MonthGroup[]).map((group) => [group.month, group]));
  return monthsOf(range).map((month) => found.get(month) ?? { month, revenue: "0.00", orders: 0, units: 0 });
}

/** A change in percent with one decimal, or null when there is nothing to compare with. */
function change(now: number, before: number): number | null {
  if (before === 0) return null;
  return Math.round(((now - before) / before) * 1000) / 10;
}

/** The average order in cents: revenue over orders, rounded to the nearest cent. */
function averageCents(total: SummaryTotal): number {
  return total.orders === 0 ? 0 : Math.round(centsOf(total.revenue) / total.orders);
}

async function kpis(db: TenantDb, range: MonthRange, current: string): Promise<DashboardPart> {
  const before = previousRange(range);
  const [now, then] = [await totals(db, range), await totals(db, before)];
  const item = (key: "revenue" | "orders" | "units" | "average_order", label: string, unit: "money" | "count", value: number, previous: number) => ({
    key,
    label,
    unit,
    value: unit === "money" ? amountOf(value) : String(value),
    previous: unit === "money" ? amountOf(previous) : String(previous),
    change_percent: change(value, previous),
  });
  return {
    kind: "kpis",
    title: PARTS.kpis.title,
    compared_with: before,
    items: [
      item("revenue", "Revenue", "money", centsOf(now.revenue), centsOf(then.revenue)),
      item("orders", "Orders", "count", now.orders, then.orders),
      item("units", "Units", "count", now.units, then.units),
      item("average_order", "Average order", "money", averageCents(now), averageCents(then)),
    ],
    ...(range.to_month >= current ? { note: "This period isn't over yet, so it is compared with whole months." } : {}),
  };
}

async function salesByMonth(db: TenantDb, range: MonthRange): Promise<DashboardPart> {
  // all_time can be longer than a chart's 24 bars: the chart keeps the latest months.
  const shown = monthCount(range) > MAX_MONTHS ? { ...range, from_month: addMonths(range.to_month, 1 - MAX_MONTHS) } : range;
  const months = await monthlySales(db, shown);
  const total = await totals(db, shown);
  const part: Part<"sales_by_month"> = { kind: "sales_by_month", title: PARTS.sales_by_month.title, months, total };
  if (total.orders === 0) part.note = "No sales in this period.";
  else if (shown !== range) part.note = `The chart shows the latest ${MAX_MONTHS} months of the period.`;
  return part;
}

async function topProducts(db: TenantDb, range: MonthRange): Promise<DashboardPart> {
  const summary = await salesSummary(db, { group_by: "product", ...range, limit: TOP_ROWS });
  return {
    kind: "top_products",
    title: PARTS.top_products.title,
    rows: summary.groups as Part<"top_products">["rows"],
    left_out: summary.groups_left_out,
    ...(summary.groups.length === 0 ? { note: "No products sold in this period." } : {}),
  };
}

async function topCustomers(db: TenantDb, range: MonthRange): Promise<DashboardPart> {
  const summary = await salesSummary(db, { group_by: "customer", ...range, limit: TOP_ROWS });
  return {
    kind: "top_customers",
    title: PARTS.top_customers.title,
    rows: summary.groups as Part<"top_customers">["rows"],
    left_out: summary.groups_left_out,
    ...(summary.groups.length === 0 ? { note: "No customers bought in this period." } : {}),
  };
}

async function recentOrders(db: TenantDb, range: MonthRange): Promise<DashboardPart> {
  const page = await listOrders(db, dayRange(range), TOP_ROWS);
  return {
    kind: "recent_orders",
    title: PARTS.recent_orders.title,
    orders: page.orders,
    has_more: page.hasMore,
    ...(page.orders.length === 0 ? { note: "No orders in this period." } : {}),
  };
}

async function salesForecast(
  db: TenantDb,
  range: MonthRange,
  firstMonth: string,
  current: string,
  monthsAhead: number,
): Promise<DashboardPart> {
  // The history ends with the period, but never with a month that isn't over yet, and starts no
  // earlier than the company's first order, so months before it don't count as sales of 0.
  const end = range.to_month < current ? range.to_month : addMonths(current, -1);
  const earliest = addMonths(end, 1 - FORECAST_MAX_HISTORY);
  const start = earliest > firstMonth ? earliest : firstMonth;
  const history = start <= end ? await monthlySales(db, { from_month: start, to_month: end }) : [];
  const fitted = forecast(
    history.map((month) => ({ month: month.month, cents: centsOf(month.revenue) })),
    monthsAhead,
  );
  const shown = history.map((month) => ({ month: month.month, revenue: month.revenue }));
  if (fitted === null) {
    return {
      kind: "forecast",
      title: PARTS.forecast.title,
      method: `A straight-line trend needs at least ${FORECAST_MIN_MONTHS} whole months of sales.`,
      history: shown,
      projected: [],
      trend_per_month: null,
      note: `Not enough history for a forecast: ${history.length === 1 ? "1 whole month" : `${history.length} whole months`} of sales up to ${end}.`,
    };
  }
  return {
    kind: "forecast",
    title: PARTS.forecast.title,
    method:
      `A straight line fitted by least squares through the ${history.length} months ${start} to ${end}, carried on for ` +
      `${monthsAhead === 1 ? "1 month" : `${monthsAhead} months`}. It is a trend, not a promise: it knows nothing of ` +
      "seasons, price changes or new customers.",
    history: shown,
    projected: fitted.projected.map((month) => ({ month: month.month, revenue: amountOf(month.cents) })),
    trend_per_month: amountOf(fitted.slopeCents),
  };
}

async function myDraft(db: TenantDb, request: DashboardRequest): Promise<DashboardPart> {
  if (!request.draft.ok) {
    return { kind: "unavailable", part: "my_draft", title: PARTS.my_draft.title, message: request.draft.message };
  }
  const { draft } = request.draft;
  const described = draft === null ? null : await describeDraft(db, draft);
  return { kind: "my_draft", title: PARTS.my_draft.title, draft: draftView(draft, described, request.currency) };
}

async function myLatestImport(db: TenantDb, userId: string): Promise<DashboardPart> {
  const status = await readImportStatus(db, userId);
  if (status === undefined) {
    return { kind: "my_latest_import", title: PARTS.my_latest_import.title, import: null, note: "You haven't started any imports." };
  }
  const { import_id, status: state, started_at, finished_at, rows_total, rows_done, rows_failed, rows_waiting, stop_reason } = status;
  return {
    kind: "my_latest_import",
    title: PARTS.my_latest_import.title,
    import: { import_id, status: state, started_at, finished_at, rows_total, rows_done, rows_failed, rows_waiting, stop_reason },
  };
}

async function latestReport(db: TenantDb, userId: string): Promise<DashboardPart> {
  const found = await readReportStatus(db, undefined);
  if (found === null) {
    return { kind: "latest_report", title: PARTS.latest_report.title, run: null, note: "No report runs yet." };
  }
  const { run } = found;
  return {
    kind: "latest_report",
    title: PARTS.latest_report.title,
    run: {
      run_id: run.run_id,
      from_month: run.period_start,
      to_month: run.period_end,
      state: run.state,
      step: run.step,
      started_by_you: run.created_by === userId,
      started_at: run.created_at.toISOString(),
      orders: run.orders,
      units: run.units,
      revenue: run.revenue_cents === null ? null : amountOf(Number(run.revenue_cents)),
      error: run.error,
    },
  };
}

/** A sales part for a company with no orders at all: empty, saying so. */
function noSalesYet(name: PartName, range: MonthRange): DashboardPart {
  const note = NO_SALES_YET;
  switch (name) {
    case "kpis":
      return { kind: "kpis", title: PARTS.kpis.title, compared_with: previousRange(range), items: [], note };
    case "sales_by_month":
      return { kind: "sales_by_month", title: PARTS.sales_by_month.title, months: [], total: { revenue: "0.00", orders: 0, units: 0 }, note };
    case "top_products":
      return { kind: "top_products", title: PARTS.top_products.title, rows: [], left_out: 0, note };
    case "top_customers":
      return { kind: "top_customers", title: PARTS.top_customers.title, rows: [], left_out: 0, note };
    case "recent_orders":
      return { kind: "recent_orders", title: PARTS.recent_orders.title, orders: [], has_more: false, note };
    default:
      return { kind: "forecast", title: PARTS.forecast.title, method: "", history: [], projected: [], trend_per_month: null, note };
  }
}

const SALES_PARTS: ReadonlySet<PartName> = new Set(["kpis", "sales_by_month", "top_products", "top_customers", "recent_orders", "forecast"]);

/**
 * Builds the dashboard inside one read transaction of the caller's company. The parts come back in the
 * order asked for. At most MAX_PARTS parts: the tool's input check refuses more first.
 */
export async function readDashboard(db: TenantDb, request: DashboardRequest): Promise<DashboardOutput> {
  if (request.parts.length > MAX_PARTS) throw new Error(`at most ${MAX_PARTS} parts`);
  const [dates] = await db.query<{ first_order: string | null; last_order: string | null }>(COMPANY_DATES);
  const hasSales = dates.first_order !== null && dates.last_order !== null;
  const firstMonth = hasSales ? (dates.first_order as string).slice(0, 7) : request.current;
  const range: MonthRange =
    request.range ??
    (hasSales ? { from_month: firstMonth, to_month: (dates.last_order as string).slice(0, 7) } : { from_month: request.current, to_month: request.current });
  const period: DashboardPeriod = { ...range, preset: request.preset, label: periodLabel(range, request.preset) };

  const parts: DashboardPart[] = [];
  for (const name of request.parts) {
    if (SALES_PARTS.has(name) && !hasSales) {
      parts.push(noSalesYet(name, range));
      continue;
    }
    switch (name) {
      case "kpis":
        parts.push(await kpis(db, range, request.current));
        break;
      case "sales_by_month":
        parts.push(await salesByMonth(db, range));
        break;
      case "top_products":
        parts.push(await topProducts(db, range));
        break;
      case "top_customers":
        parts.push(await topCustomers(db, range));
        break;
      case "recent_orders":
        parts.push(await recentOrders(db, range));
        break;
      case "forecast":
        parts.push(await salesForecast(db, range, firstMonth, request.current, request.monthsAhead));
        break;
      case "my_draft":
        parts.push(await myDraft(db, request));
        break;
      case "my_latest_import":
        parts.push(await myLatestImport(db, request.userId));
        break;
      case "latest_report":
        parts.push(await latestReport(db, request.userId));
        break;
    }
  }
  return { title: request.title, period, currency: request.currency, parts };
}
