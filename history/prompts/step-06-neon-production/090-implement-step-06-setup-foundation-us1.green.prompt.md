---
id: 090
title: Implement step 06 setup, foundation and US1
stage: green
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-06-neon-production
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-06", "implement", "hyperdrive", "connector-role", "forTenant", "fde-hackathon"]
links:
  spec: specs/step-06-neon-production/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-06-neon-production/ (copied from step 05: 79 tracked files, renamed to step 06)
 - step-06-neon-production/wrangler.jsonc (Worker name, D1 learn-mcp-step-06-auth, HYPERDRIVE placeholder)
 - step-06-neon-production/package.json (name, description, db:connector scripts)
 - step-06-neon-production/.env.example, .dev.vars.example
 - step-06-neon-production/db/tenant.ts (new: setCompany, checkCompanyId)
 - step-06-neon-production/db/connector.ts (new)
 - step-06-neon-production/db/migrations/0007_connector_role.sql (new)
 - step-06-neon-production/db/migrations/0008_retire_reader.sql (new)
 - step-06-neon-production/src/sales/db.ts (forTenant, runInTenantTransaction, TenantDb)
 - step-06-neon-production/src/sales/compare.ts, questions.ts, schema-info.ts (TenantDb)
 - step-06-neon-production/src/tools/describe-schema.ts, answer-business-question.ts, compare-designs.ts (forTenant on HYPERDRIVE)
 - step-06-neon-production/src/tenant.ts, src/server.ts, src/auth/auth.ts (comments, names)
 - step-06-neon-production/scripts/connector-password.ts (new); scripts/reader-password.ts (deleted)
 - step-06-neon-production/scripts/owner-url.ts, migrate.ts, seed.ts (branch names in comments)
 - step-06-neon-production/test/global-setup.ts (stockroom_owner, matrix_writer, port 54330)
 - step-06-neon-production/vitest.config.ts, test/env.d.ts, test/helpers/pg.ts
 - step-06-neon-production/test/sales-db.test.ts (rewritten for forTenant)
 - step-06-neon-production/test/hyperdrive-binding.test.ts, connector-password.test.ts, connector-role.test.ts (new)
 - step-06-neon-production/test/read-only.test.ts (deleted); test/db-errors.test.ts (binding)
 - step-06-neon-production/NOTES.md (new: prompt 1, the foundation, prompt 3)
 - specs/step-06-neon-production/tasks.md (T001 to T033 marked done)
 - specs/step-06-neon-production/plan.md (forTenant's signature, to match tasks.md and README prompt 6)
 - history/prompts/step-06-neon-production/090-implement-step-06-setup-foundation-us1.green.prompt.md
tests:
 - baseline: 243 tests in 23 files passed under the step 06 name
 - after the foundation: 247 tests in 23 files passed
 - after US1: 263 tests in 25 files passed; npm run typecheck clean
 - step-06-dev: db:migrate applied 0007 and 0008, then none; db:connector wrote .env
 - local check: the three step 05 tools answered through the binding (2 of 6 calls hit the 10 s connect limit)
---

## Prompt

/sp.implement haaa shuruuu carooooo

(The learner's yes to "Kaam shuru karun?", after step 06's tasks. During the run the learner also
answered "Haan, bana do (Recommended)" to creating the D1 database learn-mcp-step-06-auth in ENAM.)

## Response snapshot

- **Setup (T001 to T009)**: step 05 copied without its README, notes or screenshots, renamed to
  step 06, the test server moved to port 54330. The D1 database `learn-mcp-step-06-auth` was made
  in ENAM after the learner's yes (3 of 10 D1 databases). `.dev.vars` got a new secret and `.env`
  the `step-06-dev` owner URL, both written without printing. Baseline green.
- **Foundation (T010 to T017)**: the test server runs as `stockroom_owner` (like `neondb_owner`,
  not a superuser) and has `matrix_writer`. `forTenant(ctx, work)` replaced `withReadOnly`, with
  `setCompany` in `db/tenant.ts` as the only `set_config`, and a rollback on every failed call.
- **US1 (T018 to T033)**: migrations `0007` (stockroom_app, NOBYPASSRLS, SELECT on 8 tables,
  INSERT on orders and order_items, 5 s timeout) and `0008` (reader retired). The Worker uses only
  the `HYPERDRIVE` binding, with a placeholder ID until T074. The tests bind it to the local server.
  `npm run db:connector` writes the local string into `.env`. Locally, the three tools answered
  from `step-06-dev`.
- **Found on the way**: Miniflare needs a password in a Hyperdrive string; Node's type stripping
  can't run constructor parameter properties; local calls are slow (each opens a connection to Neon
  over the internet, 3.4 to 8.9 s here), so 2 of 6 hit the 10 s connect limit.

## Outcome

- Impact: the MVP (US1) works locally. Next: US2 (list_orders, get_sales_summary).
- Tests: 263 passed.
- Files: listed above.
- Next prompts: continue /sp.implement with US2; ask again before T074 (Hyperdrive) and the deploy.
- Reflection: running each test file before its code caught the missing password rule in
  Miniflare at once, before any tool depended on the binding.

## Evaluation notes (flywheel)

- Failure modes observed: a Bash command with a stray here-document failed before writing anything;
  a JavaScript string replace with a regex in it silently did nothing, caught by grep.
- Graders run and results (PASS/FAIL): vitest PASS (263); typecheck PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): use Edit, not inline JavaScript, for replacements that
  contain regular expressions.
