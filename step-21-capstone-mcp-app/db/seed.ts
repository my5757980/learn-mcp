// The seed (FR-013, contracts/db-scripts.md): copies the demo company's sales into a company that
// someone signed in with, so the tools have data to answer from. scripts/seed.ts runs it from the
// command line; the tests call it directly. It uses no Node APIs, so it runs in both.
//
// Only org_id changes. Every other value, including the conflict log and the staging tables, is
// copied as it is, so each company sees the same design and the same planted problems.
//
// Row-level security is forced on all eight tables (migration 0010), and the seed works as if it
// were held to the rules, as any account without the bypass is (research R19). Under one company
// the rules hide every other company's rows, so a single INSERT ... SELECT from the demo company
// would read nothing. So the demo rows go through temporary tables, which have no rules: copied
// out with the demo company set, then inserted with the new company set. Neon's owner bypasses
// the rules, and the statements still name each company, so the same code works for it too.
import { DEMO_COMPANY } from "../scripts/sample-data-plan.ts";
import { setCompany } from "./tenant.ts";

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

/** Each table's temporary copy, made in the seed's transaction and dropped at its end. */
const TEMPORARY: Record<SeedTable, string> = {
  "staging.flat_sales": "pg_temp.seed_flat_sales",
  "staging.sales_1nf": "pg_temp.seed_sales_1nf",
  "staging.resolved_conflicts": "pg_temp.seed_resolved_conflicts",
  "public.categories": "pg_temp.seed_categories",
  "public.products": "pg_temp.seed_products",
  "public.customers": "pg_temp.seed_customers",
  "public.orders": "pg_temp.seed_orders",
  "public.order_items": "pg_temp.seed_order_items",
};

// One fixed statement per table, from its temporary copy: $1 is the new company.
const COPY: Record<SeedTable, string> = {
  "staging.flat_sales": `
    INSERT INTO staging.flat_sales (org_id, row_no, order_number, order_date, customer_name, customer_email,
      customer_city, product_code, product_name, category_code, category_name, unit_price, quantity)
    SELECT $1, row_no, order_number, order_date, customer_name, customer_email,
      customer_city, product_code, product_name, category_code, category_name, unit_price, quantity
    FROM pg_temp.seed_flat_sales`,
  "staging.sales_1nf": `
    INSERT INTO staging.sales_1nf (org_id, order_number, order_date, customer_name, customer_email, customer_city,
      product_code, product_name, category_code, category_name, unit_price, quantity, source_row)
    SELECT $1, order_number, order_date, customer_name, customer_email, customer_city,
      product_code, product_name, category_code, category_name, unit_price, quantity, source_row
    FROM pg_temp.seed_sales_1nf`,
  "staging.resolved_conflicts": `
    INSERT INTO staging.resolved_conflicts (org_id, entity, entity_key, field, kept_value, replaced_value, rows_affected)
    SELECT $1, entity, entity_key, field, kept_value, replaced_value, rows_affected
    FROM pg_temp.seed_resolved_conflicts`,
  "public.categories": `
    INSERT INTO public.categories (org_id, category_code, name)
    SELECT $1, category_code, name FROM pg_temp.seed_categories`,
  "public.products": `
    INSERT INTO public.products (org_id, product_code, name, category_code, list_price, description)
    SELECT $1, product_code, name, category_code, list_price, description FROM pg_temp.seed_products`,
  "public.customers": `
    INSERT INTO public.customers (org_id, customer_id, name, email, city)
    SELECT $1, customer_id, name, email, city FROM pg_temp.seed_customers`,
  // created_by and created_at too (NULL for the demo's orders), because migration 0009 lets an
  // order have one only with the other.
  "public.orders": `
    INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_by, created_at)
    SELECT $1, order_id, order_date, customer_id, created_by, created_at FROM pg_temp.seed_orders`,
  "public.order_items": `
    INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
    SELECT $1, order_id, product_code, quantity, unit_price FROM pg_temp.seed_order_items`,
};

/**
 * Copies every demo row into `orgId`, in one transaction, in three steps:
 * 1. With the new company set: stop if it already has orders, so running it twice is safe.
 * 2. With the demo company set: copy the demo rows of each table into a temporary table.
 * 3. With the new company set again: insert the copied rows, with org_id set to the new company.
 */
export async function seedCompany(client: SeedClient, orgId: string): Promise<SeedResult> {
  if (!SEED_ID_PATTERN.test(orgId)) {
    throw new Error(`The company ID ${JSON.stringify(orgId)} isn't valid: use 1 to 64 letters, digits, - or _.`);
  }
  await client.query("BEGIN");
  try {
    await setCompany(client, orgId);
    const { rows } = await client.query("SELECT count(*)::int AS n FROM public.orders WHERE org_id = $1", [orgId]);
    const existingOrders = Number(rows[0].n);
    if (existingOrders > 0) {
      await client.query("ROLLBACK");
      return { copied: false, existingOrders };
    }

    await setCompany(client, DEMO_COMPANY);
    for (const table of SEED_TABLES) {
      // LIKE gives the copy the same columns in the same order. ON COMMIT DROP removes it at the
      // end of this transaction, and ROLLBACK undoes it too.
      await client.query(`CREATE TEMPORARY TABLE ${TEMPORARY[table]} (LIKE ${table}) ON COMMIT DROP`);
      await client.query(`INSERT INTO ${TEMPORARY[table]} SELECT * FROM ${table} WHERE org_id = $1`, [DEMO_COMPANY]);
    }

    await setCompany(client, orgId);
    const counts = {} as Record<SeedTable, number>;
    for (const table of SEED_TABLES) {
      counts[table] = (await client.query(COPY[table], [orgId])).rowCount ?? 0;
    }
    await client.query("COMMIT");
    return { copied: true, counts };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}

/**
 * Deletes the demo company's rows from every table that holds company rows, children first, in one
 * transaction with the demo company set (step 07, research R24; FR-019).
 *
 * Migrations 0001 to 0005 load the demo company into every database they run on, and seedCompany
 * copies from it. A dedicated database must hold only its own company's rows, so the setup script
 * calls this after seeding that company, and the test setup calls it on stockroom_test_saffron.
 * Running it again deletes nothing. It returns the rows deleted per table.
 */
export async function removeDemoCompany(client: SeedClient): Promise<Record<SeedTable, number>> {
  await client.query("BEGIN");
  try {
    await setCompany(client, DEMO_COMPANY);
    const deleted = {} as Record<SeedTable, number>;
    // The reverse of SEED_TABLES, so each table's children go before it.
    for (const table of [...SEED_TABLES].reverse()) {
      deleted[table] = (await client.query(`DELETE FROM ${table} WHERE org_id = $1`, [DEMO_COMPANY])).rowCount ?? 0;
    }
    await client.query("COMMIT");
    return deleted;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
