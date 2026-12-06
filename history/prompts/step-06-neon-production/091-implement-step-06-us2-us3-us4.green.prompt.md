---
id: 091
title: Implement step 06 US2, US3 and US4
stage: green
date: 2026-12-06
surface: agent
model: claude-opus-5-5
feature: step-06-neon-production
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-06", "implement", "list_orders", "get_sales_summary", "create_order", "row-level-security", "data-matrix", "fde-hackathon"]
links:
  spec: specs/step-06-neon-production/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-06-neon-production/src/sales/periods.ts (dates: DATE_PATTERN, isRealDate, todayUtc)
 - step-06-neon-production/src/sales/page-marker.ts (new: signed page markers, HKDF and HMAC-SHA256)
 - step-06-neon-production/src/sales/orders.ts (new: LIST_ORDERS, listOrders, createOrder and its lookups)
 - step-06-neon-production/src/sales/questions.ts (salesSummary and its queries)
 - step-06-neon-production/src/sales/db.ts (OrderOutcomeUnknownError, only connection errors count as unreachable)
 - step-06-neon-production/src/tools/list-orders.ts, get-sales-summary.ts, create-order.ts (new)
 - step-06-neon-production/src/tools/results.ts (formatMoney); src/server.ts (seven tools)
 - step-06-neon-production/db/migrations/0009_order_creator.sql (new: created_by, created_at, the newest-first index)
 - step-06-neon-production/db/migrations/0010_row_level_security.sql (new: forced rules, one policy per table, no TRUNCATE)
 - step-06-neon-production/db/seed.ts (copies created_by and created_at; works under the rules through temporary tables)
 - step-06-neon-production/test/helpers/orders.ts, test/helpers/company-tables.ts (new)
 - step-06-neon-production/test/page-marker.test.ts, list-orders.test.ts, sales-summary.test.ts, create-order.test.ts (new)
 - step-06-neon-production/test/row-level-security.test.ts, data-matrix.test.ts, query-check.test.ts (new)
 - step-06-neon-production/test/seed.test.ts (the seed runs as matrix_writer), test/db-errors.test.ts (no rows in logs)
 - step-06-neon-production/test/fixtures/sales.ts (B's customer 9; created_at NULL), test/contract.test.ts, test/capabilities.test.ts
 - step-06-neon-production/NOTES.md (README prompts 4, 5 and 6, with the three planted bugs)
 - specs/step-06-neon-production/research.md, data-model.md (the whole 32-byte MAC)
 - specs/step-06-neon-production/contracts/db-scripts.md (the seed checks before copying)
 - specs/step-06-neon-production/tasks.md (T034 to T070 and T073 marked done; a note on T058)
 - history/prompts/step-06-neon-production/091-implement-step-06-us2-us3-us4.green.prompt.md
tests:
 - after US2: 370 tests in 28 files passed (248.2 s); typecheck clean
 - after US3: 396 tests in 29 files passed (470.5 s); typecheck clean
 - US4 tests written first: 49 of 127 failed before 0010; with 0010 and the old seed, 3 of 10 seed tests failed
 - after US4: 499 tests in 32 files passed (337.3 s); typecheck clean
 - planted bug 1 (WITH CHECK true): 4 tests failed (data matrix 2, rules tests 2); undone, SHA-256 matched, 42 of 42 passed
 - planted bug 2 (list_orders outside forTenant): 1 data matrix test failed; undone, SHA-256 matched, 22 of 22 passed
 - planted bug 3 (no org_id filter): the data matrix passed 22 of 22, the query check failed 11; undone, SHA-256 matched, 82 of 82 passed
 - final run, after the bugs were removed: 500 tests in 32 files passed (277.2 s)
 - pre-deploy (T069): npm ci, typecheck clean, 500 tests in 32 files passed (327.2 s), dry run 4019.45 KiB (715.24 KiB gzip)
 - local story (T070): two pages of 5 orders with none twice, the summary by month, order 1203 saved and first
 - step-06-dev: db:migrate applied 0009, then 0010; local checks saved orders 1201 and 1202, each first in list_orders
---

## Prompt

continue

(Sent after the local commands /model, set to Opus 5.5, and /effort, set to max, and again after
each session restart, to carry on with /sp.implement for step 06.)

## Response snapshot

- **US2 (T034 to T044)**: `list_orders` pages newest first by position, with a signed page marker
  bound to the company and the filters, and `get_sales_summary` reuses the business questions'
  queries. SC-001 to SC-003 proven, including 1,100 orders.
- **US3 (T045 to T052)**: `create_order` saves an order and its lines in one transaction, at the
  catalog price, numbered under a per-company lock. Errors say whether retrying is safe. Migration
  `0009` adds who recorded an order and when.
- **US4 (T053 to T067)**: migration `0010` forces row-level security with one policy for every
  account on the eight tables, and takes `TRUNCATE` from the owner. The seed works under the rules
  through temporary tables. The data matrix runs as `stockroom_app` and as `matrix_writer`, and the
  query check runs every tool's work with the rules on and off. Three planted bugs were each caught
  by the check the spec names, then removed, with matching SHA-256.
- **Before the deploy (T068 to T070, T073)**: the security review found nothing to fix (one known
  limit: Wrangler takes the Hyperdrive password as an argument); the clean install, tests and dry run
  passed; the whole story worked locally; Wrangler 4.170.0 still has every Hyperdrive flag the script uses.
- **Found on the way**: a tool that sees nothing leaks nothing, so the data matrix needed a check
  that A sees its own data to catch bug 2; with the rules on, Postgres leaves the key out of a
  duplicate key error; a failed check inside an open transaction made other test files time out.

## Outcome

- Impact: user stories 1 to 4 work locally on `step-06-dev`, with the rules on.
- Tests: 500 passed after US4 and the planted bugs.
- Files: listed above.
- Next prompts: ask before the D1 remote migrations
  and secret, the live branch, Hyperdrive, the deploy and the live seed.
- Reflection: planting the bugs tested the tests. Bug 2 passed the first version of the data
  matrix, which only looked for B's data and never asked whether A still saw its own.

## Evaluation notes (flywheel)

- Failure modes observed: Python's `write_text` on Windows turned a file's line endings into CRLF
  (harmless here, because `core.autocrlf` is true, and the bug's file was restored byte for byte);
  a test's leaked transaction caused lock waits in other files.
- Graders run and results (PASS/FAIL): vitest PASS (500); typecheck PASS; planted bugs caught 3 of 3.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): use newline-preserving reads and writes for every
  scripted edit, not only for the planted bugs.
