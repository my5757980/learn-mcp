# Feature Specification: Step 19, Generative UI: An Intent-Driven Sales Dashboard

**Feature folder**: `step-19-generative-ui-dashboard/`
**Created**: 2026-12-14
**Input**: the step 19 README (Stockroom's ask, the six prompts, the submission checklist)

> Stockroom's customers' managers don't want to learn a dashboard. They want to ask "how did we do
> last quarter?" and get the right screen.

## Starting point

Step 18's server (production release 1.0.1): 28 tools, four MCP Apps screens (orders table, sales
chart, order form, task status), the `monthly-sales-review` skill and per-company playbooks, sales
data in Neon, drafts in Durable Objects, imports on a queue and reports in a Workflow. Step 18 had
staging and production; Cloudflare account 3 now holds 8 of its 10 Hyperdrive configurations, so
step 19 deploys **production only** (`learn-mcp-step-19`), with a local development setup.

## User stories

### US1, A new step with its own resources (P1)

The learner copies step 18 into `step-19-generative-ui-dashboard/` so it deploys as
`learn-mcp-step-19` with its own D1, KV, queues, Workflow, Hyperdrive configurations, Neon branch
and secrets, while steps 16 to 18 keep working.

### US2, The dashboard design (P1)

A manager asks in plain language and the model chooses and fills the right widgets with live Neon
data. Ten example intents are mapped to the tools, skills and widgets each one needs.

### US3, A composable widget library (P1)

The widgets become a small library (KPI card, table, chart, form, report) with consistent props and
theming, and descriptions that help the model choose between them.

### US4, Intents wired to the UI (P1)

Each example intent produces the right combination of widgets. The `monthly-sales-review` skill uses
them, and missing tools are added. Widgets draw on everything the server already has: Neon data,
the user's draft order (Durable Object), import status (queue) and report runs (Workflow).

### US5, Evaluation (P1)

Twenty realistic prompts, each with the expected tool and widget, are run in claude.ai and ChatGPT
and the results recorded.

### US6, Retrospective (P2)

NOTES.md says where generative UI worked well and where a fixed UI would have been better.

## Functional requirements

- **FR-001** Every dashboard tool and widget is scoped to the caller's company, which comes only
  from the verified token. No tool takes a company or user ID; cross-tenant tests cover each new
  tool.
- **FR-002** Widgets use only standard MCP Apps APIs (`@modelcontextprotocol/ext-apps`), follow the
  host's theme, and every tool also returns a short text summary for clients that show no widget.
- **FR-003** The library has five parts (KPI card, table, chart, form, report) sharing one set of
  props for title, note, empty and error states, and one stylesheet.
- **FR-004** A dashboard tool lets the model compose a screen from approved parts only (an
  "approved parts" screen, book lesson 20.10): the model picks the parts from a fixed list, the
  server fills them with live data, and the number of parts is capped.
- **FR-005** Read-only tools are annotated `readOnlyHint`; anything that writes keeps its
  confirmation (step 16).
- **FR-006** Text from the data (customer and product names, notes) is shown as text, never as
  markup (book lesson 20.7).
- **FR-007** A widget action runs as the signed-in user, through the host's tool call (book
  lesson 20.4).
- **FR-008** Payloads stay small: lists are capped and paged, and charts carry at most 24 points.
- **FR-009** A sales forecast uses a simple method that the answer names, from monthly totals only.

## Success criteria

- **SC-001** The 20 evaluation prompts pick the expected tool and widget in at least 16 of 20 in
  each client.
- **SC-002** Typecheck, tests (with the cross-tenant suite) and the architecture check pass.
- **SC-003** `/mcp` on `learn-mcp-step-19` works in claude.ai and ChatGPT; `claude.png` and
  `chatgpt.png` each show two different intents producing two different widgets.
- **SC-004** NOTES.md starts with the live `/mcp` URL and ends with the learner's Reflection.

## Constraints

- Production only (Hyperdrive 8 of 10 used); Neon `learn-mcp-2` reaches its 10 branches.
- Secrets and Hyperdrive passwords are set by the learner in their own terminal.
- No Claude API credits: the 20 prompts are run by hand in each client; the eval script also has a
  dry run.
- Bootcamp-owned files stay unchanged; a 4 GB computer, so one test run at a time.

## Out of scope

- Model-generated HTML ("open screens"), A2UI and AG-UI front ends.
- Billing and plans (step 20); a staging environment for step 19.
