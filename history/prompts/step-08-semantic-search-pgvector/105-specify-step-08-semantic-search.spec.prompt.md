---
id: 105
title: Specify step 08 semantic search
stage: spec
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-08-semantic-search-pgvector
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-08", "specify", "pgvector", "retrieval", "fde-hackathon"]
links:
  spec: specs/step-08-semantic-search-pgvector/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-08-semantic-search-pgvector/spec.md
 - specs/step-08-semantic-search-pgvector/checklists/requirements.md
tests:
 - none
---

## Prompt

chaloo ab time kaam haiii kaaam ziyadaa haii jaldiee karooo step o8 shuruuu karoooo

(/sp.specify then ran with this input:)

Step 08 of the learn-mcp bootcamp: step-08-semantic-search-pgvector (search by meaning with pgvector on Neon: copy step 07 into step-08-semantic-search-pgvector as its own Worker learn-mcp-step-08 with its own resources; a migration that enables the vector extension and adds policy_documents and policy_passages (org_id, document_id, line, content, embedding vector(1024)) with the company in every key, plus a description column on products (one plain sentence per sample product) and a description_embedding vector(1024) column, all under forced row-level security with USING and WITH CHECK policies exactly like step 06, applied to every tenant database (the shared database and the dedicated-tier company's own database) with the step 07 migration script; the Workers AI AI binding and an embed() helper for @cf/baai/bge-m3 that fails loudly unless every vector has 1,024 numbers, with a deterministic test embedder chosen by an environment variable and remote bindings off in the test config so unit tests and CI need no network; short sales policies for two companies (discounts, returns, credit terms, as numbered rules, one company's discount limit lower than the other's) loaded by npm run embed, which runs on the learner's machine with a Workers AI API token kept in a git-ignored file under a name Wrangler doesn't read (WORKERS_AI_API_TOKEN); a read-only search_sales_policy tool that embeds the question and returns up to three of the signed-in company's nearest passages with document, line and similarity, inside the per-transaction company context and never from tool input, or abstained: true with a message telling the model to say the policies don't cover it when nothing is above a threshold; a read-only find_products tool that searches product descriptions by meaning for the company; an admin-only add_policy_document tool that splits a document into one passage per rule, embeds them through the AI binding and replaces the previous version of that document for the company in one transaction, with clear errors for members and too-large documents; evals/retrieval.json with twelve questions, six per company (five answered by the policies, one off-topic), each with the expected document and line or abstain, and npm run eval:retrieval reporting found-in-top-three and correct abstentions with the real model, run in CI with the test embedder so CI fails if either drops; search by words tried beside search by meaning for three product-code questions, with hybrid search added only if the question set shows it helps; EXPLAIN with and without an HNSW index and a storage and Workers AI cost estimate per thousand passages; and a test that one company's search never returns another company's passage, as part of the step 07 cross-tenant suite), as described in learn-mcp/step-08-semantic-search-pgvector/README.md, building on step 07's live multi-tenant server (...) for the client Stockroom. Step 08 is a milestone step with a defence video in the learner's own voice.

## Response snapshot

Read the step 08 README except its Practice questions, and checked the fork was synced (the
bootcamp's main `62e9a64` is in it). Wrote the spec on `main` in
`specs/step-08-semantic-search-pgvector/`, as in step 07, without running create-new-feature.ps1,
which would have made a branch. Eight user stories (cited answers, abstaining, measured retrieval in
CI, products by meaning, admins adding documents, isolation in both tiers, index and cost, live in
both clients), 30 functional requirements, 10 success criteria, no clarification markers. Found one
dependency for the plan: the local test Postgres 18.1 has no pgvector and there is no C++ compiler;
Docker and WSL are installed, and Docker Desktop was not running.

## Outcome

- Impact: the step 08 spec is ready for planning.
- Tests: none
- Files: the spec and its quality checklist.
- Next prompts: decide how the tests get pgvector, then /sp.plan.
- Reflection: the README answered the scope, so no questions were needed; the one real unknown was
  on the learner's computer.

## Evaluation notes (flywheel)

- Failure modes observed: the prompt record's folder didn't exist yet; it was made and the record
  written again.
- Graders run and results (PASS/FAIL): spec quality checklist PASS (one pass)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
