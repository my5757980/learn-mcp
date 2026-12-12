-- 0004_third_normal_form.sql: no fact depends on another fact that isn't the key.
--
-- In orders, the customer's name and city depend on the customer's email, not on the order. In
-- products, the category name depends on the category code, not on the product. These are
-- transitive dependencies: key -> email -> city, and key -> category code -> category name. They
-- move to customers and categories, and orders and products keep only the key that points there.
--
-- As in 0003, the most recent order wins, and every replaced value is logged.

CREATE TABLE public.categories (
  org_id text NOT NULL,
  category_code text NOT NULL,
  name text NOT NULL,
  PRIMARY KEY (org_id, category_code),
  UNIQUE (org_id, name)
);

-- From the order lines rather than from products, which kept only each product's latest
-- category: an older spelling of a category name is still logged.
INSERT INTO public.categories (org_id, category_code, name)
SELECT DISTINCT ON (org_id, category_code)
  org_id, category_code, category_name
FROM staging.sales_1nf
ORDER BY org_id, category_code, order_date DESC, order_number DESC;

INSERT INTO staging.resolved_conflicts (org_id, entity, entity_key, field, kept_value, replaced_value, rows_affected)
SELECT s.org_id, 'category', s.category_code, 'name', c.name, s.category_name, count(*)
FROM staging.sales_1nf AS s
JOIN public.categories AS c ON c.org_id = s.org_id AND c.category_code = s.category_code
WHERE s.category_name <> c.name
GROUP BY s.org_id, s.category_code, c.name, s.category_name;

ALTER TABLE public.products DROP COLUMN category_name;
ALTER TABLE public.products
  ADD FOREIGN KEY (org_id, category_code) REFERENCES public.categories (org_id, category_code);

CREATE TABLE public.customers (
  org_id text NOT NULL,
  customer_id integer NOT NULL, -- numbered in email order within each company
  name text NOT NULL,
  email text NOT NULL,
  city text NOT NULL,
  PRIMARY KEY (org_id, customer_id),
  -- One customer per email in a company. The same email in two companies is two customers.
  UNIQUE (org_id, email)
);

INSERT INTO public.customers (org_id, customer_id, name, email, city)
SELECT org_id, row_number() OVER (PARTITION BY org_id ORDER BY customer_email), customer_name, customer_email, customer_city
FROM (
  SELECT DISTINCT ON (org_id, customer_email) org_id, customer_email, customer_name, customer_city
  FROM staging.sales_1nf
  ORDER BY org_id, customer_email, order_date DESC, order_number DESC
) AS latest;

INSERT INTO staging.resolved_conflicts (org_id, entity, entity_key, field, kept_value, replaced_value, rows_affected)
SELECT s.org_id, 'customer', s.customer_email, 'name', c.name, s.customer_name, count(*)
FROM staging.sales_1nf AS s
JOIN public.customers AS c ON c.org_id = s.org_id AND c.email = s.customer_email
WHERE s.customer_name <> c.name
GROUP BY s.org_id, s.customer_email, c.name, s.customer_name
UNION ALL
SELECT s.org_id, 'customer', s.customer_email, 'city', c.city, s.customer_city, count(*)
FROM staging.sales_1nf AS s
JOIN public.customers AS c ON c.org_id = s.org_id AND c.email = s.customer_email
WHERE s.customer_city <> c.city
GROUP BY s.org_id, s.customer_email, c.city, s.customer_city;

-- Orders point at the customer instead of repeating the customer's details: add the key, fill
-- it, require it, then drop the copies.
ALTER TABLE public.orders ADD COLUMN customer_id integer;
UPDATE public.orders AS o
SET customer_id = c.customer_id
FROM public.customers AS c
WHERE c.org_id = o.org_id AND c.email = o.customer_email;
ALTER TABLE public.orders ALTER COLUMN customer_id SET NOT NULL;
ALTER TABLE public.orders
  ADD FOREIGN KEY (org_id, customer_id) REFERENCES public.customers (org_id, customer_id);
ALTER TABLE public.orders
  DROP COLUMN customer_email,
  DROP COLUMN customer_name,
  DROP COLUMN customer_city;

-- For the questions: sales by month, a customer's orders, and a product's lines.
CREATE INDEX orders_org_id_order_date_idx ON public.orders (org_id, order_date);
CREATE INDEX orders_org_id_customer_id_idx ON public.orders (org_id, customer_id);
CREATE INDEX order_items_org_id_product_code_idx ON public.order_items (org_id, product_code);
