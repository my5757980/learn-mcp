---
id: 137
title: Specify step 12 queues
stage: spec
date: 2026-12-09
surface: agent
model: claude-opus-5-5
feature: step-12-queues
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-12", "queues", "bulk-import", "tenant-envelope", "authority-at-run-time", "idempotency"]
links:
  spec: specs/step-12-queues/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-12-queues/spec.md
 - specs/step-12-queues/checklists/requirements.md
 - history/prompts/step-12-queues/137-specify-step-12-queues.spec.prompt.md
tests:
 - Spec quality checklist: all items pass after one fix (FR-019's states defined)
---

## Prompt

Step 12 of the learn-mcp bootcamp (folder step-12-queues, feature name step-12-queues): Background Work with Queues. Copy step 11 (step-11-durable-objects) into step-12-queues following "Copying a step" in AGENTS.md, so it deploys as learn-mcp-step-12 with its own resources (D1 learn-mcp-step-12-auth, KV cache, Neon branch step-12 from step-11, two Hyperdrive configs, queues learn-mcp-step-12-order-imports and learn-mcp-step-12-order-imports-dlq). Stockroom's ask: new customers arrive with years of orders in a CSV file; imports must run in the background, retry what fails and report bad rows while the chat keeps answering. Build: a bulk_import_orders tool that takes CSV text, checks the header and size limits, records a new import in an imports table in Neon for the signed-in user's company, splits rows into batches of 50 and sends them to the queue, each message wrapped in the step 7 tenant envelope (orgId, userId, requestId), then returns the import ID at once. The same Worker consumes the queue in batches: validates rows, reads company and user from the envelope, checks the import belongs to that company, re-checks in the database that the user is still a member with a role that may import orders (stop and mark refused with a reason if not), inserts valid orders through the step 7 tenant router (row-level security), records failed rows with reasons, and uses import ID plus row number so a retried message never duplicates an order; it decides which errors retry and which do not. A dead-letter queue consumer marks its messages' rows failed so an import always finishes. A get_import_status tool returns rows done, rows failed with reasons (summarized when many) and whether the import finished, for the caller's own imports only. Checklist: tenant isolation (envelope on every message, consumer re-checks, no import writes into another company), authority at run time (a test removes the user mid-import and the remaining batches are refused), works in claude.ai and ChatGPT with claude.png and chatgpt.png showing an import started and its status with failed rows, NOTES.md with the live /mcp URL, how bulk_import_orders would change with MCP File Uploads (pre-signed upload to R2 under an org:<orgId>: key), Reflection last, tag step-12-done. Constraints: TypeScript strict, Zod 4 schemas, createMcpHandler stateless, MCP SDK v2, Vitest with @cloudflare/vitest-plugin, cross-tenant suite kept passing, no data kept in Worker memory, the free plan. Learner workflow: Claude never commits or pushes without the learner's yes; secrets only in git-ignored files.

(Claude ran /sp.specify with this description after the learner asked to keep going without waiting
for the Cloudflare account (PHR 136). It was written from step 12's README, read only up to the
Practice questions and from the Submission checklist on.)

## Response snapshot

- Skipped create-new-feature.ps1 (it runs `git checkout -b`); the spec lives in
  `specs/step-12-queues/` on main, as every earlier step's does.
- Read step 11's code for the facts the spec rests on: `create_order`'s rules (real date not after
  today, quantities 1 to 1,000, product code pattern), the step 7 envelope (`envelopeFor`, company,
  person and request, no role), the role re-check in D1 (`lookupRole`), and how admin tools refuse
  members at call time.
- Wrote seven user stories: starting an import (P1), bad rows reported (P1), status (P1), no
  duplicates on redelivery (P1), every import finishing through the dead-letter queue (P2), tenant
  isolation and authority at run time (P1), and live checks (P3). 26 functional requirements, 9
  success criteria, edge cases, assumptions, dependencies and out of scope.
- Defaults taken without questions, listed under Assumptions: one row is one order of one product,
  today's catalog price, admins only (so a demotion can stop an import), status for the starter's
  own imports, 1,000 rows and 100,000 characters, spreadsheet row numbers, three tries, the free
  plan's limits to verify in the plan.
- Validated the spec with the quality checklist: one gap fixed (the states in FR-019 defined).

## Outcome

- ✅ Impact: step 12's spec is ready for /sp.plan.
- 🧪 Tests: the spec quality checklist.
- 📁 Files: spec.md and checklists/requirements.md.
- 🔁 Next prompts: /sp.plan for step 12 (research: Queues on the free plan, the consumer's retry
  rules, testing queue handlers in the Vitest plugin).
- 🧠 Reflection: deciding "admins only" early makes the demotion test meaningful, which AGENTS.md
  asks of steps 12 to 16.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): spec quality checklist PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): check in the plan whether one row per order is enough
  for the live demo, or whether grouping rows is worth the extra rules.
