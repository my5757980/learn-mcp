-- 0011_tenants.sql: where each company's business rows live (step 07; data-model.md, research R3,
-- TENANCY.md).
--
-- One row per company that isn't on the default tier. A company with no row is shared: its rows are
-- in this database's tables, beside other companies' rows, kept apart by row-level security. A
-- dedicated company's rows live in a database of their own, reached through the Hyperdrive binding
-- this row names. The router (src/tenancy/router.ts) turns that name into a binding through a fixed
-- list, and refuses any name it doesn't know, so a row can never send a company to a database the
-- code doesn't name, and never back to the shared one.
--
-- Every tenant database gets every migration, so the dedicated database has this table too. It
-- stays empty there: the router reads it only in the shared database.
--
-- The same rules as migration 0010: row-level security enabled and forced, one company_rows policy,
-- so a company can read only its own row, and the owner's TRUNCATE revoked. The connector role may
-- only read it. Rows are added by the owner: the dedicated setup script, or by hand.

CREATE TABLE public.tenants (
  org_id text PRIMARY KEY CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  tier text NOT NULL CHECK (tier IN ('shared', 'dedicated')),
  database_binding text CHECK (database_binding ~ '^HYPERDRIVE_[A-Z0-9_]{1,40}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- A shared company names no database, and a dedicated one always names one.
  CONSTRAINT tenants_binding_matches_tier CHECK (
    (tier = 'shared' AND database_binding IS NULL) OR (tier = 'dedicated' AND database_binding IS NOT NULL)
  )
);

COMMENT ON TABLE public.tenants IS
  'Where each company''s rows live: shared tables, or a dedicated database. A company with no row is shared.';

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenants FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.tenants
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.tenants FROM CURRENT_USER;

GRANT SELECT ON public.tenants TO stockroom_app;
