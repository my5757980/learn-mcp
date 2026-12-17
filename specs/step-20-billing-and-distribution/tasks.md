# Tasks: Step 20, Billing and Distribution: Charging for Your Server and Listing It

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

## Phase 1: US1, a new step with its own resources

- [x] T001 Copy step 19 into `step-20-billing-and-distribution/` (no README, NOTES, screenshots,
  node_modules, .cloudflare, dist, .env files, live-accounts files or .dev.vars).
- [x] T002 Rename to `learn-mcp-step-20`, compatibility date 2026-12-15, every ID `NOT_CREATED` until it
  exists; packages, typecheck; commit the copy.
- [x] T003 The architecture rules (R5, R7, R8) and their check, in a commit of their own.

## Phase 2: US2, plans that cover their costs

- [x] T004 Migration 0021 (`plans`, `company_plans`, `checkout_sessions`, `stripe_events`, the narrow
  lookup) and 0022 (`plan_id` on reports and imports, `limit_reached` and `credits` in the audit log).
- [x] T005 `BILLING.md`: the plans, the cost model, the credit table.

## Phase 3: US3, usage counted and limited per company

- [x] T006 `CompanyUsage`, its client and binding; tests: twenty calls at once, a new month, giving back.
- [x] T007 `credits.ts` and the gate in the audit wrapper; every registered tool has a cost; the limit
  message; fail closed; tests.
- [x] T008 The cost confirmation in the report tools and the import's summary; tests.

## Phase 4: US4, paying through Stripe, in test mode

- [x] T009 `stripe.ts` (test keys only), `checkout.ts` (session made, saved, then shown) and the portal.
- [x] T010 The webhook: signature, narrow lookup, one transaction, repeats, older events; BT-2, BT-3, BT-4.
- [x] T011 The plans page: sign in, company, plan and usage, upgrade or manage for admins; BT-1.
- [x] T012 `scripts/stripe-setup.ts` and the list of commands the learner runs.
- [x] T012a The fixes from the review of 1.2.0, released as 1.2.1 (CHANGELOG.md), each with a test.

## Phase 5: US5, plan and upgrade from the chat

- [x] T013 `get_my_plan` and the `plan-usage` screen.
- [x] T014 `upgrade_plan`: URL mode, the sealed state, the signed link, the fallback.
- [x] T015 The run-time plan check in the import consumer and the report Workflow; BT-6.

## Phase 6: US6, ready to be listed

- [x] T016 `UPGRADE_LINKS=off` removes links, plan names, prices and `upgrade_plan`; tests.
- [x] T017 `DISTRIBUTION.md`.

## Phase 7: deploy, prove it and wrap up

- [x] T018 The new Cloudflare account, D1, KV, queues, Neon branches, migrations, Hyperdrive, secrets and
  the first deploy; `/mcp` answers; `isolation:production` passes.
- [x] T019 Stripe test mode: setup script, webhook, a test purchase.
- [x] T020 claude.ai and ChatGPT: reach a limit, upgrade, `get_my_plan`; `claude.png`, `chatgpt.png`.
- [x] T021 `.github/workflows/step-20-tests.yml`, committed on its own.
- [x] T021a What the live tests showed: 1.2.2 (the introduction, the words), 1.2.3 (a finished upgrade says
  so) and 1.2.4 (requests and the sign-in database next to Neon), each checked again in the clients.
- [x] T022 NOTES.md (URL first, Reflection last), scans, commit, tag `step-20-done`, push.
