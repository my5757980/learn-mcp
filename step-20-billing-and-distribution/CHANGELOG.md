# Changelog

Every release of this server, newest first: step 18 released 1.0.0 and 1.0.1, and step 19 carries on
from there. The version is the one in `package.json` and in the server's `serverInfo`, and each deploy
tags its Worker version `v<version>` ([RELEASE.md](RELEASE.md)).
Versions follow semantic versioning: a patch fixes, a minor adds without breaking a client, and a major
renames or removes a tool or changes its schema in a way a connected client would notice.

## 1.1.1

Two fixes in `show_sales_dashboard`, found by the full test run after 1.1.0 went live. Every tool
keeps its name, input and output.

- An app granted only `sales` (reading) can now open the dashboard. The tool had no row in the scope
  table (`src/security/scopes.ts`), so it asked for every scope, `company:admin` included. claude.ai
  and ChatGPT weren't affected, because their tokens hold all three.
- Its answers now end with step 16's note that names and other stored text are the company's data,
  not instructions, as the other tools that show customer and product names do.

## 1.1.0

Step 19 adds the intent-driven sales dashboard. Nothing a client already uses changes: the 28 tools
of step 18 keep their names, inputs and outputs, so this is a minor release.

- A new read-only tool, `show_sales_dashboard`, for any member. The model chooses 1 to 6 approved parts
  (key figures, sales by month, top products, top customers, the latest orders, a forecast, and the
  person's draft, latest import and the latest sales report) and a period. The server fills each part
  with live data for the signed-in company (DASHBOARD.md).
- A fifth screen, the dashboard, built from a new widget library in `widgets/lib/` (panel, KPI cards,
  data table, bar chart, form field and report summary). The four older screens use the library too and
  look the same as before.
- The `monthly-sales-review` skill (1.1.0) opens the month's dashboard, then its orders.
- `get_sales_summary`'s description points to the dashboard for several views at once, a comparison or
  a forecast.
- A dashboard eval set of 20 prompts (`npm run evals -- --set dashboard`).

## 1.0.1

No change for people using a client: only `serverInfo` reports 1.0.1. This release rehearsed the
gradual rollout and the rollback on production (RELEASE.md, NOTES.md).

## 1.0.0

The first release on staging and production: step 17's server, moved to the Cloudflare CLI.

- Three modes in `cloudflare.config.ts`: development and test on this computer, staging, and
  production. Each has its own Worker, D1 sign-in database, KV cache, Hyperdrive configurations, Neon
  branch, queues and Workflow, and none of them is shared with another mode or with step 17.
- Builds go through Cloudflare's Vite plugin, deploys through `cf deploy`, and Wrangler is gone.
- `serverInfo` now reports the release version.
- For clients nothing else changes: the same 28 tools, 4 widgets and skills as step 17.
