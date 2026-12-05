import { env } from "cloudflare:workers";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// The account the Worker uses, stockroom_reader (FR-014, SC-007), made by migration 0006. It can
// read the business and staging tables, and nothing else: even when a transaction asks to write,
// the account has no right to.

const TABLES = [
  "public.categories",
  "public.customers",
  "public.order_items",
  "public.orders",
  "public.products",
  "staging.flat_sales",
  "staging.resolved_conflicts",
  "staging.sales_1nf",
];

let reader: pg.Client;
beforeAll(async () => {
  reader = new pg.Client({ connectionString: env.DATABASE_URL });
  reader.on("error", () => {});
  await reader.connect();
});
afterAll(async () => {
  await reader.end();
});

describe("the read-only account", () => {
  it("connects as stockroom_reader, with transactions read-only by default", async () => {
    const { rows } = await reader.query("SELECT current_user AS who, current_setting('default_transaction_read_only') AS read_only");
    expect(rows).toEqual([{ who: "stockroom_reader", read_only: "on" }]);
  });

  it("can read every table in public and staging", async () => {
    const { rows } = await reader.query<{ name: string }>(
      "SELECT table_schema || '.' || table_name AS name FROM information_schema.tables WHERE table_schema IN ('public', 'staging') ORDER BY 1",
    );
    expect(rows.map((row) => row.name)).toEqual(TABLES);
    for (const table of TABLES) {
      // The table names are the constants above, never input.
      await expect(reader.query(`SELECT count(*) FROM ${table}`)).resolves.toBeDefined();
    }
  });

  it.each([
    ["INSERT", "INSERT INTO public.categories (org_id, category_code, name) VALUES ('x', 'C-X', 'X')"],
    ["UPDATE", "UPDATE public.products SET list_price = 0"],
    ["DELETE", "DELETE FROM public.order_items"],
    ["TRUNCATE", "TRUNCATE staging.flat_sales"],
    ["CREATE TABLE", "CREATE TABLE public.sneaky (id integer)"],
    ["DROP TABLE", "DROP TABLE public.orders"],
  ])("can't %s, even in a transaction set to read-write", async (_what, statement) => {
    await reader.query("BEGIN");
    try {
      await reader.query("SET TRANSACTION READ WRITE");
      await expect(reader.query(statement)).rejects.toThrow(/permission denied|must be owner/);
    } finally {
      await reader.query("ROLLBACK");
    }
  });

  it("can't read the migration record", async () => {
    await expect(reader.query("SELECT * FROM meta.schema_migrations")).rejects.toThrow(/permission denied/);
  });
});
