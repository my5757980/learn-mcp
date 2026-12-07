# Implementation Plan: Step 08 Search by Meaning with pgvector

**Branch**: `main` (no feature branch) | **Date**: 2026-12-07 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/step-08-semantic-search-pgvector/spec.md`

## Summary

Step 08 copies step 07's multi-tenant server and adds search by meaning inside the same Neon
databases. Policy rules and product descriptions get `bge-m3` embeddings (1,024 numbers) through
Workers AI, stored in pgvector columns under the same forced row-level security as every company
row. `search_sales_policy` returns up to three of the caller's company's rules with their document
and line, or abstains below a threshold; `find_products` finds products by meaning;
`add_policy_document` lets an admin add or replace a document in one transaction. A twelve-question
set measures retrieval: with the real model on the learner's machine, and with a deterministic test
embedder in the tests and in GitHub Actions, which fail when either number drops. The local tests
get pgvector from conda-forge's PostgreSQL 16 (the learner's choice), because this computer's
PostgreSQL 18 has none.

## Technical Context

**Language/Version**: TypeScript 7 (type check only), Node 26 for the scripts
**Primary Dependencies**: as step 07 (`agents` `createMcpHandler`, MCP SDK v2 2.4.0, Zod 4, Better
Auth 1.7.29, `pg`), plus the Workers AI `AI` binding. No new npm dependency.
**Storage**: Neon Postgres 18.7 with pgvector (shared `neondb` and `tenant_saffron`), through
Hyperdrive; D1 for sign-in; KV for settings and tiers
**Testing**: Vitest 5.1.2 with `@cloudflare/vitest-plugin` 1.10.2, against a local PostgreSQL 16 with
pgvector 0.8.x from conda-forge (`PG_BIN`), with the test embedder and `remoteBindings: false`
**Target Platform**: Cloudflare Workers (`learn-mcp-step-08`), claude.ai and ChatGPT
**Project Type**: a remote MCP server (one Worker), plus Node scripts
**Performance Goals**: SC-006: 95% of awake policy searches from claude.ai within 2 seconds on the
server
**Constraints**: about 0.7 GB of free memory on this computer (tests one file at a time); the Workers
AI free allowance; Neon's free plan (9 of 10 branches after this step)
**Scale/Scope**: two companies, about 40 passages, about 30 products each; twelve questions

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - Every story maps to the README's prompts 1 to 8.
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - Two new paths outside the step folder, neither bootcamp-owned: the CI workflow in
    `.github/workflows/` (GitHub reads workflows only there), and the PostgreSQL 16 environment in
    `E:\New folder\FDE-HACKATHONE\tools\`, outside the repo.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - The design: the new tables carry the company in every key, with step 06's forced rules; every
    search runs through `withTenant` with the company from the token; the dedicated company's
    passages stay in its own database; `add_policy_document` checks the role before any work.
  - The tests: `test/tenancy/cross-tenant.test.ts` (policy and product searches, and adding a
    document, in both directions and both tiers), and step 06's `connector-role`, `data-matrix`,
    `row-level-security` and `query-check` extended to the new tables.
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅ `WORKERS_AI_API_TOKEN` is
  only in the git-ignored `.env` and `.env.live`, read by the scripts on the learner's machine, never
  by Wrangler or the Worker. The Worker reaches Workers AI through its binding, with no token.
- [x] **G4 Every Testing target maps to a test or a manual check.** ✅ claude.ai, Claude Desktop and
  ChatGPT: User Story 8, with screenshots. The question set: `test/retrieval-eval.test.ts`, in CI.
- [x] **G5 Stack and spec comply.** ✅ `createMcpHandler`, SDK v2, Zod 4 strict objects, MCP
  2026-07-28; pgvector in Neon and `bge-m3` on Workers AI, as AGENTS.md's stack table says. No
  `McpAgent`, no `nodejs_compat` flag.
- [x] **G6 The step is isolated.** ✅ Its own folder, Worker, D1 database, branches, two Hyperdrive
  configurations, KV namespace and test cluster. Steps 01 to 07 keep theirs.
- [x] **G7 Human in the loop.** ✅ Claude doesn't commit or push unless the learner asks for this
  step. The resources, the secret, the deploy, the token and anything on the live branch each wait
  for a yes; the learner makes the Workers AI token themselves.

**Re-check after Phase 1**: still ✅ on all seven. The design adds no npm dependency. New rights for
`stockroom_app`: `INSERT`, `UPDATE (title, updated_at)` and `DELETE` on `policy_documents`, and
`INSERT` and `DELETE` on `policy_passages`, for `add_policy_document` only; recorded in
data-model.md and tested in `connector-role.test.ts`.

## Project Structure

### Documentation (this feature)

```text
specs/step-08-semantic-search-pgvector/
├── plan.md              # this file
├── research.md          # R1 to R16
├── data-model.md        # tables, rules, rights, files
├── quickstart.md        # setup and checks
├── contracts/
│   ├── mcp-tools.md     # the three new tools
│   └── scripts-and-ci.md
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (the step folder is the project root)

```text
step-08-semantic-search-pgvector/
├── db/migrations/
│   ├── 0013_policies_and_product_descriptions.sql
│   └── 0014_vector_indexes.sql
├── db/seed.ts                    # copies product descriptions too
├── policies/
│   ├── standard/{discounts,returns,credit-terms}.md
│   └── saffron/{discounts,returns,credit-terms}.md
├── evals/
│   ├── retrieval.json            # twelve questions
│   ├── baseline.json             # the test embedder's floor for CI
│   └── score.ts                  # found-in-top-three and abstentions, shared
├── scripts/
│   ├── embed.ts                  # npm run embed, embed:live
│   └── eval-retrieval.ts         # npm run eval:retrieval
├── src/retrieval/
│   ├── embed.ts                  # embed(): Workers AI or the test embedder, 1,024 checked
│   ├── test-embedder.ts          # deterministic hashed bag of words
│   ├── split.ts                  # one passage per rule, with its line
│   ├── thresholds.ts             # one per model
│   └── search.ts                 # the fixed queries, through withTenant
├── src/tools/
│   ├── search-sales-policy.ts
│   ├── find-products.ts
│   └── add-policy-document.ts
├── test/
│   ├── retrieval-eval.test.ts
│   ├── search-sales-policy.test.ts, find-products.test.ts, add-policy-document.test.ts
│   ├── embed.test.ts, split.test.ts, test-embedder.test.ts
│   └── tenancy/cross-tenant.test.ts   # extended
└── wrangler.jsonc                # the AI binding and step 08's resources

.github/workflows/step-08-retrieval.yml   # at the fork root
```

**Structure Decision**: as step 07, one Worker in the step folder. Retrieval code sits in
`src/retrieval/`, used by the three tools and by the scripts, so the measured run and the tools
search the same way.

## Design Notes

### A policy search

1. The guard builds the tenant context from the token and D1 (step 07).
2. `search_sales_policy` checks the input, then `embed([question])`: Workers AI, or the test embedder
   when `EMBEDDINGS` is `"test"`. A wrong vector or a Workers AI failure gives the retryable error.
3. `withTenant(ctx, env, "read", …)` opens the company's transaction in the right database, and runs
   the fixed query: nearest three by `<=>`, with similarity at or above the model's threshold.
4. Nothing above the threshold: the abstention.

### Adding a document

1. Role and limits first (members and oversized documents are refused before any embedding).
2. Split, then embed every rule; any failure stops here with nothing written.
3. One `withTenant(…, "write", …)`: delete the document's passages, upsert its row, insert the new
   passages.

### The live setup (each after a yes, asked together as in step 07)

1. The D1 database, the branches, the Hyperdrive configurations and the KV namespace.
2. The migrations on `step-08`, the secret and the deploy.
3. Made-up sign-ups, `db:seed:live`, `db:tenant:saffron:live`, `embed:live` for both companies.
4. The live checks in claude.ai and ChatGPT, then the evidence in NOTES.md.

### Known limits, for NOTES.md

- The company filter is applied after an HNSW scan, so with many companies a search could return
  fewer than three of its own passages; pgvector 0.8's iterative scans address that (R10).
- Product descriptions are the same sentence in every company, so `find_products` differs between
  companies only by their catalogs.
- The test embedder matches words, not meaning, so CI guards against regressions but doesn't measure
  the real model; the real numbers come from `npm run eval:retrieval`.
- Tests run on PostgreSQL 16, Neon on 18.7.
- Step 07's limits carry over.

## Spec Amendments

- **FR-013**: "one named setting" becomes one named setting per model, because the test embedder
  scores on a different scale (research R5).

## Decisions worth an ADR (only with the learner's consent)

📋 Architectural decision detected: retrieval inside the system of record (pgvector in Neon, under
each company's row-level security, with per-model thresholds and a deterministic test embedder in
CI) instead of a separate vector database. Document reasoning and tradeoffs? Run
`/sp.adr retrieval-in-postgres`.

## Complexity Tracking

No constitution gate is violated. The one addition outside the step folder, the CI workflow, is
required by GitHub's layout.
