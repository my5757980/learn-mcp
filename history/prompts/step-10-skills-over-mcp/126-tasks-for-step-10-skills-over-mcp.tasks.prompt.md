---
id: 126
title: Tasks for step 10 skills over MCP
stage: tasks
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-10-skills-over-mcp
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-10", "skills-over-mcp", "tasks"]
links:
  spec: specs/step-10-skills-over-mcp/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-10-skills-over-mcp/tasks.md
tests:
 - Format check: 44 tasks, every one with a checkbox, an ID in sequence and a story label in the story phases
---

## Prompt

specs/step-10-skills-over-mcp (step 10 on main, no feature branch; same approach as step 09's tasks)

(Run by Claude as part of the learner's "haaaa" to start step 10, after /sp.plan.)

## Response snapshot

Skipped `check-prerequisites.ps1`, because it expects a feature branch and work stays on `main`.
Read step 09's tasks.md for the shape, and wrote `specs/step-10-skills-over-mcp/tasks.md` with 44
tasks, failing tests first:

| Phase | Tasks | What |
| --- | --- | --- |
| Setup | T001 to T005 | Copy step 09, install, secrets, step 09's tests green |
| Foundational | T006 to T010 | SDK check, capabilities test, `build:skills`, the skill source |
| US1 | T011, T012 | The shared skill |
| US2 | T013 to T018 | Migration 0015, rendering, the cross-tenant suite for list, get and read |
| US3 | T019 to T021 | The admin tool |
| US4 | T022, T023 | Hostile text stays quoted |
| US5 | T024, T025 | Fingerprints |
| US6 | T026, T027 | Tools versus skills |
| US7 | T028 to T035 | Live, each step after a yes |
| Polish | T036 to T044 | CI, NOTES.md, the two review rounds, the Reflection, the defence reminder, hand-off |

The file also has dependencies, parallel examples, the strategy (the MVP is the shared skill) and a
table of FR-001 to FR-023 against tasks.

## Outcome

- ✅ Impact: step 10 is ready for /sp.implement.
- 🧪 Tests: none run (tasks stage). The format check passed.
- 📁 Files: tasks.md.
- 🔁 Next prompts: /sp.implement, starting with the copy of step 09. The cloud resources, the secret
  and the deploy wait for the learner's yes (T028).
- 🧠 Reflection: the isolation tests (T017) come before the admin tool, so the playbook's isolation
  is proved with fixtures first.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): task format check PASS (44 of 44).
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): run T008's build test before the build script exists,
  to confirm it fails for the right reason.
