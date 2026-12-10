---
id: 132
title: Implement step 11 durable objects
stage: green
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-11-durable-objects
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-11", "durable-objects", "implement", "tdd", "rate-limit", "alarms", "multi-tenancy"]
links:
  spec: specs/step-11-durable-objects/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-11-durable-objects/ (copied from step 10; see tasks.md T001 to T006)
 - step-11-durable-objects/wrangler.jsonc
 - step-11-durable-objects/src/index.ts
 - step-11-durable-objects/src/server.ts
 - step-11-durable-objects/src/state/draft.ts
 - step-11-durable-objects/src/state/limit.ts
 - step-11-durable-objects/src/state/user-state.ts
 - step-11-durable-objects/src/state/user-state-client.ts
 - step-11-durable-objects/src/sales/drafts.ts
 - step-11-durable-objects/src/tools/draft-view.ts
 - step-11-durable-objects/src/tools/add-to-draft.ts
 - step-11-durable-objects/src/tools/view-draft.ts
 - step-11-durable-objects/src/tools/clear-draft.ts
 - step-11-durable-objects/src/tools/submit-draft.ts
 - step-11-durable-objects/src/tools/write-limit.ts
 - step-11-durable-objects/src/tools/create-order.ts
 - step-11-durable-objects/src/tools/update-company-settings.ts
 - step-11-durable-objects/src/tools/update-company-playbook.ts
 - step-11-durable-objects/src/tools/invite-member.ts
 - step-11-durable-objects/src/tools/remove-member.ts
 - step-11-durable-objects/src/tools/add-policy-document.ts
 - step-11-durable-objects/test/state/draft.test.ts
 - step-11-durable-objects/test/state/limit.test.ts
 - step-11-durable-objects/test/state/user-state.test.ts
 - step-11-durable-objects/test/draft-tools.test.ts
 - step-11-durable-objects/test/write-limit-tools.test.ts
 - step-11-durable-objects/test/query-check.test.ts
 - step-11-durable-objects/test/strict-inputs.test.ts
 - step-11-durable-objects/test/contract.test.ts
 - step-11-durable-objects/test/capabilities.test.ts
 - step-11-durable-objects/test/tenancy/cross-tenant.test.ts
 - step-11-durable-objects/test/helpers/tool-arguments.ts
 - .github/workflows/step-11-durable-objects.yml
 - specs/step-11-durable-objects/tasks.md
 - specs/step-11-durable-objects/plan.md
 - specs/step-11-durable-objects/research.md
 - specs/step-11-durable-objects/data-model.md
 - specs/step-11-durable-objects/contracts/mcp-tools.md
 - specs/step-11-durable-objects/contracts/user-state.md
tests:
 - test/state/draft.test.ts (16 pass)
 - test/state/limit.test.ts (9 pass)
 - test/state/user-state.test.ts (30 pass)
 - test/draft-tools.test.ts (31 pass)
 - test/write-limit-tools.test.ts (10 pass)
 - test/query-check.test.ts (72 pass)
 - test/contract.test.ts (50 pass), test/capabilities.test.ts (5 pass), test/strict-inputs.test.ts (49 pass)
 - test/tenancy/cross-tenant.test.ts (42 pass)
 - 16 write-tool test files in sequential runs (92, 65, 20 and 98 pass)
---

## Prompt

continue

(Three prompts in this stage, each "continue", after the restarts of the session, under the
learner's "haaaa" for the whole step 11 chain. The learner also ran /model and /effort locally.)

## Response snapshot

- T001 to T034 and T043 done, test first, each test file run alone or in sequential runs.
- Four draft tools (`add_to_draft`, `view_draft`, `clear_draft`, `submit_draft`), each person's
  draft in their own SQLite-backed `UserState` object named `org:<orgId>:user:<userId>`.
- `submit_draft` sends in two steps (`beginSend`, then `finishSend` or `abortSend`) with
  create_order's own steps (`saveOrder`); two simultaneous sends record one order.
- Checking db.ts showed a save could outlast the send's 60-second mark, so a save still running 40
  seconds after the send began is rolled back before COMMIT, `finishSend` clears only while its own
  mark lasts, and an interrupted send's mark no longer blocks changes.
- The limit (20 changes in any 60 seconds, a pure `takeSlot`) is the first line of all nine write
  tools, and fails closed; no step 10 test met it.
- One alarm per object clears a draft 24 hours after its last change and old change times a minute
  after the last change; with nothing stored, there is no alarm.
- Cross-tenant attempts 15 to 18 added; a temporary change that left the company out of the
  object's name made attempt 15 fail in both directions, and the file was restored byte for byte.
- A shell edit with backticks dropped a template string in create-order.ts; caught by reading the
  file back, fixed with the Edit tool.
- Stopped at T035: the live setup needs the learner's choice on the free limits and one yes.

## Outcome

- ✅ Impact: step 11's code is complete and tested locally; only the live setup, NOTES.md, the
  reviews and the hand-off remain.
- 🧪 Tests: every changed test file passes (see tests above); the full final run is T047.
- 📁 Files: see files above.
- 🔁 Next prompts: the learner's answer to the live setup question (T035), then T036 to T042.
- 🧠 Reflection: the time limits in db.ts were the thing to check, not to assume: they turned a
  60-second mark that looked safe into a rule the code now enforces.

## Evaluation notes (flywheel)

- Failure modes observed: a bash double-quoted `node -e` script with backticks lost a template
  literal; an attempt in the cross-tenant suite passed its 20-second limit once it made 105 calls.
- Graders run and results (PASS/FAIL): type check PASS; every test file run PASS.
- Prompt variant (if applicable): none.
- Next experiment (smallest change to try): write multi-line code edits with the Edit tool, never
  through shell strings.
