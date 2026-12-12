# Tasks: Step 16, Security Hardening

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

## Phase 1: Setup

- [X] T001 Copy step 15 into `step-16-security-hardening/` (no README, NOTES, node_modules, .wrangler,
  .dev.vars, .env.live or screenshots), rename `learn-mcp-step-15` to `learn-mcp-step-16` everywhere,
  set `compatibility_date` to 2026-12-06 (the newest the installed workerd runs, as in step 15), `npm ci`.
- [X] T002 Neon branch `step-16` from `step-15` in `learn-mcp-2`; `.env.live` written without printing.
- [X] T003 New Cloudflare account (account 2 is at 10 Hyperdrive configurations): D1, KV, four queues,
  two Hyperdrive configurations, D1 migrations, the secrets `BETTER_AUTH_SECRET` and `CONFIRM_STATE_KEY`.

## Phase 2: Foundations

- [X] T004 `src/security/canonical.ts`: canonical JSON (sorted keys) for binding arguments.
- [X] T005 `src/security/scopes.ts`: the three scopes and the table of every tool's scopes.
- [X] T006 Scopes in Better Auth's list, the 401 challenge and the tests' tokens.
- [X] T007 `db/migrations/0020_audit_log.sql`: append-only, forced row-level security.

## Phase 3: US2, permission per tool

- [X] T008 `src/security/scope-gate.ts` with `requireScopes` and `bearerAuthChallengeResponse`, called
  from `src/index.ts` before the MCP handler.
- [X] T009 Tests: 403 and the challenge for a missing scope, every tool in the table, a write tool needs
  `sales:write`, an admin tool still checks the role.

## Phase 4: US3, confirmations

- [X] T010 `src/security/confirm.ts`: the codec, the form, the two-call token, the refusals.
- [X] T011 Confirmations in `remove_member`, `invite_member`, `update_company_settings`,
  `update_company_playbook`, `add_policy_document`, `clear_draft`, `add_to_draft` and
  `bulk_import_orders`.
- [X] T012 Test helper: earlier tests confirm explicitly through the two-call path.
- [X] T013 Tests: form, typed word, decline, two calls, and refusals for missing, changed, expired,
  other arguments, another person, another company.

## Phase 5: US4, untrusted text

- [X] T014 Results that hold stored text say it is data; check `asData` everywhere outsiders write.
- [X] T015 Test: an injected instruction in an imported customer name causes no write.
- [X] T016 Widget test: HTML in a name renders as text.

## Phase 6: US5, limits, audit, secrets, origin

- [X] T017 Call limit (120 a minute) with Cloudflare's rate limiting binding, through the tool wrapper.
- [X] T018 The wrapper writes the audit row and line for every tool.
- [X] T019 Origin allowlist in front of `/mcp`.
- [X] T020 Tests: call limit, audit rows (no arguments, no email), secrets absent from logs and
  results, origin refused, no user token in outgoing requests.

## Phase 7: Proof and hand-off

- [X] T021 SECURITY.md: assets, attackers, entry points, ranked risks, fix and test for each, tenant
  isolation, stale authority, secret rotation, residual risks.
- [X] T022 The full test run, in memory-sized batches; typecheck.
- [X] T023 Neon migrations on `step-16`, deploy, seed test people, live checks by script.
- [X] T024 claude.ai and ChatGPT checks, screenshots `claude.png` and `chatgpt.png`.
- [X] T025 NOTES.md (live URL first, Reflection last, chosen by the learner); scans; commit, tag
  `step-16-done`, push to the fork (the learner said yes on 2026-12-12).
