-- 0016_order_imports.sql: bulk order imports (step 12; specs/step-12-queues/data-model.md, research
-- R7 to R13, contracts/order-import-queue.md).
--
-- bulk_import_orders saves one row in imports for each CSV an admin hands in, then sends its rows to
-- the queue in batches of 50. The queue consumer, in the same Worker, records what happened to each
-- row in import_rows: done, with the order it became, or failed, with a reason. The key
-- (org_id, import_id, row_number) records a row at most once per import, so a batch delivered again
-- never adds an order (research R8). get_import_status reads both tables.
--
-- Every tenant database gets every migration, so a dedicated company's imports live in its own
-- database, beside its orders.
--
-- The same rules as migrations 0010 to 0015: row-level security enabled and forced, one company_rows
-- policy on each table, and the owner's TRUNCATE revoked. The connector role may read both tables
-- and add rows to them. It may change only an import's state, its reason and its end time, never
-- org_id, its starter or its totals, and it may never change or delete a row record.

CREATE TABLE public.imports (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Made by the tool with crypto.randomUUID(), so it needs no lock and can't be guessed.
  import_id uuid NOT NULL,
  -- The admin who started it, from the verified token. Batches re-check this person's role.
  created_by text NOT NULL CHECK (created_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The request that started it, so a batch's log lines can be traced to the tool call.
  request_id text NOT NULL CHECK (char_length(request_id) BETWEEN 1 AND 64 AND request_id !~ '[[:cntrl:]]'),
  status text NOT NULL CHECK (status IN ('queued', 'running', 'finished', 'stopped', 'failed')),
  rows_total integer NOT NULL CHECK (rows_total BETWEEN 1 AND 1000),
  batches_total integer NOT NULL CHECK (batches_total BETWEEN 1 AND 20),
  -- Why it stopped (the starter was removed or demoted) or failed (its batches couldn't be queued).
  stop_reason text CHECK (char_length(stop_reason) BETWEEN 1 AND 200 AND stop_reason !~ '[[:cntrl:]]'),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- When every row was recorded, or when it failed.
  finished_at timestamptz,
  PRIMARY KEY (org_id, import_id),
  -- A reason exactly when the import stopped or failed.
  CONSTRAINT imports_reason CHECK ((stop_reason IS NOT NULL) = (status IN ('stopped', 'failed'))),
  -- No end time while rows are still waiting; always one once finished or failed. A stopped import
  -- gets one once its last row is recorded.
  CONSTRAINT imports_end CHECK (
    CASE status
      WHEN 'queued' THEN finished_at IS NULL
      WHEN 'running' THEN finished_at IS NULL
      WHEN 'finished' THEN finished_at IS NOT NULL
      WHEN 'failed' THEN finished_at IS NOT NULL
      ELSE true
    END
  )
);

-- get_import_status with no ID shows the caller's latest import.
CREATE INDEX imports_by_starter ON public.imports (org_id, created_by, created_at DESC);

CREATE TABLE public.import_rows (
  org_id text NOT NULL,
  import_id uuid NOT NULL,
  -- The row's line in the file, as a spreadsheet numbers it: the header is line 1.
  row_number integer NOT NULL CHECK (row_number >= 2),
  outcome text NOT NULL CHECK (outcome IN ('done', 'failed')),
  -- The order a done row became.
  order_id integer,
  -- Why a row failed: a code for counting, and a sentence that says what to fix.
  reason_code text CHECK (reason_code IN (
    'values', 'quote', 'long', 'order_date', 'future_date', 'customer_id', 'product_code', 'quantity',
    'unknown_customer', 'unknown_product', 'stopped', 'gave_up'
  )),
  reason text CHECK (char_length(reason) BETWEEN 1 AND 300 AND reason !~ '[[:cntrl:]]'),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, import_id, row_number),
  FOREIGN KEY (org_id, import_id) REFERENCES public.imports (org_id, import_id),
  FOREIGN KEY (org_id, order_id) REFERENCES public.orders (org_id, order_id),
  -- A done row has its order and no reason; a failed row has a reason and no order.
  CONSTRAINT import_rows_outcome CHECK (
    CASE outcome
      WHEN 'done' THEN order_id IS NOT NULL AND reason_code IS NULL AND reason IS NULL
      ELSE order_id IS NULL AND reason_code IS NOT NULL AND reason IS NOT NULL
    END
  )
);

COMMENT ON TABLE public.imports IS
  'Each CSV of past orders an admin handed to bulk_import_orders: who started it, when, how many rows and batches were queued, its state (queued, running, finished, stopped or failed), why it stopped or failed, and when it ended.';
COMMENT ON TABLE public.import_rows IS
  'What happened to each row of an import, at most once per row: done, with the order it became, or failed, with a reason code and a reason that says what to fix. The row number is the line in the file; the header is line 1.';

ALTER TABLE public.imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imports FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.imports
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.imports FROM CURRENT_USER;

ALTER TABLE public.import_rows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.import_rows FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.import_rows
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.import_rows FROM CURRENT_USER;

-- UPDATE on some of imports' columns also lets the consumer lock an import's row with
-- SELECT … FOR UPDATE, so the batches of one import take turns (research R8).
GRANT SELECT, INSERT ON public.imports TO stockroom_app;
GRANT UPDATE (status, stop_reason, finished_at) ON public.imports TO stockroom_app;
GRANT SELECT, INSERT ON public.import_rows TO stockroom_app;
