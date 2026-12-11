# Implementation Plan: Step 14 Long-Running Work with Tasks

**Branch**: `main` (no feature branch) | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/step-14-tasks/spec.md`

## Summary

Step 14 copies step 13's multi-tenant server and puts its sales report Workflow behind the MCP Tasks
extension (`io.modelcontextprotocol/tasks`, version 2026-07-28), in the same Worker that serves
`/mcp`.

**Starting a task** (`generate_sales_report`, any member or admin):

- A period of whole months, at most 24, the current year to date by default (research R8).
- The tool saves a run in Neon and creates its Workflow instance, as step 13 does, then answers at
  once with a task handle: the instance ID `<orgId>-<runId>` (research R5).
- A 2026-07-28 client that didn't declare Tasks on the call gets `-32021` from a small gate before
  the MCP handler; a 2025 client gets an error result. Both name the fallback tools (research R4).

**Following it** (`tasks/get`, any member or admin of the company):

- The status comes from the run's state in Neon, with the instance asked only while the run is in
  progress: `working` with the step and pages read, `input_required`, `completed` with the saved
  report as the result, `cancelled` with the reason, and `failed` only for a job that stopped without
  recording why. A failed build is a completed task with an error result, as the extension requires
  (research R7, R12).

**The question** (more than 12 months): after counting the orders, the job moves the run to
`awaiting_confirmation`, and `tasks/get` carries one elicitation form stating the months and orders
(research R9). `tasks/update` from the starter records the answer in Neon, then sends
`report-confirmation`; the job, under the run's lock, re-checks in D1 that the starter is still a
member, then builds or ends `cancelled`. No answer in 24 hours ends it `cancelled` (research R10).

**Cancelling** (`tasks/cancel`, the starter or an admin): a conditional update to `cancelled`, then
`terminate()` on the instance; `save report` stays conditional, so a cancelled task never has a
report (research R11).

**Unchanged for clients without Tasks**: `start_sales_report`, `get_report_status` and
`approve_report` work on the same runs; status shows the period and the new states. A TaskStatus
screen, linked from `generate_sales_report` and `get_report_status`, shows progress and then the
report (research R13).

**New in Neon**: migration `0018_report_tasks.sql` changes `sales_reports` (data-model.md). No new npm
package.

## Technical Context

- **Language/Version**: TypeScript 7 (type check only), Node 26 for the scripts (unchanged).
- **Primary Dependencies**: as step 13. No new package:
  - the extension is built from the SDK's public pieces (`@modelcontextprotocol/server` 2.4.0):
    `setRequestHandler` with Zod schemas, `registerCapabilities`, `ctx.mcpReq.envelope` (research R3);
  - `@modelcontextprotocol/ext-tasks` is not added: it is client-side.
- **Storage**:
  - as step 13 (D1 for sign-in, KV for the cache, Neon through Hyperdrive in two tiers, the
    `UserState` Durable Objects, the two import queues);
  - Neon migration `0018_report_tasks.sql`: the period, the question, progress, cancellation;
  - one Workflow, `learn-mcp-step-14-sales-report` (binding `SALES_REPORT`).
- **Testing**: Vitest 5.1.2 with `@cloudflare/vitest-plugin` 1.10.2 in the Workers runtime. Task calls
  go through a raw 2026-07-28 helper, because the SDK client refuses a task handle; the Workflow uses
  `mockEvent`, `forceEventTimeout` and `waitForStatus("terminated")` (research R14).
- **Target Platform**: Cloudflare Workers (`learn-mcp-step-14`) on the Workers Free plan, on the
  second free account; claude.ai, Claude Desktop and ChatGPT.
- **Project Type**: a remote MCP server (one Worker) with one Durable Object class, one queue
  producer, two queue consumers and one Workflow, now also serving the Tasks extension.
- **Performance Goals**:
  - A task handle in under 5 seconds (SC-001): one insert and one `create`, as step 13.
  - 12 months of 5,000 orders completed within 2 minutes (SC-002): step 13's steps; the question adds
    none below 13 months.
  - A cancel stops the job within 10 seconds (SC-005): one update and one `terminate()`.
- **Constraints**:
  - Workflows Free as step 13 found it (step 13 research R1): a long report adds 3 to 4 steps, and a
    waiting instance doesn't count against the 100 running ones. `waitForEvent` takes 1 second to 365
    days, so 24 hours fits.
  - About 0.5 to 1 GB of free memory here, so tests run one file at a time.
  - Neon is at its branch limit; the learner makes room before the live setup.
- **Scale/Scope**: one new tool, three extension methods, one screen, one migration, two companies in
  two tiers.

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - The stories map to the README's six prompts (copy, plan from the support matrix, task-based tool,
    progress and cancellation with the `input_required` question, the widget, the tests and test
    plan), its testing targets and its submission checklist.
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - One new path outside the step folder, not bootcamp-owned: the step's CI workflow.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - **The design**:
    - A handle counts only if its company prefix is the caller's, from the verified token, and the
      run is found in that company's records under row-level security (research R5). Another
      company's, malformed and unknown handles get one answer, and a foreign prefix never reaches a
      database.
    - Every run carries `envelopeFor(ctx)`; each step takes the company and person only from it.
    - The answer counts only from the starter, and only while still a member, read from D1 under the
      run's lock (research R10). Roles are never carried in params or events.
    - The tool's input is strict, so `org_id` or `user_id` is refused; the three methods take only a
      handle and answers.
  - **The tests**:
    - `test/tenancy/cross-tenant.test.ts`: `tasks/get`, `tasks/update` and `tasks/cancel` with the
      other company's handle, in both directions and both tiers: the not-found answer, and neither run
      changes; each report counts only its company's orders.
    - `test/tasks/authority.test.ts`: the starter removed while the task waits, at the answer and at
      the end of the wait; the starter demoted, whose answer still counts.
    - `test/tasks/confirmation.test.ts`: another member's answer refused.
    - `test/strict-inputs.test.ts`, and the data-matrix, row-level-security and connector-role tests.
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅ Handles, params and events
  hold no token or secret; the example files keep their placeholders.
- [x] **G4 Every Testing target maps to a test or a manual check.** ✅
  - Cross-tenant refusal, cancel terminating the run, the starter removed in `input_required`, a
    confirmed long report completing and a declined one cancelled: the test files in quickstart
    section 2.
  - Claude and ChatGPT starting, watching, cancelling and retrieving a report, or the fallback with a
    support note: quickstart section 5.
- [x] **G5 Stack and spec comply.** ✅
  - `createMcpHandler`, SDK v2, Zod 4, MCP 2026-07-28; the Tasks extension as its 2026-07-28
    specification says (research R1), Beta, with the step 13 tools kept as the fallback, as AGENTS.md
    asks for extensions still rolling out.
  - The Workflow is the engine behind the tasks, in the Worker that serves `/mcp`, as AGENTS.md's
    stack table says. Nothing is kept in Worker memory between requests or steps.
- [x] **G6 The step is isolated.** ✅ Its own folder, Worker, D1 database, KV namespace, Neon branch,
  two Hyperdrive configurations, Durable Object namespace, two queues, Workflow and test cluster.
  Step 13 keeps all of its own.
- [x] **G7 Human in the loop.** ✅ Claude doesn't commit or push unless the learner asks for this step.
  Making room on Neon is the learner's choice; the resources, the secret, the deploy and anything on
  the live branch wait for one yes.

**Re-check after Phase 1**: still ✅ on all seven.

- No new npm package. One Neon migration, applied to every tenant database.
- The connector role gains `UPDATE` only on the columns that change (data-model.md): still no
  `DELETE`, and never the period, the company, the run or who started it.

## Spec changes made while planning

The extension's current version differs from what the spec assumed in four places; spec.md is updated:

- No `tasks/list` in this version: "listing tasks" is gone from FR-019 and User Story 6.
- `tasks/update` and `tasks/cancel` answer an empty acknowledgement; reading the task shows the
  outcome (FR-014, FR-018, User Stories 4 and 5).
- A failed build is a completed task with an error result; `failed` is only for a job that stopped
  without recording why (FR-009, FR-010, User Story 2).
- Clients without Tasks: nothing is started, and the answer names the fallback tools (`-32021` for
  2026 clients); a client that can't show forms can't start more than 12 months (FR-008, FR-013).

## Project Structure

### Documentation (this feature)

```text
specs/step-14-tasks/
├── plan.md              # this file
├── research.md          # R1 to R15
├── data-model.md        # migration 0018, the states, the params, the events, a task's fields
├── quickstart.md        # setup, tests, live setup, the test plan for each client
├── contracts/
│   ├── tasks-extension.md      # the capability, generate_sales_report, the gate, tasks/get, update, cancel
│   ├── report-task-workflow.md # the steps as step 14 changes them
│   └── report-tools.md         # start_sales_report, get_report_status, approve_report, the screen
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (the step folder is the project root)

```text
step-14-tasks/
├── db/migrations/0018_report_tasks.sql   # the period, question, progress, cancellation; grants
├── src/
│   ├── index.ts                    # the gate between the /mcp guard and the MCP handler
│   ├── server.ts                   # registers generate_sales_report and the tasks extension
│   ├── tasks/
│   │   ├── names.ts                # the extension ID, the input key, the poll interval, the messages (pure)
│   │   ├── handle.ts               # a handle to a run ID, for the caller's company only (pure)
│   │   ├── declared.ts             # what one request declared: Tasks, form elicitation (pure)
│   │   ├── view.ts                 # a run and its instance to a task (pure)
│   │   ├── answer.ts               # an inputResponses entry to confirmed, declined or invalid (pure)
│   │   ├── gate.ts                 # -32021 for a 2026 call of generate_sales_report without Tasks
│   │   └── extension.ts            # the capability; tasks/get, tasks/update, tasks/cancel
│   ├── reports/
│   │   ├── period.ts               # the period rules and months (pure)
│   │   ├── names.ts, params.ts, totals.ts   # step 14 names, the period, month lines for the period
│   │   ├── store.ts                # ask, record or undo an answer, take it, end the wait, cancel; updated_at
│   │   └── workflow.ts             # the question loop; stops when the run is cancelled
│   ├── tools/
│   │   ├── generate-sales-report.ts  # the task-based tool
│   │   ├── start-sales-report.ts     # the year as a period
│   │   └── get-report-status.ts      # period, new states, handle, progress; links the screen
│   └── widgets/resources.ts        # the fourth screen
├── widgets/task-status/            # the TaskStatus screen, with its pure view logic
├── test/
│   ├── helpers/tasks-client.ts     # raw 2026-07-28 requests for task calls
│   ├── tasks/                      # handle, view, answer, declared, gate (pure); tasks-client;
│   │                               # generate-sales-report, lifecycle, confirmation, authority, cancel
│   ├── reports/                    # period; 0018 on both databases, with the backfill; moved to periods
│   ├── capabilities.test.ts        # server/discover lists the tasks extension
│   ├── get-report-status.test.ts, start-sales-report.test.ts
│   ├── tenancy/cross-tenant.test.ts  # the task attempts
│   ├── strict-inputs.test.ts, connector-role.test.ts
│   └── build/workflow-config.test.ts # step-14 names
├── wrangler.jsonc                  # the Workflow; step-14 names; compatibility_date
└── NOTES.md
```

**Structure Decision**: the extension gets its own folder, `src/tasks/`, as the reports got
`src/reports/` in step 13. Its rules (handles, views, answers, declarations) are pure and tested
without a database; only `extension.ts` and `gate.ts` touch requests.

## Risks

- **Client support**: Claude may not declare Tasks on the learner's plan, and ChatGPT may not declare
  it, or may speak the 2025 protocol. The fallback covers both; the logs and NOTES.md record what each
  client did (research R2).
- **Screens for tasks**: a host may not draw a screen for a task's result. The screen is also linked
  from `get_report_status`, which every client can call (research R13).
- **The SDK and the task handle**: that `tools/call` passes a task handle through was read in SDK
  2.4.0's code, not documented; the first task test proves it on the wire, and the version is pinned.
- **Forms inside tasks**: a client that follows tasks but can't show forms can't confirm a long
  report; such a call is refused up front with "choose 12 months or fewer" (research R9).
- **Neon branch room**: the live branch waits for the learner's choice of what to delete.

## Changed while building

Recorded during `/sp.implement` (2026-12-10). The task notes in tasks.md give the details.

- **Migration 0018**: the confirmation check uses `answer IS NOT DISTINCT FROM 'confirmed'`. A plain
  `=` gives NULL for a missing answer, and a check lets NULL through (T007 caught it).
- **The run's times**: `saveRun` also gives back the run's `created_at` and `updated_at`, which the
  task handle's answer needs.
- **One way to start a run**: `start_sales_report` and `generate_sales_report` both start runs
  through `launchRun`.
- **27 tools, not 26**: step 13 already had 26. The cross-tenant suite's attempt 8 now uses a client
  that declares Tasks, as the strict-inputs and write-limit clients do. Otherwise
  `generate_sales_report` would stop at the gate instead of reaching its input check.
- **The gate**: `withMcpCors` is exported from `src/auth/mcp-guard.ts`. The Workers `TextDecoder`
  type needs `ignoreBOM: false` beside `fatal: true`.
- **-32021**: the words are the contract's (`TASKS_REQUIRED`), because the SDK's own default
  differs. The SDK sends -32021 with HTTP 400, and `-32602` and `-32603` with HTTP 200.
- **Shared texts**: `summaryText`, `when` and `count` are exported from
  `src/tools/get-report-status.ts`. The task's result, its deadline and its question use them.
- **Reading an answer**: the SDK lifts `inputResponses` out of the request's params. It drops an
  entry that isn't a bare object and names its key in `droppedInputResponseKeys`, so `readAnswer`
  treats a dropped `confirm-period` as an invalid answer.
- **The starter's re-check**: `take answer` and `end wait` read the starter's role before any
  write, so a removed starter ends the run `cancelled` whatever the answer. The Workflow builds the
  D1 role reader once, and the approval uses it too.
- **Cancelling**: `start run` and each page step give back `{ stopped }` for a run that is no longer
  building. When nothing was saved, the save step reads the run's state. In each case the job then
  ends with that state. `tasks/update` and `tasks/cancel` share one `readRun`.
- **Cross-tenant attempts 28 to 31** passed on their first run, because `runOf` (US2) already
  compared the handle's company before any query. Each attempt has a check showing it can fail.
- **get_report_status**: before `start run` has counted the orders, `progress` has
  `pages_total: null`.
- **The TaskStatus screen**: both tools are registered with `registerAppTool`, which sets the
  standard `_meta.ui.resourceUri` and the older flat key, as step 09's three tools are.
  `test/helpers/screen-types.ts` keeps the screen's type in step with get_report_status's output.
  When an ask fails, the screen stops asking and says why, as step 09's screens do.
- **A second Neon project**: the project `learn-mcp` was full (10 branches in one chain from step 05,
  and Neon won't delete a branch that has children). With the learner's yes, step 14 lives in a new
  project, `learn-mcp-2`, on a branch `step-14` from its `main`. With no step-13 branch there,
  `db:migrate:all:live` built both databases from 0001 to 0018, and the made-up people, companies and
  data were made again. Step 15's branch comes from `step-14` there.
- **The gate logs its answer**: the live tail showed that a -32021 answer logged nothing, because the
  call never reaches the tool, so a client without Tasks left no line (research R2). The gate now logs
  the tool's line, with `tasks_declared: false` and `needs_tasks`. As the contract says, the lines
  name no protocol era (research R2 did); the answer shows it: HTTP 400 and -32021 for a 2026-07-28
  call, the tool's `isError` for a 2025 one.
- **The answer window (review round)**: recording an answer also needs `answer_by > now()`. "End
  wait" runs a moment after the window ends and takes any answer recorded by then, so a yes sent in
  that moment built a report, which FR-015 rules out. A late answer is now acknowledged and changes
  nothing (`contracts/tasks-extension.md`, `tasks/update` item 2). A new test also covers the wait's
  second round: a job woken with no answer recorded waits again under the same step names, which the
  engine tells apart by their count.

## Complexity Tracking

No constitution violation to justify. Three choices that add code, each for the spec or the extension:

- The `-32021` gate before the MCP handler: the extension requires that error, and `McpServer` turns
  a tool's errors into results (research R3, R4).
- The answer recorded in Neon before its event, as step 13's approval claim: a second answer changes
  nothing, and an answer is never lost with its event (research R10).
- Refusing a long report up front for a client that can't show forms: otherwise its task would wait
  24 hours for a question nobody can see (research R9).
