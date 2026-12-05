---
id: 072
title: Sync fork and specify step 05
stage: spec
date: 2026-12-05
surface: agent
model: claude-opus-5-5
feature: step-05-relational-databases
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-05", "neon", "normal-forms", "fork-sync", "spec", "fde-hackathon"]
links:
  spec: specs/step-05-relational-databases/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-05-relational-databases/spec.md
 - specs/step-05-relational-databases/checklists/requirements.md
 - history/prompts/step-05-relational-databases/072-sync-fork-and-specify-step-05.spec.prompt.md
tests:
 - none (spec stage)
---

## Prompt

haaaaa kar doooo

(This answered "Ab fork sync (bootcamp ka naya version laana) main kar dun, phir step 05 shuru
karein?". Taken as yes to both: sync the fork, then start step 05. /sp.specify ran with this
input:)

Step 05 of the learn-mcp bootcamp: step-05-relational-databases (the server connects to Neon serverless Postgres; relational design, SQL and 1NF to 3NF, with read-only schema tools), as described in learn-mcp/step-05-relational-databases/README.md, building on step 04's live server (Better Auth sign-in on D1, companies and roles, per-person notes in Workers KV) for the client Stockroom.

## Response snapshot

**The fork sync:**
- Fetched upstream. It had 2 new commits (39 files: the practice questions in every step README,
  steps 22 to 24, and AGENTS.md and SUBMITTING.md).
- Merged them into local `main` as `6ac3271`, with no conflicts and the Co-Authored-By line. The
  first try failed (`git merge -F -` doesn't read stdin), so the message went through a file.
- Not pushed. `main` is 4 commits ahead of origin, so the fork on GitHub catches up at the next
  push.
- The step 04 and 05 READMEs changed only in their new Practice questions sections, which Claude
  did not read.
- Step 05 is not a milestone, so it needs no defence video.

**The spec:**
- Wrote `specs/step-05-relational-databases/spec.md` with five stories:
  - US1 (P1): the messy spreadsheet becomes a 3NF database through numbered migrations, with the
    company in every key, the database's rules, and the price paid kept on purpose
  - US2 (P2): ten named business questions, scoped to the signed-in person's company
  - US3 (P3): `describe_schema` and `compare_designs`
  - US4 (P4): Claude and ChatGPT, on the live `learn-mcp-step-05`
  - US5 (P5): the security review: fixed SQL only, a read-only database account, no leaked
    connection details
- Wrote 31 functional requirements and 12 success criteria.
- Recorded the defaults in Assumptions:
  - the sample year from Dec 2025 to Nov 2026, with Pakistani cities, rupees and the planted
    anomalies
  - the ten question names, six of which `compare_designs` supports
  - conflicts resolved by "the most recent order wins"
  - the read-only account, which goes beyond what the README asks
  - `list_company_members` kept, and no emails in answers
- Ran the quality checklist. It passed on iteration 2, after SC-001, SC-006 and SC-007 were
  extended to measure the seed, `describe_schema` and the no-email rule.
- Used no [NEEDS CLARIFICATION] markers. As in steps 01 to 04, create-new-feature.ps1 was not run.
  The folder resolves with `SPECIFY_FEATURE=step-05-relational-databases` on `main`.
- Checked, read-only, that the Neon connector reaches the learner's Neon account. It does, with
  admin rights. Nothing was created, and the project names stay out of the records.
- Asked one question: start the plan, and create a new Neon project with the `step-05` and dev
  branches?

## Outcome

- ✅ Impact: the fork has the CCDV-F update locally, and step 05's spec is ready for /sp.plan.
- 🧪 Tests: none (spec stage).
- 📁 Files: the spec, its checklist and this record. Merge commit `6ac3271` holds the bootcamp's
  files.
- 🔁 Next prompts: /sp.plan for step 05. It needs a Neon project, `step-05` and a dev branch.
- 🧠 Reflection: reading the new README with the question section skipped kept the no-AI rule.
  Defaults in Assumptions keep the learner's choices fast to change.

## Evaluation notes (flywheel)

- Failure modes observed: `git merge -F -` doesn't accept stdin, so the message was moved into a
  file.
- Graders run and results (PASS/FAIL): spec quality checklist PASS (iteration 2)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): write merge messages to a file from the start.
