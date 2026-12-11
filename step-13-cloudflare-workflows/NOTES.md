# Step 13 notes: Durable Jobs with Cloudflare Workflows

**Live MCP server:** https://learn-mcp-step-13.yaseen-fde2.workers.dev/mcp

This is Stockroom's server from step 12 with a year-end sales report that runs as a Cloudflare
Workflow, defined and bound in the same Worker that serves `/mcp`. Three new tools:

- **`start_sales_report`** (any member): checks the change limit and the year (2000 to this year),
  saves a new run in Neon as `building`, creates the Workflow instance `<orgId>-<runId>`, and answers
  at once with the run's ID. The model never waits for the report.
- **`get_report_status`**: one run of the caller's company by ID, or its latest, with the state, the
  step it is on, any error or refusal, and, once the report is saved, the year's totals, all 12 months
  and the top 5 products and customers, in the company's currency.
- **`approve_report`** (admins only): claims a `waiting` run for the caller and sends the Workflow the
  approval event. The run re-checks the approver before it publishes.

The design is in `specs/step-13-cloudflare-workflows/` (spec, plan, research, data model, contracts
and tasks).

## The steps, what each saves, and why each is safe to run again

The Workflow (`src/reports/workflow.ts`) takes only the tenant envelope (company, person, request
ID), the run ID and the year as its params, checks them with Zod, and stops with a
`NonRetryableError` if they don't parse. Each step that reaches Neon goes through `resolveTier` and
`withTenant` for the envelope's company, so row-level security applies to every query.

| Step | What it does and saves | Why running it again is safe |
| --- | --- | --- |
| `start run` | finds the run in the envelope's company, for its year, while `building`; counts the year's orders and the pages they need | read-only apart from the run's step text; a run that isn't there or isn't `building` stops the instance with a `NonRetryableError` |
| `read orders page <n>` | reads 500 orders by order number, within the year, and sums them by month, product and customer; the engine keeps the sums as the step's result | read-only; the next page starts after the last order number read, so an order added between pages is counted at most once |
| `compute totals` | merges the pages into the year's totals, the 12 months and the top 5s | no I/O at all |
| `save report` | locks the run, writes the report's lines and totals in one transaction, and moves the run to `waiting`, with `approve_by` 7 days after `ready_at` | each line's key is the run, its kind and its key, saved at most once (`ON CONFLICT DO NOTHING`), and a run that has left `building` isn't written again, so a second save leaves one set of lines and the same totals |
| `wait for approval` | `step.waitForEvent` for `report-approval`, up to 7 days | the engine keeps the wait; nothing is written |
| `publish report` | locks the run's row, re-checks the approver and the starter, then publishes or refuses | both writes are conditional on `approved` by this approver; a retry after a success finds the run `published` and changes nothing |
| `record expiry` | after a wait that timed out, moves the run to `expired` | conditional on `waiting` or `approved` |
| `record failure` | after a build step failed every try, moves the run to `failed` with an error that says to start a new report | conditional on `building` |

Every step uses one setting (`STEP_CONFIG` in `src/reports/names.ts`): four tries, 10, 20 and 40
seconds apart, each try at most 2 minutes. Each step that reaches Neon logs one JSON line per outcome,
with the company, the request, the run, the step and the try (`report.step.done`, or
`report.step.error` with the kind of error).

## While the run waits for approval

Once the report is saved, the instance waits in `step.waitForEvent` and uses no CPU. `approve_report`
first claims the run in Neon (`waiting` to `approved`, with the approver and the time, in one
conditional update), then sends the event to the instance `<orgId>-<runId>`. If the send fails, the
claim is undone, so the run can be approved again.

The window is 7 days from when the report was saved. If no event comes in time, the wait throws,
`record expiry` marks the run `expired`, and the status says to start a new report. An event that
names someone other than the claim's admin publishes nothing, and the run waits again for the time
left until `approve_by`.

## Authority at run time: the re-check before publishing

`publish report` locks the run's row (`SELECT … FOR UPDATE`), then reads the approver's and the
starter's current roles in the sign-in database (D1), not the roles from when the run began:

- the approver must still be a member of the company and an admin;
- the person who started the run must still be a member.

If either fails, the run ends `refused` with the reason, and nothing is published. The tests:

- `test/reports/authority.test.ts` demotes the approver between the approval and the publish step
  (through a send that changes D1 first), and the run ends `refused` with "the approver is no longer
  an admin"; the same for a removed approver and a removed starter;
- a second test holds the run's row lock and checks that the publish step waits for it;
- a role reader that fails rolls the publish back, and the run stays `approved`;
- `test/reports/authority-reasons.test.ts` checks the reasons' words against the contract.

On the live server, ChatGPT asked for the status a moment after its approval and got "Approved —
checking rights, then publishing.", the step text of this re-check; the next answer said published.

## Retries, and how to test them

A step that throws is tried again by the engine, up to four times. A build step that fails every
try ends the run `failed` through `record failure`.

The tests use the Workflows test API (`introspectWorkflowInstance` from `cloudflare:test`), in
`test/reports/workflow.test.ts` and `test/reports/expiry.test.ts`:

- `mockStepError({ name: "read orders page 1" }, error, 1)` fails page 1 once: the run goes on and
  saves the same report as a clean run;
- `mockStepError({ name: "save report" }, error)` fails every try: the run ends `failed`;
- `disableRetryDelays()` keeps the tests from waiting 10, 20 and 40 seconds;
- `forceEventTimeout({ name: "wait for approval" })` makes the wait time out, and the run ends
  `expired`.

On the live server, `npx wrangler workflows instances describe learn-mcp-step-13-sales-report
<instance id>` shows each step's tries, start and end (see "Where the runs are").

## Tenant isolation

- The run's params carry the tenant envelope (company, person, request ID), and the instance ID is
  `<orgId>-<runId>`. No tool takes a company or person as input: the new tools refuse `org_id` and
  `user_id` and do nothing (`test/strict-inputs.test.ts`).
- Every step works only inside the envelope's company, and `start run` stops the instance if the run
  isn't that company's.
- `get_report_status` and `approve_report` read only the caller's company: another company's run ID
  gets the same answer as an unknown ID, and nothing is claimed.
- `test/tenancy/cross-tenant.test.ts`, both directions and both tiers: attempt 24 (a run naming the
  caller's company and another company's run ID stops at its first step, and no row changes in
  either), 25 (the same person in two companies: each report counts only its own company's orders),
  26 (status) and 27 (approval) with the other company's real run, the fixtures' shared run ID and a
  random one.
- The live check repeated 26 and 27 in both directions (see "Going live").

## Workflow, Queue or Durable Object

- **A Durable Object** (step 11) fits small per-key state that must be strongly consistent: a
  person's draft order, a rate limit.
- **A queue** (step 12) fits many independent pieces of work: an import's batches, each retried on
  its own, with a dead-letter queue for the ones that keep failing.
- **A Workflow** (this step) fits one job with ordered steps, a wait for a person, per-step retries
  and a status of its own: build the report, wait for an admin, re-check, publish.

## The free plan's limits and pricing that matter

From Cloudflare's Workflows limits and pricing pages, read on 2026-12-09:

- **CPU**: 10 ms per step on Workers Free (30 seconds by default on Paid). Waiting, sleeping and
  waiting on the database use no CPU time.
- **Steps**: 1,024 per Workflow and 3,000 a day on Free (500,000 a month included on Paid). A report
  takes 5 steps plus one per 500 orders (at least one page); `MAX_PAGES` (200) keeps a run near
  206 steps.
- **Instances**: 100 running at once per account on Free, and 100,000 runs a day, shared with Workers
  requests.
- **State**: 1 MiB per step result and per event, 100 MB per instance; a finished instance's state is
  kept for 3 days on Free (7 days by default on Paid). The run's own record stays in Neon.
- **Waits**: `waitForEvent` can wait from 1 second to 365 days; this step waits 7 days.
- **Billing**: Workers Standard pricing for CPU time and requests, plus steps and storage, billed from
  10 August 2026.

## Where the runs are

On 2026-12-09, with Wrangler (`npx wrangler workflows instances describe
learn-mcp-step-13-sales-report <instance id>`), for the scripted check's two runs:

- both instances `Completed`, started by the binding, 14 and 11 seconds from start to end;
- `start run`, `read orders page 1` and `save report` about 1 second each, `compute totals` under a
  second, `wait for approval` 9 and 5 seconds (until the admin's approval), `publish report` 1 second;
- every step done on its first try.

CPU time, from `wrangler tail`: each run's steps ran in one Workflow invocation. Over the four live
runs (the two scripted ones, claude.ai's and ChatGPT's), an invocation used 36 to 47 ms of CPU for
all its steps together, in 10 to 91 seconds of wall time, most of it the wait for approval. Neither
the tail nor `describe` splits the CPU time by step. The runs were looked up with Wrangler, not in the
dashboard.

## Going live

All on 2026-12-09, on the second free Cloudflare account that steps 11 and 12 use.

- **Neon**: the project had its 10 branches. Claude checked that `dev` (made for step 05's local
  work) had no child branch and that no live step used it, and the learner deleted it in the Neon
  Console. Then the branch `step-13`, made from `step-12`, and `db:migrate:all:live` applied
  `0017_sales_reports` to both tenant databases: 17 migrations each.
- **Resources**, all new: the D1 database `learn-mcp-step-13-auth` with both sign-in migrations, the
  KV namespace `learn-mcp-step-13-cache`, the queues `learn-mcp-step-13-order-imports` and
  `learn-mcp-step-13-order-imports-dlq`, and the Hyperdrive configurations `learn-mcp-step-13` and
  `learn-mcp-step-13-saffron` (caching off). `BETTER_AUTH_SECRET` was set from random bytes and never
  printed.
- **Deploy**: version `a56ad065-0d89-4584-a062-d8afde5d0cba`, 5,657.80 KiB (1,171.24 KiB gzipped),
  startup 368 ms. The deploy created the Workflow `learn-mcp-step-13-sales-report`; nothing was made
  by hand. `/mcp` without a token answers 401 with the sign-in pointer.
- **People and data**: four made-up people, each company's admin and member, made by a script that
  also made their passwords and never printed them. `db:tenant:saffron:live` made Saffron in the new
  D1 (its rows were already on the branch), each admin invited their member, who signed up and
  accepted, `db:seed:live` added the shared company's 200 orders, and `embed:live` its 18 policy
  passages and 27 products.
- **Scripted check** (a script outside the repo that called the tools as the made-up people, and
  `wrangler tail`), for 2026, in both companies:
  - the member's `start_sales_report` answered with the run ID in 3.6 and 2.6 seconds (SC-001: under
    5 seconds);
  - the run reached `waiting` after 11.1 and 6.2 seconds (SC-002: within 2 minutes), with the year's
    totals: 188 orders and 980,075.00 PKR in the shared company, 205 orders and 1,087,075.00 AED in
    Saffron;
  - the member's `approve_report` was refused: "Only company admins can approve reports. Your role in
    this company is member.", and the run still waited;
  - the admin's approval claimed it, and the run was published 5.1 and 4.8 seconds later; a second
    approval answered that it was already published;
  - each company's admin and member, with the other company's run ID, got "No report run with that ID
    in this company.", the same as for an unknown ID.
- **claude.ai**, as the shared company's made-up admin: "Use the Stockroom step 13 connector: start a
  year-end sales report for 2026, then check its status until it is ready for approval." called
  `start_sales_report` and `get_report_status`. Claude gave the totals and the approval deadline and
  didn't approve it ("that's an admin's call"). Asked to approve as an admin, it called
  `approve_report` and `get_report_status`: published at 17:57 UTC. The tail showed the four calls,
  all HTTP 200, and one Workflow invocation of 48.5 seconds of wall time and 41 ms of CPU. See
  `claude.png`.
- **ChatGPT**, as the same made-up admin, with the server added under Plugins as a custom MCP server
  and picked with "@" in a new chat ("Allow once" before `approve_report`, the only call it asked
  about): the same request started a run and showed it waiting, with the monthly table and the top
  5s. The first status check after the approval showed "Approved — checking rights, then
  publishing.", and the next one showed it published. The tail showed `start_sales_report`,
  `approve_report` and four `get_report_status` calls, all HTTP 200, and one Workflow invocation of
  91.4 seconds of wall time and 42 ms of CPU. See `chatgpt.png`, which starts at ChatGPT's first
  answer.

## Review round

**Codex CLI, review only, 2026-12-10**, with the learner's yes. Codex read a bundle of step 13's 57
new or changed files (new files in full, changed ones as diffs against step 12), the two contracts
and the spec, from a copy with no secrets and with the account's subdomain and resource IDs hidden,
from an empty folder, with every tool turned off. It ran no tool. Four findings, nothing about tenant
isolation:

- **Medium, fixed: exactly 100,000 orders was refused.** `nextPage` ended the run with "too many
  orders" at a full 200th page, so a year of exactly 100,000 orders failed with a message saying "more
  than 100,000". After 200 full pages the loop now reads one more page only to check: an empty one
  ends the loop, and any order on it ends the run as before. **Test first:** the new `nextPage` test
  in `test/reports/totals.test.ts` failed before the fix ("expected 'too_many' to be 'next'") and
  passes after it. The totals, store and workflow test files (46 tests), the Workflow config test (7)
  and the type check pass. Redeployed the same day (version `b33abb54-3add-40b7-a40c-625608b2219c`),
  and the small live check passed again in Saffron: the member's 2026 report was waiting after 6.3
  seconds, the member's approval was refused, and the admin's approval published it 4.9 seconds
  later.
- **Medium, already a known limit: a publish step that fails every try leaves the run `approved`.**
  `get_report_status` reads the instance for such a run and says its job stopped and to start a new
  report, as the plan chose; a write that recorded the failure would most likely fail too while D1 or
  Neon is down. Not changed.
- **Medium, left as a known limit: cents carried as JavaScript numbers.** Postgres sums the cents,
  and the totals stay exact up to 2^53 cents, about 90 trillion in the company's currency; a bigger
  year would round. Not changed: carrying exact cents through the steps, the totals and the status is
  a bigger change than this limit needs.
- **Low, kept on purpose: any error from the approval wait ends the run as expired**, not only the
  7-day timeout. That fails closed: nothing is published, and the status says to start a new report.
  Treating other errors differently could leave a run `waiting` with a stopped instance, which the
  status doesn't check.

Codex found nothing else, and called the design tenant-scoped.

## Mistakes and how they were fixed

- **A migration written before its test.** `0017_sales_reports.sql` was written before its test had
  run. Its failure was shown by moving the file aside for the first run (the global setup stopped
  with `relation "public.sales_reports" does not exist`), then the tests passed with it.
- **Test data that broke an older rule.** The tests' own seeding added orders with no creator but
  with a `created_at`, which migration 0009's check refuses. They now add `created_at` NULL.
- **An error message the engine replaces.** An instance stopped by a `NonRetryableError` reports the
  engine's own words, not the run's. The tests now check the kind of error and that nothing changed;
  the run's reason is in its log line.
- **A fixture in one tier only.** Cross-tenant attempts 26 and 27 assumed the report fixture existed
  in both tiers; they now use a real run of the other company.
- **A scratch database that wouldn't drop.** In the final run, `test/migrations.test.ts` failed (its
  cause wasn't captured), then failed again alone. The test database's log showed why: `DROP DATABASE
  … WITH (FORCE)` was refused with "permission denied to terminate process", because an autovacuum
  worker had just opened the scratch database and `stockroom_owner` may end only its own sessions.
  `test/helpers/pg.ts` now falls back to a plain `DROP DATABASE` for that error only, which stops the
  worker itself. The race can't be made to happen on demand, so the fix wasn't seen failing first;
  the three files that use the helper pass.
- **A placeholder ID the connector script would have updated.** `db:connector:live` creates a
  Hyperdrive configuration only when its ID in `wrangler.jsonc` is all zeros, and otherwise updates
  the one with that ID. HYPERDRIVE_SAFFRON's local placeholder ends in 1, so, as in steps 11 and 12,
  it was set to all zeros for the run, and the new ID went into `wrangler.jsonc` afterwards, as the
  script asks.
- **A check listed in the tasks but missing from the tests.** T039 asked for `start run` and `save
  report` each called twice at store level; the tests had only `save report`. The `start run` check
  was added to `test/reports/store.test.ts` after the code, so it was never seen failing; it passes in
  both tiers.

## How to run and test

From `step-13-cloudflare-workflows/`:

- `npm install`, then copy `.dev.vars.example` to `.dev.vars` with a new `BETTER_AUTH_SECRET`.
- The tests need PostgreSQL with pgvector: name its `bin` folder in `.env.test` as `PG_BIN`. Then
  `npm run typecheck` and `npm test`. On a small computer run one file at a time with
  `npx vitest run <file>`, never two runs at once: they share the test database.
- The Workflow is tested in the Workers runtime with `introspectWorkflowInstance` from
  `cloudflare:test`: real instances run against the local test database.
- The final run (2026-12-09), with the Workers test files in groups of five and the Node ones
  (widgets and build) in groups of six, one vitest run at a time with at least 900 MB free before
  each: the type check passed, and 98 of the 99 files passed (86 in the Workers runtime, 13 in Node),
  with 1,637 of 1,638 tests. The one failure was in `test/migrations.test.ts` (see Mistakes). After
  the fix, it and the two other files that use the helper pass: `migrations` 12 of 12,
  `first-normal-form` 2 of 2 and `seed` 11 of 11. The type check passed again after the last changes.
- `npm run dev` serves the Worker on http://localhost:8787 for the MCP Inspector at `/mcp`.
- The `:live` scripts read `.env.live`, which points at the `step-13` branch and is never committed.

## Known limits

- **A publish step that fails all four tries** (D1 or Neon down for minutes) leaves the run
  `approved` in Neon. `get_report_status` asks the instance about runs still `building` or
  `approved`, so it says the report's job stopped and to start a new report.
- **One approver**: one admin's approval publishes the report; there is no second sign-off.
- **A report is a snapshot of the orders as its pages were read**: a later change needs a new report.
- **100,000 orders a year at most** (200 pages of 500): after 200 full pages the run reads one more
  page to check, and any order on it ends the run `failed` with "Too many orders for one report…". It
  also keeps a run far under 1,024 steps.
- **Amounts are exact up to about 90 trillion** in the company's currency (2^53 cents), because the
  cents are carried as JavaScript numbers.
- **Any error from the approval wait ends the run as expired**, not only the 7-day timeout: nothing is
  published, and a new report is the way on.
- **A finished instance's details last 3 days** on the Free plan; after that only the run's own record
  in Neon is left, which is what the tools read.
- **3,000 steps a day** on the Free plan: about 500 small reports a day, fewer for big years.
- **CPU per invocation above the documented 10 ms per step**: each live run's invocation used 36 to 47
  ms for all its steps together. Cloudflare ran them all.
- **Steps 11 and 12's known limits carry over.**

## Credits

- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan and
  tasks in `specs/step-13-cloudflare-workflows/`, which the learner approved.
- **Neon**: the learner deleted `dev` in the Neon Console; Claude made the `step-13` branch with
  Neon's command-line tool.
- **The data** is step 05's made-up demo data and step 08's policies. Every name in it is made up,
  and so are the test accounts.

## Submission checklist

- [ ] Fork synced with the bootcamp repo
- [ ] All code in `step-13-cloudflare-workflows/` and pushed
- [ ] No secrets committed (`.dev.vars.example` only)
- [x] Deployed to the learner's own Cloudflare account, and `/mcp` works
- [x] Tenant isolation: every Workflow run carries the tenant envelope, and the status and approval
  tools refuse another company's runs (attempts 24 to 27, and the live check)
- [x] Authority at run time: a test demotes the approver between approval and publish, and the report
  is not published
- [x] Works in claude.ai
- [x] Works in ChatGPT
- [x] `claude.png` and `chatgpt.png` in this folder, cropped, showing a report started, checked until
  it finishes, and approved
- [x] NOTES.md starts with the live `/mcp` URL
- [x] Reflection: the learner's three lines, below
- [x] Tagged `step-13-done` and pushed: done on 2026-12-10
- [ ] Submitted through the form: later, once, after the last step, before 13 Dec

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

The learner chose each line on 2026-12-10, and Claude wrote it out.

- What I learned: A Workflow saves a long job step by step, so a retry repeats only the step that
  failed.
- What was hard and how I got past it: The Codex review found a bug at exactly 100,000 orders. I
  wrote a failing test first, then fixed it.
- What I will learn next on my own: MCP Tasks, so a client can follow a long job like this one (step
  14).
