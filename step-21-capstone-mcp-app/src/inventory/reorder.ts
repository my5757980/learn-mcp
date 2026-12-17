// What to order, and from whom. The quantity is the view's `to_order`: up to the product's target, less what is in
// stock and less what is already on open orders, so the same thing isn't ordered twice. The supplier is the product's
// usual one, or else the one with the lowest saved price.

import type { StockStatus } from "../shared/stock-rules";
import type { Unit } from "../shared/units";
import { type TenantDb, sql } from "../tenancy/db";

/** One product on the form. */
export interface ReorderLine extends Record<string, unknown> {
  code: string;
  name: string;
  unit: Unit;
  status: StockStatus;
  on_hand: number;
  on_order: number;
  reorder_level: number | null;
  target_level: number | null;
  days_left: number | null;
  /** What is suggested. Null when the product has no target. */
  suggested: number | null;
  /** The supplier's saved price, or null when there is none. */
  unit_price: string | null;
}

/** The products to order from one supplier. */
export interface ReorderGroup {
  supplier: { number: number; name: string; minimum_order: string; delivery_days: number | null };
  lines: ReorderLine[];
}

/**
 * Products that are low or out and not yet on order up to their target, or exactly the products asked for. With a
 * supplier, theirs only: the ones they are usual for or have a price for. A supplier and products together are taken at
 * their word: each of those products from that supplier, with or without a saved price.
 */
const TO_ORDER = sql`
  SELECT p.product_code AS code, p.name, p.unit, s.status, s.on_hand::float8 AS on_hand, s.on_order::float8 AS on_order,
         p.reorder_level::float8 AS reorder_level, p.target_level::float8 AS target_level, s.days_left,
         s.to_order::float8 AS suggested,
         chosen.supplier_number, chosen.name AS supplier_name, chosen.minimum_order::text AS minimum_order, chosen.delivery_days,
         chosen.unit_price::text AS unit_price
  FROM public.products p
  JOIN public.stock_levels s ON s.org_id = p.org_id AND s.product_code = p.product_code
  LEFT JOIN LATERAL (
    SELECT u.supplier_number, u.name, u.minimum_order, u.delivery_days, sp.unit_price
    FROM public.suppliers u
    LEFT JOIN public.supplier_prices sp
           ON sp.org_id = u.org_id AND sp.supplier_number = u.supplier_number AND sp.product_code = p.product_code
    WHERE u.org_id = p.org_id AND u.active
      AND (u.supplier_number = p.usual_supplier OR sp.unit_price IS NOT NULL
           OR ($2::integer IS NOT NULL AND $3::text[] IS NOT NULL))
      AND ($2::integer IS NULL OR u.supplier_number = $2)
    ORDER BY (u.supplier_number IS NOT DISTINCT FROM p.usual_supplier) DESC, sp.unit_price, u.supplier_number
    LIMIT 1) AS chosen ON true
  WHERE p.org_id = $1 AND p.active
    AND ($2::integer IS NULL OR chosen.supplier_number IS NOT NULL)
    AND CASE WHEN $3::text[] IS NULL THEN s.status <> 'ok' AND coalesce(s.to_order, 1) > 0
             ELSE p.product_code = ANY ($3) END
  ORDER BY CASE s.status WHEN 'out' THEN 0 WHEN 'low' THEN 1 ELSE 2 END, lower(p.name), p.product_code
  LIMIT $4`;

/** The products to order, by supplier in the order of their numbers, and the ones that nobody is saved for. */
export async function suggestOrders(
  db: TenantDb,
  options: { supplierNumber?: number | undefined; codes?: string[] | undefined; limit: number },
): Promise<{ groups: ReorderGroup[]; without_supplier: ReorderLine[]; more: boolean }> {
  type Row = ReorderLine & {
    supplier_number: number | null;
    supplier_name: string;
    minimum_order: string;
    delivery_days: number | null;
  };
  const found = await db.query<Row>(TO_ORDER, options.supplierNumber ?? null, options.codes ?? null, options.limit + 1);
  const groups = new Map<number, ReorderGroup>();
  const without_supplier: ReorderLine[] = [];
  for (const { supplier_number, supplier_name, minimum_order, delivery_days, ...line } of found.slice(0, options.limit)) {
    if (supplier_number === null) {
      without_supplier.push(line as ReorderLine);
      continue;
    }
    let group = groups.get(supplier_number);
    if (group === undefined) {
      group = { supplier: { number: supplier_number, name: supplier_name, minimum_order, delivery_days }, lines: [] };
      groups.set(supplier_number, group);
    }
    group.lines.push(line as ReorderLine);
  }
  const bySupplier = [...groups.values()].sort((a, b) => a.supplier.number - b.supplier.number);
  return { groups: bySupplier, without_supplier, more: found.length > options.limit };
}
