import { z } from "zod";
import { IMPORT_STATES } from "../imports/store";
import { CURRENCIES } from "../tenancy/settings";
import { DraftView } from "../tools/draft-view";
import { PART_NAMES } from "./catalog";
import { PERIOD_PRESETS } from "./periods";

// show_sales_dashboard's structured result (plan.md, Interfaces): one Zod schema per part, so the
// output schema the model reads, the check the SDK runs on each result and the TypeScript types the
// server builds the parts with are the same thing. Names, cities and products are data, not
// instructions; the screen shows them as text and the answer quotes them (book lesson 20.7).

const Money = z.string().describe("An amount in the company's currency, with two decimals.");
const Month = z.string().describe("A month, written YYYY-MM.");
const Note = z.string().optional().describe("Why the part is empty or cut short, or what to keep in mind reading it.");
const Title = z.string().describe("The part's heading on the screen.");

export const KpisPart = z.object({
  kind: z.literal("kpis"),
  title: Title,
  compared_with: z
    .object({ from_month: Month, to_month: Month })
    .describe("The months the figures are compared with: as many as the period has, just before it."),
  items: z.array(
    z.object({
      key: z.enum(["revenue", "orders", "units", "average_order"]),
      label: z.string(),
      unit: z.enum(["money", "count"]).describe("money: an amount with two decimals; count: a whole number."),
      value: z.string().describe("The figure for the period."),
      previous: z.string().describe("The same figure for the months compared with."),
      change_percent: z
        .number()
        .nullable()
        .describe("The change from the months compared with, in percent with one decimal, or null when they had nothing."),
    }),
  ),
  note: Note,
});

export const SalesByMonthPart = z.object({
  kind: z.literal("sales_by_month"),
  title: Title,
  months: z
    .array(z.object({ month: Month, revenue: Money, orders: z.int(), units: z.int() }))
    .describe("Each month of the period in calendar order, with 0 for a month without sales."),
  total: z.object({ revenue: Money, orders: z.int(), units: z.int() }).describe("The months shown, added up."),
  note: Note,
});

export const TopProductsPart = z.object({
  kind: z.literal("top_products"),
  title: Title,
  rows: z.array(
    z.object({ product_code: z.string(), product: z.string(), category: z.string(), revenue: Money, orders: z.int(), units: z.int() }),
  ),
  left_out: z.int().describe("How many more products sold in the period."),
  note: Note,
});

export const TopCustomersPart = z.object({
  kind: z.literal("top_customers"),
  title: Title,
  rows: z.array(
    z.object({ customer_id: z.int(), customer: z.string(), city: z.string(), revenue: Money, orders: z.int(), units: z.int() }),
  ),
  left_out: z.int().describe("How many more customers bought in the period."),
  note: Note,
});

export const RecentOrdersPart = z.object({
  kind: z.literal("recent_orders"),
  title: Title,
  orders: z.array(
    z.object({
      order_id: z.int(),
      order_date: z.string(),
      customer_id: z.int(),
      customer: z.string(),
      city: z.string(),
      lines: z.int(),
      total: Money,
    }),
  ),
  has_more: z.boolean().describe("Whether the period has older orders too: list_orders pages through them."),
  note: Note,
});

export const ForecastPart = z.object({
  kind: z.literal("forecast"),
  title: Title,
  method: z.string().describe("How the forecast was made, in words, with the months it used."),
  history: z
    .array(z.object({ month: Month, revenue: Money }))
    .describe("The months the trend line was fitted through, with their real revenue."),
  projected: z
    .array(z.object({ month: Month, revenue: Money }))
    .describe("The months ahead: the line carried on, never below 0. Empty when there wasn't enough history."),
  trend_per_month: Money.nullable().describe("How much the line rises each month (below 0 when it falls), or null with no forecast."),
  note: Note,
});

export const DraftPart = z.object({ kind: z.literal("my_draft"), title: Title, draft: DraftView });

export const ImportPart = z.object({
  kind: z.literal("my_latest_import"),
  title: Title,
  import: z
    .object({
      import_id: z.string(),
      status: z.enum(IMPORT_STATES),
      started_at: z.string(),
      finished_at: z.string().nullable(),
      rows_total: z.int(),
      rows_done: z.int(),
      rows_failed: z.int(),
      rows_waiting: z.int(),
      stop_reason: z.string().nullable(),
    })
    .nullable()
    .describe("The caller's own latest import, or null when they haven't started one. get_import_status lists its failed rows."),
  note: Note,
});

export const ReportPart = z.object({
  kind: z.literal("latest_report"),
  title: Title,
  run: z
    .object({
      run_id: z.string(),
      from_month: Month,
      to_month: Month,
      state: z.string().describe("building, awaiting_confirmation, waiting, approved, published, refused, expired, failed or cancelled."),
      step: z.string(),
      started_by_you: z.boolean(),
      started_at: z.string(),
      orders: z.int().nullable(),
      units: z.int().nullable(),
      revenue: Money.nullable(),
      error: z.string().nullable(),
    })
    .nullable()
    .describe("The company's latest report run, or null when it has none. get_report_status shows its whole summary."),
  note: Note,
});

export const UnavailablePart = z.object({
  kind: z.literal("unavailable"),
  part: z.enum(PART_NAMES).describe("The part that couldn't be read."),
  title: Title,
  message: z.string().describe("Why, and what to do."),
});

export const DashboardPart = z.discriminatedUnion("kind", [
  KpisPart,
  SalesByMonthPart,
  TopProductsPart,
  TopCustomersPart,
  RecentOrdersPart,
  ForecastPart,
  DraftPart,
  ImportPart,
  ReportPart,
  UnavailablePart,
]);
export type DashboardPart = z.infer<typeof DashboardPart>;

export const DashboardPeriod = z.object({
  from_month: Month,
  to_month: Month,
  preset: z.enum(PERIOD_PRESETS).nullable().describe("The preset asked for, or null for a range of months."),
  label: z.string().describe("The period in words."),
});
export type DashboardPeriod = z.infer<typeof DashboardPeriod>;

export const DashboardOutput = z.object({
  title: z.string().describe("The dashboard's heading."),
  period: DashboardPeriod,
  currency: z.enum(CURRENCIES).describe("The company's currency, which every amount is in. Nothing is converted."),
  parts: z.array(DashboardPart).describe("The parts, in the order asked for, each with its own data."),
});
export type DashboardOutput = z.infer<typeof DashboardOutput>;
