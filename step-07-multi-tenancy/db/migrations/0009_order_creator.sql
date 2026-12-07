-- 0009_order_creator.sql: who recorded an order and when, and the index for paging (FR-017;
-- data-model.md, research R10).
--
-- create_order writes created_by, the person's ID from the verified token, and created_at comes
-- from its default. The 200 orders from the spreadsheet keep NULL in both: created_at is added
-- without a default, so the rows already there stay NULL, and only then gets DEFAULT now() for new
-- rows. The second rule keeps the two together, so every new order must name who recorded it.
--
-- list_orders pages newest first by date and then number, so the index on (org_id, order_date)
-- becomes (org_id, order_date DESC, order_id DESC). It still serves step 05's date ranges.

ALTER TABLE public.orders
  ADD COLUMN created_by text CONSTRAINT orders_created_by_check CHECK (created_by ~ '^[A-Za-z0-9_-]{1,64}$');
ALTER TABLE public.orders ADD COLUMN created_at timestamptz;
ALTER TABLE public.orders ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE public.orders
  ADD CONSTRAINT orders_created_together_check CHECK ((created_by IS NULL) = (created_at IS NULL));

COMMENT ON COLUMN public.orders.created_by IS
  'Who recorded the order through create_order: the person''s ID from the verified token. NULL for the orders from the spreadsheet.';
COMMENT ON COLUMN public.orders.created_at IS
  'When the order was recorded through create_order. NULL for the orders from the spreadsheet.';

DROP INDEX public.orders_org_id_order_date_idx;
CREATE INDEX orders_org_id_newest_idx ON public.orders (org_id, order_date DESC, order_id DESC);
