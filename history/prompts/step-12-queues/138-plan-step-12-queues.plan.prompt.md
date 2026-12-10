---
id: 138
title: Plan step 12 queues
stage: plan
date: 2026-12-09
surface: agent
model: claude-opus-5-5
feature: step-12-queues
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-12", "queues", "plan", "idempotency", "authority-at-run-time", "dead-letter-queue"]
links:
  spec: specs/step-12-queues/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-12-queues/plan.md
 - specs/step-12-queues/research.md
 - specs/step-12-queues/data-model.md
 - specs/step-12-queues/contracts/mcp-tools.md
 - specs/step-12-queues/contracts/order-import-queue.md
 - specs/step-12-queues/quickstart.md
 - specs/step-12-queues/spec.md
 - history/prompts/step-12-queues/138-plan-step-12-queues.plan.prompt.md
tests:
 - Constitution check G1 to G7 before Phase 0 and after Phase 1 (all pass)
 - Placeholder and hidden-character scan of specs/step-12-queues (clean)
---

## Prompt

/sp.plan haa

## Response snapshot

- Ran setup-plan.ps1 with SPECIFY_FEATURE=step-12-queues (main branch, no checkout). Skipped
  update-agent-context.ps1, because it rewrites CLAUDE.md, a bootcamp-owned file.
- Checked the Cloudflare docs (2026-12-09) through Context7: Queues on the Free plan (10,000
  operations a day, 24-hour retention, sendBatch at most 100 messages, 128 KB each, 256 KB in all,
  batch size up to 100, default 3 retries, dead-letter queue, per-message retry with a delay, JSON
  the default content type), Workers Free limits (10 ms CPU, 50 subrequests, 1,000 to Cloudflare
  services), and the Vitest plugin's createMessageBatch and getQueueResult.
- Read step 11's code the plan rests on: TenantContext and envelopeFor, create_order's rules (date
  not after today in UTC), the order SQL (LOCK_ORDER_NUMBERS, NEXT_ORDER_NUMBER), withTenant and
  connectionFor, migration 0015's row-level-security pattern, the shared test table lists, and the
  npm scripts.
- Decisions (research R1 to R16): one queue plus a dead-letter queue consumed by the same Worker
  (batch size 5, timeout 5 s, 3 retries, concurrency 1); one JSON message per 50 rows with the
  envelope; a line-based CSV parser (row numbers are line numbers; problem rows for wrong value
  counts, unclosed quotes and values over 100 characters); limits of 100,000 characters, 1,000 rows
  and batches that fit one send; a UUID import ID saved as queued before the one sendBatch; a
  failed send marks the import failed and asks the person to check status, since sendBatch's
  atomicity isn't documented; per batch, the role read from D1 before the write, a sticky stop on
  removal or demotion, the import row locked, recorded rows skipped, orders written in bulk like
  create_order, and the row records keyed by import ID and row number in the same transaction;
  retries only for problems that may pass (30 s, 2 min, 5 min); the dead-letter consumer marks rows
  failed; the finish check under the lock; status for the caller's own imports only; withTenant
  widened to company, tier and request (type only).
- Wrote data-model.md (imports, import_rows, states, reason codes, grants), contracts for the two
  tools and the queue, and quickstart.md.
- Updated the spec to match: "import number" is now "import ID", FR-009 says a failed send asks the
  person to check status, FR-004 and the Limits assumption add the one-send size limit, and the
  Tries assumption says four tries in all.
- Suggested an ADR (order-imports-on-queues); not created.

## Outcome

- ✅ Impact: step 12's plan is ready for /sp.tasks.
- 🧪 Tests: the constitution check; a placeholder and hidden-character scan.
- 📁 Files: plan.md, research.md, data-model.md, two contracts, quickstart.md, spec.md updated.
- 🔁 Next prompts: /sp.tasks for step 12, then /sp.implement; the learner's "kar diya" for the new
  Cloudflare account starts step 11's live setup.
- 🧠 Reflection: locking the import row first makes three things simple at once: no duplicate on a
  redelivery, an exact finish, and no race between two batches of one import.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): constitution check PASS; scan PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): check early in the build that the plugin's local queue
  runs the Worker's queue handler, before writing the end-to-end test.
