---
id: 160
title: Step 15 tasks
stage: tasks
date: 2026-12-11
surface: agent
model: claude-opus-5-5
feature: step-15-events
branch: main
user: Muhammad Yaseen
command: /sp.tasks
labels: ["step-15", "tasks", "mcp-events-extension", "transactional-outbox", "webhooks", "tdd"]
links:
  spec: specs/step-15-events/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-15-events/tasks.md
 - specs/step-15-events/plan.md
 - specs/step-15-events/quickstart.md
 - history/prompts/step-15-events/160-step-15-tasks.tasks.prompt.md
tests:
 - none (tasks stage)
---

## Prompt

/sp.tasks

(No arguments. After the session was resumed, the learner wrote "continue" twice.)

## Response snapshot

`specs/step-15-events/tasks.md`: 81 tasks in step 14's format. Tests are written failing first, run one
file at a time, with free memory checked.

**The phases**:

| Phase | Tasks | What |
|---|---|---|
| Setup | T001 to T006 | the copy, renames, port 54339, all step 14 tests green, CI |
| Foundational | T007 to T024 | the ext-events spec read through GitHub MCP; migration 0019 and the rules tests; the queues and cron; the pure modules; the DNS resolver and a no-network transport seam; test helpers; capability, `events/list`, `events/stream` |
| US1 (MVP) | T025 to T036 | `order.created` in the transaction; poll; webhook subscribe with the handshake; the consumer's happy path |
| US2 | T037 to T043 | the threshold: current month, once per month and target, from orders and imports |
| US3 | T044 to T049 | the relay, retries and the dead-letter queue setting events aside; orders never wait |
| US4 | T050 to T054 | the delivery ledger, duplicates, continuations within 50 subrequests |
| US5 | T055 to T058 | cross-tenant attempts; removal clears subscriptions |
| US6 | T059 to T062 | `list_recent_events` |
| US7 | T063 to T065 | next steps and the example flow |
| US8 | T066 to T074 | the live script, the one yes, resources, deploy, matrix, claude.png, chatgpt.png |
| Polish | T075 to T081 | NOTES, the final run, Codex review, scan, the docs updated, reflection and defence reminder, the commit question |

**Doc fixes**: plan.md's test tree and quickstart.md were corrected to `test/list-recent-events.test.ts`,
the convention at the root of `test/`.

## Outcome

- ✅ Impact: step 15 is ready for /sp.implement.
- 🧪 Tests: none (tasks stage); 25 test-writing tasks are planned, red first.
- 📁 Files: tasks.md; small path fixes in plan.md and quickstart.md.
- 🔁 Next prompts: /sp.implement.
- 🧠 Reflection: the order US3, then US4, keeps the ledger's duplicate tests honestly red, because the
  US3 retry tests use one subscriber.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): format check (every task has a checkbox, an ID, a story label
  in the story phases, and file paths) PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): start /sp.implement with T001's read-only check.
