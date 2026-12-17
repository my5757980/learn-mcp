-- 0003_catalog.sql: what a company stocks, and who it buys from.
--
-- The five rules of 0002_company.sql hold for every table here: org_id first in every key and in every foreign key,
-- row-level security enabled and forced, one company_rows policy, no TRUNCATE for the owner, and only the rights that
-- the server's tools need.
--
-- Text is one line: trimmed, with no control characters. The server tidies it first (src/shared/text.ts); these
-- checks are the last word. Names are compared without regard to capitals, so "Sugar" and "sugar" are one product.

-- A category's name is stored once, and products point at its number.
CREATE TABLE public.categories (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  category_number integer NOT NULL CHECK (category_number >= 1),
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 60 AND name !~ '[[:cntrl:]]'),
  PRIMARY KEY (org_id, category_number)
);
CREATE UNIQUE INDEX categories_one_name ON public.categories (org_id, lower(name));
COMMENT ON TABLE public.categories IS
  'The groups a company sorts its products into, such as "Rice and flour". Each name is stored once; products point at its number.';

-- Who the company buys from. Suppliers count from 1 in each company.
CREATE TABLE public.suppliers (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  supplier_number integer NOT NULL CHECK (supplier_number >= 1),
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80 AND name !~ '[[:cntrl:]]'),
  -- With the country code, because a WhatsApp link needs it.
  phone text CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  delivery_days integer CHECK (delivery_days BETWEEN 0 AND 120),
  minimum_order numeric(14, 2) NOT NULL DEFAULT 0 CHECK (minimum_order >= 0),
  payment_days integer NOT NULL DEFAULT 0 CHECK (payment_days BETWEEN 0 AND 365),
  note text CHECK (note = btrim(note) AND char_length(note) BETWEEN 1 AND 500 AND note !~ '[[:cntrl:]]'),
  -- A supplier with orders is never removed, only retired.
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (org_id, supplier_number)
);
CREATE UNIQUE INDEX suppliers_one_name ON public.suppliers (org_id, lower(name));
COMMENT ON TABLE public.suppliers IS
  'Who each company buys from: their phone, how long they take to deliver, the smallest order they accept and how long they wait for payment. A supplier is retired, never deleted.';

-- What the company stocks. How much there is isn't here: it is the sum of stock_movements (0005).
CREATE TABLE public.products (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  product_code text NOT NULL CHECK (product_code ~ '^[A-Z0-9][A-Z0-9._-]{0,23}$'),
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120 AND name !~ '[[:cntrl:]]'),
  category_number integer,
  -- What one of it is. The same words as UNITS in src/shared/units.ts.
  unit text NOT NULL CHECK (unit IN ('piece', 'pair', 'dozen', 'strip', 'pack', 'box', 'carton', 'bag', 'bottle', 'tin',
                                     'jar', 'roll', 'kg', 'litre', 'metre', 'yard')),
  -- At or below this much, the product is low. NULL: it is never called low, only out.
  reorder_level numeric(12, 3) CHECK (reorder_level >= 0),
  -- How much there should be after an order arrives. An order is suggested up to here.
  target_level numeric(12, 3) CHECK (target_level > 0),
  usual_supplier integer,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (org_id, product_code),
  FOREIGN KEY (org_id, category_number) REFERENCES public.categories (org_id, category_number),
  FOREIGN KEY (org_id, usual_supplier) REFERENCES public.suppliers (org_id, supplier_number),
  CHECK (target_level >= reorder_level)
);
CREATE UNIQUE INDEX products_one_name ON public.products (org_id, lower(name));
CREATE INDEX products_by_category ON public.products (org_id, category_number);
CREATE INDEX products_by_supplier ON public.products (org_id, usual_supplier);
COMMENT ON TABLE public.products IS
  'What each company stocks: code, name, category, unit, the level at which to reorder and the level to fill up to. A product is retired, never deleted. The stock itself is the sum of its movements.';

-- Other names people use for a product, such as "cheeni" for sugar. One name leads to one product.
CREATE TABLE public.product_names (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  product_code text NOT NULL,
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 120 AND name !~ '[[:cntrl:]]'),
  PRIMARY KEY (org_id, product_code, name),
  FOREIGN KEY (org_id, product_code) REFERENCES public.products (org_id, product_code)
);
CREATE UNIQUE INDEX product_names_one_name ON public.product_names (org_id, lower(name));
COMMENT ON TABLE public.product_names IS
  'Other names a company''s people use for a product, so that it is found by any of them. A name leads to one product only.';

-- What a supplier charges for a product now. What was paid before is on the purchase orders' lines.
CREATE TABLE public.supplier_prices (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  supplier_number integer NOT NULL,
  product_code text NOT NULL,
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price > 0),
  since timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, supplier_number, product_code),
  FOREIGN KEY (org_id, supplier_number) REFERENCES public.suppliers (org_id, supplier_number),
  FOREIGN KEY (org_id, product_code) REFERENCES public.products (org_id, product_code)
);
CREATE INDEX supplier_prices_by_product ON public.supplier_prices (org_id, product_code);
COMMENT ON TABLE public.supplier_prices IS
  'What each supplier charges for a product now, in the company''s currency, for one unit, and since when. Only managers change it. An order with another price waits for approval.';

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['categories', 'suppliers', 'products', 'product_names', 'supplier_prices'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', name);
    EXECUTE format(
      'CREATE POLICY company_rows ON public.%I FOR ALL TO PUBLIC '
      'USING (org_id = current_setting(''app.tenant_id'', true)) '
      'WITH CHECK (org_id = current_setting(''app.tenant_id'', true))', name);
    EXECUTE format('REVOKE TRUNCATE ON public.%I FROM CURRENT_USER', name);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO stockroom_app', name);
  END LOOP;
END $$;

-- What may change. Never a code, a number or a unit: the history counts in them.
GRANT UPDATE (name, phone, delivery_days, minimum_order, payment_days, note, active) ON public.suppliers TO stockroom_app;
GRANT UPDATE (name, category_number, reorder_level, target_level, usual_supplier, active) ON public.products TO stockroom_app;
GRANT UPDATE (unit_price, since) ON public.supplier_prices TO stockroom_app;
-- Another name can be taken away, and so can a price that a supplier no longer gives. Neither is history.
GRANT DELETE ON public.product_names, public.supplier_prices TO stockroom_app;
