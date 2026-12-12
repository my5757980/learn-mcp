-- 0017_sales_reports.sql: year-end sales reports built by a Workflow (step 13;
-- specs/step-13-cloudflare-workflows/data-model.md, research R5 to R11).
--
-- start_sales_report saves one row in sales_reports for each run, then starts the Workflow. The
-- Workflow reads the year's orders in pages, saves the report's lines in sales_report_lines, and
-- moves the run along its states; approve_report claims the approval; the Workflow publishes it, or
-- refuses it, or lets it expire. Each move is a conditional UPDATE from the state it leaves, so a
-- step that runs twice changes nothing the second time, and the key (org_id, run_id, kind, line_key)
-- saves a line at most once per run (research R8).
--
-- Every tenant database gets every migration, so a dedicated company's reports live in its own
-- database, beside its orders.
--
-- The same rules as migrations 0010 to 0016: row-level security enabled and forced, one company_rows
-- policy on each table, and the owner's TRUNCATE revoked. The connector role may read both tables
-- and add rows to them. It may change only a run's state columns, never org_id, the run ID, its year
-- or who started it, and it may never change or delete a line.

CREATE TABLE public.sales_reports (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Made by start_sales_report with crypto.randomUUID(), so it needs no lock and can't be guessed.
  run_id uuid NOT NULL,
  report_year integer NOT NULL CHECK (report_year BETWEEN 2000 AND 2100),
  -- The person who started it, from the verified token. Publishing re-checks that they are still a
  -- member of the company.
  created_by text NOT NULL CHECK (created_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The request that started it, so the Workflow's log lines can be traced to the tool call.
  request_id text NOT NULL CHECK (char_length(request_id) BETWEEN 1 AND 64 AND request_id !~ '[[:cntrl:]]'),
  state text NOT NULL CHECK (state IN ('building', 'waiting', 'approved', 'published', 'refused', 'expired', 'failed')),
  -- What the run is doing now, for get_report_status: "reading orders, page 3 of 10".
  step text NOT NULL CHECK (char_length(step) BETWEEN 1 AND 100 AND step !~ '[[:cntrl:]]'),
  -- Why it failed, in words that say what to do next.
  error text CHECK (char_length(error) BETWEEN 1 AND 300 AND error !~ '[[:cntrl:]]'),
  -- The year's totals, saved with the report. Money is in whole cents, so no sum is ever rounded.
  orders integer CHECK (orders >= 0),
  units integer CHECK (units >= 0),
  revenue_cents bigint CHECK (revenue_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- When the report was saved, and the end of its approval window (7 days later).
  ready_at timestamptz,
  approve_by timestamptz,
  -- The admin whose approval approve_report claimed, and when.
  approved_by text CHECK (approved_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  approved_at timestamptz,
  -- Why publishing was refused: a right lost between starting, approving and publishing.
  refusal_reason text CHECK (char_length(refusal_reason) BETWEEN 1 AND 200 AND refusal_reason !~ '[[:cntrl:]]'),
  published_at timestamptz,
  -- When it reached a final state: published, refused, expired or failed.
  ended_at timestamptz,
  PRIMARY KEY (org_id, run_id),
  -- An error exactly when the run failed.
  CONSTRAINT sales_reports_error CHECK ((error IS NOT NULL) = (state = 'failed')),
  -- A reason exactly when publishing was refused.
  CONSTRAINT sales_reports_refusal CHECK ((refusal_reason IS NOT NULL) = (state = 'refused')),
  -- A publication time exactly when published.
  CONSTRAINT sales_reports_published CHECK ((published_at IS NOT NULL) = (state = 'published')),
  -- An end time exactly in a final state.
  CONSTRAINT sales_reports_ended CHECK ((ended_at IS NOT NULL) = (state IN ('published', 'refused', 'expired', 'failed'))),
  -- The totals, the save time and the window are saved together, exactly once the report is saved.
  -- A failed run never saved one: a run fails only while it is building.
  CONSTRAINT sales_reports_saved CHECK (
    num_nulls(orders, units, revenue_cents, ready_at, approve_by) IN (0, 5)
    AND (ready_at IS NOT NULL) = (state IN ('waiting', 'approved', 'published', 'refused', 'expired'))
    AND (approve_by IS NULL OR approve_by > ready_at)
  ),
  -- The approver and the time together; there whenever the run was approved, never before it was
  -- saved. An expired run may have one: a claim whose event never reached the run.
  CONSTRAINT sales_reports_approval CHECK (
    (approved_by IS NULL) = (approved_at IS NULL)
    AND (approved_by IS NOT NULL OR state NOT IN ('approved', 'published', 'refused'))
    AND (approved_by IS NULL OR state IN ('approved', 'published', 'refused', 'expired'))
  )
);

-- get_report_status with no run ID: the company's latest run.
CREATE INDEX sales_reports_latest ON public.sales_reports (org_id, created_at DESC);

CREATE TABLE public.sales_report_lines (
  org_id text NOT NULL,
  run_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('month', 'product', 'customer')),
  -- 2026-03 for a month, the product code, or the customer number as text.
  line_key text NOT NULL CHECK (char_length(line_key) BETWEEN 1 AND 64 AND line_key !~ '[[:cntrl:]]'),
  -- The month's name, the product's name or the customer's name, as they were when the run read them.
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 200 AND label !~ '[[:cntrl:]]'),
  orders integer NOT NULL CHECK (orders >= 0),
  units integer NOT NULL CHECK (units >= 0),
  revenue_cents bigint NOT NULL CHECK (revenue_cents >= 0),
  PRIMARY KEY (org_id, run_id, kind, line_key),
  FOREIGN KEY (org_id, run_id) REFERENCES public.sales_reports (org_id, run_id),
  CONSTRAINT sales_report_lines_month CHECK (kind <> 'month' OR line_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);

COMMENT ON TABLE public.sales_reports IS
  'Each year-end sales report run: who started it and when, the year, its state (building, waiting for approval, approved, published, refused, expired or failed), what it is doing now, the year''s totals once saved, who approved it and when, why publishing was refused, and when it ended.';
COMMENT ON TABLE public.sales_report_lines IS
  'The lines of each saved sales report: one per month of the year, one per product sold and one per customer who bought, with orders, units and revenue in cents. A line is saved at most once per run.';

ALTER TABLE public.sales_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_reports FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.sales_reports
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.sales_reports FROM CURRENT_USER;

ALTER TABLE public.sales_report_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_report_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.sales_report_lines
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.sales_report_lines FROM CURRENT_USER;

-- UPDATE on the state columns also lets the Workflow and approve_report lock a run's row with
-- SELECT … FOR UPDATE, so a claim and a publication take turns (research R11).
GRANT SELECT, INSERT ON public.sales_reports TO stockroom_app;
GRANT UPDATE (state, step, error, orders, units, revenue_cents, ready_at, approve_by, approved_by, approved_at,
  refusal_reason, published_at, ended_at) ON public.sales_reports TO stockroom_app;
GRANT SELECT, INSERT ON public.sales_report_lines TO stockroom_app;
