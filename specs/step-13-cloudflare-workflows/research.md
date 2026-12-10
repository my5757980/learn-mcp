# Research: Step 13 Durable Jobs with Cloudflare Workflows

**Date**: 2026-12-09 | **Spec**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

The Cloudflare facts below come from the Workflows docs through Context7 on 2026-12-09
(`developers.cloudflare.com/workflows/llms-full.txt`, the limits, pricing, Workers API, events and
retry pages, and the Vitest test APIs page). Nothing here is from memory alone.

## R1. The free plan's limits that matter

**Decision**: design within these Workers Free limits (docs, 2026-12-09):

| Limit | Workers Free | What it means here |
| --- | --- | --- |
| Steps per Workflow instance | 1,024 | at most 200 pages of 500 orders (R5), so a run stays far below |
| CPU per step | 10 ms | each step mostly waits on the database; the SQL does the sums (R6) |
| Result of one step, and one event's payload | 1 MiB each | a page returns sums, not orders (R6) |
| State kept per instance | 100 MB | far above a report's size |
| Concurrent instances per account | 100 | waiting instances don't count, so reports waiting for approval cost nothing |
| Steps per day (pricing table) | 3,000 | about 15 steps a run: hundreds of runs a day; billing for steps hasn't started |
| Retention of a finished instance | 3 days | the run's record lives in Neon (R9); status never depends on the instance alone |
| `waitForEvent` timeout | 1 second to 365 days, default 24 hours | 7 days fits (R7) |
| Instance ID | up to 100 characters, unique within the Workflow | R3 |
| Step retries | default 5, 10 s, exponential, 10 minutes per try | set per step instead (R8) |

**Rationale**: the spec's SC-002 (5,000 orders in 2 minutes) needs 10 pages and about 15 steps.

**Alternatives**: none; these are the platform's limits. The plan rechecks the CPU time in the
dashboard after the live run, as step 12 did (its queue runs took 19 to 81 ms of CPU and were not
stopped).

## R2. The Workflow's name, binding and class

**Decision**: one Workflow in the Worker that serves `/mcp`, as AGENTS.md asks:

```jsonc
"workflows": [
  { "name": "learn-mcp-step-13-sales-report", "binding": "SALES_REPORT", "class_name": "SalesReportWorkflow" }
]
```

`SalesReportWorkflow extends WorkflowEntrypoint<Env, ReportParams>` lives in `src/reports/workflow.ts`
and is exported from `src/index.ts`, beside `UserState`. The name carries the step number, so a later
step's copy gets its own Workflow (AGENTS.md "Copying a step").

**Rationale**: the docs' binding needs `name`, `binding` and `class_name`; the class must be exported
by the same script. No `script_name`, no `jurisdiction`, no `schedules`.

**Alternatives**: a separate Worker for the Workflow (`script_name`): refused by AGENTS.md (same Worker).

## R3. Run IDs and instance IDs

**Decision**:

- The **run ID** is a new UUID made by `start_sales_report`. It is what people see and type.
- The **instance ID** is `<orgId>-<runId>`, built only by `reportInstanceId(orgId, runId)` from the
  verified company and a run ID found in that company's records. It starts with the company, as
  AGENTS.md's naming rule asks, and is at most 100 characters: Better Auth's company IDs are 32
  characters, and the function refuses anything longer than 100 (a unit test covers it).
- Tools never call `SALES_REPORT.get()` with a run ID before finding that run in Neon for the
  caller's company (R10), so another company's run ID never reaches the Workflow.

**Rationale**: two locks on one door: row-level security finds the run, and the instance name itself
belongs to the company.

**Alternatives**: the run ID alone as instance ID: works, but drops the company prefix. A hash of
company and run: hides the company in the dashboard, which the learner uses to find runs.

**Check while building**: the docs give the length limit but not the allowed characters. The first
Workflow test creates an instance named this way in the local runtime; if a hyphenated company ID or
UUID is refused, the plan falls back to the run ID alone and records it in "Changed while building".

## R4. What a run carries

**Decision**: `params = { envelope: { orgId, userId, requestId }, runId, year }`, from `envelopeFor(ctx)`.
No role, no token, no email, no company name. `run()` first checks the params with a strict Zod
schema; a run whose params don't parse ends at once with a `NonRetryableError` and touches nothing.

**Rationale**: AGENTS.md: every Workflow run carries the tenant envelope; the docs: params are not
validated by the platform ("we recommend a library such as zod").

## R5. The steps, in order

**Decision** (the names are fixed; tests use them):

1. `start run`: marks the run `building` with step "counting orders" and counts the year's orders.
   Returns `{ orders, pages }`.
2. `read orders page <n>` (n = 1, 2, ...): reads the next 500 orders of the year after the last order
   number the previous page returned, sums them in SQL (R6), and records the progress ("reading
   orders, page 3 of 10"). Returns `{ lastOrderId, orders, sums }`. The loop stops when a page
   returns fewer than 500 orders, or at 200 pages (100,000 orders), which ends the run as failed with
   "too many orders for one report" (a known limit).
3. `compute totals`: merges the pages' sums into the report: the year's totals, all 12 months,
   every product and every customer sorted by revenue. Pure; no database.
4. `save report`: writes the report and moves the run to `waiting`, with `approve_by` 7 days ahead.
   Returns `{ approveBy }`.
5. `wait for approval`: `step.waitForEvent` with type `report-approval` and timeout `7 days`.
6. `publish report`: the re-check and the publication (R11), or, if the wait timed out,
   `record expiry`.

If any of steps 1 to 4 fails for good, `run()` catches the error, runs `record failure` (the run
becomes `failed` with a short error), and throws it again, so the instance shows as errored in the
dashboard too.

**Rationale**: the README's split ("read a year of orders from Neon in pages, compute totals by month,
product and customer, and save the report"); each step's result is saved, so a crash or a redeploy
resumes after the last finished step (FR-009). The loop is deterministic: on a replay each page step
returns its saved result, so the same pages are walked.

**Alternatives**: one SQL query for the whole year: fast, but not "in pages", and one long step loses
everything on a failure. Returning raw orders from each page: up to 500 × lines per page against the
1 MiB result limit and the 10 ms CPU budget.

## R6. How a page is read and summed

**Decision**: one read inside a write transaction (it also records the progress), through
`withTenant`, under row-level security:

```sql
WITH page AS (
  SELECT o.order_id, o.order_date, o.customer_id FROM public.orders o
  WHERE o.order_date >= $1 AND o.order_date < $2 AND o.order_id > $3
  ORDER BY o.order_id LIMIT 500
)
SELECT
  CASE WHEN GROUPING(m.month) = 0 THEN 'month' WHEN GROUPING(i.product_code) = 0 THEN 'product' ELSE 'customer' END AS kind,
  ... key, label, count(DISTINCT p.order_id) AS orders, sum(i.quantity) AS units,
  sum(i.quantity * i.unit_price * 100)::bigint AS cents
FROM page p JOIN public.order_items i USING (order_id) ...
GROUP BY GROUPING SETS ((month), (product_code, product name), (customer_id, customer name))
```

plus `max(order_id)` and the page's order count. Money is summed in **whole cents** (`bigint`), so the
merge never adds floating-point amounts; the report shows rupees with two decimals.

**Rationale**: the sums are done by Postgres, so each step's CPU stays small and its result is a
few kilobytes. Keyset paging on the order number (the primary key) means an order is read at most
once, even if new orders arrive during the run (the spec's snapshot edge case). The row-level
security policy and `org_id` in every join keep the company's rows only (the joins also match
`org_id`).

**Alternatives**: `OFFSET` paging: an order added during the run shifts later pages and can be
counted twice.

## R7. The approval window and the event

**Decision**: `step.waitForEvent("wait for approval", { type: "report-approval", timeout: "7 days" })`,
payload `{ approverId }`. On timeout the call throws; `run()` catches it and runs `record expiry`.
The event type has no dots (the docs refuse `.`).

**Rationale**: within 1 second to 365 days; a waiting instance hibernates, uses no CPU and doesn't
count against the 100 concurrent instances (R1). An event sent before the run reaches the wait is
buffered by the platform (docs), so the moment between `save report` and the wait is safe.

## R8. Retries

**Decision**: every `step.do` gets `{ retries: { limit: 3, delay: "10 seconds", backoff:
"exponential" }, timeout: "2 minutes" }`: four tries, 10, 20 and 40 seconds apart. Problems that
trying again can't fix throw `NonRetryableError`: params that don't parse, a run that isn't in the
company's records, too many orders. Everything else (the database or D1 didn't answer, a timeout)
is thrown as is and retried.

**Rationale**: the same three retries as step 12's queue, so a database blip of a minute or so is
ridden out; a run that can't finish ends in about 70 seconds and says so.

**Alternatives**: the default (5 retries, up to 10 minutes per try): a broken run would sit "building"
for many minutes before saying anything.

## R9. Where a run's state lives

**Decision**: Neon is the record. A new table `sales_reports` holds one row per run (who, when, year,
state, step, error, approval, refusal, publication, totals), and `sales_report_lines` holds the
report's lines (data-model.md). Both have the company in every key and forced row-level security, in
every tenant database. The Workflow's saved step results are its own working memory only.

**Rationale**: finished instances are kept 3 days on the free plan (R1), and the tools must check
the company before touching an instance (R3). Status reads Neon first.

**Alternatives**: the instance's status and output alone: gone after 3 days, and with no company
check.

## R10. Status

**Decision**: `get_report_status` reads the run (by ID or the company's latest) in Neon under the
caller's company. Only for a run whose state isn't final (`building`, `approved`) does it also ask the
instance (`SALES_REPORT.get(id).status()`): if the instance is `errored` or `terminated`, or can't be
found, the answer shows the run as failed, with the instance's error. Status never writes.

**Rationale**: covers a run whose `record failure` step couldn't reach the database.

## R11. Approving and publishing: who checks what, and when

**Decision**:

- **`approve_report`** (admin, at request time, as step 7 resolves the role per request): finds the
  run in the company; only a `waiting` run can be approved. It **claims** the approval in one
  statement (`waiting → approved`, `approved_by`, `approved_at`), so two admins can't both approve,
  then sends `report-approval` with `{ approverId }`. If sending fails, it puts the run back to
  `waiting` and answers with a recoverable error.
- **`publish report`** (the Workflow, run time): one write transaction for the company. It locks the
  run's row (`FOR UPDATE`), checks the run is `approved` by the event's approver, then, **under the
  lock and right before writing**, reads from D1 the approver's role and the starter's role
  (`lookupRole`). Lost rights end the run `refused` with the first reason that applies: "the approver
  is no longer a member", "the approver is no longer an admin", "the person who started it is no
  longer a member". Otherwise the run becomes `published` with `published_at`. A run already
  `published` or `refused` is returned as it is (idempotent).
- A D1 or database error inside the step rolls the transaction back and the step is retried.

**Rationale**: AGENTS.md's authority at run time, and the lesson of step 12's Codex review: read the
role under the lock, right before the write, not before the transaction.

**Alternatives**: carrying the approver's role in the event: trusts a role captured earlier, which
AGENTS.md forbids.

## R12. Starting a run

**Decision**: `start_sales_report` checks, in order: the step 11 change limit, the year (2000 to the
current UTC year; none given means the current year), then saves the run as `building` (step
"starting") and calls `SALES_REPORT.create({ id: reportInstanceId(...), params })`. If `create`
throws, the run is marked `failed` ("couldn't be started") and the answer is a recoverable error
naming the run. It answers at once with the run ID; nothing of the report is done in the call.

**Rationale**: FR-004 to FR-008. The run is saved before the instance exists, so status can always
find it.

## R13. Tools' hints

| Tool | readOnly | destructive | idempotent | openWorld |
| --- | --- | --- | --- | --- |
| `start_sales_report` | false | false | false | false |
| `get_report_status` | true | false | true | false |
| `approve_report` | false | false | true | false |

## R14. Testing a Workflow in the Workers runtime

**Decision**: the Vitest plugin's Workflow test APIs, from `cloudflare:test`:

- `introspectWorkflow(env.SALES_REPORT)` captures instances the tools create, with `modifyAll` and
  `get()`; `introspectWorkflowInstance(env.SALES_REPORT, id)` targets a known ID. Both are disposed
  with `await using`, so nothing leaks between tests.
- Modifiers used: `disableRetryDelays()` (retries happen at once), `mockStepError({ name: "read
  orders page 1" }, error, 1)` (one failure, then the real step), `mockStepError(..., error)` with no
  count (fails every try), `mockEvent({ type: "report-approval", payload })`, `forceEventTimeout({
  name: "wait for approval" })`.
- Waits: `waitForStepResult({ name })`, `waitForStatus("complete" | "errored")`, `getOutput()`.
- The demotion between approval and publish: `approveReport(ctx, env, runId, send)` takes the send
  function as an argument (as step 12's `startImport` takes its send). The test's send demotes the
  approver first, then sends the real event; the run must end `refused`.

**Rationale**: the docs' test APIs work on the binding from `wrangler.jsonc`; no live account needed.

**Risk**: if introspection doesn't capture instances created inside a tool call in this plugin
version, the tests call `create` with a known ID and `introspectWorkflowInstance`, and the tools'
own tests check only what they save and send.

## R15. Workflow, Queue or Durable Object

**Decision** (for NOTES.md): a **Workflow** for one job with ordered steps, a wait for a person and a
status to check (this step); a **Queue** for many independent pieces of work, each retried on its own
(step 12's import batches); a **Durable Object** for small per-user state that must always be
consistent (step 11's drafts and limits).

## R16. The copy and the resources

**Decision**: copy step 12 as AGENTS.md "Copying a step" says: Worker `learn-mcp-step-13`, D1
`learn-mcp-step-13-auth`, a new KV namespace, Neon branch `step-13` from `step-12` with migration
0017 applied, two new Hyperdrive configurations, queues `learn-mcp-step-13-order-imports` and
`-dlq`, the Workflow from R2, `BETTER_AUTH_URL` on the second account's subdomain, and
`compatibility_date` `2026-12-09`. A new CI workflow `.github/workflows/step-13-workflows.yml`.

**Neon room**: the project was at 10 of 10 branches before step 12, and the learner deleted one.
Making room for `step-13` is the learner's choice, in the Neon Console, before the live setup.
