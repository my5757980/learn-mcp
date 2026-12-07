# Data Model: Step 08 Search by Meaning with pgvector

Step 07's tables, roles and rules are unchanged. Step 08 adds two tables, two columns and two
indexes, in every tenant database (the shared `neondb` and Saffron's `tenant_saffron`), through
step 07's migration runner.

## Migration `0013_policies_and_product_descriptions.sql`

- `CREATE EXTENSION IF NOT EXISTS vector;`

### `public.policy_documents`

One row per company and document. Comment: "Each company's policy documents, one row per document."

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | `text` | not null |
| `document_id` | `text` | not null; matches `^[a-z0-9][a-z0-9-]{0,62}$` (a check) |
| `title` | `text` | not null; 1 to 120 characters |
| `updated_at` | `timestamptz` | not null, default `now()` |

- Primary key `(org_id, document_id)`.

### `public.policy_passages`

One row per rule. Comment: "One rule of a policy document, with its line and its embedding."

| Column | Type | Rules |
| --- | --- | --- |
| `org_id` | `text` | not null |
| `document_id` | `text` | not null |
| `line` | `integer` | not null, above 0: the rule's first line in the document |
| `content` | `text` | not null; 1 to 1,000 characters |
| `embedding` | `vector(1024)` | not null |

- Primary key `(org_id, document_id, line)`.
- Foreign key `(org_id, document_id)` to `policy_documents`, `ON DELETE CASCADE`.

### `public.products`, two new columns

| Column | Type | Rules |
| --- | --- | --- |
| `description` | `text` | null until set; one plain sentence |
| `description_embedding` | `vector(1024)` | null until `npm run embed` sets it |

- The migration writes each sample product's sentence with one `UPDATE … FROM (VALUES …)` by
  `product_code`, for every company's copy. The owner bypasses the rules on Neon, and the test
  setup's `stockroom_owner` mirrors that (`BYPASSRLS`), so every copy gets its sentence.
- `db/seed.ts` copies `description` with the other product columns, so a company seeded later gets
  the sentences too. The embedding is not copied: `npm run embed` makes it per company.

### Row-level security on the new tables

As step 06's migration `0010`, for both tables:

```sql
ALTER TABLE public.policy_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_documents FORCE ROW LEVEL SECURITY;
CREATE POLICY company_rows ON public.policy_documents
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
```

(and the same for `policy_passages`). `products` already has its rule.

### Rights for `stockroom_app`

| Table | Rights | Why |
| --- | --- | --- |
| `policy_documents` | `SELECT`, `INSERT`, `UPDATE (title, updated_at)`, `DELETE` | read titles; `add_policy_document` adds or replaces a document |
| `policy_passages` | `SELECT`, `INSERT`, `DELETE` | search; replace a document's passages |
| `products` | unchanged (`SELECT`) | `find_products` reads; only the owner's script writes embeddings |

`stockroom_app` still can't `TRUNCATE`, alter tables or bypass the rules. Step 06's
`connector-role`, `data-matrix`, `row-level-security` and `query-check` tests are extended to the new
tables.

## Migration `0014_vector_indexes.sql`

```sql
CREATE INDEX policy_passages_embedding_hnsw ON public.policy_passages USING hnsw (embedding vector_cosine_ops);
CREATE INDEX products_description_embedding_hnsw ON public.products USING hnsw (description_embedding vector_cosine_ops);
```

Kept apart so `EXPLAIN` can be shown before and after (research R10).

## Policy files (not in the database)

- `policies/standard/` and `policies/saffron/`, each with `discounts.md`, `returns.md` and
  `credit-terms.md`.
- Format: an optional first line `# Title`; numbered rules starting with `<n>. `; indented lines
  continue the rule above; blank lines are skipped (research R6).
- A passage's citation is `<document_id>.md line <line>`, with the line counted in the file.

## The question set (`evals/retrieval.json`)

```json
{
  "questions": [
    { "id": "std-1", "company": "standard", "question": "…", "expect": { "document": "discounts", "line": 4 } },
    { "id": "std-6", "company": "standard", "question": "…", "expect": "abstain" }
  ]
}
```

- Twelve questions: six for `standard` and six for `saffron`, five answerable and one off-topic each.
- `evals/baseline.json` holds the test embedder's numbers that CI must not drop below:
  `{ "test": { "foundInTopThree": <n of 10>, "correctAbstentions": <n of 2> } }`.

## Which company is which

| Key | In the tests | Live |
| --- | --- | --- |
| `standard` | the shared-tier fixture company | the shared admin's company, made at sign-up |
| `saffron` | `saffron-retail`, dedicated tier | `saffron-retail`, dedicated tier |
