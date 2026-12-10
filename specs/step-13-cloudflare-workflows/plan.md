# Implementation Plan: Step 13 Durable Jobs with Cloudflare Workflows

**Branch**: `main` (no feature branch) | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/step-13-cloudflare-workflows/spec.md`

## Summary

Step 13 copies step 12's multi-tenant server and adds year-end sales reports built by a Cloudflare
Workflow, in the same Worker that serves `/mcp`.

**Starting a report** (`start_sales_report`, any member or admin):

- The tool checks the step 11 change limit and the year (2000 to the current UTC year).
- It saves a new run in Neon as `building`, with a UUID as its run ID.
- It creates a Workflow instance named `<orgId>-<runId>`, whose params carry the step 7 tenant
  envelope, the run ID and the year, and answers at once (research R3, R4, R12).

**Building it** (the `SalesReportWorkflow`, one saved step at a time, research R5 to R8):

- `start run` counts the year's orders.
- `read orders page <n>` reads 500 orders at a time by order number, and Postgres sums them by
  month, product and customer, in whole cents. Each step returns only the sums.
- `compute totals` merges the pages, and `save report` writes the report and its lines to Neon and
  moves the run to `waiting`, with 7 days to approve.
- Every step is retried up to three times (10, 20, 40 seconds) for a problem that may pass, and is
  safe to run again. A run that can't finish ends `failed` with a clear error.

**Approving and publishing** (research R7, R11):

- `approve_report` (admins only) claims the approval in Neon (`waiting → approved`, who and when),
  then sends the `report-approval` event; if the send fails, it undoes the claim.
- The run's `publish report` step locks the run's row and, **under the lock and right before it
  writes**, reads from D1 that the approver is still an admin and the starter still a member. Then
  it publishes once, or ends the run `refused` with the reason.
- No approval in 7 days: the wait times out, and the run ends `expired`.

**Checking** (`get_report_status`): the company's runs by ID or the latest, from Neon, with the
instance's status for a run still in progress; a short summary once the report is saved (research
R10).

**New in Neon**: two tables, `sales_reports` and `sales_report_lines`, in every tenant database, under
forced row-level security (data-model.md). No new npm package.

## Technical Context

- **Language/Version**: TypeScript 7 (type check only), Node 26 for the scripts (unchanged).
- **Primary Dependencies**: as step 12. No new package:
  - `WorkflowEntrypoint`, `WorkflowStep`, `WorkflowEvent` from `cloudflare:workers`, and
    `NonRetryableError` from `cloudflare:workflows`; the binding's types come from `wrangler types`;
  - the tests use `introspectWorkflow` and `introspectWorkflowInstance` from `cloudflare:test`
    (`@cloudflare/vitest-plugin` 1.10.2) (research R14).
- **Storage**:
  - as step 12 (D1 for sign-in, KV for the cache, Neon through Hyperdrive in two tiers, the
    `UserState` Durable Objects, the two import queues);
  - Neon migration `0017_sales_reports.sql`: `sales_reports` and `sales_report_lines`;
  - one Workflow, `learn-mcp-step-13-sales-report` (binding `SALES_REPORT`).
- **Testing**: Vitest 5.1.2 with `@cloudflare/vitest-plugin` in the Workers runtime. The Workflow runs
  in the local runtime; the tests change it with `mockStepError`, `mockEvent`, `forceEventTimeout`
  and `disableRetryDelays`, and wait with `waitForStatus` and `waitForStepResult`.
- **Target Platform**: Cloudflare Workers (`learn-mcp-step-13`) on the Workers Free plan, on the
  second free account; claude.ai, Claude Desktop and ChatGPT.
- **Project Type**: a remote MCP server (one Worker) with one Durable Object class, one queue
  producer, two queue consumers and one Workflow.
- **Performance Goals**:
  - Starting a report answers in under 5 seconds (SC-001): one insert and one `create`.
  - A report for 5,000 orders is ready within 2 minutes (SC-002): about 15 steps, each one database
    round trip or none.
- **Constraints**:
  - Workflows Free: 1,024 steps per instance, 10 ms of CPU per step, 1 MiB per step result and per
    event, 3,000 steps a day, 100 running instances (waiting ones don't count), finished instances
    kept 3 days (research R1).
  - About 0.5 to 1 GB of free memory here, so tests run one file at a time.
  - Neon is at its branch limit again; the learner makes room before the live setup (research R16).
- **Scale/Scope**: three tools, one Workflow class with eight named steps, two tables, two companies
  in two tiers.

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - Every story maps to the README's six build prompts, testing targets and submission checklist.
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - One new path outside the step folder, not bootcamp-owned: the CI workflow in
    `.github/workflows/`.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - **The design**:
    - Every run carries the envelope from `envelopeFor(ctx)`. Each step takes the company and person
      only from it, and opens its transaction for that company only, so row-level security hides
      every other company's runs and orders.
    - The run must be in that company's records, or the step stops without retrying.
    - Instance IDs start with the company and are built only from the verified company and a run
      found in its records (research R3); tools never reach an instance before that.
    - Roles are read from D1 under the run's lock before publishing, never carried in params or
      the event.
    - The three tools take strict inputs, so `org_id` or `user_id` is refused.
    - The two new tables have forced row-level security and the company in every key.
  - **The tests**:
    - `test/tenancy/cross-tenant.test.ts`: another company's run ID gets the not-found answer from
      status and approval and changes nothing; a run started with one company's envelope and another
      company's run ID writes nothing anywhere; each report counts only its company's orders. Both
      directions, both tiers.
    - `test/reports/authority.test.ts`: the approver demoted between approval and publish, the
      approver removed, the starter removed.
    - `test/strict-inputs.test.ts`: the three tools refuse `org_id` and `user_id`.
    - The data-matrix, row-level-security and connector-role tests, through the shared table lists.
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅ Params and events hold no
  token or secret. The Workflow needs no secret. The example files keep their placeholders.
- [x] **G4 Every Testing target maps to a test or a manual check.** ✅
  - Totals, retries, the failed run, idempotent saves and publishing, approval, expiry, authority at
    run time, tenant isolation: the test files above and in quickstart section 2.
  - claude.ai and ChatGPT with a report started, checked and approved: quickstart section 5.
  - Where to watch runs and how to test a retried step: quickstart sections 5 and 6, recorded in
    NOTES.md with the date.
- [x] **G5 Stack and spec comply.** ✅
  - `createMcpHandler`, SDK v2, Zod 4 strict objects, MCP 2026-07-28.
  - The Workflow is defined and bound in the Worker that serves `/mcp` and driven from MCP tools, as
    AGENTS.md asks: ordered steps, a wait for an event, per-step retries and a status the model
    can check.
  - Nothing is kept in Worker memory between requests or steps.
- [x] **G6 The step is isolated.** ✅
  - Its own folder, Worker, D1 database, KV namespace, Neon branch, two Hyperdrive configurations,
    Durable Object namespace, two queues, Workflow and test cluster.
  - Step 12 keeps all of its own.
- [x] **G7 Human in the loop.** ✅
  - Claude doesn't commit or push unless the learner asks for this step.
  - Making room on Neon is the learner's choice. The resources, the secret, the deploy and anything
    on the live branch wait for one yes.

**Re-check after Phase 1**: still ✅ on all seven.

- No new npm package. One Neon migration, applied to every tenant database.
- The connector role gains only what the report tables need (data-model.md): no `DELETE`, and
  `UPDATE` only on the state columns.

## Project Structure

### Documentation (this feature)

```text
specs/step-13-cloudflare-workflows/
├── plan.md              # this file
├── research.md          # R1 to R16
├── data-model.md        # the two tables, the states, the params, the event, a page's result
├── quickstart.md        # setup, tests, live setup and checks
├── contracts/
│   ├── mcp-tools.md              # start_sales_report, get_report_status, approve_report
│   └── sales-report-workflow.md  # the steps, what each saves, retries
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (the step folder is the project root)

```text
step-13-cloudflare-workflows/
├── db/migrations/0017_sales_reports.sql   # sales_reports, sales_report_lines, row-level security, grants
├── src/
│   ├── index.ts                    # exports SalesReportWorkflow
│   ├── server.ts                   # registers the three tools
│   ├── reports/
│   │   ├── names.ts                # the Workflow name, event type, window, page size, step names, retries (pure)
│   │   ├── params.ts               # the params and event schemas, reportInstanceId, the year rule (pure)
│   │   ├── totals.ts               # merging pages, sorting, the summary, cents to money (pure)
│   │   ├── store.ts                # the SQL: save a run, read a page, save, claim, publish, expire, fail, status
│   │   ├── authority.ts            # the three refusal reasons from two roles (pure)
│   │   └── workflow.ts             # SalesReportWorkflow: the steps, retries, logs
│   ├── sales/schema-info.ts        # the two tables in describe_schema's row counts
│   └── tools/
│       ├── start-sales-report.ts   # startReport(ctx, env, year, create)
│       ├── get-report-status.ts
│       └── approve-report.ts       # approveReport(ctx, env, runId, send)
├── test/
│   ├── reports/
│   │   ├── report-tables.test.ts   # migration 0017, both databases
│   │   ├── params.test.ts, totals.test.ts, authority-reasons.test.ts
│   │   ├── store.test.ts           # pages, snapshot, idempotent saves; both tiers
│   │   ├── workflow.test.ts        # totals, a retried step, a failed run, idempotent saves; both tiers
│   │   ├── authority.test.ts       # demotion and removals between approval and publish
│   │   └── expiry.test.ts
│   ├── build/workflow-config.test.ts  # Node: wrangler.jsonc names the Workflow for step 13
│   ├── start-sales-report.test.ts
│   ├── get-report-status.test.ts
│   ├── approve-report.test.ts
│   ├── tenancy/cross-tenant.test.ts  # new attempts
│   ├── strict-inputs.test.ts         # the three tools
│   ├── helpers/company-tables.ts     # the two tables
│   └── connector-role.test.ts        # the two tables
├── wrangler.jsonc                  # the Workflow; step-13 names; compatibility_date
└── NOTES.md
```

**Structure Decision**: the report code gets its own folder, `src/reports/`, as step 12's import code
got `src/imports/`. The pure parts (params, totals, refusal reasons) are kept apart from the parts that
touch the database or the Workflow, so most rules are tested without either.

## Risks

- **CPU on the Free plan** (10 ms per step): each step mostly waits on the database, and Postgres does
  the sums. Step 12's queue runs measured 19 to 81 ms and were not stopped. The live check reads a
  step's CPU time; if steps are stopped, the page size goes down (a constant).
- **Workflow tests in this plugin version**: if introspection doesn't capture an instance created
  inside a tool call, the tests create instances with known IDs and test the tools' saves and sends
  separately (research R14).
- **Instance ID characters**: if a hyphenated company-and-run ID is refused, the instance ID becomes
  the run ID alone, and status and approval still find the run in Neon first (research R3).
- **Neon branch room**: the live branch waits for the learner's choice of what to delete.

## Changed while building

- **Not-found answers are errors** (T029, T032): the contract said `isError: false` with no
  structured run, but the MCP SDK refuses a result that isn't an error and has no structured content
  from a tool with an output schema. `get_report_status` and `approve_report` answer not found with
  `isError: true`, as step 12's `get_import_status` does, in the contract's words, the same for
  every case.
- **Status amounts carry the company's currency** (T029): as every tool that shows amounts since step
  07 (FR-026), `get_report_status` gives `currency`, and its text writes amounts as the other tools
  do ("28,000.00 PKR").
- **A failed run's answer uses its error as it is** (T032): the error already says what to do next,
  so `approve_report` doesn't add "Start a new report to try again." after it.
- **An event that isn't the claim's waits for the next** (T033, T035): `publish report` writes only
  for the admin whose claim it is (R11). An event that names anyone else (possible only when a send
  failed after its event arrived, the claim was undone and then made again) changes nothing and gives
  back the run's state, and the run waits for the next event for what is left of its window: the
  first wait is `7 days`, a later one the time to `approve_by`. Without it, such a run would stay
  `approved` for good.
- **The test database's settings** (T004): the git-ignored `.env.test` was made from step 12's, with
  port 54337.
- **A scratch database's drop has a fallback** (T052): `DROP DATABASE … WITH (FORCE)` in
  `test/helpers/pg.ts` is refused (42501) when an autovacuum worker has just opened the scratch
  database, because `stockroom_owner` may end only its own sessions. For that error only, the helper
  runs a plain `DROP DATABASE`, which stops the worker itself.
- **Exactly 100,000 orders is allowed** (T053, the review round): research R5 stopped the loop with
  "too many orders" at a full 200th page, which refused a year of exactly 100,000 orders with a
  message saying "more than 100,000". After 200 full pages the loop now reads one more page only to
  check: an empty one ends the loop, and any order on it ends the run with "too many orders". A run
  is at most one step longer.
- **The runs were found with Wrangler, not the dashboard** (T050), as the task allows: `describe`
  gives each step's tries and timing, and `wrangler tail` gives each run's CPU time, for one
  invocation of all its steps; neither splits CPU time by step.

## Complexity Tracking

No constitution violation to justify. Two choices that add code, both for the spec:

- The approval claim in Neon before the event (instead of the event alone): FR-015 records who
  approved and when, and makes a second approval answer "already approved".
- Status reads the instance as well as Neon for runs in progress: a run whose failure couldn't be
  recorded still shows as failed.
