---
id: 140
title: Implement step 12 phases 1 to 8
stage: green
date: 2026-12-09
surface: agent
model: claude-opus-5-5
feature: step-12-queues
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-12", "queues", "implement", "imports", "dead-letter", "tenant-isolation"]
links:
  spec: specs/step-12-queues/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-12-queues/db/migrations/0016_order_imports.sql
 - step-12-queues/src/imports/queue-names.ts
 - step-12-queues/src/imports/message.ts
 - step-12-queues/src/imports/csv.ts
 - step-12-queues/src/imports/rows.ts
 - step-12-queues/src/imports/store.ts
 - step-12-queues/src/imports/consumer.ts
 - step-12-queues/src/imports/retry.ts
 - step-12-queues/src/tools/bulk-import-orders.ts
 - step-12-queues/src/tools/get-import-status.ts
 - step-12-queues/src/index.ts
 - step-12-queues/src/server.ts
 - step-12-queues/src/tenancy/router.ts
 - step-12-queues/src/sales/schema-info.ts
 - step-12-queues/wrangler.jsonc
 - step-12-queues/worker-configuration.d.ts
 - step-12-queues/test/imports/import-tables.test.ts
 - step-12-queues/test/imports/message.test.ts
 - step-12-queues/test/imports/csv.test.ts
 - step-12-queues/test/imports/rows.test.ts
 - step-12-queues/test/imports/consumer.test.ts
 - step-12-queues/test/imports/authority.test.ts
 - step-12-queues/test/imports/retry.test.ts
 - step-12-queues/test/imports/dead-letter.test.ts
 - step-12-queues/test/build/queue-config.test.ts
 - step-12-queues/test/bulk-import-orders.test.ts
 - step-12-queues/test/get-import-status.test.ts
 - step-12-queues/test/fixtures/imports.ts
 - step-12-queues/test/helpers/imports.ts
 - step-12-queues/test/helpers/tool-arguments.ts
 - step-12-queues/test/helpers/company-tables.ts
 - step-12-queues/test/global-setup.ts
 - step-12-queues/test/capabilities.test.ts
 - step-12-queues/test/contract.test.ts
 - step-12-queues/test/strict-inputs.test.ts
 - step-12-queues/test/write-limit-tools.test.ts
 - step-12-queues/test/connector-role.test.ts
 - step-12-queues/test/describe-schema.test.ts
 - step-12-queues/test/tenancy/cross-tenant.test.ts
 - specs/step-12-queues/tasks.md
 - history/prompts/step-12-queues/140-implement-step-12-phases-1-to-8.green.prompt.md
tests:
 - test/imports/csv.test.ts + rows.test.ts (54 with quoted()), message (35), import-tables (42), queue-config (5, Node)
 - test/imports/consumer.test.ts: 28 (14 a tier), after the User Story 4 and 5 changes
 - test/imports/authority.test.ts: 6; retry.test.ts: 14; dead-letter.test.ts: 10
 - test/bulk-import-orders.test.ts: 21 (with the end-to-end import through the local queue)
 - test/get-import-status.test.ts: 16
 - capabilities, contract, strict-inputs, write-limit-tools: 124 (contract alone 56 after one fix)
 - test/tenancy/cross-tenant.test.ts: 52 (attempts 20 to 23 in both directions)
 - npx tsc --noEmit: passes
 - The full local run, first try in the background: stopped by the system for low memory before its first shard
 - The full local run, on the learner's "chalooo", in the foreground in shards of 5 to 8 files with a memory check before each: 75 Workers files, 1,272 tests, all passing (choose-company's "is asked to choose" timed out at 20 s in its shard under load, and its file passed alone, 6 of 6); Node files 12, 126 tests, all passing; npm run typecheck passes, worker-configuration.d.ts unchanged
---

## Prompt

/sp.implement step-12-queues: build Phases 1 to 8 locally (Setup, Foundational, US1, US6, US2, US3, US4, US5); Phase 9 (live) waits for the learner's yes and the second Cloudflare account

continue

chalooo

## Response snapshot

Built step 12's Phases 1 to 8 locally, test first where the order allowed, one test file at a time
with a memory check before each run:

- User Story 1: `bulk_import_orders` (limit, role, CSV, batch sizes, then the import saved as queued
  and its batches sent in one send; a failed send marks the import failed) and the queue consumer
  (schema, tier, role read from D1, one write transaction per batch, rows written as create_order
  writes orders, every row recorded, the import finished once).
- User Story 6: each batch re-reads the starter's role; a removal or demotion stops the import for
  good; a batch naming another company's or another person's import writes nothing.
- User Story 2: unknown customers and products and the parser's problem rows recorded with reasons;
  `quoted()` cuts a quoted value to 40 characters without control characters.
- User Story 3: `get_import_status` (by ID or the latest; one not-found answer for another person's,
  another company's or an unknown import; the first 10 failures, then the rest counted by reason).
- User Story 4: `retry.ts` (every error but an unknown company may pass; waits 30 s, 2 min, 5 min)
  and per-message retries with `retry({ delaySeconds })`.
- User Story 5: the dead-letter consumer marks a dead batch's unrecorded rows `gave_up` so the
  import finishes; a failed import's batches write nothing (FR-009).

Tasks T007 to T048 are marked done with honest notes, including which tests were written after
their code and so weren't seen failing. Phase 9 (live) waits for the learner's yes and the second
Cloudflare account.

## Outcome

- ✅ Impact: step 12's background imports work locally end to end in both tiers, with tenant isolation and authority at run time tested.
- 🧪 Tests: the full local run passes: 1,272 Workers tests in 75 files (one timeout under load, passing alone), 126 Node tests in 12 files, and the typecheck.
- 📁 Files: 2 tools, 7 import modules, 1 migration, 11 new test files and helpers, 10 edited test files.
- 🔁 Next prompts: the second Cloudflare account ("kar diya"), then Phase 9 (live) with the learner's yes; then Polish T057 to T063.
- 🧠 Reflection: the contract left a few texts open (the queued status, reason labels, a failed import in the dead-letter queue); each choice is written in its task's note so the learner can check it.

## Evaluation notes (flywheel)

- Failure modes observed: the `sql` template refuses interpolation (two status queries written out in full); the contract test's allowed-input list needed the new tool; the router logs its own line for an unknown binding; low free memory (276 to 429 MB) before some runs, so each run waited for a fresh check.
- Graders run and results (PASS/FAIL): the step's own Vitest files, one at a time: PASS; tsc: PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): run the full suite in shards from a script that waits for free memory, so a long run needs no supervision.
