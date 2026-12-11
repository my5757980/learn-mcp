---
id: 153
title: Step 14 plan
stage: plan
date: 2026-12-10
surface: agent
model: claude-opus-5-5
feature: step-14-tasks
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-14", "tasks", "mcp-tasks-extension", "workflows", "plan"]
links:
  spec: specs/step-14-tasks/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-14-tasks/plan.md
 - specs/step-14-tasks/research.md
 - specs/step-14-tasks/data-model.md
 - specs/step-14-tasks/quickstart.md
 - specs/step-14-tasks/contracts/tasks-extension.md
 - specs/step-14-tasks/contracts/report-task-workflow.md
 - specs/step-14-tasks/contracts/report-tools.md
 - specs/step-14-tasks/spec.md
 - specs/step-14-tasks/checklists/requirements.md
 - history/prompts/step-14-tasks/153-step-14-plan.plan.prompt.md
tests:
 - none (plan stage); the constitution's seven gates passed before research and again after design
---

## Prompt

/sp.plan haa

continue

continue

(The first is the learner's command. The session ran out of context and restarted twice while the
plan was being written; each time the learner typed "continue".)

## Response snapshot

- Skipped `setup-plan.ps1` and `update-agent-context.ps1`: the first expects a feature branch, the
  second rewrites `CLAUDE.md`. The plan files were written by hand in `specs/step-14-tasks/`, on main.
- Read, with the date, before choosing the design:
  - the Tasks extension's specification and schema for version 2026-07-28, from its repository;
  - the extensions client support matrix (its Tasks cells for Claude and ChatGPT carry no text);
  - the installed MCP SDK 2.4.0's code: custom handlers for `tasks/get`, `tasks/update` and
    `tasks/cancel`, the capability declaration, the per-request envelope, the `Mcp-Name` check, that a
    tool may return a task handle (with no output schema), that `McpServer` turns a tool's errors into
    results, and that the SDK client refuses a task handle;
  - Cloudflare's Workflows docs for `terminate()` and `status()`, and the local runtime's `terminate`.
- Wrote research.md (R1 to R15), data-model.md (migration 0018: the period instead of the year, the
  question, progress, cancellation, `updated_at`, new constraints and grants), three contracts, the
  quickstart with the test plan for each client, and plan.md.
- Main decisions:
  - the task handle is the Workflow instance ID `<orgId>-<runId>`; another company's, a malformed and
    an unknown handle all get `-32602` "Task not found.";
  - a 2026 client that didn't declare Tasks gets `-32021` from a small gate before the MCP handler; a
    2025 client gets an error result; both name the fallback tools;
  - a failed build is a completed task with an error result; `failed` only for a job that stopped
    without recording why, as the extension requires;
  - the answer is recorded in Neon, then the event wakes the job, which re-checks the starter in D1
    under the run's lock; no answer in 24 hours ends the task cancelled;
  - cancel: a conditional update, then `terminate()`; `save report` stays conditional, so never both;
  - the TaskStatus screen is linked from `generate_sales_report` and `get_report_status`;
  - no new npm package.
- Updated spec.md where the extension's current version differs: no task list, empty acknowledgements
  for answers and cancels, failed versus completed with an error, `-32021`, and the refusal of a long
  report from a client that can't show forms. The checklist got a note; every item still passes.
- Checked after the restarts: the plan files have no NUL or carriage-return bytes and no invisible
  characters, and git's index is readable.

## Outcome

- ✅ Impact: step 14's design is settled and traced to the README, the spec and the extension's
  current version.
- 🧪 Tests: none at this stage; the plan names each test file.
- 📁 Files: as listed.
- 🔁 Next prompts: /sp.tasks for step 14. Optionally /sp.adr for the Tasks extension's design.
- 🧠 Reflection: reading the extension's current specification before planning changed four spec
  details, and reading the SDK's code showed that a JSON-RPC error can't come from a tool, which is why
  the gate exists.

## Evaluation notes (flywheel)

- Failure modes observed: two context restarts in the middle of the stage; the files written before
  each one were intact.
- Graders run and results (PASS/FAIL): constitution gates G1 to G7 PASS, before and after design.
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
