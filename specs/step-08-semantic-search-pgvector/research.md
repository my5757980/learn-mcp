# Research: Step 08 Search by Meaning with pgvector

Every unknown in the plan's Technical Context is settled here. Facts were checked on 2026-12-07 on
this computer and in the installed packages, as noted.

## R1. A Postgres with pgvector for the local tests

- **Decision**: conda-forge's PostgreSQL 16 with pgvector 0.8.x, installed with `micromamba` (one
  executable from the mamba project's GitHub releases) into `E:\New folder\FDE-HACKATHONE\tools\pg16-pgvector`,
  outside the repo. The test setup already looks for `PG_BIN` first; step 08's copy reads it from a
  git-ignored `.env.test`, uses its own cluster folder (`learn-mcp-step-08-pg` in the temp folder)
  and its own default port (54332, since step 07's PostgreSQL 18 test server may still hold 54331),
  and stops with a clear message when the server has no `vector` extension.
- **Rationale**: the learner's choice. This computer's PostgreSQL 18.1 has no pgvector, there is no
  C++ compiler to build it, and only 0.7 GB of memory is free, which rules out Docker Desktop. The
  conda-forge packages need no admin rights and run as normal Windows processes. On 2026-12-07
  conda-forge had 32 Windows builds of pgvector, all for PostgreSQL 16 (the newest, 0.8.6, for
  libpq 16.15).
- **Alternatives considered**: building pgvector for PostgreSQL 18 (needs Visual Studio's C++ tools
  and admin rights); PostgreSQL and pgvector in WSL Ubuntu (a password and 0.5 to 1 GB of memory);
  Docker Desktop (more than 1.5 GB of memory); running the database tests only in CI (no local
  red-green loop).
- **Versions**: Neon runs PostgreSQL 18.7 (step 06's research), the tests 16, and CI 16. Nothing the
  step uses differs between them: forced row-level security, `set_config(..., true)`, pgvector 0.8's
  `vector(1024)`, `<=>` and HNSW.

## R2. pgvector on Neon

- **Decision**: the new migration runs `CREATE EXTENSION IF NOT EXISTS vector` as the owner, on every
  tenant database, through step 07's migration runner. The `vector` type and its operators live in
  `public`, so `stockroom_app` can use them with no extra grant.
- **Rationale**: Neon supports pgvector, and the owner may create extensions on its databases.
- **Alternatives considered**: a separate vector database (the README rules it out: another copy of
  every company's data and another place to enforce tenancy).

## R3. Embedding with Workers AI

- **Decision**: `@cf/baai/bge-m3` through the Worker's `AI` binding. The input is `{ text: string[] }`
  and the output `{ shape: [n, 1024], data: number[][] }` (the generated `worker-configuration.d.ts`,
  `Ai_Cf_Baai_Bge_M3_Input_Embedding` and `Ai_Cf_Baai_Bge_M3_Output_Embedding`). `embed()` sends up to
  16 texts a call and throws `EmbeddingError` unless it gets one vector per text, each with exactly
  1,024 finite numbers. Similarity is `1 - (a <=> b)`, cosine.
- **Scripts on the learner's machine** call the REST endpoint
  `POST https://api.cloudflare.com/client/v4/accounts/<account>/ai/run/@cf/baai/bge-m3` with
  `WORKERS_AI_API_TOKEN` from the git-ignored `.env` or `.env.live`. The account ID comes from
  `WORKERS_AI_ACCOUNT_ID` there, or else from Wrangler's account cache in the step folder. Neither is
  ever printed.
- **Rationale**: the book's model and the README's instructions. A separate token name keeps Wrangler
  from using it for deploys.
- **Alternatives considered**: Wrangler's own sign-in for the scripts (the README asks for a token
  with only Workers AI rights); a different model (the column is `vector(1024)`, and the question and
  passages must use the same model).
- **Changed while building** (2026-12-07): the scripts also accept Wrangler's own sign-in when
  `WORKERS_AI_API_TOKEN` is not set, the alternative rejected above, because the learner chose it
  (NOTES.md, README prompt 4). The token, when set, still wins. See `contracts/scripts-and-ci.md`,
  "Changed while building".

## R4. The test embedder

- **Decision**: a deterministic hashed bag of words in `src/retrieval/test-embedder.ts`: lower-case,
  split into words, drop a short stop list, add each word and each pair of neighbouring words to one
  of 1,024 buckets with a sign, both from a fixed FNV-1a hash, then scale to length 1. The Worker uses
  it when the binding `EMBEDDINGS` is `"test"`; the test config sets that and `remoteBindings: false`
  (an option of `@cloudflare/vitest-plugin` 1.10.2's pool, checked in its types), so no test calls
  Workers AI. The Node scripts use the same module with `--embedder test`.
- **Rationale**: tests and CI need no network or login, and words shared between a question and a
  rule pull them together, so the question set still means something with it.
- **Alternatives considered**: random vectors (no meaning, so retrieval can't be measured); recorded
  real vectors (stale whenever a policy changes).

## R5. Thresholds

- **Decision**: one named setting per model, in `src/retrieval/thresholds.ts`:
  `POLICY_THRESHOLD` and `PRODUCT_THRESHOLD`, each with a value for `bge-m3` and one for the test
  embedder. They start at 0.55 and 0.5 for `bge-m3`, and are tuned with the question set; the chosen
  values and the reasons go in NOTES.md.
- **Rationale**: the two embedders score on different scales, so one number can't serve both, and
  CI must abstain where the real model would.
- **Spec amendment**: FR-013's "one named setting" becomes one setting per model.

## R6. Splitting a document into rules

- **Decision**: a policy document is plain text: an optional first line `# Title`, then numbered
  rules, each starting with `<n>. `. A rule's following indented lines belong to it. Blank lines
  are skipped. A passage's `line` is the 1-based line of its rule's first line in the document, so a
  citation points at the right line. The same splitter (`src/retrieval/split.ts`) serves
  `npm run embed` and `add_policy_document`.
- **Limits**: at most 50 rules and 20,000 characters a document, 1,000 characters a rule, a document
  ID matching `^[a-z0-9][a-z0-9-]{0,62}$`, a title of at most 120 characters, and a question of at
  most 500 characters. A document with no rule is refused.
- **Alternatives considered**: fixed-size chunks (a citation would point inside a rule); one passage
  per document (too coarse to cite).

## R7. Where passages live

- **Decision**: `policy_documents` and `policy_passages`, with the company first in every key, forced
  row-level security with step 06's policy text, and the rights in data-model.md. Products get
  `description` and `description_embedding`. Migration `0013` holds them and the sample products'
  sentences; `0014` holds the HNSW indexes, so the plan can be shown before and after.
- **Rationale**: FR-004 to FR-007, and step 06's rules for every company table.

## R8. Searching

- **Decision**: one fixed query per tool, through `withTenant` (read mode), with the question's vector
  as a parameter cast to `vector`, ordered by `<=>`, limit 3 for policies and 5 for products. The
  threshold is applied to the similarity in the same query. The company is set by the transaction,
  and the query also filters on `org_id` like every step 06 query, so the rules are a second guard.
- **Rationale**: step 06's `FixedSql` and query check apply unchanged, and the router picks the
  dedicated database for Saffron with no change.

## R9. Search by words

- **Decision**: the experiment compares three product-code questions ("is P-05 in stock?") by
  meaning and by words (`code` match or Postgres full-text search over code, name and description).
  `find_products` merges the two only if the comparison shows it helps; the numbers go in NOTES.md.
- **Rationale**: the README asks for the evidence first; codes are where embeddings usually miss.

## R10. The vector index

- **Decision**: HNSW with `vector_cosine_ops` on both embedding columns, in migration `0014`.
  NOTES.md shows `EXPLAIN` on the dev branch before and after `0014`, and with sequential scans turned
  off for the session, to show the index can be used. At this size Postgres should still choose a
  sequential scan.
- **Known limit**: the company filter is applied after an HNSW scan, so with many companies a search
  could find fewer than three of its own passages; pgvector 0.8's iterative scans address that.

## R11. Continuous integration

- **Decision**: `.github/workflows/step-08-retrieval.yml` in the fork, the only place GitHub reads
  workflows. On a push or pull request that touches `step-08-semantic-search-pgvector/`, an Ubuntu
  runner installs PostgreSQL 16 and `postgresql-16-pgvector` with apt, sets `PG_BIN`, runs `npm ci`,
  the type check and the whole suite with the test embedder, including the question set's test,
  which fails when either number drops below `evals/baseline.json`.
- **Rationale**: FR-021; the same test setup as on the learner's computer; no secret is needed.
- **Alternatives considered**: a Postgres service container (the test setup starts its own cluster
  with `initdb` and `pg_ctl`, so the apt packages fit better).

## R12. Copying step 07, and the live resources

- **Decision**: as AGENTS.md's "Copying a step": the Worker `learn-mcp-step-08`; the D1 database
  `learn-mcp-step-08-auth`; the Neon branches `step-08` from `step-07` and `step-08-dev` from
  `step-07-dev`, each bringing `tenant_saffron` and the data; the Hyperdrive configurations
  `learn-mcp-step-08` and `learn-mcp-step-08-saffron` (caching off); the KV namespace
  `learn-mcp-step-08-cache`; a new `BETTER_AUTH_SECRET`; today's `compatibility_date`; and the `AI`
  binding, which needs no resource.
- **Live data**: the branches bring step 07's sales rows, but the new D1 database has no people or
  companies. So the live setup signs up made-up people again, seeds the new shared company, and runs
  `db:tenant:saffron:live`, which finds Saffron's rows already there. Each step waits for a yes.
- **Free plan**: Neon reaches 9 of 10 branches; Hyperdrive 5 configurations; D1 is checked before
  creating.

## R13. The question set and its runs

- **Decision**: `evals/retrieval.json` holds twelve questions, each `{ id, company: "standard" |
  "saffron", question, expect: { document, line } | "abstain" }`.
  - `npm run eval:retrieval` (Node) runs them against `step-08-dev`, after `npm run embed` loaded the
    real vectors there, as `stockroom_app` with the company set per transaction (the tool's own
    query), embedding the questions with Workers AI. It prints found-in-the-top-three and correct
    abstentions per company and in all, and `--embedder test` runs the same with the test embedder.
  - `test/retrieval-eval.test.ts` loads both policy sets with the test embedder into the test
    database, asks every question through `search_sales_policy` as a member of the right company,
    and fails below `evals/baseline.json`.
- **Rationale**: one scoring module (`evals/score.ts`) for both, so CI and the measured run count the
  same way.

## R14. The policies

- **Decision**: `policies/standard/` for the shared-tier company and `policies/saffron/` for Saffron:
  `discounts.md`, `returns.md` and `credit-terms.md` each, five to eight numbered rules. A new
  customer's discount is capped at 10% for the standard set and 5% for Saffron, and other rules differ
  too, so the same question finds a different rule in each company.
- **Loading**: `npm run embed -- --company <id> --policies <set>` (and `embed:live`) splits, embeds and
  replaces each document for that company in one transaction per document, and embeds the company's
  product descriptions.

## R15. Errors and limits

- **Decision**: a Workers AI failure (busy, over the free allowance, wrong vector) gives the tool a
  clear, retryable error and a log line that starts with the company. `add_policy_document` checks
  the role and the limits before it embeds anything, and writes nothing unless every passage is
  embedded.

## R16. Cost

- **Decision**: NOTES.md estimates storage from the column sizes (a `vector(1024)` is about 4 KB,
  plus the text and the index) and Workers AI cost from its pricing page, read when the step is
  measured, against the daily free allowance.
