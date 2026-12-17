# Step 19: Generative UI: An Intent-Driven Sales Dashboard

**Live MCP server (production):** https://learn-mcp-step-19.yaseen-fde3.workers.dev/mcp

Step 19 isn't a milestone, so it has no defence video.

## What was built

Step 19 is a copy of step 18 with one new tool and a fifth screen. It runs on production only and was
released as 1.1.0, then 1.1.1 with two fixes ([CHANGELOG.md](./CHANGELOG.md)).

- **`show_sales_dashboard`**, read-only, for any member. The model picks 1 to 6 approved parts (key
  figures, sales by month, top products, top customers, the latest orders, a forecast, the person's own
  draft and latest import, and the latest sales report) and a period: a preset (this month so far, last
  month, this quarter so far, last quarter, this year so far, the last 12 full months, all time) or a
  range of months. The server fills every part with live data for the signed-in company only.
  [DASHBOARD.md](./DASHBOARD.md) maps ten intents to tools, skills and widgets.
- **A widget library** in `widgets/lib/`: `Panel`, `KpiCards`, `DataTable`, `BarChart`, `Field` and
  `ReportSummary`. The dashboard is built from it, and the four older screens (orders table, sales
  chart, order form, task status) use it too and look as they did before.
- **The dashboard screen:** the parts in the order the model chose, each under its own heading; the
  period and currency in the header; key figures with the change and an arrow; a table under every
  chart; dashed, labelled forecast bars; and a period choice that calls the tool again from the screen,
  so a person can look at another period without sending a message.
- **The forecast:** a straight line fitted by least squares through up to 12 months ending with the
  period, 1 to 6 months ahead, described on the screen as a trend, not a promise.
- **Skill and descriptions:** `monthly-sales-review` 1.1.0 opens the month's dashboard, then its
  orders, and `get_sales_summary`'s description points to the dashboard for several views at once.
- **Evals:** [evals/dashboard-intents.json](./evals/dashboard-intents.json) has 20 prompts (10 from the
  manager, 10 from staff), each with the expected tool, widget, arguments and parts, scored by
  [evals/dashboard-score.ts](./evals/dashboard-score.ts). D01 to D13 need the dashboard; D14 to D20 are
  better served by a fixed screen or none.
- **Isolation:** [scripts/isolation-live.ts](./scripts/isolation-live.ts) now also compares both
  companies' dashboards for this month, before and after it places an order in company A.
- **CI:** [.github/workflows/step-19-tests.yml](../.github/workflows/step-19-tests.yml) runs the tests,
  the architecture check and the production build on every push.

## Results of the 20 prompts

Each prompt ran in a new conversation on production 1.1.0 on 14 December 2026:

- **claude.ai:** Pro plan, Haiku 5.5, Medium effort, Auto mode, with my other Stockroom connectors off
  during the pass.
- **ChatGPT:** Free plan, with the plugin chosen through **Try in chat**.

Claude Code typed every prompt and answered every approval, through Playwright, in the browser where I am
signed in to both apps. I didn't type them myself. (Added on 17 December 2026: this page didn't say so, and
called one check "by hand".)

Every call was checked in the server's log (the `tool.audit` and `dashboard.shown` lines in Workers
Observability), because ChatGPT doesn't show a tool's arguments. [TEST-PLAN.md](./TEST-PLAN.md)
section 6 has the full table and notes.

| ID | Intent | claude.ai | ChatGPT |
| --- | --- | --- | --- |
| D01 | How did we do last quarter? | ✓ dashboard: key figures, sales by month, top products, top customers | ✓ the same, plus the latest orders |
| D02 | This year so far: numbers, trend, best sellers | ✓ dashboard, 2026-01 to 2026-12 | ✓ dashboard, this year so far |
| D03 | Biggest customers and best products, July to September | ✗ `get_sales_summary` twice | ✗ `get_sales_summary` twice |
| D04 | Revenue over the next six months | ✓ dashboard with a 6-month forecast | ✓ dashboard with a 6-month forecast |
| D05 | One board screen for the last 12 months | ✓ all 5 parts | ✓ all 5 parts |
| D06 | This quarter against last quarter | ✗ `get_sales_summary` | ✓ dashboard, this quarter so far |
| D07 | Monthly sales review for November 2026 | ✓ dashboard (key figures, top products, forecast), then `list_orders` | ✓ dashboard for 2026-11 |
| D08 | Monday check-in | ✓ key figures, latest orders, latest report | ✗ `list_orders`, then a dashboard without the latest orders |
| D09 | This month so far, with the latest orders | ✗ `list_orders` and `get_sales_summary` | ✓ dashboard |
| D10 | My draft and my latest import together | ✗ `view_draft` and `get_import_status` | ✓ dashboard |
| D11 | Sales since we started | ✗ `get_sales_summary` | ✓ dashboard, all time |
| D12 | Last month's top products and customers side by side | ✓ dashboard | ✓ dashboard |
| D13 | Last quarter by month, with a forecast | ✓ dashboard, 3 months ahead | ✓ dashboard, 3 months ahead |
| D14 | Best-selling products last month | ✓ `get_sales_summary` | ✗ `answer_business_question` (right products, as text) |
| D15 | Revenue by customer, January to November | ✓ `get_sales_summary` | ✓ `get_sales_summary` |
| D16 | Customer 7's October orders | ✓ `list_orders` | ✓ `list_orders` |
| D17 | Open the order form | ✓ `open_order_form` | ✓ `open_order_form` |
| D18 | A sales report for April to September | ✓¹ `generate_sales_report` | ✓¹ `generate_sales_report` |
| D19 | Is the latest report finished? | ✓² `get_report_status` | ✓² `get_report_status` |
| D20 | What's in my draft? | ✓ `view_draft` | ✓ `view_draft` |

**Totals:** claude.ai 15 of 20 (8 of the 13 dashboard intents and all 7 fixed-screen ones); ChatGPT 17
of 20 (11 of 13 and 6 of 7).

1. D18: both clients called the right tool, and the server refused it with `needs_tasks`, because
   neither client declares the Tasks extension. So no task status screen appeared, and both wrote the
   report from `get_sales_summary` instead.
2. D19: the right tool, but production has no report run yet, so it answered that there is none.

If D18 and D19 also had to show the task status screen, the totals would be 13 and 15.

**The dashboard screen in both clients:**

- The parts appeared in the model's order. For example, D04 in claude.ai showed sales by month, the
  forecast, then key figures.
- The arrows, the tables and the dashed forecast bars all appeared as designed.
- The text answers carried the same figures as the screen.
- Choosing another period on the screen showed the same parts for that period without a new message.
  claude.ai switched D13 from last quarter to the last 12 months; ChatGPT switched D01 from last quarter
  to last month, and took 10 to 15 seconds to update.

## Where generative UI worked, and where a fixed UI would have been better

### Where it worked well

- **One screen for a question with several views.** "Build me one screen for the board meeting" (D05)
  became one call and one screen of five parts, where fixed screens would have needed five calls and
  five widgets. D01, D02, D12 and D13 were the same: the parts the model chose matched the question.
- **The person's own words for time.** "Last quarter", "this year so far", "the last 12 months",
  "this quarter" and "since we started" became the right months. The header names the period, so it's
  clear what the numbers cover.
- **Changing the period on the screen.** Looking at another period costs no new message and no model
  turn, and it keeps the parts the model chose.
- **The forecast shown with the actual months.** The dashed bars continue the real ones. Both clients'
  answers repeated the screen's warning that it is a trend, not a promise.
- **Isolation by construction.** The model chooses only which approved parts to show, never the data
  or the company, so a generated screen can't show another company's numbers.

### Where a fixed UI was better, or would have been

- **Questions with one view.** "Which products sold best last month?" (D14), customer 7's orders (D16),
  the order form (D17) and the draft (D20) are each one view, and a fixed screen answers them fully. The
  sales chart has its own switch to group by customer or product (D15), and the orders table pages.
  Both clients mostly chose the fixed screen here, which is what I wanted: a dashboard would add
  nothing.
- **Two-part questions.** For D03 (the biggest customers and the best products in one quarter) both
  clients made two sales charts instead of one dashboard. The eval counts it as a miss, but two fixed
  charts answer it well. The line between "one screen" and "two fixed screens" is fuzzy for two-part
  questions.
- **claude.ai's choices.** Haiku 5.5 chose the fixed tools for D06, D09, D10 and D11, where ChatGPT
  used the dashboard. When a question names one view at a time, claude.ai's model goes to the tool it
  knows for that view.
- **Splitting a screen.** In D08 ChatGPT fetched the newest orders with `list_orders` and left them
  off the dashboard, so the check-in became two screens.
- **A second copy of the screen.** For D05 claude.ai also built its own artifact, "Board sales review",
  a static copy beside the live dashboard. It doesn't change when the period does. For a meeting that
  happens every month, a fixed board screen would be more predictable.
- **A month in progress.** "This month so far" is compared with whole months, so early in a month
  everything is "down". Company B's dashboard showed "down 100%" with no sales yet. The screen says the
  period isn't over, but a fixed month-to-date screen that compares the same days of last month would be
  clearer.
- **A forecast from a past period.** D13's forecast starts after last quarter, so it projects October
  and November, which already have actual sales. claude.ai's answer pointed this out. A fixed forecast
  screen would always start from the latest full month.
- **Work that needs Tasks.** The task status screen (D18) depends on the client supporting the Tasks
  extension, and neither does yet. A fixed screen can't fix that: generative UI can only offer what the
  client supports.
- **Speed.** A full dashboard is several queries. Calls from ChatGPT took 3 to 6 seconds on the
  server, against under half a second from claude.ai. ChatGPT reaches the Worker through Asia, and Neon
  is in the US East region. A single fixed screen asks for less.

## Tenant isolation

- **The live script.** `npm run isolation:production` passed all 23 cross-tenant checks on
  14 December, 3 of them new in this step. As the staff member, it placed order #1201 in company A
  (customer 7, one P-02, PKR 1,450). Company A's dashboard for this month then counted and listed it,
  company B's was unchanged and didn't list it, and the staff member's dashboard showed company A's
  figures. All 23 passed again on 15 December, after 1.1.1 went live (order #1202).
- **In both clients, as company B's admin.** This month's dashboard in claude.ai (07:55 UTC) and in ChatGPT
  (08:51 UTC) showed revenue PKR 0.00, no orders and no #1201. Company A's, at 08:36 UTC (D09 in
  ChatGPT), showed #1201's PKR 1,450.
- **How the server enforces it.** No input names a company or a person. The sales parts run in one
  `withTenant` read transaction under row-level security. The draft comes from the caller's own
  Durable Object, and the latest import is only the caller's ([DASHBOARD.md](./DASHBOARD.md)).

## Decisions, deviations and lessons

- **Production only.** The Cloudflare account had room for only two more Hyperdrive configurations,
  and a staging environment would have needed two of its own. Step 18 keeps its staging.
- **No Claude API key**, so `npm run evals -- --set dashboard` hasn't run through the API. The dry run
  passes: all 20 prompts' tools are in production's tool list (29 tools for the manager and for
  staff). The manual pass above is this step's measurement.
- **Queues.** The first deploy (`npm run secrets:production`) failed: the deploy doesn't create the
  four queues, and they didn't exist yet. I created them with `cf queues create` and added that step to
  [RELEASE.md](./RELEASE.md).
- **A test pinned to a version.** Step 18's `test/events/extension.test.ts` expected version 1.0.0 in
  `serverInfo`, so it failed from step 18's release 1.0.1 on. Step 19's copy reads `SERVER_VERSION`
  instead, and since 17 December 2026 step 18's does too.
- **Two gaps the full test run found, fixed in 1.1.1.** Before tagging the step, all 125 Workers test
  files ran, and one test failed: `show_sales_dashboard` had no row in step 16's scope table, so it
  asked for every scope, `company:admin` included. The other lists kept per tool showed a second gap:
  its answers didn't end with step 16's note that names and other stored text are data, not
  instructions. 1.1.1 adds both, with a test of the note, and has been live since 15 December
  (`npm run version:production`: 20 of 20 answers from 1.1.1). The 20 prompts above ran on 1.1.0. Both
  clients' tokens hold all three scopes, so for them 1.1.1 only adds the note.
- **No CI run.** GitHub has started no workflow run on this fork since 13 December, although step 19's
  workflow is active: step 18's push on 14 December and step 19's got none. The tests ran on my
  computer instead: the whole suite before the fix, then on 1.1.1 the files it touches, the contract
  and cross-tenant tests, and the widget and build tests.
- **The local test database.** The tests read the git-ignored `.env.test` (the local test Postgres's
  port and binaries), so it doesn't come with a copy of the code. It was copied from step 18 separately.
  On this 4 GB computer the suite runs three files at a time.
- **ChatGPT.**
  - The first D01 attempt ended in "Network error" twice, although the server had answered. A new
    conversation from the plugin's **Try in chat**, which also picks the plugin, worked.
  - To switch people: **Uninstall** in the plugin's settings, clear the server's cookies, then
    **Connect** on the plugin page. Without clearing the cookies, the sign-in reuses the last person.

## Screenshots

- [claude.png](./claude.png): claude.ai with two intents and two different dashboards.
  - D01, the manager: "How did we do last quarter?" Key figures, sales by month, top products and top
    customers.
  - D13, the staff member: last quarter's sales by month with a forecast, the forecast months dashed.
- [chatgpt.png](./chatgpt.png): ChatGPT with two intents and two different dashboards.
  - D01, the manager: five parts, including the latest orders.
  - D04, the manager: the six months ahead as dashed bars after the last 12 months.

## Reflection

- **What I learned:** I learned to let the model build the screen from approved parts while the server
  decides the data and the company, so generative UI stays safe for every tenant.
- **What was hard, and how I got past it:** ChatGPT hides tool arguments, so I couldn't see what it
  asked for; reading the server's audit and dashboard log lines after each prompt solved it.
- **What I will learn next on my own:** Next I will learn how to charge for the server with Stripe
  plans and usage limits.

