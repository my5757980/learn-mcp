---
id: 118
title: Implement step 09 screens and checks
stage: green
date: 2026-12-08
surface: agent
model: claude-opus-5-5
feature: step-09-generative-ui-mcp-apps
branch: main
user: Muhammad Yaseen
command: /sp.implement
labels: ["step-09", "mcp-apps", "react", "widgets", "accessibility", "tdd"]
links:
  spec: specs/step-09-generative-ui-mcp-apps/spec.md
  ticket: null
  adr: null
  pr: null
files:
 - step-09-generative-ui-mcp-apps/scripts/build-widgets.ts
 - step-09-generative-ui-mcp-apps/src/server.ts
 - step-09-generative-ui-mcp-apps/src/widgets/resources.ts
 - step-09-generative-ui-mcp-apps/src/tools/list-orders.ts
 - step-09-generative-ui-mcp-apps/src/tools/get-sales-summary.ts
 - step-09-generative-ui-mcp-apps/src/tools/create-order.ts
 - step-09-generative-ui-mcp-apps/src/tools/open-order-form.ts
 - step-09-generative-ui-mcp-apps/src/sales/order-form-data.ts
 - step-09-generative-ui-mcp-apps/widgets/tsconfig.json
 - step-09-generative-ui-mcp-apps/widgets/shared/styles.css
 - step-09-generative-ui-mcp-apps/widgets/shared/status.tsx
 - step-09-generative-ui-mcp-apps/widgets/shared/tone.ts
 - step-09-generative-ui-mcp-apps/widgets/orders-table/OrdersTable.tsx
 - step-09-generative-ui-mcp-apps/widgets/orders-table/main.tsx
 - step-09-generative-ui-mcp-apps/widgets/orders-table/paging.ts
 - step-09-generative-ui-mcp-apps/widgets/sales-chart/SalesChart.tsx
 - step-09-generative-ui-mcp-apps/widgets/sales-chart/main.tsx
 - step-09-generative-ui-mcp-apps/widgets/sales-chart/bars.ts
 - step-09-generative-ui-mcp-apps/widgets/order-form/OrderForm.tsx
 - step-09-generative-ui-mcp-apps/widgets/order-form/main.tsx
 - step-09-generative-ui-mcp-apps/widgets/order-form/form-state.ts
 - step-09-generative-ui-mcp-apps/test/widget-resources.test.ts
 - step-09-generative-ui-mcp-apps/test/open-order-form.test.ts
 - step-09-generative-ui-mcp-apps/test/contract.test.ts
 - step-09-generative-ui-mcp-apps/test/capabilities.test.ts
 - step-09-generative-ui-mcp-apps/test/list-orders.test.ts
 - step-09-generative-ui-mcp-apps/test/sales-summary.test.ts
 - step-09-generative-ui-mcp-apps/test/create-order.test.ts
 - step-09-generative-ui-mcp-apps/test/query-check.test.ts
 - step-09-generative-ui-mcp-apps/test/tenancy/cross-tenant.test.ts
 - step-09-generative-ui-mcp-apps/test/helpers/mcp-client.ts
 - step-09-generative-ui-mcp-apps/test/helpers/tool-arguments.ts
 - step-09-generative-ui-mcp-apps/test/helpers/screen-types.ts
 - step-09-generative-ui-mcp-apps/test/widgets/ (budget, contrast, paging, orders-table, bars, sales-chart, form-state, order-form)
 - step-09-generative-ui-mcp-apps/NOTES.md
 - .github/workflows/step-09-widgets.yml
 - specs/step-09-generative-ui-mcp-apps/tasks.md
 - specs/step-09-generative-ui-mcp-apps/contracts/mcp-tools.md
 - specs/step-09-generative-ui-mcp-apps/contracts/screens-and-ci.md
tests:
 - Workers suite, 56 files in four sequential runs: 796 tests pass
 - Screen tests (vitest.widgets.config.ts), 9 files: 104 tests pass
 - npx tsc and npx tsc -p widgets: clean (screen-types.ts shown to fail on a wrong type first)
 - Stand-in host with Playwright: every screen at 320 and 760 px, keyboard only, light and dark
---

## Prompt

/sp.implement Start with Phase 1 and Phase 2; cloud resources, secrets and deploys wait for the learner's yes (T036).

(Run by Claude as part of the learner's "haaaa karoo jaldiee karoooo orr phirr step o nine shuruu
karnaa karo jaldieee". After two restarts the learner said "continue", and later "continue" again.)

## Response snapshot

Built tasks T001 to T035 and T044 test first: the screen build (one HTML file per screen, a 500 KB
budget, content-hashed `ui://` addresses), the three screens as resources, `list_orders` and
`get_sales_summary` linked to the orders table and the sales chart, the new `open_order_form` tool and
its order form that records through `create_order` and tells the model, the descriptions that steer
the model, the cross-tenant suite over all three screens, the contrast test, NOTES.md with the twelve
prompts and the sizes, and the step's CI workflow. A local stand-in host (the ext-apps AppBridge,
outside the repo) and Playwright then found and fixed: a dark chat getting a white screen (Vite 8's
CSS minifier rewrote `light-dark()`; the build now sets `cssTarget`), screens wider than a 320 px
chat, the keyboard's focus lost in five places, a date field's calendar stop without a ring, and
long row headings that didn't wrap. Stopped before T036, the one question for the live setup.

## Outcome

- ✅ Impact: step 09 works locally end to end; everything left needs the learner (live setup,
  sign-ins, the two clients, review round 2, the Reflection, the commit).
- 🧪 Tests: 796 Workers tests and 104 screen tests pass; both type checks clean.
- 📁 Files: as listed above; build output, the generated module and `.dev.vars` are git-ignored.
- 🔁 Next prompts: T036 (one question for the live setup), then T037 to T043 and T045 to T052.
- 🧠 Reflection: the unit tests passed while the built screens ignored the host's theme; only
  driving the built files in a real browser showed it, and a test on the built output now guards it.

## Evaluation notes (flywheel)

- Failure modes observed: heredocs dropped backslashes in regexes twice; one test file was first run
  after its code existed, so it was never seen failing.
- Graders run and results (PASS/FAIL): full suite PASS; type checks PASS; keyboard and width checks
  PASS after the fixes.
- Prompt variant (if applicable): none
- Next experiment (smallest change to try): run the stand-in host check on every screen change, not
  only at the end.
