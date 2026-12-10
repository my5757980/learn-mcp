---
id: 144
title: Step 13 spec for Workflows
stage: spec
date: 2026-12-09
surface: agent
model: claude-opus-5-5
feature: step-13-cloudflare-workflows
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-13", "workflows", "spec", "authority-at-run-time", "tenancy"]
links:
  spec: specs/step-13-cloudflare-workflows/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-13-cloudflare-workflows/spec.md
 - specs/step-13-cloudflare-workflows/checklists/requirements.md
 - history/prompts/step-13-cloudflare-workflows/144-step-13-spec.spec.prompt.md
tests:
 - none (spec stage); the spec quality checklist passed on the second pass
---

## Prompt

haaaaa

(The learner's yes to "Tab tak step 13 ki spec shuru karun? Haan ya nahi?". Claude then ran /sp.specify with this description: "Step 13 of the learn-mcp bootcamp: Durable Jobs with Cloudflare Workflows (step-13-cloudflare-workflows/, feature dir specs/step-13-cloudflare-workflows/). Copy step 12 into step-13-cloudflare-workflows/ per AGENTS.md "Copying a step" (Worker learn-mcp-step-13, its own D1, KV, Hyperdrive configs, queues renamed to step 13, Neon branch step-13 from step-12). Add a generate_sales_report Workflow, defined and bound in the same Worker that serves /mcp: it reads a year of the company's Neon orders in pages, computes totals by month, product and customer, saves the finished report to a new reports table in Neon owned by the user (forced row-level security, org_id), then a final publish step waits for an approval event with step.waitForEvent and a sensible timeout. Three tools: start_sales_report (creates a Workflow instance for the signed-in user, carries the step 7 tenant envelope as params, returns a run ID right away), get_report_status (current step, any error and, when finished, a short summary; only the caller's own company's runs), approve_report (admin only; sends the approval event to the caller's company's run). Right before publishing, the Workflow re-checks in the database that the approver is still an admin and the run's starter is still a member; if not, the run ends as refused with a clear reason. Every step idempotent and safe to retry; every query through the tenant router. Tests: cross-tenant (status and approval refuse another company's runs), a demotion between approval and publish leaves the report unpublished, a failed step retried. Live: deploy on the second free Cloudflare account, claude.png and chatgpt.png showing a report started, checked until it finishes, and approved; NOTES.md with the live URL first, Reflection last (the learner's own words).")

## Response snapshot

- Read the step 13 README except its Practice questions (lines 123 to 223 were never opened).
- No feature branch and no create-new-feature script, as in steps 1 to 12: work stays on main.
- Wrote spec.md: 8 user stories (start, status, approval and publish, the re-check before publishing, retries and resume, tenant isolation, expiry, live), edge cases, FR-001 to FR-025, 4 entities, SC-001 to SC-008, assumptions, dependencies and out of scope.
- Defaults under Assumptions: members start and admins approve (an admin may approve their own), status for the company's runs, calendar years from 2000, revenue as quantity times the recorded line price (checked against src/sales/questions.ts), a 7-day approval window, approval only once the report is saved, a few tries per step, the free plan's limits verified by the plan.
- Checklist: all items pass; the first pass fixed one wrong requirement reference (FR-016 to FR-018).

## Outcome

- ✅ Impact: step 13's requirements are ready for /sp.plan.
- 🧪 Tests: none at spec stage.
- 📁 Files: spec.md, checklists/requirements.md, this PHR.
- 🔁 Next prompts: /sp.plan for step 13 (the copy of step 12, Workflow docs from Context7, the reports migration).
- 🧠 Reflection: the README's re-check wording ("the run's starter is still a member") settles who may start a report.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): spec quality checklist PASS.
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
