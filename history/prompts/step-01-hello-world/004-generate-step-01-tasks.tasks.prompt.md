---
id: 004
title: Generate step 01 tasks
stage: tasks
date: 2026-12-03
surface: agent
model: claude-opus-5-5
feature: step-01-hello-world
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["tasks", "step-01", "mcp-server", "fde-hackathon"]
links:
  spec: specs/step-01-hello-world/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-01-hello-world/tasks.md
 - specs/step-01-hello-world/plan.md
 - history/prompts/step-01-hello-world/004-generate-step-01-tasks.tasks.prompt.md
tests:
 - check-prerequisites.ps1 -Json with SPECIFY_FEATURE=step-01-hello-world found research.md, data-model.md, contracts/ and quickstart.md
 - Format check with grep: 37 tasks, IDs T001 to T037 with no gaps, every story task labelled, every task line names a file path (5 lines fixed after the first check)
---

## Prompt

/sp.tasks (no arguments given)

## Response snapshot

Generated specs/step-01-hello-world/tasks.md with 37 tasks in 6 phases:
- Setup, T001 to T006: folders, package.json with exact pins, wrangler.jsonc, tsconfig, .dev.vars.example, npm install.
- Foundational, T007 to T012: vitest config, createServer, a module-level createMcpHandler entry, the SDK v2 test client over exports.default.fetch, a smoke test, typecheck and test.
- US1 (P1, MVP), T013 to T021: greet tests and the 20-concurrent stateless test written first, then greet.ts, registration, the Inspector check, deploy with approval, NOTES.md, and the Claude live check that produces claude.png.
- US2 (P2), T022 to T023: OpenAI docs check and the ChatGPT live check that produces chatgpt.png. No new code.
- US3 (P3), T024 to T030: get_time tests first, then the Intl-based get-time.ts, Inspector, redeploy with approval, and the live tool-choice check.
- Polish, T031 to T037: contract test, the README prompt 5 explanation, a secret and scope check, quickstart validation, finishing NOTES.md (the reflection is left to the learner), the end-of-step review, and the learner's hand-off (commit, tag, push).

Tests are written first and must fail before the code that makes them pass. Stateless-test names are zero-padded (user-01 to user-20) so no name contains another. The Kolkata test asserts only the offset, because ICU canonical names differ between versions. Updated plan.md's test file list to match: helpers, smoke, greet, stateless, get-time and contract.

Strategy:
- Ship the MVP after US1.
- A one-deploy option is offered.
- Learner-only actions are marked: approvals, sign-ins, the reflection, and commit, tag and push.

## Outcome

- ✅ Impact: Step 01 has an executable, dependency-ordered task list. The first story (US1) is a deployable MVP on its own.
- 🧪 Tests: Task format validated with grep (37 of 37 well-formed)
- 📁 Files: tasks.md (new), plan.md (test file list), PHR
- 🔁 Next prompts: /sp.analyze (optional consistency check) or /sp.implement
- 🧠 Reflection: Putting greet and get_time tests in separate files keeps US1 and US3 independent. The exactly-two-tools contract test goes in Polish, because it needs both stories.

## Evaluation notes (flywheel)

- Failure modes observed: The first draft put the file path only in sub-bullets for 5 tasks (T018, T019, T021, T023, T030). Fixed so that each first line names its path.
- Graders run and results (PASS/FAIL): Checklist format PASS (after fix); IDs sequential PASS; story labels PASS
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): Run /sp.analyze to cross-check spec, plan and tasks before implementing.
