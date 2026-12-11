---
id: 156
title: Step 14 implement
stage: green
date: 2026-12-10
surface: agent
model: claude-opus-5-5
feature: step-14-tasks
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-14", "implement", "mcp-tasks-extension", "workflows", "live-checks", "review-round", "taskstatus-screen"]
links:
  spec: specs/step-14-tasks/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-14-tasks/src/tasks/ (gate.ts, declared.ts, extension.ts, handle.ts, names.ts, view.ts, answer.ts)
 - step-14-tasks/src/index.ts (the gate, and its log line found live)
 - step-14-tasks/src/tools/generate-sales-report.ts
 - step-14-tasks/src/tools/get-report-status.ts
 - step-14-tasks/src/reports/ (workflow.ts, period.ts, params.ts, store.ts with the review round's answer window)
 - step-14-tasks/db/migrations/0018_report_tasks.sql
 - step-14-tasks/widgets/task-status/ (index.html, main.tsx, TaskStatus.tsx, view.ts)
 - step-14-tasks/scripts/widget-bundles.ts, src/widgets/resources.ts, src/widgets/bundles.generated.ts
 - step-14-tasks/wrangler.jsonc (live IDs and BETTER_AUTH_URL; no account ID)
 - step-14-tasks/test/ (tasks/, tenancy/cross-tenant.test.ts attempts 28 to 31, widgets/task-status.test.ts, reports/store.test.ts, and the changed tool tests)
 - step-14-tasks/NOTES.md
 - step-14-tasks/chatgpt.png
 - step-14-tasks/claude.png
 - specs/step-14-tasks/tasks.md, specs/step-14-tasks/plan.md, specs/step-14-tasks/contracts/tasks-extension.md
 - history/prompts/step-14-tasks/156-step-14-implement.green.prompt.md
tests:
 - every changed file, one file per run, while building (task-status 9, budget 6, contract 59, widget-resources 11, generate-sales-report 30, get-report-status 28, gate 20, declared 15)
 - review round: test/reports/store.test.ts, the new answer-window test red in both tiers, then 50 green; confirmation 21, then 23 with the second-round test; task authority 6
 - final run after the fix: 110 files, 1,931 tests, all passing (99 Workers files with 1,814, 11 Node files with 117); npm run typecheck passes
 - live: the scripted check in both companies, and again in Saffron after the fix redeploy; the cross-company checks both ways; ChatGPT; claude.ai
---

## Prompt

/sp.implement haaaaaa

Later messages in the same run, verbatim:

- continue (several times)
- the live setup question's answer: Haan, sab karo (Recommended)
- short mayy batooo
- haaaa (the yes to the Codex review)
- short mayy batoooo
- sab kuch band haii ab continue karooo kaam

## Response snapshot

Step 14 was built test first, story by story (US1 to US8). The live phase (US9) and the polish
followed:

- **Live setup**, on the learner's one yes:
  - a second Neon project, `learn-mcp-2`, because `learn-mcp` held 10 branches in one chain; its
    branch `step-14` has the database `tenant_saffron` and all 18 migrations;
  - on the second Cloudflare account: D1, KV, two queues and two Hyperdrive configurations;
  - then the secret, the deploy (which created the Workflow), and the made-up people and data.
- **The scripted live check** passed in both companies:
  - handles came back in 2 to 4 s, and 12 months completed in about 15 s;
  - 18 months asked first, refused the admin's answer, and completed after the member's yes;
  - a cancelled task's instance ended Terminated 2 s after the cancel;
  - another company's handle got "Task not found." in both directions.
- **The gate's missing log line**: the tail found that the -32021 gate logged nothing. A test was
  written first, the gate now logs the tool's line, and the server was redeployed.
- **The review round** (Codex, review only, with the learner's yes). It made three findings:
  - **Fixed:** an answer sent after `answer_by`, but before `end wait` ran, was still taken. The
    record now needs `answer_by > now()`. Test first, redeployed, and the live check passed again.
  - **Not a defect:** the same step names in each round of the answer wait. Cloudflare tells them
    apart by count, and a new test covers the second round.
  - **Kept on purpose**, as in step 13: any error from the wait counts as the window's end.
- **Clients**: neither claude.ai nor ChatGPT declares Tasks yet (2026-12-10). Both got -32021 and
  used the fallback tools.
  - **claude.ai** (shared admin): started the 2026 report, then approved it, and the TaskStatus
    screen showed it published (`claude.png`).
  - **ChatGPT** (Saffron's member): the same report, waiting for approval (`chatgpt.png`).
- **The final run** after the fix: 110 files and 1,931 tests pass, and so does the type check. Two
  stale test titles (three screens, now four) were corrected, and their files pass again.

## Outcome

- ✅ Impact: step 14 is live at learn-mcp-step-14.yaseen-fde2.workers.dev/mcp. Its live checks pass in both companies and in both clients, and the review round is done. 75 of 77 tasks are done; the Reflection and the commit are the learner's.
- 🧪 Tests: the final run passes (110 files, 1,931 tests) and so does the type check; the fix was test first (red, then green).
- 📁 Files: the step's source, tests and screen; NOTES.md (all but the Reflection); claude.png and chatgpt.png; tasks.md, plan.md and the tasks contract updated.
- 🔁 Next prompts: the learner's Reflection; the commit, the tag step-14-done and the push, if the learner says yes; then step 15 (Events).
- 🧠 Reflection: a live tail shows what unit tests can't: which path a real client takes. Both clients that the matrix lists differently (claude.ai with Tasks, ChatGPT without) took the same fallback path today.

## Evaluation notes (flywheel)

- Failure modes observed:
  - the session ended when free memory fell low, and a background test runner was stopped for the same reason;
  - the deploy's upload timed out on local DNS (fixed with a lookup through 1.1.1.1);
  - Git Bash turned the hand-over's path into a Windows path (fixed with MSYS_NO_PATHCONV=1);
  - the browser's own Stockroom session skipped the sign-in for a second person (cookies for that host cleared);
  - an element screenshot in claude.ai was covered by the composer (a taller window fixed it).
- Graders run and results (PASS/FAIL):
  - the scripted live check PASS in both companies, and again in Saffron after the fix;
  - the cross-company checks PASS both ways;
  - the gate test FAIL then PASS; the answer-window test FAIL then PASS;
  - the final run PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): start each tail before the first client call, so that every client's first request is in the log.
