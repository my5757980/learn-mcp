import { env } from "cloudflare:workers";
import type pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDatabase } from "./helpers/pg";

// Migration 0002 checks that each spreadsheet row's lists line up before it splits them (FR-007).
// Here it runs on an empty scratch database that holds only a few hand-written rows.

const FLAT_SALES = `
  CREATE SCHEMA staging;
  CREATE TABLE staging.flat_sales (
    org_id text NOT NULL, row_no integer NOT NULL, order_number integer NOT NULL, order_date date NOT NULL,
    customer_name text NOT NULL, customer_email text NOT NULL, customer_city text NOT NULL,
    product_code text NOT NULL, product_name text NOT NULL, category_code text NOT NULL, category_name text NOT NULL,
    unit_price text NOT NULL, quantity text NOT NULL,
    PRIMARY KEY (org_id, row_no)
  )`;

const GOOD_ROW = `('fnf-test', 1, 5001, '2026-01-10', ' Ayesha Khan ', 'Ayesha.Khan@Example.com', 'Karachi',
  'P-01; P-03', 'Basmati Rice 5kg; Sugar 1kg', 'C-GRO; C-GRO', 'Groceries; Groceries', '1850.00; 165.00', '1; 4')`;
// Two products, but only one price.
const BAD_ROW = `('fnf-test', 7, 5002, '2026-01-11', 'Bilal Ahmed', 'bilal.ahmed@example.com', 'Lahore',
  'P-06; P-08', 'Mineral Water 1.5L; Mango Juice 1L', 'C-BEV; C-BEV', 'Beverages; Beverages', '90.00', '6; 2')`;

const migration = () => {
  const file = env.TEST_PG_MIGRATIONS.find((candidate) => candidate.name === "0002_first_normal_form.sql");
  if (file === undefined) throw new Error("db/migrations/0002_first_normal_form.sql is missing");
  return file.sql;
};

const drops: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const drop of drops.splice(0)) await drop();
});

async function spreadsheet(...rows: string[]): Promise<pg.Client> {
  const { client, drop } = await scratchDatabase();
  drops.push(drop);
  await client.query(FLAT_SALES);
  await client.query(`INSERT INTO staging.flat_sales VALUES ${rows.join(", ")}`);
  return client;
}

describe("migration 0002", () => {
  it("stops, names the row whose lists don't line up, and writes nothing", async () => {
    const client = await spreadsheet(GOOD_ROW, BAD_ROW);
    await expect(client.query(migration())).rejects.toThrow(/row 7\b/);
    const { rows } = await client.query("SELECT to_regclass('staging.sales_1nf') IS NULL AS nothing_written");
    expect(rows).toEqual([{ nothing_written: true }]);
  });

  it("splits lists that line up into one typed product per row, trimmed, with the email in lower case", async () => {
    const client = await spreadsheet(GOOD_ROW);
    await client.query(migration());
    const { rows } = await client.query(
      `SELECT order_number, customer_name, customer_email, product_code, product_name, unit_price::text AS price, quantity, source_row
       FROM staging.sales_1nf ORDER BY product_code`,
    );
    expect(rows).toEqual([
      { order_number: 5001, customer_name: "Ayesha Khan", customer_email: "ayesha.khan@example.com", product_code: "P-01", product_name: "Basmati Rice 5kg", price: "1850.00", quantity: 1, source_row: 1 },
      { order_number: 5001, customer_name: "Ayesha Khan", customer_email: "ayesha.khan@example.com", product_code: "P-03", product_name: "Sugar 1kg", price: "165.00", quantity: 4, source_row: 1 },
    ]);
  });
});
