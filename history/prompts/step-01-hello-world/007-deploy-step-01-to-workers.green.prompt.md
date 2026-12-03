---
id: 007
title: Deploy step 01 to Workers
stage: green
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-01-hello-world
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["deploy", "step-01", "cloudflare-workers", "workers-dev-subdomain"]
links:
  spec: specs/step-01-hello-world/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-01-hello-world/NOTES.md
 - specs/step-01-hello-world/tasks.md
 - history/prompts/step-01-hello-world/007-deploy-step-01-to-workers.green.prompt.md
tests:
 - MCP Inspector 2.17.0 CLI against https://learn-mcp-step-01.yaseen-fde.workers.dev/mcp: tools/list --strict (both tools, no problems), greet "Ayesha", get_time "Asia/Karachi", get_time "Mars/Olympus" (clear error); the root path returns 404
---

## Prompt

haaaaaaa

[Request interrupted by user for tool use] kar diaaaa haiii login

! npx wrangler login

yar tum khud hi recommened kar dooooo achaaa saaaa

yar tum khud likh looo naaa

## Response snapshot

Wrangler login:
- The learner had signed in on the Cloudflare website but not in Wrangler.
- Their `! npx wrangler login` arrived as plain text, so it didn't run.
- Ran `npx wrangler login` in the background. The learner clicked Allow, and the sign-in succeeded.

Deploy:
- `npm run deploy` stopped: Wrangler could not register "learn-mcp-step-01" as the account's workers.dev subdomain because the name was unavailable.
- Recommended the subdomain `yaseen-fde`. The learner asked me to register it myself.
- Registered it with Cloudflare's API (PUT /accounts/{id}/workers/subdomain). This is the same call `wrangler deploy` makes, sent from a scratch script that reads Wrangler's OAuth token and never prints it.
- Deployed version ab116838-f684-4bb3-9682-0cef3bedcaf5.
- The new subdomain needed a few minutes for its HTTPS certificate. A background check waited until it was ready.

Checks:
- Ran the Inspector CLI checks against the live `/mcp` URL, and all passed.
- Recorded the URL on the first line of NOTES.md, with the deploy notes and live results.
- Marked T019, T020, T032 and T033 done, and T029 skipped under the one-deploy option.

## Outcome

- ✅ Impact: The server is live at https://learn-mcp-step-01.yaseen-fde.workers.dev/mcp. Every later step deploys to learn-mcp-step-NN.yaseen-fde.workers.dev.
- 🧪 Tests: The live Inspector checks passed.
- 📁 Files: NOTES.md, tasks.md, this PHR. No account ID or token was written to the repo.
- 🔁 Next prompts: The learner signs in to claude.ai and chatgpt.com for the live client checks (T021–T023, T030).
- 🧠 Reflection: A new Cloudflare account has no workers.dev subdomain yet, and Wrangler picks the Worker's name for it. If that name is taken, someone has to choose another one, once.

## Evaluation notes (flywheel)

- Failure modes observed:
  - A `!` command typed in the middle of a message arrives as text, not as a command.
  - The automatic subdomain registration failed because the name was taken.
  - The new subdomain's HTTPS certificate failed for a few minutes.
- Graders run and results (PASS/FAIL): Live Inspector --strict PASS; greet PASS; get_time PASS; unknown-zone error PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): Before the first deploy on a new account, check that the account has a workers.dev subdomain, and propose one before the deploy fails.
