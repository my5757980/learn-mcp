// The tables that hold company rows, and the statements the tests of the database's own rules
// try on them (test/row-level-security.test.ts and test/data-matrix.test.ts). The table and column
// names are constants of this file, never input, and every value goes in as $1 or $2.

/**
 * The tables, in an order the foreign keys accept. Step 07 adds public.tenants (migration 0011) and
 * public.company_settings (migration 0012). Step 08 adds public.policy_documents and
 * public.policy_passages (migration 0013). Step 10 adds public.company_playbooks and
 * public.company_playbook_entries (migration 0015). Step 12 adds public.imports and
 * public.import_rows (migration 0016). Step 13 adds public.sales_reports and public.sales_report_lines
 * (migration 0017). Step 15 adds public.event_sequences and public.event_outbox (migration 0019).
 * Step 16 adds public.audit_log (migration 0020). Step 20 adds public.company_plans,
 * public.checkout_sessions and public.stripe_events (migration 0021); the price list, public.plans, holds
 * no company's rows.
 */
export const COMPANY_TABLES = [
  "public.categories",
  "public.products",
  "public.customers",
  "public.orders",
  "public.order_items",
  "staging.flat_sales",
  "staging.sales_1nf",
  "staging.resolved_conflicts",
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
] as const;
export type CompanyTable = (typeof COMPANY_TABLES)[number];

/**
 * The tables where stockroom_app may change the column CHANGE sets: company_settings, whose setting
 * columns update_company_settings writes; policy_documents, whose title add_policy_document
 * replaces (step 08); company_playbooks, whose targets update_company_playbook writes (step
 * 10); imports, whose status the queue consumer writes (step 12); sales_reports, whose state
 * the Workflow and approve_report write (step 13); and event_sequences, whose counter gives the next
 * event its number, and event_outbox, whose delivery columns the events consumer writes (step 15); and
 * company_plans and checkout_sessions, whose plan and state Stripe's webhook writes (step 20). On the
 * others, the right itself is missing.
 */
export const APP_MAY_CHANGE: readonly CompanyTable[] = [
  "public.company_settings",
  "public.policy_documents",
  "public.company_playbooks",
  "public.imports",
  "public.sales_reports",
  "public.event_sequences",
  "public.event_outbox",
  "public.company_plans",
  "public.checkout_sessions",
];

/**
 * The tables where stockroom_app may remove rows: the policy tables, because add_policy_document
 * replaces a document (step 08, migration 0013), and the playbook's entries, because
 * update_company_playbook rewrites a list whole (step 10, migration 0015), and the event outbox,
 * because the hourly relay removes events past the 30 days kept (step 15, migration 0019), which a
 * second, restrictive policy enforces. The rules still hide every other company's rows.
 */
export const APP_MAY_REMOVE: readonly CompanyTable[] = [
  "public.policy_documents",
  "public.policy_passages",
  "public.company_playbook_entries",
  "public.event_outbox",
];

/**
 * Adds one row for the company $1. The other values are fixture-b's own (category S-1, customer 1,
 * order 201, product P-9), so a row for fixture-b would pass every foreign key, and only the rules
 * can refuse it. Every key is one that no fixture uses (M-1, P-900, 900).
 */
export const NEW_ROW: Record<CompanyTable, string> = {
  "public.categories": "INSERT INTO public.categories (org_id, category_code, name) VALUES ($1, 'M-1', 'Matrix category')",
  "public.products": `
    INSERT INTO public.products (org_id, product_code, name, category_code, list_price)
    VALUES ($1, 'P-900', 'Matrix product', 'S-1', 1.00)`,
  "public.customers": `
    INSERT INTO public.customers (org_id, customer_id, name, email, city)
    VALUES ($1, 900, 'Matrix customer', 'matrix@example.com', 'Matrix city')`,
  "public.orders": `
    INSERT INTO public.orders (org_id, order_id, order_date, customer_id, created_by)
    VALUES ($1, 900, date '2026-05-01', 1, 'matrix_writer')`,
  "public.order_items": `
    INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
    VALUES ($1, 201, 'P-9', 1, 250.00)`,
  "staging.flat_sales": `
    INSERT INTO staging.flat_sales (org_id, row_no, order_number, order_date, customer_name, customer_email,
      customer_city, product_code, product_name, category_code, category_name, unit_price, quantity)
    VALUES ($1, 900, 900, date '2026-05-01', 'Matrix customer', 'matrix@example.com',
      'Matrix city', 'P-900', 'Matrix product', 'M-1', 'Matrix category', '1.00', '1')`,
  "staging.sales_1nf": `
    INSERT INTO staging.sales_1nf (org_id, order_number, order_date, customer_name, customer_email, customer_city,
      product_code, product_name, category_code, category_name, unit_price, quantity, source_row)
    VALUES ($1, 900, date '2026-05-01', 'Matrix customer', 'matrix@example.com', 'Matrix city',
      'P-900', 'Matrix product', 'M-1', 'Matrix category', 1.00, 1, 900)`,
  "staging.resolved_conflicts": `
    INSERT INTO staging.resolved_conflicts (org_id, entity, entity_key, field, kept_value, replaced_value, rows_affected)
    VALUES ($1, 'customer', 'matrix@example.com', 'city', 'Matrix city', 'Old city', 1)`,
  // A company's tier record. The key is the company itself, so a row for fixture-b repeats its key,
  // but the rules refuse it before the key is checked.
  "public.tenants": "INSERT INTO public.tenants (org_id, tier) VALUES ($1, 'shared')",
  // A company's settings. The key is the company too, as for tenants.
  "public.company_settings": "INSERT INTO public.company_settings (org_id, updated_by) VALUES ($1, 'matrix_writer')",
  // A policy document, and a rule of the fixtures' own "discounts" document (step 08).
  "public.policy_documents": "INSERT INTO public.policy_documents (org_id, document_id, title) VALUES ($1, 'matrix-doc', 'Matrix document')",
  "public.policy_passages": `
    INSERT INTO public.policy_passages (org_id, document_id, line, content, embedding)
    VALUES ($1, 'discounts', 900, '9. Matrix rule.', array_fill(0.01::real, ARRAY[1024])::vector)`,
  // A company's playbook (step 10). The key is the company, as for settings.
  "public.company_playbooks": "INSERT INTO public.company_playbooks (org_id, updated_by) VALUES ($1, 'matrix_writer')",
  // A product term at position 9, which no fixture playbook uses. fixture-b has a playbook, so the
  // entry passes the foreign key, and only the rules can refuse it.
  "public.company_playbook_entries":
    "INSERT INTO public.company_playbook_entries (org_id, kind, position, text) VALUES ($1, 'product_term', 9, 'Matrix term')",
  // An import (step 12), and a row record of the fixtures' own import (test/fixtures/imports.ts), whose
  // ID both fixture companies use, so a row record for either passes the foreign key.
  "public.imports": `
    INSERT INTO public.imports (org_id, import_id, created_by, request_id, status, rows_total, batches_total)
    VALUES ($1, '00000000-0000-4000-8000-000000000900', 'matrix_writer', 'matrix-request', 'queued', 1, 1)`,
  "public.import_rows": `
    INSERT INTO public.import_rows (org_id, import_id, row_number, outcome, reason_code, reason)
    VALUES ($1, '00000000-0000-4000-8000-0000000000f1', 900, 'failed', 'quantity', 'Matrix reason')`,
  // A report run (step 13), and a line of the fixtures' own run (test/fixtures/reports.ts), whose ID
  // both fixture companies use, so a line for either passes the foreign key.
  "public.sales_reports": `
    INSERT INTO public.sales_reports (org_id, run_id, period_start, period_end, created_by, request_id, state, step)
    VALUES ($1, '00000000-0000-4000-8000-000000000900', '2026-01-01', '2026-12-01', 'matrix_writer', 'matrix-request', 'building', 'starting')`,
  "public.sales_report_lines": `
    INSERT INTO public.sales_report_lines (org_id, run_id, kind, line_key, label, orders, units, revenue_cents)
    VALUES ($1, '00000000-0000-4000-8000-0000000000f2', 'product', 'P-900', 'Matrix product', 0, 0, 0)`,
  // A company's event counter (step 15). The key is the company, as for settings.
  "public.event_sequences": "INSERT INTO public.event_sequences (org_id, last_seq) VALUES ($1, 900)",
  // An event at number 900, which no test reaches. The outbox has no foreign key, so only the rules
  // can refuse it.
  "public.event_outbox": `
    INSERT INTO public.event_outbox (org_id, seq, name, data, created_by, request_id)
    VALUES ($1, 900, 'order.created', '{"order_id": 900}'::jsonb, 'matrix_writer', 'matrix-request')`,
  // One audited call (step 16). The log has no foreign key, so only the rules can refuse it.
  "public.audit_log": `
    INSERT INTO public.audit_log (org_id, user_id, tool, outcome, request_id, duration_ms)
    VALUES ($1, 'matrix_writer', 'list_orders', 'ok', 'matrix-request', 0)`,
  // A company's plan (step 20). The key is the company, as for settings.
  "public.company_plans": "INSERT INTO public.company_plans (org_id) VALUES ($1)",
  // A payment page and a handled event. Neither has a foreign key to the company, so only the rules can
  // refuse them.
  "public.checkout_sessions": `
    INSERT INTO public.checkout_sessions (org_id, session_id, plan_id, created_by, expires_at)
    VALUES ($1, 'cs_test_Matrix', 'pro', 'matrix_writer', now() + interval '1 hour')`,
  "public.stripe_events": `
    INSERT INTO public.stripe_events (org_id, event_id, type, created_at, outcome)
    VALUES ($1, 'evt_Matrix', 'checkout.session.completed', now(), 'applied')`,
};

/** A column outside the key, which CHANGE sets to the value it already has. */
const UNKEYED: Record<CompanyTable, string> = {
  "public.categories": "name",
  "public.products": "list_price",
  "public.customers": "city",
  "public.orders": "order_date",
  "public.order_items": "quantity",
  "staging.flat_sales": "quantity",
  "staging.sales_1nf": "quantity",
  "staging.resolved_conflicts": "rows_affected",
  "public.tenants": "created_at",
  "public.company_settings": "currency",
  "public.policy_documents": "title",
  "public.policy_passages": "content",
  "public.company_playbooks": "monthly_order_target",
  "public.company_playbook_entries": "text",
  "public.imports": "status",
  "public.import_rows": "outcome",
  "public.sales_reports": "step",
  "public.sales_report_lines": "label",
  "public.event_sequences": "last_seq",
  "public.event_outbox": "published_at",
  "public.audit_log": "duration_ms",
  "public.company_plans": "status",
  "public.checkout_sessions": "state",
  "public.stripe_events": "outcome",
};

/** Counts the rows of the company $1. */
export const countOf = (table: CompanyTable) => `SELECT count(*)::int AS n FROM ${table} WHERE org_id = $1`;

/** Counts every row the account can see, with no filter at all. */
export const countVisible = (table: CompanyTable) => `SELECT count(*)::int AS n FROM ${table}`;

/** Changes every row of the company $1, without changing any value. */
export const changeOf = (table: CompanyTable) => `UPDATE ${table} SET ${UNKEYED[table]} = ${UNKEYED[table]} WHERE org_id = $1`;

/** Removes every row of the company $1. */
export const removeOf = (table: CompanyTable) => `DELETE FROM ${table} WHERE org_id = $1`;

/** Moves every row of the company $1 to the company $2. One row moved is already too many. */
export const moveOf = (table: CompanyTable) => `UPDATE ${table} SET org_id = $2 WHERE org_id = $1`;
