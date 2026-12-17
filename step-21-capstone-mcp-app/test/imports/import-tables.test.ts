import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inRolledBackTransaction, ownerClient, saffronOwnerClient } from "../helpers/pg";

// Migration 0016 (specs/step-12-queues/data-model.md): the imports and import_rows tables, with the
// company in every key, in every tenant database. In the shared database, row-level-security.test.ts,
// data-matrix.test.ts and connector-role.test.ts cover them with every company table. This file
// checks their keys, their own rules, and the security settings in Saffron's database as well.

let shared: pg.Client;
let saffron: pg.Client;
beforeAll(async () => {
  shared = await ownerClient();
  saffron = await saffronOwnerClient();
});
afterAll(async () => {
  await shared.end();
  await saffron.end();
});

const databases = () => [
  ["the shared database", shared],
  ["Saffron's database", saffron],
] as const;

/** An import ID no fixture uses. */
const IMPORT = "00000000-0000-4000-8000-000000000123";

/** fixture-b's import, with the values given. Every column not named takes a valid value. */
function importRow(values: Partial<Record<string, unknown>> = {}): [string, unknown[]] {
  const row = {
    org_id: "fixture-b",
    import_id: IMPORT,
    created_by: "fixture_admin",
    request_id: "test-request",
    status: "queued",
    rows_total: 3,
    batches_total: 1,
    stop_reason: null,
    finished_at: null,
    ...values,
  };
  const columns = Object.keys(row);
  return [
    `INSERT INTO public.imports (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  ];
}

/** A row record of fixture-b's import above, with the values given. */
function recordRow(values: Partial<Record<string, unknown>> = {}): [string, unknown[]] {
  const row = {
    org_id: "fixture-b",
    import_id: IMPORT,
    row_number: 2,
    outcome: "failed",
    order_id: null,
    reason_code: "quantity",
    reason: "quantity must be a whole number from 1 to 1,000",
    ...values,
  };
  const columns = Object.keys(row);
  return [
    `INSERT INTO public.import_rows (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  ];
}

/** The SQLSTATE of the last statement, or "ok": each attempt runs in its own rolled-back transaction. */
async function outcome(client: pg.Client, statements: [string, unknown[]][]): Promise<string> {
  return inRolledBackTransaction(client, async () => {
    try {
      for (const [text, values] of statements) await client.query(text, values);
      return "ok";
    } catch (error) {
      return (error as { code?: string }).code ?? "no code";
    }
  });
}

describe("migration 0016, in every tenant database", () => {
  it("keys both tables by company, and ties each row record to its import and its order", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ name: string; type: string; columns: string; target: string | null }>(
        `SELECT c.conrelid::regclass::text AS name, c.contype AS type,
                (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(num, ord)
                   JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num) AS columns,
                c.confrelid::regclass::text AS target
           FROM pg_constraint c
          WHERE c.conrelid IN ('public.imports'::regclass, 'public.import_rows'::regclass)
            AND c.contype IN ('p', 'f')
          ORDER BY 1, 2, 3`,
      );
      expect(rows, name).toEqual([
        { name: "import_rows", type: "f", columns: "org_id,import_id", target: "imports" },
        { name: "import_rows", type: "f", columns: "org_id,order_id", target: "orders" },
        { name: "import_rows", type: "p", columns: "org_id,import_id,row_number", target: "-" },
        // Step 20 (migration 0022): the plan the import started on, one of the plans we sell.
        { name: "imports", type: "f", columns: "plan_id", target: "plans" },
        { name: "imports", type: "p", columns: "org_id,import_id", target: "-" },
      ]);
    }
  });

  it("indexes each person's imports by time, for the latest one", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ definition: string }>(
        "SELECT pg_get_indexdef(indexrelid) AS definition FROM pg_index WHERE indrelid = 'public.imports'::regclass AND NOT indisprimary",
      );
      expect(rows.map((row) => row.definition), name).toEqual([
        expect.stringMatching(/\(org_id, created_by, created_at DESC\)$/),
      ]);
    }
  });

  it("enables and forces row-level security on both, with one company_rows policy each", async () => {
    const companyTest = "(org_id = current_setting('app.tenant_id'::text, true))";
    for (const [name, client] of databases()) {
      const settings = await client.query(
        `SELECT relname AS table_name, relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class
          WHERE oid IN ('public.imports'::regclass, 'public.import_rows'::regclass) ORDER BY 1`,
      );
      expect(settings.rows, name).toEqual([
        { table_name: "import_rows", enabled: true, forced: true },
        { table_name: "imports", enabled: true, forced: true },
      ]);
      const policies = await client.query(
        `SELECT tablename AS table_name, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check
           FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('imports', 'import_rows') ORDER BY 1, 2`,
      );
      const policy = { policyname: "company_rows", permissive: "PERMISSIVE", roles: ["public"], cmd: "ALL", qual: companyTest, with_check: companyTest };
      expect(policies.rows, name).toEqual([
        { table_name: "import_rows", ...policy },
        { table_name: "imports", ...policy },
      ]);
    }
  });

  it("takes TRUNCATE from the owner, which row-level security doesn't cover (research R7)", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query(
        `SELECT has_table_privilege(current_user, 'public.imports', 'TRUNCATE') AS imports,
                has_table_privilege(current_user, 'public.import_rows', 'TRUNCATE') AS rows`,
      );
      expect(rows[0], name).toEqual({ imports: false, rows: false });
    }
  });

  it("gives the connector role exactly the rights the tools and the consumer need", async () => {
    // On imports: read, add, and change only the state, the reason and the end time. On import_rows:
    // read and add; a row record is never changed or removed.
    const rights = "unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'])";
    for (const [name, client] of databases()) {
      const tables = await client.query<{ item: string }>(
        `SELECT t.table_name || ':' || r.privilege AS item
           FROM unnest(ARRAY['public.imports', 'public.import_rows']) AS t(table_name), ${rights} AS r(privilege)
          WHERE has_table_privilege('stockroom_app', t.table_name, r.privilege) ORDER BY 1`,
      );
      expect(tables.rows.map((row) => row.item), name).toEqual([
        "public.import_rows:INSERT",
        "public.import_rows:SELECT",
        "public.imports:INSERT",
        "public.imports:SELECT",
      ]);
      const columns = await client.query<{ item: string }>(
        `SELECT c.relname || '.' || a.attname AS item FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
          WHERE c.oid IN ('public.imports'::regclass, 'public.import_rows'::regclass) AND a.attnum > 0 AND NOT a.attisdropped
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')
          ORDER BY 1`,
      );
      expect(columns.rows.map((row) => row.item), name).toEqual(["imports.finished_at", "imports.status", "imports.stop_reason"]);
    }
  });

  it("describes both tables for describe_schema", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ imports: string | null; rows: string | null }>(
        `SELECT obj_description('public.imports'::regclass, 'pg_class') AS imports,
                obj_description('public.import_rows'::regclass, 'pg_class') AS rows`,
      );
      expect(rows[0]?.imports, name).toMatch(/CSV/);
      expect(rows[0]?.rows, name).toMatch(/row/);
    }
  });
});

describe("the rules on public.imports", () => {
  it("accepts an import in each state it can be in", async () => {
    const at = "2026-12-09T10:00:00Z";
    for (const values of [
      { status: "queued" },
      { status: "running" },
      { status: "finished", finished_at: at },
      { status: "stopped", stop_reason: "The person who started this import is no longer an admin of this company." },
      { status: "stopped", stop_reason: "The person who started this import is no longer a member of this company.", finished_at: at },
      { status: "failed", stop_reason: "The import couldn't be queued.", finished_at: at },
    ]) {
      expect(await outcome(shared, [importRow(values)]), JSON.stringify(values)).toBe("ok");
    }
  });

  it.each([
    ["an unknown status", { status: "paused" }],
    ["a stop with no reason", { status: "stopped" }],
    ["a failure with no reason", { status: "failed", finished_at: "2026-12-09T10:00:00Z" }],
    ["a reason on a running import", { status: "running", stop_reason: "No reason." }],
    ["an end time on a queued import", { status: "queued", finished_at: "2026-12-09T10:00:00Z" }],
    ["an end time on a running import", { status: "running", finished_at: "2026-12-09T10:00:00Z" }],
    ["a finished import with no end time", { status: "finished" }],
    ["a failed import with no end time", { status: "failed", stop_reason: "The import couldn't be queued." }],
    ["no rows", { rows_total: 0 }],
    ["1,001 rows", { rows_total: 1001 }],
    ["no batch", { batches_total: 0 }],
    ["21 batches", { batches_total: 21 }],
    ["a company ID with a space", { org_id: "fixture b" }],
    ["a starter ID with a slash", { created_by: "a/b" }],
    ["a request ID over 64 characters", { request_id: "r".repeat(65) }],
    ["a request ID with a control character", { request_id: "a\nb" }],
    ["a reason over 200 characters", { status: "stopped", stop_reason: "x".repeat(201) }],
    ["a reason with a control character", { status: "stopped", stop_reason: "line\nbreak" }],
  ])("refuses %s (23514)", async (_name, values) => {
    expect(await outcome(shared, [importRow(values)])).toBe("23514");
  });

  it("refuses the same import ID twice in one company, but not in two (23505)", async () => {
    expect(await outcome(shared, [importRow(), importRow()])).toBe("23505");
    expect(await outcome(shared, [importRow(), importRow({ org_id: "fixture-a" })])).toBe("ok");
  });
});

describe("the rules on public.import_rows", () => {
  it("accepts a failed row and a done row tied to an order of the same company", async () => {
    expect(await outcome(shared, [importRow(), recordRow()])).toBe("ok");
    const done = recordRow({ row_number: 3, outcome: "done", order_id: 201, reason_code: null, reason: null });
    expect(await outcome(shared, [importRow(), done])).toBe("ok");
  });

  it.each([
    ["the header's line", { row_number: 1 }],
    ["an unknown outcome", { outcome: "skipped" }],
    ["a done row with no order", { outcome: "done", reason_code: null, reason: null }],
    ["a done row with a reason", { outcome: "done", order_id: 201 }],
    ["a failed row with an order", { order_id: 201 }],
    ["a failed row with no reason", { reason: null }],
    ["a failed row with no code", { reason_code: null }],
    ["an unknown code", { reason_code: "other" }],
    ["a reason over 300 characters", { reason: "x".repeat(301) }],
    ["a reason with a control character", { reason: "tab\there" }],
  ])("refuses %s (23514)", async (_name, values) => {
    expect(await outcome(shared, [importRow(), recordRow(values)])).toBe("23514");
  });

  it("accepts every reason code the consumer writes", async () => {
    for (const code of [
      "values",
      "quote",
      "long",
      "order_date",
      "future_date",
      "customer_id",
      "product_code",
      "quantity",
      "unknown_customer",
      "unknown_product",
      "stopped",
      "gave_up",
    ]) {
      expect(await outcome(shared, [importRow(), recordRow({ reason_code: code })]), code).toBe("ok");
    }
  });

  it("refuses a row of an import that doesn't exist, or of another company's import (23503)", async () => {
    expect(await outcome(shared, [recordRow()])).toBe("23503");
    expect(await outcome(shared, [importRow(), recordRow({ org_id: "fixture-a" })])).toBe("23503");
  });

  it("refuses a done row whose order belongs to another company (23503)", async () => {
    // Order 201 is fixture-b's; fixture-a has no order 201.
    const imported = importRow({ org_id: "fixture-a" });
    const done = recordRow({ org_id: "fixture-a", outcome: "done", order_id: 201, reason_code: null, reason: null });
    expect(await outcome(shared, [imported, done])).toBe("23503");
  });

  it("records a row at most once per import (23505)", async () => {
    expect(await outcome(shared, [importRow(), recordRow(), recordRow()])).toBe("23505");
  });

  it("has the same rules in Saffron's database", async () => {
    // Saffron's database has no fixture-b orders, so only the failed-row rules are tried there.
    expect(await outcome(saffron, [importRow({ org_id: "saffron-retail" }), recordRow({ org_id: "saffron-retail" })])).toBe("ok");
    expect(await outcome(saffron, [importRow({ org_id: "saffron-retail", status: "paused" })])).toBe("23514");
    expect(await outcome(saffron, [importRow({ org_id: "saffron-retail" }), recordRow({ org_id: "saffron-retail", row_number: 1 })])).toBe(
      "23514",
    );
  });
});
