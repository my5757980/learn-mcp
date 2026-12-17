import { env } from "cloudflare:workers";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { DatabaseUnavailableError, forTenant, sql } from "../src/sales/db";
import { ownerClient, uniqueOrgId } from "./helpers/pg";

// The Worker's database role, stockroom_app, made by migration 0007 (FR-004, FR-005, FR-009,
// FR-025, SC-007), and step 05's reader, retired by migration 0008. stockroom_app can read the
// company tables, add orders and save a company's settings, and nothing else: it can't bypass
// row-level security, change the design or empty a table, and it can't borrow those powers from
// another role. It replaces step 05's read-only.test.ts.

/**
 * The tables that hold company rows: step 06's eight, step 07's tenants (migration 0011) and
 * company_settings (migration 0012), step 08's policy tables (migration 0013), step 10's
 * playbook tables (migration 0015), step 12's import tables (migration 0016), step 13's report tables (migration 0017),
 * step 15's event tables (migration 0019), and step 20's billing tables (migration 0021).
 */
const COMPANY_TABLES = [
  "public.categories",
  "public.customers",
  "public.order_items",
  "public.orders",
  "public.products",
  "staging.flat_sales",
  "staging.resolved_conflicts",
  "staging.sales_1nf",
  "public.tenants",
  "public.company_settings",
  "public.policy_documents",
  "public.policy_passages",
  "public.company_playbooks",
  "public.company_playbook_entries",
  "public.imports",
  "public.import_rows",
  "public.sales_reports",
  "public.sales_report_lines",
  "public.event_sequences",
  "public.event_outbox",
  "public.audit_log",
  "public.company_plans",
  "public.checkout_sessions",
  "public.stripe_events",
];
/**
 * The only tables a tool adds rows to: create_order's two, update_company_settings' one,
 * add_policy_document's two (step 08), update_company_playbook's two (step 10), and the import
 * tables, which bulk_import_orders and the queue consumer add to (step 12), the report
 * tables, which start_sales_report and the Workflow add to (step 13), the event tables, which
 * every change that raises an event adds to (step 15), the audit log, which every tool call adds to
 * (step 16), and the billing tables, which the plans page and Stripe's webhook add to (step 20).
 */
const INSERT_TABLES = [
  "public.company_settings",
  "public.order_items",
  "public.orders",
  "public.policy_documents",
  "public.policy_passages",
  "public.company_playbooks",
  "public.company_playbook_entries",
  "public.imports",
  "public.import_rows",
  "public.sales_reports",
  "public.sales_report_lines",
  "public.event_sequences",
  "public.event_outbox",
  "public.audit_log",
  "public.company_plans",
  "public.checkout_sessions",
  "public.stripe_events",
];
/**
 * The only tables stockroom_app may remove rows from, by name: add_policy_document replaces a
 * document, update_company_playbook rewrites a list of the playbook whole, and the hourly relay
 * removes events past the 30 days kept (step 15), which a restrictive policy enforces (below).
 */
const DELETE_TABLES = ["public.company_playbook_entries", "public.event_outbox", "public.policy_documents", "public.policy_passages"];

let owner: pg.Client;
let app: pg.Client;
beforeAll(async () => {
  owner = await ownerClient();
  // Through the binding, as the Worker connects.
  app = new pg.Client({ connectionString: env.HYPERDRIVE.connectionString });
  app.on("error", () => {});
  await app.connect();
});
afterAll(async () => {
  await app.end();
  await owner.end();
});

/** One-column answers from the owner's client, as a list. */
async function list(text: string, values: unknown[] = []): Promise<unknown[]> {
  const { rows } = await owner.query<{ item: unknown }>(text, values);
  return rows.map((row) => row.item);
}

describe("stockroom_app's attributes", () => {
  it("can log in here, and is not a superuser, can't bypass the rules, and can't make roles or databases", async () => {
    const { rows } = await owner.query(
      `SELECT rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolconfig
         FROM pg_roles WHERE rolname = 'stockroom_app'`,
    );
    expect(rows).toEqual([
      {
        rolcanlogin: true,
        rolsuper: false,
        rolbypassrls: false,
        rolcreaterole: false,
        rolcreatedb: false,
        rolconfig: expect.arrayContaining(["statement_timeout=5s"]),
      },
    ]);
  });

  it("isn't a member of any role that is a superuser or bypasses the rules", async () => {
    // Every such role on this server, so the check can't pass by looking at none.
    expect(await list("SELECT rolname AS item FROM pg_roles WHERE rolsuper OR rolbypassrls")).toEqual(
      expect.arrayContaining(["postgres", "stockroom_owner"]),
    );
    expect(
      await list(
        `SELECT rolname AS item FROM pg_roles
          WHERE (rolsuper OR rolbypassrls) AND pg_has_role('stockroom_app', oid, 'MEMBER')`,
      ),
    ).toEqual([]);
  });
});

describe("stockroom_app's rights", () => {
  it("has SELECT on the company tables, and INSERT only on the tables a tool adds rows to", async () => {
    for (const table of COMPANY_TABLES) {
      const { rows } = await owner.query<{ can_select: boolean; can_insert: boolean }>(
        `SELECT has_table_privilege('stockroom_app', $1::text, 'SELECT') AS can_select,
                has_table_privilege('stockroom_app', $1::text, 'INSERT') AS can_insert`,
        [table],
      );
      expect(rows[0], table).toEqual({ can_select: true, can_insert: INSERT_TABLES.includes(table) });
    }
  });

  // has_table_privilege looks at rights on the whole table, so company_settings' UPDATE on five of
  // its columns (checked below) doesn't count here.
  it("has no UPDATE, TRUNCATE, REFERENCES or TRIGGER on any whole table, DELETE only on the policy, playbook-entry and event outbox tables, and nothing on meta", async () => {
    expect(
      await list(
        `SELECT c.oid::regclass::text AS item
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname IN ('public', 'staging', 'meta') AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
            AND has_table_privilege('stockroom_app', c.oid, 'UPDATE, TRUNCATE, REFERENCES, TRIGGER')`,
      ),
    ).toEqual([]);
    expect(
      await list(
        `SELECT n.nspname || '.' || c.relname AS item
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname IN ('public', 'staging', 'meta') AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
            AND has_table_privilege('stockroom_app', c.oid, 'DELETE')
          ORDER BY 1`,
      ),
    ).toEqual(DELETE_TABLES);
    // A policy document's title and time may change when it is replaced; nothing else.
    expect(
      await list(
        `SELECT a.attname::text AS item FROM pg_attribute a
          WHERE a.attrelid = 'public.policy_documents'::regclass AND a.attnum > 0
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')
          ORDER BY 1`,
      ),
    ).toEqual(["title", "updated_at"]);
    // Step 10: a playbook's two targets, and who changed it and when; never org_id, so no call can
    // move a playbook to another company (migration 0015).
    expect(
      await list(
        `SELECT a.attname::text AS item FROM pg_attribute a
          WHERE a.attrelid = 'public.company_playbooks'::regclass AND a.attnum > 0
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')
          ORDER BY 1`,
      ),
    ).toEqual(["monthly_order_target", "monthly_revenue_target", "updated_at", "updated_by"]);
    // Step 12: an import's state, the reason it stopped or failed, and when it ended; never org_id,
    // its starter or its totals (migration 0016). A row record is never changed.
    expect(
      await list(
        `SELECT a.attname::text AS item FROM pg_attribute a
          WHERE a.attrelid = 'public.imports'::regclass AND a.attnum > 0
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')
          ORDER BY 1`,
      ),
    ).toEqual(["finished_at", "status", "stop_reason"]);
    expect(
      await list(
        `SELECT a.attname::text AS item FROM pg_attribute a
          WHERE a.attrelid = 'public.import_rows'::regclass AND a.attnum > 0
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')`,
      ),
    ).toEqual([]);
    // Step 13: a run's state columns; never org_id, the run ID, its year or who started it
    // (migration 0017). A saved line is never changed. Step 14 (migration 0018): the ten new columns
    // that change as a task runs; never the period, which replaces the year. Sorted byte by byte, so
    // the order doesn't depend on the database's collation.
    expect(
      await list(
        `SELECT a.attname::text AS item FROM pg_attribute a
          WHERE a.attrelid = 'public.sales_reports'::regclass AND a.attnum > 0
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')
          ORDER BY a.attname COLLATE "C"`,
      ),
    ).toEqual([
      "answer",
      "answer_by",
      "answered_at",
      "approve_by",
      "approved_at",
      "approved_by",
      "asked_at",
      "cancel_reason",
      "cancelled_by",
      "ended_at",
      "error",
      "orders",
      "orders_to_read",
      "pages_read",
      "pages_total",
      "published_at",
      "ready_at",
      "refusal_reason",
      "revenue_cents",
      "state",
      "step",
      "units",
      "updated_at",
    ]);
    expect(
      await list(
        `SELECT a.attname::text AS item FROM pg_attribute a
          WHERE a.attrelid = 'public.sales_report_lines'::regclass AND a.attnum > 0
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')`,
      ),
    ).toEqual([]);
    // Step 15 (migration 0019): the counter, which gives the next event its number, and an event's
    // delivery columns; never its company, number, ID, name, content, or who and what raised it.
    expect(
      await list(
        `SELECT a.attname::text AS item FROM pg_attribute a
          WHERE a.attrelid = 'public.event_sequences'::regclass AND a.attnum > 0
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')`,
      ),
    ).toEqual(["last_seq"]);
    expect(
      await list(
        `SELECT a.attname::text AS item FROM pg_attribute a
          WHERE a.attrelid = 'public.event_outbox'::regclass AND a.attnum > 0
            AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')
          ORDER BY a.attname COLLATE "C"`,
      ),
    ).toEqual(["published_at", "set_aside_at", "set_aside_reason"]);
    expect(
      await list(
        `SELECT c.oid::regclass::text AS item
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'meta' AND has_table_privilege('stockroom_app', c.oid, 'SELECT, INSERT')`,
      ),
    ).toEqual([]);
    const { rows } = await owner.query(
      `SELECT has_schema_privilege('stockroom_app', 'meta', 'USAGE') AS meta_usage,
              has_schema_privilege('stockroom_app', 'public', 'CREATE') AS public_create,
              has_schema_privilege('stockroom_app', 'staging', 'CREATE') AS staging_create`,
    );
    expect(rows).toEqual([{ meta_usage: false, public_create: false, staging_create: false }]);
  });
});

describe("stockroom_app and the tenants table (step 07)", () => {
  it("may only read it: no INSERT, UPDATE, DELETE or TRUNCATE, so no call can move a company", async () => {
    const { rows } = await owner.query(
      `SELECT has_table_privilege('stockroom_app', 'public.tenants', 'SELECT') AS can_select,
              has_table_privilege('stockroom_app', 'public.tenants', 'INSERT, UPDATE, DELETE, TRUNCATE') AS can_change,
              has_any_column_privilege('stockroom_app', 'public.tenants', 'INSERT, UPDATE') AS can_change_a_column`,
    );
    expect(rows).toEqual([{ can_select: true, can_change: false, can_change_a_column: false }]);
  });

  it("is refused a change to a company's tier, through the binding (42501)", async () => {
    await app.query("BEGIN");
    try {
      const error = await app
        .query("UPDATE public.tenants SET tier = 'shared', database_binding = NULL WHERE org_id = 'saffron-retail'")
        .catch((caught: unknown) => caught);
      expect((error as { code?: string }).code).toBe("42501");
    } finally {
      await app.query("ROLLBACK");
    }
  });
});

describe("stockroom_app and the company_settings table (step 07)", () => {
  it("may read it and add a row, but not delete one or empty the table", async () => {
    const { rows } = await owner.query(
      `SELECT has_table_privilege('stockroom_app', 'public.company_settings', 'SELECT') AS can_select,
              has_table_privilege('stockroom_app', 'public.company_settings', 'INSERT') AS can_insert,
              has_table_privilege('stockroom_app', 'public.company_settings', 'UPDATE') AS can_update_every_column,
              has_table_privilege('stockroom_app', 'public.company_settings', 'DELETE') AS can_delete,
              has_table_privilege('stockroom_app', 'public.company_settings', 'TRUNCATE') AS can_truncate`,
    );
    expect(rows).toEqual([
      { can_select: true, can_insert: true, can_update_every_column: false, can_delete: false, can_truncate: false },
    ]);
  });

  it("may change only the three settings and the two audit columns, never org_id", async () => {
    const { rows } = await owner.query<{ name: string; can_update: boolean }>(
      `SELECT a.attname::text AS name,
              has_column_privilege('stockroom_app', 'public.company_settings'::regclass, a.attnum, 'UPDATE') AS can_update
         FROM pg_attribute a
        WHERE a.attrelid = 'public.company_settings'::regclass AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attname`,
    );
    expect(Object.fromEntries(rows.map((row) => [row.name, row.can_update]))).toEqual({
      currency: true,
      fiscal_year_start: true,
      org_id: false,
      sales_threshold: true,
      updated_at: true,
      updated_by: true,
    });
  });

  it("leaves the owner no TRUNCATE on it", async () => {
    const { rows } = await owner.query(
      "SELECT has_table_privilege(current_user, 'public.company_settings', 'TRUNCATE') AS can_truncate",
    );
    expect(rows).toEqual([{ can_truncate: false }]);
  });
});

describe("stockroom_app and the event outbox (step 15)", () => {
  it("removes an event past the 30 days kept, but never a younger one, even of its own company", async () => {
    const orgId = uniqueOrgId("connector-events");
    const { rows } = await owner.query<{ event_id: string }>(
      `INSERT INTO public.event_outbox (org_id, seq, name, data, created_by, request_id, occurred_at)
       VALUES ($1, 1, 'order.created', '{"order_id": 1}'::jsonb, 'connector_events', 'connector-request', now() - interval '31 days'),
              ($1, 2, 'order.created', '{"order_id": 2}'::jsonb, 'connector_events', 'connector-request', now() - interval '29 days')
       RETURNING event_id::text`,
      [orgId],
    );
    try {
      const [old, young] = rows.map((row) => row.event_id);
      const remove = (eventId: string) =>
        forTenant({ connectionString: env.HYPERDRIVE.connectionString, orgId, mode: "write" }, ({ query }) =>
          query(sql`DELETE FROM public.event_outbox WHERE org_id = $1 AND event_id = $2::uuid RETURNING seq`, eventId),
        );
      expect(await remove(young)).toHaveLength(0);
      expect(await remove(old)).toHaveLength(1);
      const left = await owner.query("SELECT seq::int AS seq FROM public.event_outbox WHERE org_id = $1", [orgId]);
      expect(left.rows).toEqual([{ seq: 2 }]);
    } finally {
      await owner.query("DELETE FROM public.event_outbox WHERE org_id = $1", [orgId]);
    }
  });

  it.each([
    ["renumber an event", "UPDATE public.event_outbox SET seq = seq + 1000"],
    ["change an event's content", "UPDATE public.event_outbox SET data = '{}'::jsonb"],
    ["move an event to another company", "UPDATE public.event_outbox SET org_id = 'fixture-a'"],
    ["move a counter to another company", "UPDATE public.event_sequences SET org_id = 'fixture-a'"],
    ["delete a counter", "DELETE FROM public.event_sequences"],
    ["empty the outbox", "TRUNCATE public.event_outbox"],
  ])("can't %s (42501)", async (_what, statement) => {
    await app.query("BEGIN");
    try {
      const error = await app.query(statement).catch((caught: unknown) => caught);
      expect((error as { code?: string }).code).toBe("42501");
    } finally {
      await app.query("ROLLBACK");
    }
  });
});

describe("stockroom_app and the billing tables (step 20)", () => {
  /** The columns of a table that the role may change. */
  const changeable = (table: string) =>
    list(
      `SELECT a.attname::text AS item FROM pg_attribute a
        WHERE a.attrelid = $1::regclass AND a.attnum > 0
          AND has_column_privilege('stockroom_app', a.attrelid, a.attnum, 'UPDATE')
        ORDER BY a.attname COLLATE "C"`,
      [table],
    );

  it("reads the price list and can never change it", async () => {
    const { rows } = await owner.query(
      `SELECT has_table_privilege('stockroom_app', 'public.plans', 'SELECT') AS can_select,
              has_table_privilege('stockroom_app', 'public.plans', 'INSERT, UPDATE, DELETE, TRUNCATE') AS can_change,
              has_any_column_privilege('stockroom_app', 'public.plans', 'INSERT, UPDATE') AS can_change_a_column`,
    );
    expect(rows).toEqual([{ can_select: true, can_change: false, can_change_a_column: false }]);
  });

  it("may change what Stripe says about a plan and a Checkout session, never whose they are or what was bought", async () => {
    expect(await changeable("public.company_plans")).toEqual([
      "ends_at",
      "last_event_at",
      "plan_id",
      "status",
      "stripe_customer_id",
      "stripe_subscription_id",
      "updated_at",
    ]);
    expect(await changeable("public.checkout_sessions")).toEqual(["state", "subscription_id"]);
    // A handled event is never changed, so it can't be made to count again.
    expect(await changeable("public.stripe_events")).toEqual([]);
  });

  it.each([
    ["raise a plan's limit", "UPDATE public.plans SET monthly_credits = 1000000"],
    ["add a plan", "INSERT INTO public.plans (plan_id, rank, name, monthly_price_cents, monthly_credits) VALUES ('gift', 9, 'Gift', 0, 1000000)"],
    ["move a plan to another company", "UPDATE public.company_plans SET org_id = 'fixture-a'"],
    ["delete a company's plan", "DELETE FROM public.company_plans"],
    ["move a Checkout session to another company", "UPDATE public.checkout_sessions SET org_id = 'fixture-a'"],
    ["change what a Checkout session bought", "UPDATE public.checkout_sessions SET plan_id = 'team'"],
    ["delete a Checkout session", "DELETE FROM public.checkout_sessions"],
    ["change a handled event", "UPDATE public.stripe_events SET outcome = 'ignored'"],
    ["forget a handled event", "DELETE FROM public.stripe_events"],
    ["empty the handled events", "TRUNCATE public.stripe_events"],
  ])("can't %s (42501)", async (_what, statement) => {
    await app.query("BEGIN");
    try {
      const error = await app.query(statement).catch((caught: unknown) => caught);
      expect((error as { code?: string }).code).toBe("42501");
    } finally {
      await app.query("ROLLBACK");
    }
  });

  it("runs one function with its owner's rights, the webhook's narrow lookup, which no other role may run", async () => {
    // A SECURITY DEFINER function sees past row-level security, so there is exactly one.
    expect(
      await list(
        `SELECT n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS item
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')`,
      ),
    ).toEqual(["public.company_for_checkout(reference text)"]);
    const { rows } = await owner.query(
      `SELECT has_function_privilege('stockroom_app', oid, 'EXECUTE') AS the_connector,
              has_function_privilege('public', oid, 'EXECUTE') AS everyone,
              proconfig, prorettype::regtype::text AS returns
         FROM pg_proc WHERE oid = 'public.company_for_checkout(text)'::regprocedure`,
    );
    expect(rows).toEqual([{ the_connector: true, everyone: false, proconfig: ["search_path=pg_catalog, pg_temp"], returns: "text" }]);
  });
});

describe("as stockroom_app, through the binding", () => {
  it.each([
    ["create a table in public", "CREATE TABLE public.sneaky (id integer)"],
    ["create a table in staging", "CREATE TABLE staging.sneaky (id integer)"],
    ["add a column", "ALTER TABLE public.orders ADD COLUMN sneaky integer"],
    ["drop a table", "DROP TABLE public.order_items"],
    ["empty a table", "TRUNCATE public.orders"],
    ["change a product", "UPDATE public.products SET list_price = 0"],
    ["delete a customer", "DELETE FROM public.customers"],
    ["move a company's settings to another company", "UPDATE public.company_settings SET org_id = 'fixture-a'"],
    ["delete a company's settings", "DELETE FROM public.company_settings"],
  ])("can't %s (42501)", async (_what, statement) => {
    // Inside a transaction that is always rolled back, so even a broken rule can't harm the data.
    await app.query("BEGIN");
    try {
      const error = await app.query(statement).catch((caught: unknown) => caught);
      // 42501: insufficient_privilege.
      expect((error as { code?: string }).code).toBe("42501");
    } finally {
      await app.query("ROLLBACK");
    }
  });
});

describe("stockroom_app's statement timeout", () => {
  let logged: MockInstance<typeof console.error>;
  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => logged.mockRestore());

  it("stops a query that runs past 5 s, as the retryable error", async () => {
    const error = await forTenant(
      { connectionString: env.HYPERDRIVE.connectionString, orgId: "fixture-a", mode: "read" },
      ({ query }) => query(sql`SELECT pg_sleep(6) WHERE $1::text IS NOT NULL`),
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(DatabaseUnavailableError);
    expect((error as DatabaseUnavailableError).kind).toBe("timeout");
    // 57014 is the server cancelling the statement: the role's timeout, not the driver's.
    const lines = logged.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
    expect(lines.find((line) => line.ref === (error as DatabaseUnavailableError).reference)).toMatchObject({
      code: "57014",
    });
  }, 15_000);
});

describe("the gaps from book lesson 19.10", () => {
  it("leaves stockroom_app one SECURITY DEFINER function to run: the webhook's narrow lookup (step 20)", async () => {
    expect(
      await list(
        `SELECT p.oid::regprocedure::text AS item
           FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
          WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')
            AND has_function_privilege('stockroom_app', p.oid, 'EXECUTE')`,
      ),
    ).toEqual(["company_for_checkout(text)"]);
  });

  it("leaves stockroom_app no view that runs with its owner's rights, and no materialized view", async () => {
    expect(
      await list(
        `SELECT c.oid::regclass::text AS item
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
            AND has_table_privilege('stockroom_app', c.oid, 'SELECT')
            AND (c.relkind = 'm'
                 OR (c.relkind = 'v' AND NOT coalesce(c.reloptions @> ARRAY['security_invoker=true'], false)))`,
      ),
    ).toEqual([]);
  });
});

describe("step 05's reader, retired", () => {
  it("can't log in", async () => {
    expect(await list("SELECT rolcanlogin AS item FROM pg_roles WHERE rolname = 'stockroom_reader'")).toEqual([false]);
  });

  it("holds no right on the database, the schemas or any table, and no default privileges", async () => {
    // Read from the access lists themselves, because PUBLIC's own rights (USAGE on public,
    // CONNECT) would make has_*_privilege say yes for any role.
    const reader = "'stockroom_reader'::regrole";
    expect(
      await list(
        `SELECT c.oid::regclass::text || ' ' || a.privilege_type AS item
           FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace, aclexplode(c.relacl) a
          WHERE n.nspname IN ('public', 'staging') AND a.grantee = ${reader}`,
      ),
    ).toEqual([]);
    expect(
      await list(
        `SELECT n.nspname || ' ' || a.privilege_type AS item
           FROM pg_namespace n, aclexplode(n.nspacl) a
          WHERE n.nspname IN ('public', 'staging') AND a.grantee = ${reader}`,
      ),
    ).toEqual([]);
    expect(
      await list(
        `SELECT a.privilege_type AS item FROM pg_database d, aclexplode(d.datacl) a
          WHERE d.datname = current_database() AND a.grantee = ${reader}`,
      ),
    ).toEqual([]);
    expect(
      await list(`SELECT a.privilege_type AS item FROM pg_default_acl d, aclexplode(d.defaclacl) a WHERE a.grantee = ${reader}`),
    ).toEqual([]);
  });
});
