-- 0014_vector_indexes.sql: HNSW indexes for search by meaning (step 08; data-model.md, research R10).
--
-- An HNSW index finds near neighbours by cosine distance (vector_cosine_ops, the `<=>` the searches
-- use) without comparing the question with every row. At this step's size (a few dozen rules and
-- products per company) Postgres still reads the few rows directly, because that is cheaper;
-- NOTES.md shows both plans. The index starts to matter with thousands of rows per database.
--
-- Known limit: the company filter is applied after the index scan, so with many companies a search
-- could find fewer than three of its own rows. pgvector 0.8's iterative index scans address that.
-- This migration is apart from 0013 so the plans could be shown before and after it.

CREATE INDEX policy_passages_embedding_hnsw ON public.policy_passages USING hnsw (embedding vector_cosine_ops);
CREATE INDEX products_description_embedding_hnsw ON public.products USING hnsw (description_embedding vector_cosine_ops);
