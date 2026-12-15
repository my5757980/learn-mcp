// The dashboard's approved parts (book lesson 20.10; plan.md, decision 2). The model designs the
// screen by choosing parts from this list, in the order to show them; the server fills each one with
// live data, and the screen draws it with a widget from its library (widgets/lib/). The model never
// writes markup, and no part takes a company or a person: both come from the verified token.
//
// Each part's `use` is written for the model. It is the one place that says what a part shows and when
// it fits, and show_sales_dashboard's description and input schema are built from it, so the
// descriptions the model reads can't drift from what the server does (DASHBOARD.md maps the intents).

export const PART_NAMES = [
  "kpis",
  "sales_by_month",
  "top_products",
  "top_customers",
  "recent_orders",
  "forecast",
  "my_draft",
  "my_latest_import",
  "latest_report",
] as const;
export type PartName = (typeof PART_NAMES)[number];

/** The widgets of the screen's library, by what they are to a person. */
export type WidgetKind = "KPI cards" | "chart" | "table" | "report";

/** The most parts one dashboard shows, so the screen and its answer stay small (spec FR-004). */
export const MAX_PARTS = 6;
/** The most rows a list part shows. */
export const TOP_ROWS = 5;
/** How many months the forecast looks ahead, unless the model asks for 1 to MAX_MONTHS_AHEAD. */
export const DEFAULT_MONTHS_AHEAD = 3;
export const MAX_MONTHS_AHEAD = 6;

export interface PartInfo {
  /** Its heading on the screen. */
  title: string;
  /** The library widget that draws it. */
  widget: WidgetKind;
  /** What it shows and when it fits, for the model. */
  use: string;
}

export const PARTS: Readonly<Record<PartName, PartInfo>> = {
  kpis: {
    title: "Key figures",
    widget: "KPI cards",
    use: "revenue, orders, units and the average order for the period, each compared with the months just before it",
  },
  sales_by_month: {
    title: "Sales by month",
    widget: "chart",
    use: "the trend: each month's revenue, orders and units in the period",
  },
  top_products: {
    title: "Top products",
    widget: "table",
    use: `the ${TOP_ROWS} best-selling products in the period, by revenue`,
  },
  top_customers: {
    title: "Top customers",
    widget: "table",
    use: `the ${TOP_ROWS} biggest customers in the period, by revenue`,
  },
  recent_orders: {
    title: "Latest orders",
    widget: "table",
    use: `the ${TOP_ROWS} newest orders in the period`,
  },
  forecast: {
    title: "Forecast",
    widget: "chart",
    use:
      "revenue for the months after the period, from a straight-line trend through up to 12 months of sales ending " +
      `with it (months_ahead, 1 to ${MAX_MONTHS_AHEAD}, default ${DEFAULT_MONTHS_AHEAD})`,
  },
  my_draft: {
    title: "My draft order",
    widget: "report",
    use: "the caller's own draft order: its customer, lines and estimated total",
  },
  my_latest_import: {
    title: "My latest import",
    widget: "report",
    use: "the caller's own latest bulk import: its state and how many rows were saved, failed or are waiting",
  },
  latest_report: {
    title: "Latest sales report",
    widget: "report",
    use: "the company's latest sales report run: its months, its state, and its totals once saved",
  },
};

/** Every part in one line each, for the tool's description: "kpis (KPI cards): ...". */
export function partsList(): string {
  return PART_NAMES.map((name) => `${name} (${PARTS[name].widget}): ${PARTS[name].use}`).join("; ");
}
