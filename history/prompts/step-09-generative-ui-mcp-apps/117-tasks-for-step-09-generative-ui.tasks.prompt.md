---
id: 117
title: Tasks for step 09 generative UI
stage: tasks
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-09-generative-ui-mcp-apps
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-09", "mcp-apps", "tasks", "tdd"]
links:
  spec: specs/step-09-generative-ui-mcp-apps/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-09-generative-ui-mcp-apps/tasks.md
tests:
 - none (tasks); every behaviour task starts with its failing test
---

## Prompt

specs/step-09-generative-ui-mcp-apps (step 09 on main, no feature branch; same layout as step 08's tasks.md)

(Run by Claude as part of the learner's "haaaa karoo jaldiee karoooo orr phirr step o nine shuruu
karnaa karo jaldieee".)

## Response snapshot

Wrote 52 tasks in eleven phases, without check-prerequisites.ps1: setup (copy step 08, pinned
packages, the baseline run of every step 08 test), foundations (the installed SDK's types, the shared
order rules, the screen build with its 500 KB budget and generated module, the npm scripts, the
second Vitest config, the three ui:// resources), then the orders table as the MVP, the chart, the
form with open_order_form, the cross-tenant suite over all three screens, the descriptions, the text
behind the screens, the fit checks, the live setup and checks in both clients, and the polish
(CI, NOTES.md, two review rounds, the hand-off). Each behaviour task names its test file first, and
a table maps every requirement to its tasks.

## Outcome

- Impact: step 09 is ready to implement.
- Tests: none yet.
- Files: tasks.md.
- Next prompts: /sp.implement, starting with the setup phase.
- Reflection: the tenant-isolation story comes after the three screens, because its tests cover the
  calls all three make.

## Evaluation notes (flywheel)

- Failure modes observed: two task references pointed at the wrong place (a test file name and a task
  number); fixed after checking step 08's test folder.
- Graders run and results (PASS/FAIL): format check PASS (52 tasks, each with an ID and a path).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
