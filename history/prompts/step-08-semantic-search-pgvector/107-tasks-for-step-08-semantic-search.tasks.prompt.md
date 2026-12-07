---
id: 107
title: Tasks for step 08 semantic search
stage: tasks
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-08-semantic-search-pgvector
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-08", "tasks", "tdd"]
links:
  spec: specs/step-08-semantic-search-pgvector/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-08-semantic-search-pgvector/tasks.md
tests:
 - none
---

## Prompt

Haan, sab karo (Recommended)

(The learner's answer to "Step 08 ka plan tayyar hai. Ab tasks bana kar kaam shuru karoon? …".
/sp.tasks then ran with:)

Tasks for step 08 (specs/step-08-semantic-search-pgvector/) on main, from plan.md, research.md, data-model.md, contracts/ and quickstart.md. The learner said yes (2026-12-07, "Haan, sab karo") to creating the Neon branches step-08 and step-08-dev and installing conda-forge PostgreSQL 16 with pgvector in E:\New folder\FDE-HACKATHONE\tools\; the Cloudflare resources, the secret and the deploy need one more yes later. Tests first in each story, run one file at a time.

## Response snapshot

Wrote 58 tasks in 11 phases: setup (the copy, PostgreSQL 16 with pgvector, the branches, step 07's
suite on 16), foundations (splitter, test embedder, embed(), migration 0013, AI binding, policies,
store, queries, the embed script), then the stories in priority order (US1 cited answers, US2
abstaining, US6 isolation, US3 the question set and CI, US4 products, US5 adding documents, US7 index
and cost, US8 live), and polish. Every story starts with a failing test; test runs never overlap. A
requirement coverage table maps FR and SC to tasks.

## Outcome

- Impact: step 08 is ready for /sp.implement.
- Tests: none
- Files: tasks.md
- Next prompts: /sp.implement
- Reflection: the Workers AI token is the one thing only the learner can make, so it is its own task.

## Evaluation notes (flywheel)

- Failure modes observed: a draft phrase was left in T031 and fixed before handing over.
- Graders run and results (PASS/FAIL): format check PASS (every task has a checkbox, ID and path)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
