---
id: 108
title: Implement step 08 semantic search
stage: green
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-08-semantic-search-pgvector
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-08", "implement", "pgvector", "tdd", "tenancy"]
links:
  spec: specs/step-08-semantic-search-pgvector/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-08-semantic-search-pgvector/ (copied from step 07, then changed)
 - step-08-semantic-search-pgvector/src/retrieval/split.ts
 - step-08-semantic-search-pgvector/src/retrieval/embed.ts
 - step-08-semantic-search-pgvector/src/retrieval/test-embedder.ts
 - step-08-semantic-search-pgvector/src/retrieval/thresholds.ts
 - step-08-semantic-search-pgvector/src/retrieval/store.ts
 - step-08-semantic-search-pgvector/src/retrieval/search.ts
 - step-08-semantic-search-pgvector/src/tools/search-sales-policy.ts
 - step-08-semantic-search-pgvector/src/tools/find-products.ts
 - step-08-semantic-search-pgvector/src/tools/add-policy-document.ts
 - step-08-semantic-search-pgvector/src/tools/results.ts
 - step-08-semantic-search-pgvector/src/server.ts
 - step-08-semantic-search-pgvector/db/migrations/0013_policies_and_product_descriptions.sql
 - step-08-semantic-search-pgvector/db/migrations/0014_vector_indexes.sql
 - step-08-semantic-search-pgvector/db/seed.ts
 - step-08-semantic-search-pgvector/scripts/embed.ts
 - step-08-semantic-search-pgvector/scripts/workers-ai.ts
 - step-08-semantic-search-pgvector/scripts/eval-retrieval.ts
 - step-08-semantic-search-pgvector/policies/standard/*.md
 - step-08-semantic-search-pgvector/policies/saffron/*.md
 - step-08-semantic-search-pgvector/evals/retrieval.json
 - step-08-semantic-search-pgvector/evals/score.ts
 - step-08-semantic-search-pgvector/evals/baseline.json
 - step-08-semantic-search-pgvector/test/ (10 new files, 12 changed)
 - step-08-semantic-search-pgvector/wrangler.jsonc
 - step-08-semantic-search-pgvector/vitest.config.ts
 - step-08-semantic-search-pgvector/NOTES.md
 - .github/workflows/step-08-retrieval.yml
 - specs/step-08-semantic-search-pgvector/tasks.md
tests:
 - step 07's suite on PostgreSQL 16 with pgvector: 42 files, 688 tests, passed
 - step 08's suite, one file at a time: 52 files, 755 tests, passed
 - new tests failed first (red), then passed (green): split, test-embedder, embed, policy-tables, search-sales-policy
---

## Prompt

Haan, sab karo (Recommended)

(The learner's answer to the question that asked whether to make the step 08 tasks, create the Neon
branches step-08 and step-08-dev and install PostgreSQL 16 with pgvector. After the tasks, /sp.implement
ran with:)

Implement specs/step-08-semantic-search-pgvector/tasks.md on main, starting with Phase 1. The learner already said yes to the Neon branches step-08 and step-08-dev and the PostgreSQL 16 with pgvector install; ask once more before the Cloudflare resources, the secret, the live migrations and the deploy (T046). Tests first, one test file at a time.

(Later, when the harness stopped a background test run for low memory, the learner chose:
"Haan, foreground mein hisson mein (Recommended)".)

## Response snapshot

Copied step 07 into step-08-semantic-search-pgvector (127 files), made the Neon branches, and installed
conda-forge PostgreSQL 16.15 with pgvector 0.8.6 outside the repo for the tests. Built, tests first:
the rule splitter, the bge-m3 embedder with a deterministic test embedder, migration 0013 (policy
tables and product descriptions under forced row-level security) and 0014 (HNSW indexes), the store
and searches, and the tools search_sales_policy (cites document and line, or abstains),
find_products and add_policy_document (admins only, one transaction). Added the twelve-question set,
its scorer, a baseline test and a GitHub Actions workflow, proved a planted regression fails it,
measured EXPLAIN before and after the index, and estimated storage and Workers AI cost. Ran the whole
suite one file at a time in the foreground: 52 files, 755 tests passed.

## Outcome

- Impact: step 08's local work done (T001 to T045, T051, T052); the real-model measurement and the
  live setup waited for the credential and the learner's yes.
- Tests: 755 passed on PostgreSQL 16; the question set with the test embedder: 5 of 10, 2 of 2.
- Files: see above.
- Next prompts: the Workers AI credential and the live setup (T046).
- Reflection: an HNSW index can only serve a plain ORDER BY distance LIMIT k, so the searches were
  rewritten as a nearest-first subquery.

## Evaluation notes (flywheel)

- Failure modes observed: shared test helpers were edited while a background run used them (restored,
  re-applied after it, and the 28 files re-run); the test port still pointed at step 07's; the
  compatibility date was one day newer than workerd supports.
- Graders run and results (PASS/FAIL): type check PASS; suite PASS; planted regression made the CI
  test fail as intended.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
