# Tasks: Step 19, Generative UI: An Intent-Driven Sales Dashboard

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

## Phase 1: US1, a new step with its own resources

- [x] T001 Copy step 18 into `step-19-generative-ui-dashboard/` (no README, NOTES, screenshots,
  node_modules, .cloudflare, dist, .env files, live-accounts files or .dev.vars); commit the plain copy.
- [x] T002 Rename to `learn-mcp-step-19`, compatibility date 2026-12-14, production only
  (`environments.ts`, `cloudflare.config.ts`, npm scripts, scripts, tests, RELEASE.md, TEST-PLAN.md).
- [x] T003 Packages, typecheck, build tests and a first batch of tests.
- [x] T004 Neon `step-19` (from `step-18`) and `step-19-dev` (from `step-19`); `.env` files written
  without printing; migrations.
- [ ] T005 Account 3: D1 (migrations applied) and KV; IDs into `environments.ts`; the learner runs
  `db:connector:production` and `secrets:production`; first deploy; made-up people; `/mcp` answers;
  `isolation:production` passes.

## Phase 2: US2, the dashboard design

- [x] T006 `DASHBOARD.md`: ten intents mapped to tools, skills, screens and parts.

## Phase 3: US3, the widget library

- [x] T007 `widgets/lib/`: Panel, KpiCard, DataTable, BarChart, FormField, ReportSummary, one
  stylesheet; the four screens rebuilt on it; widget tests pass.
- [x] T008 The `dashboard` screen composing the library, with its view helpers and tests.

## Phase 4: US4, intents wired to the UI

- [x] T009 `src/dashboard/periods.ts` and `forecast.ts`, with tests.
- [x] T010 `show_sales_dashboard` (parts from Neon, the draft, the latest import and report run),
  registered and linked to the screen; cross-tenant and validation tests.
- [x] T011 `monthly-sales-review` skill and tool descriptions; version 1.1.0 and CHANGELOG.

## Phase 5: US5, evaluation

- [ ] T012 `evals/dashboard-intents.json` (20 prompts) and `scripts/evals.ts -- --set dashboard`
  (dry run without credits); TEST-PLAN.md section 6.
- [ ] T013 Deploy 1.1.0; run the 20 prompts in claude.ai and ChatGPT; record the results;
  `claude.png` and `chatgpt.png` with two intents and two widgets each.

## Phase 6: US6 and wrap-up

- [x] T014 `.github/workflows/step-19-tests.yml`, committed on its own.
- [ ] T015 NOTES.md (URL first, the retrospective, Reflection last), scans, commit, tag
  `step-19-done`, push.
