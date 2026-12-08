---
id: 124
title: Specify step 10 skills over MCP
stage: spec
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-10-skills-over-mcp
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-10", "skills-over-mcp", "spec", "tenant-isolation"]
links:
  spec: specs/step-10-skills-over-mcp/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-10-skills-over-mcp/spec.md
 - specs/step-10-skills-over-mcp/checklists/requirements.md
tests:
 - Spec quality checklist: every item passed on the first check
---

## Prompt

haaaa

(The learner's answer to "Step 10 shuru karun?". Claude then ran /sp.specify with this description:
"Step 10 of the learn-mcp bootcamp: step-10-skills-over-mcp (Skills over MCP). Copy step 09 into
step-10-skills-over-mcp as its own Worker learn-mcp-step-10 with its own resources (AGENTS.md
"Copying a step"). Serve skills with the Skills over MCP extension (io.modelcontextprotocol/skills)
using MCP SDK v2's @modelcontextprotocol/server/ext/skills: a shared monthly-sales-review skill that
guides the model through get_sales_summary and list_orders, choosing the right screens and writing a
short narrative summary with recommendations, kept in a versioned folder next to the tools; and a
per-company company-playbook skill built for the caller's company from its settings in Neon (sales
targets, product terms, sign-off steps), from the step 7 tenant context, never a company ID from
input. An admin-only update_company_playbook tool with tight length limits stores those settings as
plain data; the skill renders them as quoted data under a clear heading, never as instructions.
Per-company skill lists and contents are returned with cacheScope private, and the playbook's file
digests change whenever its settings change, so clients ask for approval again. Tests: one company
never sees another company's playbook through skills/list, skills/get or resources/read, and a
member can't call the admin tool. Review tool descriptions against the skills (procedures that span
tools move into the skill; per-call rules stay in descriptions). Deploy, then test in claude.ai and
ChatGPT as users of two companies, and record each client's support status in NOTES.md. Step 10 is a
milestone: its project defence video is the learner's own.")

## Response snapshot

Checked first that the fork was in step with the bootcamp: 0 commits behind upstream, so no sync was
needed. Also checked that the installed MCP SDK (2.4.0) ships the skills extension (`ext/skills`).
Read the step 10 README without its Practice questions and its Connector sample exam section. Skipped
the feature-branch script, as on every step (specs live on `main`).

Wrote `specs/step-10-skills-over-mcp/spec.md` with seven user stories:

1. The shared monthly review.
2. Per-company isolation.
3. The admin's playbook tool.
4. Company text kept as data.
5. Fingerprints and approval.
6. Tools versus skills.
7. Live testing with support status.

It also has 23 functional requirements, 9 success criteria, and assumptions for the names, the
playbook's limits, the empty playbook and the new table. No question was needed. The quality
checklist passed on the first check.

## Outcome

- ✅ Impact: step 10 has a spec ready for /sp.plan.
- 🧪 Tests: none run (spec stage).
- 📁 Files: spec.md and checklists/requirements.md.
- 🔁 Next prompts: /sp.plan (research the SDK's skills extension: per-caller sources, cache scope,
  digests), /sp.tasks, /sp.implement.
- 🧠 Reflection: the per-company skill is a tenant-isolation feature first and a prompt second; the
  spec leads with list, get and read isolation.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): spec quality checklist PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): confirm in the plan that the SDK's skill catalog can be
  built per caller, with private cache scope, without writing the protocol handlers by hand.
