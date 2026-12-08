-- 0010_row_level_security.sql: the database keeps companies apart on its own (FR-021 to FR-025;
-- data-model.md, research R6 and R7; book lessons 19.8 and 19.9).
--
-- For each of the eight tables that hold company rows:
--
-- - ENABLE turns row-level security on, and FORCE holds the table's owner to it as well. Without
--   FORCE, the owner skips every policy.
-- - One policy, company_rows, FOR ALL commands and TO PUBLIC, so it covers every account, not only
--   the connector role: a mistake made as any account without the bypass is caught. USING decides
--   which rows a query sees, changes or removes; WITH CHECK decides which rows may be written, so a
--   row can't be added for another company or moved to one.
-- - The company comes from current_setting('app.tenant_id', true), which forTenant and the seed set
--   per transaction with set_config(..., true) (db/tenant.ts). The rules fail closed: with no
--   company set the setting is NULL, and later in a session that set one it is '' (the spike, on
--   Neon). Neither equals an org_id, which is always 1 to 64 characters, so nothing matches.
--
-- Known limit: neondb_owner, which runs the migrations and the seed on Neon, has BYPASSRLS, so
-- FORCE doesn't hold it there (research R5). The seed sets the company anyway (db/seed.ts), and the
-- tests run it as matrix_writer, which is held to the rules.
--
-- TRUNCATE: row-level security doesn't apply to it, and it empties a table for every company at
-- once. The connector role never had the right. Here the owner running this migration revokes its
-- own (research R7). The owner could grant it back to itself, so this guards against a mistake,
-- not against the owner.

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.categories
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.categories FROM CURRENT_USER;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.products
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.products FROM CURRENT_USER;

ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.customers
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.customers FROM CURRENT_USER;

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.orders
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.orders FROM CURRENT_USER;

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.order_items
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.order_items FROM CURRENT_USER;

ALTER TABLE staging.flat_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.flat_sales FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON staging.flat_sales
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON staging.flat_sales FROM CURRENT_USER;

ALTER TABLE staging.sales_1nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.sales_1nf FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON staging.sales_1nf
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON staging.sales_1nf FROM CURRENT_USER;

ALTER TABLE staging.resolved_conflicts ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.resolved_conflicts FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON staging.resolved_conflicts
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON staging.resolved_conflicts FROM CURRENT_USER;
