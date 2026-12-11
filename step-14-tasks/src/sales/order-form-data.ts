import { type TenantDb, sql } from "./db";

// The order form's data (FR-008; data-model.md, "The order form's data"): the company's customers
// and products for the form's lists, and how many of each the lists leave out. Fixed queries, each
// with `org_id = $1` (the company from the token) on top of the forced row-level security, run in
// one read-only transaction by open_order_form. Exported for the query check (test/query-check.test.ts).

/** The most customers, and the most products, the form lists: enough to pick from, small enough for a chat. */
export const FORM_LIST_LIMIT = 100;

/** The customers, by name then number. Never their email. $2 the limit. */
export const FORM_CUSTOMERS = sql`
  SELECT customer_id, name, city
  FROM public.customers
  WHERE org_id = $1
  ORDER BY name, customer_id
  LIMIT $2`;

/** The products, by name then code, with their category and current price as text. $2 the limit. */
export const FORM_PRODUCTS = sql`
  SELECT p.product_code, p.name, coalesce(c.name, '') AS category, p.list_price::numeric(14, 2)::text AS unit_price
  FROM public.products p
  LEFT JOIN public.categories c ON c.org_id = p.org_id AND c.category_code = p.category_code
  WHERE p.org_id = $1
  ORDER BY p.name, p.product_code
  LIMIT $2`;

/** How many customers and products the company has, to count what the lists leave out. */
export const FORM_COUNTS = sql`
  SELECT (SELECT count(*)::int FROM public.customers WHERE org_id = $1) AS customers,
         (SELECT count(*)::int FROM public.products WHERE org_id = $1) AS products`;

export interface FormCustomer {
  customer_id: number;
  name: string;
  city: string;
}

export interface FormProduct {
  product_code: string;
  name: string;
  category: string;
  unit_price: string;
}

export interface OrderFormData {
  customers: FormCustomer[];
  customers_left_out: number;
  products: FormProduct[];
  products_left_out: number;
}

/** The company's customers and products for the form, at most FORM_LIST_LIMIT of each. */
export async function orderFormData(db: TenantDb): Promise<OrderFormData> {
  const customers = await db.query<FormCustomer & Record<string, unknown>>(FORM_CUSTOMERS, FORM_LIST_LIMIT);
  const products = await db.query<FormProduct & Record<string, unknown>>(FORM_PRODUCTS, FORM_LIST_LIMIT);
  const [counts] = await db.query<{ customers: number; products: number }>(FORM_COUNTS);
  return {
    customers: customers.map(({ customer_id, name, city }) => ({ customer_id, name, city })),
    customers_left_out: counts.customers - customers.length,
    products: products.map(({ product_code, name, category, unit_price }) => ({ product_code, name, category, unit_price })),
    products_left_out: counts.products - products.length,
  };
}
