---
id: 152
title: Step 14 spec
stage: spec
date: 2026-12-10
surface: agent
model: claude-opus-5-5
feature: step-14-tasks
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-14", "tasks", "mcp-tasks-extension", "workflows", "spec"]
links:
  spec: specs/step-14-tasks/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-14-tasks/spec.md
 - specs/step-14-tasks/checklists/requirements.md
 - history/prompts/step-14-tasks/152-step-14-spec.spec.prompt.md
tests:
 - none (spec stage); the spec quality checklist passed in one pass
---

## Prompt

haaaaa

(The learner's yes to "Step 14 (MCP Tasks) ka kaam shuru karoon?". Claude then ran /sp.specify with this description: "Step 14 of the learn-mcp bootcamp: Long-Running Work with Tasks (step-14-tasks/, feature dir specs/step-14-tasks/). Copy step 13 into step-14-tasks/ per AGENTS.md "Copying a step" (Worker learn-mcp-step-14, its own D1, KV, Hyperdrive configs, queues and Workflow renamed to step 14, Neon branch step-14 from step-13). Expose the step 13 sales-report Workflow through the MCP Tasks extension (io.modelcontextprotocol/tasks, Beta): a task-based generate_sales_report tool starts a Workflow instance for the signed-in user (carrying the tenant envelope) and returns a task handle right away (the Workflow instance ID, checked against the caller's company); tasks/get reads the task's status and progress (working, input_required, completed, failed or cancelled, mapped from the Workflow instance and the run's saved state) and, once the report is saved, returns it as the task's result; cancelling the task terminates the Workflow run. A report covers a period of whole months; when the period covers more than 12 months, the task moves to input_required with an elicitation form that states the size (months and orders) and asks the user to confirm; the Workflow waits for the answer with step.waitForEvent and continues or cancels when the client answers with tasks/update. The answer is accepted only from the same company and user who started the task, and only if that user is still a member of the company when it arrives; a task whose user was removed while it waited is cancelled with a clear reason. Every tasks/get, tasks/update and cancel checks the task belongs to the caller's company, so another company's task ID reads as not found. Publishing still needs an admin's approval, as in step 13. start_sales_report, get_report_status and approve_report stay as the fallback for clients without Tasks support, on the same runs. A TaskStatus MCP Apps widget shows progress and then the finished report. Tests: cross-tenant (tasks/get, tasks/update and cancel refuse another company's task IDs), cancelling a task terminates its Workflow run, removing the user while the task waits in input_required cancels it instead of continuing, a confirmed long report completes and a declined one is cancelled. Live: deploy as learn-mcp-step-14, record the Tasks extension's client support (claude.ai, ChatGPT) from the client support matrix in NOTES.md; claude.png and chatgpt.png showing a report task running and finishing (or the fallback tools plus a support note where a client lacks Tasks); NOTES.md with the live URL first, Reflection last (the learner's own words).")

## Response snapshot

- Read step 14's README except its Practice questions (lines 127 to 227, never opened), and step 13's spec and checklist for the format.
- Skipped `create-new-feature.ps1`, because it runs `git checkout -b`. The feature folder `specs/step-14-tasks/` was made by hand, on main, as for step 13.
- Wrote spec.md with nine user stories:
  - P1: a report task at once; following it to the result; a long report asks first; only the starter answers, and only while still a member; cancelling stops the job; tasks stay inside their company.
  - P2: the step 13 tools as the fallback; the TaskStatus screen.
  - P3: live in Claude and ChatGPT.
  - The spec also has twelve edge cases, FR-001 to FR-029, five key entities, SC-001 to SC-008, and the assumptions, dependencies and out-of-scope items.
- Defaults taken without asking, and listed under Assumptions:
  - members start and read tasks, only the starter answers, and the starter or an admin cancels;
  - a period of whole months from January 2000, at most 24 months, with the current year to date by default;
  - a question for a period of more than 12 months, with a 24-hour window;
  - the task completes when the report is saved, and approval follows as in step 13;
  - only starting counts against the change limit.
- checklists/requirements.md: every item passed in one pass.

## Outcome

- ✅ Impact: step 14's requirements are written and ready for the plan.
- 🧪 Tests: none at this stage.
- 📁 Files: as listed.
- 🔁 Next prompts: /sp.plan for step 14. It must read the Tasks extension's current docs and the installed SDK before choosing the design.
- 🧠 Reflection: deciding when a task is "completed" (once its report is saved, before approval) settles both how its status maps from the run and what its result holds.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): spec quality checklist PASS.
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
