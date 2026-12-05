---
id: 078
title: Live checks in Claude and ChatGPT
stage: green
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: /sp.implement (continued)
labels: ["step-05", "live-checks", "claude-ai", "claude-desktop", "chatgpt", "timings", "fde-hackathon"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-05-relational-databases/NOTES.md
 - step-05-relational-databases/claude.png
 - step-05-relational-databases/chatgpt.png
 - specs/step-05-relational-databases/tasks.md
 - history/prompts/step-05-relational-databases/078-live-checks-in-claude-and-chatgpt.green.prompt.md
tests:
 - live sign-up of a made-up account and npm run db:seed:live (T061)
 - claude.ai, the five quickstart prompts (all correct against wrangler tail and the tool results)
 - Claude Desktop, best_customers for 2026-11 (correct, after Allow once twice)
 - ChatGPT, the five prompts (every figure correct, with "9 tables" and made-up example rows)
 - timings from wrangler tail and Neon's compute record (SC-009)
---

## Prompt

Haan, shuru karo (Recommended)

(The learner's answer to: "Server live hai. Ab aakhri live checks: (1) ek test account bana kar
step-05 branch par us ki company mein demo data, (2) claude.ai aur ChatGPT mein test aur
screenshots. Is ke liye browser khulega, aur aap ko us mein apne claude.ai aur ChatGPT accounts
mein khud sign in karna hoga. Shuru karun?")

Later in the same run, asked how to do the Claude Desktop check, the learner answered:

Tum khud kar lo (Recommended)

## Response snapshot

- **T061**: the local-check script, pointed at the live address, signed up
  `live.6ba2a47e@stockroom.test` ("Live Check's company"). The demo data was seeded on `step-05`,
  and the script called the three sales tools.
- **T062, claude.ai**: added the connector (CIMD client), signed in, allowed. In a chat with only
  step 05 on, all five prompts used the right tool, and every answer matched the tool's result,
  including `best_customers` for `2026-11` and the Hamza Siddiqui comparison. The connector
  toggles were restored. `claude.png` shows prompts 1 and 2, cropped.
- **T062, Claude Desktop**: driven by the step 04 script. In Manual mode it asked before
  `describe_schema` and `answer_business_question` (`best_customers`, `2026-11`), and the answer
  was correct. The navigation screenshots showed the account name, so they were deleted.
- **T063, ChatGPT**: the first connect timed out in the test browser (OS-default DNS), so the
  browser used Cloudflare's secure DNS for the check, then went back. Reopening the pending
  sign-in link finished the connection. Every figure was correct, but ChatGPT said "9 tables" and
  added made-up example rows. `chatgpt.png` joins the start of the schema answer and the whole
  prompt 2 answer, with a dashed line where about 5,000 px are left out.
- **T064**: a Worker runs where the request lands. claude.ai and Desktop came through IAD, near
  Neon in US East: 0.9 to 1.6 s. ChatGPT and this computer came through SIN or MCT: 3.1 to 5.5 s.
  After an idle period, Neon's record showed the compute starting with the first call: 5.5 s and
  4.2 s, against 3.1 s awake. D1 runs in APAC and is read on every MCP request, so `tools/list`
  took 788 ms from IAD and 87 ms from SIN. CPU was 0 to 164 ms (median 44), and every request
  ended `ok`.
- The tail was stopped, with its leftover processes, and its log deleted.

## Outcome

- Impact: step 05 is proven in claude.ai, Claude Desktop and ChatGPT. T001 to T064 are done.
  T065 to T069 remain: NOTES, the end-of-step review, the checklist, the Reflection and the
  hand-off.
- Tests: all live checks pass, except SC-009's 3 seconds when awake from Singapore (ChatGPT),
  which is recorded as found.
- Files: NOTES.md (test account, claude.ai, Claude Desktop, ChatGPT, times and CPU), the two
  screenshots and tasks.md.
- Next prompts: the learner's view on the SC-009 finding, then Phase 8.
- Reflection: check each client against the tool's own result. ChatGPT kept the figures but
  invented the details around them.

## Evaluation notes (flywheel)

- Failure modes observed:
  - The test browser's DNS stalled ChatGPT's first connect.
  - A prompt sent before the connection finished got a made-up schema.
  - One table row mixed client and server times. It was caught and fixed.
- Graders run and results (PASS/FAIL): claude.ai PASS, Claude Desktop PASS, ChatGPT PASS (with
  the extra details noted), SC-009 after idle PASS, SC-009 awake PASS from IAD and FAIL from SIN.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): set the test browser's secure DNS to Cloudflare
  before a live check, and restore it after.
