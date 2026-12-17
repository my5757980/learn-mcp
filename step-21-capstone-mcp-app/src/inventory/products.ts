// What the company stocks: finding a product by what people call it, and changing one. Adding is in new-products.ts.

import { Refusal } from "../refusal";
import { asData, containsPattern } from "../shared/text";
import { type Unit, isCounted, quantityOf, unitWord } from "../shared/units";
import { type TenantDb, sql } from "../tenancy/db";
import { lockNaming } from "./locks";
import { findActiveSupplier, withoutUndefined } from "./suppliers";

/** A product as other answers name it. */
export interface ProductName {
  code: string;
  name: string;
  unit: Unit;
}

/** A product that an argument named. */
export interface FoundProduct extends ProductName {
  active: boolean;
}

const FIND_PRODUCTS = sql`
  SELECT given.position::integer AS position, p.product_code AS code, p.name, p.unit, p.active
  FROM unnest($2::text[]) WITH ORDINALITY AS given(ref, position)
  LEFT JOIN LATERAL (
    SELECT product_code FROM public.products WHERE org_id = $1 AND product_code = upper(given.ref)
    UNION
    SELECT product_code FROM public.products WHERE org_id = $1 AND lower(name) = lower(given.ref)
    UNION
    SELECT product_code FROM public.product_names WHERE org_id = $1 AND lower(name) = lower(given.ref)
  ) AS hit ON true
  LEFT JOIN public.products p ON p.org_id = $1 AND p.product_code = hit.product_code
  ORDER BY given.position, p.product_code`;

/** Products of which a word of the reference is part of a name or the code, the best matches first. */
const CLOSE_PRODUCTS = sql`
  SELECT p.product_code AS code, p.name
  FROM public.products p
  CROSS JOIN LATERAL (
    SELECT count(*) AS hits FROM unnest($2::text[]) AS word
    WHERE p.name ILIKE word OR p.product_code ILIKE word
       OR EXISTS (SELECT FROM public.product_names n
                   WHERE n.org_id = p.org_id AND n.product_code = p.product_code AND n.name ILIKE word)) AS matched
  WHERE p.org_id = $1 AND p.active AND matched.hits > 0
  ORDER BY matched.hits DESC, lower(p.name) LIMIT 5`;

/** A product that one of the references leads to. `position` counts the references from 1. */
interface Hit extends Record<string, unknown>, FoundProduct {
  position: number;
}

/** Every product that the references lead to, in the references' order. Most lead to one, some to none. */
async function hitsOf(db: TenantDb, refs: string[]): Promise<Hit[]> {
  const rows = await db.query<Omit<Hit, "code"> & { position: number; code: string | null }>(FIND_PRODUCTS, refs);
  return rows.filter((row): row is Hit => row.code !== null);
}

/** What a reference leads to: one product, or why not. */
export type LookedUp = { product: FoundProduct; problem?: never } | { problem: string; unknown: boolean; product?: never };

/**
 * Looks up all the references at once. Each is a code, an exact name or another name, whatever its capitals. Nothing is
 * guessed.
 */
export async function lookUpProducts(db: TenantDb, refs: string[]): Promise<LookedUp[]> {
  const hits = Map.groupBy(await hitsOf(db, refs), (hit) => hit.position);
  return refs.map((ref, index): LookedUp => {
    const [hit, ...others] = hits.get(index + 1) ?? [];
    if (hit === undefined) return { problem: `No product here is called ${asData(ref)}.`, unknown: true };
    if (others.length > 0) {
      const all = [hit, ...others].map(({ code, name }) => `${code} ${asData(name)}`).join(", ");
      return { problem: `${asData(ref)} is the name or code of more than one product: ${all}. Use the code of the one you mean.`, unknown: false };
    }
    return { product: { code: hit.code, name: hit.name, unit: hit.unit, active: hit.active } };
  });
}

/**
 * The products that `refs` name, in the same order. An unknown one is refused with the close ones. Two names for one
 * product are refused too, because a quantity for each would be taken twice.
 */
export async function findProducts(db: TenantDb, refs: string[]): Promise<FoundProduct[]> {
  const found = new Map<string, { ref: string; product: FoundProduct }>();
  for (const [index, looked] of (await lookUpProducts(db, refs)).entries()) {
    const ref = refs[index]!;
    if (looked.product === undefined) throw looked.unknown ? await unknownProduct(db, ref) : new Refusal(`${looked.problem} Nothing was changed.`);
    const { product } = looked;
    const before = found.get(product.code);
    if (before !== undefined) {
      throw new Refusal(
        `${asData(before.ref)} and ${asData(ref)} are the same product, ${product.code} ${asData(product.name)}. Give it once. Nothing was changed.`,
      );
    }
    found.set(product.code, { ref, product });
  }
  return [...found.values()].map(({ product }) => product);
}

/** One product, or a refusal. */
export async function findProduct(db: TenantDb, ref: string): Promise<FoundProduct> {
  return (await findProducts(db, [ref]))[0]!;
}

/** Why something new can't be recorded for a product: a retired one takes no orders and no movements. */
export function retiredProblem({ code, name, active }: FoundProduct): string | undefined {
  return active ? undefined : `${code} ${asData(name)} is retired. A manager can bring it back with update_product.`;
}

/** The same products, for something new: none of them may be retired. */
export async function findActiveProducts(db: TenantDb, refs: string[]): Promise<FoundProduct[]> {
  const products = await findProducts(db, refs);
  for (const product of products) refuseWith(retiredProblem(product));
  return products;
}

/** Refuses the call when there is a problem. */
function refuseWith(problem: string | undefined): void {
  if (problem !== undefined) throw new Refusal(`${problem} Nothing was changed.`);
}

async function unknownProduct(db: TenantDb, ref: string): Promise<Refusal> {
  const words = ref.split(" ").filter((word) => word.length >= 2);
  const close = await db.query<{ code: string; name: string }>(CLOSE_PRODUCTS, words.map(containsPattern));
  return new Refusal(
    `No product here is called ${asData(ref)}. ` +
      (close.length === 0
        ? "Look for it with show_stock and a search word."
        : `Close ones: ${close.map((product) => `${product.code} ${asData(product.name)}`).join(", ")}. Nothing was changed.`),
  );
}

/** A product whose quantities are checked. One that is being added may not have its code yet. */
type Measured = Omit<ProductName, "code"> & { code?: string | undefined };

/** Why there can't be this much of a product: something that comes in pieces has no halves. */
export function quantityProblem({ code, name, unit }: Measured, quantity: number, field: string): string | undefined {
  if (!isCounted(unit) || Number.isInteger(quantity)) return undefined;
  return `${code === undefined ? "" : `${code} `}${asData(name)} is counted in whole ${unitWord(2, unit)}, so ${field} can't be ${quantity}.`;
}

/** Refuses a quantity that there can't be. */
export function checkQuantity(product: ProductName, quantity: number, field = "quantity"): void {
  refuseWith(quantityProblem(product, quantity, field));
}

/** Everything the company keeps about a product, without its stock. */
export interface ProductDetails extends Record<string, unknown> {
  code: string;
  name: string;
  other_names: string[];
  category: string | null;
  unit: Unit;
  reorder_level: number | null;
  target_level: number | null;
  usual_supplier: { number: number; name: string } | null;
  active: boolean;
}

const READ_PRODUCT = sql`
  SELECT p.product_code AS code, p.name, p.unit, p.active,
         c.name AS category,
         p.reorder_level::float8 AS reorder_level, p.target_level::float8 AS target_level,
         CASE WHEN s.supplier_number IS NOT NULL
              THEN json_build_object('number', s.supplier_number, 'name', s.name) END AS usual_supplier,
         ARRAY(SELECT n.name FROM public.product_names n
                WHERE n.org_id = p.org_id AND n.product_code = p.product_code ORDER BY lower(n.name)) AS other_names
  FROM public.products p
  LEFT JOIN public.categories c ON c.org_id = p.org_id AND c.category_number = p.category_number
  LEFT JOIN public.suppliers s ON s.org_id = p.org_id AND s.supplier_number = p.usual_supplier
  WHERE p.org_id = $1 AND p.product_code = $2`;

/** One product's details, by its code. */
export async function readProduct(db: TenantDb, code: string): Promise<ProductDetails> {
  const [row] = await db.query<ProductDetails>(READ_PRODUCT, code);
  if (row === undefined) throw new Error("A product that was just found is gone.");
  return row;
}

/** What can change about a product. A field left out keeps its value. */
export interface ProductChanges {
  name?: string | undefined;
  category?: string | null | undefined;
  other_names?: string[] | undefined;
  reorder_level?: number | null | undefined;
  target_level?: number | null | undefined;
  usual_supplier?: string | null | undefined;
  active?: boolean | undefined;
}

/** The products that names or codes already lead to, by the name in small letters. */
export type Taken = Map<string, Omit<FoundProduct, "unit">>;

/** Which of these names and codes are taken, by a product other than `except`. Call it with the products' naming lock held. */
export async function namesTaken(db: TenantDb, names: string[], except?: string): Promise<Taken> {
  const hits = await hitsOf(db, names);
  return new Map(hits.filter((hit) => hit.code !== except).map((hit) => [names[hit.position - 1]!.toLowerCase(), hit]));
}

/** Why one of the names can't be used: it leads to another product. */
export function nameProblem(names: string[], taken: Taken): string | undefined {
  const name = names.find((given) => taken.has(given.toLowerCase()));
  if (name === undefined) return undefined;
  const by = taken.get(name.toLowerCase())!;
  return (
    `${asData(name)} already leads to ${by.code} ${asData(by.name)}${by.active ? "" : " (retired)"}. ` +
    "A name leads to one product only. Change that one with update_product, or use another name."
  );
}

const ADD_CATEGORIES = sql`
  INSERT INTO public.categories (org_id, category_number, name)
  SELECT $1, (SELECT coalesce(max(category_number), 0) FROM public.categories WHERE org_id = $1) + row_number() OVER (ORDER BY fresh.position), fresh.name
  FROM (
    SELECT DISTINCT ON (lower(given.name)) given.name, given.position
    FROM unnest($2::text[]) WITH ORDINALITY AS given(name, position)
    WHERE NOT EXISTS (SELECT FROM public.categories c WHERE c.org_id = $1 AND lower(c.name) = lower(given.name))
    ORDER BY lower(given.name), given.position
  ) AS fresh`;
const CATEGORY_NUMBERS = sql`
  SELECT given.name AS given, c.category_number AS number
  FROM unnest($2::text[]) AS given(name)
  JOIN public.categories c ON c.org_id = $1 AND lower(c.name) = lower(given.name)`;

/** The categories' numbers, by name; a new name gets the next one. Call it with the products' naming lock held. */
export async function categoryNumbers(db: TenantDb, names: string[]): Promise<Map<string, number>> {
  if (names.length === 0) return new Map();
  await db.query(ADD_CATEGORIES, names);
  const rows = await db.query<{ given: string; number: number }>(CATEGORY_NUMBERS, names);
  return new Map(rows.map((row) => [row.given, row.number]));
}

const ADD_NAMES = sql`
  INSERT INTO public.product_names (org_id, product_code, name)
  SELECT $1, line.code, line.name FROM unnest($2::text[], $3::text[]) AS line(code, name)`;
const REMOVE_NAMES = sql`DELETE FROM public.product_names WHERE org_id = $1 AND product_code = $2`;

/** Saves other names for products. */
export async function addNames(db: TenantDb, names: { code: string; name: string }[]): Promise<void> {
  if (names.length > 0) await db.query(ADD_NAMES, names.map(({ code }) => code), names.map(({ name }) => name));
}

/** Why a product can't have these levels: they must go with its unit, and with each other. */
export function levelsProblem(product: Measured, reorder: number | null, target: number | null): string | undefined {
  if (reorder !== null && target !== null && target < reorder) {
    return `target_level (${target}) can't be below reorder_level (${reorder}): an order fills the shelf up to the target.`;
  }
  return (
    (reorder === null ? undefined : quantityProblem(product, reorder, "reorder_level")) ??
    (target === null ? undefined : quantityProblem(product, target, "target_level"))
  );
}

/** Other names without repeats, and without the name itself. */
export function otherNames(name: string, names: string[]): string[] {
  const seen = new Set([name.toLowerCase()]);
  return names.filter((other) => !seen.has(other.toLowerCase()) && seen.add(other.toLowerCase()));
}

const IN_USE = sql`
  SELECT s.on_hand::float8 AS on_hand, s.on_order::float8 AS on_order
  FROM public.stock_levels s WHERE s.org_id = $1 AND s.product_code = $2`;

const SAVE_PRODUCT = sql`
  UPDATE public.products
  SET name = $3, category_number = $4, reorder_level = $5, target_level = $6, usual_supplier = $7, active = $8
  WHERE org_id = $1 AND product_code = $2`;

/**
 * Changes the fields given. Never the code or the unit: the history counts in them. A product with stock, or with
 * goods still coming, can't be retired: it would vanish from the lists while it is still on the shelf.
 */
export async function updateProduct(db: TenantDb, ref: string, changes: ProductChanges): Promise<string> {
  await lockNaming(db, "products");
  const { code, unit } = await findProduct(db, ref);
  const before = await readProduct(db, code);
  const after = { ...before, ...withoutUndefined({ name: changes.name, active: changes.active }) };

  const newNames = [...(changes.name === undefined ? [] : [changes.name]), ...(changes.other_names ?? [])];
  if (newNames.length > 0) refuseWith(nameProblem(newNames, await namesTaken(db, newNames, code)));

  const reorder = changes.reorder_level === undefined ? before.reorder_level : changes.reorder_level;
  const target = changes.target_level === undefined ? before.target_level : changes.target_level;
  refuseWith(levelsProblem({ code, name: after.name, unit }, reorder, target));

  let supplier = before.usual_supplier?.number ?? null;
  if (changes.usual_supplier === null) supplier = null;
  else if (changes.usual_supplier !== undefined) supplier = (await findActiveSupplier(db, changes.usual_supplier)).number;

  if (changes.active === false && before.active) {
    const [stock] = await db.query<{ on_hand: number; on_order: number }>(IN_USE, code);
    if (stock !== undefined && (stock.on_hand !== 0 || stock.on_order !== 0)) {
      const left = [
        ...(stock.on_hand === 0 ? [] : [`${quantityOf(stock.on_hand, unit)} in stock`]),
        ...(stock.on_order === 0 ? [] : [`${quantityOf(stock.on_order, unit)} on order`]),
      ];
      throw new Refusal(
        `${code} ${asData(before.name)} still has ${left.join(" and ")}, so it can't be retired. Record what happened to the stock, or finish the order, first. Nothing was changed.`,
      );
    }
  }
  const category = changes.category === undefined ? before.category : changes.category;
  await db.query(
    SAVE_PRODUCT,
    code,
    after.name,
    category === null ? null : (await categoryNumbers(db, [category])).get(category),
    reorder,
    target,
    supplier,
    after.active,
  );
  if (changes.other_names !== undefined) {
    await db.query(REMOVE_NAMES, code);
    await addNames(db, otherNames(after.name, changes.other_names).map((name) => ({ code, name })));
  }
  return code;
}

const PRICES_OF_PRODUCT = sql`
  SELECT s.supplier_number AS number, s.name, sp.unit_price::text AS unit_price,
         to_char(sp.since AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS since
  FROM public.supplier_prices sp
  JOIN public.suppliers s ON s.org_id = sp.org_id AND s.supplier_number = sp.supplier_number
  WHERE sp.org_id = $1 AND sp.product_code = $2 AND s.active
  ORDER BY sp.unit_price, s.supplier_number`;

/** What each supplier charges for one product, the lowest first. */
export interface ProductPrice extends Record<string, unknown> {
  number: number;
  name: string;
  unit_price: string;
  since: string;
}

export async function pricesFor(db: TenantDb, code: string): Promise<ProductPrice[]> {
  return db.query<ProductPrice>(PRICES_OF_PRODUCT, code);
}
