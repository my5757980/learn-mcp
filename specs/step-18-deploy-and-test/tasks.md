# Tasks: Step 18, Deploying and Testing

**Input**: [spec.md](./spec.md), [plan.md](./plan.md)

## Phase 1: Copy and convert

- [ ] T001 Copy step 17 into `step-18-deploy-and-test/` (no README, NOTES, screenshots, evals'
  manual pass, node_modules, .wrangler, .cloudflare, dist, .dev.vars or .env files), rename
  `learn-mcp-step-17` to `learn-mcp-step-18`, commit the plain copy.
- [ ] T002 `npm install` (with `cf`), `cf migrate --dry-run`, `cf migrate --bundler vite`, resolve
  every item (Durable Object exports, the Workflow, D1 migrations folder, scripts), add the Vite
  plugin and `vite.config.ts`, remove `wrangler.jsonc` and `wrangler`.
- [ ] T003 Tests read `cloudflare.config.ts` (`config: true`); typecheck and a first batch of tests
  pass.

## Phase 2: US1 and US2, environments and secrets

- [ ] T004 Modes in `cloudflare.config.ts`; queue and Workflow names as text bindings.
- [ ] T005 npm scripts: `deploy:staging`, `deploy:production`, `build:*`, `db:*:staging`,
  `db:*:production`.
- [ ] T006 `scripts/set-secrets.ts` and the cf version of `connector-password.ts --hyperdrive`.
- [ ] T007 Neon branches `step-18-dev`, `step-18-staging`, `step-18`; `.env*` files written
  without printing; migrations on each.
- [ ] T008 Account 3: D1 (migrations applied), KV and queues per environment; the learner runs the
  Hyperdrive and secrets commands; IDs into `cloudflare.config.ts`.
- [ ] T009 Deploy staging and production; made-up people and data in each; `/mcp` answers.

## Phase 3: US3, CI/CD

- [ ] T010 `scripts/live-sign-in.ts` and `scripts/isolation-live.ts`; run against staging.
- [ ] T011 `evals/tool-choice-baseline.json` and the gate in `scripts/evals.ts`.
- [ ] T012 `.github/workflows/step-18-release.yml`; the learner adds the repository secrets and the
  `production` environment; a run on GitHub.

## Phase 4: US4 and US6, releases

- [ ] T013 `RELEASE.md` and `CHANGELOG.md`; version in `serverInfo`.
- [ ] T014 Practice rollback on production, recorded.

## Phase 5: US5, cross-client test plan

- [ ] T015 `TEST-PLAN.md`: every tool and widget, claude.ai, Claude Desktop and ChatGPT.
- [ ] T016 Run it against production in claude.ai and ChatGPT; `claude.png`, `chatgpt.png`.

## Phase 6: Wrap-up

- [ ] T017 NOTES.md (URL first, Reflection last), privacy and invisible-character scans, commit,
  tag `step-18-done`, push.
