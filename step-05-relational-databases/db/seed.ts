// The seed (FR-013, contracts/db-scripts.md): copies the demo company's sales into a company that
// someone signed in with, so the tools have data to answer from. scripts/seed.ts runs it from the
// command line; the tests call it directly. It uses no Node APIs, so it runs in both.
//
// Only org_id changes. Every other value, including the conflict log and the staging tables, is
// copied as it is, so each company sees the same design and the same planted problems.
import { DEMO_COMPANY } from "../scripts/sample-data-plan.ts";

/** The same pattern as ID_PATTERN in src/tenant.ts; test/seed.test.ts checks that they match. */
export const SEED_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** The tables copied, in an order the foreign keys accept. */
export const SEED_TABLES = [
  "staging.flat_sales",
  "staging.sales_1nf",
  "staging.resolved_conflicts",
  "public.categories",
  "public.products",
  "public.customers",
  "public.orders",
  "public.order_items",
] as const;
export type SeedTable = (typeof SEED_TABLES)[number];

/** What a seed did: the rows copied per table, or nothing because the company has orders. */
export type SeedResult =
  | { copied: true; counts: Record<SeedTable, number> }
  | { copied: false; existingOrders: number };

/** The part of a pg client the seed uses. */
export interface SeedClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

// One fixed statement per table: $1 is the new company, $2 the demo company.
const COPY: Record<SeedTable, string> = {
  "staging.flat_sales": `
    INSERT INTO staging.flat_sales (org_id, row_no, order_number, order_date, customer_name, customer_email,
      customer_city, product_code, product_name, category_code, category_name, unit_price, quantity)
    SELECT $1, row_no, order_number, order_date, customer_name, customer_email,
      customer_city, product_code, product_name, category_code, category_name, unit_price, quantity
    FROM staging.flat_sales WHERE org_id = $2`,
  "staging.sales_1nf": `
    INSERT INTO staging.sales_1nf (org_id, order_number, order_date, customer_name, customer_email, customer_city,
      product_code, product_name, category_code, category_name, unit_price, quantity, source_row)
    SELECT $1, order_number, order_date, customer_name, customer_email, customer_city,
      product_code, product_name, category_code, category_name, unit_price, quantity, source_row
    FROM staging.sales_1nf WHERE org_id = $2`,
  "staging.resolved_conflicts": `
    INSERT INTO staging.resolved_conflicts (org_id, entity, entity_key, field, kept_value, replaced_value, rows_affected)
    SELECT $1, entity, entity_key, field, kept_value, replaced_value, rows_affected
    FROM staging.resolved_conflicts WHERE org_id = $2`,
  "public.categories": `
    INSERT INTO public.categories (org_id, category_code, name)
    SELECT $1, category_code, name FROM public.categories WHERE org_id = $2`,
  "public.products": `
    INSERT INTO public.products (org_id, product_code, name, category_code, list_price)
    SELECT $1, product_code, name, category_code, list_price FROM public.products WHERE org_id = $2`,
  "public.customers": `
    INSERT INTO public.customers (org_id, customer_id, name, email, city)
    SELECT $1, customer_id, name, email, city FROM public.customers WHERE org_id = $2`,
  "public.orders": `
    INSERT INTO public.orders (org_id, order_id, order_date, customer_id)
    SELECT $1, order_id, order_date, customer_id FROM public.orders WHERE org_id = $2`,
  "public.order_items": `
    INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
    SELECT $1, order_id, product_code, quantity, unit_price FROM public.order_items WHERE org_id = $2`,
};

/**
 * Copies every demo row into `orgId`, in one transaction. A company that already has orders gets
 * nothing, so running it twice is safe.
 */
export async function seedCompany(client: SeedClient, orgId: string): Promise<SeedResult> {
  if (!SEED_ID_PATTERN.test(orgId)) {
    throw new Error(`The company ID ${JSON.stringify(orgId)} isn't valid: use 1 to 64 letters, digits, - or _.`);
  }
  await client.query("BEGIN");
  try {
    const { rows } = await client.query("SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1", [orgId]);
    const existingOrders = Number(rows[0].n);
    if (existingOrders > 0) {
      await client.query("ROLLBACK");
      return { copied: false, existingOrders };
    }
    const counts = {} as Record<SeedTable, number>;
    for (const table of SEED_TABLES) {
      counts[table] = (await client.query(COPY[table], [orgId, DEMO_COMPANY])).rowCount ?? 0;
    }
    await client.query("COMMIT");
    return { copied: true, counts };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
