# Tasks: Step 18, Deploying and Testing

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

## Phase 1: Copy and convert

- [x] T001 Copy step 17 into `step-18-deploy-and-test/` (no README, NOTES, screenshots, evals'
  manual pass, node_modules, .wrangler, .cloudflare, dist, .dev.vars or .env files), rename
  `learn-mcp-step-17` to `learn-mcp-step-18`, commit the plain copy.
- [x] T002 `npm install` (with `cf`), `cf migrate --dry-run`, `cf migrate --bundler vite`, resolve
  every item (Durable Object exports, the Workflow, D1 migrations folder, scripts), add the Vite
  plugin and `vite.config.ts`, remove `wrangler.jsonc` and `wrangler`.
- [x] T003 Tests read `cloudflare.config.ts` (`config: true`); typecheck and a first batch of tests
  pass.

## Phase 2: US1 and US2, environments and secrets

- [x] T004 Modes in `cloudflare.config.ts`; queue and Workflow names as text bindings.
- [x] T005 npm scripts: `deploy:staging`, `deploy:production`, `build:*`, `db:*:staging`,
  `db:*:production`.
- [x] T006 `scripts/set-secrets.ts` and the cf version of `connector-password.ts --hyperdrive`.
- [x] T007 Neon branches `step-18-dev`, `step-18-staging`, `step-18`; `.env*` files written
  without printing; migrations on each.
- [x] T008 Account 3: D1 (migrations applied), KV and queues per environment; the learner runs the
  Hyperdrive and secrets commands; IDs into `environments.ts`.
- [x] T009 Deploy staging and production; made-up people and data in each; `/mcp` answers.

## Phase 3: US3, CI/CD

- [x] T010 `scripts/live-sign-in.ts` and `scripts/isolation-live.ts`; run against staging.
- [x] T011 `evals/tool-choice-baseline.json` and the gate in `scripts/evals.ts`.
- [ ] T012 `.github/workflows/step-18-release.yml`; the learner adds the repository secrets and the
  `production` environment; a run on GitHub.

## Phase 4: US4 and US6, releases

- [x] T013 `RELEASE.md` and `CHANGELOG.md`; version in `serverInfo`.
- [x] T014 Practice rollback on production, recorded.

## Phase 5: US5, cross-client test plan

- [x] T015 `TEST-PLAN.md`: every tool and widget, claude.ai, Claude Desktop and ChatGPT.
- [x] T016 Run it against production in claude.ai and ChatGPT; `claude.png`, `chatgpt.png`.

## Phase 6: Wrap-up

- [x] T017 NOTES.md (URL first, Reflection last), privacy and invisible-character scans, commit,
  tag `step-18-done`, push.

## Phase 7: US7, verified before every release (added on 2026-12-20)

(L) marks what only the learner does.

- [x] T018 The oracle scripts and their tests from step 17, with the mode; staging's rows are the same.
- [x] T019 The gate in RELEASE.md; REVIEW.md, approved by the learner (L). (21 December.)
- [x] T020 The comparison on staging, after step 17's answers are in; mismatches first to the learner. (No
  mismatch.)
- [x] T021 The browser check in claude.ai on staging as both made-up managers and the staff member; the learner
  signs in (L).
- [x] T022 The review of release 1.0.1 against REVIEW.md; VERIFICATION.md; NOTES.md; scans; CI; push.
