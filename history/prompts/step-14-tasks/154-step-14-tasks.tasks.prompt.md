---
id: 154
title: Step 14 tasks
stage: tasks
date: 2026-12-10
surface: agent
model: claude-opus-5-5
feature: step-14-tasks
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-14", "tasks", "mcp-tasks-extension", "workflows", "task-list"]
links:
  spec: specs/step-14-tasks/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-14-tasks/tasks.md
 - history/prompts/step-14-tasks/154-step-14-tasks.tasks.prompt.md
tests:
 - none (tasks stage); the task list is test-first, and every story's tests are written and seen to fail before its code
---

## Prompt

/sp.tasks haaaa

## Response snapshot

Ran the prerequisites check (read-only, with `SPECIFY_FEATURE=step-14-tasks` on main): the feature
folder and its documents were found. Wrote `specs/step-14-tasks/tasks.md` in step 13's format, from
the plan, the spec, the research, the data model, the three contracts and the quickstart.

- 77 tasks in 12 phases: Setup 6, Foundational 15, US1 6, US2 5, US3 9, US4 4, US5 5, US6 3, US7 3,
  US8 6, US9 8, Polish 7.
- Foundational: migration 0018, the report code moved from a year to a period with every step 13
  behaviour kept, the pure task modules (`names`, `handle`, `declared`), the raw tasks test client and
  the declared capability.
- MVP: Phases 1 to 4 (a client with Tasks starts a report task and follows it to the report).
- Order inside the P1 stories: US2 straight after US1, US4 straight after US3; US6's full
  cross-tenant suite once all three methods exist.
- Checked against the step 13 code before finishing, and corrected: the "too many orders" words live
  in `src/reports/store.ts`; the starter's re-check uses step 13's `RoleReader` with `lookupRole`; the
  gate wraps the handler that `guardMcp` receives; screens are listed in `SCREEN_NAMES` and in
  `test/widget-resources.test.ts`; the SDK exports `MissingRequiredClientCapabilityError`; the
  plugin's `introspectWorkflow` has `modifyAll` and `get`; `withDatabaseDown` lives in
  `test/helpers/imports.ts`.
- Added the missing FR-020 test (a job's steps take the company only from its envelope, and the answer
  only from the run's record), and both tiers for the fallback tools' tests (FR-026).
- Format check: every task has a checkbox, a sequential ID, a story label exactly in the story phases,
  and the file it changes or records in, where there is one (asking the learner and running commands
  have none). No hidden characters (only the intended 🎯 and …), no CR.

## Outcome

- ✅ Impact: step 14 has a dependency-ordered, test-first task list that traces to every FR and SC.
- 🧪 Tests: none at this stage; each story names its test files.
- 📁 Files: as listed.
- 🔁 Next prompts: /sp.implement for step 14 (the copy first; anything live waits for the learner's
  yes at T063). Optionally /sp.analyze, or /sp.adr for the Tasks extension's design.
- 🧠 Reflection: checking each named function, file and test against step 13's code before finishing
  caught seven wrong or vague references that would have misled the implementation.

## Evaluation notes (flywheel)

- Failure modes observed: the first draft named a file from memory (`names.ts` for a message in
  `store.ts`) and missed FR-020; both were found by reading the code and the FR list again.
- Graders run and results (PASS/FAIL): task format check PASS (77 of 77); FR-001 to FR-029 and
  SC-001 to SC-008 each traced to a task PASS.
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
