// What the company stocks: finding a product by what people call it, adding one, and changing one.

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

/**
 * The products that `refs` name, in the same order. Each is a code, an exact name or another name, whatever its
 * capitals. An unknown one is refused with the close ones, and nothing is guessed. Two names for one product are
 * refused too, because a quantity for each would be taken twice.
 */
export async function findProducts(db: TenantDb, refs: string[]): Promise<FoundProduct[]> {
  type Row = { position: number; code: string | null; name: string; unit: Unit; active: boolean };
  const rows = await db.query<Row>(FIND_PRODUCTS, refs);
  const found: FoundProduct[] = [];
  for (const [index, ref] of refs.entries()) {
    const matches = rows.filter((row) => row.position === index + 1);
    const [match] = matches;
    if (matches.length > 1) {
      throw new Refusal(
        `${asData(ref)} is the name or code of more than one product: ${matches.map((row) => `${row.code} ${asData(row.name)}`).join(", ")}. ` +
          "Use the code of the one you mean. Nothing was changed.",
      );
    }
    if (match === undefined || match.code === null) throw await unknownProduct(db, ref);
    const before = found.findIndex((product) => product.code === match.code);
    if (before !== -1) {
      throw new Refusal(
        `${asData(refs[before]!)} and ${asData(ref)} are the same product, ${match.code} ${asData(match.name)}. Give it once. Nothing was changed.`,
      );
    }
    found.push({ code: match.code, name: match.name, unit: match.unit, active: match.active });
  }
  return found;
}

/** One product, or a refusal. */
export async function findProduct(db: TenantDb, ref: string): Promise<FoundProduct> {
  return (await findProducts(db, [ref]))[0]!;
}

/** The same, for something new: a retired product takes no orders and no movements. */
export async function findActiveProducts(db: TenantDb, refs: string[]): Promise<FoundProduct[]> {
  const products = await findProducts(db, refs);
  const retired = products.find((product) => !product.active);
  if (retired !== undefined) {
    throw new Refusal(`${retired.code} ${asData(retired.name)} is retired. A manager can bring it back with update_product. Nothing was changed.`);
  }
  return products;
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

/** Refuses a fraction of something that comes in pieces. */
export function checkQuantity(product: ProductName, quantity: number, field = "quantity"): void {
  if (isCounted(product.unit) && !Number.isInteger(quantity)) {
    throw new Refusal(
      `${product.code} ${asData(product.name)} is counted in whole ${unitWord(2, product.unit)}, so ${field} can't be ${quantity}. Nothing was changed.`,
    );
  }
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

/** What can be said about a product. A field left out takes its default, or keeps its value in an update. */
export interface ProductFields {
  name?: string | undefined;
  category?: string | null | undefined;
  other_names?: string[] | undefined;
  reorder_level?: number | null | undefined;
  target_level?: number | null | undefined;
  usual_supplier?: string | null | undefined;
  active?: boolean | undefined;
}

const NAMES_TAKEN = sql`
  SELECT given.name AS given, p.product_code AS code, p.name, p.active
  FROM unnest($2::text[]) AS given(name)
  JOIN public.products p ON p.org_id = $1
   AND (lower(p.name) = lower(given.name) OR p.product_code = upper(given.name)
        OR EXISTS (SELECT FROM public.product_names n
                    WHERE n.org_id = p.org_id AND n.product_code = p.product_code AND lower(n.name) = lower(given.name)))
  WHERE p.product_code IS DISTINCT FROM $3
  LIMIT 1`;

/** Refuses a name or code that already leads to another product. Call it with the products' naming lock held. */
async function checkNamesAreFree(db: TenantDb, names: string[], exceptCode: string | null): Promise<void> {
  const [taken] = await db.query<{ given: string; code: string; name: string; active: boolean }>(NAMES_TAKEN, names, exceptCode);
  if (taken === undefined) return;
  throw new Refusal(
    `${asData(taken.given)} already leads to ${taken.code} ${asData(taken.name)}${taken.active ? "" : " (retired)"}. ` +
      "A name leads to one product only. Change that one with update_product, or use another name. Nothing was changed.",
  );
}

const CATEGORY_NUMBER = sql`SELECT category_number AS number FROM public.categories WHERE org_id = $1 AND lower(name) = lower($2)`;
const ADD_CATEGORY = sql`
  INSERT INTO public.categories (org_id, category_number, name)
  SELECT $1, coalesce(max(category_number), 0) + 1, $2 FROM public.categories WHERE org_id = $1
  RETURNING category_number AS number`;

/** The category's number; a new name gets the next one. Call it with the products' naming lock held. */
async function categoryNumber(db: TenantDb, name: string | null): Promise<number | null> {
  if (name === null) return null;
  const [known] = await db.query<{ number: number }>(CATEGORY_NUMBER, name);
  if (known !== undefined) return known.number;
  const [added] = await db.query<{ number: number }>(ADD_CATEGORY, name);
  return added!.number;
}

/** The next code of the company's own series: P-0001, P-0002 and so on, past the highest one that is taken. */
const NEXT_CODE = sql`
  SELECT 'P-' || lpad((coalesce(max(substring(product_code FROM 3)::integer), 0) + 1)::text, 4, '0') AS code
  FROM public.products WHERE org_id = $1 AND product_code ~ '^P-[0-9]{1,8}$'`;

const ADD_PRODUCT = sql`
  INSERT INTO public.products (org_id, product_code, name, category_number, unit, reorder_level, target_level, usual_supplier)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`;

const ADD_NAMES = sql`
  INSERT INTO public.product_names (org_id, product_code, name) SELECT $1, $2, unnest($3::text[])`;
const REMOVE_NAMES = sql`DELETE FROM public.product_names WHERE org_id = $1 AND product_code = $2`;

/** The levels that go with a unit and with each other, or a refusal. */
function checkLevels(product: ProductName, reorder: number | null, target: number | null): void {
  if (reorder !== null) checkQuantity(product, reorder, "reorder_level");
  if (target !== null) checkQuantity(product, target, "target_level");
  if (reorder !== null && target !== null && target < reorder) {
    throw new Refusal(`target_level (${target}) can't be below reorder_level (${reorder}): an order fills the shelf up to the target. Nothing was changed.`);
  }
}

/**
 * The target when only a reorder level was given: twice as much. Without a target nothing can be suggested, and the
 * person can change it at any time.
 */
function targetFor(reorder: number | null, target: number | null | undefined): number | null {
  if (target !== undefined) return target;
  return reorder === null || reorder === 0 ? null : reorder * 2;
}

/** Adds a product and returns its code. Its opening stock is a movement (src/inventory/movements.ts). */
export async function addProduct(
  db: TenantDb,
  product: ProductFields & { name: string; unit: Unit; code?: string | undefined },
): Promise<string> {
  await lockNaming(db, "products");
  const others = otherNames(product.name, product.other_names ?? []);
  await checkNamesAreFree(db, [product.name, ...others, ...(product.code === undefined ? [] : [product.code])], null);
  const code = product.code ?? (await db.query<{ code: string }>(NEXT_CODE))[0]!.code;
  const reorder = product.reorder_level ?? null;
  const target = targetFor(reorder, product.target_level);
  checkLevels({ code, name: product.name, unit: product.unit }, reorder, target);
  const supplier = product.usual_supplier == null ? null : await findActiveSupplier(db, product.usual_supplier);
  await db.query(
    ADD_PRODUCT,
    code,
    product.name,
    await categoryNumber(db, product.category ?? null),
    product.unit,
    reorder,
    target,
    supplier?.number ?? null,
  );
  if (others.length > 0) await db.query(ADD_NAMES, code, others);
  return code;
}

/** Other names without repeats, and without the name itself. */
function otherNames(name: string, names: string[]): string[] {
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
export async function updateProduct(db: TenantDb, ref: string, changes: ProductFields): Promise<string> {
  await lockNaming(db, "products");
  const { code, unit } = await findProduct(db, ref);
  const before = await readProduct(db, code);
  const after = { ...before, ...withoutUndefined({ name: changes.name, active: changes.active }) };

  const newNames = [...(changes.name === undefined ? [] : [changes.name]), ...(changes.other_names ?? [])];
  if (newNames.length > 0) await checkNamesAreFree(db, newNames, code);

  const reorder = changes.reorder_level === undefined ? before.reorder_level : changes.reorder_level;
  const target = changes.target_level === undefined ? before.target_level : changes.target_level;
  checkLevels({ code, name: after.name, unit }, reorder, target);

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
  await db.query(
    SAVE_PRODUCT,
    code,
    after.name,
    await categoryNumber(db, changes.category === undefined ? before.category : changes.category),
    reorder,
    target,
    supplier,
    after.active,
  );
  if (changes.other_names !== undefined) {
    await db.query(REMOVE_NAMES, code);
    const others = otherNames(after.name, changes.other_names);
    if (others.length > 0) await db.query(ADD_NAMES, code, others);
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
