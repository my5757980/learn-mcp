---
id: 055
title: Start live checks after CPU decision
stage: green
date: 2026-12-04
surface: agent
model: claude-opus-5-5
feature: step-04-auth
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["implement", "step-04", "live-checks", "claude-ai", "cpu-limit", "network", "fde-hackathon"]
links:
  spec: specs/step-04-auth/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-04-auth/tasks.md
 - history/prompts/step-04-auth/055-start-live-checks-after-cpu-decision.green.prompt.md
tests:
 - none run (no code change); live checks started
---

## Prompt

theek haiiiii too agayyy continueee carooooo

(Roman Urdu: "OK then, carry on." This answered the CPU question after the deploy: keep 100,000
PBKDF2 iterations as they are, watch for Error 1102, and continue.)

## Response snapshot

- Recorded the learner's decision under T053 and R10: keep 100,000 iterations, watch the tail for
  `exceededCpu`, and the Workers Paid plan is the fix if Error 1102 appears.
- Started Phase 7 with T054:
  - started a `wrangler tail` and a local helper that passes the test passwords to the browser
  - added the custom connector "Stockroom step 04" in claude.ai, with OAuth and Claude's client ID
    metadata document
  - the browser reached the live sign-in page, with client ID
    `https://claude.ai/oauth/mcp-oauth-client-metadata` and scope `notes offline_access`
- The sign-up of `rep.a@stockroom.test` failed with `ERR_CONNECTION_TIMED_OUT`, and the tail showed
  that the request never arrived.
- Diagnosed it: the addresses this computer's DNS gives for `*.workers.dev` (188.114.96.6 and
  188.114.97.6) time out, while the ones 1.1.1.1 gives answer 200 in 1 to 3 s. cloudflare.com and
  claude.ai still worked.

## Outcome

- ✅ Impact: the CPU decision is on record. The claude.ai connector exists, and its sign-in was
  waiting for the network.
- 🧪 Tests: none. The live checks continue in the next prompt.
- 📁 Files: tasks.md and this record.
- 🔁 Next prompts: "continue", which finishes the live checks once the browser can reach the server.
- 🧠 Reflection: when a live check fails, checking the tail first showed the request never reached
  the Worker. That pointed at the local network, not the server.

## Evaluation notes (flywheel)

- Failure modes observed: a local DNS route problem stopped the browser reaching `*.workers.dev`.
- Graders run and results (PASS/FAIL): connector added PASS; sign-in page PASS; sign-up FAIL
  (network, not the server).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): resolve through Cloudflare's resolver for the test tools
  only, without changing the computer's DNS.
