import type pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { applyMigrations } from "../db/runner.ts";
import { scratchDatabase } from "./helpers/pg";

// The migration runner, on empty scratch databases with small inline migrations. The real migrations run through the same
// runner before every test run (test/global-setup.ts), and database-rules.test.ts checks what they made.

const created = (number: string, table: string) => ({
  name: `${number}_create_${table}.sql`,
  sql: `CREATE TABLE ${table} (id integer PRIMARY KEY);`,
});

const drops: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const drop of drops.splice(0)) await drop();
});

async function scratch(): Promise<pg.Client> {
  const { client, drop } = await scratchDatabase();
  drops.push(drop);
  return client;
}

async function tables(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY 1",
  );
  return rows.map((row) => row.name);
}

async function recorded(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ name: string }>("SELECT name FROM meta.schema_migrations ORDER BY name");
  return rows.map((row) => row.name);
}

const quiet = () => {};

describe("the migration runner", () => {
  it("applies every file in order on a fresh database, and records each one with its checksum", async () => {
    const client = await scratch();
    const files = [created("0001", "products"), created("0002", "suppliers")];
    const lines: string[] = [];
    const result = await applyMigrations(client, files, (line) => lines.push(line));
    expect(result).toEqual({ applied: ["0001_create_products.sql", "0002_create_suppliers.sql"], skipped: [] });
    expect(await tables(client)).toEqual(["products", "suppliers"]);
    expect(await recorded(client)).toEqual(["0001_create_products.sql", "0002_create_suppliers.sql"]);
    const { rows } = await client.query<{ checksum: string }>("SELECT checksum FROM meta.schema_migrations");
    for (const row of rows) expect(row.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(lines).toEqual(["applied 0001_create_products.sql", "applied 0002_create_suppliers.sql"]);
  });

  it("applies nothing the second time", async () => {
    const client = await scratch();
    const files = [created("0001", "products"), created("0002", "suppliers")];
    await applyMigrations(client, files, quiet);
    const lines: string[] = [];
    const again = await applyMigrations(client, files, (line) => lines.push(line));
    expect(again).toEqual({ applied: [], skipped: ["0001_create_products.sql", "0002_create_suppliers.sql"] });
    expect(lines).toEqual(["already applied 0001_create_products.sql", "already applied 0002_create_suppliers.sql"]);
  });

  it("treats Windows and Unix line endings as the same file", async () => {
    const client = await scratch();
    await applyMigrations(client, [{ name: "0001_two_lines.sql", sql: "CREATE TABLE a (id int);\nCREATE TABLE b (id int);" }], quiet);
    const again = await applyMigrations(client, [{ name: "0001_two_lines.sql", sql: "CREATE TABLE a (id int);\r\nCREATE TABLE b (id int);" }], quiet);
    expect(again.skipped).toEqual(["0001_two_lines.sql"]);
  });

  it("leaves neither the failed file's table nor its record, and names the file", async () => {
    const client = await scratch();
    const broken = { name: "0002_broken.sql", sql: "CREATE TABLE suppliers (id integer PRIMARY KEY);\nSELECT * FROM no_such_table;" };
    await expect(applyMigrations(client, [created("0001", "products"), broken], quiet)).rejects.toThrow(
      /0002_broken\.sql.*no_such_table/s,
    );
    // The first file stays applied; the broken one left nothing, not even its first statement.
    expect(await tables(client)).toEqual(["products"]);
    expect(await recorded(client)).toEqual(["0001_create_products.sql"]);
  });

  it("stops before running anything when an applied file was edited, and names it", async () => {
    const client = await scratch();
    await applyMigrations(client, [created("0001", "products")], quiet);
    const edited = { name: "0001_create_products.sql", sql: "CREATE TABLE products (id bigint PRIMARY KEY);" };
    await expect(applyMigrations(client, [edited, created("0002", "suppliers")], quiet)).rejects.toThrow(
      /0001_create_products\.sql.*changed/s,
    );
    expect(await tables(client)).toEqual(["products"]);
    expect(await recorded(client)).toEqual(["0001_create_products.sql"]);
  });

  it("stops when an applied file is missing, rather than carry on without it", async () => {
    const client = await scratch();
    await applyMigrations(client, [created("0001", "products")], quiet);
    await expect(applyMigrations(client, [created("0002", "suppliers")], quiet)).rejects.toThrow(
      /0001_create_products\.sql.*missing/s,
    );
    expect(await tables(client)).toEqual(["products"]);
  });

  it.each([
    ["a repeated number", [created("0001", "products"), created("0001", "suppliers")]],
    ["numbers out of order", [created("0002", "suppliers"), created("0001", "products")]],
    ["a name in the wrong form", [{ name: "1_products.sql", sql: "SELECT 1" }]],
    ["capital letters", [{ name: "0001_Products.sql", sql: "SELECT 1" }]],
  ])("refuses %s before running anything", async (_case, files) => {
    const client = await scratch();
    await expect(applyMigrations(client, files, quiet)).rejects.toThrow(/migration/i);
    expect(await tables(client)).toEqual([]);
  });
});
