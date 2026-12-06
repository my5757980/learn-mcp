---
id: 089
title: Generate step 06 tasks
stage: tasks
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-06-neon-production
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-06", "tasks", "hyperdrive", "row-level-security", "data-matrix", "fde-hackathon"]
links:
  spec: specs/step-06-neon-production/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-06-neon-production/tasks.md
 - specs/step-06-neon-production/data-model.md (migration numbers, the migrations table)
 - specs/step-06-neon-production/research.md (migration numbers, the fixtures in R14)
 - specs/step-06-neon-production/plan.md (migration numbers, the kept db-connect test)
 - specs/step-06-neon-production/quickstart.md (migration numbers)
 - specs/step-06-neon-production/contracts/mcp-tools.md (the empty-list and no-customers messages)
 - specs/step-06-neon-production/spec.md (the owner's bypass in US4 and Key Entities)
 - history/prompts/step-06-neon-production/089-generate-step-06-tasks.tasks.prompt.md
tests:
 - none run (tasks stage); a format check of tasks.md: 85 tasks, IDs in order, story labels only in story phases
---

## Prompt

/sp.tasks haaaa

(The learner's yes to "Ab tasks bana doon?", after step 06's plan.)

## Response snapshot

- **`tasks.md`**: 85 tasks in 8 phases:

  | Phase | Tasks |
  | --- | --- |
  | Setup: the copy of step 05, D1 in `enam` after a yes, the env files, the baseline | 9 |
  | Foundational: the test server's roles, `setCompany` and `forTenant(ctx, fn)` | 8 |
  | US1: the connector role, the retired reader, the password script, the `HYPERDRIVE` binding | 16 |
  | US2: the signed page marker, `list_orders`, `get_sales_summary` | 11 |
  | US3: the order columns and `create_order` | 8 |
  | US4: the rules, the seed under them, the data matrix, the query check, the three planted bugs | 15 |
  | US5: the review, the one deploy, the Hyperdrive configuration after a yes, both clients, the evidence | 13 |
  | Polish: NOTES.md, the end-of-step review, the checklist, the Reflection, the hand-off | 5 |

  16 tasks can run in parallel.
- **Found while writing the tasks, and fixed in the plan documents**:
  - The migrations are renumbered to follow the order the stories write them: `0007` connector and
    `0008` retired reader (US1), `0009` order columns (US3), `0010` rules (US4).
  - The test setup drops `stockroom_app` and `stockroom_reader` before each run, so the test owner,
    which isn't a superuser, always makes them itself.
  - The planted "missing filter" bug keeps `$1` in the query, so Postgres doesn't reject the query
    instead of leaking.
  - `forTenant` takes `ctx` and `fn`, as README prompt 6 names it.
  - The contract now gives the company's first and last order dates when nothing matches, and says
    "no customers yet" for an empty company, as the spec asks.
  - The spec no longer says that forced rules always hold the owner: on Neon they don't.
- **The MVP**: US1 locally. There is one deploy, after US4 and the review.

## Outcome

- Impact: step 06 is ready for /sp.implement. The D1 database and the Hyperdrive configuration
  still wait for the learner's yes (T005, T074).
- Tests: none run. The format check passed.
- Files: listed above.
- Next prompts: /sp.implement for step 06, starting with T001's copy plan.
- Reflection: writing the tasks in story order showed that the plan's migration numbers would have
  reached the dev branch out of order.

## Evaluation notes (flywheel)

- Failure modes observed: a `sed` that moved one table row duplicated another, which was caught and
  fixed by hand. The first format check read the wrong field and reported false errors.
- Graders run and results (PASS/FAIL): tasks.md format check PASS (85 of 85).
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): reorder table rows with the Edit tool, not `sed`.
