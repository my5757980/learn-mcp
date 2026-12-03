---
id: 032
title: Tasks for step 03 resources and prompts
stage: tasks
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-03-resources-and-prompts
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["tasks", "step-03", "resources", "prompts", "notifications", "fde-hackathon"]
links:
  spec: specs/step-03-resources-and-prompts/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-03-resources-and-prompts/tasks.md
 - specs/step-03-resources-and-prompts/contracts/mcp-resources-and-prompts.md
 - history/prompts/step-03-resources-and-prompts/032-tasks-step-03-resources-and-prompts.tasks.prompt.md
tests:
 - check-prerequisites.ps1 -Json with SPECIFY_FEATURE=step-03-resources-and-prompts listed research, data-model, contracts and quickstart
 - format check: 46 tasks, IDs T001–T046 in order, every story task labelled
---

## Prompt

/sp.tasks haaa

(In reply to "Tasks ki list banaun?". The learner ran /sp.tasks with "haaa" ("yes") as its input.)

## Response snapshot

Generated tasks.md: 46 tasks in 8 phases, following step 02's style.

| Phase | Tasks | What it does |
| --- | --- | --- |
| 1 Setup | T001–T007 | Show the copy plan first (README prompt 1, R13). Copy step 02 without the bad-vs-good exercise. Rename to `learn-mcp-step-03`. Set the UTC compatibility date. Run the step 02 tests as a baseline. Create the namespace with approval, replacing the copied step 02 id, then search to confirm the old id is gone. |
| 2 Foundational | T008–T012 | README prompt 2 (the three primitives) and the NOTES skeleton. A `seedNotes` helper. A capabilities test, then honest capabilities in the server. |
| 3 US1 | T013–T017 | resources.test.ts (0, 1, 25 and 60 notes, paging, Urdu and emoji, errors, legacy era), note-resources.ts (template, read, the replaced paged list), registration, tests, local Inspector. |
| 4 US2 | T018–T022 | prompt.test.ts (fixed clock with exact text, list, get variants, bad tag, completion), summarize-notes.ts, registration, pinning the SDK error text, local Inspector. |
| 5 US3 | T023–T028 | notifications.test.ts (honored filter, create and delete events within 2 s, none on failure, SSE fallback), events.ts, wiring through server and tools, the index.ts closure, tests, the curl demo. |
| 6 Deploy | T029–T031 | One deploy with approval. Live Inspector checks, including that steps 01 and 02 still answer. Demo data seeded. |
| 7 Live checks | T032–T037 | claude.ai attach [US1] and prompt [US2], with step 02's connector off. Claude Desktop by the learner [US1]. ChatGPT [US4]. Inspector fallback screenshots [US4]. The conditional spec amendment [US4]. |
| 8 Polish | T038–T046 | README prompts 3 to 6 in NOTES, secret and scope check, clean `npm ci`, finish NOTES, end-of-step review, hand-off. The hand-off includes step 02's leftover PHRs and the T047 mark. |

Counts:
- 46 tasks: US1 7, US2 6, US3 6, US4 3; Setup 7, Foundational 5, Deploy 3, Polish 9.
- 8 tasks can run in parallel.

Also clarified one line in the contract: the error address is cut to 120 characters first, then quoted as JSON.

## Outcome

- ✅ Impact: Step 03 has an executable, ordered task list. Each story can be tested on its own, and one deploy is recommended.
- 🧪 Tests: the task format was validated, with IDs in order and every story task labelled. No code yet.
- 📁 Files: tasks.md, the contract wording, this PHR.
- 🔁 Next prompts: /sp.implement. It starts with T001, showing the copy plan before anything is created.
- 🧠 Reflection: copying step 02's wrangler.jsonc brings its KV id along. The tasks keep that id for local tests, replace it before any deploy (T006), and then search to prove it is gone (T007).

## Evaluation notes (flywheel)

- Failure modes observed: none
- Graders run and results (PASS/FAIL): task format PASS (46/46 IDs in order, story labels on every story-phase task)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
