# Implementation Plan: Step 20, Billing and Distribution: Charging for Your Server and Listing It

**Spec**: [spec.md](./spec.md)

## Technical context

- Step 19's server, copied: TypeScript, `createMcpHandler` with MCP SDK v2, MCP Apps screens built with
  React and Vite, Neon through Hyperdrive with row-level security, Durable Objects, Queues, Workflows,
  the Cloudflare CLI. New: the official `stripe` package, used only by the pages and the webhook.
- Every tool already goes through one wrapper (`src/security/audit.ts`), which counts the call for the
  per-person limit and logs it. That is the "start of every tool call".
- Prices used below were read in December 2026: Workers Paid $5 a month (10 million requests), Durable
  Objects $0.15 per million requests, Neon Launch $0.106 per compute-hour (CU-hour) and $0.35 per
  GB-month, Workers AI $0.011 per 1,000 neurons, Stripe 2.9% + $0.30 per card payment and 0.7% for
  subscriptions.

## The plans and what they cost

| Plan | Price a month | Credits a month | Worst month for us | Price after Stripe's fees |
| --- | --- | --- | --- | --- |
| Free | $0 | 100 | $0.22 | $0 |
| Pro | $29 | 5,000 | $11.04 | $27.66 |
| Team | $99 | 25,000 | $19.35 | $95.14 |

- **What a credit costs.** Neon's compute is by far the largest cost. Neon stops it after 5 idle minutes,
  so one call on its own keeps the smallest compute (0.25 CU) awake for 5 minutes:
  0.25 × 5/60 × $0.106 = $0.0022. Everything else in a call (a Worker request, a few Durable Object
  requests, an embedding) is below $0.00001.
- **The worst month** assumes every credit is spent on a call of its own, 5 minutes apart from the next.
  It can't pass the price of a compute that never stops: 0.25 × 730 hours × $0.106 = $19.35.
- **Fixed cost:** Workers Paid, $5 a month for all companies together. One Pro company covers it.
- Companies on the shared tier share one compute, so the real cost per company is far lower. An
  enterprise company has a compute of its own, so it belongs on Team.

| Cost | What |
| --- | --- |
| 1 credit | a plain read or a change |
| 2 credits | a search by meaning, a business question, the dashboard |
| 2 credits per month covered | a sales report (a year is 24) |
| 1 credit per 50 lines | a bulk import |
| 0 credits | the plan, upgrading, the status of a report or an import, cancelling, members |

## Key decisions

1. **Credits, not calls.** A year's report and reading one product don't cost the same. `TOOL_CREDITS`
   (`src/billing/credits.ts`) gives every tool its cost, worked out only from the tool's name and its
   checked arguments. A test fails when a registered tool has no entry, and at run time a tool without
   one is refused. The word is "credits" because `get_sales_summary` already uses "units" for quantities
   sold.
2. **The gate sits in the audit wrapper**, after the per-person call limit and before the tool: read the
   plan, spend the credits, run the tool, give the credits back unless the outcome is `ok`. No tool can
   skip it, and no tool calls it. A new outcome, `limit_reached`, goes into the audit log, with the
   credits each call cost, so a company's bill can be explained line by line.
3. **The plan is in Neon, read on every charged call, never cached.** The tables are in the shared
   database for every company, like `tenants`, whatever tier the company's own rows are on. An upgrade or
   a cancellation takes effect on the next call.
4. **The counter is one Durable Object per company.** `CompanyUsage` holds one value, the month and the
   credits used, and changes it without awaiting anything, so calls take turns. A new month starts at 0.
   Credits given back for an earlier month are ignored.
5. **Our plans page stands between the chat and Stripe.** MCP's rules for URL mode say the server must
   check who opened the link, and must not put personal data or a signed-in link in it. A link straight
   to Stripe can do neither. So the link is our own `/plans` page, which signs the person in, reads their
   role again, makes the Checkout session, saves it, and sends them straight on to Stripe Checkout. The
   link from `upgrade_plan` carries a signature over the company, the person, the plan and the expiry,
   which the page works out again for whoever is signed in.
6. **The webhook trusts only our own record.** After the signature check, one `SECURITY DEFINER`
   function turns a Checkout session ID (or the subscription that session started) into a company ID, and
   returns nothing else. Then, in one transaction for that company: lock the company's plan, save the
   event's ID, skip a repeated or older event, change the plan. Which plan comes from our session row, or
   from the price the subscription is on.
7. **Events out of order.** Stripe doesn't promise an order, and an event's time is only exact to the
   second. The README asks for "older than the change already applied is ignored", so that is the rule. On
   a tie the event is applied, except that an ended subscription stays ended.
8. **The customer portal for changes.** A company with a running subscription is sent to Stripe's portal
   instead of a second Checkout. Before a new Checkout session is made, the company's other open ones are
   ended. Cards only, so a session that is done is one that is paid. When Stripe doesn't know the company
   (a new test account), it pays anew.
9. **Costly actions ask first, once.** The two report tools gain a confirmation when the report needs 20%
   or more of the month's credits. The import already asks for IMPORT to be typed, so its message gains
   the credits and the share instead of a second question. Each yes works once, for every confirmed tool:
   it carries an ID, which the person's own object (`UserState`) remembers, so a call that is sent again
   isn't charged again.
10. **Plans are checked again at run time**, beside the role: the import consumer before it writes, the
    Workflow before each page and before it publishes. Each run and import keeps the plan it began on,
    and stops when the company's plan ranks lower.
11. **Stripe can come later.** The first deploy has placeholder secrets. Until real test keys are set,
    the limits and `get_my_plan` work, and paying says it isn't set up. Nothing else depends on Stripe.
12. **`UPGRADE_LINKS`, one setting per deployment.** With `off`, for a ChatGPT listing, no link, no plan
    name and no price appears anywhere, and `upgrade_plan` isn't offered. The limits stay.
13. **Architecture rules first.** `ARCHITECTURE.md` and its check change in a commit of their own before
    the code: the usage client may name a Durable Object (R5), the Stripe secrets have one file each (R7),
    a new rule says only the billing store writes a company's plan (R8), and another that only
    `src/billing/stripe.ts` loads Stripe's library (R9).
14. **Version 1.2.0**: two new tools, one new screen, an optional argument on two tools, nothing renamed.
    Version 1.2.1 fixes what a review of it found (`CHANGELOG.md`).
15. **A lost event is sent again, not worked around.** Only the webhook changes a plan (the README, rule
    R8), so a payment whose event never came is not applied from Stripe's API. The company is told, the
    log names it, and the setup script posts every event that Stripe couldn't deliver to the webhook,
    signed.
16. **The server says whose plans these are.** In a new chat, claude.ai loads a connector's tools only when it
    expects to need them. In the live test it took our limit and our Pro plan for its own, because the names
    are the same. So the server sends MCP's `instructions` (`src/introduction.ts`), in under 512 characters:
    what Stockroom is, that its plan isn't the chat app's, and which tool shows it. The names stay, because
    they are the README's and the prompts' own. Released as 1.2.2. The second live test showed that claude.ai
    gives its model the tools' names and the skills' descriptions up front, and not this text. A third skill
    would reach it, but the step doesn't ask for one, so there the person names Stockroom (`BILLING.md`).
17. **Requests run next to the databases.** The live test's last connection from Claude failed: the token
    request made 24 sign-in database calls in a row from Virginia to Singapore, and Claude stops waiting at
    10 seconds. A D1 database can't be moved, so production has a new one in the eastern US, beside Neon,
    with every row copied, and `placement` runs the Worker there for every caller. Putting only the Worker
    next to the old database would have made each Neon call slow instead. Released as 1.2.4.

## Interfaces

- **`get_my_plan`** (read): no input. Output: `period` (`YYYY-MM`), `credits` (`used`, `limit`, `left`),
  `resets_on`, `plan` (`id`, `name`, `monthly_price_usd`, `monthly_credits`), `note` (a failed payment, or
  the day a cancelled plan ends), `bigger_plans`, `can_upgrade` and `plans_page`. With links off, the output
  is only the period, the credits and the reset date, and the tool and its screen describe nothing else.
- **`upgrade_plan`** (change, admins): `plan` (`pro` or `team`). Output: `state` (`open_link`,
  `already_on_plan`), `current_plan`, `link`. After the person agreed to open the page, and before Stripe
  confirms the payment: an error that says what is missing, as Claude's guide for links asks.
- **`/plans`** (GET): the plans page. `?plan=&expires=&sig=` goes straight to Checkout.
  `/plans/checkout`, `/plans/manage`, `/plans/sign-in`, `/plans/sign-out` (POST, own pages only).
- **`/stripe/webhook`** (POST): 200 for a handled, repeated, older or unrelated event; 400 for a bad
  signature, a live event or a body that is too large; 503 before Stripe is set up, when the database
  can't be reached or when the subscription isn't known yet, so Stripe sends the event again.
- **Durable Object `CompanyUsage`**: `spend(credits, limit)`, `giveBack(credits, period)`, `read()`.
- **Durable Object `UserState`** (step 11) gains `useConfirmation(id)`: true the first time only.

## Data (migrations 0021 and 0022)

- `plans`: `plan_id`, `rank`, `name`, `monthly_price_cents`, `monthly_credits`, `price_lookup_key`. No
  company in it: the same three rows for everyone, changed only by a migration.
- `company_plans`: one row per company that has had a paid plan: the plan, its status, Stripe's customer
  and subscription IDs, when it ends, and the time of the last event applied.
- `checkout_sessions`: the session ID, the company, the plan, who started it, its state, and the
  subscription it started.
- `stripe_events`: the event IDs already handled for a company, with the type and what was done.
- `company_for_checkout(reference)`: the narrow lookup.
- `sales_reports.plan_id` and `imports.plan_id`: the plan the work began on.
- `audit_log`: the outcome `limit_reached`, and `credits`.

All company tables follow the house rules: row-level security enabled and forced, one `company_rows`
policy, no TRUNCATE, and column-level UPDATE for the connector role.

## Files

- `src/billing/`: `credits.ts`, `month.ts`, `store.ts`, `usage.ts` (the object), `usage-client.ts`,
  `gate.ts`, `cost-confirmation.ts`, `words.ts`, `links.ts`, `stripe.ts`, `checkout.ts`, `webhook.ts`,
  `upgrade-link.ts`, `plans-page.ts`, `plans-routes.ts`, `run-time-plan.ts`.
- `src/tools/get-my-plan.ts`, `src/tools/upgrade-plan.ts`; `widgets/plan-usage/`; `src/introduction.ts`.
- Changed: `src/security/audit.ts`, `scopes.ts`, `src/sales/db.ts`, `src/tenancy/router.ts`,
  `src/index.ts`, `src/server.ts`, the report and import tools, their stores, the consumer and the
  Workflow, `cloudflare.config.ts`, `environments.ts`.
- `scripts/stripe-setup.ts` with its parts: `stripe-objects.ts` (what it makes in Stripe),
  `stripe-events.ts` (checks the webhook and sends the lost events) and `stripe-sandbox.ts` (a test account
  for somebody who has none); `private-file.ts` (secrets for cf); `set-secrets.ts` (placeholders for the two
  Stripe secrets).
- `BILLING.md` (plans, costs, the flow, the setup, the limits of it), `DISTRIBUTION.md`, `NOTES.md`,
  `CHANGELOG.md`, `TEST-PLAN.md`, `ARCHITECTURE.md`.
- `.github/workflows/step-20-tests.yml`, committed on its own.

## Risks

- **No Stripe account for Pakistan.** A Stripe sandbox made from the command line lasts 7 days unless it
  is claimed. The setup is one script that finds prices by name and can make the sandbox itself, so a new
  one takes one command.
- **Clients differ on URL mode.** The plain link is always there, and both ways are tested.
- **A new Cloudflare account.** Every ID stays in `environments.ts`, so nothing else changes.
