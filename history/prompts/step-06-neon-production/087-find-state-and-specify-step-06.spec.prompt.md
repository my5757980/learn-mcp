---
id: 087
title: Find state and specify step 06
stage: spec
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-06-neon-production
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-06", "spec", "hyperdrive", "row-level-security", "neon", "fde-hackathon"]
links:
  spec: specs/step-06-neon-production/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-06-neon-production/spec.md
 - specs/step-06-neon-production/checklists/requirements.md
 - history/prompts/step-06-neon-production/087-find-state-and-specify-step-06.spec.prompt.md
tests:
 - none (spec stage); the spec quality checklist passed on iteration 2
---

## Prompt

continue

(Typed after the learner ran /model and /effort. This session's own view had stopped at the start
of step 05's T065, but the files showed much more done since: T065 to T069 complete, step 05
committed, tagged `step-05-done` and pushed (record 084), and step 04's Reflection written (086).
The agreed next item was step 06 (records 085 and 086). /sp.specify ran with this input:)

Step 06 of the learn-mcp bootcamp: step-06-neon-production (production data tools on Neon: Hyperdrive, a least-privilege connector role, paginated list and summary tools, a transactional create_order write tool, and forced row-level security proven by a data matrix and planted bugs), as described in learn-mcp/step-06-neon-production/README.md, building on step 05's live server (Better Auth sign-in on D1, companies and roles, the 3NF sales database on Neon read through a read-only role, and the describe_schema, answer_business_question and compare_designs tools) for the client Stockroom.

## Response snapshot

- **The real state, from the files.** Nothing from step 05 was redone. Step 04's NOTES.md and
  tasks.md hold the uncommitted Reflection, and its tag waits for the defence video.
- **The bootcamp's update.** `git fetch upstream` failed twice on a slow network, then worked. One
  new commit, `62e9a64` "add student guide": `docs/student-guide.md`, class images, a README
  section and one AGENTS.md line. No step README changed. It is not merged: that waits for the
  learner's yes.
- **Read**: step 06's README, without its Practice questions section and their answers, and the
  student guide's Class 5 and grading sections, from the fetched commit.
- **The spec** (`specs/step-06-neon-production/spec.md`), with five stories:
  - US1 (P1): the production connection: the `step-06` and dev branches, the connector role made
    in a migration with `NOBYPASSRLS` and a bypass test, Hyperdrive with caching off, and no
    connection string in the server's settings
  - US2 (P2): `list_orders`, with filters and stable cursor pages, and `get_sales_summary`, which
    reuses step 05's queries
  - US3 (P3): `create_order`, validated, in one transaction, at the catalog price, with the
    company's next order number and the creator recorded
  - US4 (P4): row-level security forced on all 8 company tables, one helper per transaction, the
    lesson 19.10 gaps, the data matrix, and the three planted bugs with the query check
  - US5 (P5): live in claude.ai and ChatGPT, with the Hyperdrive evidence
- **The rest of the spec**: 35 functional requirements, 14 success criteria, the edge cases, the
  dependencies and out of scope. The defaults in Assumptions:
  - the D1 database near Neon, in eastern North America, because step 05's in Asia Pacific made
    claude.ai's token exchange take 5.7 s
  - the branches `step-06` and `step-06-dev`
  - the connector role `stockroom_app`, and step 05's reader removed on this step's branches
  - page sizes, order limits, and any member may record orders
  - the bugs planted by hand, and a query check that compares answers with the rules on and off
- **The checklist** passed on iteration 2. FR-011's marker length became "at most 200 characters",
  and two requirements were added to the success criteria.
- As in steps 01 to 05, create-new-feature.ps1 was not run. The folder resolves with
  `SPECIFY_FEATURE=step-06-neon-production` on `main`.
- Asked one question: sync the fork, then start the plan, which creates the two Neon branches?

## Outcome

- Impact: step 06's spec is ready for /sp.plan.
- Tests: none (spec stage). The quality checklist passed.
- Files: listed above.
- Next prompts: the learner's yes for the fork sync and /sp.plan, with the `step-06` and
  `step-06-dev` branches.
- Reflection: after a resume, read the newest prompt records and tasks before acting. The visible
  context was hours behind the files.

## Evaluation notes (flywheel)

- Failure modes observed: the session resumed with an out-of-date view of the work, and two
  fetches failed on a slow network before the third worked.
- Graders run and results (PASS/FAIL): spec quality checklist PASS (iteration 2).
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): on "continue" after a resume, check git log, tasks.md
  and the newest prompt records first.
