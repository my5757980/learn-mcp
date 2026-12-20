# Feature Specification: Step 18, Deploying and Testing on claude.ai, Claude Desktop and ChatGPT

**Feature folder**: `step-18-deploy-and-test/` · **Created**: 2026-12-13 · **Status**: Draft
**Input**: the step 18 README (Stockroom's ask, the six prompts and the submission checklist), the
bootcamp's switch to the Cloudflare CLI (`cf` 1.0, AGENTS.md "Copying a step" and
`docs/cloudflare-cli-with-your-agent.md`, synced on 2026-12-13) and the step 17 server.

Stockroom is going live with paying customers. It needs staging and production, safe releases with a
rollback, and proof that everything works in each AI app its customers use.

## Starting point

Step 17's server, copied: the sales tools and widgets, skills, Durable Objects, Queues, a Workflow,
Tasks and Events, scopes, confirmations, the audit log, logs and traces, the eval set and the
architecture check. It is configured in `wrangler.jsonc` and built with Wrangler. The bootcamp now
builds every step with `cf` and Cloudflare's Vite plugin from a typed `cloudflare.config.ts`, so the
copy is converted with `cf migrate` first.

## User stories

### US1, Three environments (P1)
Dev (the learner's computer), staging and production are modes of one `cloudflare.config.ts` (a
switch on the mode). Each has its own Worker, D1 sign-in database, KV namespace, queues, Workflow,
Neon branch, Hyperdrive configurations, secrets and call-limit counter, and the Durable Object, Queues
and Workflow are bound in each. `npm run deploy:staging` and `npm run deploy:production` deploy with
`cf deploy --mode`. A custom domain is declared under `domains` when the learner has one; without
one, production stays on its workers.dev address and NOTES.md says so.

### US2, Secrets and configuration (P1)
Each environment's secrets (`BETTER_AUTH_SECRET`, `CONFIRM_STATE_KEY`) are new random values, set by
the learner in their own terminal, never seen by Claude and never committed. Hyperdrive
configurations, whose requests hold the connector role's password, are also created from the
learner's terminal. Only `.dev.vars.example` and other placeholder files are committed.

### US3, CI/CD that gates every deploy (P1)
Every push that changes the step runs the architecture check, the typecheck and both test suites
(including the cross-tenant suite). A push to `main` that passes builds the staging and production
bundles once, deploys the staging bundle, then runs the staging checks: the live cross-tenant check
and the step 17 eval script against staging, which blocks the release if the pass rate drops below
the recorded baseline. Only after those pass does a person approve the production job, which deploys
the production bundle built from the same commit. A check that can't run (no secret) fails, so the
release stays blocked.

### US4, Versioned releases and rollback (P1)
Every production release has a version (`package.json`, a `--tag` and `--message` on the Worker
version) and a CHANGELOG entry. A release can go out gradually (a share of traffic on the new
version, then all of it) and be rolled back to the previous version in one command. A practice
rollback on production is done and recorded.

### US5, Cross-client test plan (P1)
`TEST-PLAN.md` is a markdown checklist of every tool and widget in claude.ai, Claude Desktop and
ChatGPT. It is run against production in claude.ai and ChatGPT, the results are recorded, and
`claude.png` and `chatgpt.png` show production passing it.

### US6, Release checklist (P1)
`RELEASE.md` covers versioning, the changelog, gradual rollout, rollback and what to watch in the logs
and traces after each release, and it is the list followed for this step's own releases.

### US7, Verified before every release (P1, added on 2026-12-20)
The bootcamp added a release gate to this step after it was tagged: before production, the oracle
comparison and the browser check of step 17 run again on staging, and `VERIFICATION.md` is updated for the
commit being released. `REVIEW.md` holds the rules every release is reviewed against before the learner
approves production, and a blocking finding or a required check that is still open stops the release.

## Functional requirements

- **FR-001** The step is a copy of step 17, converted with `cf migrate`, built with Cloudflare's Vite
  plugin, with no `wrangler.jsonc` and no `wrangler` dependency left.
- **FR-002** `cloudflare.config.ts` returns one complete configuration per mode (`development` and
  `test` locally, `staging`, `production`), with no secret in it.
- **FR-003** No resource is shared between environments or with earlier steps: names carry the step
  and the environment (for example `learn-mcp-step-18-staging-events`), and queue and Workflow names
  reach the code through configuration, not constants.
- **FR-004** Staging and production each have a Neon branch from `step-17` (`step-18-staging`,
  `step-18`), and dev has `step-18-dev`; every migration runs on each.
- **FR-005** The CI workflow follows US3; only the jobs that need them receive secrets, and a missing
  secret fails its job with a clear message instead of skipping the gate.
- **FR-006** The live cross-tenant check signs in made-up people of two companies on staging through
  the real OAuth flow and fails if either sees, changes or confirms anything of the other's.
- **FR-007** The eval gate compares the choice-only pass rate with `evals/tool-choice-baseline.json` and fails
  below it.
- **FR-008** The practice rollback is recorded with the version IDs and what showed it worked.
- **FR-009** NOTES.md starts with the live production `/mcp` URL and ends with the learner's
  Reflection.
- **FR-010** `npm run oracle:staging` compares staging's answers with `verification/oracle.md` as step 17's
  `npm run oracle` does. Staging's made-up companies hold the same seed rows, which
  `npm run oracle:rows:staging` shows, so the learner's answers from step 17 hold here too.
- **FR-011** RELEASE.md has the gate: the oracle comparison and the browser check on staging, then
  `VERIFICATION.md` for the commit being released. A mismatch stops the release.
- **FR-012** `REVIEW.md` covers the plan and its scope, tenant isolation, permissions and secrets, the rules
  in ARCHITECTURE.md, tool schemas, descriptions and annotations, and VERIFICATION.md matching the commit.
  Each finding is blocking, important or minor. The learner approves the rules before they are used.

## Success criteria

- **SC-001** The typecheck, the architecture check and every test pass locally and in CI.
- **SC-002** Staging and production both answer at `/mcp` and work in claude.ai and ChatGPT, each
  with its own made-up people and data.
- **SC-003** The cross-tenant check passes against staging before the production release.
- **SC-004** A rollback returns production to the previous version in one command, and the step
  shows it.
- **SC-005** No secret, password, connection string or account ID is committed.
- **SC-006** Every oracle case matches on staging, in the structured result and on the screen, for the
  commit that production runs, and the review of that release has no open blocking finding.

## Constraints

- No Claude API credits: the eval gate is written and wired, and fails closed without a key; the
  production release for this step follows RELEASE.md's manual path, and NOTES.md says so.
- No custom domain: production runs on workers.dev.
- Free plans: Neon (10 branches per project), Cloudflare (10 D1 databases, 10 Hyperdrive
  configurations).

## Out of scope

- New tools or behaviour.
- Alerting and outside telemetry backends.
