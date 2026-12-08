-- 0015_company_playbooks.sql: each company's playbook (step 10; data-model.md, research R4 and R9,
-- contracts/mcp-tools.md).
--
-- The company-playbook skill (src/skills/company-playbook.ts) is built from these two tables on
-- every skill request, and an admin changes them with update_company_playbook. A company with no
-- row in company_playbooks has never set a playbook: no targets, no product terms and no sign-off
-- steps.
--
-- company_playbooks holds the two monthly targets, one row per company. The product terms and
-- sign-off steps are rows of company_playbook_entries, one per item, in position order, rather than
-- a text[] column, so each column holds one value and the tables stay in first normal form
-- (step 05).
--
-- Every tenant database gets every migration, so a dedicated company's playbook lives in its own
-- database, beside its other rows.
--
-- The same rules as migrations 0010 to 0013: row-level security enabled and forced, one
-- company_rows policy on each table, and the owner's TRUNCATE revoked. The connector role may read
-- both tables, add its company's playbook row, and change the two targets and the two columns that
-- say who changed them and when. It may add and remove entries, because a list is always rewritten
-- whole. It may never change org_id, delete a playbook row or change an entry in place.

CREATE TABLE public.company_playbooks (
  org_id text PRIMARY KEY CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- NULL means the target isn't set. The amount is in the company's currency, as its settings
  -- label it: nothing is converted.
  monthly_revenue_target numeric(14, 2) CHECK (monthly_revenue_target > 0),
  monthly_order_target integer CHECK (monthly_order_target BETWEEN 1 AND 100000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- The admin who last changed the playbook, from the verified token.
  updated_by text NOT NULL CHECK (updated_by ~ '^[A-Za-z0-9_-]{1,64}$')
);

CREATE TABLE public.company_playbook_entries (
  org_id text NOT NULL REFERENCES public.company_playbooks (org_id),
  kind text NOT NULL CHECK (kind IN ('product_term', 'sign_off_step')),
  -- From 1, with no gaps, because a save rewrites the whole list: at most 10 terms and 8 steps.
  position smallint NOT NULL CHECK (position >= 1 AND position <= CASE kind WHEN 'product_term' THEN 10 ELSE 8 END),
  -- One line typed by an admin. The tool's own checks are stricter (research R9).
  text text NOT NULL CHECK (char_length(text) BETWEEN 1 AND 200 AND text !~ '[[:cntrl:]]'),
  PRIMARY KEY (org_id, kind, position)
);

COMMENT ON TABLE public.company_playbooks IS
  'Each company''s playbook targets: the monthly revenue target, in the company''s currency, and the monthly order target. NULL means not set. A company with no row has never set a playbook.';
COMMENT ON TABLE public.company_playbook_entries IS
  'Each company''s product terms (at most 10) and sign-off steps (at most 8), one line of an admin''s text per row, in position order.';

ALTER TABLE public.company_playbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_playbooks FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.company_playbooks
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.company_playbooks FROM CURRENT_USER;

ALTER TABLE public.company_playbook_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.company_playbook_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.company_playbook_entries
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.company_playbook_entries FROM CURRENT_USER;

GRANT SELECT, INSERT ON public.company_playbooks TO stockroom_app;
GRANT UPDATE (monthly_revenue_target, monthly_order_target, updated_at, updated_by)
  ON public.company_playbooks TO stockroom_app;
GRANT SELECT, INSERT, DELETE ON public.company_playbook_entries TO stockroom_app;
