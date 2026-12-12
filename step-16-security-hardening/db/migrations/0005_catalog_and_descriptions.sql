-- 0005_catalog_and_descriptions.sql: the catalog, the tables' descriptions, and the last rules.

-- Two products in the catalog that were never sold. The spreadsheet could never hold them: it
-- only had a row when something was sold (FR-012).
INSERT INTO public.products (org_id, product_code, name, category_code, list_price) VALUES
  ('stockroom-demo', 'P-26', 'Honey 500g', 'C-GRO', 1450.00),
  ('stockroom-demo', 'P-27', 'Hand Sanitizer 500ml', 'C-PER', 650.00);

-- One line each, which describe_schema gives as each table's purpose.
COMMENT ON TABLE staging.flat_sales IS
  'The sales spreadsheet as it arrived: one row per order line, and a cell may hold a list. Kept to compare designs.';
COMMENT ON TABLE staging.sales_1nf IS
  'The same order lines in first normal form: one product per row, trimmed and typed.';
COMMENT ON TABLE staging.resolved_conflicts IS
  'Every value replaced where the spreadsheet disagreed with itself. The most recent order won.';
COMMENT ON TABLE public.categories IS
  'Product categories, one row per category code.';
COMMENT ON TABLE public.products IS
  'The product catalog with today''s list price, including products never sold.';
COMMENT ON TABLE public.customers IS
  'The customers who placed orders, one per email.';
COMMENT ON TABLE public.orders IS
  'One row per order: when it was placed, and by which customer.';
COMMENT ON TABLE public.order_items IS
  'The lines of each order: the product, the quantity, and the unit price actually paid.';

-- The last rules. Blank names and malformed emails would pass NOT NULL, so check them too.
ALTER TABLE public.categories ADD CONSTRAINT categories_name_not_blank CHECK (btrim(name) <> '');
ALTER TABLE public.products ADD CONSTRAINT products_name_not_blank CHECK (btrim(name) <> '');
ALTER TABLE public.customers
  ADD CONSTRAINT customers_name_not_blank CHECK (btrim(name) <> ''),
  ADD CONSTRAINT customers_city_not_blank CHECK (btrim(city) <> ''),
  ADD CONSTRAINT customers_email_lower_case CHECK (email = lower(email) AND email LIKE '_%@_%');
