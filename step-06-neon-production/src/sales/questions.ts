// The ten business questions (FR-016, research R10; contracts/mcp-tools.md).
//
// Each question is one fixed SQL statement. The model only picks a name: it never writes SQL, and
// every value goes in as a parameter. $1 is always the caller's company (src/sales/db.ts adds it),
// $2 and $3 the period as [first day, day after), and $4 the most rows to list: the limit for a
// ranked question, or the question's own cap for the others.
//
// Money is added up in Postgres numeric, so there is no rounding drift, and leaves as text with two
// decimals. Dates leave as text made by to_char, so no time zone can shift them. Ties sort by name,
// so the order never changes from one call to the next. A total_rows column counts the rows before
// LIMIT, to say when a list was cut short; total_ columns also carry a question's totals.
import { type FixedSql, type TenantDb, sql } from "./db";
import { type Period, resolvePeriod } from "./periods";

export const QUESTIONS = [
  "monthly_revenue",
  "top_products",
  "best_customers",
  "revenue_by_category",
  "revenue_by_city",
  "average_order_value",
  "repeat_customers",
  "largest_orders",
  "unsold_products",
  "price_paid_vs_catalog",
] as const;
export type Question = (typeof QUESTIONS)[number];

type Cell = string | number;
type Row = Record<string, Cell>;

/** What the tool returns for a question (the output schema in src/tools/answer-business-question.ts). */
export interface BusinessAnswer {
  question: Question;
  title: string;
  period: { from_month: string | null; to_month: string | null };
  currency: "PKR";
  columns: string[];
  rows: Row[];
  summary?: Row;
  message?: string;
}

interface Definition {
  title: string;
  /** The row fields, in order. `rank` is numbered here, from the query's order. */
  columns: string[];
  query: FixedSql;
  /** Ranked questions list as many rows as the limit asks for, from 1 to 20. */
  ranked?: true;
  /**
   * Every other question lists at most this many rows (FR-020). Both numbers go in as $4, so
   * compare_designs can ask for every row instead, and still say what it cut.
   */
  cap?: number;
  /** The summary's fields, each read from a total_ column of the first row. */
  summary?: Record<string, string>;
  /** What an empty answer means, when it isn't "no sales in this period". */
  empty?: string;
}

const DEFINITIONS: Record<Question, Definition> = {
  monthly_revenue: {
    title: "Monthly revenue",
    cap: 24,
    columns: ["month", "revenue", "orders", "units"],
    summary: { revenue: "total_revenue", orders: "total_orders", units: "total_units" },
    query: sql`
      SELECT to_char(o.order_date, 'YYYY-MM') AS month,
             sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS revenue,
             count(DISTINCT o.order_id)::int AS orders,
             sum(i.quantity)::int AS units,
             (sum(sum(i.quantity * i.unit_price)) OVER ())::numeric(14, 2)::text AS total_revenue,
             (sum(count(DISTINCT o.order_id)) OVER ())::int AS total_orders,
             (sum(sum(i.quantity)) OVER ())::int AS total_units,
             (count(*) OVER ())::int AS total_rows
      FROM public.orders AS o
      JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
      WHERE o.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
      GROUP BY to_char(o.order_date, 'YYYY-MM')
      ORDER BY month
      LIMIT $4`,
  },
  top_products: {
    title: "Top products",
    columns: ["rank", "product_code", "product", "category", "revenue", "units"],
    ranked: true,
    query: sql`
      SELECT p.product_code, p.name AS product, c.name AS category,
             sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS revenue,
             sum(i.quantity)::int AS units,
             (count(*) OVER ())::int AS total_rows
      FROM public.order_items AS i
      JOIN public.orders AS o ON o.org_id = i.org_id AND o.order_id = i.order_id
      JOIN public.products AS p ON p.org_id = i.org_id AND p.product_code = i.product_code
      JOIN public.categories AS c ON c.org_id = p.org_id AND c.category_code = p.category_code
      WHERE i.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
      GROUP BY p.product_code, p.name, c.name
      ORDER BY sum(i.quantity * i.unit_price) DESC, p.name, p.product_code
      LIMIT $4`,
  },
  best_customers: {
    title: "Best customers",
    columns: ["rank", "customer", "city", "spent", "orders"],
    ranked: true,
    query: sql`
      SELECT cu.name AS customer, cu.city,
             sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS spent,
             count(DISTINCT o.order_id)::int AS orders,
             (count(*) OVER ())::int AS total_rows
      FROM public.orders AS o
      JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
      JOIN public.customers AS cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
      WHERE o.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
      GROUP BY cu.customer_id, cu.name, cu.city
      ORDER BY sum(i.quantity * i.unit_price) DESC, cu.name, cu.customer_id
      LIMIT $4`,
  },
  revenue_by_category: {
    title: "Revenue by category",
    cap: 20,
    columns: ["category", "revenue", "share_percent"],
    query: sql`
      SELECT c.name AS category,
             sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS revenue,
             coalesce(round(100 * sum(i.quantity * i.unit_price)
               / nullif(sum(sum(i.quantity * i.unit_price)) OVER (), 0), 1), 0)::float8 AS share_percent,
             (count(*) OVER ())::int AS total_rows
      FROM public.order_items AS i
      JOIN public.orders AS o ON o.org_id = i.org_id AND o.order_id = i.order_id
      JOIN public.products AS p ON p.org_id = i.org_id AND p.product_code = i.product_code
      JOIN public.categories AS c ON c.org_id = p.org_id AND c.category_code = p.category_code
      WHERE i.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
      GROUP BY c.category_code, c.name
      ORDER BY sum(i.quantity * i.unit_price) DESC, c.name
      LIMIT $4`,
  },
  revenue_by_city: {
    title: "Revenue by city",
    cap: 20,
    columns: ["city", "revenue", "customers"],
    query: sql`
      SELECT cu.city,
             sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS revenue,
             count(DISTINCT cu.customer_id)::int AS customers,
             (count(*) OVER ())::int AS total_rows
      FROM public.orders AS o
      JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
      JOIN public.customers AS cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
      WHERE o.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
      GROUP BY cu.city
      ORDER BY sum(i.quantity * i.unit_price) DESC, cu.city
      LIMIT $4`,
  },
  average_order_value: {
    title: "Average order value",
    cap: 24,
    columns: ["month", "average_order", "orders"],
    summary: { average_order: "total_average_order", orders: "total_orders" },
    query: sql`
      WITH order_totals AS (
        SELECT o.order_id, o.order_date, sum(i.quantity * i.unit_price) AS total
        FROM public.orders AS o
        JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
        WHERE o.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
        GROUP BY o.order_id, o.order_date
      )
      SELECT to_char(order_date, 'YYYY-MM') AS month,
             round(avg(total), 2)::text AS average_order,
             count(*)::int AS orders,
             round(sum(sum(total)) OVER () / sum(count(*)) OVER (), 2)::text AS total_average_order,
             (sum(count(*)) OVER ())::int AS total_orders,
             (count(*) OVER ())::int AS total_rows
      FROM order_totals
      GROUP BY to_char(order_date, 'YYYY-MM')
      ORDER BY month
      LIMIT $4`,
  },
  repeat_customers: {
    title: "Repeat customers",
    columns: ["rank", "customer", "city", "orders", "spent"],
    ranked: true,
    empty: "No customer placed two or more orders in this period.",
    query: sql`
      SELECT cu.name AS customer, cu.city,
             count(DISTINCT o.order_id)::int AS orders,
             sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS spent,
             (count(*) OVER ())::int AS total_rows
      FROM public.orders AS o
      JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
      JOIN public.customers AS cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
      WHERE o.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
      GROUP BY cu.customer_id, cu.name, cu.city
      HAVING count(DISTINCT o.order_id) >= 2
      ORDER BY count(DISTINCT o.order_id) DESC, sum(i.quantity * i.unit_price) DESC, cu.name, cu.customer_id
      LIMIT $4`,
  },
  largest_orders: {
    title: "Largest orders",
    columns: ["rank", "order_id", "date", "customer", "total"],
    ranked: true,
    query: sql`
      SELECT o.order_id, to_char(o.order_date, 'YYYY-MM-DD') AS date, cu.name AS customer,
             sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS total,
             (count(*) OVER ())::int AS total_rows
      FROM public.orders AS o
      JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
      JOIN public.customers AS cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
      WHERE o.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
      GROUP BY o.order_id, o.order_date, cu.name
      ORDER BY sum(i.quantity * i.unit_price) DESC, cu.name, o.order_id
      LIMIT $4`,
  },
  unsold_products: {
    title: "Unsold products",
    cap: 20,
    columns: ["product_code", "product", "category", "list_price"],
    empty: "Every product in the catalog sold at least once in this period.",
    query: sql`
      SELECT p.product_code, p.name AS product, c.name AS category, p.list_price::text AS list_price,
             (count(*) OVER ())::int AS total_rows
      FROM public.products AS p
      JOIN public.categories AS c ON c.org_id = p.org_id AND c.category_code = p.category_code
      WHERE p.org_id = $1
        AND NOT EXISTS (
          SELECT 1
          FROM public.order_items AS i
          JOIN public.orders AS o ON o.org_id = i.org_id AND o.order_id = i.order_id
          WHERE i.org_id = p.org_id AND i.product_code = p.product_code
            AND o.order_date >= $2 AND o.order_date < $3)
      ORDER BY p.product_code
      LIMIT $4`,
  },
  price_paid_vs_catalog: {
    title: "Price paid vs catalog price",
    cap: 20,
    columns: ["product_code", "product", "lowest_paid", "highest_paid", "catalog_price"],
    query: sql`
      SELECT p.product_code, p.name AS product,
             min(i.unit_price)::text AS lowest_paid, max(i.unit_price)::text AS highest_paid,
             p.list_price::text AS catalog_price,
             (count(*) OVER ())::int AS total_rows
      FROM public.order_items AS i
      JOIN public.orders AS o ON o.org_id = i.org_id AND o.order_id = i.order_id
      JOIN public.products AS p ON p.org_id = i.org_id AND p.product_code = i.product_code
      WHERE i.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
      GROUP BY p.product_code, p.name, p.list_price
      ORDER BY p.product_code
      LIMIT $4`,
  },
};

/** The company's first and last order dates, which set the default period. */
export const COMPANY_DATES = sql`
  SELECT to_char(min(order_date), 'YYYY-MM-DD') AS first_order, to_char(max(order_date), 'YYYY-MM-DD') AS last_order
  FROM public.orders
  WHERE org_id = $1`;

export const NO_SALES_YET =
  "This company has no sales data yet, so there is nothing to answer from. (A new company gets the demo data with npm run db:seed.)";

/** Runs one question for the company of `db`, over the requested months. */
export async function answerQuestion(
  db: TenantDb,
  input: { question: Question; from_month?: string; to_month?: string; limit: number },
): Promise<BusinessAnswer> {
  const definition = DEFINITIONS[input.question];
  const base = { question: input.question, title: definition.title, currency: "PKR" as const, columns: definition.columns };

  const [range] = await db.query<{ first_order: string | null; last_order: string | null }>(COMPANY_DATES);
  if (range.first_order === null || range.last_order === null) {
    return {
      ...base,
      period: { from_month: input.from_month ?? null, to_month: input.to_month ?? null },
      rows: [],
      message: NO_SALES_YET,
    };
  }

  const period = resolvePeriod(input, { firstMonth: range.first_order.slice(0, 7), lastMonth: range.last_order.slice(0, 7) });
  const rowLimit = definition.ranked ? input.limit : (definition.cap ?? 20);
  const { rows, found } = await runQuestion(db, input.question, period, rowLimit);
  const answer: BusinessAnswer = { ...base, period: { from_month: period.fromMonth, to_month: period.toMonth }, rows };
  if (definition.summary !== undefined && found.length > 0) {
    answer.summary = Object.fromEntries(Object.entries(definition.summary).map(([field, column]) => [field, found[0][column]]));
  }
  const message = messageFor(definition, period, { first_order: range.first_order, last_order: range.last_order }, found, input.limit);
  if (message !== undefined) answer.message = message;
  return answer;
}

/**
 * Runs a question's fixed query over a period, listing at most `rowLimit` rows: the rows as the
 * tool returns them, and the rows as found, with their total_ columns. compare_designs uses it for
 * its normalized side, with a limit far above any list here.
 */
export async function runQuestion(
  db: TenantDb,
  question: Question,
  period: Period,
  rowLimit: number,
): Promise<{ columns: string[]; rows: Row[]; found: Record<string, Cell>[] }> {
  const definition = DEFINITIONS[question];
  const found = await db.query<Record<string, Cell>>(definition.query, period.firstDay, period.dayAfter, rowLimit);
  const rows = found.map((row, index) => {
    const shaped: Row = {};
    for (const column of definition.columns) shaped[column] = column === "rank" ? index + 1 : row[column];
    return shaped;
  });
  return { columns: definition.columns, rows, found };
}

/** The columns of a question's rows. */
export function columnsOf(question: Question): string[] {
  return DEFINITIONS[question].columns;
}

function messageFor(
  definition: Definition,
  period: Period,
  range: { first_order: string; last_order: string },
  found: Record<string, Cell>[],
  limit: number,
): string | undefined {
  // Orders only exist between the first and last order dates, so a period outside them has none.
  const outside = period.dayAfter <= range.first_order || period.firstDay > range.last_order;
  const noSales = `No sales in this period. This company's orders run from ${range.first_order} to ${range.last_order}, so ask about months in that range.`;
  if (outside) return noSales;
  if (found.length === 0) return definition.empty ?? noSales;
  const total = Number(found[0].total_rows);
  if (total > found.length) {
    const shown = `The list shows ${found.length} of ${total} rows.`;
    if (!definition.ranked) return `${shown} Narrow the period with from_month and to_month to see the rest.`;
    return limit < 20 ? `${shown} Raise limit, up to 20, to see more.` : shown;
  }
  return undefined;
}

// The sales summary (get_sales_summary, FR-013, research R11; contracts/mcp-tools.md).
//
// By month it runs monthly_revenue's query object as it is. By product and by customer it runs
// sibling queries with the same joins, filters and order as top_products and best_customers, plus
// the columns those questions don't have. So for the same period both tools always give the same
// numbers (SC-002). The overall total comes from one period-totals query, because adding up the
// orders per product would count an order with two products twice.

export const SUMMARY_GROUPINGS = ["month", "product", "customer"] as const;
export type SummaryGrouping = (typeof SUMMARY_GROUPINGS)[number];

export type MonthGroup = { month: string; revenue: string; orders: number; units: number };
export type ProductGroup = { product_code: string; product: string; category: string; revenue: string; orders: number; units: number };
export type CustomerGroup = { customer_id: number; customer: string; city: string; revenue: string; orders: number; units: number };
export type SummaryTotal = { revenue: string; orders: number; units: number };

/** What get_sales_summary returns (the output schema in src/tools/get-sales-summary.ts). */
export interface SalesSummary {
  group_by: SummaryGrouping;
  period: { from_month: string | null; to_month: string | null };
  currency: "PKR";
  groups: (MonthGroup | ProductGroup | CustomerGroup)[];
  total: SummaryTotal;
  groups_left_out: number;
  message?: string;
}

/** top_products' query, with each product's number of orders added. */
export const SUMMARY_BY_PRODUCT = sql`
  SELECT p.product_code, p.name AS product, c.name AS category,
         sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS revenue,
         count(DISTINCT o.order_id)::int AS orders,
         sum(i.quantity)::int AS units,
         (count(*) OVER ())::int AS total_rows
  FROM public.order_items AS i
  JOIN public.orders AS o ON o.org_id = i.org_id AND o.order_id = i.order_id
  JOIN public.products AS p ON p.org_id = i.org_id AND p.product_code = i.product_code
  JOIN public.categories AS c ON c.org_id = p.org_id AND c.category_code = p.category_code
  WHERE i.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
  GROUP BY p.product_code, p.name, c.name
  ORDER BY sum(i.quantity * i.unit_price) DESC, p.name, p.product_code
  LIMIT $4`;

/** best_customers' query, with each customer's number and units added. */
export const SUMMARY_BY_CUSTOMER = sql`
  SELECT cu.customer_id, cu.name AS customer, cu.city,
         sum(i.quantity * i.unit_price)::numeric(14, 2)::text AS revenue,
         count(DISTINCT o.order_id)::int AS orders,
         sum(i.quantity)::int AS units,
         (count(*) OVER ())::int AS total_rows
  FROM public.orders AS o
  JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
  JOIN public.customers AS cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
  WHERE o.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3
  GROUP BY cu.customer_id, cu.name, cu.city
  ORDER BY sum(i.quantity * i.unit_price) DESC, cu.name, cu.customer_id
  LIMIT $4`;

/** The whole period's revenue, orders and units, the same for every grouping. */
export const PERIOD_TOTALS = sql`
  SELECT coalesce(sum(i.quantity * i.unit_price), 0)::numeric(14, 2)::text AS revenue,
         count(DISTINCT o.order_id)::int AS orders,
         coalesce(sum(i.quantity), 0)::int AS units
  FROM public.orders AS o
  JOIN public.order_items AS i ON i.org_id = o.org_id AND i.order_id = o.order_id
  WHERE o.org_id = $1 AND o.order_date >= $2 AND o.order_date < $3`;

const GROUPINGS: Record<SummaryGrouping, { query: FixedSql; fields: string[]; name: [one: string, many: string] }> = {
  month: { query: DEFINITIONS.monthly_revenue.query, fields: ["month", "revenue", "orders", "units"], name: ["month", "months"] },
  product: {
    query: SUMMARY_BY_PRODUCT,
    fields: ["product_code", "product", "category", "revenue", "orders", "units"],
    name: ["product", "products"],
  },
  customer: {
    query: SUMMARY_BY_CUSTOMER,
    fields: ["customer_id", "customer", "city", "revenue", "orders", "units"],
    name: ["customer", "customers"],
  },
};

/** The most groups one summary lists. */
export const SUMMARY_MAX_LIMIT = 50;

const NO_TOTAL: SummaryTotal = { revenue: "0.00", orders: 0, units: 0 };

/**
 * The company's sales over the requested months, grouped by month, product or customer: at most
 * `limit` groups, the whole period's total, and how many groups were left out (counted with
 * count(*) OVER () before the limit). Exported for the query check (T056).
 */
export async function salesSummary(
  db: TenantDb,
  input: { group_by: SummaryGrouping; from_month?: string; to_month?: string; limit: number },
): Promise<SalesSummary> {
  const base = { group_by: input.group_by, currency: "PKR" as const };
  const [range] = await db.query<{ first_order: string | null; last_order: string | null }>(COMPANY_DATES);
  if (range.first_order === null || range.last_order === null) {
    return {
      ...base,
      period: { from_month: input.from_month ?? null, to_month: input.to_month ?? null },
      groups: [],
      total: NO_TOTAL,
      groups_left_out: 0,
      message: NO_SALES_YET,
    };
  }

  const period = resolvePeriod(input, { firstMonth: range.first_order.slice(0, 7), lastMonth: range.last_order.slice(0, 7) });
  const grouping = GROUPINGS[input.group_by];
  const found = await db.query<Record<string, Cell>>(grouping.query, period.firstDay, period.dayAfter, input.limit);
  const [total] = await db.query<SummaryTotal>(PERIOD_TOTALS, period.firstDay, period.dayAfter);
  const groups = found.map((row) => Object.fromEntries(grouping.fields.map((field) => [field, row[field]]))) as SalesSummary["groups"];
  const leftOut = found.length === 0 ? 0 : Number(found[0].total_rows) - found.length;

  const summary: SalesSummary = {
    ...base,
    period: { from_month: period.fromMonth, to_month: period.toMonth },
    groups,
    total,
    groups_left_out: leftOut,
  };
  if (groups.length === 0) {
    summary.message = `No sales in this period. This company's orders run from ${range.first_order} to ${range.last_order}, so ask about months in that range.`;
  } else if (leftOut > 0) {
    const [one, many] = grouping.name;
    const raise = input.limit < SUMMARY_MAX_LIMIT;
    summary.message =
      input.group_by === "month"
        ? `${leftOut} later ${leftOut === 1 ? `${one} was` : `${many} were`} left out. Give a later from_month${raise ? ", or raise limit up to 50," : ""} to see ${leftOut === 1 ? "it" : "them"}.`
        : `${leftOut} more ${leftOut === 1 ? `${one} was` : `${many} were`} left out.${raise ? " Raise limit, up to 50, to see more." : ""}`;
  }
  return summary;
}
