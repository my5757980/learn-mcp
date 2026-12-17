import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inRolledBackTransaction, ownerClient, saffronOwnerClient } from "../helpers/pg";

// Migration 0017 (specs/step-13-cloudflare-workflows/data-model.md): the sales_reports and
// sales_report_lines tables, with the company in every key, in every tenant database. In the shared
// database, row-level-security.test.ts, data-matrix.test.ts and connector-role.test.ts cover them
// with every company table. This file checks their keys, their own rules, and the security settings
// in Saffron's database as well. Step 14's migration 0018 (specs/step-14-tasks/data-model.md) turns
// the year into a period of whole months; test/reports/report-tasks-migration.test.ts checks its new
// rules.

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

/** A run ID no fixture uses. */
const RUN = "00000000-0000-4000-8000-000000000456";
const AT = "2026-12-09T10:00:00Z";
const LATER = "2026-12-16T10:00:00Z";

/** The totals and window of a saved report. */
const SAVED = { orders: 10, units: 25, revenue_cents: 123450, ready_at: AT, approve_by: LATER };
/** An approval claim. */
const APPROVED = { approved_by: "fixture_admin", approved_at: AT };

/** fixture-b's run, with the values given. Every column not named takes a valid value. */
function runRow(values: Partial<Record<string, unknown>> = {}): [string, unknown[]] {
  const row = {
    org_id: "fixture-b",
    run_id: RUN,
    period_start: "2026-01-01",
    period_end: "2026-12-01",
    created_by: "fixture_member",
    request_id: "test-request",
    state: "building",
    step: "starting",
    ...values,
  };
  const columns = Object.keys(row);
  return [
    `INSERT INTO public.sales_reports (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
    Object.values(row),
  ];
}

/** A line of fixture-b's run above, with the values given. */
function lineRow(values: Partial<Record<string, unknown>> = {}): [string, unknown[]] {
  const row = {
    org_id: "fixture-b",
    run_id: RUN,
    kind: "month",
    line_key: "2026-03",
    label: "March 2026",
    orders: 3,
    units: 7,
    revenue_cents: 45000,
    ...values,
  };
  const columns = Object.keys(row);
  return [
    `INSERT INTO public.sales_report_lines (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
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

describe("migration 0017, in every tenant database", () => {
  it("keys both tables by company, and ties each line to its run", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ name: string; type: string; columns: string; target: string | null }>(
        `SELECT c.conrelid::regclass::text AS name, c.contype AS type,
                (SELECT string_agg(a.attname, ',' ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY AS k(num, ord)
                   JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num) AS columns,
                c.confrelid::regclass::text AS target
           FROM pg_constraint c
          WHERE c.conrelid IN ('public.sales_reports'::regclass, 'public.sales_report_lines'::regclass)
            AND c.contype IN ('p', 'f')
          ORDER BY 1, 2, 3`,
      );
      expect(rows, name).toEqual([
        { name: "sales_report_lines", type: "f", columns: "org_id,run_id", target: "sales_reports" },
        { name: "sales_report_lines", type: "p", columns: "org_id,run_id,kind,line_key", target: "-" },
        // Step 20 (migration 0022): the plan the run started on, one of the plans we sell.
        { name: "sales_reports", type: "f", columns: "plan_id", target: "plans" },
        { name: "sales_reports", type: "p", columns: "org_id,run_id", target: "-" },
      ]);
    }
  });

  it("indexes each company's runs by time, for the latest one", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ definition: string }>(
        "SELECT pg_get_indexdef(indexrelid) AS definition FROM pg_index WHERE indrelid = 'public.sales_reports'::regclass AND NOT indisprimary",
      );
      expect(rows.map((row) => row.definition), name).toEqual([expect.stringMatching(/\(org_id, created_at DESC\)$/)]);
    }
  });

  it("enables and forces row-level security on both, with one company_rows policy each", async () => {
    const companyTest = "(org_id = current_setting('app.tenant_id'::text, true))";
    for (const [name, client] of databases()) {
      const settings = await client.query(
        `SELECT relname AS table_name, relrowsecurity AS enabled, relforcerowsecurity AS forced FROM pg_class
          WHERE oid IN ('public.sales_reports'::regclass, 'public.sales_report_lines'::regclass) ORDER BY 1`,
      );
      expect(settings.rows, name).toEqual([
        { table_name: "sales_report_lines", enabled: true, forced: true },
        { table_name: "sales_reports", enabled: true, forced: true },
      ]);
      const policies = await client.query(
        `SELECT tablename AS table_name, policyname, permissive, roles::text[] AS roles, cmd, qual, with_check
           FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('sales_reports', 'sales_report_lines') ORDER BY 1, 2`,
      );
      const policy = { policyname: "company_rows", permissive: "PERMISSIVE", roles: ["public"], cmd: "ALL", qual: companyTest, with_check: companyTest };
      expect(policies.rows, name).toEqual([
        { table_name: "sales_report_lines", ...policy },
        { table_name: "sales_reports", ...policy },
      ]);
    }
  });

  it("takes TRUNCATE from the owner, which row-level security doesn't cover", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query(
        `SELECT has_table_privilege(current_user, 'public.sales_reports', 'TRUNCATE') AS runs,
                has_table_privilege(current_user, 'public.sales_report_lines', 'TRUNCATE') AS lines`,
      );
      expect(rows[0], name).toEqual({ runs: false, lines: false });
    }
  });

  it("gives the connector role exactly the rights the tools and the Workflow need", async () => {
    // On sales_reports: read, add, and change only the state columns, and from step 14 (migration
    // 0018) the columns a task moves along. On sales_report_lines: read and add; a saved line is never
    // changed or removed. Sorted byte by byte, so the order doesn't depend on the database's collation.
    const rights = "unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'])";
    for (const [name, client] of databases()) {
      const tables = await client.query<{ item: string }>(
        `SELECT t.table_name || ':' || r.privilege AS item
           FROM unnest(ARRAY['public.sales_reports', 'public.sales_report_lines']) AS t(table_name), ${rights} AS r(privilege)
          WHERE has_table_privilege('stockroom_app', t.table_name, r.privilege) ORDER BY 1`,
      );
      expect(tables.rows.map((row) => row.item), name).toEqual([
        "public.sales_report_lines:INSERT",
        "public.sales_report_lines:SELECT",
        "public.sales_reports:INSERT",
        "public.sales_reports:SELECT",
      ]);
      const columns = await client.query<{ item: string }>(
        `SELECT c.relname || '.' || a.attname AS item FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
          WHERE c.oid IN ('public.sales_reports'::regclass, 'public.sales_report_lines'::regclass) AND a.attnum > 0 AND NOT a.attisdropped
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')
          ORDER BY (c.relname || '.' || a.attname) COLLATE "C"`,
      );
      expect(columns.rows.map((row) => row.item), name).toEqual([
        "sales_reports.answer",
        "sales_reports.answer_by",
        "sales_reports.answered_at",
        "sales_reports.approve_by",
        "sales_reports.approved_at",
        "sales_reports.approved_by",
        "sales_reports.asked_at",
        "sales_reports.cancel_reason",
        "sales_reports.cancelled_by",
        "sales_reports.ended_at",
        "sales_reports.error",
        "sales_reports.orders",
        "sales_reports.orders_to_read",
        "sales_reports.pages_read",
        "sales_reports.pages_total",
        "sales_reports.published_at",
        "sales_reports.ready_at",
        "sales_reports.refusal_reason",
        "sales_reports.revenue_cents",
        "sales_reports.state",
        "sales_reports.step",
        "sales_reports.units",
        "sales_reports.updated_at",
      ]);
    }
  });

  it("describes both tables for describe_schema", async () => {
    for (const [name, client] of databases()) {
      const { rows } = await client.query<{ runs: string | null; lines: string | null }>(
        `SELECT obj_description('public.sales_reports'::regclass, 'pg_class') AS runs,
                obj_description('public.sales_report_lines'::regclass, 'pg_class') AS lines`,
      );
      expect(rows[0]?.runs, name).toMatch(/sales report run/);
      expect(rows[0]?.lines, name).toMatch(/lines/);
    }
  });
});

describe("the rules on public.sales_reports", () => {
  it("accepts a run in each state it can be in", async () => {
    for (const values of [
      { state: "building" },
      { state: "building", step: "reading orders, page 3 of 10" },
      { state: "waiting", ...SAVED },
      { state: "approved", ...SAVED, ...APPROVED },
      { state: "published", ...SAVED, ...APPROVED, published_at: AT, ended_at: AT },
      { state: "refused", ...SAVED, ...APPROVED, refusal_reason: "the approver is no longer an admin", ended_at: AT },
      { state: "expired", ...SAVED, ended_at: LATER },
      { state: "expired", ...SAVED, ...APPROVED, ended_at: LATER },
      { state: "failed", error: "The database didn't answer. Start a new report.", ended_at: AT },
      { state: "waiting", orders: 0, units: 0, revenue_cents: 0, ready_at: AT, approve_by: LATER },
    ]) {
      expect(await outcome(shared, [runRow(values)]), JSON.stringify(values)).toBe("ok");
    }
  });

  it.each([
    ["an unknown state", { state: "paused" }],
    ["a period that starts before 2000", { period_start: "1999-12-01", period_end: "2000-01-01" }],
    ["a period that doesn't start on the first", { period_start: "2026-01-02" }],
    ["a company ID with a space", { org_id: "fixture b" }],
    ["a starter ID with a slash", { created_by: "a/b" }],
    ["a request ID over 64 characters", { request_id: "r".repeat(65) }],
    ["a request ID with a control character", { request_id: "a\nb" }],
    ["an empty step", { step: "" }],
    ["a step over 100 characters", { step: "s".repeat(101) }],
    ["a step with a control character", { step: "a\tb" }],
    ["a failed run with no error", { state: "failed", ended_at: AT }],
    ["an error on a building run", { error: "No error." }],
    ["an error over 300 characters", { state: "failed", error: "x".repeat(301), ended_at: AT }],
    ["a failed run with a saved report", { state: "failed", error: "Failed.", ended_at: AT, ...SAVED }],
    ["a failed run with no end time", { state: "failed", error: "Failed." }],
    ["a waiting run with no saved report", { state: "waiting" }],
    ["a building run with a saved report", { ...SAVED }],
    ["half a saved report", { state: "waiting", ...SAVED, units: null }],
    ["a window that ends before the save", { state: "waiting", ...SAVED, approve_by: "2026-12-01T00:00:00Z" }],
    ["negative orders", { state: "waiting", ...SAVED, orders: -1 }],
    ["negative revenue", { state: "waiting", ...SAVED, revenue_cents: -1 }],
    ["an approved run with no approver", { state: "approved", ...SAVED }],
    ["an approver with no time", { state: "approved", ...SAVED, approved_by: "fixture_admin" }],
    ["an approver on a waiting run", { state: "waiting", ...SAVED, ...APPROVED }],
    ["an approver ID with a slash", { state: "approved", ...SAVED, approved_by: "a/b", approved_at: AT }],
    ["a published run with no publication time", { state: "published", ...SAVED, ...APPROVED, ended_at: AT }],
    ["a publication time on an approved run", { state: "approved", ...SAVED, ...APPROVED, published_at: AT }],
    ["a published run with no end time", { state: "published", ...SAVED, ...APPROVED, published_at: AT }],
    ["a refused run with no reason", { state: "refused", ...SAVED, ...APPROVED, ended_at: AT }],
    ["a reason on a published run", { state: "published", ...SAVED, ...APPROVED, published_at: AT, ended_at: AT, refusal_reason: "No." }],
    ["a reason over 200 characters", { state: "refused", ...SAVED, ...APPROVED, refusal_reason: "x".repeat(201), ended_at: AT }],
    ["an end time on a waiting run", { state: "waiting", ...SAVED, ended_at: AT }],
  ])("refuses %s (23514)", async (_name, values) => {
    expect(await outcome(shared, [runRow(values)])).toBe("23514");
  });

  it("refuses the same run ID twice in one company, but not in two (23505)", async () => {
    expect(await outcome(shared, [runRow(), runRow()])).toBe("23505");
    expect(await outcome(shared, [runRow(), runRow({ org_id: "fixture-a" })])).toBe("ok");
  });
});

describe("the rules on public.sales_report_lines", () => {
  it("accepts a line of each kind", async () => {
    expect(
      await outcome(shared, [
        runRow(),
        lineRow(),
        lineRow({ kind: "product", line_key: "P-01", label: "Basmati Rice 5kg" }),
        lineRow({ kind: "customer", line_key: "12", label: "Ali Traders" }),
        lineRow({ line_key: "2026-04", label: "April 2026", orders: 0, units: 0, revenue_cents: 0 }),
      ]),
    ).toBe("ok");
  });

  it.each([
    ["an unknown kind", { kind: "city" }],
    ["a month key that isn't a month", { line_key: "2026-13" }],
    ["a month key in another shape", { line_key: "March" }],
    ["an empty key", { kind: "product", line_key: "" }],
    ["a key over 64 characters", { kind: "product", line_key: "k".repeat(65) }],
    ["an empty label", { label: "" }],
    ["a label over 200 characters", { label: "l".repeat(201) }],
    ["a label with a control character", { label: "a\nb" }],
    ["negative orders", { orders: -1 }],
    ["negative units", { units: -1 }],
    ["negative revenue", { revenue_cents: -1 }],
  ])("refuses %s (23514)", async (_name, values) => {
    expect(await outcome(shared, [runRow(), lineRow(values)])).toBe("23514");
  });

  it("refuses a line of a run that doesn't exist, or of another company's run (23503)", async () => {
    expect(await outcome(shared, [lineRow()])).toBe("23503");
    expect(await outcome(shared, [runRow(), lineRow({ org_id: "fixture-a" })])).toBe("23503");
  });

  it("saves a line at most once per run (23505)", async () => {
    expect(await outcome(shared, [runRow(), lineRow(), lineRow()])).toBe("23505");
  });

  it("has the same rules in Saffron's database", async () => {
    expect(await outcome(saffron, [runRow({ org_id: "saffron-retail" }), lineRow({ org_id: "saffron-retail" })])).toBe("ok");
    expect(await outcome(saffron, [runRow({ org_id: "saffron-retail", state: "paused" })])).toBe("23514");
    expect(
      await outcome(saffron, [runRow({ org_id: "saffron-retail" }), lineRow({ org_id: "saffron-retail", line_key: "2026-13" })]),
    ).toBe("23514");
  });
});
