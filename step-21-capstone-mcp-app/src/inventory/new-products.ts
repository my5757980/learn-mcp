// Adds products to the catalog: one for add_product, or a piece of an imported list. Both come through addProducts, so
// a list is held to the same rules as a single product. Everything is looked up and written for all of them at once, so
// fifty take about as many queries as one. A product that can't be added is left out, with the reason, and the others
// are added all the same.

import type { Unit } from "../shared/units";
import { type TenantDb, sql } from "../tenancy/db";
import type { TenantContext } from "../tenant";
import { lockNaming } from "./locks";
import { recordOpening } from "./movements";
import { type Taken, addNames, categoryNumbers, levelsProblem, nameProblem, namesTaken, otherNames, quantityProblem } from "./products";
import { type LookedUpSupplier, lookUpSuppliers, savePrices } from "./suppliers";

/** A new product, as newProductInput lets it through (src/tools/inputs.ts). */
export interface NewProduct {
  name: string;
  unit: Unit;
  code?: string | undefined;
  category?: string | undefined;
  other_names?: string[] | undefined;
  reorder_level?: number | undefined;
  target_level?: number | undefined;
  supplier?: string | undefined;
  unit_price?: string | undefined;
  opening_stock?: number | undefined;
}

/** The code that a product got, or why it wasn't added. */
export type Added = { code: string; problem?: never } | { problem: string; code?: never };

/** A product that can be added, with everything worked out. */
interface Ready extends NewProduct {
  code: string;
  others: string[];
  reorder: number | null;
  target: number | null;
  supplierNumber: number | null;
}

/** Adds the products that can be added, with their first price and their opening stock. One answer for each, in order. */
export async function addProducts(db: TenantDb, person: Pick<TenantContext, "userId">, products: NewProduct[]): Promise<Added[]> {
  // Held until the end, so no code and no name is given twice.
  await lockNaming(db, "products");
  const taken = await namesTaken(db, products.flatMap(namesOf));
  const supplierOf = await lookUpSuppliers(db, products.flatMap(({ supplier }) => supplier ?? []));
  const nextCode = await codeSeries(db, products);

  const ready: Ready[] = [];
  const outcomes = products.map((product): Added => {
    const supplier = product.supplier === undefined ? undefined : supplierOf(product.supplier);
    const reorder = product.reorder_level ?? null;
    const target = product.target_level ?? usualTarget(reorder);
    const problem = problemWith(product, taken, reorder, target, supplier);
    if (problem !== undefined) return { problem };
    const code = product.code ?? nextCode();
    // The rest of the list can't use its names either.
    for (const name of [code, ...namesOf(product)]) taken.set(name.toLowerCase(), { code, name: product.name, active: true });
    const others = otherNames(product.name, product.other_names ?? []);
    ready.push({ ...product, code, others, reorder, target, supplierNumber: supplier?.number ?? null });
    return { code };
  });
  if (ready.length > 0) await save(db, person, ready);
  return outcomes;
}

/** Every name that would lead to the product, its own code among them. */
function namesOf({ name, other_names = [], code }: NewProduct): string[] {
  return [name, ...otherNames(name, other_names), ...(code === undefined ? [] : [code])];
}

/**
 * The target when only a reorder level was given: twice as much. Without a target nothing can be suggested, and the
 * person can change it at any time.
 */
function usualTarget(reorder: number | null): number | null {
  return reorder === null || reorder === 0 ? null : reorder * 2;
}

function problemWith(
  product: NewProduct,
  taken: Taken,
  reorder: number | null,
  target: number | null,
  supplier: LookedUpSupplier | undefined,
): string | undefined {
  return (
    nameProblem(namesOf(product), taken) ??
    levelsProblem(product, reorder, target) ??
    supplier?.problem ??
    quantityProblem(product, product.opening_stock ?? 0, "opening_stock")
  );
}

const HIGHEST_CODE = sql`
  SELECT coalesce(max(substring(product_code FROM 3)::integer), 0) AS highest
  FROM public.products WHERE org_id = $1 AND product_code ~ '^P-[0-9]{1,8}$'`;

/** The company's own series, for products without a code: P-0001, P-0002 and so on, past the highest one there is or comes. */
async function codeSeries(db: TenantDb, products: NewProduct[]): Promise<() => string> {
  const [saved] = await db.query<{ highest: number }>(HIGHEST_CODE);
  const given = products.map(({ code = "" }) => Number(/^P-(\d{1,8})$/.exec(code)?.[1] ?? 0));
  let last = Math.max(saved!.highest, ...given);
  return () => `P-${String((last += 1)).padStart(4, "0")}`;
}

const ADD_PRODUCTS = sql`
  INSERT INTO public.products (org_id, product_code, name, category_number, unit, reorder_level, target_level, usual_supplier)
  SELECT $1, line.*
  FROM unnest($2::text[], $3::text[], $4::integer[], $5::text[], $6::numeric[], $7::numeric[], $8::integer[]) AS line`;

async function save(db: TenantDb, person: Pick<TenantContext, "userId">, products: Ready[]): Promise<void> {
  const categories = await categoryNumbers(db, products.flatMap(({ category }) => category ?? []));
  await db.query(
    ADD_PRODUCTS,
    products.map(({ code }) => code),
    products.map(({ name }) => name),
    products.map(({ category }) => (category === undefined ? null : categories.get(category))),
    products.map(({ unit }) => unit),
    products.map(({ reorder }) => reorder),
    products.map(({ target }) => target),
    products.map(({ supplierNumber }) => supplierNumber),
  );
  await addNames(db, products.flatMap(({ code, others }) => others.map((name) => ({ code, name }))));
  for (const [supplier, theirs] of Map.groupBy(products, ({ supplierNumber }) => supplierNumber)) {
    const prices = theirs.flatMap(({ code, unit_price }) => (unit_price === undefined ? [] : [{ code, unit_price }]));
    if (supplier !== null && prices.length > 0) await savePrices(db, supplier, prices);
  }
  await recordOpening(db, person, products.flatMap(({ code, opening_stock = 0 }) => (opening_stock > 0 ? [{ code, quantity: opening_stock }] : [])));
}
