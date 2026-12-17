// What describe_schema reports (FR-015, research R11): the design as the database's own catalog
// has it, so the description can never drift from the migrations.
//
// The tables, columns, keys, rules and purposes come from the catalog (pg_class, pg_attribute,
// pg_constraint and the table comments from migration 0005), through catalog(): they are the same
// for every company. Only the row counts depend on the company, and they come from one fixed query
// that names each table as a constant, never from catalog text.
import { type TenantDb, sql } from "./db";
import { COMPANY_DATES } from "./questions";

export interface TableInfo {
  table: string;
  purpose: string;
  rows_in_your_company: number;
  columns: { name: string; type: string; required: boolean }[];
  primary_key: string[];
  foreign_keys: { columns: string[]; references: string; referenced_columns: string[] }[];
  unique: string[][];
  checks: string[];
}

export interface SchemaInfo {
  company_first_order: string | null;
  company_last_order: string | null;
  tables: TableInfo[];
}

const TABLES = sql`
  SELECT n.nspname || '.' || c.relname AS table_name, coalesce(obj_description(c.oid, 'pg_class'), '') AS purpose
  FROM pg_class AS c
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'staging')
  ORDER BY n.nspname, c.relname`;

const COLUMNS = sql`
  SELECT n.nspname || '.' || c.relname AS table_name, a.attname::text AS name,
         format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required
  FROM pg_attribute AS a
  JOIN pg_class AS c ON c.oid = a.attrelid
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('public', 'staging') AND a.attnum > 0 AND NOT a.attisdropped
  ORDER BY n.nspname, c.relname, a.attnum`;

// p: primary key, f: foreign key, u: unique, c: check. The columns keep the key's own order.
const CONSTRAINTS = sql`
  SELECT n.nspname || '.' || c.relname AS table_name, con.contype::text AS kind,
         array(SELECT a.attname::text FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, position)
               JOIN pg_attribute AS a ON a.attrelid = con.conrelid AND a.attnum = k.attnum
               ORDER BY k.position) AS columns,
         fn.nspname || '.' || fc.relname AS referenced_table,
         array(SELECT a.attname::text FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, position)
               JOIN pg_attribute AS a ON a.attrelid = con.confrelid AND a.attnum = k.attnum
               ORDER BY k.position) AS referenced_columns,
         pg_get_constraintdef(con.oid) AS definition
  FROM pg_constraint AS con
  JOIN pg_class AS c ON c.oid = con.conrelid
  JOIN pg_namespace AS n ON n.oid = c.relnamespace
  LEFT JOIN pg_class AS fc ON fc.oid = con.confrelid
  LEFT JOIN pg_namespace AS fn ON fn.oid = fc.relnamespace
  WHERE n.nspname IN ('public', 'staging') AND con.contype IN ('p', 'f', 'u', 'c')
  ORDER BY n.nspname, c.relname, con.contype, con.conname`;

// The caller's rows in each table, in one round trip. A new table needs a line here too;
// test/describe-schema.test.ts fails until it has one.
const ROW_COUNTS = sql`
  SELECT 'public.categories' AS table_name, count(*)::int AS n FROM public.categories WHERE org_id = $1
  UNION ALL SELECT 'public.company_playbook_entries', count(*)::int FROM public.company_playbook_entries WHERE org_id = $1
  UNION ALL SELECT 'public.company_playbooks', count(*)::int FROM public.company_playbooks WHERE org_id = $1
  UNION ALL SELECT 'public.company_settings', count(*)::int FROM public.company_settings WHERE org_id = $1
  UNION ALL SELECT 'public.customers', count(*)::int FROM public.customers WHERE org_id = $1
  UNION ALL SELECT 'public.event_outbox', count(*)::int FROM public.event_outbox WHERE org_id = $1
  UNION ALL SELECT 'public.event_sequences', count(*)::int FROM public.event_sequences WHERE org_id = $1
  UNION ALL SELECT 'public.import_rows', count(*)::int FROM public.import_rows WHERE org_id = $1
  UNION ALL SELECT 'public.imports', count(*)::int FROM public.imports WHERE org_id = $1
  UNION ALL SELECT 'public.order_items', count(*)::int FROM public.order_items WHERE org_id = $1
  UNION ALL SELECT 'public.orders', count(*)::int FROM public.orders WHERE org_id = $1
  UNION ALL SELECT 'public.policy_documents', count(*)::int FROM public.policy_documents WHERE org_id = $1
  UNION ALL SELECT 'public.policy_passages', count(*)::int FROM public.policy_passages WHERE org_id = $1
  UNION ALL SELECT 'public.products', count(*)::int FROM public.products WHERE org_id = $1
  UNION ALL SELECT 'public.sales_report_lines', count(*)::int FROM public.sales_report_lines WHERE org_id = $1
  UNION ALL SELECT 'public.sales_reports', count(*)::int FROM public.sales_reports WHERE org_id = $1
  UNION ALL SELECT 'public.tenants', count(*)::int FROM public.tenants WHERE org_id = $1
  UNION ALL SELECT 'staging.flat_sales', count(*)::int FROM staging.flat_sales WHERE org_id = $1
  UNION ALL SELECT 'staging.resolved_conflicts', count(*)::int FROM staging.resolved_conflicts WHERE org_id = $1
  UNION ALL SELECT 'staging.sales_1nf', count(*)::int FROM staging.sales_1nf WHERE org_id = $1`;

/**
 * Step 20: Stockroom's own billing tables. They aren't part of the company's sales data, and what a person
 * may see of them is what get_my_plan shows, so they are left out here, with the keys that point at them.
 */
const NOT_DESCRIBED: ReadonlySet<string> = new Set(["public.plans", "public.company_plans", "public.checkout_sessions", "public.stripe_events"]);

/** Reads the design from the catalog, and the caller's row counts and order dates. */
export async function describeSchema(db: TenantDb): Promise<SchemaInfo> {
  const tables = (await db.catalog<{ table_name: string; purpose: string }>(TABLES)).filter(({ table_name }) => !NOT_DESCRIBED.has(table_name));
  const columns = await db.catalog<{ table_name: string; name: string; type: string; required: boolean }>(COLUMNS);
  const constraints = await db.catalog<{
    table_name: string;
    kind: "p" | "f" | "u" | "c";
    columns: string[];
    referenced_table: string | null;
    referenced_columns: string[];
    definition: string;
  }>(CONSTRAINTS);
  const counts = new Map(
    (await db.query<{ table_name: string; n: number }>(ROW_COUNTS)).map((row) => [row.table_name, row.n]),
  );
  const [dates] = await db.query<{ first_order: string | null; last_order: string | null }>(COMPANY_DATES);

  return {
    company_first_order: dates.first_order,
    company_last_order: dates.last_order,
    tables: tables.map(({ table_name, purpose }) => {
      const own = constraints.filter((constraint) => constraint.table_name === table_name);
      return {
        table: table_name,
        purpose,
        rows_in_your_company: counts.get(table_name) ?? 0,
        columns: columns
          .filter((column) => column.table_name === table_name)
          .map(({ name, type, required }) => ({ name, type, required })),
        primary_key: own.find((constraint) => constraint.kind === "p")?.columns ?? [],
        foreign_keys: own
          .filter((constraint) => constraint.kind === "f" && !NOT_DESCRIBED.has(constraint.referenced_table ?? ""))
          .map((constraint) => ({
            columns: constraint.columns,
            references: constraint.referenced_table ?? "",
            referenced_columns: constraint.referenced_columns,
          })),
        unique: own.filter((constraint) => constraint.kind === "u").map((constraint) => constraint.columns),
        checks: own.filter((constraint) => constraint.kind === "c").map((constraint) => constraint.definition),
      };
    }),
  };
}
