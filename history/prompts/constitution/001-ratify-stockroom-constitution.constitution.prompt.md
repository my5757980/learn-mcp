---
id: 001
title: Ratify Stockroom constitution
stage: constitution
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: none
branch: main
user: Muhammad Yaseen
command: /sp.constitution
labels: ["constitution", "governance", "fde-hackathon", "learn-mcp"]
links:
  spec: null
  ticket: null
  adr: null
  pr: null
files:
 - .specify/memory/constitution.md
 - .specify/templates/plan-template.md
 - .specify/templates/spec-template.md
 - .specify/templates/tasks-template.md
 - history/prompts/constitution/001-ratify-stockroom-constitution.constitution.prompt.md
tests:
 - none (validated: no unresolved placeholders, version line matches, git status shows no modified bootcamp file)
---

## Prompt

/sp.constitution (no arguments given)

## Response snapshot

Ratified constitution v1.0.0 for the Stockroom MCP Server (learn-mcp fork), with values drawn from AGENTS.md, README.md, SUBMITTING.md, docs/panaversity-ai-method.md and the user's SDD workflow decisions. It has seven principles: I. Human in the Loop, Claude Never Commits; II. Bootcamp Rules Win, the Step README Defines Done; III. Tenant Isolation Is Absolute; IV. Secrets Stay Out of Git, Prompts and Pictures; V. Tests Outrank Grades; VI. The Agent Factory Stack, Spec-Compliant and Portable; VII. Small, Self-Contained Steps and Code the Learner Can Defend. Added two sections: Hackathon and Submission Constraints (deadline, rubric, automatic fails, defence, tags, cost) and Spec-Driven Workflow per Step (one feature per step, work on main, Constitution Check gates G1 to G7, PHRs and ADRs). Wrote Governance. Updated the plan template (gates and the step-folder structure), the spec template (source README and a "Done when" line) and the tasks template (tests follow Testing targets, step paths, no Claude commits, end-of-step review). Left bootcamp-owned files untouched and flagged that sp.plan's update-agent-context step must be skipped.

## Outcome

- ✅ Impact: Every later spec, plan and task now has bootcamp-aligned gates, and the human-in-the-loop and tenant-isolation rules are non-negotiable.
- 🧪 Tests: none; placeholder, version and git-status checks passed
- 📁 Files: constitution written; 3 templates updated; 1 PHR
- 🔁 Next prompts: /sp.specify for step 00 or step 01
- 🧠 Reflection: Encoding the rubric's automatic fails as NON-NEGOTIABLE principles keeps later plans from trading them away.

## Evaluation notes (flywheel)

- Failure modes observed: none
- Graders run and results (PASS/FAIL): placeholder check PASS; version line PASS; no bootcamp file modified PASS
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
