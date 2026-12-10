---
id: 145
title: Step 13 plan for Workflows
stage: plan
date: 2026-12-09
surface: agent
model: claude-opus-5-5
feature: step-13-cloudflare-workflows
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-13", "workflows", "plan", "authority-at-run-time", "tenancy"]
links:
  spec: specs/step-13-cloudflare-workflows/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-13-cloudflare-workflows/plan.md
 - specs/step-13-cloudflare-workflows/research.md
 - specs/step-13-cloudflare-workflows/data-model.md
 - specs/step-13-cloudflare-workflows/quickstart.md
 - specs/step-13-cloudflare-workflows/contracts/mcp-tools.md
 - specs/step-13-cloudflare-workflows/contracts/sales-report-workflow.md
 - history/prompts/step-13-cloudflare-workflows/145-step-13-plan.plan.prompt.md
tests:
 - none (plan stage)
---

## Prompt

/sp.plan haaaaa

## Response snapshot

- Read the Workflows docs through Context7 (limits, pricing, retries, waitForEvent, sendEvent buffering, instance status, create options, wrangler binding, the Vitest test APIs), and step 12's plan, quickstart, schema and helpers.
- No setup-plan script and no update-agent-context (it rewrites CLAUDE.md), as in steps 1 to 12.
- research.md R1 to R16: free-plan limits dated 2026-12-09 (1,024 steps, 10 ms CPU per step, 1 MiB results, 3,000 steps a day, 3-day retention, waitForEvent up to 365 days); Workflow learn-mcp-step-13-sales-report (binding SALES_REPORT, class SalesReportWorkflow); instance ID <orgId>-<runId>; params = envelope + run ID + year, Zod-checked; steps start run, read orders page n (500 orders, summed in SQL in cents), compute totals, save report, wait for approval (7 days), publish report or record expiry, record failure; retries 3 at 10 s exponential, 2-minute timeout; Neon as the record; approval claimed in Neon then sent; roles read under the row lock right before publishing; the Vitest introspection APIs for tests.
- data-model.md: sales_reports and sales_report_lines with forced row-level security, the seven states and their conditional updates, grants without DELETE.
- contracts: the three tools (inputs, outputs, errors, hints) and the Workflow's steps with why each is safe to run again.
- quickstart.md: copy, tests, local look, live setup after one yes, client checks, NOTES.md.
- Constitution gates G1 to G7 pass before and after design.

## Outcome

- ✅ Impact: step 13's design is ready for /sp.tasks.
- 🧪 Tests: none at plan stage; the test files are named in the plan.
- 📁 Files: plan, research, data model, quickstart, two contracts.
- 🔁 Next prompts: /sp.tasks for step 13; ADR suggestion for reports on Workflows with Neon as the record.
- 🧠 Reflection: step 12's review lesson (read the role under the lock, right before the write) is designed in from the start here.

## Evaluation notes (flywheel)

- Failure modes observed: the docs give the instance ID's length limit but not its characters; the plan tests it first and has a fallback.
- Graders run and results (PASS/FAIL): constitution check PASS.
- Prompt variant (if applicable): null
- Next experiment (smallest change to try): null
