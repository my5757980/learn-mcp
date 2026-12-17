import type { Client } from "@modelcontextprotocol/client";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedCompany } from "../db/seed.ts";
import { PERIOD } from "../scripts/sample-data-plan.ts";
import { replaceDocument } from "../src/retrieval/store";
import { testEmbedding } from "../src/retrieval/test-embedder";
import { asCompany } from "./fixtures/policies";
import { call, connectClient } from "./helpers/mcp-client";
import { ownerClient, uniqueOrgId } from "./helpers/pg";
import { seedPerson } from "./helpers/seed";

// describe_schema (FR-015, SC-006): the design exactly as the database's own catalog has it, with
// the caller's row counts. The test reads the catalog itself, as the owner, through
// information_schema, so it doesn't share the tool's queries.

type Table = {
  table: string;
  purpose: string;
  rows_in_your_company: number;
  columns: { name: string; type: string; required: boolean }[];
  primary_key: string[];
  foreign_keys: { columns: string[]; references: string; referenced_columns: string[] }[];
  unique: string[][];
  checks: string[];
};

/** Step 20: Stockroom's own billing tables, which the tool leaves out (src/sales/schema-info.ts). */
const BILLING_TABLES = ["public.plans", "public.company_plans", "public.checkout_sessions", "public.stripe_events"];

let owner: pg.Client;
let client: Client;
let orgId: string;
let result: Awaited<ReturnType<typeof call>>;
let tables: Table[];

beforeAll(async () => {
  owner = await ownerClient();
  orgId = uniqueOrgId("schema");
  await seedCompany(owner, orgId);
  // One policy document with two rules, so the policy tables' counts aren't all zero (found in the
  // end-of-step review, T053: describe_schema said 0 rows for them).
  const rules = [
    { line: 2, content: "1. New customers get at most 10%." },
    { line: 3, content: "2. Returning customers get at most 15%." },
  ];
  await asCompany(owner, orgId, (db) =>
    replaceDocument(db, "discounts", "Discount policy", rules, rules.map((rule) => testEmbedding(rule.content))),
  );
  // Step 12: one import with one row record, so the import tables' counts aren't zero either. The owner
  // isn't held by the rules, and the values are the company's own.
  await owner.query(
    `INSERT INTO public.imports (org_id, import_id, created_by, request_id, status, rows_total, batches_total, finished_at)
     VALUES ($1, '00000000-0000-4000-8000-000000000456', 'schema_reader', 'schema-request', 'finished', 1, 1, now())`,
    [orgId],
  );
  await owner.query(
    `INSERT INTO public.import_rows (org_id, import_id, row_number, outcome, reason_code, reason)
     VALUES ($1, '00000000-0000-4000-8000-000000000456', 2, 'failed', 'quantity', 'quantity must be a whole number from 1 to 1,000')`,
    [orgId],
  );
  // Step 13: one saved report with two lines, so the report tables' counts aren't zero either.
  await owner.query(
    `INSERT INTO public.sales_reports (org_id, run_id, period_start, period_end, created_by, request_id, state, step,
       orders, units, revenue_cents, ready_at, approve_by)
     VALUES ($1, '00000000-0000-4000-8000-000000000457', '2026-01-01', '2026-12-01', 'schema_reader', 'schema-request', 'waiting',
       'waiting for an admin''s approval', 1, 1, 100, now(), now() + interval '7 days')`,
    [orgId],
  );
  await owner.query(
    `INSERT INTO public.sales_report_lines (org_id, run_id, kind, line_key, label, orders, units, revenue_cents)
     VALUES ($1, '00000000-0000-4000-8000-000000000457', 'month', '2026-01', 'January 2026', 1, 1, 100),
            ($1, '00000000-0000-4000-8000-000000000457', 'month', '2026-02', 'February 2026', 0, 0, 0)`,
    [orgId],
  );
  // Step 15: one event and the company's counter, so the event tables' counts aren't zero either.
  await owner.query("INSERT INTO public.event_sequences (org_id, last_seq) VALUES ($1, 1)", [orgId]);
  await owner.query(
    `INSERT INTO public.event_outbox (org_id, seq, name, data, created_by, request_id)
     VALUES ($1, 1, 'order.created', '{"order_id": 1}'::jsonb, 'schema_reader', 'schema-request')`,
    [orgId],
  );
  client = await connectClient("modern", { token: (await seedPerson({ userId: "schema_reader", orgId })).token });
  result = await call(client, "describe_schema");
  tables = (result.structured?.tables ?? []) as Table[];
});
afterAll(async () => {
  await client.close();
  await owner.end();
});

const find = (name: string) => {
  const found = tables.find((table) => table.table === name);
  if (found === undefined) throw new Error(`${name} is missing from describe_schema`);
  return found;
};

describe("describe_schema", () => {
  it("lists every table in public and staging except the billing ones, and nothing from meta", async () => {
    expect(result.isError).toBe(false);
    const { rows } = await owner.query<{ name: string }>(
      "SELECT table_schema || '.' || table_name AS name FROM information_schema.tables WHERE table_schema IN ('public', 'staging') ORDER BY 1",
    );
    const names = rows.map((row) => row.name);
    expect(names).toEqual(expect.arrayContaining(BILLING_TABLES));
    expect(tables.map((table) => table.table).sort()).toEqual(names.filter((name) => !BILLING_TABLES.includes(name)));
    expect(tables.some((table) => table.table.startsWith("meta."))).toBe(false);
    // Step 20: not even as the target of a key. An import and a report remember their plan's ID only.
    for (const name of BILLING_TABLES) expect(JSON.stringify(result.structured)).not.toContain(name);
  });

  it("gives every column, in order, with whether it is required", async () => {
    const { rows } = await owner.query<{ name: string; column: string; required: boolean }>(
      `SELECT table_schema || '.' || table_name AS name, column_name AS column, is_nullable = 'NO' AS required
       FROM information_schema.columns WHERE table_schema IN ('public', 'staging') ORDER BY table_schema, table_name, ordinal_position`,
    );
    for (const table of tables) {
      const expected = rows.filter((row) => row.name === table.table).map((row) => ({ name: row.column, required: row.required }));
      expect(table.columns.map(({ name, required }) => ({ name, required })), table.table).toEqual(expected);
    }
    expect(find("public.order_items").columns.find((column) => column.name === "unit_price")?.type).toBe("numeric(12,2)");
  });

  it("gives every primary key and foreign key", async () => {
    const { rows } = await owner.query<{ name: string; kind: string; columns: string[]; target: string | null }>(
      `SELECT tc.table_schema || '.' || tc.table_name AS name, tc.constraint_type AS kind,
              array_agg(kcu.column_name::text ORDER BY kcu.ordinal_position) AS columns,
              (SELECT min(ccu.table_schema || '.' || ccu.table_name) FROM information_schema.constraint_column_usage AS ccu
               WHERE ccu.constraint_schema = tc.constraint_schema AND ccu.constraint_name = tc.constraint_name) AS target
       FROM information_schema.table_constraints AS tc
       JOIN information_schema.key_column_usage AS kcu
         ON kcu.constraint_schema = tc.constraint_schema AND kcu.constraint_name = tc.constraint_name
       WHERE tc.table_schema IN ('public', 'staging') AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY')
       GROUP BY tc.table_schema, tc.table_name, tc.constraint_type, tc.constraint_schema, tc.constraint_name`,
    );
    for (const row of rows.filter(({ name, target }) => !BILLING_TABLES.includes(name) && !BILLING_TABLES.includes(target ?? ""))) {
      const table = find(row.name);
      if (row.kind === "PRIMARY KEY") expect(table.primary_key, row.name).toEqual(row.columns);
      else expect(table.foreign_keys, row.name).toContainEqual(expect.objectContaining({ columns: row.columns, references: row.target }));
    }
    expect(find("public.order_items").foreign_keys).toHaveLength(2);
    expect(find("public.customers").unique).toContainEqual(["org_id", "email"]);
    expect(find("public.order_items").checks).toContainEqual("CHECK ((quantity > 0))");
  });

  it("gives each table's purpose from its comment", async () => {
    const { rows } = await owner.query<{ name: string; purpose: string }>(
      `SELECT n.nspname || '.' || c.relname AS name, obj_description(c.oid, 'pg_class') AS purpose
       FROM pg_class AS c JOIN pg_namespace AS n ON n.oid = c.relnamespace
       WHERE c.relkind = 'r' AND n.nspname IN ('public', 'staging')`,
    );
    for (const row of rows) {
      expect(row.purpose, row.name).toMatch(/\S/);
      if (!BILLING_TABLES.includes(row.name)) expect(find(row.name).purpose).toBe(row.purpose);
    }
  });

  it("counts the caller's own rows, and gives the company's first and last order dates", async () => {
    for (const table of tables) {
      // The table names come from the catalog query above, never from input.
      const { rows } = await owner.query(`SELECT count(*)::int AS n FROM ${table.table} WHERE org_id = $1`, [orgId]);
      // Step 16: every call adds an audit row after its answer, so the log has grown since the count.
      if (table.table === "public.audit_log") expect(table.rows_in_your_company).toBeLessThanOrEqual(rows[0].n);
      else expect(table.rows_in_your_company, table.table).toBe(rows[0].n);
    }
    expect(find("public.orders").rows_in_your_company).toBeGreaterThan(0);
    expect(find("public.policy_documents").rows_in_your_company).toBe(1);
    expect(find("public.policy_passages").rows_in_your_company).toBe(2);
    expect(find("public.imports").rows_in_your_company).toBe(1);
    expect(find("public.import_rows").rows_in_your_company).toBe(1);
    expect(find("public.sales_reports").rows_in_your_company).toBe(1);
    expect(find("public.sales_report_lines").rows_in_your_company).toBe(2);
    expect(find("public.event_sequences").rows_in_your_company).toBe(1);
    expect(find("public.event_outbox").rows_in_your_company).toBe(1);
    expect(result.structured).toMatchObject({ company_first_order: PERIOD.first, company_last_order: PERIOD.last });
    expect(result.text).toContain(PERIOD.first);
  });

  it("works for a company with no data yet, with zero rows and no dates", async () => {
    const empty = await connectClient("modern", { token: (await seedPerson({ userId: "schema_empty", orgId: uniqueOrgId("empty") })).token });
    try {
      const answer = await call(empty, "describe_schema");
      expect(answer.isError).toBe(false);
      expect(answer.structured).toMatchObject({ company_first_order: null, company_last_order: null });
      for (const table of answer.structured?.tables as Table[]) expect(table.rows_in_your_company).toBe(0);
    } finally {
      await empty.close();
    }
  });
});
