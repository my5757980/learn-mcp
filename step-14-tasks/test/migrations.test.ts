import type pg from "pg";
import { afterEach, describe, expect, it } from "vitest";
import { applyMigrations, applyMigrationsToEvery } from "../db/runner.ts";
import { scratchDatabase } from "./helpers/pg";

// The migration runner (FR-005, SC-001; US1 scenarios 1 to 4), on empty scratch databases with
// small inline migrations. The real migrations are tested by design.test.ts and the global setup,
// which applies them with this same runner.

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
    const files = [created("0001", "customers"), created("0002", "orders")];
    const lines: string[] = [];
    const result = await applyMigrations(client, files, (line) => lines.push(line));
    expect(result).toEqual({ applied: ["0001_create_customers.sql", "0002_create_orders.sql"], skipped: [] });
    expect(await tables(client)).toEqual(["customers", "orders"]);
    expect(await recorded(client)).toEqual(["0001_create_customers.sql", "0002_create_orders.sql"]);
    const { rows } = await client.query<{ checksum: string }>("SELECT checksum FROM meta.schema_migrations");
    for (const row of rows) expect(row.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(lines).toEqual(["applied 0001_create_customers.sql", "applied 0002_create_orders.sql"]);
  });

  it("applies nothing the second time", async () => {
    const client = await scratch();
    const files = [created("0001", "customers"), created("0002", "orders")];
    await applyMigrations(client, files, quiet);
    const lines: string[] = [];
    const again = await applyMigrations(client, files, (line) => lines.push(line));
    expect(again).toEqual({ applied: [], skipped: ["0001_create_customers.sql", "0002_create_orders.sql"] });
    expect(lines).toEqual(["already applied 0001_create_customers.sql", "already applied 0002_create_orders.sql"]);
  });

  it("treats Windows and Unix line endings as the same file", async () => {
    const client = await scratch();
    await applyMigrations(client, [{ name: "0001_two_lines.sql", sql: "CREATE TABLE a (id int);\nCREATE TABLE b (id int);" }], quiet);
    const again = await applyMigrations(client, [{ name: "0001_two_lines.sql", sql: "CREATE TABLE a (id int);\r\nCREATE TABLE b (id int);" }], quiet);
    expect(again.skipped).toEqual(["0001_two_lines.sql"]);
  });

  it("leaves neither the failed file's table nor its record, and names the file", async () => {
    const client = await scratch();
    const broken = { name: "0002_broken.sql", sql: "CREATE TABLE orders (id integer PRIMARY KEY);\nSELECT * FROM no_such_table;" };
    await expect(applyMigrations(client, [created("0001", "customers"), broken], quiet)).rejects.toThrow(
      /0002_broken\.sql.*no_such_table/s,
    );
    // The first file stays applied; the broken one left nothing, not even its first statement.
    expect(await tables(client)).toEqual(["customers"]);
    expect(await recorded(client)).toEqual(["0001_create_customers.sql"]);
  });

  it("stops before running anything when an applied file was edited, and names it", async () => {
    const client = await scratch();
    await applyMigrations(client, [created("0001", "customers")], quiet);
    const edited = { name: "0001_create_customers.sql", sql: "CREATE TABLE customers (id bigint PRIMARY KEY);" };
    await expect(applyMigrations(client, [edited, created("0002", "orders")], quiet)).rejects.toThrow(
      /0001_create_customers\.sql.*changed/s,
    );
    expect(await tables(client)).toEqual(["customers"]);
    expect(await recorded(client)).toEqual(["0001_create_customers.sql"]);
  });

  it("stops when an applied file is missing, rather than carry on without it", async () => {
    const client = await scratch();
    await applyMigrations(client, [created("0001", "customers")], quiet);
    await expect(applyMigrations(client, [created("0002", "orders")], quiet)).rejects.toThrow(
      /0001_create_customers\.sql.*missing/s,
    );
    expect(await tables(client)).toEqual(["customers"]);
  });

  it.each([
    ["a repeated number", [created("0001", "customers"), created("0001", "orders")]],
    ["numbers out of order", [created("0002", "orders"), created("0001", "customers")]],
    ["a name in the wrong form", [{ name: "1_customers.sql", sql: "SELECT 1" }]],
    ["capital letters", [{ name: "0001_Customers.sql", sql: "SELECT 1" }]],
  ])("refuses %s before running anything", async (_case, files) => {
    const client = await scratch();
    await expect(applyMigrations(client, files, quiet)).rejects.toThrow(/migration/i);
    expect(await tables(client)).toEqual([]);
  });
});

// Step 07: one numbered set of migrations for every tenant database (FR-018, SC-008).
describe("applyMigrationsToEvery", () => {
  const files = [created("0001", "customers"), created("0002", "orders")];

  it("brings every tenant database to the same list, and a second run applies nothing", async () => {
    const databases = [
      { name: "shared", client: await scratch() },
      { name: "saffron", client: await scratch() },
    ];
    const lines: string[] = [];
    const first = await applyMigrationsToEvery(databases, files, (line) => lines.push(line));
    expect(first).toEqual([
      { name: "shared", applied: ["0001_create_customers.sql", "0002_create_orders.sql"], skipped: [] },
      { name: "saffron", applied: ["0001_create_customers.sql", "0002_create_orders.sql"], skipped: [] },
    ]);
    expect(await recorded(databases[0].client)).toEqual(await recorded(databases[1].client));
    expect(lines).toContain("saffron: applied 0002_create_orders.sql");

    const second = await applyMigrationsToEvery(databases, files, quiet);
    expect(second.map((result) => result.applied)).toEqual([[], []]);
  });

  it("stops at the first failure, naming the database and the migration, and a re-run carries on there", async () => {
    const shared = await scratch();
    const saffron = await scratch();
    const later = await scratch();
    // An object in the way of 0002 in the second database only.
    await saffron.query("CREATE TABLE public.orders (x integer)");
    const databases = [
      { name: "shared", client: shared },
      { name: "saffron", client: saffron },
      { name: "later", client: later },
    ];
    await expect(applyMigrationsToEvery(databases, files, quiet)).rejects.toThrow(/^saffron: 0002_create_orders\.sql failed/);
    expect(await recorded(shared)).toEqual(["0001_create_customers.sql", "0002_create_orders.sql"]);
    expect(await recorded(saffron)).toEqual(["0001_create_customers.sql"]);
    // The run stopped, so the database after the failing one wasn't touched.
    expect(await tables(later)).toEqual([]);

    await saffron.query("DROP TABLE public.orders");
    const rerun = await applyMigrationsToEvery(databases, files, quiet);
    expect(rerun).toEqual([
      { name: "shared", applied: [], skipped: ["0001_create_customers.sql", "0002_create_orders.sql"] },
      { name: "saffron", applied: ["0002_create_orders.sql"], skipped: ["0001_create_customers.sql"] },
      { name: "later", applied: ["0001_create_customers.sql", "0002_create_orders.sql"], skipped: [] },
    ]);
  });
});
