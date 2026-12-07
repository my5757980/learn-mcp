# Tasks: Step 08 Search by Meaning with pgvector

**Input**: Design documents from `specs/step-08-semantic-search-pgvector/` (plan.md, spec.md,
research.md, data-model.md, contracts/, quickstart.md)
**Tests**: requested (the learner's rule: tests first in each story, one test file at a time, never
two test runs at once). Each new test must fail before its code is written.
**Paths**: relative to `learn-mcp/step-08-semantic-search-pgvector/` unless they start with `specs/`,
`.github/` or `E:\`.
**Approvals**: the learner said yes on 2026-12-07 ("Haan, sab karo") to the Neon branches `step-08`
and `step-08-dev` and to installing conda-forge's PostgreSQL 16 with pgvector. The Cloudflare
resources, the secret, the live migrations and the deploy wait for one more yes (T049). The
Workers AI token is made by the learner (T037).

Format: `- [ ] T### [P] [US#] Description with path`. `[P]`: a different file with no unfinished
dependency, but test runs are never parallel.

## Phase 1: Setup

- [X] T001 Check read-only that the fork has the bootcamp's latest main and that step 07 is
  committed and tagged (`git ls-remote` upstream, `git status`).
- [X] T002 Copy step 07 into `step-08-semantic-search-pgvector/` following AGENTS.md "Copying a
  step": source and config only (not README.md, NOTES.md, TENANCY.md, the screenshots,
  `node_modules/`, `.wrangler/`, `.dev.vars`, `.env*`); rename every `step-07` to `step-08`
  (Worker name, `package.json`, server name, `BETTER_AUTH_URL`, the KV and Hyperdrive names, the
  test cluster folder `learn-mcp-step-08-pg`); set `compatibility_date` to 2026-12-07; set the test
  port default to 54332 in `test/global-setup.ts`; leave the resource IDs in `wrangler.jsonc` as
  placeholders until T050.
- [X] T003 Run `npm install` in the step folder.
- [X] T004 Install `micromamba` into `E:\New folder\FDE-HACKATHONE\tools\` and create
  `E:\New folder\FDE-HACKATHONE\tools\pg16-pgvector` with conda-forge's `postgresql=16 pgvector`;
  check `postgres.exe --version` (16) and `Library\share\extension\vector.control` (quickstart 1).
- [X] T005 Write a git-ignored `.env.test` with `PG_BIN`, make `test/global-setup.ts` load it when
  present, and after the server starts check `pg_available_extensions` for `vector`, stopping with
  "This PostgreSQL has no pgvector. See quickstart.md, section 1." otherwise. Check `.env.test` is
  ignored by git.
- [X] T006 Create the Neon branches `step-08` (from `step-07`) and `step-08-dev` (from `step-07-dev`)
  with neonctl (the learner's yes), and write their owner connection strings to the git-ignored
  `.env.live` and `.env` without printing them, as step 07's `scripts/owner-url.ts` does. Confirm
  `tenant_saffron` exists on both.
- [X] T007 Write a new `BETTER_AUTH_SECRET` to `.dev.vars`, and run `npm run db:connector` for
  `step-08-dev` so `.env` has the local Hyperdrive connection strings.
- [X] T008 Run `npm run typecheck`, then every test file one at a time on PostgreSQL 16: all of
  step 07's 688 tests must pass before anything new is added. Record any difference from 18.

## Phase 2: Foundational (blocks every story)

- [X] T009 [P] Write `test/split.test.ts` (fails first): numbered rules become passages with the
  line of their first line; indented lines continue a rule; blank lines and the `# Title` line are
  skipped; no rule, more than 50 rules, more than 20,000 characters or a rule over 1,000 characters
  are refused with the contract's messages.
- [X] T010 [P] Write `test/test-embedder.test.ts` (fails first): the same text gives the same vector;
  every vector has 1,024 finite numbers and length 1; a question shares more similarity with a rule
  using its words than with an unrelated rule.
- [X] T011 [P] Write `test/embed.test.ts` (fails first): in test mode `embed()` returns one 1,024
  vector per text; with a fake `AI` binding, a wrong length, a wrong count or a thrown error gives
  `EmbeddingError`; more than 16 texts are sent in batches.
- [X] T012 Write `src/retrieval/split.ts`, `src/retrieval/test-embedder.ts`, `src/retrieval/embed.ts`
  and `src/retrieval/thresholds.ts` until T009 to T011 pass.
- [X] T013 Extend `test/migrations.test.ts`, `test/connector-role.test.ts`,
  `test/row-level-security.test.ts` and `test/data-matrix.test.ts` (fail first): migrations 0013 is
  applied in both test databases; the `vector` extension; the two tables with their keys, checks,
  cascade and comments; the two product columns with a sentence for every sample product; forced
  rules with `company_rows`; `stockroom_app`'s rights exactly as data-model.md.
- [X] T014 Write `db/migrations/0013_policies_and_product_descriptions.sql` until T013 passes, and
  make `db/seed.ts` copy `description` (with a case in `test/seed.test.ts`).
- [X] T015 Add the `AI` binding to `wrangler.jsonc`, the `EMBEDDINGS: "test"` binding and the
  pool's `remoteBindings: false` to `vitest.config.ts`, and run `npm run typecheck` so
  `worker-configuration.d.ts` has the binding.
- [X] T016 [P] Write the policies in `policies/standard/` and `policies/saffron/`:
  `discounts.md`, `returns.md`, `credit-terms.md`, five to eight numbered rules each, a new
  customer's discount capped at 10% (standard) and 5% (Saffron), and other rules that differ.
- [X] T017 Write `test/policy-store.test.ts` (fails first), then `src/retrieval/store.ts`:
  `replaceDocument(db, documentId, title, passages)` deletes the document's passages, upserts its row
  and inserts the passages in the caller's transaction, and `loadPolicySet(...)` for the scripts and
  the tests.
- [X] T018 Write `src/retrieval/search.ts`: the fixed policy and product queries through
  `withTenant` (read), with the threshold in the query, and add both to `test/query-check.test.ts`.
- [X] T019 Write `scripts/embed.ts` and the `embed` and `embed:live` scripts in `package.json` as
  contracts/scripts-and-ci.md: the Workers AI REST call with `WORKERS_AI_API_TOKEN`, the account from
  `WORKERS_AI_ACCOUNT_ID` or Wrangler's cache, `--embedder test`, and nothing secret printed.
- [X] T020 Apply 0013 to `step-08-dev` with `npm run db:migrate:all` (both databases), and record the
  result.

**Checkpoint**: the tables, the embedder, the splitter, the store and the queries are ready.

## Phase 3: User Story 1 - A policy question gets the rule, with its source (P1) 🎯 MVP

**Independent test**: with the test embedder, a member asks a paraphrased question and gets the
expected rule with its document and line.

- [X] T021 [US1] Write `test/search-sales-policy.test.ts` (fails first): a member of the standard
  company asking about a new customer's discount gets the discount rule among at most three passages,
  nearest first, each with document, title, line, text and similarity; the text summary names the
  document and line and wraps the text as data; the description tells the model to cite and that the
  text is data; an unknown field, an empty or a 501-character question is refused.
- [X] T022 [US1] Write `src/tools/search-sales-policy.ts` as contracts/mcp-tools.md, register it in
  `src/server.ts`, and pass T021.
- [X] T023 [US1] Add the tool to `test/contract.test.ts` and `test/strict-inputs.test.ts`, and check
  `describe_schema` lists the new tables with their comments (`test/describe-schema.test.ts`).

## Phase 4: User Story 2 - The search abstains (P1)

**Independent test**: an off-topic question and a near-miss question both abstain.

- [X] T024 [US2] Extend `test/search-sales-policy.test.ts` (fails first): an off-topic question
  gives `passages: []`, `abstained: true` and the contract's message; a company with no policies
  abstains without an error; a passage just below the threshold is not returned; a Workers AI
  failure gives the retryable error and writes a log line that starts with the company.
- [X] T025 [US2] Implement the abstention and the error paths in `src/tools/search-sales-policy.ts`
  until T024 passes.

## Phase 5: User Story 6 - Passages stay inside their company, in both tiers (P1)

**Independent test**: the cross-tenant suite with policies loaded for a shared-tier and a
dedicated-tier company.

- [X] T026 [US6] Extend `test/tenancy/cross-tenant.test.ts` and `test/helpers/tenancy.ts` (fail
  first if the helpers are missing): load both policy sets with the test embedder; for each
  direction, a question that matches the other company's distinctive rule never returns it from
  `search_sales_policy`, and the other company's product never comes from `find_products` (added in
  US4); `add_policy_document` (added in US5) never writes the other company's rows; Saffron's
  passages are only in `stockroom_test_saffron`.
- [X] T027 [US6] Fix anything T026 finds, and run the suite file alone.

## Phase 6: User Story 3 - Retrieval is measured, and CI fails when it gets worse (P2)

**Independent test**: the question set with the test embedder, and a planted regression that fails.

- [X] T028 [P] [US3] Write `evals/retrieval.json` (twelve questions, six per company, five answerable
  with document and line, one off-topic) and `evals/score.ts`, with `test/score.test.ts` first.
- [X] T029 [US3] Write `test/retrieval-eval.test.ts` (fails first, with no baseline): load both sets
  with the test embedder, ask each question through `search_sales_policy` as a member of its company,
  score it, and compare with `evals/baseline.json`.
- [X] T030 [US3] Write `scripts/eval-retrieval.ts` and the `eval:retrieval` script: against
  `step-08-dev` as `stockroom_app` with the company set per transaction, the real model or
  `--embedder test`, printing per company and in all.
- [X] T031 [US3] After T037, load the real vectors on `step-08-dev` with `npm run embed` for the
  standard company and Saffron, run
  `npm run eval:retrieval`, tune `src/retrieval/thresholds.ts` until SC-001 and SC-002 hold, and keep
  each run's numbers.
- [X] T032 [US3] Set `evals/baseline.json` from the test embedder's run, and make T029 pass.
- [X] T033 [US3] Write `.github/workflows/step-08-retrieval.yml` as contracts/scripts-and-ci.md.
- [X] T034 [US3] Plant a regression locally (for example a threshold of 0.99 for the test embedder)
  and show `test/retrieval-eval.test.ts` fails, then undo it (SC-005); record both runs.
- [X] T035 [US3] Compare search by words with search by meaning for three product-code questions in
  `scripts/eval-retrieval.ts --codes`, and decide whether `find_products` merges both (R9).

## Phase 7: User Story 4 - Products found by meaning (P2)

**Independent test**: "something for keeping vaccines cold" finds the cold-storage product, for the
member's company only.

- [X] T036 [US4] Write `test/find-products.test.ts` (fails first): the cold-storage need returns the
  expected product first with code, name, description and similarity; an unrelated need returns
  `matches: []` and the message; another company's products never come back; strict input.
- [X] T037 [US4] The learner creates a Workers AI API token in the Cloudflare dashboard and adds
  `WORKERS_AI_API_TOKEN` to `.env` and `.env.live` (quickstart 4.1). Claude gives the clicks and never
  sees the token.
- [X] T038 [US4] Write `src/tools/find-products.ts` (with search by words only if T035 shows it
  helps), make the test setup embed the fixture products with the test embedder, register the tool,
  and pass T036 and the US4 part of T026.

## Phase 8: User Story 5 - Admins add or replace a policy document (P3)

**Independent test**: an admin adds a document and a member is refused.

- [X] T039 [US5] Write `test/add-policy-document.test.ts` (fails first): an admin adds a document and
  can search it; adding it again replaces it with no mix and the old passages gone; a member is
  refused before any embedding (a counting fake `AI` binding sees 0 calls); no rules, 51 rules,
  20,001 characters and a 1,001-character rule are refused; an embedding failure leaves the previous
  version unchanged; the annotations are as the contract.
- [X] T040 [US5] Write `src/tools/add-policy-document.ts`, register it, and pass T039 and the US5 part
  of T026.

## Phase 9: User Story 7 - When an index matters, and what it costs (P3)

**Independent test**: NOTES.md shows the plans and the cost.

- [X] T041 [US7] On `step-08-dev`, record `EXPLAIN (ANALYZE)` of a policy search for one company
  before migration 0014.
- [X] T042 [US7] Write `db/migrations/0014_vector_indexes.sql` with a case in
  `test/migrations.test.ts` (fails first), apply it to `step-08-dev`, and record `EXPLAIN` after it and
  with `enable_seqscan` off for the session.
- [X] T043 [US7] Read the Workers AI pricing page and work out storage and embedding cost per
  thousand passages against the daily free allowance.

## Phase 10: User Story 8 - Live in Claude and ChatGPT (P4)

**Independent test**: the four live prompts in both clients, with screenshots.

- [X] T044 [US8] Run the whole suite one file at a time and the type check; all pass.
- [X] T045 [US8] Write the NOTES.md sections for README prompts 1 to 7 so far: the copy, the plan,
  the tables, the embeddings, search and abstaining, adding documents, the question set and its
  numbers, the index and the cost.
- [X] T046 [US8] Ask the learner once for the live setup: the D1 database `learn-mcp-step-08-auth`
  and its migrations, both Hyperdrive configurations (`npm run db:connector:live`), the KV namespace,
  the secret, `npm run db:migrate:all:live`, the deploy, the made-up sign-ups, `db:seed:live`,
  `db:tenant:saffron:live` and `embed:live` for both companies.
- [X] T047 [US8] After the yes, create and set the resources, put their IDs in `wrangler.jsonc`, and
  deploy `learn-mcp-step-08`; check `/mcp` answers 401 without a token and steps 01 to 07 still answer.
- [X] T048 [US8] Run the live data setup: sign-ups, `db:seed:live`, `db:tenant:saffron:live`,
  `embed:live` for both companies.
- [X] T049 [US8] Check in claude.ai and in ChatGPT, as a user of each company: a discount question in
  the user's own words (each company's own rule, cited), an off-topic question (abstains), a product
  need by meaning; prove each call with `wrangler tail`; save `claude.png` and `chatgpt.png` with a
  cited answer and an abstention, cropped.
- [X] T050 [US8] Time the policy searches from claude.ai on the server (SC-006), and record the
  prompts, results and timings in NOTES.md.

## Phase 11: Polish & Cross-Cutting

- [X] T051 Run the architecture checks and record them: only `src/tenancy/router.ts` reads Hyperdrive;
  only `src/retrieval/embed.ts` calls the `AI` binding; no tool input has a company or person field;
  every cache key comes from `tenantKey`.
- [X] T052 [P] Scan for secrets: the step folder, the step 08 specs, the prompt records and the
  workflow; `.dev.vars`, `.env`, `.env.live` and `.env.test` ignored; the examples hold placeholders
  (add `WORKERS_AI_API_TOKEN=` to `.env.example`).
- [X] T053 Round 1 of the end-of-step review (a second Claude agent, read-only); fix findings tests
  first.
- [X] T054 Round 2: Codex CLI, review only, with the learner's yes; fix findings tests first.
- [X] T055 Run the suite and the type check one last time; if code changed after T047, redeploy with
  the learner's yes and re-check one live call.
- [X] T056 Complete NOTES.md: how to run and test, the known limits, both reviews, the checklist's
  status, a place for the defence video's link (the learner records it), and the Reflection from the
  learner's choices.
- [X] T057 Add "Changed while building" notes to any contract in
  `specs/step-08-semantic-search-pgvector/contracts/` that changed, and mark every task here `[X]`.
- [X] T058 Hand off: check the fork is synced, list the files to commit with no secrets among them,
  ask the learner who commits, tags `step-08-done` and pushes, and remind them of the defence video
  (a milestone) and step 04's open items.

## Dependencies

- Phase 1 → Phase 2 → stories. US1 → US2 (same tool). US6 needs US1, and its later parts need US4
  and US5. US3 needs US1 and US2; T031 needs T037. US4 needs T037 only for real vectors. US7 needs
  T020. US8 needs every other story. Polish last.
- Test runs never overlap: one vitest run at a time, on one shared local cluster.

## Parallel Examples

- T009, T010 and T011 are separate files and can be written together, then run one at a time.
- T016 (the policies) and T028 (the question set) can be written while code tasks run.

## Implementation Strategy

- MVP: Phases 1 and 2, then US1 and US2 (cited answers and abstaining), then US6 (isolation).
- Then US3 (measured, with CI), US4, US5, US7, the live US8, and Polish.

## Requirement Coverage

| Requirement | Tasks |
| --- | --- |
| FR-001 to FR-003: the copy, approvals, step 07 intact | T002 to T008, T044, T046 |
| FR-004 to FR-007: tables, rules, rights, every database | T013, T014, T020, T042 |
| FR-008 to FR-011: embedding, test embedder, policies, `npm run embed` | T010 to T012, T015, T016, T019, T031 |
| FR-012 to FR-014: search, abstain, cite | T021 to T025 |
| FR-015: `find_products` | T036, T038 |
| FR-016 to FR-018: `add_policy_document`, strict inputs | T039, T040, T023 |
| FR-019 to FR-022: the question set, CI, words vs meaning | T028 to T035 |
| FR-023, FR-024: isolation, cache keys | T026, T027, T051 |
| FR-025: index and cost | T041 to T043 |
| FR-026 to FR-030: live, screenshots, NOTES, secrets, defence | T045 to T050, T052, T056, T058 |
| SC-001, SC-002 | T031 |
| SC-003 | T026 |
| SC-005 | T034 |
| SC-006 | T050 |
| SC-008 | T047 |
| SC-010 | T052 |
