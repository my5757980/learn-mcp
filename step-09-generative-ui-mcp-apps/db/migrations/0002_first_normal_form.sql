-- 0002_first_normal_form.sql: one value per cell.
--
-- In staging.flat_sales a product cell can hold a list, such as 'P-03; P-11', with the names,
-- categories, prices and quantities in lists that line up with it. That breaks first normal
-- form: a cell holds several values. This migration checks that each row's lists line up, then
-- splits them into staging.sales_1nf: one product per row, trimmed and typed, keyed by the order
-- and the product. Emails become lower case, so one customer has one email.

-- Check first. If a row's lists have different lengths, splitting them would pair a product with
-- the wrong price or quantity, so stop and name the row instead.
DO $$
DECLARE
  bad record;
BEGIN
  SELECT org_id, row_no INTO bad
  FROM staging.flat_sales
  WHERE cardinality(string_to_array(product_code, ';')) <> cardinality(string_to_array(product_name, ';'))
     OR cardinality(string_to_array(product_code, ';')) <> cardinality(string_to_array(category_code, ';'))
     OR cardinality(string_to_array(product_code, ';')) <> cardinality(string_to_array(category_name, ';'))
     OR cardinality(string_to_array(product_code, ';')) <> cardinality(string_to_array(unit_price, ';'))
     OR cardinality(string_to_array(product_code, ';')) <> cardinality(string_to_array(quantity, ';'))
  ORDER BY org_id, row_no
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'staging.flat_sales row % (company %) has lists of different lengths, so its products can''t be split. Fix that row first.',
      bad.row_no, bad.org_id;
  END IF;
END $$;

CREATE TABLE staging.sales_1nf (
  org_id text NOT NULL,
  order_number integer NOT NULL,
  order_date date NOT NULL,
  customer_name text NOT NULL,
  customer_email text NOT NULL,
  customer_city text NOT NULL,
  product_code text NOT NULL,
  product_name text NOT NULL,
  category_code text NOT NULL,
  category_name text NOT NULL,
  unit_price numeric(12, 2) NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  source_row integer NOT NULL, -- the staging.flat_sales row it came from
  PRIMARY KEY (org_id, order_number, product_code)
);

-- unnest with several arrays walks them in step: the first product with the first name, price
-- and quantity, and so on. WITH ORDINALITY numbers the products, to keep the spreadsheet's order.
INSERT INTO staging.sales_1nf
  (org_id, order_number, order_date, customer_name, customer_email, customer_city,
   product_code, product_name, category_code, category_name, unit_price, quantity, source_row)
SELECT
  f.org_id, f.order_number, f.order_date,
  trim(f.customer_name), lower(trim(f.customer_email)), trim(f.customer_city),
  trim(item.product_code), trim(item.product_name), trim(item.category_code), trim(item.category_name),
  trim(item.unit_price)::numeric(12, 2), trim(item.quantity)::integer,
  f.row_no
FROM staging.flat_sales AS f
CROSS JOIN LATERAL unnest(
  string_to_array(f.product_code, ';'),
  string_to_array(f.product_name, ';'),
  string_to_array(f.category_code, ';'),
  string_to_array(f.category_name, ';'),
  string_to_array(f.unit_price, ';'),
  string_to_array(f.quantity, ';')
) WITH ORDINALITY AS item(product_code, product_name, category_code, category_name, unit_price, quantity, position)
ORDER BY f.org_id, f.row_no, item.position;
