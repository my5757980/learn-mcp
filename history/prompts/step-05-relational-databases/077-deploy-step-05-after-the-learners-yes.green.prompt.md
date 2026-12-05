---
id: 077
title: Deploy step 05 after the learner's yes
stage: green
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-05", "deploy", "d1", "neon", "secrets", "fde-hackathon"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-05-relational-databases/NOTES.md
 - specs/step-05-relational-databases/tasks.md
 - history/prompts/step-05-relational-databases/077-deploy-step-05-after-the-learners-yes.green.prompt.md
tests:
 - npx wrangler d1 migrations apply learn-mcp-step-05-auth --remote (2 migrations applied)
 - npm run db:migrate:live (6 applied, 0 already applied, 0 errors)
 - npm run deploy (version 612944e5-7f76-4f8a-b5d6-21b8e3affb2e)
 - live /mcp without a token (401 with WWW-Authenticate), steps 01 to 04 still answering
---

## Prompt

Teeno kar do (Recommended)

(The learner's answer to a question that offered three live actions together: "(1) sign-in
database cloud par aur us ka secret, (2) step-05 Neon branch par tables aur reader password,
(3) deploy". It approved T058, T059 and T060.)

## Response snapshot

- **T058**: the two auth migrations applied to the remote D1 database. A new `BETTER_AUTH_SECRET`
  went from `node` straight into `wrangler secret put`, never printed. Wrangler created the Worker
  to hold it.
- **T059**: `neonctl` wrote the `step-05` branch's owner connection string into `.env.live`
  (git-ignored). `npm run db:migrate:live` printed `6 applied, 0 already applied, 0 errors.`, and
  `npm run db:reader:live` set the reader's password and stored its URL as the Worker's
  `DATABASE_URL` secret.
- **T060**: `npm run deploy` uploaded 3,980.09 KiB (706.65 KiB gzip) as version
  `612944e5-7f76-4f8a-b5d6-21b8e3affb2e`.
  - `/mcp` without a token: 401, with `WWW-Authenticate` naming the protected-resource document,
    which names `/api/auth` as the authorization server.
  - Steps 01 to 03 answered a plain request with 400, because it lacked the 2026-07-28
    per-request envelope. With the envelope, they listed their tools. Step 04 answered 401.
  - This computer's DNS gives `workers.dev` addresses that time out, so the checks used DNS over
    HTTPS.
- NOTES.md gained "Deploy and test (README prompt 7)", and T058 to T060 were marked done.

## Outcome

- Impact: step 05 is live at `https://learn-mcp-step-05.yaseen-fde.workers.dev/mcp`, and the
  earlier steps still answer (SC-010).
- Tests: the remote migrations, the live branch migrations and the deploy succeeded; the live
  checks passed.
- Files: NOTES.md and tasks.md. The secrets went only to Cloudflare and `.env.live`.
- Next prompts: the learner's yes for the live checks (T061 to T064).
- Reflection: a 400 from an MCP server can still mean it is alive. Ask it properly before calling
  it down.

## Evaluation notes (flywheel)

- Failure modes observed: the first liveness check sent a request without the per-request
  envelope and got 400.
- Graders run and results (PASS/FAIL): deploy PASS, 401 check PASS, SC-010 PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): keep a ready `tools/list` request with the envelope for
  live checks.
