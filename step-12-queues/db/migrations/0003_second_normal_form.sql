-- 0003_second_normal_form.sql: no fact depends on only part of the key.
--
-- staging.sales_1nf is keyed by (company, order number, product code). But the order date and the
-- customer depend on the order alone, and the product's name, category and price on the product
-- alone: partial dependencies. Kept there, they repeat on every line, and the copies can
-- disagree. They move to orders and products. order_items keeps only what depends on the whole
-- key: the quantity, and the price paid on that line.
--
-- Where the spreadsheet disagrees with itself, the most recent order wins: the latest order date,
-- then the highest order number. Every value that rule replaces is logged in
-- staging.resolved_conflicts, so nothing is lost silently.

CREATE TABLE staging.resolved_conflicts (
  org_id text NOT NULL,
  entity text NOT NULL CHECK (entity IN ('customer', 'product', 'category')),
  entity_key text NOT NULL,  -- the email, product code or category code
  field text NOT NULL,       -- for example city, name or category_code
  kept_value text NOT NULL,
  replaced_value text NOT NULL,
  rows_affected integer NOT NULL CHECK (rows_affected > 0), -- the order lines that had the replaced value
  PRIMARY KEY (org_id, entity, entity_key, field, replaced_value)
);

-- category_name stays for now; migration 0004 moves it to categories.
CREATE TABLE public.products (
  org_id text NOT NULL,
  product_code text NOT NULL,
  name text NOT NULL,
  category_code text NOT NULL,
  category_name text NOT NULL,
  list_price numeric(12, 2) NOT NULL CHECK (list_price >= 0), -- today's catalog price
  PRIMARY KEY (org_id, product_code),
  UNIQUE (org_id, name)
);

-- The latest sale gives each product its name, its category, and today's list price.
INSERT INTO public.products (org_id, product_code, name, category_code, category_name, list_price)
SELECT DISTINCT ON (org_id, product_code)
  org_id, product_code, product_name, category_code, category_name, unit_price
FROM staging.sales_1nf
ORDER BY org_id, product_code, order_date DESC, order_number DESC;

-- A price change is not a conflict: each old line keeps the price it was sold at.
INSERT INTO staging.resolved_conflicts (org_id, entity, entity_key, field, kept_value, replaced_value, rows_affected)
SELECT s.org_id, 'product', s.product_code, 'name', p.name, s.product_name, count(*)
FROM staging.sales_1nf AS s
JOIN public.products AS p ON p.org_id = s.org_id AND p.product_code = s.product_code
WHERE s.product_name <> p.name
GROUP BY s.org_id, s.product_code, p.name, s.product_name
UNION ALL
SELECT s.org_id, 'product', s.product_code, 'category_code', p.category_code, s.category_code, count(*)
FROM staging.sales_1nf AS s
JOIN public.products AS p ON p.org_id = s.org_id AND p.product_code = s.product_code
WHERE s.category_code <> p.category_code
GROUP BY s.org_id, s.product_code, p.category_code, s.category_code;

-- The three customer columns stay for now; migration 0004 moves them to customers.
CREATE TABLE public.orders (
  org_id text NOT NULL,
  order_id integer NOT NULL, -- the spreadsheet's order number
  order_date date NOT NULL,
  customer_email text NOT NULL,
  customer_name text NOT NULL,
  customer_city text NOT NULL,
  PRIMARY KEY (org_id, order_id)
);

-- One row per order. If two lines of one order disagreed about its date or its customer, there
-- would be two rows with the same key, and the primary key would stop the migration.
INSERT INTO public.orders (org_id, order_id, order_date, customer_email, customer_name, customer_city)
SELECT DISTINCT org_id, order_number, order_date, customer_email, customer_name, customer_city
FROM staging.sales_1nf;

CREATE TABLE public.order_items (
  org_id text NOT NULL,
  order_id integer NOT NULL,
  product_code text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  -- The price paid, copied on purpose: when the list price changes, old orders keep their totals.
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, product_code),
  -- The company is part of each foreign key, so a line can't point at another company's order
  -- or product.
  FOREIGN KEY (org_id, order_id) REFERENCES public.orders (org_id, order_id),
  FOREIGN KEY (org_id, product_code) REFERENCES public.products (org_id, product_code)
);

INSERT INTO public.order_items (org_id, order_id, product_code, quantity, unit_price)
SELECT org_id, order_number, product_code, quantity, unit_price
FROM staging.sales_1nf;
