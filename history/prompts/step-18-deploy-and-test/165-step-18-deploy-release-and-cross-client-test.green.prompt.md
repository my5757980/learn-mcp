---
id: 165
title: Step 18 deploy, release and cross-client test
stage: green
date: 2026-12-14
surface: agent
model: claude-opus-5-5
feature: step-18-deploy-and-test
branch: main
user: Muhammad Yaseen
command: continue
labels: ["step-18", "deploy", "cloudflare-cli", "staging", "production", "release", "rollback", "cross-client", "claude-ai", "chatgpt", "tenant-isolation"]
links:
  spec: specs/step-18-deploy-and-test/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-18-deploy-and-test/spec.md, plan.md, tasks.md
 - step-18-deploy-and-test/ (copied from step 17 in 3de543e, then moved to the Cloudflare CLI and Cloudflare's Vite plugin)
 - step-18-deploy-and-test/cloudflare.config.ts, environments.ts, src/bindings.d.ts, src/shared/resource-names.ts (new); src/index.ts, src/events/queue-names.ts, src/imports/queue-names.ts, src/reports/names.ts, src/reports/workflow.ts, src/security/audit.ts, src/security/call-limit.ts, src/state/user-state.ts, src/tenancy/router.ts, src/observability/spans.ts, db/connector.ts
 - step-18-deploy-and-test/scripts/run-cf.ts, set-secrets.ts, d1-migrate.ts, deploy.ts, rollout.ts, live-sign-in.ts, live-version.ts, isolation-live.ts (new); evals.ts (the gate), connector-password.ts, migrate.ts, seed.ts, embed.ts, owner-url.ts, dedicated-tenant.ts, build-skills.ts, workers-ai.ts
 - step-18-deploy-and-test/src/version.ts, src/server.ts (the version in serverInfo), test/build/version.test.ts, test/build/environments.test.ts, test/build/config.ts
 - step-18-deploy-and-test/evals/tool-choice-baseline.json (new)
 - .github/workflows/step-18-release.yml (new)
 - step-18-deploy-and-test/RELEASE.md, CHANGELOG.md, TEST-PLAN.md, NOTES.md (new)
 - step-18-deploy-and-test/claude.png, claude-connector.png, chatgpt.png (new)
 - history/prompts/step-18-deploy-and-test/165-step-18-deploy-release-and-cross-client-test.green.prompt.md
tests:
 - npm run typecheck: passes (after a fix in scripts/live-sign-in.ts: the Workers and Node URL types differ, so https.request gets url.href)
 - vitest test/build (widgets config): 6 files, 69 of 69 pass
 - npm run isolation:staging: all 20 cross-tenant checks pass before v1.0.0 and v1.0.1, and once on production
 - Practice rollback on production: 10% (40 answers, 36 x 1.0.0 and 4 x 1.0.1), 50% (20 answers, 8 and 12), rollback (20 x 1.0.0), roll forward (20 x 1.0.1)
 - Manual pass of TEST-PLAN.md on production: claude.ai 29 of 30, ChatGPT 28 of 30 (baseline 28 of 30); widgets 4 of 5 and safety 4 of 4 in each
 - Privacy, NUL and invisible-character scans before each commit: nothing flagged
---

## Prompt

Verbatim, in order (step 18 began right after step 17 was tagged; the session restarted several
times on this 4 GB computer):

- "to bahiii likin abhiii agayyy ab 18 step shuruu karoo na jaldiee karooo time kaam haiiii"
- Answers to the first questions: "Haan, sync karo (Recommended)"; "Haan, sab karo (Recommended)"
  (Claude creates the live resources, deploys, checks the clients, commits, tags and pushes);
  "Nahi, workers.dev (Recommended)" (no custom domain).
- "nahii wo karoo jo tum ko sahii lagay jo tum recommended karooo likin jo requirement mayy haii kuch alag mat karnaaaa"
- "nahiii to tum karoo jo tum ko sahii lagayyyy likin bas kuch galat mat kardenaaaa"
- "jo tum recommended kartayy ho wo hii karoo jo hackathone kayy rules kayy accoring haiii hooo"
- "tension mat loo agay barhoooo"
- "short mayy batooo"
- "kardiaaa check karooo"
- "contnue"
- A paste of terminal output: ENOENT errors from running a command in the home folder instead of the
  step folder (not reproduced here).
- A paste of the `npm run db:connector:<mode>` output (not reproduced here; it holds no password).
- "hogyaaaaa"
- After a reboot: /model, /effort, then "continue".
- After declining a click on the step 17 connector's page: "manayyy plan proo kar diaaaa haii us ko hii ab kaam continue karoo jaldiee karoooo"
- After two more restarts: "continue", then "continue".
- Reflection answers: "Staging, rollout, rollback"; "Live sign-in script"; "Custom domain".

## Response snapshot

- Synced the fork, copied step 17, and moved the step from Wrangler to the Cloudflare CLI (`cf`) and
  Cloudflare's Vite plugin, with `development`, `test`, `staging` and `production` modes from one
  table in `environments.ts`. Nothing is shared between environments; a test fails if a name or ID
  repeats.
- Gave staging and production their own D1, KV, queues, Workflow, Hyperdrive configurations (query
  caching off), Neon branches, secrets and made-up people, on Cloudflare account 3; the learner ran
  the secret and Hyperdrive commands in their own terminal.
- Added the release pipeline (CI workflow with a person approving production), the live sign-in and
  cross-tenant scripts, the eval gate against a 28 of 30 baseline, the version in `serverInfo`,
  RELEASE.md, CHANGELOG.md and TEST-PLAN.md.
- Deployed staging and production, ran the cross-tenant checks, and rehearsed a gradual rollout of
  1.0.1 with a one-command rollback and roll forward.
- Ran the cross-client test plan on production in claude.ai (Pro) and ChatGPT (Free), reading
  ChatGPT's hidden tool calls from the server's audit log with `cf o11y telemetry query`. Fixed the
  test plan's S14 expectation (imports are visible only to whoever started them).
- Saved claude.png, claude-connector.png and chatgpt.png (cropped), and wrote NOTES.md (URL first,
  results, Reflection last).

## Outcome

- ✅ Impact: Step 18 is live on production with staging in front of it, a rehearsed rollback, and a
  cross-client pass recorded for claude.ai and ChatGPT.
- 🧪 Tests: typecheck, build tests, live cross-tenant checks, rollout and rollback checks, and the
  manual pass (29 and 28 of 30).
- 📁 Files: the step 18 folder, its spec, the CI workflow, screenshots and NOTES.md.
- 🔁 Next prompts: the learner adds the GitHub secrets and the `production` environment (T012), records
  the defence videos (steps 4, 8, 10, 15 and 18) and submits the form; then step 19.
- 🧠 Reflection: ChatGPT and claude.ai differ most in confirmations: elicitation forms in claude.ai, the
  two-call fallback in ChatGPT, whose safety check distrusts the sealed token.

## Evaluation notes (flywheel)

- Failure modes observed: Node's fetch sends `Sec-Fetch-Mode: cors`, so Better Auth answered JSON
  instead of a redirect; workers.dev connections sometimes timed out; memory pressure on a 4 GB
  computer ended sessions; ChatGPT once sent the confirmation token back altered (refused as
  `malformed`, retry passed); both clients skipped `remove_member` for a non-member (M08); the test
  plan's S14 expectation was wrong.
- Graders run and results (PASS/FAIL): manual pass on production, claude.ai 29 of 30 and ChatGPT 28 of
  30, against the automated baseline of 28 of 30; live cross-tenant checks PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): describe the confirmation token in the write tools'
  schemas, so ChatGPT's safety check stops flagging it, and see whether M08 improves when
  `remove_member`'s description says it checks membership itself.
