---
id: 116
title: Plan step 09 generative UI
stage: plan
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-09-generative-ui-mcp-apps
branch: main
user: Muhammad Yaseen
command: /sp.plan
labels: ["step-09", "mcp-apps", "react", "vite", "plan"]
links:
  spec: specs/step-09-generative-ui-mcp-apps/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-09-generative-ui-mcp-apps/plan.md
 - specs/step-09-generative-ui-mcp-apps/research.md
 - specs/step-09-generative-ui-mcp-apps/data-model.md
 - specs/step-09-generative-ui-mcp-apps/contracts/mcp-tools.md
 - specs/step-09-generative-ui-mcp-apps/contracts/screens-and-ci.md
 - specs/step-09-generative-ui-mcp-apps/quickstart.md
tests:
 - none (plan); the constitution check passed before and after design
---

## Prompt

specs/step-09-generative-ui-mcp-apps/spec.md (step 09 on main, no feature branch; same approach as step 08's plan)

(Run by Claude as part of the learner's "haaaa karoo jaldiee karoooo orr phirr step o nine shuruu
karnaa karo jaldieee".)

## Response snapshot

Planned step 09 without setup-plan.ps1 or update-agent-context.ps1 (it rewrites CLAUDE.md). Checked
the MCP Apps SDK: @modelcontextprotocol/ext-apps 2.0.4 peers on MCP SDK v2, so its registerAppTool,
registerAppResource and React hooks fit step 08's server. Chose Vite 8.4.1 (the copy Vitest already
uses) with vite-plugin-singlefile to build each screen into one HTML file, embedded in the Worker
through a git-ignored generated module with a 500 KB budget and a content hash in each ui:// address;
one shared, import-free module for the order rules; screen tests in a second Vitest config in Node
with react-dom/server; a new read-only open_order_form tool; updateModelContext (or sendMessage) to
tell the model about an order made in the form. Wrote research R1 to R13, the data model, two
contracts and the quickstart with twelve prompts for the live checks.

## Outcome

- Impact: step 09 planned; the constitution check passes on all seven gates.
- Tests: none yet.
- Files: see above.
- Next prompts: /sp.tasks for step 09.
- Reflection: the vendored skill shows SDK v1 imports and start-up file reads that a Worker can't do;
  the ext-apps docs for v2 and a build-time module avoid both.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): constitution check PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
