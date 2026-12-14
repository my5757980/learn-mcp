# Stockroom's sales dashboard

Step 19 turns Stockroom's sales tools into an intent-driven dashboard. A person asks in plain
language, and the model chooses what to show. For an overview, a comparison, a forecast or the
person's own work in progress, it calls `show_sales_dashboard` and picks the parts and the period. For
a narrow question, it calls the tool that has a screen built for it. The server fills every part with
live data from Neon, for the signed-in company only. The screen draws each part with a widget from a
small library. The model never writes markup.

The design is in [plan.md](../specs/step-19-generative-ui-dashboard/plan.md). This page maps ten
example intents to the tools, skills and widgets they need, and describes the parts and the library.

## How a question becomes a screen

1. The model reads the tool descriptions and, where the client loads skills, the
   `monthly-sales-review` skill. Every description says what the tool shows and when another tool
   fits better.
2. It calls `show_sales_dashboard` with `parts` (1 to 6 approved part names, in the order to show
   them) and a period. The period is either a preset in `period` or `from_month` and `to_month`, and
   covers at most 24 months. With no period, the dashboard shows the last 12 full months.
3. The server checks the input with a strict Zod schema. No input is free text, and none names a
   company or a person: both come from the verified token. The sales parts run in one read
   transaction under row-level security (`withTenant`). The answer carries the structured parts and
   a text version with every number, for clients that show no screen.
4. The dashboard screen draws the parts in the model's order. The person can change the period on
   the screen, which calls the tool again with the same parts.

## Ten example intents

| # | The person says | Tools | Skill | Widgets |
| --- | --- | --- | --- | --- |
| 1 | "How did we do last quarter?" | `show_sales_dashboard`: `period: "last_quarter"`, parts `kpis`, `sales_by_month`, `top_products` | — | Dashboard: KPI cards, a bar chart with its table, a table |
| 2 | "Give me an overview of this year so far." | `show_sales_dashboard`: `year_to_date`, parts `kpis`, `sales_by_month`, `top_products`, `top_customers` | — | Dashboard: KPI cards, a chart, two tables |
| 3 | "Compare this quarter with last quarter." | `show_sales_dashboard`: `this_quarter`, part `kpis` (each figure is compared with the three months before) | — | Dashboard: KPI cards with the change and an arrow |
| 4 | "What will revenue look like over the next six months?" | `show_sales_dashboard`: parts `sales_by_month`, `forecast`, `months_ahead: 6` | — | Dashboard: charts, with the forecast bars dashed and the method in words |
| 5 | "Prepare the monthly sales review for November 2026." | `show_sales_dashboard` for `2026-11` (parts `kpis`, `top_products`, `forecast`), then `list_orders` for the month | `monthly-sales-review`, with `company-playbook` for targets | Dashboard and orders table, then the review in words |
| 6 | "Monday check-in: last month's numbers, the newest orders, and is the report done?" | `show_sales_dashboard`: `last_month`, parts `kpis`, `recent_orders`, `latest_report` | — | Dashboard: KPI cards, a table, a report summary |
| 7 | "Where did I leave off?" | `show_sales_dashboard`: parts `my_draft`, `my_latest_import`, `latest_report` | — | Dashboard: three report summaries, whatever the period |
| 8 | "Chart our revenue by customer for 2026. I may switch it to products." | `get_sales_summary`: `group_by: "customer"` | — | Sales chart (a fixed screen with its own grouping switch) |
| 9 | "List every order customer 7 placed in October 2026." | `list_orders`: `customer_id`, `from_date`, `to_date` | — | Orders table (a fixed screen that pages) |
| 10 | "A walk-in customer wants to order." | `open_order_form`, then `create_order` from the form | — | Order form (built from the library's form fields) |

Intents 1 to 7 need a screen designed for the question, so they use the dashboard. Intents 8 to 10
need one view that the person works with: switching a grouping, paging through orders, or filling in a
form. Their fixed screens already do that, so the dashboard's description sends the model to them.
The same goes for one thing on its own: the draft (`view_draft`) or one report's progress
(`get_report_status`). The latest import has no tool of its own without an import ID, so
`my_latest_import` is the only way to ask for it by name.

## The parts

Each part's `use` text is in [src/dashboard/catalog.ts](src/dashboard/catalog.ts). The tool's
description and input schema are built from it, so what the model reads can't drift from what the
server does.

| Part | Heading | Widget | What it shows | Period |
| --- | --- | --- | --- | --- |
| `kpis` | Key figures | KPI cards | Revenue, orders, units and the average order, each compared with the months just before | Yes |
| `sales_by_month` | Sales by month | Bar chart and table | Each month's revenue, orders and units, with empty months as zero | Yes |
| `top_products` | Top products | Table | The 5 best-selling products by revenue, and how many more sold | Yes |
| `top_customers` | Top customers | Table | The 5 biggest customers by revenue, and how many more bought | Yes |
| `recent_orders` | Latest orders | Table | The 5 newest orders in the period | Yes |
| `forecast` | Forecast | Bar chart and table | 1 to 6 months ahead, from a straight line fitted by least squares through up to 12 months ending with the period | Yes |
| `my_draft` | My draft order | Report | The caller's own draft order, from their Durable Object | No |
| `my_latest_import` | My latest import | Report | The caller's own latest bulk import and its row counts | No |
| `latest_report` | Latest sales report | Report | The company's latest sales report run, and whether the caller started it | No |

If one part can't be read (the draft's Durable Object, for example), it shows a short message and a
reference, and the other parts still show. A company with no sales gets a note on every sales part
instead of empty charts. The forecast says it is a trend, not a promise, and names its method and
months. With fewer than 3 months of history, it says there isn't enough history to forecast.

## The widget library

The library is in [widgets/lib/](widgets/lib/). The dashboard is built only from it, and the four
older screens now use it too, so every screen looks and behaves the same way.

| Component | Props | Used by |
| --- | --- | --- |
| `Panel` | `title`, `note`, `children`: a section with its own heading | Every dashboard part |
| `KpiCards`, `KpiCard` | `cards`: `label`, `value`, and `change` (`text` and `direction`) or null | Dashboard key figures |
| `DataTable` | `caption`, `columns` (`label`, `numeric`, `nowrap`, `cell`), `rows`, `rowKey`, `rowClass`, `footer`, `region`, `boxRef` | Dashboard tables, the sales chart's table, the orders table, the report status lines |
| `BarChart` | `label`, `bars` (`key`, `label`, `short`, `value`, `share`, `forecast`) | Dashboard charts, the sales chart |
| `Field`, `FieldError` | `id`, `label`, `error`, `narrow`, `children` | The order form's fields, the dashboard's period choice |
| `ReportSummary` | `lead`, `facts`, `progress`, `children` | Dashboard report parts, the task status screen |

Theming comes from [widgets/shared/styles.css](widgets/shared/styles.css). It uses the host's colours,
fonts and light or dark mode, and step 19 added no colour of its own. Nothing depends on colour
alone. A change has an arrow (▲, ▼ or ■) as well as a colour, forecast bars are dashed and labelled
"(forecast)", and every chart has a table of the same numbers. Each screen's resource description in
[src/widgets/resources.ts](src/widgets/resources.ts) says what it shows, so a client can tell them
apart.

## Tenant isolation

- No input names a company or a person. The company and the caller come from the verified token.
- The sales parts run in one `withTenant` read transaction, so row-level security limits every query
  to the caller's company.
- `my_draft` reads the caller's own Durable Object (`org:<orgId>:user:<userId>`). `my_latest_import`
  reads only the caller's imports inside the company's transaction. `latest_report` reads the
  company's runs.
- [test/dashboard/show-sales-dashboard.test.ts](test/dashboard/show-sales-dashboard.test.ts) checks
  that another company sees none of the fixture company's names or totals, and that a new company sees
  no sales at all. The cross-tenant suite in [test/tenancy/](test/tenancy/) runs every tool, the
  dashboard included.

## Evaluation

[evals/dashboard-intents.json](evals/dashboard-intents.json) holds 20 realistic prompts, 10 from the
manager and 10 from staff. Each names the expected tool and widget and, for the dashboard, the parts
the screen needs. D01 to D13 expect the dashboard. D14 to D20 expect a fixed screen or none, so the set
also catches a model that builds a dashboard where one view would do.
[evals/dashboard-score.ts](evals/dashboard-score.ts) scores the calls: the tool, the stated
arguments, the needed parts (more are allowed), and the period by the months it means.

- `npm run evals -- --set dashboard --dry-run` checks the set against production's tools for both
  people without calling Claude.
- `npm run evals -- --set dashboard` runs it through the Claude API and writes
  `evals/dashboard-results.md`. It needs an API key with credits.
- The manual pass runs the same 20 prompts in claude.ai and ChatGPT. Its results are in
  [NOTES.md](NOTES.md).
