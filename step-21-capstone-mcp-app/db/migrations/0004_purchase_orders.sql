-- 0004_purchase_orders.sql: what was ordered, from whom, and everything that happened to it.
--
-- An order is never edited. Its lines are written once, and its state is the last event in its history. So there is
-- no status column that could disagree with the history, and nobody has to ask who approved it or when. The connector
-- role may only add to these three tables.
--
-- The five rules of 0002_company.sql hold here too.

CREATE TABLE public.purchase_orders (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- Orders count from 1 in each company. One count for everybody would tell a company how busy the others are.
  order_number integer NOT NULL CHECK (order_number >= 1),
  supplier_number integer NOT NULL,
  note text CHECK (note = btrim(note) AND char_length(note) BETWEEN 1 AND 500 AND note !~ '[[:cntrl:]]'),
  PRIMARY KEY (org_id, order_number),
  FOREIGN KEY (org_id, supplier_number) REFERENCES public.suppliers (org_id, supplier_number)
);
CREATE INDEX purchase_orders_by_supplier ON public.purchase_orders (org_id, supplier_number);
COMMENT ON TABLE public.purchase_orders IS
  'Each order to a supplier. Who made it, when, and where it stands are in purchase_order_events; what is on it is in purchase_order_lines.';

CREATE TABLE public.purchase_order_lines (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  order_number integer NOT NULL,
  product_code text NOT NULL,
  quantity numeric(12, 3) NOT NULL CHECK (quantity > 0),
  -- The price at the time of the order, so a later change of price doesn't change what was agreed.
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_number, product_code),
  FOREIGN KEY (org_id, order_number) REFERENCES public.purchase_orders (org_id, order_number),
  FOREIGN KEY (org_id, product_code) REFERENCES public.products (org_id, product_code)
);
CREATE INDEX purchase_order_lines_by_product ON public.purchase_order_lines (org_id, product_code);
COMMENT ON TABLE public.purchase_order_lines IS
  'What is on each order: each product once, how much, and the price agreed then. Written once, never changed.';

CREATE TABLE public.purchase_order_events (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  order_number integer NOT NULL,
  event_number integer NOT NULL CHECK (event_number >= 1),
  -- Where the order stands from this event on. The same words as ORDER_STATUSES in src/shared/order-rules.ts.
  status text NOT NULL CHECK (status IN ('waiting_for_approval', 'approved', 'sent', 'partly_received', 'received', 'cancelled')),
  happened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  done_by text NOT NULL CHECK (done_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  note text CHECK (note = btrim(note) AND char_length(note) BETWEEN 1 AND 500 AND note !~ '[[:cntrl:]]'),
  -- A delivery is an event with a number of its own: 1, 2, 3. What came in it is in stock_movements (0005).
  delivery_number integer CHECK (delivery_number >= 1),
  -- When the supplier said it, or the rest of it, will come.
  expected_on date,
  PRIMARY KEY (org_id, order_number, event_number),
  UNIQUE (org_id, order_number, delivery_number),
  FOREIGN KEY (org_id, order_number) REFERENCES public.purchase_orders (org_id, order_number),
  CHECK (event_number > 1 OR status IN ('waiting_for_approval', 'approved')),
  CHECK (CASE status
           WHEN 'sent' THEN delivery_number IS NULL
           WHEN 'partly_received' THEN (delivery_number IS NULL) <> (expected_on IS NULL)
           WHEN 'received' THEN delivery_number IS NOT NULL AND expected_on IS NULL
           ELSE delivery_number IS NULL AND expected_on IS NULL
         END)
);
COMMENT ON TABLE public.purchase_order_events IS
  'Everything that happened to each order, in order: who, when, why, and where the order stands from then on. The last event is the order''s state. Events are only ever added.';

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['purchase_orders', 'purchase_order_lines', 'purchase_order_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format(
      'CREATE POLICY company_rows ON public.%I FOR ALL TO PUBLIC '
      'USING (org_id = current_setting(''app.tenant_id'', true)) '
      'WITH CHECK (org_id = current_setting(''app.tenant_id'', true))', name);
    EXECUTE format('REVOKE TRUNCATE ON public.%I FROM CURRENT_USER', name);
    EXECUTE format('GRANT SELECT ON public.%I TO stockroom_app', name);
  END LOOP;
END $$;

GRANT INSERT ON public.purchase_orders, public.purchase_order_lines TO stockroom_app;
-- Not happened_at: the database says when something happened, never the server.
GRANT INSERT (org_id, order_number, event_number, status, done_by, note, delivery_number, expected_on)
  ON public.purchase_order_events TO stockroom_app;
