---
id: 053
title: Deploy step 04 and measure CPU
stage: green
date: 2026-12-04
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["implement", "step-04", "deploy", "d1-remote-migration", "wrangler-secret", "cpu-limit", "wrangler-tail", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-04-auth/tasks.md
 - history/prompts/step-04-auth/053-deploy-step-04-and-measure-cpu.green.prompt.md
tests:
 - npm ci, npm run typecheck (exit 0), npm test (20 files, 201 of 201 pass)
 - wrangler deploy --dry-run: Total Upload 3762.60 KiB (uncompressed), gzip 663.23 KiB
 - secret scan of tracked and new files: no secret found; .dev.vars ignored
 - wrangler d1 migrations apply --remote: 0001 and 0002 applied
 - wrangler secret put BETTER_AUTH_SECRET: uploaded (value generated and piped, never printed)
 - npm run deploy: deployed to the workers.dev address
 - live /mcp without a token: 401 with the resource_metadata challenge and scope="notes"
 - live discovery: five addresses 200 for three rounds running (after a few minutes of error 1042)
 - steps 01, 02 and 03: tools/list 200 with their tools
 - wrangler tail CPU check: sign-up 90 ms, sign-ins 43 and 55 ms, wrong password 46 ms; requests with no password 9 to 53 ms; all ok
---

## Prompt

haaaaa

(In reply to: "Agla hissa deploy hai, aur ismein teen kaam aapke account par honge: online database
banana, secret daalna aur server live karna. Shuru karun?" That is: "Next is the deploy. It does
three things on your account: create the online database, set the secret and put the server live.
Shall I start?". "haaaaa" means "yes", which approves the remote migration, the secret and the
deploy.)

## Response snapshot

Did Phase 6, T049 to T052, and measured T053:

- **T049**: a clean install, the typecheck and 201/201 tests passed, and the dry-run bundle is
  3.67 MiB uncompressed. Cloudflare's limits page, read through a web-fetch helper, gives 64 MiB
  uncompressed on both plans, with no compressed limit. An earlier reply had said "3 MB", and this
  reply corrects it. The secret scan was clean.
- **T050**: both migrations were applied to the live D1 database.
- **T051**: a new production secret was generated and piped to `wrangler secret put`, never
  printed. Wrangler created the Worker to hold it.
- **T052**: the deploy, then the live checks:
  - `/mcp` answers 401 with the challenge
  - all five discovery addresses answer 200; a few minutes of `error code: 1042` came first, while
    the new workers.dev address spread across Cloudflare
  - steps 01 to 03 still list their tools
  - the live session cookie is `__Secure-`, `HttpOnly`, `Secure` and `SameSite=Lax`
- **T053**: `wrangler tail` ran during a test sign-up and three sign-ins, made with a test account
  whose password stays only in the scratchpad:
  - every auth request used 9 to 90 ms of CPU, against the free plan's 10 ms
  - every request still ended `ok`
  - requests with no password cost as much, so lowering the PBKDF2 iterations can't fix it
  - the decision went to the learner, with a recommendation: keep 100,000 iterations, watch for
    Error 1102 in the live checks, and if it appears, the Workers Paid plan is the real fix
- **Clean-up**: the tail was stopped and its output file deleted, because it held request headers.
  The test account's details stay in the scratchpad.

## Outcome

- ✅ Impact: step 04 is live at its workers.dev address with its own D1 database and secret.
  Earlier steps are unaffected.
- 🧪 Tests: the local suite passed, and every live check passed. The CPU check found every auth
  request over the free plan's 10 ms. None failed so far.
- 📁 Files: tasks.md (52 done, 12 open) and this record. No code changed.
- 🔁 Next prompts: the learner's decision on the CPU finding. Then Phase 7: the live checks in
  claude.ai, Claude Desktop and ChatGPT, with the learner signing in.
- 🧠 Reflection: the plan assumed password hashing was the CPU cost. The live numbers show the
  per-request Better Auth instance is most of it, so the plan's fix, fewer iterations, wouldn't
  help. Measuring requests that hash no password made that clear.

## Evaluation notes (flywheel)

- Failure modes observed:
  - An earlier reply gave a size limit from memory (3 MB). The current docs say 64 MiB
    uncompressed. Fixed by reading the page.
  - The first discovery check hit `error code: 1042` while the new address spread; rechecking
    until three clean rounds settled it.
  - The tail's JSON mode prints no "connected" line, so the readiness wait timed out harmlessly.
- Graders run and results (PASS/FAIL): pre-deploy checks PASS; migrations PASS; secret PASS;
  deploy PASS; live 401 and discovery PASS; steps 01 to 03 PASS; CPU under 10 ms FAIL (measured,
  every request ok).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): before trusting a fix for CPU, measure a request that
  skips the suspected cost, to see how much of the total it really is.
