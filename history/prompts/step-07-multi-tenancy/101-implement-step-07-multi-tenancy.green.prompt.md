---
id: 101
title: Implement step 07 multi-tenancy
stage: green
date: 2026-12-06
surface: agent
model: claude-opus-5-5
feature: step-07-multi-tenancy
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-07", "implement", "multi-tenancy", "tenant-context", "router", "dedicated-database", "company-settings", "members", "invitations", "cross-tenant-suite", "fde-hackathon"]
links:
  spec: specs/step-07-multi-tenancy/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-07-multi-tenancy/ (copied from step 06; T001 to T076 built in it)
 - step-07-multi-tenancy/db/migrations/0011_tenants.sql
 - step-07-multi-tenancy/db/migrations/0012_company_settings.sql
 - step-07-multi-tenancy/db/runner.ts (applyMigrationsToEvery)
 - step-07-multi-tenancy/db/seed.ts (removeDemoCompany)
 - step-07-multi-tenancy/db/connector.ts (TENANT_TARGETS, both local lines, both Hyperdrive configs)
 - step-07-multi-tenancy/scripts/migrate.ts (--all), scripts/connector-password.ts, scripts/dedicated-tenant.ts, scripts/owner-url.ts
 - step-07-multi-tenancy/src/tenant.ts, src/tenancy/router.ts, src/tenancy/tier.ts, src/tenancy/settings.ts
 - step-07-multi-tenancy/src/tools/get-company-settings.ts, src/tools/update-company-settings.ts
 - step-07-multi-tenancy/src/tenancy/members.ts, src/tools/list-my-companies.ts, src/tools/invite-member.ts, src/tools/remove-member.ts
 - step-07-multi-tenancy/src/auth/invitation-page.ts, src/auth/page-routes.ts, src/auth/pages.ts, src/auth/auth.ts, src/auth/companies.ts, src/index.ts
 - step-07-multi-tenancy/src/tools/answer-business-question.ts, compare-designs.ts, list-orders.ts, get-sales-summary.ts, create-order.ts, results.ts
 - step-07-multi-tenancy/src/sales/questions.ts, compare.ts, orders.ts, schema-info.ts
 - step-07-multi-tenancy/src/server.ts
 - step-07-multi-tenancy/src/auth/page-routes.ts (T076: the inviter must still be an admin), src/tenancy/settings.ts, src/auth/mcp-guard.ts, src/tenant.ts (comments corrected in T076)
 - step-07-multi-tenancy/test/tenancy/cross-tenant.test.ts (new, US5), test/helpers/tool-arguments.ts (new), test/helpers/tenancy.ts (the fixture to load), test/strict-inputs.test.ts, test/invitation-page.test.ts (the demoted inviter)
 - step-07-multi-tenancy/test/ (new: router, tenancy/routing, company-settings, currency, members, invitation-page; extended: migrations, seed, connector-password, list-orders, strict-inputs, contract, capabilities, connector-role, data-matrix, query-check, helpers, global-setup)
 - step-07-multi-tenancy/TENANCY.md
 - step-07-multi-tenancy/NOTES.md (README prompts 1 to 5 and 7, why the optional prompt 6 was skipped, the review before the deploy, and prompt 8: the live setup, the consent fix, claude.ai, ChatGPT, the database evidence and the timings)
 - specs/step-07-multi-tenancy/tasks.md (T001 to T097 marked done)
 - specs/step-07-multi-tenancy/contracts/mcp-tools.md (settings and member texts and wording as built)
 - specs/step-07-multi-tenancy/contracts/pages.md (the sign-out button, accept's own check first, and the inviter still an admin)
 - step-07-multi-tenancy/wrangler.jsonc (both Hyperdrive configuration IDs and the KV namespace ID, T079 and T080)
 - step-07-multi-tenancy/src/auth/pages.ts, test/auth-flow.test.ts (the consent page's words for step 07, found before T084)
 - step-07-multi-tenancy/claude.png, step-07-multi-tenancy/chatgpt.png, claude-saffron.png, chatgpt-saffron.png
 - step-07-multi-tenancy/src/index.ts (consent on every connection; prompt=none answered consent_required), src/auth/page-routes.ts and src/auth/pages.ts (the consent form carries the company; a changed company gets 409), src/auth/mcp-guard.ts (azp label)
 - step-07-multi-tenancy/test/auth-flow.test.ts, test/choose-company.test.ts, test/helpers/oauth-flow.ts (three new tests; the helper sends the company and can send a prompt)
 - step-07-multi-tenancy/TENANCY.md (R24's limit, the consent page's row, the invitation race), specs/step-07-multi-tenancy/contracts/pages.md and mcp-tools.md (Changed while building)
 - history/prompts/step-07-multi-tenancy/101-implement-step-07-multi-tenancy.green.prompt.md
tests:
 - npm run typecheck: clean
 - npm test: 39 files, 618 tests passed (after US3); 41 files, 660 tests passed (after US4); 42 files, 685 tests passed (after US5 and T076, one file at a time in six shards, about 17 minutes)
 - test/tenancy/cross-tenant.test.ts: 24 tests, 12 per direction, passed the first time (every attempt failed)
 - Planted bugs (T074), each with the suite and the three test files of the code it touched, one file at a time: (a) router to HYPERDRIVE, 12 failed (5 in the suite); (b) list_orders input back to z.object, 6 failed (2); (c) settings key without the company, 10 failed (2). Each undone and checked by SHA-256
 - T076 fix, test first: the demoted inviter's invitation, the page answered 200 before the fix, 403 after
 - New tests failed first in each story: US2 6 of 47 on the missing dedicated route; US3 at setup, before any test, on the missing company_settings table; US4 33 tests in 5 files, with members.test.ts unable to load the missing src/tenancy/members
 - step-07-dev: npm run db:migrate:all, both databases at the same 12 migrations
 - step-07-dev, by hand: quickstart section 3 steps 1 and 2 (member refused, threshold 10000 marks order #1200 large, Saffron unaffected)
 - step-07-dev, by hand: quickstart section 3 steps 3 to 5 (Saffron's admin invites; the invitee signs up and accepts on the page, reconnects and picks Saffron; after removal her next call gets 403)
 - test/auth-flow.test.ts, the consent page's words: failed first, then 17 of 17 passed; redeployed under the T077 yes
 - Live, claude.ai (T084): invitations, orders, settings, the other company's order and the two-company person, all correct; 22 tool calls through IAD
 - Live, ChatGPT (T085): the same checks, all correct; 13 tool calls through SIN
 - Live, Hyperdrive metrics (T086): Saffron's 21 calls gave tenant_saffron 87 queries and neondb 4 (the tier lookup); the shared company's 21 gave neondb 90 and tenant_saffron 0; tenant_saffron holds only saffron-retail rows
 - Live, timings from claude.ai (T087): dedicated p95 269 ms (22 of 22 within 1 s), shared p95 626 ms (21 of 22, all sent at once); SC-009 met
 - T089 architecture greps: all four rules hold; T090 secret scan: 242 files, 16 harmless matches; T091 TENANCY.md has FR-041's seven parts
 - New tests, each failing first: consent on every connection ('/callback' instead of '/consent'), two tabs (302 instead of 409), prompt=none (a code instead of consent_required)
 - Full suite one file at a time: 42 files, 687 passed in 1,615 s; after the prompt=none fix, the 10 files that sign in: 172 passed; 688 in all; typecheck clean
 - After the redeploy (version e3e8c3a5): steps 01 to 03 list tools, 04 to 07 answer 401; a live sign-in through the new consent form; list_orders answered
---

## Prompt

/sp.implement haaaaa

(Continued in later turns with "continue", after the model was set to Opus 5.5 at max effort.)

## Response snapshot

- **Done so far: T001 to T076 of 97** (Setup, Foundational, US1 the tenant context, US2 the
  dedicated database, US3 company settings, US4 members and switching, US5 the cross-tenant suite,
  and T076, the review before the deploy).
- **US2, the dedicated database**: a fixed switch in `src/tenancy/router.ts` maps
  `HYPERDRIVE_SAFFRON` to its binding and refuses any other name with a setup error and a
  reference. `npm run db:migrate:all` migrates every tenant database in `TENANT_TARGETS`. The setup
  script makes Saffron Retail Group in D1, writes its tier record, copies the demo sales and removes
  the demo company. On `step-07-dev`, Saffron's admin recorded order #1201, which only Saffron sees.
- **US3, company settings**:
  - `get_company_settings` for every member, and `update_company_settings` for admins only, with the
    shared needs-an-admin wording.
  - `public.company_settings` (migration 0012) in every tenant database, under forced row-level
    security. `stockroom_app` may read, add and change only the settings and audit columns.
  - A 60-second KV copy under `org:<company>:settings`, deleted after every update's transaction.
  - The five money tools label amounts with the company's currency and never convert them.
    `list_orders` marks orders at or above the threshold as large, compared exactly in `BigInt`.
- **US4, members and switching**:
  - `list_my_companies` for every member, and `invite_member` and `remove_member` for admins,
    written through Better Auth's database adapter in the token's company only
    (`src/tenancy/members.ts`).
  - `/accept-invitation`: with no session, sign-in and sign-up forms. With one, Better Auth's
    `getInvitation` decides, and Accept calls `acceptInvitation` on the server. Every refusal gets
    one 403 message that names no company, with a "Use another account" button.
  - Accepting needs the invited email, not a verified one, so the link is the only proof (the
    learner's choice). `TENANCY.md` now has the company's life, this limit and how SSO would work.
- **US5, the cross-tenant suite**: `test/tenancy/cross-tenant.test.ts` tries FR-037's nine
  attempts as `fixture-a` against `saffron-retail` and back, and checks that the server lists no
  resources or prompts. Attempts that would write on a bug act as a copy of the caller.
  `TENANCY.md` has every attempt, its result and its test, and the three planted bugs.
- **T076, the review before the deploy**: a second agent read the diff against step 06 fresh, and
  found AGENTS.md's five rules kept. It found one real gap, fixed test first: a demoted admin's
  invitations kept working, so the page now also checks in D1 that the inviter is still an admin.
  Three comments were corrected.
- **Memory**: a whole-suite run was stopped by the computer for lack of memory. The learner chose the
  lighter way: related files per bug, then one whole run, one file at a time.
- **Decisions recorded in NOTES.md**: the tools add the currency instead of `src/sales`; read tools
  read the settings beside their query, `create_order` first; a dropped COMMIT gets its own settings
  message; the settings text has no company name; `fixture-b` has a settings row for the matrix.
- **US6, live (T077 to T088)**: with the learner's one yes: the Neon branch, both Hyperdrive
  configurations, the KV namespace, the D1 database, the secrets, the deploy, the seed and Saffron's
  tenant. Before the claude.ai check, the consent page still had step 06's words: fixed test first and
  redeployed. claude.ai (Opus, then Haiku with fewer prompts, the learner's choice at 94% of the weekly
  limit) and ChatGPT ran the same checks, all correct. ChatGPT showed two things for the learner: with
  two accounts on one plugin it merges their answers (each token still saw only its own companies),
  and without `prompt=consent` an earlier Allow for the same app and company is remembered, so the
  consent page is skipped (a question against step 04's FR-005). The Hyperdrive metrics and the
  owner's counts put each company's queries in its own database, apart from Saffron's tier lookup in
  the shared `tenants` table. SC-009 met from claude.ai.
- **Paused after T088 (the weekly limit), then the learner said to follow the hackathon's
  requirements**: so the consent page now shows on every connection (FR-005), test first.
- **Polish (T089 to T097)**: the architecture checks, the secret scan and the TENANCY.md check passed.
  Round 1 (a second Claude agent) graded 8, 9 and 9 and found that two tabs in one browser could bind
  the wrong company: the consent form now carries the company, and a changed one gets 409. Round 2
  (Codex, read-only, with the learner's yes) graded 8, 7 and 9 and found that prompt=none could get a
  code without the page: it now gets consent_required. Each fix was test first. With the learner's
  yes the Worker was redeployed and checked live. Two more screenshots show Saffron's people seeing
  only Saffron's orders. The learner chose the three Reflection lines, and will commit, tag
  `step-07-done` and push in GitHub Desktop. The fork has the bootcamp's latest main.

## Outcome

- Impact: step 07 has the tenant context, the router with a dedicated database, per-company
  settings, members with an invitation page, and a cross-tenant suite that three planted bugs failed,
  all tested and checked by hand on `step-07-dev`, and reviewed before the deploy. It is live, and checked in claude.ai and ChatGPT (T077 to T088).
- Tests: 42 files, 688 tests passed; typecheck clean.
- Files: see the list above.
- Next prompts: the learner commits, tags `step-07-done` and pushes in GitHub Desktop; then step 08.
- Reflection: writing the tests first caught the matrix's assumption that `stockroom_app` has no
  UPDATE right anywhere; company_settings needed its own expectation.

## Evaluation notes (flywheel)

- Failure modes observed: shell heredocs halve backslashes, so a regex edit failed to match and
  was redone with the file editor; nothing was half-applied. A full test run was cut off when the
  session ended, and was run again from the start. A whole-suite run with a planted bug was stopped
  by the computer for lack of memory, while a review agent ran beside it; the runs after that went one
  file at a time. Live: closing ChatGPT's install popup early left one install unfinished; the log
  stream lost its connection once and was started again; Haiku read "one call after another" as paging. Polish: a second test run started while a shard
  was running, and both used the local test database, so one file's setup failed; it was run again
  alone. The session restarted twice, and the work went on from the files.
- Graders run and results (PASS/FAIL): typecheck PASS; full suite PASS (685/685); cross-tenant suite PASS (24/24); planted bugs caught 3 of 3; live checks in claude.ai and ChatGPT PASS; SC-009 PASS; round 1 (Claude) 8/9/9; round 2 (Codex) 8/7/9; final suite 688/688 PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
