// Who the company buys from, and what they charge.

import { Refusal } from "../refusal";
import { asData, containsPattern } from "../shared/text";
import type { Unit } from "../shared/units";
import { type TenantDb, sql } from "../tenancy/db";
import { lockNaming } from "./locks";

export interface Supplier extends Record<string, unknown> {
  number: number;
  name: string;
  phone: string | null;
  delivery_days: number | null;
  minimum_order: string;
  payment_days: number;
  note: string | null;
  active: boolean;
}

/** A supplier as other answers name it. */
export interface SupplierName {
  number: number;
  name: string;
}

const FIND_SUPPLIER = sql`
  SELECT supplier_number AS number, name, phone, delivery_days, minimum_order::text AS minimum_order, payment_days, note, active
  FROM public.suppliers
  WHERE org_id = $1 AND (supplier_number = $2 OR lower(name) = lower($3))`;

const CLOSE_SUPPLIERS = sql`
  SELECT supplier_number AS number, name FROM public.suppliers
  WHERE org_id = $1 AND active AND name ILIKE ANY ($2::text[])
  ORDER BY lower(name) LIMIT 5`;

/** The same company's suppliers count in whole numbers; anything else in the argument is a name. */
const NUMBER = /^\d{1,9}$/;

/**
 * The supplier that `ref` names: a number, or an exact name whatever its capitals. An unknown one is refused with
 * the close ones, and nothing is guessed.
 */
export async function findSupplier(db: TenantDb, ref: string): Promise<Supplier> {
  const found = await db.query<Supplier>(FIND_SUPPLIER, NUMBER.test(ref) ? Number(ref) : null, ref);
  if (found.length === 1) return found[0]!;
  if (found.length > 1) throw new Refusal(`"${ref}" is one supplier's number and another one's name. Use the number of the one you mean.`);
  const words = ref.split(" ").filter((word) => word.length >= 2);
  const close = await db.query<{ number: number; name: string }>(CLOSE_SUPPLIERS, words.map(containsPattern));
  throw new Refusal(
    `No supplier here is called ${asData(ref)}. ` +
      (close.length === 0
        ? "list_suppliers shows them all."
        : `Close ones: ${close.map((supplier) => `${supplier.number} ${asData(supplier.name)}`).join(", ")}. Nothing was changed.`),
  );
}

/** The same, for something new: a retired supplier can't get a new order or become a usual one. */
export async function findActiveSupplier(db: TenantDb, ref: string): Promise<Supplier> {
  const supplier = await findSupplier(db, ref);
  if (!supplier.active) {
    throw new Refusal(`${asData(supplier.name)} is retired. A manager can bring them back with update_supplier.`);
  }
  return supplier;
}

const LOOK_UP_SUPPLIERS = sql`
  SELECT given.ref, s.supplier_number AS number, s.name, s.active
  FROM (SELECT DISTINCT unnest($2::text[]) AS ref) AS given
  JOIN public.suppliers s ON s.org_id = $1
   AND (lower(s.name) = lower(given.ref) OR s.supplier_number = CASE WHEN given.ref ~ '^[0-9]{1,9}$' THEN given.ref::integer END)`;

/** The number of the active supplier that a reference names, or why there is none. */
export type LookedUpSupplier = { number: number; problem?: never } | { problem: string; number?: never };

/** Looks up many references at once, each a number or an exact name, as findActiveSupplier does for one. */
export async function lookUpSuppliers(db: TenantDb, refs: string[]): Promise<(ref: string) => LookedUpSupplier> {
  const rows = refs.length === 0 ? [] : await db.query<{ ref: string; number: number; name: string; active: boolean }>(LOOK_UP_SUPPLIERS, refs);
  const hits = Map.groupBy(rows, (row) => row.ref);
  return (ref) => {
    const [hit, ...others] = hits.get(ref) ?? [];
    if (hit === undefined) return { problem: `No supplier here is called ${asData(ref)}. Add them first with add_supplier.` };
    if (others.length > 0) return { problem: `${asData(ref)} is one supplier's number and another one's name. Use the number of the one you mean.` };
    if (!hit.active) return { problem: `${asData(hit.name)} is retired. A manager can bring them back with update_supplier.` };
    return { number: hit.number };
  };
}

/** A supplier in the list, with what makes them worth choosing. */
export interface SupplierRow extends Supplier {
  products: number;
  open_orders: number;
}

const LIST_SUPPLIERS = sql`
  SELECT s.supplier_number AS number, s.name, s.phone, s.delivery_days, s.minimum_order::text AS minimum_order,
         s.payment_days, s.note, s.active,
         (SELECT count(*)::integer FROM public.supplier_prices p
           WHERE p.org_id = s.org_id AND p.supplier_number = s.supplier_number) AS products,
         (SELECT count(*)::integer FROM public.purchase_order_states o
           WHERE o.org_id = s.org_id AND o.supplier_number = s.supplier_number
             AND o.status NOT IN ('received', 'cancelled')) AS open_orders
  FROM public.suppliers s
  WHERE s.org_id = $1 AND (s.active OR $2) AND s.supplier_number > $3
  ORDER BY s.supplier_number
  LIMIT $4`;

/** The suppliers in the order of their numbers, after `after`. Asks for one more than `limit`, to know if more follow. */
export async function listSuppliers(db: TenantDb, options: { includeRetired: boolean; after: number; limit: number }): Promise<SupplierRow[]> {
  return db.query<SupplierRow & Record<string, unknown>>(LIST_SUPPLIERS, options.includeRetired, options.after, options.limit + 1);
}

/** What a supplier charges for one product. */
export interface SupplierPrice extends Record<string, unknown> {
  code: string;
  name: string;
  unit: Unit;
  unit_price: string;
  since: string;
}

const PRICES_OF_SUPPLIER = sql`
  SELECT p.product_code AS code, p.name, p.unit, sp.unit_price::text AS unit_price, to_char(sp.since AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS since
  FROM public.supplier_prices sp
  JOIN public.products p ON p.org_id = sp.org_id AND p.product_code = sp.product_code
  WHERE sp.org_id = $1 AND sp.supplier_number = $2 AND p.active
  ORDER BY lower(p.name), p.product_code
  LIMIT $3`;

/** What the supplier charges, by product name. */
export async function pricesOf(db: TenantDb, supplierNumber: number, limit: number): Promise<SupplierPrice[]> {
  return db.query<SupplierPrice>(PRICES_OF_SUPPLIER, supplierNumber, limit);
}

/** What can be said about a supplier. A field left out takes its default, or keeps its value in an update. */
export interface SupplierDetails {
  name?: string | undefined;
  phone?: string | null | undefined;
  delivery_days?: number | null | undefined;
  minimum_order?: string | undefined;
  payment_days?: number | undefined;
  note?: string | null | undefined;
  active?: boolean | undefined;
}

const NAME_TAKEN = sql`
  SELECT supplier_number AS number, active FROM public.suppliers
  WHERE org_id = $1 AND lower(name) = lower($2) AND supplier_number IS DISTINCT FROM $3`;

const ADD_SUPPLIER = sql`
  INSERT INTO public.suppliers (org_id, supplier_number, name, phone, delivery_days, minimum_order, payment_days, note)
  SELECT $1, coalesce(max(supplier_number), 0) + 1, $2, $3, $4::integer, coalesce($5::numeric, 0), coalesce($6::integer, 0), $7
  FROM public.suppliers WHERE org_id = $1
  RETURNING supplier_number AS number`;

/** Refuses a name that another supplier of the company has. Call it with the suppliers' naming lock held. */
async function checkNameIsFree(db: TenantDb, name: string, exceptNumber: number | null): Promise<void> {
  const [taken] = await db.query<{ number: number; active: boolean }>(NAME_TAKEN, name, exceptNumber);
  if (taken === undefined) return;
  throw new Refusal(
    `Supplier ${taken.number} is already called ${asData(name)}${taken.active ? "" : " (retired)"}. ` +
      "Change that one with update_supplier, or use another name.",
  );
}

/** Adds a supplier, with the company's next supplier number. */
export async function addSupplier(db: TenantDb, details: SupplierDetails & { name: string }): Promise<Supplier> {
  await lockNaming(db, "suppliers");
  await checkNameIsFree(db, details.name, null);
  const [added] = await db.query<{ number: number }>(
    ADD_SUPPLIER,
    details.name,
    details.phone ?? null,
    details.delivery_days ?? null,
    details.minimum_order ?? null,
    details.payment_days ?? null,
    details.note ?? null,
  );
  return findSupplier(db, String(added!.number));
}

const OPEN_ORDERS_OF_SUPPLIER = sql`
  SELECT order_number AS number FROM public.purchase_order_states
  WHERE org_id = $1 AND supplier_number = $2 AND status NOT IN ('received', 'cancelled')
  ORDER BY order_number`;

const SAVE_SUPPLIER = sql`
  UPDATE public.suppliers
  SET name = $3, phone = $4, delivery_days = $5::integer, minimum_order = $6::numeric, payment_days = $7::integer, note = $8, active = $9
  WHERE org_id = $1 AND supplier_number = $2`;

/** Changes the fields given. A supplier with open orders can't be retired: their goods are still coming. */
export async function updateSupplier(db: TenantDb, ref: string, changes: SupplierDetails): Promise<Supplier> {
  await lockNaming(db, "suppliers");
  const before = await findSupplier(db, ref);
  if (changes.name !== undefined) await checkNameIsFree(db, changes.name, before.number);
  if (changes.active === false && before.active) {
    const open = await db.query<{ number: number }>(OPEN_ORDERS_OF_SUPPLIER, before.number);
    if (open.length > 0) {
      throw new Refusal(
        `${asData(before.name)} still has open orders (${open.map((order) => order.number).join(", ")}), so they can't be retired yet. Nothing was changed.`,
      );
    }
  }
  const after = { ...before, ...withoutUndefined(changes) };
  await db.query(
    SAVE_SUPPLIER,
    before.number,
    after.name,
    after.phone,
    after.delivery_days,
    after.minimum_order,
    after.payment_days,
    after.note,
    after.active,
  );
  return findSupplier(db, String(before.number));
}

/** The fields that were given. A null stays: it clears the field. */
export function withoutUndefined<T extends object>(fields: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };
}

const SAVE_PRICES = sql`
  INSERT INTO public.supplier_prices AS sp (org_id, supplier_number, product_code, unit_price)
  SELECT $1, $2, line.code, line.unit_price
  FROM unnest($3::text[], $4::numeric[]) AS line(code, unit_price)
  ON CONFLICT (org_id, supplier_number, product_code) DO UPDATE
    SET unit_price = EXCLUDED.unit_price, since = now()
    WHERE sp.unit_price <> EXCLUDED.unit_price`;

const REMOVE_PRICES = sql`
  DELETE FROM public.supplier_prices WHERE org_id = $1 AND supplier_number = $2 AND product_code = ANY ($3::text[])`;

/**
 * Saves what the supplier charges for these products; a null price takes the product off their list. A price that
 * didn't change keeps its date.
 */
export async function savePrices(db: TenantDb, supplierNumber: number, prices: { code: string; unit_price: string | null }[]): Promise<void> {
  const set = prices.filter((price): price is { code: string; unit_price: string } => price.unit_price !== null);
  const removed = prices.filter((price) => price.unit_price === null);
  if (set.length > 0) await db.query(SAVE_PRICES, supplierNumber, set.map((price) => price.code), set.map((price) => price.unit_price));
  if (removed.length > 0) await db.query(REMOVE_PRICES, supplierNumber, removed.map((price) => price.code));
}

const PRICES_FOR_PRODUCTS = sql`
  SELECT product_code AS code, unit_price::text AS unit_price FROM public.supplier_prices
  WHERE org_id = $1 AND supplier_number = $2 AND product_code = ANY ($3::text[])`;

/** What the supplier charges for each of these products, by code. A product they have no saved price for is missing. */
export async function savedPrices(db: TenantDb, supplierNumber: number, codes: string[]): Promise<Map<string, string>> {
  const rows = await db.query<{ code: string; unit_price: string }>(PRICES_FOR_PRODUCTS, supplierNumber, codes);
  return new Map(rows.map((row) => [row.code, row.unit_price]));
}
