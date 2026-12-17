// How much there is. Everything here comes from the view stock_levels (db/migrations/0005_stock.sql), the one place
// that says what "in stock", "low" and "days left" mean.

import { z } from "zod";
import { containsPattern } from "../shared/text";
import type { StockStatus } from "../shared/stock-rules";
import type { Unit } from "../shared/units";
import { type TenantDb, sql } from "../tenancy/db";
import { readCursor, writeCursor } from "../shared/cursor";

/** A product with its stock. */
export interface StockRow extends Record<string, unknown> {
  code: string;
  name: string;
  category: string | null;
  unit: Unit;
  active: boolean;
  status: StockStatus;
  on_hand: number;
  on_order: number;
  reorder_level: number | null;
  target_level: number | null;
  /** How much goes in a day, over the last 28 days. Null with less than a week of history. */
  use_per_day: number | null;
  days_left: number | null;
  /** What to order to fill up to the target, less what is on its way. Null without a target. */
  to_order: number | null;
  last_counted_on: string | null;
  /** What it is worth at the usual supplier's price, or the lowest saved one. Null without a price. */
  value: string | null;
  usual_supplier: string | null;
}

/** Which products to list. */
export interface StockFilter {
  /** Every word must be in the name, the code, another name or the category. */
  search?: string | undefined;
  /** "low": at or below the reorder level, with the ones that ran out. "out": nothing left. */
  level: "all" | "low" | "out";
  category?: string | undefined;
  supplierNumber?: number | undefined;
  includeRetired: boolean;
}

/** How many products match, and how many of them are low or out. */
export interface StockCounts extends Record<string, unknown> {
  products: number;
  low: number;
  out: number;
}

const PAGE_OF_STOCK = sql`
  SELECT p.product_code AS code, p.name, c.name AS category, p.unit, p.active, s.status,
         s.on_hand::float8 AS on_hand, s.on_order::float8 AS on_order,
         p.reorder_level::float8 AS reorder_level, p.target_level::float8 AS target_level,
         s.use_per_day::float8 AS use_per_day, s.days_left, s.to_order::float8 AS to_order,
         to_char(s.last_count_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS last_counted_on,
         round(s.on_hand * s.unit_value, 2)::text AS value,
         u.name AS usual_supplier,
         ranked.rank, lower(p.name) AS sort_name
  FROM public.products p
  JOIN public.stock_levels s ON s.org_id = p.org_id AND s.product_code = p.product_code
  LEFT JOIN public.categories c ON c.org_id = p.org_id AND c.category_number = p.category_number
  LEFT JOIN public.suppliers u ON u.org_id = p.org_id AND u.supplier_number = p.usual_supplier
  CROSS JOIN LATERAL (SELECT CASE s.status WHEN 'out' THEN 0 WHEN 'low' THEN 1 ELSE 2 END AS rank) AS ranked
  WHERE p.org_id = $1
    AND (p.active OR $2)
    AND ($3 = 'all' OR s.status = 'out' OR ($3 = 'low' AND s.status = 'low'))
    AND ($4::text IS NULL OR lower(c.name) = lower($4))
    AND ($5::integer IS NULL OR p.usual_supplier = $5 OR EXISTS (
          SELECT FROM public.supplier_prices sp
           WHERE sp.org_id = p.org_id AND sp.product_code = p.product_code AND sp.supplier_number = $5))
    AND NOT EXISTS (
          SELECT FROM unnest($6::text[]) AS word
           WHERE NOT (p.name ILIKE word OR p.product_code ILIKE word OR coalesce(c.name ILIKE word, false) OR EXISTS (
             SELECT FROM public.product_names n
              WHERE n.org_id = p.org_id AND n.product_code = p.product_code AND n.name ILIKE word)))
    AND ($7::integer IS NULL OR (ranked.rank, lower(p.name), p.product_code) > ($7, $8::text, $9::text))
  ORDER BY ranked.rank, lower(p.name), p.product_code
  LIMIT $10`;

const COUNTS_OF_STOCK = sql`
  SELECT count(*)::integer AS products,
         (count(*) FILTER (WHERE s.status = 'low'))::integer AS low,
         (count(*) FILTER (WHERE s.status = 'out'))::integer AS out
  FROM public.products p
  JOIN public.stock_levels s ON s.org_id = p.org_id AND s.product_code = p.product_code
  LEFT JOIN public.categories c ON c.org_id = p.org_id AND c.category_number = p.category_number
  WHERE p.org_id = $1
    AND (p.active OR $2)
    AND ($3::text IS NULL OR lower(c.name) = lower($3))
    AND ($4::integer IS NULL OR p.usual_supplier = $4 OR EXISTS (
          SELECT FROM public.supplier_prices sp
           WHERE sp.org_id = p.org_id AND sp.product_code = p.product_code AND sp.supplier_number = $4))
    AND NOT EXISTS (
          SELECT FROM unnest($5::text[]) AS word
           WHERE NOT (p.name ILIKE word OR p.product_code ILIKE word OR coalesce(c.name ILIKE word, false) OR EXISTS (
             SELECT FROM public.product_names n
              WHERE n.org_id = p.org_id AND n.product_code = p.product_code AND n.name ILIKE word)))`;

/** Where a page of stock ended: how urgent the last product was, its name and its code. */
const StockPosition = z.tuple([z.int().min(0).max(2), z.string().max(240), z.string().max(24)]);

/** One page of products: the ones that ran out first, then the low ones, then the rest, each by name. */
export async function listStock(
  db: TenantDb,
  filter: StockFilter,
  page: { cursor?: string | undefined; limit: number },
): Promise<{ rows: StockRow[]; next: string | undefined }> {
  const [rank, name, code] = page.cursor === undefined ? [null, null, null] : readCursor(page.cursor, StockPosition);
  const found = await db.query<StockRow & { rank: number; sort_name: string }>(
    PAGE_OF_STOCK,
    filter.includeRetired,
    filter.level,
    filter.category ?? null,
    filter.supplierNumber ?? null,
    searchWords(filter.search),
    rank,
    name,
    code,
    page.limit + 1,
  );
  const rows = found.slice(0, page.limit);
  const last = rows.at(-1);
  const next = found.length > page.limit && last !== undefined ? writeCursor([last.rank, last.sort_name, last.code]) : undefined;
  return { rows: rows.map(({ rank: _rank, sort_name: _name, ...row }) => row as StockRow), next };
}

/** How many products the filter finds, whatever their level, and how many of them are low or out. */
export async function countStock(db: TenantDb, filter: StockFilter): Promise<StockCounts> {
  const [counts] = await db.query<StockCounts>(
    COUNTS_OF_STOCK,
    filter.includeRetired,
    filter.category ?? null,
    filter.supplierNumber ?? null,
    searchWords(filter.search),
  );
  return counts!;
}

/** The words of a search as ILIKE patterns. No search is no words, which every product matches. */
function searchWords(search: string | undefined): string[] {
  return search === undefined ? [] : search.split(" ").map(containsPattern);
}

const STOCK_OF = sql`
  SELECT p.product_code AS code, p.name, c.name AS category, p.unit, p.active, s.status,
         s.on_hand::float8 AS on_hand, s.on_order::float8 AS on_order,
         p.reorder_level::float8 AS reorder_level, p.target_level::float8 AS target_level,
         s.use_per_day::float8 AS use_per_day, s.days_left, s.to_order::float8 AS to_order,
         to_char(s.last_count_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS last_counted_on,
         round(s.on_hand * s.unit_value, 2)::text AS value,
         u.name AS usual_supplier
  FROM unnest($2::text[]) WITH ORDINALITY AS given(code, position)
  JOIN public.products p ON p.org_id = $1 AND p.product_code = given.code
  JOIN public.stock_levels s ON s.org_id = p.org_id AND s.product_code = p.product_code
  LEFT JOIN public.categories c ON c.org_id = p.org_id AND c.category_number = p.category_number
  LEFT JOIN public.suppliers u ON u.org_id = p.org_id AND u.supplier_number = p.usual_supplier
  ORDER BY given.position`;

/** The stock of these products, by code, in the order given. */
export async function stockOf(db: TenantDb, codes: string[]): Promise<StockRow[]> {
  return db.query<StockRow>(STOCK_OF, codes);
}
