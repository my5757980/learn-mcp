-- 0013_policies_and_product_descriptions.sql: search by meaning (step 08; data-model.md, research
-- R2 and R7, contracts/mcp-tools.md).
--
-- Each company's policy documents and their rules, one row per rule with an embedding of 1,024
-- numbers (bge-m3 on Workers AI), and a one-sentence description for each product with its own
-- embedding. Every tenant database gets every migration, so a dedicated company's rules live in its
-- own database, beside its other rows.
--
-- The vector extension: on Neon the owner may create it. The local test setup creates it in
-- template1 as the cluster's superuser first, because a non-superuser can't create pgvector there,
-- so here it is already present and IF NOT EXISTS does nothing.
--
-- The same rules as migrations 0010 to 0012: row-level security enabled and forced, one
-- company_rows policy, and the owner's TRUNCATE revoked. The connector role may read both tables,
-- and add, retitle and remove its company's documents and rules, because add_policy_document
-- replaces a document whole. It may not change a rule in place or move a row to another company,
-- and it can't write a product's embedding: only the owner's `npm run embed` does that.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE public.policy_documents (
  org_id text NOT NULL CHECK (org_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  document_id text NOT NULL CHECK (document_id ~ '^[a-z0-9][a-z0-9-]{0,62}$'),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, document_id)
);

COMMENT ON TABLE public.policy_documents IS
  'Each company''s policy documents, such as its discount, returns and credit terms policies: one row per document.';

CREATE TABLE public.policy_passages (
  org_id text NOT NULL,
  document_id text NOT NULL,
  -- The line the rule starts on in its document, so an answer can cite it.
  line integer NOT NULL CHECK (line > 0),
  content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1000),
  embedding vector(1024) NOT NULL,
  PRIMARY KEY (org_id, document_id, line),
  FOREIGN KEY (org_id, document_id) REFERENCES public.policy_documents (org_id, document_id) ON DELETE CASCADE
);

COMMENT ON TABLE public.policy_passages IS
  'One rule of a policy document, with the line it starts on and its embedding (1,024 numbers from bge-m3). Searched by meaning, and cited by document and line.';

ALTER TABLE public.products ADD COLUMN description text CHECK (char_length(description) BETWEEN 1 AND 300);
ALTER TABLE public.products ADD COLUMN description_embedding vector(1024);

COMMENT ON COLUMN public.products.description IS 'One plain sentence about the product, searched by meaning.';
COMMENT ON COLUMN public.products.description_embedding IS 'The description''s embedding: 1,024 numbers from bge-m3.';

ALTER TABLE public.policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.policy_documents
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.policy_documents FROM CURRENT_USER;

ALTER TABLE public.policy_passages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_passages FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.policy_passages
  FOR ALL TO PUBLIC
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
REVOKE TRUNCATE ON public.policy_passages FROM CURRENT_USER;

GRANT SELECT, INSERT, DELETE ON public.policy_documents TO stockroom_app;
GRANT UPDATE (title, updated_at) ON public.policy_documents TO stockroom_app;
GRANT SELECT, INSERT, DELETE ON public.policy_passages TO stockroom_app;

-- One plain sentence for each product of step 05's demo catalog, in every company's copy of it.
-- The owner bypasses the rules (on Neon, and as stockroom_owner in the tests), so every copy gets
-- its sentence. db/seed.ts copies the description to a company seeded later.
UPDATE public.products AS p
   SET description = d.description
  FROM (VALUES
    ('P-01', 'Long-grain aromatic basmati rice in a 5 kg bag, for biryani, pulao and everyday meals.'),
    ('P-02', 'Whole wheat flour (atta) in a 10 kg bag, for rotis, chapatis and parathas.'),
    ('P-03', 'Refined white sugar in a 1 kg pack, for tea, desserts and baking.'),
    ('P-04', 'Split red lentils (masoor daal) in a 1 kg pack that cook quickly into daal and soup.'),
    ('P-05', 'Vegetable cooking oil in a 5 litre can, for frying and everyday cooking.'),
    ('P-06', 'Bottled drinking water in a 1.5 litre bottle, safe to drink straight from the bottle.'),
    ('P-07', 'Strong loose black tea in a 950 g pack, for doodh patti and breakfast chai.'),
    ('P-08', 'Mango fruit drink in a 1 litre carton, best served chilled.'),
    ('P-09', 'Instant coffee granules in a 100 g jar that dissolve in hot water or milk.'),
    ('P-10', 'Lemon dishwashing liquid in a 1 litre bottle that cuts grease on pots and plates.'),
    ('P-11', 'Washing powder in a 2 kg pack for machine and hand washing of clothes.'),
    ('P-12', 'Green tea in 25 tea bags, a light drink without milk, often taken after meals.'),
    ('P-13', 'Disinfectant floor cleaner in a 1 litre bottle for tiled and marble floors.'),
    ('P-14', 'A box of 150 soft facial tissues for the home, office or car.'),
    ('P-15', 'A roll of 30 strong bin liners for kitchen and office rubbish.'),
    ('P-16', 'Three bars of moisturising bath soap for daily bathing.'),
    ('P-17', 'Hair shampoo in a 400 ml bottle for everyday hair washing.'),
    ('P-18', 'Fluoride toothpaste in a 150 g tube that protects teeth against cavities.'),
    ('P-19', 'Liquid hand wash in a 250 ml pump bottle for washing hands at the sink.'),
    ('P-20', 'Shaving gel in a 200 ml can for a smooth, close shave.'),
    ('P-21', 'Salted potato crisps in a 70 g packet, a quick snack.'),
    ('P-22', 'Twelve packs of chocolate biscuits for lunch boxes and tea time.'),
    ('P-23', 'Salted roasted peanuts in a 250 g pack, a crunchy snack.'),
    ('P-24', 'A spicy savoury snack mix (nimko) in a 400 g pack, served with tea to guests.'),
    ('P-25', 'A 1 kg gift box of premium dates, a popular gift for Eid and Ramadan.'),
    ('P-26', 'Pure honey in a 500 g jar, for breakfast, tea or as a natural sweetener.'),
    ('P-27', 'Alcohol hand sanitizer in a 500 ml bottle that cleans hands without soap or water.')
  ) AS d(product_code, description)
 WHERE p.product_code = d.product_code;
