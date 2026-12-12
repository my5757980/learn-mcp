# Tasks: Step 14 Long-Running Work with Tasks

**Input**: Design documents from `specs/step-14-tasks/` (plan.md, spec.md, research.md,
data-model.md, contracts/, quickstart.md)

**Tests**: yes, failing first, as the constitution requires (V, tests outrank grades) and as in step
13.

- Server tests run in the Workers runtime, one file at a time, never two Vitest runs at once. Check
  free memory before each run: below about 900 MB, don't start.
- The Node tests (`test/build/`, `test/widgets/`) run with `vitest.widgets.config.ts`.
- Task calls (`tools/call` that returns a task, `tasks/get`, `tasks/update`, `tasks/cancel`) go
  through `test/helpers/tasks-client.ts`, because the SDK client refuses a task handle (research
  R14). The fallback tools and `server/discover` keep using the SDK client.
- Workflow tests dispose every introspector (`await using`). Instances that a tool creates are reached
  with `introspectWorkflow` (`modifyAll`), since their IDs aren't known in advance.

**Paths**: relative to `step-14-tasks/`, unless they start with `specs/` or `.github/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story from spec.md (US1 to US9).

**Story order**: the P1 stories first, then P2, then P3. Among the P1 stories, US2 (following a task)
comes straight after US1, so the MVP is a task that can be started and followed; US4 (only the starter
answers, still a member) comes straight after US3 (the question), so no answer is taken without its
checks for longer than one phase. Every method gets its own not-found test in its own story, and US6
adds the full cross-tenant suite once all three methods exist.

---

## Phase 1: Setup

- [X] T001 Check, read-only, where step 13 stands: `git status` and `git log -1`. Step 13 is committed
  (fee0157), tagged `step-13-done` and pushed. Still uncommitted, to go with step 14's commit: the
  post-push records of steps 11 to 13 (three NOTES.md and three tasks.md), PHR 151,
  `specs/step-14-tasks/` and PHRs 152 onward. PHRs 109 and 110 stay out of every commit.
  - Done 2026-12-10: `main...origin/main` with nothing ahead; the uncommitted files are exactly the
    ones listed.
- [X] T002 Copy step 13 into `step-14-tasks/`, following AGENTS.md "Copying a step". List the plan
  before creating anything:
  - Copy source and config only. Leave out README.md, NOTES.md, the screenshots, `node_modules/`,
    `.wrangler/`, `dist/`, `.dev.vars`, `.env*` (but keep `.env.example` and `.dev.vars.example`) and
    the generated modules (built skills and screens).
  - Keep the step folder's own `.gitignore`. The step's README.md, already in the folder, is never
    touched.
  - Done 2026-12-10: step 13's code was the same as its commit (only NOTES.md had changed since), so
    its 282 git-tracked files were copied, less README.md, NOTES.md and the two screenshots. That
    leaves out everything git ignores: `node_modules/`, `widgets/dist/`, `.dev.vars`, `.env.live`,
    `.env.test` and the two generated modules. The step's README.md is unchanged.
- [X] T003 Rename step 13's identifiers to step 14's, and give the step its own settings:
  - the Worker (`learn-mcp-step-14`), `package.json`, the server's name in `src/server.ts`,
    `BETTER_AUTH_URL` (a placeholder until the live setup), the D1 name `learn-mcp-step-14-auth`, the
    queues `learn-mcp-step-14-order-imports` and `learn-mcp-step-14-order-imports-dlq`
    (`wrangler.jsonc` and `src/imports/queue-names.ts`), the Workflow
    `learn-mcp-step-14-sales-report` (`wrangler.jsonc` and `src/reports/names.ts`), and the other
    resource names, with placeholder IDs;
  - every other step 13 name in the code and tests, found with `grep -rn "step-13"` (among them the
    test client's name `step-13-tests` in `test/helpers/mcp-client.ts`), keeping the comments that
    cite step 13's specs as they are;
  - `compatibility_date` set to the UTC day of the copy (`date -u +%F`), or kept at step 13's date
    if the installed workerd can't run it yet (noted here and in the comment);
  - the test port 54338 and the test cluster `learn-mcp-step-14-pg` (`vitest.config.ts`,
    `test/global-setup.ts`, `.env.example`), and the git-ignored `.env.test` made from step 13's with
    that port;
  - a fresh `.dev.vars` from `.dev.vars.example` with a newly generated `BETTER_AUTH_SECRET`, never
    printed.
  - Done 2026-12-10: the names, the port 54338, the cluster `learn-mcp-step-14-pg`, `.env.test`
    and the fresh `.dev.vars` (both git-ignored). `wrangler.jsonc` has placeholder IDs (all zeros;
    HYPERDRIVE_SAFFRON's ends in 1, as the connector script expects) and a placeholder
    `BETTER_AUTH_URL` (`https://learn-mcp-step-14.example.workers.dev`) until T065.
    `compatibility_date` stays 2026-12-06, as its comment says: T004 installed the same workerd
    (1.20261129.1), which runs dates up to 2026-12-06.
- [X] T004 `npm install`, then `npm run typecheck`.
  - Done 2026-12-10: 336 packages from the npm cache; the lockfile is step 13's apart from its name.
    npm left the same three packages' install scripts unrun as in steps 12 and 13. The type check
    passes (`tsc` and `tsc -p widgets`), and `wrangler types` writes the same
    `worker-configuration.d.ts` as step 13's.
- [X] T005 Run every step 13 test in the copy, one file at a time: the Workers files, then the Node
  files. All must pass before anything new is added (FR-002). Record the counts here.
  Done 2026-12-10: all pass. 86 Workers files, 1,507 tests, in 18 vitest runs of up to 5 files, one
  run at a time with at least 900 MB free; then 13 Node files, 133 tests, in 3 runs of up to 6.
  1,640 tests in all.
- [X] T006 [P] Add the CI workflow `.github/workflows/step-14-tasks.yml`, from
  `.github/workflows/step-13-workflows.yml`, with the step folder, port and cluster changed (FR-027).
  Done 2026-12-10: the folder, paths, cache path, name and port 54338 changed; the cluster's name
  lives in test/global-setup.ts (T003), and CI sets no other.

**Checkpoint**: step 14 is step 13 under a new name, and every step 13 test passes.

---

## Phase 2: Foundational (blocks every story)

**Purpose**: migration 0018, the report code moved from a year to a period with every step 13
behaviour kept, the pure task modules, the raw test helper and the declared capability.

- [X] T007 [P] Write failing `test/reports/report-tasks-migration.test.ts`, on both test databases
  (data-model.md):
  - after 0018, `sales_reports` has `period_start` and `period_end` (`NOT NULL`) and no
    `report_year`, with the nine-state check;
  - each new rule refuses a bad row: a period day other than the first, before 2000-01, an end before
    its start, 25 months; a question for 12 months or fewer, `answer_by` not after `asked_at`,
    `awaiting_confirmation` without `asked_at`; an answer without a question, `answer` without
    `answered_at`; a reason or `cancelled_by` without `cancelled`, `cancelled` without a reason or
    without `ended_at`; a saved report over 12 months without `answer = 'confirmed'`;
  - row-level security is still enabled and forced;
  - in a scratch database migrated to 0017 with a run saved, 0018 fills its period with January and
    December of its year.
  Done 2026-12-10: 30 tests, red before 0018, green after.
- [X] T008 [P] Update `test/reports/report-tables.test.ts` and `test/connector-role.test.ts` for the
  shape after 0018: the connector role may `UPDATE` the ten new columns that change, and still not
  `period_start`, `period_end`, `org_id`, `run_id`, `created_by` or `request_id`; no `DELETE`. Also
  `test/describe-schema.test.ts` and `test/helpers/company-tables.ts` wherever they name
  `report_year`.
  Done 2026-12-10: the role's 23 UPDATE columns, sorted byte by byte (COLLATE "C") in both files; report-tables, connector-role, describe-schema, data-matrix and row-level-security pass.
- [X] T009 Write `db/migrations/0018_report_tasks.sql` as data-model.md "What 0018 does, in order"
  says, in the style of 0017 (a header comment that says why; the rules beside each column). Run
  T007 and T008 until they pass.
  Done 2026-12-10: the confirmation check uses `answer IS NOT DISTINCT FROM 'confirmed'`, since a plain `=` gives NULL for a missing answer and a check lets NULL through (T007 caught it). `test/fixtures/reports.ts` moved to the period with it.
- [X] T010 [P] Write failing `test/reports/period.test.ts` (pure, with a fixed "now"):
  - `YYYY-MM` parsing; the defaults (January of the current UTC year to the current UTC month);
  - the bounds (from 2000-01, to the current month, start no later than end, at most 24 months), each
    refused with words that name the allowed periods;
  - the months of a period across a year boundary, in order; its month count;
  - a year's period (`2026` gives 2026-01 to 2026-12); the calendar year of a period, or none;
  - "long" means more than 12 months.
  Done 2026-12-10: 24 tests; the refusals follow the contract's example ("end_month must be from 2000-01 to …") and never repeat a month that isn't YYYY-MM.
- [X] T011 Write `src/reports/period.ts` so T010 passes.
  Done 2026-12-10.
- [X] T012 Move the params to the period: first update `test/reports/params.test.ts` (failing), then
  `src/reports/params.ts` (`ReportParams.period` of two `YYYY-MM` months, checked with
  `src/reports/period.ts`; the year rule kept for `start_sales_report`).
  Done 2026-12-10: 32 tests.
- [X] T013 Move the totals to the period: first `test/reports/totals.test.ts` (a 12-month period across
  a year boundary in order, 1 month, 24 months, no orders), then `src/reports/totals.ts`
  (`mergePages(period, pages)`, one month line per month of the period).
  Done 2026-12-10: 15 tests.
- [X] T014 Move the store to the period: first `test/helpers/reports.ts`, `test/fixtures/reports.ts`
  and `test/reports/store.test.ts` (failing), then `src/reports/store.ts`:
  - `saveRun` saves the period; `startRun` counts the period's orders and saves `orders_to_read` and
    `pages_total`;
  - `readPage` reads the period's dates and saves `pages_read` and the step, only while `building`;
  - `recordFailure` moves `building` or `awaiting_confirmation` to `failed`;
  - every write sets `updated_at`; `readStatus` returns the new columns.
  Done 2026-12-10: 22 tests; `saveRun` also gives the saved run's `created_at` and `updated_at`, for the handle (T025).
- [X] T015 Move the Workflow to the period: first `test/reports/workflow.test.ts`,
  `test/reports/expiry.test.ts` and `test/reports/authority.test.ts` (runs with periods; a period
  with more than 100,000 orders fails at `start run` with the reason), then `src/reports/workflow.ts`
  and `src/reports/store.ts` (`TOO_MANY_ORDERS` says "the period" where it said "the year").
  Done 2026-12-10: workflow 23, expiry 6, authority 12; expiry and authority run on 2001-03 to 2002-02, and the 100,000-order limit is tested once, in the shared tier.
- [X] T016 Keep the step 13 tools working on periods, tests first (`test/start-sales-report.test.ts`,
  `test/get-report-status.test.ts`, `test/approve-report.test.ts`):
  - `src/tools/start-sales-report.ts` saves the year's period, and answers as before;
  - `src/tools/get-report-status.ts` and `src/tools/approve-report.ts` read the period, and keep step
    13's words for a calendar-year run ("for 2026").
  Done 2026-12-10: start 16, status 18, approve 26. Both tools start runs through `launchRun`, which generate_sales_report will share; `year` is null for a period that isn't a calendar year, and the two new states have texts in get_report_status (contract) and approve_report.
- [X] T017 [P] Write failing pure tests `test/tasks/handle.test.ts` and `test/tasks/declared.test.ts`:
  - a handle gives the run ID only for the caller's company: a foreign prefix, a prefix that only
    starts the same, a missing or malformed UUID, extra characters, or more than 100 characters give
    none;
  - Tasks is declared only by an object under `extensions["io.modelcontextprotocol/tasks"]` in the
    request's client capabilities; form elicitation by `elicitation.form` or a bare
    `elicitation: {}`, not by `elicitation.url` alone.
  Done 2026-12-10: 18 and 15 tests, red before the modules, green after.
- [X] T018 Write `src/tasks/names.ts` (the extension ID, the input key `confirm-period`, the poll
  interval 5000, the messages of contracts/tasks-extension.md "Errors"), `src/tasks/handle.ts` and
  `src/tasks/declared.ts`, so T017 passes.
  Done 2026-12-10.
- [X] T019 [P] Write `test/helpers/tasks-client.ts` (research R14): it sends a 2026-07-28 request to the
  Worker's own fetch with the headers (`MCP-Protocol-Version`, `Mcp-Method`, `Mcp-Name`,
  `Authorization`, `Host`, `Accept`) and the `_meta` envelope from the SDK's exported constants,
  declaring the tasks extension and form elicitation unless told not to, and reads a JSON or an
  event-stream answer. Like `connectClient`, it takes a token and a `send` option (`Send`, from
  `test/helpers/mcp-client.ts`). Then `test/tasks/tasks-client.test.ts`: its `tools/list` gives the
  same tool names as the SDK client's.
  Done 2026-12-10: 2 tests; tools/list matches the SDK client's with and without the declarations.
- [X] T020 Write failing additions to `test/capabilities.test.ts`: `server/discover` lists
  `io.modelcontextprotocol/tasks: {}` beside the skills extension and MCP Apps.
  Done 2026-12-10: red before T021.
- [X] T021 Write `src/tasks/extension.ts` with `registerTasksExtension(server, ctx)`, which declares the
  capability through `server.server.registerCapabilities` (the handlers come in their stories), and
  call it in `createServer` (`src/server.ts`), beside the `SkillsExtension`, before the server is
  returned. T020 passes.
  Done 2026-12-10: capabilities 6 tests pass.

**Checkpoint**: 0018 is in every tenant database, step 13's behaviour works on periods, and the
server declares the extension.

---

## Phase 3: User Story 1 - Someone asks for a report and the client gets a task at once (P1) 🎯 MVP

**Goal**: in a client with Tasks, `generate_sales_report` answers at once with a task handle; any
other client gets the fallback words and nothing starts.

**Independent Test**: as a member, call `generate_sales_report` for a 12-month period: the handle
comes back at once, and the run and its instance exist.

### Tests for User Story 1 (failing first)

- [X] T022 [P] [US1] Write failing `test/tasks/generate-sales-report.test.ts`, through the tasks client:
  - a member's call answers in under 5 seconds (SC-001) with the flat `CreateTaskResult`
    (contracts/tasks-extension.md): `resultType: "task"`, `taskId` = `<orgId>-<runId>`, `working`,
    ISO times, `ttlMs: null`, `pollIntervalMs: 5000`, `content: []`;
  - the run is saved `building` with the period and the envelope, and its instance exists with those
    params;
  - no period gives the current year to date; each bad period gives `isError` naming the allowed
    periods, with nothing saved and no instance;
  - the call counts one change, and is refused over the limit; a failed create marks the run failed
    and gives `isError`;
  - a 2025-era call (`connectClient("legacy")`) gets `isError` with the fallback words, and nothing
    is saved.
  Done 2026-12-10: 30 tests (15 in each tier), red (no module), then green. Also: the change limit answers before the period, and a month that isn't YYYY-MM is refused at the input check.
- [X] T023 [P] [US1] Write failing `test/tasks/gate.test.ts`:
  - a 2026 `tools/call` of `generate_sales_report` without Tasks gets HTTP 400, `-32021`, the
    `requiredCapabilities` data, the request's `id` and the guard's CORS headers;
  - with Tasks declared, another tool, another method, a `GET`, or no `Mcp-Method`: the request
    passes; the `=?base64?…?=` form of the name is caught; a body over 64 KiB, or one that isn't
    JSON, passes;
  - through the Worker: `connectClient("modern")`, which declares no Tasks, calling
    `generate_sales_report` gets `-32021`, and nothing is saved.
  Done 2026-12-10: 19 tests, red (no module), then green. Also: with no token the guard's 401 comes first, and a request naming another tool in Mcp-Name gets the SDK's -32020 (research R4), with nothing saved.
- [X] T024 [P] [US1] Add `generate_sales_report` to the tool lists: `test/contract.test.ts` (27 tools;
  its description; `[false, false, false, false]` in the hints table; no output schema),
  `test/strict-inputs.test.ts` (refuses `org_id` and `user_id`, and saves no run),
  `test/write-limit-tools.test.ts` (one change) and `test/helpers/tool-arguments.ts`.
  Done 2026-12-10: red (5 of 59 contract tests), then green. The task said 26 tools; step 13 already had 26, so it is 27. Also needed: `test/capabilities.test.ts` (ALL_TOOLS), and test 8 of `test/tenancy/cross-tenant.test.ts`, whose client now declares Tasks, as the strict-inputs and write-limit clients do, so generate_sales_report reaches its input check or the limit, not the gate. strict-inputs leaves it out of the valid calls (the SDK client refuses a task handle) and adds its extra-field test. Contract 59, capabilities 6, strict-inputs 61, write-limit 10, cross-tenant 60.

### Implementation for User Story 1

- [X] T025 [US1] Write `src/tools/generate-sales-report.ts` (contracts/tasks-extension.md "Order of
  work", steps 1, 2, 3, 5 and 6; step 4 comes with US3): Tasks declared, else the fallback words;
  the change limit; the period; the run saved, then the instance created, as `startReport` does; the
  handle from the saved run's times. One log line with `tasks_declared`. Register it in
  `src/server.ts` with `registerTool`, the description and annotations of the contract, and no
  output schema.
  Done 2026-12-10: registered after the step 13 tools; `npx tsc` passes.
- [X] T026 [US1] Write `src/tasks/gate.ts` (`refuseWithoutTasks(request)`, research R4) and call it in
  `src/index.ts`: wrap the handler that `guardMcp` receives, so the gate runs after the guard's checks
  and before the MCP handler, and answers with the `MCP_CORS` headers.
  Done 2026-12-10: `withMcpCors` is now exported from `src/auth/mcp-guard.ts`; `src/index.ts` passes `gated` to `guardMcp`. Workers' `TextDecoder` type needs `ignoreBOM: false` beside `fatal: true`.
- [X] T027 [US1] Run T022 to T024 one file at a time until they pass, then the capabilities, contract
  and strict-inputs files again.
  Done 2026-12-10: gate 19, tool 30, then contract, capabilities and strict-inputs again, all pass.

**Checkpoint**: a client with Tasks gets a handle at once; any other client is told to use the
fallback; no report work runs inside a call.

---

## Phase 4: User Story 2 - The client follows the task until the report is ready (P1) 🎯 MVP

**Goal**: `tasks/get` gives the task's status and progress, and the report as its result.

**Independent Test**: start a 12-month task and read it until it completes: its result's totals
match the company's orders for the period.

### Tests for User Story 2 (failing first)

- [X] T028 [P] [US2] Write failing `test/tasks/view.test.ts` (pure), for research R7's table:
  - `building` gives `working` with the step; `waiting`, `approved`, `published`, `refused` and
    `expired` give `completed` with the same result; `failed` gives `completed` with `isError: true`
    and the run's error; `cancelled` gives `cancelled` with the reason;
  - `building` with its instance errored, terminated or gone gives `failed` with `-32603`;
  - `createdAt` and `lastUpdatedAt` from the run, `ttlMs: null`, `pollIntervalMs: 5000`;
  - the result: the text with the period, the step 13 summary sentence and the approval note, and the
    structured `run_id`, `task_id`, `period`, `currency` and `summary` (research R12).
  Done 2026-12-10: 11 tests, red (no module), then green. A failed run reads "report failed", a saved report "report saved", in every state after the save.
- [X] T029 [P] [US2] Write failing `test/tasks/lifecycle.test.ts`, in both tiers:
  - right after the handle, `tasks/get` gives `working` (or already `completed`), then `completed`,
    with totals equal to an independent SQL sum for the period (SC-003);
  - the result is unchanged after `approve_report` publishes the report, and after a refusal and an
    expiry (forced);
  - a run that failed with a reason reads `completed` with `isError: true`; a run whose instance was
    terminated by hand while building reads `failed` with `-32603`;
  - a run started with `start_sales_report` reads as a task by its handle;
  - without Tasks declared: `-32021`; without the `Mcp-Name` header: HTTP 400 from the SDK; an unknown
    handle: `-32602` "Task not found.";
  - reading counts no change against the limit.
  Done 2026-12-10: 16 tests (8 in each tier), red ("Method not found"), then green. The terminated case holds the run in `building` with one mocked page error (the engine waits 10 seconds before trying again) and terminates the instance; also a run with no instance at all, reads by a colleague and an admin, and the result checked against get_report_status's summary and currency.

### Implementation for User Story 2

- [X] T030 [US2] Write `src/tasks/view.ts`: a run, its report, the company's currency and the
  instance's status to the task (research R7), and the completed result (research R12).
  Done 2026-12-10: `summaryText` is now exported from `src/tools/get-report-status.ts`, so the result repeats step 13's sentence. `awaiting_confirmation` reads `working` with its step until US3 (T039) adds the question.
- [X] T031 [US2] Add `tasks/get` to `src/tasks/extension.ts` (contracts/tasks-extension.md):
  - `server.server.setRequestHandler("tasks/get", { params, result }, …)` with Zod schemas;
  - Tasks declared on this request, else `MissingRequiredClientCapabilityError` with the
    `requiredCapabilities` data;
  - the handle to a run ID for `ctx.orgId`, else `-32602` "Task not found."; then the run, its report
    and the currency under the company; not found gives the same answer;
  - the instance asked only for a run in progress; a database error gives `-32603` with its
    reference; one log line.
  Done 2026-12-10: `TASKS_REQUIRED` added to `src/tasks/names.ts` (the contract's -32021 words; the SDK's own default differs). The SDK sends -32021 with HTTP 400 and the others with 200. `npx tsc` passes.
- [X] T032 [US2] Run T028 and T029 until they pass.
  Done 2026-12-10: view 11 and lifecycle 16 pass; capabilities 6, contract 59 and get-report-status 18 still pass.

**Checkpoint**: a client starts a report task and follows it to the report. The MVP.

---

## Phase 5: User Story 3 - A long report asks first (P1)

**Goal**: a period over 12 months moves the task to `input_required` with a form stating its size;
a confirmation builds it, and a refusal or silence ends it cancelled.

**Independent Test**: start an 18-month task; the form states 18 months and the orders. Confirm it:
it completes. Start another and decline: cancelled, and no report.

### Tests for User Story 3 (failing first)

- [X] T033 [P] [US3] Write failing `test/tasks/answer.test.ts` (pure): `accept` with `confirm: true`
  confirms; `accept` with `confirm: false`, `decline` and `cancel` decline; any other shape for
  `confirm-period` is invalid; no `confirm-period` key is no answer; other keys are ignored.
  Done 2026-12-10: 18 tests, red (no module), then green. The SDK lifts `inputResponses` out of the params and drops an entry that isn't a bare object, naming its key, so `readAnswer` reads the dropped keys too.
- [X] T034 [P] [US3] Add to failing `test/tasks/view.test.ts`: `awaiting_confirmation` with no answer
  gives `input_required` with the `confirm-period` form (research R9) stating the period, its months
  and its orders, and the deadline in `statusMessage`; with an answer recorded, `working`, "taking the
  answer".
  Done 2026-12-10: 4 tests, 3 red, then green (a job that stopped while waiting already read as failed).
- [X] T035 [P] [US3] Add to failing `test/reports/store.test.ts`: asking (`building` to
  `awaiting_confirmation`, with `asked_at` and `answer_by` 24 hours later); recording an answer only
  while waiting with none, and a second record matching nothing; undoing a record; taking an answer
  and ending the wait under the row's lock (confirmed back to `building`, declined to `cancelled`
  with the reason; an ended run untouched).
  Done 2026-12-10: 9 tests in each tier (38 in the file), red at the typecheck (no exports), then green.
- [X] T036 [P] [US3] Write failing `test/tasks/confirmation.test.ts`, in both tiers:
  - 18 months gives `input_required` with the form stating 18 months and the counted orders, before
    any page is read (`pages_read` 0, no page step done);
  - a confirmation through `tasks/update` gets the empty acknowledgement, then the task is `working`,
    then `completed` with the right totals;
  - a refusal ends it `cancelled`, "the person who started it declined the report", with no report
    and no lines; no answer (`forceEventTimeout`) ends it `cancelled`, "no answer in time", with no
    report (SC-004);
  - 12 months never asks; over 12 months from a client without form elicitation gets `isError`,
    "choose 12 months or fewer", with nothing saved;
  - a second answer, and an answer after a cancel: acknowledged, nothing changes; a malformed answer:
    `-32602`, and the task still waits; a failed event send: the record undone, and `-32603`;
  - an answer recorded whose event never came is taken when the wait ends;
  - more than 12 months with more than 100,000 orders fails before asking;
  - `tasks/update` without Tasks declared: `-32021`.
  Done 2026-12-10: 19 tests (9 in each tier, and the 100,001 orders in a shared company), red at the typecheck, then green. The answer recorded without its event: end wait's first try fails once (mocked), and the answer is recorded during the engine's 10-second wait. A cancel is made by hand until tasks/cancel (US5); a failed send uses a run with no instance.

### Implementation for User Story 3

- [X] T037 [US3] Add the question to `src/reports/names.ts` (the event `report-confirmation`, the
  24-hour window, the step names `ask for confirmation`, `wait for answer`, `take answer` and
  `end wait`) and to `src/reports/store.ts` (ask, record, undo, take, end the wait), so T035 passes.
  Done 2026-12-10: `ANSWER_EVENT_TYPE`, `ANSWER_WINDOW`, `ANSWER_HOURS` and the four step names in names.ts; `askConfirmation`, `recordAnswer`, `undoAnswer`, `takeAnswer` and `endWait`, the two step texts and the two reasons in store.ts.
- [X] T038 [US3] Add the question loop to `src/reports/workflow.ts`, as contracts/report-task-workflow.md
  steps 2 to 4b say: after `start run`, for a long period, ask; wait in rounds (24 hours, then what
  is left); take the answer when woken; end the wait on a timeout; a cancelled outcome ends the job
  with that state; these steps' failures go to `record failure`.
  Done 2026-12-10: the loop after `start run` and its 100,000-order check; take answer and end wait run inside the build's try, so their failures are recorded.
- [X] T039 [US3] Write `src/tasks/answer.ts`, and the `input_required` view in `src/tasks/view.ts`, so
  T033 and T034 pass.
  Done 2026-12-10: `src/tasks/answer.ts` (the form and `readAnswer`); `when` and `count` are now exported from get-report-status.ts, for the deadline and the orders.
- [X] T040 [US3] Add `tasks/update` to `src/tasks/extension.ts` (contracts/tasks-extension.md, steps 2
  to 4: acknowledge what isn't outstanding; refuse a malformed answer; record it, send the event, and
  undo and answer `-32603` if the send fails), and step 4 of the order of work to
  `src/tools/generate-sales-report.ts` (over 12 months needs form elicitation).
  Done 2026-12-10: `tasks/update` runs the same first checks as tasks/get (`runOf`), and the tool's step 4 refuses with `NEEDS_FORMS` (outcome `needs_forms`).
- [X] T041 [US3] Run T033 to T036 one file at a time until they pass.
  Done 2026-12-10: answer 18, view 15, store 38 and confirmation 19 pass; workflow 23, lifecycle 16, generate-sales-report 30, expiry 6 and authority 12 still pass; `npx tsc` passes.

**Checkpoint**: a long report asks first; confirmed it builds, declined or unanswered it ends
cancelled, and never with a report.

---

## Phase 6: User Story 4 - Only the person who started the task answers, and only while still a member (P1)

**Goal**: the starter alone answers, and the answer counts only if the starter is still a member when
the job takes it.

**Independent Test**: answer a waiting task as another member: refused. Remove the starter while it
waits, then let the answer arrive: cancelled, "the person who started it is no longer a member".

### Tests for User Story 4 (failing first)

- [X] T042 [P] [US4] Write failing `test/tasks/authority.test.ts`, in both tiers (AGENTS.md "Authority
  at run time": a removal and a demotion mid-run; SC-004):
  - the starter's answer is recorded, then the starter is removed before the job takes it: `cancelled`,
    "the person who started it is no longer a member", no report;
  - the starter is removed and no answer comes: when the wait ends, `cancelled` with the same reason;
  - after the removal, the removed person's own `tasks/update` is refused by the guard;
  - the starter demoted from admin to member while it waits: the answer counts, and the task
    completes.
  Done 2026-12-10: 3 tests in each tier, 2 red (the demotion passed already), then green. The answer is recorded with the store, the starter removed, then the event sent by hand, so the job takes the answer after the removal; for no answer, the starter is removed before the instance starts. The removed person's own tasks/update gets the guard's 403 (-32001).
- [X] T043 [P] [US4] Add to failing `test/tasks/confirmation.test.ts`: another member of the same
  company answers: `-32602`, "Only the person who started this report can answer its question.";
  nothing is recorded, and the task keeps waiting.
  Done 2026-12-10: another member and an admin each get -32602; red (the answer was recorded), then green.

### Implementation for User Story 4

- [X] T044 [US4] The re-check and the starter rule:
  - in `src/reports/store.ts`, taking an answer and ending the wait read the starter's role with a
    `RoleReader` (`src/reports/authority.ts`) under the run's lock, right before the write, as
    `publishReport` does;
  - in `src/reports/workflow.ts`, the reader is built from `lookupRole` (`src/auth/companies.ts`) for
    the envelope's company, and passed to both steps;
  - in `src/tasks/extension.ts`, `tasks/update` refuses anyone but the starter before touching the
    run.
  Done 2026-12-10: take answer and end wait read the starter's role before any write (a woken job with no answer reads none), so a removed starter ends the run cancelled whatever the answer; the reader is built once in the Workflow and the approval uses it too. The store tests pass a D1 reader, plus one test with a reader that finds no role.
- [X] T045 [US4] Run T042 and T043, then the confirmation and store files again.
  Done 2026-12-10: authority 6, confirmation 21 and store 40 pass; workflow 23 and reports/authority 12 still pass; `npx tsc` passes.

**Checkpoint**: only the starter answers, and only while still a member.

---

## Phase 7: User Story 5 - Cancelling a task stops the job (P1)

**Goal**: the starter or an admin cancels a working or waiting task; its job is terminated, and no
report is saved.

**Independent Test**: start a task and cancel it while it works: cancelled, its instance terminated,
no report. Cancelling it again, or a completed task, changes nothing.

### Tests for User Story 5 (failing first)

- [X] T046 [P] [US5] Add to failing `test/reports/store.test.ts`: cancelling from `building` and from
  `awaiting_confirmation` (who, the reason, `ended_at`, `updated_at`), and no change in any other
  state; a cancel and a save in two concurrent transactions: exactly one wins, and a cancelled run
  never has a report.
  Done 2026-12-10: 4 tests in each tier, red at the typecheck, then green. The race test holds the first transaction open until the second waits on the row, in both orders; a fourth test checks that a page step and start run stop for a cancelled run.
- [X] T047 [P] [US5] Write failing `test/tasks/cancel.test.ts`, in both tiers:
  - the starter cancels a working task: the empty acknowledgement; `tasks/get` gives `cancelled`,
    "cancelled by the person who started it"; the instance is `terminated` within 10 seconds
    (SC-005); no report and no lines;
  - the same while it waits for its answer;
  - an admin who didn't start it may cancel ("cancelled by an admin"); a member who didn't start it
    gets `-32602`, and the task goes on;
  - a completed, failed or cancelled task: acknowledged and unchanged; a terminate that throws (the
    instance already complete): still acknowledged;
  - a cancel counts no change; without Tasks declared: `-32021`.
  Done 2026-12-10: 6 tests in each tier, red at the typecheck, then green. A held first page (one mocked failure, then the engine's 10-second wait) keeps the task working while it is cancelled; the terminate that throws uses a run with no instance; the last test cancels in the records only, and the job ends `cancelled` at its next page.

### Implementation for User Story 5

- [X] T048 [US5] Add cancelling to `src/reports/store.ts`, and in `src/reports/workflow.ts` let a step
  that finds the run no longer in its expected state write nothing and end the job with the run's
  state (contracts/report-task-workflow.md, "A run that is cancelled meanwhile").
  Done 2026-12-10: `cancelRun` and the two reasons in store.ts; start run and each page step give back `{ stopped }` for a run no longer building, and the save step reads the run's state (`runState`) when nothing was saved; the job then ends with that state.
- [X] T049 [US5] Add `tasks/cancel` to `src/tasks/extension.ts`: find the task; the starter or an
  admin, else `-32602`; cancel the run; then `terminate()`, with a throw caught and logged; the
  empty acknowledgement.
  Done 2026-12-10: `tasks/cancel` (the starter or an admin; the record first, then `terminate()`, a throw only logged); tasks/update and tasks/cancel share `readRun`.
- [X] T050 [US5] Run T046 and T047, then the workflow and lifecycle files again.
  Done 2026-12-10: store 48 and cancel 12 pass; workflow 23, lifecycle 16, confirmation 21, tasks/authority 6, expiry 6 and reports/authority 12 still pass; `npx tsc` passes.

**Checkpoint**: cancelling stops the job, and no report is ever saved for a cancelled task.

---

## Phase 8: User Story 6 - Tasks stay inside their company (P1)

**Goal**: another company's handle reveals nothing and changes nothing, for all three methods.

**Independent Test**: read, answer and cancel each company's task with the other company's handle:
the same answer as an unknown handle, and neither task changes.

- [X] T051 [US6] Add to failing `test/tenancy/cross-tenant.test.ts`, in both directions and both
  tiers:
  - a task started in one company; the other company's member calls `tasks/get`, `tasks/update`
    (a valid confirmation) and `tasks/cancel` with its handle: `-32602` "Task not found.", the same
    error as for an unknown and a malformed handle;
  - the run's row (`updated_at` included) and its instance's status are unchanged (SC-006);
  - a handle with the caller's own prefix and the other company's run ID: not found;
  - each completed report counts only its own company's orders;
  - FR-020 (US6 scenario 2): step 13's test 24 with an 18-month period: a job whose envelope names
    the caller's company and another company's run ID stops at `start run`, asks nothing, and no row
    changes in either; a `report-confirmation` event whose payload claims a confirmation, sent to a
    waiting job with no answer recorded, changes nothing (the answer comes only from the run's
    record, contracts/report-task-workflow.md).
  Done 2026-12-10: attempts 28 to 30 in `test/tenancy/cross-tenant.test.ts`, both directions. They passed on the first run, not red: the company prefix check (`runOf`) came with US2, so there was nothing to fix. Each has a check that it can fail: the other company's starter still reads the task as `input_required` with the same handle (28); the `take answer` step ran and returned `awaiting_confirmation` (30).
- [X] T052 [US6] Add to `test/tenancy/cross-tenant.test.ts` the check that another company's handle
  never reaches a database (research R5: the prefix is compared before any query): with the caller's
  database unreachable (`withDatabaseDown` from `test/helpers/imports.ts`, through the tasks client's
  `send`), another company's handle still gets "Task not found.". Fix anything T051 and this find in
  `src/tasks/extension.ts`.
  Done 2026-12-10: attempt 31, with `withDatabaseDown` through the tasks client's `send`: the other company's handles get "Task not found." from all three methods, while the caller's own handle reaches the database and gets -32603. Nothing to fix in `src/tasks/extension.ts`.
- [X] T053 [US6] Run the cross-tenant file, then the data-matrix and row-level-security files.
  Done 2026-12-10: cross-tenant 68, data-matrix 42 and row-level-security 40 pass; `npx tsc` passes.

**Checkpoint**: no task, answer or cancel crosses between companies.

---

## Phase 9: User Story 7 - Clients without Tasks keep the step 13 tools (P2)

**Goal**: the fallback tools work as in step 13, and also show runs started as tasks.

**Independent Test**: start, check and approve a year report with the step 13 tools; check a
task-started run with `get_report_status`: its period and state show.

- [X] T054 [P] [US7] Write failing additions, in both tiers (FR-026):
  - `test/get-report-status.test.ts`: a task-started run gives `task_id`, `period`, `progress` while
    building, `awaiting_confirmation` with `answer_by` and the text, and `cancelled` with
    `cancel_reason` and the text (contracts/report-tools.md); `year` is null for a period that isn't a
    calendar year; a year run keeps its words; an instance gone while waiting for the answer reads
    as failed;
  - `test/approve-report.test.ts`: a completed task's report is approved, then published after step
    13's re-check.
  Done 2026-12-10: 5 new get_report_status tests in each tier, red first (10 failed). Before start run has counted the orders, `progress` gives `pages_total: null`. The approve test (a 6-month task with its real instance: approved, then published) passed on the first run: approve_report already worked on any waiting run, so it guards FR-022.
- [X] T055 [US7] Update `src/tools/get-report-status.ts`: the output schema's new fields and states, the
  texts, and the instance check for `awaiting_confirmation`.
  Done 2026-12-10: `task_id`, `period`, `progress`, `answer_by` and `cancel_reason` in the output schema and the view; the summary's and the tool's descriptions name the period; the instance is asked for `building`, `awaiting_confirmation` and `approved` (`ON_ITS_WAY`).
- [X] T056 [US7] Run T054's files, then the start-sales-report and approve-report files (SC-007).
  Done 2026-12-10: get-report-status 28, approve-report 28 and start-sales-report 16 pass. contract 59, capabilities 6, strict-inputs 61, write-limit-tools 10, lifecycle 16, generate-sales-report 30, reports/authority 12, expiry 6 and totals 15 still pass. `npx tsc` passes.

**Checkpoint**: a client without Tasks still does everything step 13 did, and sees task-started runs.

---

## Phase 10: User Story 8 - A screen shows the task's progress and then the report (P2)

**Goal**: the TaskStatus screen shows progress while the report builds, then the report.

**Independent Test**: show the screen for a working task, then for the same task completed: progress,
then totals, months, top products and top customers.

- [X] T057 [P] [US8] Write failing `test/widgets/task-status.test.ts` (Node), for the screen's pure
  logic in `widgets/task-status/view.ts`:
  - a result with a summary gives the report view (period, totals, months, the top 5 lists, in the
    company's currency);
  - a run building gives the state, the step and a bar from `pages_read` of `pages_total` (never past
    full), and keeps asking; waiting for the answer gives the deadline and keeps asking;
  - `cancelled` or `failed` gives the reason or the error, and stops asking;
  - a task handle gives the run ID from its last 36 characters, and a malformed one gives none.
  Done 2026-12-10: 9 tests on `view.ts`: the report view and a completed result, the building bar (never past full, none before the count), the answer deadline, cancelled and failed, malformed handles, a started handle, and a refusal. Red first: the module didn't exist.
- [X] T058 [P] [US8] Write failing additions: `test/contract.test.ts` (`generate_sales_report` and
  `get_report_status` link `ui://stockroom/task-status-…` under `_meta.ui.resourceUri`) and
  `test/widget-resources.test.ts` (`task-status` in its `NAMES`, served by `resources/read`).
  `test/widgets/budget.test.ts` reads `SCREEN_NAMES`, so it covers the new screen once T060 adds it.
  Done 2026-12-10: the contract's links test expects both tools on `SCREENS["task-status"].uri`, and widget-resources' `NAMES` has `task-status` (its title now says four screens). Red first: contract 1 and widget-resources 3 failed.
- [X] T059 [US8] Write `widgets/task-status/` (`index.html`, `main.tsx`, `TaskStatus.tsx`, `view.ts`)
  with step 09's shared pieces (`widgets/shared/`): it draws from the tool result, asks
  `get_report_status` every 3 seconds while the run is in progress, and stops at a final state.
  Done 2026-12-10: `view.ts` holds the pure logic (`viewOfResult`, `viewOf`, `runIdOf`, `askingAbout`); `main.tsx` asks every 3 seconds (`ASK_EVERY_MS`) with `setTimeout`, and stops at a final state or when a call fails.
- [X] T060 [US8] Add `task-status` to `SCREEN_NAMES` in `scripts/widget-bundles.ts`, run
  `npm run build:widgets` (which rebuilds `src/widgets/bundles.generated.ts`), and add its details to
  `src/widgets/resources.ts`.
  Done 2026-12-10: the screen's bundle is 453.5 KB (budget 500 KB); `resources.ts` has its title and description.
- [X] T061 [US8] Link the screen: `generate_sales_report` through `registerAppTool` (still with no
  output schema), and `get_report_status`'s `_meta.ui.resourceUri`.
  Done 2026-12-10: both tools link `SCREENS["task-status"].uri` through `registerAppTool`; `test/helpers/screen-types.ts` checks that the screen's `ReportStatusView` fits `get_report_status`'s output schema.
- [X] T062 [US8] Run T057 and `test/widgets/budget.test.ts` (Node config), then T058's files, until
  they pass.
  Done 2026-12-10: task-status 9, budget 6, contract 59 and widget-resources 11 pass; generate-sales-report 30 and get-report-status 28 still pass. `npx tsc -p tsconfig.json` and `npx tsc -p widgets` pass.

**Checkpoint**: the screen shows progress, then the finished report.

---

## Phase 11: User Story 9 - Live in Claude and ChatGPT (P3)

**Goal**: step 14 deployed as its own server, and checked in both clients.

**Independent Test**: in each client, start a report: follow the task where the client supports
Tasks, or use the fallback tools where it doesn't; NOTES.md records each client's support.

- [X] T063 [US9] Ask the learner for one yes covering: the room for the Neon branch (which branch to
  delete in the Neon Console, as `docs/costs-and-cleanup.md` says), the live resources on the second
  Cloudflare account, the secret and the deploy. Nothing live happens before it.
  Done 2026-12-10: the learner's yes ("Haan, sab karo"). The Neon project `learn-mcp` was full (10 branches in one chain, and Neon won't delete a branch that has children), so the yes covered a second Neon project, `learn-mcp-2`, instead of deleting a branch.
- [X] T064 [US9] Create the Neon branch `step-14` from `step-13` (neonctl, `--no-secrets`), then
  `npm run db:migrate:all:live`, so 0018 reaches every tenant database.
  Done 2026-12-10: in `learn-mcp-2` (aws-us-east-1, Postgres 18), the branch `step-14` from `main`, with the database `tenant_saffron`. With no step-13 branch there to copy, `npm run db:migrate:all:live` built both databases from 0001 to 0018.
- [X] T065 [US9] Create the Cloudflare resources: D1 `learn-mcp-step-14-auth` with the sign-in
  migrations (`--remote`), the KV namespace, the two Hyperdrive configurations
  (`npm run db:connector:live`, query caching off), and both queues. Put the IDs in `wrangler.jsonc`
  (never an account ID in the repo) and `BETTER_AUTH_URL` on the account's workers.dev subdomain.
  Done 2026-12-10: the D1 with 0001 and 0002 applied remotely, the KV namespace, both queues, and both Hyperdrive configurations (`db:connector:live`; the Saffron placeholder ID was set to zeros first, so the script would create it). The IDs and `BETTER_AUTH_URL` are in `wrangler.jsonc`; no account ID.
- [X] T066 [US9] `npx wrangler secret put BETTER_AUTH_SECRET`, `npm run deploy` (it creates the
  Workflow), then the made-up people and companies as step 13 did (`db:seed:live`,
  `db:tenant:saffron:live`, `embed:live`; passwords only through serve-once).
  Done 2026-12-10: the secret from 32 random bytes, never printed. `npm run deploy` built the screens (task-status 453.5 KB) and created the Workflow `learn-mcp-step-14-sales-report`; on this network the upload needed Cloudflare's resolver (step 13's DNS preload, a scratchpad file). Then, as step 13 did: each company's made-up admin and member (passwords only in the scratchpad's accounts file), Saffron Retail Group with its own database (200 orders), and the shared company's sales (200 orders), policies (18 passages) and 27 product embeddings.
- [X] T067 [US9] The scripted live check (a scratchpad script, not in the repo) with `wrangler tail`,
  in both companies: a handle in under 5 seconds (SC-001); 12 months completed within 2 minutes
  (SC-002); 18 months asks, is confirmed and completes; another task is cancelled and its instance
  shows `terminated` (`npx wrangler workflows instances describe`) within 10 seconds (SC-005); the
  other company's handle is not found; a 2026 call without Tasks gets `-32021`.
  Done 2026-12-10, through the live `/mcp` in both companies, with `wrangler tail` running. The gate answered -32021 with HTTP 400. Handles came in 2.4 to 3.7 s (SC-001). 12 months completed 14.8 and 16.8 s after the call (SC-002). 18 months asked ("It covers 18 months and reads 200 orders."), refused the admin's answer, took the member's yes, and completed in about 12 s. A third task, cancelled while it waited, ended `cancelled`; its instance shows `Terminated`, ended 2 s after the cancel by its own end time (SC-005). The admin's approval published the 12-month report in about 5.5 s. Both ways, the other company's handle got -32602 "Task not found." from tasks/get, tasks/update and tasks/cancel, as a malformed and an unknown handle did, and get_report_status didn't find its run; each company's own task was still completed afterwards. The tail found one gap: the gate's answer logged nothing, so a client without Tasks left no line. Test first (gate 20, declared 15), the gate now logs the tool's line with `tasks_declared: false`; redeployed, the live tail shows it in both companies.
- [X] T068 [US9] Read the client support matrix in a browser; record what it says for Claude and
  ChatGPT, with the date, for NOTES.md.
  Done 2026-12-10, read in a browser (the page shows no date of its own): the Tasks column has a check for Claude (web), Claude Code, Glean, Paperclip and Docker Agent, and nothing for Claude Desktop or ChatGPT. Beside it: Claude (web) checks MCP Apps and Skills; Claude Desktop checks MCP Apps; ChatGPT checks MCP Apps, with Skills "Partial" and Events "Webhook".
- [X] T069 [US9] The claude.ai check, as quickstart section 5 says: start a 12-month report and follow
  it to the report; an 18-month one with the form answered; one cancelled; or, if Claude doesn't
  declare Tasks (the log line says), the fallback tools and the support note. Approve one report as
  an admin. Save `claude.png`, cropped of anything private (SC-008).
  Done 2026-12-10, as the shared company's admin, with step 13's connector off for the check and on again after it. claude.ai (`Claude-User`) speaks 2026-07-28 but doesn't declare Tasks, although the matrix checks it: its generate_sales_report for 2025-12 to 2026-11 got the gate's -32021 with HTTP 400, and the tail logged `tasks_declared: false`. Claude explained the refusal and offered the calendar year; on a yes it called start_sales_report and get_report_status, and the TaskStatus screen showed the 2026 report (188 orders, revenue PKR 980,075.00, the same as Saffron's because the live seed copies the demo company's sales into each company) waiting for an admin. Asked to approve it, Claude called approve_report and get_report_status, and the screen showed it published. No permission prompt (claude.ai's Auto mode). `claude.png` shows that last message, with nothing private. So the support note applies: no form and no cancel in this client yet.
- [X] T070 [US9] The same in ChatGPT ("Allow once"); save `chatgpt.png`, cropped (SC-008).
  Done 2026-12-10, as Saffron's member (Saffron Retail Group), signed in through serve-once. ChatGPT (`openai-mcp/1.0.0`) speaks 2026-07-28 and doesn't declare Tasks: its generate_sales_report got the gate's -32021, and the tail logged `tasks_declared: false`. It said the connection doesn't support Tasks and offered the calendar year instead of December to November; on a yes it called start_sales_report and get_report_status, and the TaskStatus screen showed the 2026 report (188 orders, revenue PKR 980,075.00) waiting for an admin's approval. It asked no Allow once (start_sales_report isn't destructive). `chatgpt.png` shows the screen and ChatGPT's words, with nothing private.

**Checkpoint**: the README's live checks are done and recorded.

---

## Phase 12: Polish & Cross-Cutting Concerns

- [X] T071 Write `NOTES.md` as quickstart section 6 lists, with the live `/mcp` URL first and the known
  limits: at most 24 months and 100,000 orders a report; one question per task, 24 hours to answer;
  no status notifications (clients poll; events are step 15); finished instances kept 3 days, while
  tasks read from Neon; each client's support as found. The Reflection is left for the learner.
  Done 2026-12-10: the live URL first; the task lifecycle, handles, ownership, the question, cancelling, the fallback, the screen; client support as found live (neither claude.ai nor ChatGPT declares Tasks yet); going live, the scripted check and both clients; mistakes; the review round; how to run and test, with the final run's counts; the known limits above; credits; the checklist. The Reflection is left for the learner.
- [X] T072 The final run, one file at a time with memory checks: every Workers file, every Node file,
  and `npm run typecheck`. Record the counts in NOTES.md.
  Done 2026-12-10, after the review round's fix, from the first file again: 110 files and 1,931 tests, all passing (99 Workers files with 1,814 tests, 11 Node files with 117), one vitest run per file with at least 900 MB free before each. `npm run typecheck` passes, and `wrangler types` left `worker-configuration.d.ts` unchanged. Recorded in NOTES.md, "How to run and test". Afterwards two test titles that still said three screens were corrected to four (`test/widgets/budget.test.ts`, `test/tenancy/cross-tenant.test.ts`), and both files pass again (6 and 68).
- [X] T073 The review round: with the learner's yes, a review-only Codex pass on a secret-free copy,
  with every tool disabled, from an empty folder. Fix what holds up, test first, and record the round
  in NOTES.md.
  Done 2026-12-10, with the learner's yes: Codex read a bundle of the 70 new or changed files, the contracts, the data model, the research and the spec, with the subdomain, the resource IDs and the connection strings' passwords hidden, from an empty folder with every tool disabled; it ran no tool. Three findings, none about tenant isolation. Fixed, test first: an answer sent after `answer_by` but before `end wait` ran was still recorded and taken (FR-015); the record now needs `answer_by > now()`. The new store test failed in both tiers, then passed; store 50, confirmation 21, task authority 6 and the type check pass; redeployed (version `8b9c9f3a-a4e6-48a1-b1c1-ae463882683f`), and the full live check passed again in Saffron. Not a defect: the same step names in each round of the answer wait, which Cloudflare tells apart by their count; a new test covers the second round (confirmation 23). Kept on purpose, as in step 13: any error from the answer wait counts as the window's end, which fails closed. Recorded in NOTES.md, "Review round".
- [X] T074 The hand-off scan of the step folder and `specs/step-14-tasks/`: NUL bytes, invisible
  characters, secrets, account IDs and emails.
  Done 2026-12-10, after the last change, over the 329 files git would see in the step folder, `specs/step-14-tasks/` and `history/prompts/step-14-tasks/` (327 text files), plus the step's CI workflow, PHRs 151 and 155 and the step 11 to 13 records that wait to be committed. No secret, no account or Neon ID, no value from the made-up accounts file, and not the learner's email. Every finding is of a kind step 13's accepted scan has: made-up example.com addresses, the local test server's connection strings and test-only secret, the deliberate U+FEFF and U+2028 in the splitter and budget tests, and the hash in the generated types. Both screenshots were checked by eye: nothing private. `.dev.vars`, `.env.live` and `.env.test` are ignored by git, and the step's README is unchanged.
- [X] T075 Bring `plan.md` ("Changed while building") and this file up to date.
  Done 2026-12-10: plan.md's "Changed while building" has the second Neon project, the gate's log line and the review round's answer window. Every task here is marked, with its notes, apart from T076 and T077, which are the learner's.
- [X] T076 Offer the learner options for their Reflection; the words are theirs.
  Done 2026-12-11: the learner chose one option for each line (the gate and the fallback; the late answer the review caught; Events in step 15), and Claude wrote them out in NOTES.md.
- [X] T077 The hand-off: a short summary, then ask the learner whether to commit (step 14 with the
  step 11 to 13 post-push records and PHR 151; PHRs 109 and 110 kept out), tag `step-14-done` and
  push to the fork's origin. Their call.
  Done 2026-12-11, on the learner's yes: commit `b60aa85` (step 14, its CI workflow, the step 11 to 13 post-push records and PHRs 151 and 155; PHRs 109 and 110 kept out), tagged `step-14-done`, both pushed to the fork's origin and checked there.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: none. Step 13's committed folder is the source.
- **Foundational (Phase 2)**: after Setup. Blocks every story.
- **US1 (Phase 3)**: after Foundational.
- **US2 (Phase 4)**: after US1 (it reads the tasks US1 starts). With US1, the MVP.
- **US3 (Phase 5)**: after US2 (its form is read through `tasks/get`).
- **US4 (Phase 6)**: straight after US3 (it changes how an answer is taken).
- **US5 (Phase 7)**: after US2; done after US4 so its tests cover a waiting task with every check.
- **US6 (Phase 8)**: after US5, once all three methods exist.
- **US7 (Phase 9)**: after Foundational; done after US5, so it shows every new state.
- **US8 (Phase 10)**: after US7 (the screen follows `get_report_status`).
- **US9 (Phase 11)**: after every other story and the learner's yes.
- **Polish (Phase 12)**: after US9, except T072 to T075, which can run before the live setup.

### Within each story

- The failing tests come first and are seen to fail.
- Pure modules (`period`, `handle`, `declared`, `view`, `answer`) before `store`, `store` before the
  Workflow, the Workflow before the tool and the extension's handlers.
- Test files run one at a time, never two Vitest runs at once.

### Parallel opportunities

- Phase 2: T007, T008, T010, T017 and T019 are different files.
- US1: T022, T023 and T024 together.
- US2: T028 and T029 together.
- US3: T033, T034, T035 and T036 together.
- US4: T042 beside T043.
- US5: T046 beside T047.
- US8: T057 beside T058.
- Writing files can be parallel; running tests never is (one Vitest run at a time).

### Parallel example: User Story 3

```text
Write together (different files):
  T033 test/tasks/answer.test.ts
  T034 test/tasks/view.test.ts (additions)
  T035 test/reports/store.test.ts (additions)
  T036 test/tasks/confirmation.test.ts
Then run them one file at a time, and see each fail.
```

## Implementation Strategy

1. **MVP**: Phases 1 to 4. A client with Tasks starts a report and follows it to the result; stop and
   check it with the tasks client and the Inspector.
2. **The README's core**: Phases 5 to 7. The question for long reports, the starter's re-check, and
   cancelling.
3. **Proof**: Phases 8 and 9. The cross-tenant suite, and the fallback tools on task-started runs.
4. **The screen**: Phase 10.
5. **Live**: Phase 11, after the learner's yes. Then Phase 12.
