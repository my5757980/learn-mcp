---
id: 139
title: Tasks for step 12 queues
stage: tasks
date: 2026-12-09
surface: agent
model: claude-opus-5-5
feature: step-12-queues
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-12", "queues", "tasks", "test-first"]
links:
  spec: specs/step-12-queues/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-12-queues/tasks.md
 - specs/step-12-queues/data-model.md
 - history/prompts/step-12-queues/139-tasks-step-12-queues.tasks.prompt.md
tests:
 - Task-list format check: 63 tasks, numbered in order, every story task labelled, no label outside a story phase
---

## Prompt

/sp.tasks haaa

(Later message, after the learner switched the model and the effort level in Claude Code: "continue".)

## Response snapshot

- Ran check-prerequisites.ps1 with SPECIFY_FEATURE=step-12-queues: research.md, data-model.md,
  contracts/ and quickstart.md available.
- Read the step 11 test files that list tools or tables, so the tasks name every list the new
  tools and tables must join: test/global-setup.ts, test/helpers/company-tables.ts,
  test/connector-role.test.ts, test/helpers/tool-arguments.ts, test/capabilities.test.ts,
  test/contract.test.ts, test/write-limit-tools.test.ts and test/strict-inputs.test.ts. Node tests
  live in test/build/ (vitest.widgets.config.ts), and the CI file to copy is
  .github/workflows/step-11-durable-objects.yml.
- Wrote tasks.md: 63 tasks, failing tests first in every story. Setup 6, Foundational 9, US1 12
  (MVP), US6 4, US2 4, US3 5, US4 5, US5 3, US7 8 (live, after the learner's yes and the second
  Cloudflare account), Polish 7. US6 (company and rights) comes straight after US1, so the
  background writer never lacks its role check for long.
- Noted in T001 that step 11 isn't committed yet, so step 12 is copied from the working folder and
  any later step 11 fix is carried over.
- Fixed data-model.md: a stopped import gets finished_at once every row is recorded, so the check
  only forbids finished_at while queued or running and requires it when finished or failed.

## Outcome

- ✅ Impact: step 12 can be built task by task.
- 🧪 Tests: the format check passed.
- 📁 Files: tasks.md; data-model.md (one check corrected).
- 🔁 Next prompts: /sp.implement for step 12 (Phases 1 to 8 locally); step 11's live setup when the
  learner says "kar diya".
- 🧠 Reflection: listing the existing tool and table lists in the tasks avoids the usual surprise of
  a new tool breaking capability and contract tests.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): format check PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): in T005, time the step 11 run in the copy to plan the
  later full runs.
