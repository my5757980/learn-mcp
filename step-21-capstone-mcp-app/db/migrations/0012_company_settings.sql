-- 0012_company_settings.sql: each company's settings (step 07; data-model.md, research R9 and R10,
-- contracts/mcp-tools.md).
--
-- One row per company that has changed a setting. A company with no row gets the defaults: amounts
-- labelled PKR, a fiscal year that starts in July, and no sales threshold. The currency is only a
-- label: no amount is ever converted, so it should name the currency the company's prices are in.
-- An order whose total is at or above the sales threshold is marked large in list_orders.
--
-- Every tenant database gets every migration, so a dedicated company's settings live in its own
-- database, beside its other rows.
--
-- The same rules as migrations 0010 and 0011: row-level security enabled and forced, one
-- company_rows policy, and the owner's TRUNCATE revoked. The connector role may read the table, add
-- its company's row, and change the three settings and the two columns that say who changed them
-- and when. It may never change org_id, so no call can move a company's settings to another
-- company, and it may not delete a row.

CREATE TABLE public.company_settings (
  org_id text PRIMARY KEY CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  currency text NOT NULL DEFAULT 'PKR' CHECK (currency IN ('PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR')),
  fiscal_year_start smallint NOT NULL DEFAULT 7 CHECK (fiscal_year_start BETWEEN 1 AND 12),
  -- NULL means no threshold is set.
  sales_threshold numeric(14, 2) CHECK (sales_threshold > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- The person who last changed the settings, from the verified token.
  updated_by text NOT NULL CHECK (updated_by ~ '^[A-Za-z0-9_-]{1,64}$')
);

COMMENT ON TABLE public.company_settings IS
  'Each company''s settings: the currency label on its amounts (nothing is converted), the month its fiscal year starts, and the sales threshold at or above which an order counts as large. A company with no row gets PKR, July and no threshold.';

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.company_settings
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.company_settings FROM CURRENT_USER;

GRANT SELECT, INSERT ON public.company_settings TO stockroom_app;
GRANT UPDATE (currency, fiscal_year_start, sales_threshold, updated_at, updated_by)
  ON public.company_settings TO stockroom_app;
