---
id: 115
title: Sync fork and specify step 09
stage: spec
date: 2026-12-07
surface: agent
model: claude-opus-5-5
feature: step-09-generative-ui-mcp-apps
branch: main
user: Muhammad Yaseen
command: /sp.specify
labels: ["step-09", "mcp-apps", "generative-ui", "spec", "git"]
links:
  spec: specs/step-09-generative-ui-mcp-apps/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - specs/step-09-generative-ui-mcp-apps/spec.md
 - specs/step-09-generative-ui-mcp-apps/checklists/requirements.md
tests:
 - none (specification); the quality checklist passed on the first pass
---

## Prompt

haaaa karoo jaldiee karoooo orr phirr step o nine shuruu karnaa karo jaldieee

(The answer to "Step 09 se pehle fork ko bootcamp se sync kar doon? Bootcamp mein step 09 ki ek nayi
video aayi hai." Claude then ran /sp.specify with this description: "Step 09 of the learn-mcp
bootcamp: step-09-generative-ui-mcp-apps (Generative UI with MCP Apps). Copy step 08 into
step-09-generative-ui-mcp-apps as its own Worker learn-mcp-step-09 with its own resources (AGENTS.md
"Copying a step"). Add React widgets bundled as self-contained ui:// resources with the standard
@modelcontextprotocol/ext-apps APIs only (nothing Claude- or ChatGPT-specific): an OrdersTable linked
to list_orders, a SalesChart linked to get_sales_summary, and an OrderForm that calls create_order
back through the host. A build:widgets script runs before deploy. Tool and widget descriptions let
the model pick the table, chart or form from what the user asks, and every tool still returns a text
answer behind the screen. Widgets show only the signed-in company's data, and every tool a widget
calls re-checks the caller's company. Respect payload size, theming and accessibility. Deploy and
test in Claude and ChatGPT. Source: step-09-generative-ui-mcp-apps/README.md (never its practice
questions, lines 129-229).")

## Response snapshot

Synced the fork: fetched the bootcamp's main (one new commit, a video link in the step 09 and 19
READMEs), merged it with a merge commit (62c7ed4, no conflicts) and pushed it to the fork's origin.
Read the step 09 README except its practice questions, and step 08's list_orders, get_sales_summary
and create_order. Wrote the spec on main without a feature branch (create-new-feature.ps1 not run):
eight user stories (the orders table and tenant isolation first; the chart, the order form and the
model's choice next; the text answer behind every screen, fit to the chat, and live in both clients
last), 25 requirements, eight success criteria, and defaults instead of questions, among them a new
read-only tool, open_order_form, that fills the form with the company's customers and products.

## Outcome

- Impact: step 09 specified; the fork has the bootcamp's latest main.
- Tests: none yet.
- Files: spec.md and checklists/requirements.md.
- Next prompts: /sp.plan for step 09.
- Reflection: the form needs the company's customers and products, and no step 08 tool lists them,
  so the spec adds one read-only tool instead of a form of free-text fields.

## Evaluation notes (flywheel)

- Failure modes observed: none.
- Graders run and results (PASS/FAIL): spec quality checklist PASS.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): none
