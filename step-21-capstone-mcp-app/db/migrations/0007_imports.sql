-- 0007_imports.sql: long lists that the server works through in the background.
--
-- A list is saved as it was given, one row for each of its lines, before anything is queued. Two columns tell what has
-- become of a row: product_code once it is done, reason when it can't be used. While both are empty it is waiting. So
-- an import's progress is counted from its rows, and is stored nowhere else.

CREATE TABLE public.imports (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  import_number integer NOT NULL CHECK (import_number >= 1),
  -- The same words as IMPORT_KINDS in src/imports/kinds.ts.
  kind text NOT NULL CHECK (kind IN ('products', 'supplier_prices', 'stock_count')),
  -- The list's first line, which names its columns.
  header text NOT NULL CHECK (char_length(header) BETWEEN 1 AND 500),
  -- Whose prices they are.
  supplier_number integer,
  started_by text NOT NULL CHECK (started_by ~ '^[A-Za-z0-9_-]{1,64}$'),
  started_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, import_number),
  FOREIGN KEY (org_id, supplier_number) REFERENCES public.suppliers (org_id, supplier_number),
  CHECK ((kind = 'supplier_prices') = (supplier_number IS NOT NULL))
);
COMMENT ON TABLE public.imports IS
  'Each list that a manager gave to be worked through in the background: new products, one supplier''s prices, or a stock count. Imports count from 1 in each company. How far one has come is counted from its rows.';

CREATE TABLE public.import_rows (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  import_number integer NOT NULL,
  -- Its line in the list, as a spreadsheet numbers it. The column names come first, so a row is never line 1.
  line integer NOT NULL CHECK (line >= 2),
  given text NOT NULL CHECK (char_length(given) BETWEEN 1 AND 2000),
  -- The product it added, priced or counted.
  product_code text,
  reason text CHECK (char_length(reason) BETWEEN 1 AND 500 AND reason !~ '[[:cntrl:]]'),
  PRIMARY KEY (org_id, import_number, line),
  -- A list counts or prices a product once. A second row for it fails.
  UNIQUE (org_id, import_number, product_code),
  FOREIGN KEY (org_id, import_number) REFERENCES public.imports (org_id, import_number),
  FOREIGN KEY (org_id, product_code) REFERENCES public.products (org_id, product_code),
  CHECK (product_code IS NULL OR reason IS NULL)
);
COMMENT ON TABLE public.import_rows IS
  'The lines of each import, as they were given. A row with a product is done, a row with a reason couldn''t be used, and a row with neither is waiting.';

DO $$
DECLARE
  name text;
BEGIN
  FOREACH name IN ARRAY ARRAY['imports', 'import_rows'] LOOP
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

-- Not started_at: the database says when.
GRANT INSERT (org_id, import_number, kind, header, supplier_number, started_by) ON public.imports TO stockroom_app;
GRANT INSERT ON public.import_rows TO stockroom_app;
-- What has become of a row may be filled in. What was given never changes.
GRANT UPDATE (product_code, reason) ON public.import_rows TO stockroom_app;
