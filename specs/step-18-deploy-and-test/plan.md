# Implementation Plan: Step 18, Deploying and Testing

**Spec**: [spec.md](./spec.md) · **Created**: 2026-12-13

## Technical context

TypeScript 7, Cloudflare Workers with `cf` 1.0 and Cloudflare's Vite plugin 2.0, MCP SDK v2 through
`createMcpHandler`, Better Auth, Neon through Hyperdrive, D1, KV, Durable Objects, Queues, Workflows,
Vitest with `@cloudflare/vitest-plugin` (`config: true`), GitHub Actions. Cloudflare account 3 (the
one steps 16 and 17 use), Neon project `learn-mcp-2`.

## Key decisions

1. **Convert, then extend.** Copy step 17 as it is, commit the plain copy (so `cf migrate` sees a
   clean worktree), run `cf migrate --dry-run` and `cf migrate --bundler vite`, resolve every item,
   then add the modes. The step builds with the Vite plugin like every converted step.
2. **One `switch (mode)`, one complete config per environment.** A small `environment(mode)` table
   holds what differs (Worker name, resource IDs, names, `BETTER_AUTH_URL`, call-limit namespace);
   the switch builds the full config from it. `development` and `test` share the local entry.
   Unknown modes throw, so a typo can't deploy somewhere unexpected.
3. **Names reach the code through configuration.** Queue names (`ORDER_IMPORTS_QUEUE`,
   `ORDER_IMPORTS_DLQ`, `EVENTS_QUEUE`, `EVENTS_DLQ`) and the Workflow name become text bindings,
   so the queue router compares against the environment's own names.
4. **Resources per environment** (all new, none from step 17):

   | | dev (local) | staging | production |
   | --- | --- | --- | --- |
   | Worker | `cf dev` | `learn-mcp-step-18-staging` | `learn-mcp-step-18` |
   | D1 | local | `learn-mcp-step-18-staging-auth` | `learn-mcp-step-18-auth` |
   | KV | local | `learn-mcp-step-18-staging-cache` | `learn-mcp-step-18-cache` |
   | Queues | local | `learn-mcp-step-18-staging-*` (4) | `learn-mcp-step-18-*` (4) |
   | Workflow | local | `learn-mcp-step-18-staging-sales-report` | `learn-mcp-step-18-sales-report` |
   | Neon branch | `step-18-dev` | `step-18-staging` | `step-18` |
   | Hyperdrive | local strings in `.env` | 2 configs | 2 configs |
   | Secrets | `.dev.vars` | 2, set by the learner | 2, set by the learner |
   | Call limit | `3018` | `2018` | `1018` |

5. **Secrets and Hyperdrive from the learner's terminal.** `scripts/set-secrets.ts <mode>` generates
   each secret and passes it to `cf workers secrets update` without printing it.
   `scripts/connector-password.ts --hyperdrive <mode>` gives the branch's connector role a new
   password and creates the two Hyperdrive configurations (caching off) through `cf hyperdrive
   create --body`, printing only their IDs. The learner runs both; Claude never sees a value.
6. **CI: build once, deploy that build.** `.github/workflows/step-18-release.yml`: `test` on every
   push and pull request; `build` runs `cf build --mode staging` and `--mode production` once each
   (on every run, checked with `cf deploy --prebuilt --dry-run`) and uploads both outputs; on `main`,
   `deploy-staging` applies new D1 migrations and deploys the staging output with `cf deploy --prebuilt
   --mode staging`; `staging-checks` runs the live cross-tenant check and the eval gate against
   staging; `deploy-production` (GitHub environment `production`, a required reviewer) deploys the
   production output. Cloudflare and Anthropic secrets reach only the jobs that use them.
7. **The live cross-tenant check** (`scripts/isolation-live.ts`) drives the real OAuth flow (dynamic
   registration, sign-in, consent, PKCE) for made-up people of two companies and calls tools over
   MCP, checking that each sees only its own company. Credentials come from a git-ignored file
   locally and from CI secrets.
8. **The eval gate** reuses `scripts/evals.ts` with tokens from the same sign-in helper and compares
   the choice-only pass rate with `evals/tool-choice-baseline.json` (28 of 30, the step 17 manual pass).
9. **Releases.** `package.json`'s version is the release number and the server's `serverInfo`
   version (`src/version.ts`, tested against `package.json`); each deploy carries `--tag v<version>`
   and a `--message` (`scripts/deploy.ts`), CHANGELOG.md records it. Gradual rollout uses `cf workers
   versions create` (`deploy:<mode> -- --gradual`) and `cf workers deployments create --strategy
   percentage` (`scripts/rollout.ts`); rollback deploys the previous version at 100 percent, and
   `scripts/live-version.ts` shows which version answers.
10. **Custom domain.** The learner has no domain, so `domains` is left out and production stays on
    workers.dev; RELEASE.md shows where one goes.
11. **Verification before each release** (added on 2026-12-20, US7). The oracle's cases, match rule and
    answers are step 17's, because the rows are the same; only the server it asks is different, so
    `scripts/oracle.ts` takes the mode and uses `live-accounts.<mode>.json`. The browser check is
    Playwright in claude.ai, connected to staging, as the made-up people. `REVIEW.md` is written for any
    release and then used to review the one that is live, 1.0.1. The Worker's code doesn't change, so
    the tag `step-18-done` stays where it is.
12. **The deploy jobs wait for a switch** (added on 2026-12-20, as in step 21). Every push to main ended red,
    because the deploy job stops without the Cloudflare secrets that only the learner can add, and a red run
    that means nothing hides one that does. The deploy jobs now start only when the repository variable
    `STEP_18_DEPLOYS` is `on`. Once it is, a missing secret still fails its job (FR-005).

## Files

- New: `cloudflare.config.ts`, `vite.config.ts`, `environments.ts`, `scripts/set-secrets.ts`,
  `scripts/live-sign-in.ts`, `scripts/isolation-live.ts`, `scripts/deploy.ts`, `scripts/rollout.ts`,
  `scripts/live-version.ts`, `src/version.ts`, `evals/tool-choice-baseline.json`, `TEST-PLAN.md`, `RELEASE.md`, `CHANGELOG.md`,
  `.github/workflows/step-18-release.yml`.
- Changed: `package.json` (scripts, `cf`, the Vite plugin, no `wrangler`), `vitest.config.ts`,
  `tsconfig.json`, the queue and Workflow names, `scripts/connector-password.ts`,
  `scripts/dedicated-tenant.ts`, `scripts/evals.ts`, `src/server.ts` (version), the tests that name
  the step.
- Removed: `wrangler.jsonc`, `worker-configuration.d.ts`.
- Added on 2026-12-20: `VERIFICATION.md`, `REVIEW.md`, `plan.md` (the approved plan beside the code, for the
  review), `verification/`, `scripts/oracle.ts`, `scripts/oracle-cases.ts`, `scripts/oracle-rows.ts` and
  `test/build/oracle-cases.test.ts`.

## Risks

- `cf` and the Vite plugin are days old: check every command with `--help` or `--dry-run` first.
- The machine has 4 GB of RAM: run tests a few files at a time and let CI run the full suite.
- Free-plan limits: count D1, Hyperdrive and Neon branches before creating anything.
