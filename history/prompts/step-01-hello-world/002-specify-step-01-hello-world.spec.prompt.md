---
id: 002
title: Specify step 01 hello world
stage: spec
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-01-hello-world
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["spec", "step-01", "mcp-server", "fde-hackathon"]
links:
  spec: specs/step-01-hello-world/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-01-hello-world/spec.md
 - specs/step-01-hello-world/checklists/requirements.md
 - .specify/scripts/powershell/common.ps1
 - history/prompts/step-01-hello-world/002-specify-step-01-hello-world.spec.prompt.md
tests:
 - check-prerequisites.ps1 -Json -PathsOnly with SPECIFY_FEATURE=step-01-hello-world resolves specs/step-01-hello-world while on main
---

## Prompt

/sp.specify (no arguments given)

## Response snapshot

Took the empty /sp.specify to mean bootcamp Step 01, as agreed before (Step 00 has no code). Read step-01-hello-world/README.md as the source. Did not run create-new-feature.ps1, because it runs git checkout -b and names folders 001-..., which conflicts with the constitution's main-branch, step-named workflow. Instead created specs/step-01-hello-world/ by hand, and widened the feature-name regex in common.ps1 so SPECIFY_FEATURE=step-NN-name passes on main; check-prerequisites confirmed the paths resolve. Wrote the spec with three stories (P1 greet from Claude, P2 greet from ChatGPT, P3 get_time tool choice), FR-001 to FR-014, SC-001 to SC-007, and the Done when sentence "greet and get_time work from the live /mcp address in Claude and ChatGPT, the 20-concurrent-requests test passes, and no secret is committed". Assumptions include UTC as the default zone and names of 1 to 100 characters. Edge cases and out-of-scope items are listed. The quality checklist passed on the first iteration with no clarification markers.

## Outcome

- ✅ Impact: Step 01 has a testable spec tied to its README and the rubric, ready for /sp.plan.
- 🧪 Tests: SpecKit path resolution verified on main
- 📁 Files: spec.md, checklists/requirements.md, a one-line regex change in common.ps1, PHR
- 🔁 Next prompts: /sp.plan (or /sp.clarify to change the UTC or name-length defaults)
- 🧠 Reflection: SPECIFY_FEATURE lets SpecKit work on main without feature branches, which keeps step-NN-done tags on main.

## Evaluation notes (flywheel)

- Failure modes observed: The empty /sp.specify input was resolved from conversation context (agreed Step 01) instead of an error.
- Graders run and results (PASS/FAIL): spec quality checklist PASS (iteration 1)
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
