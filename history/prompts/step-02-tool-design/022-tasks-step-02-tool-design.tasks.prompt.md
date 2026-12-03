---
id: 022
title: Tasks for step 02 tool design
stage: tasks
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-02-tool-design
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["tasks", "step-02", "workers-kv", "tool-design"]
links:
  spec: specs/step-02-tool-design/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-02-tool-design/tasks.md
 - history/prompts/step-02-tool-design/022-tasks-step-02-tool-design.tasks.prompt.md
tests:
 - check-prerequisites.ps1 -Json with SPECIFY_FEATURE=step-02-tool-design → research, data-model, contracts and quickstart available
 - format check: 47 tasks, IDs T001–T047 in order, story labels only in the story phases
---

## Prompt

/sp.tasks haaa

## Response snapshot

Ran check-prerequisites with SPECIFY_FEATURE=step-02-tool-design. Read the step 02 README's seven build prompts and its submission checklist, so that every prompt maps to a task.

Wrote tasks.md with 47 tasks, in the same format as step 01:

- **Setup** (T001–T007): follows AGENTS.md "Copying a step".
  - show the copy plan first (README prompt 1)
  - copy, rename to learn-mcp-step-02, set the UTC compatibility_date
  - npm install, with the copied tests passing
  - create the KV namespace after the learner's yes (R1)
  - wrangler types, so NOTES: KVNamespace appears in Env
- **Foundational** (T008–T016):
  - answer README prompt 2 in NOTES.md
  - remove greet and get_time
  - tests first for text helpers and IDs
  - write text.ts, ids.ts, schemas.ts (the contract's exact messages) and store.ts (env from cloudflare:workers, the list loop, the metadata byte guard)
- **US1, the MVP** (T017–T028):
  - create-get, list and persistence tests first
  - the three tools, written in parallel, then registered
  - the Inspector script, which ends the process tree with taskkill
  - deploy after approval, with step 01 still live
  - NOTES.md, with the prompt 3 answer
  - Claude prompts 1–4, with wrangler tail proof and claude.png
- **US2** (T029–T035): delete test first, delete_note, Inspector, a redeploy (skipped under the one-deploy option), and Claude prompt 5, recording whether Claude asks first.
- **US3** (T036): ChatGPT, all five prompts, confirmation before delete, and chatgpt.png.
- **US4** (T037–T040): bad-vs-good test first, the bad tool `add` (never registered), tool-design-comparison.md (README prompt 6), and passing tests.
- **Polish** (T041–T047):
  - the contract test (four tools, required fields, limits, annotations, description openings)
  - the prompt 4 answer about hints, checked against current Anthropic and OpenAI docs
  - the secret and scope check
  - a clean `npm ci` run of the quickstart
  - finish NOTES.md
  - the end-of-step review
  - the hand-off, which includes step 01's uncommitted PHRs 017–019 and its tasks.md

Recommended a one-deploy option: build the US2 and US4 code before the first deploy.

## Outcome

- ✅ Impact: Step 02 has a task list that can be followed in order, with every README prompt and requirement mapped to a task. Ready for /sp.implement.
- 🧪 Tests: format check passed. 12 tasks can run in parallel. Tasks per story: US1 12, US2 7, US3 1, US4 4.
- 📁 Files: tasks.md, this PHR
- 🔁 Next prompts: /sp.implement (or /sp.analyze first, for a cross-check)
- 🧠 Reflection: Paging and ordering tests leave at least 2 ms between creates, because notes saved in the same millisecond are ordered by their random suffix.

## Evaluation notes (flywheel)

- Failure modes observed: none
- Graders run and results (PASS/FAIL): task format check PASS (47 tasks, sequential IDs, correct labels)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
