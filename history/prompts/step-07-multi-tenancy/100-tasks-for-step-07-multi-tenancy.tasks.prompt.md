---
id: 100
title: Tasks for step 07 multi-tenancy
stage: tasks
date: 2026-12-06
surface: agent
model: claude-opus-5-5
feature: step-07-multi-tenancy
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-07", "tasks", "multi-tenancy", "router", "dedicated-database", "cross-tenant-suite", "fde-hackathon"]
links:
  spec: specs/step-07-multi-tenancy/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-07-multi-tenancy/tasks.md
 - specs/step-07-multi-tenancy/research.md (R24 added: the demo rows the migrations load)
 - specs/step-07-multi-tenancy/plan.md (source tree with db/runner.ts and db/seed.ts; known limit for R24; research range R1 to R24)
 - specs/step-07-multi-tenancy/data-model.md (the seed: removeDemoCompany)
 - specs/step-07-multi-tenancy/contracts/db-scripts.md (db:tenant:saffron step 3: removeDemoCompany)
 - history/prompts/step-07-multi-tenancy/100-tasks-for-step-07-multi-tenancy.tasks.prompt.md
tests:
 - Format check on tasks.md: 97 tasks, IDs T001 to T097 in order, every task has a checkbox and an ID, story labels only in story phases
---

## Prompt

/sp.tasks haaaa

## Response snapshot

- **tasks.md**: 97 tasks, in nine phases:
  - Setup: 10
  - Foundational: 7
  - US1, the tenant context (the MVP): 16
  - US2, the dedicated database: 17
  - US3, settings: 11
  - US4, members: 10
  - US5, the cross-tenant suite: 4
  - US6, live: 13
  - Polish: 9
- **How the work is ordered**:
  - Tests come first in every story.
  - TENANCY.md's comparison and inventory are written before any code, as README prompt 2 asks.
  - The router's shared route lands in US1, so "only the router reads a Hyperdrive binding" holds
    from US1 on. US2 adds the dedicated route.
  - The live setup's approvals are asked together, at T077, after the suite and the review.
- **Checked in step 06's code for the tasks**:
  - the test setup (port 54330, the cluster folder, `applyMigrations`, the fixture loader)
  - the env names in the test config
  - the connector script's flags and its Hyperdrive commands
  - the seed's source
  - the Worker's page routes
  - the exports of the helpers
  - the README's build prompts, testing targets and submission checklist (its practice questions
    were not opened)
- **Found and fixed in the plan**: migrations 0001 to 0005 load the demo company's rows, so running
  them in `tenant_saffron` would break FR-019.
  - New research R24: the setup script copies the demo rows into Saffron, then deletes them with a
    new `removeDemoCompany`.
  - The plan, the data model and the scripts contract were updated.
  - The new tasks are T039, T044 and T047.
- The step 07 test server gets its own folder `learn-mcp-step-07-pg` and port 54331, so step 06's is
  never touched.

## Outcome

- ✅ Impact: step 07 has an executable task list that covers every functional requirement and
  success criterion (the coverage table in tasks.md).
- 🧪 Tests: the format check passed (97 of 97).
- 📁 Files: listed above.
- 🔁 Next prompts: /sp.implement for step 07. T001 asks for the yes for the D1 database and for
  `tenant_saffron` on `step-07-dev`.
- 🧠 Reflection: reading the seed's source while writing the tasks surfaced the demo-rows problem,
  which no plan document had caught.

## Evaluation notes (flywheel)

- Failure modes observed: none in this run. The plan missed that the migrations carry data.
- Graders run and results (PASS/FAIL): tasks format check PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): at plan time, check whether migrations insert rows
  before deciding to run them in another database.
