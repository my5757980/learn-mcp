// The parts of the dashboard. Each one is a query or two, and its answer written out as figures, bars or a table
// (src/screens/dashboard.ts). Stock and orders come from the same views as everywhere else, so the dashboard can't
// disagree with the stock table.

import type { DashboardPart } from "../screens/dashboard";
import type { PartName } from "../shared/dashboard-parts";
import { formatMoney } from "../shared/money";
import { ORDER_STATUS_WORDS, type OrderStatus } from "../shared/order-rules";
import { STOCK_WORDS } from "../shared/stock-rules";
import { countOf } from "../shared/text";
import { type Unit, formatQuantity, quantityOf } from "../shared/units";
import { type TenantDb, sql } from "../tenancy/db";
import { countStock, listStock } from "./stock";

/** What a part is made for: the period in days, and the label on amounts. */
interface Options {
  days: number;
  currency: string;
}

/** The most rows or bars in one part. What is left out is said in `about`, or added up in an "Others" bar. */
const MOST_ROWS = 10;
const MOST_BARS = 8;

type Part = (db: TenantDb, options: Options) => Promise<DashboardPart>;

/** The parts asked for, in that order. One after the other: they share one transaction, so one connection. */
export async function readParts(db: TenantDb, names: readonly PartName[], options: Options): Promise<DashboardPart[]> {
  const parts: DashboardPart[] = [];
  for (const name of names) parts.push(await READ[name](db, options));
  return parts;
}

const lastDays = (days: number) => `The last ${days} days`;

const STOCK_FIGURES = sql`
  SELECT count(*)::integer AS products,
         (count(*) FILTER (WHERE s.status = 'out'))::integer AS out,
         (count(*) FILTER (WHERE s.status = 'low'))::integer AS low,
         coalesce(sum(round(s.on_hand * s.unit_value, 2)), 0)::text AS value,
         (count(*) FILTER (WHERE s.on_hand > 0 AND s.unit_value IS NULL))::integer AS without_price
  FROM public.products p
  JOIN public.stock_levels s ON s.org_id = p.org_id AND s.product_code = p.product_code
  WHERE p.org_id = $1 AND p.active`;

const ORDER_FIGURES = sql`
  SELECT count(*)::integer AS open, coalesce(sum(total), 0)::text AS total,
         (count(*) FILTER (WHERE status = 'waiting_for_approval'))::integer AS waiting,
         (count(*) FILTER (WHERE status IN ('sent', 'partly_received') AND expected_on < (now() AT TIME ZONE 'UTC')::date))::integer AS late
  FROM public.purchase_order_states
  WHERE org_id = $1 AND status NOT IN ('received', 'cancelled')`;

const keyFigures: Part = async (db, { currency }) => {
  type Stock = { products: number; out: number; low: number; value: string; without_price: number };
  type Orders = { open: number; total: string; waiting: number; late: number };
  const [stock] = await db.query<Stock>(STOCK_FIGURES);
  const [orders] = await db.query<Orders>(ORDER_FIGURES);
  const { products, out, low, value, without_price } = stock!;
  const { open, total, waiting, late } = orders!;
  return {
    shape: "figures",
    part: "key_figures",
    title: "Key figures",
    about: "Right now",
    figures: [
      { label: "Products", value: formatQuantity(products), tone: "plain" },
      { label: "Out of stock", value: formatQuantity(out), tone: out > 0 ? "bad" : "plain" },
      { label: "Low", value: formatQuantity(low), tone: low > 0 ? "warning" : "plain" },
      {
        label: "Stock worth",
        value: formatMoney(value, currency),
        note: without_price === 0 ? "At the saved purchase prices" : `Without ${countOf(without_price, "product")} that ${without_price === 1 ? "has" : "have"} no price`,
        tone: "plain",
      },
      { label: "Open orders", value: formatQuantity(open), note: formatMoney(total, currency), tone: "plain" },
      { label: "Waiting for approval", value: formatQuantity(waiting), tone: waiting > 0 ? "warning" : "plain" },
      { label: "Late orders", value: formatQuantity(late), tone: late > 0 ? "bad" : "plain" },
    ],
  };
};

const lowStock: Part = async (db) => {
  const filter = { level: "low", includeRetired: false } as const;
  const { low, out } = await countStock(db, filter);
  const { rows } = await listStock(db, filter, { limit: MOST_ROWS });
  return {
    shape: "table",
    part: "low_stock",
    title: "Low or out of stock",
    about: low + out > rows.length ? `The ${rows.length} most urgent of ${low + out}` : "Right now",
    columns: [
      { label: "Product", number: false },
      { label: "In stock", number: true },
      { label: "On order", number: true },
      { label: "Days left", number: true },
      { label: "Level", number: false },
    ],
    rows: rows.map((row) => ({
      cells: [
        row.name,
        quantityOf(row.on_hand, row.unit),
        row.on_order === 0 ? "none" : formatQuantity(row.on_order),
        row.status === "out" ? "0" : row.days_left === null ? "not known" : formatQuantity(row.days_left),
        STOCK_WORDS[row.status],
      ],
      tone: row.status === "out" ? "bad" : "warning",
    })),
    empty: "Nothing is low or out of stock.",
  };
};

const OPEN_ORDERS = sql`
  SELECT o.order_number AS number, s.name AS supplier, o.status, o.total::text AS total,
         to_char(o.expected_on, 'YYYY-MM-DD') AS expected_on, due.late, count(*) OVER ()::integer AS orders
  FROM public.purchase_order_states o
  JOIN public.suppliers s ON s.org_id = o.org_id AND s.supplier_number = o.supplier_number
  CROSS JOIN LATERAL (
    SELECT o.status IN ('sent', 'partly_received') AND coalesce(o.expected_on < (now() AT TIME ZONE 'UTC')::date, false) AS late) AS due
  WHERE o.org_id = $1 AND o.status NOT IN ('received', 'cancelled')
  ORDER BY due.late DESC, o.status = 'waiting_for_approval' DESC, o.expected_on NULLS LAST, o.order_number
  LIMIT $2`;

const openOrders: Part = async (db, { currency }) => {
  type Row = { number: number; supplier: string; status: OrderStatus; total: string; expected_on: string | null; late: boolean; orders: number };
  const rows = await db.query<Row>(OPEN_ORDERS, MOST_ROWS);
  const orders = rows[0]?.orders ?? 0;
  return {
    shape: "table",
    part: "open_orders",
    title: "Open purchase orders",
    about: orders > rows.length ? `${rows.length} of ${orders}, late ones first` : "Right now, late ones first",
    columns: [
      { label: "Order", number: true },
      { label: "Supplier", number: false },
      { label: "Where it stands", number: false },
      { label: "Total", number: true },
      { label: "Expected", number: false },
    ],
    rows: rows.map((row) => ({
      cells: [
        String(row.number),
        row.supplier,
        ORDER_STATUS_WORDS[row.status],
        formatMoney(row.total, currency),
        row.expected_on === null ? "no day yet" : row.late ? `${row.expected_on}, late` : row.expected_on,
      ],
      tone: row.late ? "bad" : row.status === "waiting_for_approval" ? "warning" : "plain",
    })),
    empty: "No purchase order is open.",
  };
};

/** An amount with the name it belongs to, as the bar queries return it, the largest first. */
type Amount = { label: string; amount: string; size: number };

/** Bars for the largest amounts, and one for what the others add up to. */
function barsOf(rows: Amount[], currency: string): { label: string; size: number; value: string }[] {
  const shown = rows.length > MOST_BARS ? rows.slice(0, MOST_BARS - 1) : rows;
  const bars = shown.map(({ label, amount, size }) => ({ label, size, value: formatMoney(amount, currency) }));
  const rest = rows.slice(shown.length);
  if (rest.length > 0) {
    // Cents as whole numbers, so that adding them up is exact.
    const cents = rest.reduce((sum, row) => sum + Math.round(row.size * 100), 0);
    bars.push({ label: `${rest.length} others`, size: cents / 100, value: formatMoney((cents / 100).toFixed(2), currency) });
  }
  return bars;
}

const VALUE_BY_CATEGORY = sql`
  SELECT coalesce(c.name, 'No category') AS label,
         sum(round(s.on_hand * s.unit_value, 2))::text AS amount, sum(round(s.on_hand * s.unit_value, 2))::float8 AS size
  FROM public.products p
  JOIN public.stock_levels s ON s.org_id = p.org_id AND s.product_code = p.product_code
  LEFT JOIN public.categories c ON c.org_id = p.org_id AND c.category_number = p.category_number
  WHERE p.org_id = $1 AND p.active AND s.on_hand > 0 AND s.unit_value IS NOT NULL
  GROUP BY c.name
  ORDER BY size DESC, label`;

const stockValueByCategory: Part = async (db, { currency }) => ({
  shape: "bars",
  part: "stock_value_by_category",
  title: "Stock worth, by category",
  about: "Right now, at the saved purchase prices. Products without a price are left out",
  bars: barsOf(await db.query<Amount>(VALUE_BY_CATEGORY), currency),
  empty: "Nothing in stock has a saved price.",
});

/** What went out, as the view stock_levels counts use: sold and used, less returns, with what a count found missing. */
const FAST_MOVERS = sql`
  SELECT p.name AS label, p.unit, gone.quantity::float8 AS quantity,
         round(gone.quantity * s.unit_value, 2)::text AS amount, coalesce(round(gone.quantity * s.unit_value, 2), 0)::float8 AS size
  FROM (
    SELECT m.org_id, m.product_code, -sum(m.quantity) AS quantity
    FROM public.stock_movements m
    WHERE m.org_id = $1 AND m.recorded_at > now() - make_interval(days => $2::integer)
      AND (m.reason IN ('sold', 'used', 'returned_by_customer') OR (m.reason = 'count' AND m.quantity < 0))
    GROUP BY m.org_id, m.product_code
  ) gone
  JOIN public.products p ON p.org_id = gone.org_id AND p.product_code = gone.product_code
  JOIN public.stock_levels s ON s.org_id = gone.org_id AND s.product_code = gone.product_code
  WHERE gone.quantity > 0
  ORDER BY size DESC, gone.quantity DESC, label
  LIMIT $3`;

const fastMovers: Part = async (db, { days, currency }) => {
  type Row = { label: string; unit: Unit; quantity: number; amount: string | null; size: number };
  const rows = await db.query<Row>(FAST_MOVERS, days, MOST_BARS);
  return {
    shape: "bars",
    part: "fast_movers",
    title: "What moves most",
    about: `${lastDays(days)}, by what it cost. Sold, used, and missing in a count`,
    bars: rows.map(({ label, unit, quantity, amount, size }) => ({
      label,
      size,
      value: amount === null ? "no saved price" : formatMoney(amount, currency),
      note: quantityOf(quantity, unit),
    })),
    empty: "Nothing that was sold or used is recorded in this period.",
  };
};

/** In stock since before the period, and nothing went out in it. */
const SLOW_MOVERS = sql`
  SELECT p.name, p.unit, s.on_hand::float8 AS on_hand, round(s.on_hand * s.unit_value, 2)::text AS amount,
         to_char(moved.last_out AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS last_out, count(*) OVER ()::integer AS products
  FROM public.products p
  JOIN public.stock_levels s ON s.org_id = p.org_id AND s.product_code = p.product_code
  CROSS JOIN LATERAL (
    SELECT min(m.recorded_at) AS first_seen,
           max(m.recorded_at) FILTER (WHERE m.reason IN ('sold', 'used') OR (m.reason = 'count' AND m.quantity < 0)) AS last_out
    FROM public.stock_movements m
    WHERE m.org_id = p.org_id AND m.product_code = p.product_code) AS moved
  WHERE p.org_id = $1 AND p.active AND s.on_hand > 0
    AND moved.first_seen <= now() - make_interval(days => $2::integer)
    AND coalesce(moved.last_out <= now() - make_interval(days => $2::integer), true)
  ORDER BY round(s.on_hand * s.unit_value, 2) DESC NULLS LAST, lower(p.name)
  LIMIT $3`;

const slowMovers: Part = async (db, { days, currency }) => {
  type Row = { name: string; unit: Unit; on_hand: number; amount: string | null; last_out: string | null; products: number };
  const rows = await db.query<Row>(SLOW_MOVERS, days, MOST_ROWS);
  const products = rows[0]?.products ?? 0;
  return {
    shape: "table",
    part: "slow_movers",
    title: "In stock, not moving",
    about: `Nothing sold or used in ${days} days${products > rows.length ? `. The ${rows.length} worth most, of ${products}` : ""}`,
    columns: [
      { label: "Product", number: false },
      { label: "In stock", number: true },
      { label: "Worth", number: true },
      { label: "Last went out", number: false },
    ],
    rows: rows.map((row) => ({
      cells: [
        row.name,
        quantityOf(row.on_hand, row.unit),
        row.amount === null ? "no price" : formatMoney(row.amount, currency),
        row.last_out ?? "never",
      ],
      tone: "plain",
    })),
    empty: "Everything in stock has moved, or hasn't been here that long.",
  };
};

const SPEND_BY_SUPPLIER = sql`
  SELECT s.name AS label, sum(round(m.quantity * l.unit_price, 2))::text AS amount, sum(round(m.quantity * l.unit_price, 2))::float8 AS size
  FROM public.stock_movements m
  JOIN public.purchase_order_lines l ON l.org_id = m.org_id AND l.order_number = m.order_number AND l.product_code = m.product_code
  JOIN public.purchase_orders o ON o.org_id = m.org_id AND o.order_number = m.order_number
  JOIN public.suppliers s ON s.org_id = o.org_id AND s.supplier_number = o.supplier_number
  WHERE m.org_id = $1 AND m.reason = 'received' AND m.recorded_at > now() - make_interval(days => $2::integer)
  GROUP BY s.supplier_number, s.name
  ORDER BY size DESC, label`;

const spendBySupplier: Part = async (db, { days, currency }) => ({
  shape: "bars",
  part: "spend_by_supplier",
  title: "Goods received, by supplier",
  about: `${lastDays(days)}, at the prices agreed. What was bought without an order isn't in it`,
  bars: barsOf(await db.query<Amount>(SPEND_BY_SUPPLIER, days), currency),
  empty: "No goods came in against an order in this period.",
});

const LOSSES = sql`
  SELECT p.name, p.unit, gone.damaged::float8 AS damaged, gone.lost::float8 AS lost,
         round((gone.damaged + gone.lost) * s.unit_value, 2)::text AS amount, count(*) OVER ()::integer AS products
  FROM (
    SELECT m.org_id, m.product_code,
           coalesce(-sum(m.quantity) FILTER (WHERE m.reason = 'damaged'), 0) AS damaged,
           coalesce(-sum(m.quantity) FILTER (WHERE m.reason = 'lost'), 0) AS lost
    FROM public.stock_movements m
    WHERE m.org_id = $1 AND m.reason IN ('damaged', 'lost') AND m.recorded_at > now() - make_interval(days => $2::integer)
    GROUP BY m.org_id, m.product_code
  ) gone
  JOIN public.products p ON p.org_id = gone.org_id AND p.product_code = gone.product_code
  JOIN public.stock_levels s ON s.org_id = gone.org_id AND s.product_code = gone.product_code
  ORDER BY round((gone.damaged + gone.lost) * s.unit_value, 2) DESC NULLS LAST, lower(p.name)
  LIMIT $3`;

const losses: Part = async (db, { days, currency }) => {
  type Row = { name: string; unit: Unit; damaged: number; lost: number; amount: string | null; products: number };
  const rows = await db.query<Row>(LOSSES, days, MOST_ROWS);
  const products = rows[0]?.products ?? 0;
  return {
    shape: "table",
    part: "losses",
    title: "Damaged or lost",
    about: `${lastDays(days)}, as it was recorded${products > rows.length ? `. The ${rows.length} that cost most, of ${products}` : ""}`,
    columns: [
      { label: "Product", number: false },
      { label: "Damaged", number: true },
      { label: "Lost", number: true },
      { label: "Cost", number: true },
    ],
    rows: rows.map((row) => ({
      cells: [
        row.name,
        row.damaged === 0 ? "none" : quantityOf(row.damaged, row.unit),
        row.lost === 0 ? "none" : quantityOf(row.lost, row.unit),
        row.amount === null ? "no price" : formatMoney(row.amount, currency),
      ],
      tone: "plain",
    })),
    empty: "Nothing was recorded as damaged or lost in this period.",
  };
};

const READ: Readonly<Record<PartName, Part>> = {
  key_figures: keyFigures,
  low_stock: lowStock,
  open_orders: openOrders,
  stock_value_by_category: stockValueByCategory,
  fast_movers: fastMovers,
  slow_movers: slowMovers,
  spend_by_supplier: spendBySupplier,
  losses,
};
