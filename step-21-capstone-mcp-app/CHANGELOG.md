# Changelog

Every release of this server, newest first: step 18 released 1.0.0 and 1.0.1, step 19 released 1.1.0
and 1.1.1, and step 20 released 1.2.0 to 1.2.4. The version is the one in `package.json` and in the
server's `serverInfo`, and each deploy tags its Worker version `v<version>` ([RELEASE.md](RELEASE.md)).
Versions follow semantic versioning: a patch fixes, a minor adds without breaking a client, and a major
renames or removes a tool or changes its schema in a way a connected client would notice.

## 1.2.4

- Connecting is quick and no longer fails by chance. In the live test of 1.2.3, Claude once said that it
  "couldn't finish connecting": it waits 10 seconds for its token, and the server needed as long. A
  connection makes some 25 calls to the sign-in database, one after the other, and that database was in
  Singapore while Claude's requests arrive in Virginia. The sign-in database is now in the eastern US, next
  to the business database, and requests are handled there too ([RELEASE.md](RELEASE.md), "Where it runs").
- Nobody has to sign in again: the accounts, the connections and the signing keys moved along. Going back
  to 1.2.3 or earlier also goes back to the old sign-in database, without what changed since the move.

## 1.2.3

- `upgrade_plan` says so when an upgrade has gone through. After a payment it used the same words as for a
  company that had the plan all along, and in the live test Claude answered "already on the Team plan. I
  didn't need to change anything" to someone who had just paid.

## 1.2.2

What the live test of 1.2.1 in claude.ai and ChatGPT showed could be clearer. A whole upgrade worked in
both. No tool changes.

- The server introduces itself (MCP's `instructions`). In a new chat, claude.ai took "the monthly limit was
  reached" and "move us to the Pro plan" for Claude's own limit and plan. The introduction says that
  Stockroom's plans are its own, whatever the chat app's are called, and which tool shows them. With
  `upgradeLinks: "off"` it speaks of credits only. An app may leave it out: claude.ai doesn't show it to
  its model yet, so in a new chat there, name Stockroom.
- The question before a payment says that it may close first, and that the person can finish paying all the
  same. Claude closed it after a minute or two.
- The thank-you on the plans page is right in both cases. It said "open this page again" also when the new
  plan was already there.

## 1.2.1

Fixes found in a review of 1.2.0, before anybody could pay. No tool's name or input changes.

- A confirmation works once. The same confirmed call, sent again within its 5 minutes, used to start and
  charge a second report, or import the same orders twice. This holds for every tool that asks first.
- A "no" to a costly report is always obeyed, also when the company moved to a bigger plan while the
  person was being asked.
- An import costs the same whichever way its lines end. A file whose lines end with a lone carriage return
  used to cost 1 credit, however long it was.
- With `upgradeLinks: "off"`, `get_my_plan` leaves the plans out of its output schema and its screen's
  description too, not only out of its answers.
- Payments take cards only, because a bank payment can fail days later.
- A payment whose confirmation from Stripe was lost no longer keeps the company from paying for good
  without anyone knowing: the plans page says so, the log names the company, and
  `npm run stripe:setup:production` sends every lost event again.
- After a move to a new Stripe sandbox, companies that had paid or begun to pay in the old one can pay
  again. They used to get "try again" for good.
- A company on an older price of a plan keeps its plan when it pays again after a failed payment.

## 1.2.0

Step 20 adds plans, monthly limits and payments in Stripe's test mode ([BILLING.md](BILLING.md)). No
tool is renamed and no input is taken away, so this is a minor release, but a call can now be refused
for a new reason.

- Every company is on a plan: Free (100 credits a month), Pro (5,000) or Team (25,000). Each tool call
  uses credits, from 0 to 2 for most tools, more for a sales report or an import. At the limit a tool
  answers with what is left, the day the credits start again and where an admin can upgrade.
- A new read-only tool, `get_my_plan`, for any member, with a sixth screen: the plan, the credits used
  and left, and the bigger plans. It has no checkout in it.
- A new tool, `upgrade_plan`, for admins. It asks the client to open a page outside the chat (an
  elicitation in URL mode, or a plain link where the client has none), and never asks for card
  details.
- `generate_sales_report` and `start_sales_report` ask first when the report would use 20% or more of
  the month's credits. Each has a new optional `confirmation` argument, for clients that don't show
  forms.
- `bulk_import_orders` says what the import costs in the question it already asked.
- A report or an import stops, and says why, if the company moves to a smaller plan while it runs.
- A page of its own, `/plans`, where an admin signs in to choose, change or cancel the plan.
- A setting for each deployment, `upgradeLinks`. `"off"` keeps the limits and takes the plans, prices
  and upgrade links out of the chat, for a listing in ChatGPT's directory ([DISTRIBUTION.md](DISTRIBUTION.md)).
- The six screens paint no page background, so the chat shows through in both themes, and their buttons
  and fields are 44 pixels high instead of 36. Claude's directory asks for both.
- New migrations: 0021 (plans, each company's plan, Checkout sessions and Stripe's events) and 0022
  (the plan an import or report began on, and what each call cost in the audit log). Both only add, so
  1.1.1 runs on the new schema too.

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
