import { env } from "cloudflare:workers";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setCompany } from "../db/tenant.ts";
import { runInTenantTransaction, sql } from "../src/sales/db";
import { COMPANY_TABLES, NEW_ROW, countVisible } from "./helpers/company-tables";
import { inRolledBackTransaction, matrixClient, ownerClient } from "./helpers/pg";

// Row-level security, forced on the eight company tables by migration 0010 (FR-021 to FR-023,
// FR-025, SC-007, SC-008; research R6 and R7). The rules are checked three ways: in the catalog,
// as matrix_writer with no company set (it has every right on the tables and no bypass, so only the
// rules can stop it), and as stockroom_app on one connection used again and again, as Hyperdrive's
// pool uses it. Every write is inside a transaction that is rolled back.

/** The test both the USING and the WITH CHECK of each policy must be, as Postgres prints it. */
const COMPANY_TEST = "(org_id = current_setting('app.tenant_id'::text, true))";

/** What a query that is only allowed to see the company it set must find there. */
const ORDERS = { "fixture-a": 5, "fixture-b": 2 } as const;

let owner: pg.Client;
let writer: pg.Client;
let app: pg.Client;
beforeAll(async () => {
  owner = await ownerClient();
  writer = await matrixClient();
  // Through the binding, as the Worker connects.
  app = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString });
  app.on("error", () => {});
  await app.connect();
});
afterAll(async () => {
  await app.end();
  await writer.end();
  await owner.end();
});

/** The error a statement fails with, or undefined when it succeeds. */
async function failure(statement: Promise<unknown>): Promise<{ code?: string; message?: string } | undefined> {
  try {
    await statement;
    return undefined;
  } catch (error) {
    return error as { code?: string; message?: string };
  }
}

/** The company setting and the orders a connection sees outside any transaction. */
async function leftBehind(client: pg.Client): Promise<{ setting: string | null; orders: number }> {
  const { rows } = await client.query<{ setting: string | null; orders: number }>(
    "SELECT current_setting('app.tenant_id', true) AS setting, (SELECT count(*)::int FROM public.orders) AS orders",
  );
  return rows[0];
}

/**
 * The policies a table has beside company_rows. Step 15 (migration 0019): on the event outbox, a
 * restrictive policy that lets a delete remove only events past the 30 days kept, whoever runs it.
 */
const EXTRA_POLICIES: Record<string, Record<string, unknown>[]> = {
  "public.event_outbox": [
    {
      policyname: "expired_only",
      permissive: "RESTRICTIVE",
      roles: ["public"],
      cmd: "DELETE",
      qual: "(occurred_at < (now() - '30 days'::interval))",
      with_check: null,
    },
  ],
};

describe("the catalog", () => {
  it("forces the rules on every table with an org_id column, the eight company tables among them", async () => {
    const { rows } = await owner.query<{ table_name: string; enabled: boolean; forced: boolean }>(`
      SELECT n.nspname || '.' || c.relname AS table_name, c.relrowsecurity AS enabled, c.relforcerowsecurity AS forced
      FROM pg_class AS c
      JOIN pg_namespace AS n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'staging')
        AND EXISTS (SELECT 1 FROM pg_attribute AS a WHERE a.attrelid = c.oid AND a.attname = 'org_id' AND NOT a.attisdropped)
      ORDER BY 1`);
    expect(rows.map((row) => row.table_name)).toEqual(expect.arrayContaining([...COMPANY_TABLES]));
    for (const row of rows) expect(row, row.table_name).toEqual({ table_name: row.table_name, enabled: true, forced: true });
  });

  it("gives each of those tables one policy, company_rows, for every account and every command", async () => {
    const tables = await owner.query<{ table_name: string }>(`
      SELECT DISTINCT table_schema || '.' || table_name AS table_name FROM information_schema.columns
      WHERE table_schema IN ('public', 'staging') AND column_name = 'org_id'`);
    const { rows } = await owner.query(`
      SELECT schemaname || '.' || tablename AS table_name, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check
      FROM pg_policies WHERE schemaname IN ('public', 'staging') ORDER BY 1, 2`);
    for (const { table_name } of tables.rows) {
      expect(rows.filter((row) => row.table_name === table_name)).toEqual([
        {
          table_name,
          policyname: "company_rows",
          permissive: "PERMISSIVE",
          roles: ["public"],
          cmd: "ALL",
          qual: COMPANY_TEST,
          with_check: COMPANY_TEST,
        },
        ...(EXTRA_POLICIES[table_name] ?? []).map((policy) => ({ table_name, ...policy })),
      ]);
    }
  });
});

describe("with no company set, the rules fail closed", () => {
  it.each(COMPANY_TABLES)("%s shows matrix_writer no rows, and refuses its INSERT (42501)", async (table) => {
    expect(await inRolledBackTransaction(writer, async () => (await writer.query(countVisible(table))).rows[0].n)).toBe(0);
    const error = await inRolledBackTransaction(writer, () => failure(writer.query(NEW_ROW[table], ["fixture-a"])));
    expect(error?.code).toBe("42501");
    expect(error?.message).toMatch(/violates row-level security policy/);
  });

  it("ends the company with its transaction, so the next one on the connection sees no company and no rows", async () => {
    // COMMIT in a finally block: a transaction left open would hold its locks until the file ends.
    let seen: number;
    await writer.query("BEGIN");
    try {
      await setCompany(writer, "fixture-a");
      seen = (await writer.query(countVisible("public.orders"))).rows[0].n;
    } finally {
      await writer.query("COMMIT");
    }
    expect(seen).toBe(ORDERS["fixture-a"]);

    await inRolledBackTransaction(writer, async () => {
      const after = await leftBehind(writer);
      expect(after.orders).toBe(0);
      // NULL on a fresh connection, and '' once a transaction has set it locally (the spike).
      expect(["", null]).toContain(after.setting);
    });
  });
});

describe("100 calls on one pooled connection (SC-008)", () => {
  it("each see only their own company's orders, and leave no company set behind", async () => {
    for (let n = 0; n < 100; n++) {
      const orgId = n % 2 === 0 ? "fixture-a" : "fixture-b";
      // No org_id filter here: only the rules keep the other company's orders out.
      const seen = await runInTenantTransaction(app, { orgId, mode: "read" }, ({ query }) =>
        query<{ org_id: string; orders: number }>(
          sql`SELECT org_id, count(*)::int AS orders FROM public.orders WHERE $1::text IS NOT NULL GROUP BY org_id`,
        ),
      );
      expect(seen, `call ${n + 1}`).toEqual([{ org_id: orgId, orders: ORDERS[orgId] }]);
      const after = await leftBehind(app);
      expect(after.orders, `after call ${n + 1}`).toBe(0);
      expect(["", null]).toContain(after.setting);
    }
  });
});

describe("the owner's TRUNCATE (research R7)", () => {
  // Row-level security doesn't cover TRUNCATE, so migration 0010 takes the right from the owner.
  it.each(COMPANY_TABLES)("is refused on %s (42501)", async (table) => {
    // Postgres checks the right before it takes the table's lock. If the right were still there,
    // TRUNCATE would wait for every reader of the table, and make every later reader wait behind it,
    // so the lock wait is capped, and the transaction is rolled back either way.
    const error = await inRolledBackTransaction(owner, async () => {
      await owner.query("SET LOCAL lock_timeout = '2s'");
      return failure(owner.query(`TRUNCATE ${table}`));
    });
    expect(error?.code).toBe("42501");
  });
});
