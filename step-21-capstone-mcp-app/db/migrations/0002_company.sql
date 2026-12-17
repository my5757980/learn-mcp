-- 0002_company.sql: what belongs to a company as a whole: its settings, its spent confirmations and its audit log.
--
-- Every table of this database that holds a company's rows follows the same five rules, here and in every later
-- migration. test/database-rules.test.ts checks each table against them.
--
-- 1. org_id is the company's ID from the verified token, in the same pattern the server checks, and it is the
--    first column of every key. Foreign keys carry it too, so a row can't point at another company's row.
-- 2. Row-level security is enabled and forced. FORCE holds the table's owner to it as well.
-- 3. One policy named company_rows, for every command and every role, compares org_id with
--    current_setting('app.tenant_id', true), which each transaction sets right after BEGIN (db/tenant.ts). USING
--    decides which rows a query sees; WITH CHECK decides which rows may be written. With no company set the setting
--    is NULL or '', which equals no org_id, so nothing matches.
-- 4. The owner gives up TRUNCATE, which row-level security doesn't cover and which empties a table for every
--    company at once.
-- 5. The connector role gets the rights its tools need and no more: never DELETE or UPDATE on a whole table where
--    adding is enough.

-- One row per company that has changed a setting. A company with no row gets the defaults: amounts labelled PKR,
-- and an approval limit of 0, so every purchase order waits for a manager until one sets a limit.
CREATE TABLE public.company_settings (
  org_id text PRIMARY KEY CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Only a label: no amount is ever converted.
  currency text NOT NULL DEFAULT 'PKR' CHECK (currency IN ('PKR', 'USD', 'EUR', 'GBP', 'AED', 'SAR')),
  -- The largest order total that needs no approval.
  approval_limit numeric(14, 2) NOT NULL DEFAULT 0 CHECK (approval_limit >= 0)
);
COMMENT ON TABLE public.company_settings IS
  'Each company''s settings: the currency label on its amounts, and the largest purchase order that needs no approval. A company with no row gets PKR and 0.';

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.company_settings
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.company_settings FROM CURRENT_USER;
GRANT SELECT, INSERT ON public.company_settings TO stockroom_app;
GRANT UPDATE (currency, approval_limit) ON public.company_settings TO stockroom_app;

-- The confirmations that were used, so that each works once (src/security/confirm.ts). The ID is written in the
-- same transaction as the action it allowed. An expired one may be forgotten, and only an expired one: that is a
-- policy of its own, beside company_rows, which here covers reading and adding only.
CREATE TABLE public.used_confirmations (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  confirmation_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (org_id, confirmation_id)
);
COMMENT ON TABLE public.used_confirmations IS
  'The confirmations already used for an action that needed one. Each works once. A row can be removed only after it has expired.';

ALTER TABLE public.used_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.used_confirmations FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.used_confirmations
  FOR SELECT TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true));
CREATE POLICY company_rows_added ON public.used_confirmations
  FOR INSERT TO PUBLIC
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
CREATE POLICY company_rows_expired ON public.used_confirmations
  FOR DELETE TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true) AND expires_at < now());
REVOKE TRUNCATE ON public.used_confirmations FROM CURRENT_USER;
GRANT SELECT, INSERT, DELETE ON public.used_confirmations TO stockroom_app;

-- One row per tool call: the company, the person's ID, the tool, when, how it ended, how long it took and the
-- request. Never the arguments, the results, an email or a name: what a person asks for can hold personal data,
-- and a reviewer must be able to read the log without seeing anyone's data. Rows are only ever added.
CREATE TABLE public.audit_log (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  entry_id uuid NOT NULL DEFAULT gen_random_uuid(),
  at timestamptz NOT NULL DEFAULT now(),
  user_id text NOT NULL CHECK (user_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  tool text NOT NULL CHECK (tool ~ '^[a-z_]{1,64}$'),
  outcome text NOT NULL CHECK (outcome IN ('ok', 'error', 'input_required', 'rate_limited', 'insufficient_scope', 'failed')),
  request_id text NOT NULL CHECK (char_length(request_id) BETWEEN 1 AND 100),
  duration_ms integer NOT NULL CHECK (duration_ms >= 0),
  PRIMARY KEY (org_id, entry_id)
);
CREATE INDEX audit_log_by_time ON public.audit_log (org_id, at);
COMMENT ON TABLE public.audit_log IS
  'One row per tool call in the company: who called (their ID), the tool, how it ended, how long it took, when, and the request. Never the arguments, the results, an email or a name. Rows are only ever added.';

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.audit_log
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.audit_log FROM CURRENT_USER;
GRANT SELECT ON public.audit_log TO stockroom_app;
-- Not `at`: the database says when a call happened, never the server.
GRANT INSERT (org_id, user_id, tool, outcome, request_id, duration_ms) ON public.audit_log TO stockroom_app;
