---
id: 088
title: Sync fork, branches and plan step 06
stage: plan
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-06-neon-production
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-06", "plan", "hyperdrive", "row-level-security", "neon", "fork-sync", "fde-hackathon"]
links:
  spec: specs/step-06-neon-production/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-06-neon-production/plan.md
 - specs/step-06-neon-production/research.md
 - specs/step-06-neon-production/data-model.md
 - specs/step-06-neon-production/quickstart.md
 - specs/step-06-neon-production/contracts/mcp-tools.md
 - specs/step-06-neon-production/contracts/db-scripts.md
 - specs/step-06-neon-production/spec.md (Assumptions: the fork sync, the owner's bypass)
 - history/prompts/step-06-neon-production/088-sync-fork-branches-and-plan-step-06.plan.prompt.md
tests:
 - none in the repository (plan stage)
 - a spike on the step-06-dev branch, inside one transaction that was rolled back and checked
---

## Prompt

Haan, dono kar do (Recommended)

(The learner's answer to: "Step 06 ka spec tayyar hai. Ab fork sync karun (bootcamp ka naya student
guide laana), phir plan shuru karun? Plan mein Neon ki 2 nayi branches banengi: step-06 aur
step-06-dev." The approved option said that Claude would ask again before creating the D1 database
and the Hyperdrive configuration. /sp.plan then ran with this input:)

Plan step 06 (step-06-neon-production) from specs/step-06-neon-production/spec.md. The learner approved creating the Neon branches step-06 (from step-05) and step-06-dev (from step-06) during the plan. Ask the learner again before creating the D1 database and the Hyperdrive configuration.

## Response snapshot

- **The fork sync**: the bootcamp's one new commit (the student guide) was merged into the fork's
  `main` as a local merge commit, with no overlap with the fork's own files. Not pushed.
- **The Neon branches**: `step-06` from `step-05`, and `step-06-dev` from `step-06`, made with
  neonctl without secrets. The project now has 5 of its 10 branches.
- **The spike** on `step-06-dev`, rolled back:
  - the owner bypasses row-level security on Neon
  - a SQL-made role doesn't, and a forced policy refuses its row for another company
  - the owner can revoke its own `TRUNCATE`
  - the company setting is `NULL`, then `''`, when not set
- **The documents**:
  - `research.md`, R1 to R23: Hyperdrive with the direct host and caching off; local development
    through the git-ignored `.env` variable; Miniflare's binding in tests; the connector role with a
    5 s timeout as a role setting; the policies and the `TRUNCATE` revoke; order numbers under a
    transaction lock; the signed page marker; keyset paging; the summary's queries; the data matrix
    and the query check; the Hyperdrive evidence; D1 in `enam`; the seed through temporary tables;
    the free-plan budget; the test server's roles
  - `data-model.md`: the two new order columns, the policies, the roles, migrations `0007` to `0010`
  - `contracts/mcp-tools.md`: the seven tools' annotations, and the three new tools in full
  - `contracts/db-scripts.md`: migrate, the connector password script, the seed
  - `quickstart.md`: setup, tests, the planted bugs, the deploy, the live checks
  - `plan.md`: every gate passes before and after the design. One difference from AGENTS.md is
    recorded: no temporary `DATABASE_URL` secret.
- **The spec**: two Assumptions updated, for the fork sync and the owner's bypass.
- `update-agent-context.ps1` was skipped, as in steps 01 to 05.
- Not created: the D1 database and the Hyperdrive configuration. Both wait for the learner's yes.

## Outcome

- Impact: step 06's plan is ready for /sp.tasks.
- Tests: none in the repository. The spike changed nothing on the branch.
- Files: listed above.
- Next prompts: /sp.tasks for step 06; later, the learner's yes before the D1 database, the
  Hyperdrive configuration, the live migrations, the secret and the deploy.
- Reflection: the spike found the owner's bypass before any code, so the tests use a test owner
  without superuser rights and a no-bypass account for the seed.

## Evaluation notes (flywheel)

- Failure modes observed: a first draft used `verify-full` locally and the newest months for the
  summary. The docs and the reused query changed both to `require` and calendar order from the
  start.
- Graders run and results (PASS/FAIL): constitution gates G1 to G7 PASS, before and after the design.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): in /sp.implement, start with the test that connects
  through Miniflare's Hyperdrive binding, since research R4 depends on it.
