-- 0005_stock.sql: the stock ledger, and the views that add everything up.
--
-- Stock on hand is the sum of a product's movements. It is stored nowhere, so it can't disagree with its history. A
-- movement is only ever added: a mistake is put right by another movement, and both stay.

CREATE TABLE public.stock_movements (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- A random ID, not a count: a count for everybody would tell a company how busy the others are.
  movement_id uuid NOT NULL DEFAULT gen_random_uuid(),
  product_code text NOT NULL,
  -- The moment of writing, not of the transaction's start: a movement that waited for another one's lock comes
  -- after it here too, so the running balance in the history is the real one.
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  recorded_by text NOT NULL CHECK (recorded_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  -- The same words as MOVEMENT_REASONS in src/shared/stock-rules.ts.
  reason text NOT NULL CHECK (reason IN ('opening', 'bought', 'returned_by_customer', 'sold', 'used', 'damaged', 'lost',
                                         'returned_to_supplier', 'received', 'count')),
  -- In the product's unit: in is above zero, out is below. A count holds the difference it found, which may be zero.
  quantity numeric(12, 3) NOT NULL,
  note text CHECK (note = btrim(note) AND char_length(note) BETWEEN 1 AND 500 AND note !~ '[[:cntrl:]]'),
  -- The delivery it came in, for goods received against an order.
  order_number integer,
  delivery_number integer,
  PRIMARY KEY (org_id, movement_id),
  -- A product is recorded once in a delivery.
  UNIQUE (org_id, order_number, delivery_number, product_code),
  FOREIGN KEY (org_id, product_code) REFERENCES public.products (org_id, product_code),
  FOREIGN KEY (org_id, order_number, delivery_number)
    REFERENCES public.purchase_order_events (org_id, order_number, delivery_number),
  -- Only what is on the order can come in against it.
  FOREIGN KEY (org_id, order_number, product_code)
    REFERENCES public.purchase_order_lines (org_id, order_number, product_code),
  CHECK (CASE
           WHEN reason = 'count' THEN true
           WHEN reason IN ('opening', 'bought', 'returned_by_customer', 'received') THEN quantity > 0
           ELSE quantity < 0
         END),
  CHECK (CASE WHEN reason = 'received' THEN order_number IS NOT NULL AND delivery_number IS NOT NULL
              ELSE order_number IS NULL AND delivery_number IS NULL END)
);
CREATE INDEX stock_movements_by_product ON public.stock_movements (org_id, product_code, recorded_at);
CREATE INDEX stock_movements_by_time ON public.stock_movements (org_id, recorded_at);
COMMENT ON TABLE public.stock_movements IS
  'Everything that went in or out, in the product''s unit: who recorded it, when and why. The stock of a product is the sum of its rows. Rows are only ever added.';

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.stock_movements
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.stock_movements FROM CURRENT_USER;
GRANT SELECT ON public.stock_movements TO stockroom_app;
-- Not recorded_at: nothing can be recorded for another day.
GRANT INSERT (org_id, product_code, recorded_by, reason, quantity, note, order_number, delivery_number)
  ON public.stock_movements TO stockroom_app;

-- The three views below are the only place that says where an order stands, what is still expected and how much stock
-- there is. Every tool, screen and dashboard part reads them, so no two can disagree. security_invoker makes a view
-- run with the rights of whoever asks: the connector role's, under row-level security.

-- Each order as it stands: its last event, its first one (who made it, and when), and its total.
CREATE VIEW public.purchase_order_states WITH (security_invoker = true) AS
SELECT o.org_id,
       o.order_number,
       o.supplier_number,
       o.note,
       last_event.status,
       last_event.event_number,
       last_event.happened_at AS changed_at,
       first_event.happened_at AS ordered_at,
       first_event.done_by AS ordered_by,
       promise.expected_on,
       lines.total,
       lines.line_count
  FROM public.purchase_orders o
 CROSS JOIN LATERAL (
         SELECT e.status, e.event_number, e.happened_at
           FROM public.purchase_order_events e
          WHERE e.org_id = o.org_id AND e.order_number = o.order_number
          ORDER BY e.event_number DESC LIMIT 1) last_event
 CROSS JOIN LATERAL (
         SELECT e.happened_at, e.done_by
           FROM public.purchase_order_events e
          WHERE e.org_id = o.org_id AND e.order_number = o.order_number AND e.event_number = 1) first_event
  LEFT JOIN LATERAL (
         SELECT e.expected_on
           FROM public.purchase_order_events e
          WHERE e.org_id = o.org_id AND e.order_number = o.order_number AND e.expected_on IS NOT NULL
          ORDER BY e.event_number DESC LIMIT 1) promise ON true
 CROSS JOIN LATERAL (
         SELECT sum(round(l.quantity * l.unit_price, 2)) AS total, count(*)::integer AS line_count
           FROM public.purchase_order_lines l
          WHERE l.org_id = o.org_id AND l.order_number = o.order_number) lines;
COMMENT ON VIEW public.purchase_order_states IS
  'Each order as it stands now: the state of its last event, who made it and when, the day it is expected, and its total.';

-- Each line of each order: how much was ordered, how much has come, and how much is still expected.
CREATE VIEW public.purchase_order_progress WITH (security_invoker = true) AS
SELECT l.org_id,
       l.order_number,
       l.product_code,
       l.quantity AS ordered,
       l.unit_price,
       coalesce(arrived.quantity, 0) AS received,
       -- A finished or cancelled order expects nothing more.
       CASE WHEN s.status IN ('received', 'cancelled') THEN 0
            ELSE l.quantity - coalesce(arrived.quantity, 0) END AS expected
  FROM public.purchase_order_lines l
  JOIN public.purchase_order_states s ON s.org_id = l.org_id AND s.order_number = l.order_number
  LEFT JOIN (
         SELECT m.org_id, m.order_number, m.product_code, sum(m.quantity) AS quantity
           FROM public.stock_movements m
          WHERE m.reason = 'received'
          GROUP BY m.org_id, m.order_number, m.product_code) arrived
         ON arrived.org_id = l.org_id AND arrived.order_number = l.order_number AND arrived.product_code = l.product_code;
COMMENT ON VIEW public.purchase_order_progress IS
  'Each line of each order: ordered, received so far, and still expected. A received or cancelled order expects nothing more.';

-- Each product's stock, what is on order, how fast it goes, and what follows from that.
CREATE VIEW public.stock_levels WITH (security_invoker = true) AS
SELECT totals.org_id,
       totals.product_code,
       totals.on_hand,
       totals.on_order,
       CASE WHEN totals.on_hand <= 0 THEN 'out'
            WHEN totals.on_hand <= totals.reorder_level THEN 'low'
            ELSE 'ok' END AS status,
       totals.use_per_day,
       CASE WHEN totals.use_per_day > 0 THEN floor(totals.on_hand / totals.use_per_day)::integer END AS days_left,
       -- What to order: up to the target, less what is here and less what is already on its way, in whole units.
       CASE WHEN totals.target_level IS NOT NULL
            THEN greatest(0, ceil(totals.target_level - totals.on_hand - totals.on_order)) END AS to_order,
       totals.last_count_at,
       totals.unit_value
  FROM (
         SELECT p.org_id,
                p.product_code,
                p.reorder_level,
                p.target_level,
                coalesce(moved.on_hand, 0) AS on_hand,
                coalesce(coming.on_order, 0) AS on_order,
                -- Under a week of history says too little.
                CASE WHEN moved.days >= 7 THEN round(moved.used / least(28, moved.days), 3) END AS use_per_day,
                moved.last_count_at,
                price.unit_price AS unit_value
           FROM public.products p
           LEFT JOIN (
                  SELECT m.org_id,
                         m.product_code,
                         sum(m.quantity) AS on_hand,
                         (extract(epoch FROM now() - min(m.recorded_at)) / 86400)::numeric AS days,
                         max(m.recorded_at) FILTER (WHERE m.reason IN ('count', 'opening')) AS last_count_at,
                         -- What was sold or used in the last 28 days, less what customers brought back. What a count
                         -- found missing went out too, and nobody wrote it down. What a count found extra isn't taken
                         -- off: it is mostly goods that came in unrecorded, and it would hide what was sold.
                         greatest(0, -coalesce(sum(m.quantity) FILTER (
                           WHERE (m.reason IN ('sold', 'used', 'returned_by_customer') OR (m.reason = 'count' AND m.quantity < 0))
                             AND m.recorded_at > now() - interval '28 days'), 0)) AS used
                    FROM public.stock_movements m
                   GROUP BY m.org_id, m.product_code) moved
                  ON moved.org_id = p.org_id AND moved.product_code = p.product_code
           LEFT JOIN (
                  SELECT g.org_id, g.product_code, sum(g.expected) AS on_order
                    FROM public.purchase_order_progress g
                   GROUP BY g.org_id, g.product_code) coming
                  ON coming.org_id = p.org_id AND coming.product_code = p.product_code
           -- What one of it is worth: the usual supplier's price, or else the lowest one saved.
           LEFT JOIN LATERAL (
                  SELECT sp.unit_price
                    FROM public.supplier_prices sp
                   WHERE sp.org_id = p.org_id AND sp.product_code = p.product_code
                   ORDER BY (sp.supplier_number IS NOT DISTINCT FROM p.usual_supplier) DESC, sp.unit_price
                   LIMIT 1) price ON true
       ) totals;
COMMENT ON VIEW public.stock_levels IS
  'Each product''s stock now: on hand, on order, low or out, how much goes in a day (over the last 28 days), about how many days are left, how much to order, the last count, and what one is worth.';

GRANT SELECT ON public.purchase_order_states, public.purchase_order_progress, public.stock_levels TO stockroom_app;
