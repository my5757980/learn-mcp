# Implementation Plan: Step 19, Generative UI: An Intent-Driven Sales Dashboard

**Spec**: [spec.md](./spec.md)

## Technical context

- Step 18's server, copied: TypeScript, `createMcpHandler` with MCP SDK v2, MCP Apps screens built
  with React and Vite into single-file `ui://` resources (`scripts/build-widgets.ts`), Neon through
  Hyperdrive with row-level security, Durable Objects, Queues, Workflows, the Cloudflare CLI.
- Sample data runs from 2025-12-01 to 2026-11-30, so "last quarter", "last month" and a forecast from
  the last 12 full months all have data today (2026-12-14).
- A 4 GB computer: tests in small batches, one run at a time.

## Key decisions

1. **Production only.** Cloudflare account 3 has 8 of its 10 Hyperdrive configurations; staging
   would need two more, and steps 16 to 18 must stay live while graded. `environments.ts` keeps its
   shape (one table, `NOT_CREATED` until a resource exists) with dev and production only; the npm
   scripts lose `:staging`, and RELEASE.md describes a production-only release with a gradual
   rollout as the first real check. Neon `learn-mcp-2` gets `step-19` (from `step-18`) and
   `step-19-dev` (from `step-19`, so `step-18-dev` stays a leaf that can be deleted later): 10 of 10
   branches.
2. **An "approved parts" screen** (book lesson 20.10). One new tool, `show_sales_dashboard`, takes a
   period and a list of 1 to 6 parts from a fixed list, and the server fills each part with live data
   inside one tenant transaction. The model designs the screen; it can only pick parts the server
   offers, it never writes markup, and no part takes a company or a person. The parts:
   `kpis` (revenue, orders, units and average order, each against the previous period of the same
   length), `sales_by_month` (chart), `top_products` and `top_customers` (tables), `recent_orders`
   (table), `forecast` (chart), `my_draft` (the caller's Durable Object), `my_latest_import` (the
   caller's latest queue import) and `latest_report` (the company's latest Workflow run).
3. **Periods.** A preset (`last_month`, `this_month`, `last_quarter`, `this_quarter`,
   `year_to_date`, `last_12_months`, `all_time`) or `from_month` and `to_month`, resolved against
   the current month in UTC by one pure function, so tests pass a fixed date. The answer always says
   the months it covers.
4. **Forecast.** A straight-line trend (least squares) over up to the last 12 full months with sales,
   projected 1 to 6 months ahead (default 3), never below zero, worked in whole cents. The method and
   the months it used are part of the answer. No library and no AI.
5. **The widget library** (`widgets/lib/`): `Panel` (title, note, empty and error states), `KpiCard`,
   `DataTable`, `BarChart`, `FormField` and `ReportSummary`, one stylesheet and one set of props
   names. The existing screens are rebuilt on it (orders table, sales chart, order form, task status)
   and the new `dashboard` screen composes it. Text from the data is React text only (lesson 20.7);
   every action goes through the host's `callServerTool`, as the signed-in person (lesson 20.4).
6. **Descriptions choose the screen.** The tool and screen descriptions say when each fits: one
   question about one list or grouping goes to the existing tool; an overview, a comparison of
   several views, a forecast or "my day" goes to `show_sales_dashboard` with the parts it needs. The
   `monthly-sales-review` skill opens the month's dashboard (`kpis`, `sales_by_month`,
   `top_products`, `top_customers`) before writing the review.
7. **Evaluation.** `evals/dashboard-intents.json` holds 20 prompts with the expected tool, screen
   and parts; `scripts/evals.ts -- --set dashboard` scores them through the Claude API when there
   are credits, and has a dry run. Without credits the 20 prompts are run by hand in claude.ai and
   ChatGPT (TEST-PLAN.md section 6) and the results recorded.
8. **Version 1.1.0**: a new tool and screen, nothing renamed (CHANGELOG.md).
9. **CI**: `.github/workflows/step-19-tests.yml` runs the typecheck, the architecture check, the
   tests and the production build on every push to step 19; deploys stay manual (RELEASE.md). It is
   committed on its own, apart from the code it checks.

## Interfaces

- `show_sales_dashboard` input (strict, no free text): `parts` (1 to 6 unique names from the list),
  `period` (preset, default `last_12_months`) or `from_month` and `to_month` (`YYYY-MM`), and
  `months_ahead` (1 to 6, forecast only).
- Output: `{ title, period: { from_month, to_month, preset, label }, currency, parts: Part[] }`, each
  part `{ kind, title, ... }` with its own small data; lists at most 5 rows, charts at most 24 bars.
  A part whose source can't be read (the draft's Durable Object) is `{ kind: "unavailable", part,
  title, message }`, and the other parts still show.
- Errors: a recoverable message for an unknown or repeated part, a month range the wrong way round,
  or a range over 24 months; a part whose source fails says so in its own panel, and the others
  still show.

## Files

- `src/dashboard/catalog.ts`, `periods.ts`, `forecast.ts`, `schema.ts`, `parts.ts`, `text.ts`;
  `src/tools/show-sales-dashboard.ts`;
  `src/server.ts`, `src/widgets/resources.ts`, `scripts/widget-bundles.ts`.
- `widgets/lib/*`, `widgets/dashboard/*`, and the four screens moved onto the library.
- `src/skills/monthly-sales-review/SKILL.md`; `src/tools/get-sales-summary.ts` (one sentence).
- Tests: `test/dashboard/*`, `test/widgets/dashboard-view.test.ts`, tool counts.
- `DASHBOARD.md` (the ten intents), `evals/dashboard-intents.json`, `TEST-PLAN.md`, `CHANGELOG.md`,
  `NOTES.md`.

## Risks

- **Client support for widgets differs.** Every part also has a text summary, so the answer stands
  without the screen.
- **The model picks the wrong tool.** The descriptions name the boundary, and the evaluation
  measures it in both clients.
- **Resource limits.** Hyperdrive 10 of 10 and Neon 10 of 10 after this step: step 20 must first
  delete a dev branch (`step-18-dev`), with the learner's OK.
