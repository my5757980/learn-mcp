# Tasks: Step 13 Durable Jobs with Cloudflare Workflows

**Input**: Design documents from `specs/step-13-cloudflare-workflows/` (plan.md, spec.md,
research.md, data-model.md, contracts/, quickstart.md)

**Tests**: yes, failing first, as the constitution requires (V, tests outrank grades) and as in step
12.

- Server tests run in the Workers runtime, one file at a time, never two Vitest runs at once. Check
  free memory before each run: below about 700 MB, don't start.
- The Node tests (`test/build/`, `test/widgets/`) run with `vitest.widgets.config.ts`.
- Workflow tests dispose every introspector (`await using`), so no instance leaks into the next test.

**Paths**: relative to `step-13-cloudflare-workflows/`, unless they start with `specs/` or
`.github/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story from spec.md (US1 to US8).

**Story order**: the P1 stories first, then P2, then P3. Among the P1 stories, US6 (runs stay inside
their company) comes straight after US1, and US4 (the re-check before publishing) straight after US3,
so no step reads or publishes without its checks for longer than one phase.

---

## Phase 1: Setup

- [X] T001 Check, read-only, where step 12 stands: `git status` and `git log -1`. Step 12 is not yet
  committed (its hand-off waits for the learner), so step 13 is copied from step 12's working folder
  as it is now, after step 12's final test run has finished (never two Vitest runs at once). Any later
  fix to step 12 is carried into step 13 too, and noted here.
  - Done 2026-12-09: the last commit is step 10 (e874341); steps 11, 12 and 13 are uncommitted,
    waiting for the learner. The copy came from step 12's working folder after its Codex fix (the
    role read under the import's lock), so step 13's `src/imports/store.ts` has it too.
- [X] T002 Copy step 12 into `step-13-cloudflare-workflows/`, following AGENTS.md "Copying a step".
  List the plan before creating anything:
  - Copy source and config only. Leave out README.md, NOTES.md, the screenshots, `node_modules/`,
    `.wrangler/`, `dist/`, `.dev.vars`, `.env*` (but keep `.env.example` and `.dev.vars.example`) and
    the generated modules (built skills and screens).
  - Keep the step folder's own `.gitignore`. The step's README.md, already in the folder, is never
    touched.
  - Done 2026-12-09: source and config copied; the generated skill and screen modules were left
    out, to be built again by the step's own scripts.
- [X] T003 Rename step 12's identifiers to step 13's, and give the step its own settings:
  - the Worker (`learn-mcp-step-13`), `package.json`, the server's name in `src/server.ts`,
    `BETTER_AUTH_URL` (a placeholder until the live setup), the D1 name `learn-mcp-step-13-auth`, the
    queues `learn-mcp-step-13-order-imports` and `learn-mcp-step-13-order-imports-dlq`
    (`wrangler.jsonc` and `src/imports/queue-names.ts`), and the other resource names, with
    placeholder IDs;
  - `compatibility_date` set to the UTC day of the copy (`date -u +%F`), or kept at step 12's date
    if the installed workerd can't run it yet (noted here and in the comment);
  - the test port 54337 and the test cluster `learn-mcp-step-13-pg` (`vitest.config.ts`,
    `test/global-setup.ts`, `.env.example`);
  - a fresh `.dev.vars` from `.dev.vars.example` with a newly generated `BETTER_AUTH_SECRET`, never
    printed.
  - 2026-12-09: the renames, the placeholder IDs, the port, the cluster and the fresh `.dev.vars`
    are done. `compatibility_date` is still step 12's until T004 shows whether the installed
    workerd runs today's date.
  - Done 2026-12-09: `compatibility_date` stays 2026-12-06, as its comment says: T004 installed the
    same workerd as step 12 (1.20261129.1), which runs dates up to 2026-12-06.
- [X] T004 `npm install`, then `npm run typecheck`.
  - Done 2026-12-09: `npm install` gave workerd 1.20261129.1, wrangler 4.170.0 and esbuild 0.28.2
    (npm left three packages' install scripts unrun, as in step 12; every binary runs). The type
    check's build steps and `wrangler types` pass; `tsc` reports 71 errors, every one in a step 13
    test written first (the `src/reports` and tool modules missing, `SALES_REPORT` not yet on
    `Env`), none in the copy's code. The git-ignored `.env.test` was made from step 12's, with
    port 54337.
- [X] T005 Run every step 12 test in the copy, one file at a time: the Workers files, then the Node
  files. All must pass before anything new is added (FR-002). Record the counts here.
  - Done 2026-12-09, before any new code was in `src/`: 68 Workers files with 1,078 tests and 12 Node
    files with 126 tests, all passing, five files per run (Node: six) with at least 900 MB free. These
    are every step 12 test file the copy keeps unchanged or only renamed. The files step 13 changes
    (capabilities, contract, strict-inputs, write-limit-tools, cross-tenant, connector-role,
    describe-schema) were rewritten failing first and run red just before (failures as expected: tool
    lists of 22 instead of 25, missing modules, no row count for the new tables). Two "uncaught
    exception" lines come from draft-tools' broken stored draft (`lines: 5`), which the test stores
    on purpose.
- [X] T006 [P] Add the CI workflow `.github/workflows/step-13-workflows.yml`, from
  `.github/workflows/step-12-queues.yml`, with the step folder, port and cluster changed (FR-023).
  - Done 2026-12-09: named "Step 13 workflows", folder `step-13-cloudflare-workflows`, port 54337.

**Checkpoint**: step 13 is step 12 under a new name, and every step 12 test passes.

---

## Phase 2: Foundational (blocks every story)

- [X] T007 [P] Write failing `test/reports/report-tables.test.ts`, on both test databases, for
  migration 0017 (data-model.md):
  - the tables, their keys, the foreign key and the `(org_id, created_at DESC)` index;
  - the checks: the seven states; `error` exactly when `failed`; `refusal_reason` exactly when
    `refused`; `published_at` exactly when `published`; `ended_at` exactly in a final state;
    `approved_by` and `approved_at` both or neither; `report_year` 2000 to 2100; `kind` one of
    `month`, `product`, `customer`; no negative totals; no control characters in the texts;
  - row-level security enabled and forced, the `company_rows` policy, the owner's `TRUNCATE`
    revoked;
  - the connector role's rights, exactly: on `sales_reports` SELECT, INSERT and UPDATE of the state
    columns listed in data-model.md only; on `sales_report_lines` SELECT and INSERT only.
  - Done 2026-12-09: with migration 0017 moved aside, the run failed at the global setup (relation "public.sales_reports" does not exist); with it, both databases pass.
- [X] T008 [P] Add `public.sales_reports` and `public.sales_report_lines` to the shared table lists, so
  the existing tests cover them and fail until the migration exists:
  - `test/global-setup.ts` (`COMPANY_TABLES`);
  - `test/helpers/company-tables.ts` (the matrix insert for each table, the column each table's tests
    change), with a fixture run for fixture-a and fixture-b so a line's insert passes its foreign key
    and only the rules can refuse it;
  - `test/connector-role.test.ts`.
  - Done 2026-12-09: both tables in `COMPANY_TABLES`, the matrix inserts (with the fixture runs for fixture-a and fixture-b) and connector-role; data-matrix, row-level-security, connector-role and policy-tables pass with 0017.
- [X] T009 Write `db/migrations/0017_sales_reports.sql` as data-model.md and migration 0016 say, with
  table comments. Then run, one file at a time: `test/reports/report-tables.test.ts`,
  `test/migrations.test.ts`, `test/data-matrix.test.ts`, `test/row-level-security.test.ts`,
  `test/connector-role.test.ts` and `test/policy-tables.test.ts`.
  - Done 2026-12-09. The migration was written before its test had run (a slip in the order); its failure was shown by moving it aside for the first run (T007). Then report-tables, migrations, data-matrix, row-level-security, connector-role and policy-tables pass.
- [X] T010 Add the two tables to `describe_schema`'s row counts: first the expectation in
  `test/describe-schema.test.ts` (failing), then `ROW_COUNTS` in `src/sales/schema-info.ts`.
  - Done 2026-12-09: describe-schema failed first (`public.sales_report_lines: expected +0 to be 2`), then passed with both tables in `ROW_COUNTS`.
- [X] T011 [P] Write failing `test/build/workflow-config.test.ts` (Node): it reads `wrangler.jsonc`
  (comments allowed) and checks the `workflows` entry against `src/reports/names.ts`: the name
  starts with the Worker's name, the binding is `SALES_REPORT`, the class is `SalesReportWorkflow`.
  Then write `src/reports/names.ts` (pure): `WORKFLOW_NAME`, `EVENT_TYPE` (`report-approval`),
  `APPROVAL_WINDOW` (`7 days`), `PAGE_SIZE` (500), `MAX_PAGES` (200) and `STEP_CONFIG` (3 retries,
  `10 seconds`, exponential, `2 minutes`), with the step names as constants.
  - Done 2026-12-09: failed first (no `names.ts`), then 7 of 7 with `names.ts` and the `wrangler.jsonc` block.
- [X] T012 Add the Workflow to `wrangler.jsonc` as contracts/sales-report-workflow.md shows, with a
  first `SalesReportWorkflow` in `src/reports/workflow.ts` that only checks its params, exported from
  `src/index.ts`. `npm run typecheck` (it runs `wrangler types`), so `Env` has `SALES_REPORT`.
  - Done 2026-12-09: the block in `wrangler.jsonc`, and the Workflow (drafted in full while the red runs waited for memory) exported from `src/index.ts`; `wrangler types` gives `Env.SALES_REPORT`, and the type check passes with no errors.
- [X] T013 [P] Write failing `test/reports/params.test.ts`:
  - `ReportParams` accepts a good run and refuses an unknown key, a role, a bad company or user ID,
    a run ID that isn't a UUID, and a year outside 2000 to 2100;
  - `ApprovalEvent` accepts `{ approverId }` and refuses anything more;
  - `reportInstanceId(orgId, runId)` gives `<orgId>-<runId>` and throws past 100 characters;
  - `reportYear(input, now)` gives the current UTC year when none is given and refuses a year before
    2000 or after the current UTC year (31 December 23:59 UTC and 1 January 00:00 UTC included).
  - Done 2026-12-09: failed first (no `params.ts`).
- [X] T014 Write `src/reports/params.ts` until T013 passes.
  - Done 2026-12-09: the params file passes.
- [X] T015 Check research R3 in the runtime: a test in `test/reports/workflow.test.ts` creates an
  instance named by `reportInstanceId` for a test company and a UUID, and reads its status. If the
  name is refused, switch to the run ID alone, and record it in plan.md "Changed while building".
  - Done 2026-12-09: the runtime accepts `<orgId>-<runId>`; the workflow file's first test passes in both tiers, so nothing changed.

**Checkpoint**: the tables exist in every tenant database under forced row-level security, the
Workflow is bound, and its params have one schema.

---

## Phase 3: User Story 1 - Someone starts a year-end report and the chat keeps going (P1) 🎯 MVP

**Goal**: a member or an admin starts a report, gets a run ID at once, and the report is built and
saved in the background, waiting for approval.

**Independent Test**: as a member, start a report for a year with orders. The answer comes at once
with a run ID; the run reaches `waiting`, and its totals equal an independent sum of the company's
orders for that year.

### Tests for User Story 1 (failing first)

- [X] T016 [P] [US1] Write failing `test/reports/totals.test.ts` (pure): pages merge (a product or
  customer on two pages adds up); all 12 months are present, with zeros for a month without orders;
  products and customers sort by revenue, then by key; cents become money strings with two places;
  the summary takes the top 5 products and customers; an empty year gives zeros.
  - Done 2026-12-09: failed first (no `totals.ts`).
- [X] T017 [P] [US1] Write failing `test/reports/store.test.ts`, both tiers:
  - `readPage` reads 500 orders after an order number, within the year only (orders on 1 January
    and 31 December counted, the years either side not), sums them by month, product and customer in
    cents, and returns the last order number;
  - an order added between two pages is counted at most once;
  - `saveReport` twice for one run leaves one set of lines and the same totals, and moves the run
    to `waiting` with `approve_by` 7 days after `ready_at`.
  - Done 2026-12-09: failed first (no store).
- [X] T018 [P] [US1] Write failing `test/start-sales-report.test.ts`: a member and an admin can start;
  the answer gives the run ID, the year and `building` before any report work (the `create` passed
  in is captured); no year means the current UTC year; 1999 and next year are refused with nothing
  saved; the change limit is checked first (over it, nothing saved); a `create` that throws marks
  the run `failed` and answers with a recoverable error naming it; the params hold the envelope, the
  run ID and the year only.
  - Done 2026-12-09: failed first (no tool).
- [X] T019 [US1] Write failing tests in `test/reports/workflow.test.ts`, both tiers: a company with
  1,100 orders in the year (seeded with one `generate_series` insert) and orders in the years either
  side: a run walks 3 pages, saves a report whose totals and lines equal an independent SQL sum by
  the owner, and ends `waiting`; a year without orders saves zeros.
  - Done 2026-12-09: failed first (no Workflow).
- [X] T020 [P] [US1] Add `start_sales_report` to the tool lists, failing first:
  `test/capabilities.test.ts`, `test/contract.test.ts`, `test/write-limit-tools.test.ts` and
  `test/helpers/tool-arguments.ts`.
  - Done 2026-12-09: capabilities and contract failed first (22 tools instead of 25).

### Implementation for User Story 1

- [X] T021 [US1] Write `src/reports/totals.ts` until T016 passes.
  - Done 2026-12-09: the totals file passes.
- [X] T022 [US1] Write the first part of `src/reports/store.ts`: `saveRun`, `markStartFailed`,
  `startRun` (count and progress), `readPage` (research R6), `saveReport`, `recordFailure`, each one
  conditional on the state it leaves (data-model.md). T017 passes.
  - Done 2026-12-09: 12 of 12, after two fixes in the test's own seeding: orders added without a creator need `created_at` NULL (migration 0009's check).
- [X] T023 [US1] Write `SalesReportWorkflow` in `src/reports/workflow.ts`: the params check
  (`NonRetryableError`), `start run`, the `read orders page <n>` loop, `compute totals` and `save
  report`, each with `STEP_CONFIG`, through `resolveTier` and `withTenant` for the envelope's company,
  with one JSON log line per step outcome (contracts/sales-report-workflow.md). T019 passes.
  - Done 2026-12-09: the workflow file passes in both tiers (3 pages of 1,101 orders; zeros for 2001).
- [X] T024 [US1] Write `src/tools/start-sales-report.ts` (`startReport(ctx, env, year, create)`) and
  register it in `src/server.ts`, with its description and hints (contracts/mcp-tools.md). T018 and
  T020 pass.
  - Done 2026-12-09: start-sales-report passes, and the tool lists with it.
- [X] T025 [US1] Run, one file at a time: totals, store, workflow, start-sales-report, capabilities,
  contract, write-limit-tools. `npm run typecheck`.
  - Done 2026-12-09, in groups with memory checks: all pass, and the type check.

**Checkpoint**: US1 works on its own: a report is built in the background and waits.

---

## Phase 4: User Story 6 - Runs stay inside their company (P1)

**Goal**: every step takes the company and person from the run's envelope only, and a run can't
read or write another company's data.

**Independent Test**: a run started with one company's envelope and a run ID recorded only in the
other company writes nothing anywhere; each company's report counts only its own orders.

### Tests for User Story 6 (failing first)

- [X] T026 [P] [US6] Add failing attempts to `test/tenancy/cross-tenant.test.ts`, both directions and
  both tiers: a run whose envelope names company A and whose run ID exists only in company B ends
  with a `NonRetryableError` and changes no row in either; with the same person ID in both
  companies, each report counts only its own company's orders.
  - Done 2026-12-09: attempts 24 and 25, red first (missing modules). The engine gives its own words for an instance ended by a `NonRetryableError`, so attempt 24 checks the error's kind and that no row changed in either company; the run's reason ("isn't in this company's records") is in the log.
- [X] T027 [P] [US6] Add `start_sales_report` to `test/strict-inputs.test.ts`: `org_id` and
  `user_id` are refused.
  - Done 2026-12-09.

### Implementation for User Story 6

- [X] T028 [US6] Make `start run` require the run to exist in the envelope's company and be
  `building`, or stop with a `NonRetryableError`; check every store function takes only the scope
  from the envelope. Run cross-tenant and strict-inputs, one file at a time.
  - Done 2026-12-09: `startRun` finds the run only in the envelope's company, for its year, while `building`; every store function takes the envelope's scope through `withTenant`. Cross-tenant 60 of 60, strict-inputs pass.

**Checkpoint**: no step works outside its own company.

---

## Phase 5: User Story 2 - The model checks on the report until it is ready (P1)

**Goal**: the caller sees the state of a company's run, the step it is on, any error, and a short
summary once the report is saved.

**Independent Test**: start a report and ask for its status while it runs and after: the step moves
on, and once it is saved the summary gives the year's totals, the 12 months and the top products and
customers.

### Tests for User Story 2 (failing first)

- [X] T029 [P] [US2] Write failing `test/get-report-status.test.ts`: by run ID and the latest; a
  `building` run with its step; a `waiting` run with `approve_by` and the note that an admin must
  approve; the summary (12 months, top 5 products, top 5 customers, money strings);
  `started_by_you`; a run of the company started by someone else is shown; another company's run, an
  unknown ID and no runs at all get the same not-found answer; a `building` run whose instance is
  `errored` (an env copy with a stub `SALES_REPORT`) shows `failed` with the instance's error, and
  one whose instance can't be found shows `failed` with "the run was lost".
  - Done 2026-12-09: failed first (no tool). Not found is `isError: true` (plan.md, "Changed while building"); amounts carry the company's currency.
- [X] T030 [P] [US2] Add `get_report_status` to the tool lists (T020's files) and to
  `test/strict-inputs.test.ts`, and a cross-tenant attempt: status with the other company's run ID,
  both directions, both tiers.
  - Done 2026-12-09: attempt 26, with a real run of the other company, the fixtures' shared run ID and a random one.

### Implementation for User Story 2

- [X] T031 [US2] Add `readStatus` to `src/reports/store.ts` and write `src/tools/get-report-status.ts`,
  registered in `src/server.ts` (research R10, contracts/mcp-tools.md). Run the T029 and T030 files,
  one at a time.
  - Done 2026-12-09: get-report-status passes, and attempt 26.

**Checkpoint**: the model can follow a run from start to the wait for approval.

---

## Phase 6: User Story 3 - An admin approves the report and it is published (P1)

**Goal**: an admin approves a waiting report, and the run publishes it once.

**Independent Test**: as an admin, approve a waiting run: its status becomes `published`, with the
approver and the time, and the report is unchanged.

### Tests for User Story 3 (failing first)

- [X] T032 [P] [US3] Write failing `test/approve-report.test.ts`: a member is refused and nothing
  changes; a `building` run answers "not ready yet"; a `waiting` run is claimed (`approved_by`,
  `approved_at`) and the event `{ approverId }` is sent (the send passed in is captured); a second
  approval answers "already approved"; `published`, `refused`, `expired` and `failed` runs answer how
  they ended and stay as they are; a send that throws undoes the claim and answers with a
  recoverable error; the change limit is checked first; the not-found answer as in T029.
  - Done 2026-12-09: failed first (no tool).
- [X] T033 [P] [US3] Write failing tests in `test/reports/workflow.test.ts`, both tiers: start, wait
  for `waiting`, approve through `approveReport` with the real send: the instance completes and the
  run is `published` with the approver and `published_at`; an admin approving their own report
  publishes it; an event whose `approverId` isn't the run's `approved_by` publishes nothing;
  `publishReport` called twice publishes once.
  - Done 2026-12-09: failed first. The event that names someone other than the claim's admin publishes nothing, and the run waits for the claim's own event, which publishes it (plan.md, "Changed while building").
- [X] T034 [P] [US3] Add `approve_report` to the tool lists (T020's files) and to
  `test/strict-inputs.test.ts`, and a cross-tenant attempt: approval with the other company's run ID
  answers not found and leaves both runs unchanged, both directions, both tiers.
  - Done 2026-12-09: attempt 27 tries a real waiting run of the other company, the fixtures' shared run ID and a random one; none is claimed. The contract test's input list gained the three tools.

### Implementation for User Story 3

- [X] T035 [US3] Add `claimApproval`, `undoClaim` and `publishReport` (the lock, then `approved` by
  that approver, then `published`) to `src/reports/store.ts`; add `wait for approval` and `publish
  report` to the Workflow; write `src/tools/approve-report.ts` (`approveReport(ctx, env, runId,
  send)`), registered in `src/server.ts`. Run the T032 to T034 files, one at a time.
  - Done 2026-12-09: approve-report, the workflow file, contract, strict-inputs, write-limit-tools and cross-tenant pass.

**Checkpoint**: a report can be approved and published, once.

---

## Phase 7: User Story 4 - The rights are checked again just before publishing (P1)

**Goal**: under the run's lock and right before writing, the publish step reads the approver's and
the starter's current roles, and publishes nothing if either has lost the right.

**Independent Test**: approve a report, then demote the approver before the publish step runs: the
run ends `refused` with the reason, and nothing is published. Repeat with the approver removed and
the starter removed.

### Tests for User Story 4 (failing first)

- [X] T036 [P] [US4] Write failing `test/reports/authority-reasons.test.ts` (pure): from the
  approver's role and the starter's role, the first reason that applies, in the order "the approver
  is no longer a member", "the approver is no longer an admin", "the person who started it is no
  longer a member", or none.
  - Done 2026-12-09: failed first (no `authority.ts`).
- [X] T037 [US4] Write failing `test/reports/authority.test.ts`, both tiers:
  - the approver demoted between approval and publish (the test's send demotes, then sends the real
    event): the run ends `refused` with "the approver is no longer an admin", and nothing is
    published (the README's checklist item);
  - the approver removed: "the approver is no longer a member";
  - the starter removed (approver still an admin): "the person who started it is no longer a member";
  - the roles are read under the lock: another transaction holds the run's row, the approver is
    demoted while the publish step waits for it (seen in `pg_locks`), then the lock is let go: the run
    is refused;
  - a role read that fails (store level, a reader that throws) rolls the transaction back and leaves
    the run `approved`, so the step is retried;
  - a refused run approved again stays as it is.
  - Done 2026-12-09: failed first (no `authority.ts`).

### Implementation for User Story 4

- [X] T038 [US4] Write `src/reports/authority.ts` (T036 passes), and make `publishReport` take a role
  reader and call it after the lock, right before it writes, as step 12's `applyBatch` does
  (research R11); the Workflow passes `lookupRole` for both people. Run the two authority files,
  then the workflow file, one at a time.
  - Done 2026-12-09: authority-reasons and authority pass in both tiers, the lock test included.

**Checkpoint**: nothing is published by someone who has lost the right, or for someone who has.

---

## Phase 8: User Story 5 - The job survives failures and never repeats finished work (P1)

**Goal**: a step that fails for a passing reason is tried again, a step that keeps failing ends the
run `failed`, and a step run twice changes nothing more.

**Independent Test**: make one page step fail once: the run tries it again and its report equals a
clean run's. Make the save fail every time: the run ends `failed` with a clear error.

### Tests for User Story 5 (failing first)

- [X] T039 [US5] Write failing tests in `test/reports/workflow.test.ts`, both tiers, with
  `disableRetryDelays`:
  - `mockStepError({ name: "read orders page 1" }, error, 1)`: the run completes its save, with
    totals equal to a clean run's;
  - `mockStepError({ name: "save report" }, error)` with no count: the instance is `errored`, the run
    is `failed` with an error that says to start a new report, and nothing is published;
  - params that don't parse: the instance is `errored` at once, without retries, and nothing is
    written;
  - `start run` and `save report` called twice at store level change nothing the second time;
  - the page loop's stop rule (pure, in `test/reports/totals.test.ts` or a small `pages` test):
    a short page ends the loop; page 201 ends the run with "too many orders for one report".
  - Done: in `test/reports/workflow.test.ts` (a page that fails once, a save that keeps failing, params that don't parse, a publish step run twice), `test/reports/store.test.ts` (a save run twice) and `test/reports/totals.test.ts` (the page rule), written with T040's code and seen failing first. `start run` twice at store level was missing: added on 2026-12-10, after the code, so never seen failing; it passes in both tiers. The page rule changed in the review round (T053): exactly 200 full pages pass, and an order on page 201 ends the run.
- [X] T040 [US5] Make them pass: `STEP_CONFIG` on every `step.do`, `NonRetryableError` only for the
  problems research R8 lists, and `record failure` in the catch. Run the workflow file.
  - Done 2026-12-09: the workflow file passes: a page that failed once gives the clean run's report; a save that always fails ends the run `failed` with an error that says to start a new report; params that don't parse end the instance at once with nothing written.

**Checkpoint**: failures are retried, and a run that can't finish says so.

---

## Phase 9: User Story 7 - A report nobody approves ends on its own (P2)

**Goal**: after 7 days without approval the run ends `expired` and the report stays unpublished.

**Independent Test**: force the wait to time out: the run is `expired`, nothing is published, and an
approval now changes nothing.

### Tests for User Story 7 (failing first)

- [X] T041 [US7] Write failing `test/reports/expiry.test.ts`, both tiers: `forceEventTimeout({ name:
  "wait for approval" })` ends the run `expired` with `ended_at`, not published; an approval after
  that answers how it ended; status says it expired and to start a new report; a run claimed by an
  admin whose event never arrives also ends `expired`.
  - Done 2026-12-09: failed first (no `expireRun`). The claimed run whose event never comes uses the repeated wait: the second wait is forced to time out.

### Implementation for User Story 7

- [X] T042 [US7] Add `expireRun` to `src/reports/store.ts` and the `record expiry` step around the
  wait. Run the expiry file, then the workflow file.
  - Done 2026-12-09: expiry passes in both tiers.

**Checkpoint**: no run waits forever.

---

## Phase 10: User Story 8 - Live in Claude and ChatGPT (P3)

**Goal**: step 13 deployed as its own server and checked in both clients.

**Independent Test**: in each client, start a report, check it until it is ready, approve it as an
admin, and see it published.

- [X] T043 [US8] Ask the learner for one yes covering: the room for the Neon branch (which branch to
  delete in the Neon Console, as `docs/costs-and-cleanup.md` says), the live resources on the second
  Cloudflare account, the secret and the deploy. Nothing live happens before it.
  - Done 2026-12-09: the Neon project had its 10 branches. Claude checked that `dev` (made for step 05's local work) had no child branch and that no live step used it; the learner deleted it in the Neon Console, with Claude's browser open on the branches page. The learner's yes ("haaaa") covered the branch, the resources, the secret and the deploy.
- [X] T044 [US8] Create the Neon branch `step-13` from `step-12` (neonctl, `--no-secrets`), then
  `npm run db:migrate:all:live`, so 0017 reaches every tenant database.
  - Done 2026-12-09: `step-13` created from `step-12` with neonctl `--no-secrets` (its output held no connection string); `.env.live` written straight from `neonctl connection-string` (direct hosts, neondb and tenant_saffron as neondb_owner), never printed; `db:migrate:all:live` applied 0017_sales_reports to both databases, 16 already there, so every tenant database has the same 17.
- [X] T045 [US8] Create the Cloudflare resources: D1 `learn-mcp-step-13-auth` with the sign-in
  migrations (`--remote`), the KV namespace, the two Hyperdrive configurations
  (`npm run db:connector:live`, query caching off), and both queues. Put the IDs in `wrangler.jsonc`
  (never an account ID in the repo) and `BETTER_AUTH_URL` on the account's workers.dev subdomain.
  - Done 2026-12-09, on the second account: D1 learn-mcp-step-13-auth (APAC) with both sign-in migrations remote; KV learn-mcp-step-13-cache; queues learn-mcp-step-13-order-imports and learn-mcp-step-13-order-imports-dlq; Hyperdrive learn-mcp-step-13 and learn-mcp-step-13-saffron, caching disabled, by `db:connector:live` (HYPERDRIVE_SAFFRON's placeholder zeroed for the run, as in steps 11 and 12). IDs in wrangler.jsonc, no account ID; BETTER_AUTH_URL https://learn-mcp-step-13.yaseen-fde2.workers.dev.
- [X] T046 [US8] `npx wrangler secret put BETTER_AUTH_SECRET`, `npm run deploy` (it creates the
  Workflow), then the made-up people and companies as step 12 did (`db:seed:live`,
  `db:tenant:saffron:live`, `embed:live`; passwords only through serve-once).
  - Done 2026-12-09: BETTER_AUTH_SECRET from 32 random bytes piped into `wrangler secret put`, never printed. `npm run deploy`: version a56ad065-0d89-4584-a062-d8afde5d0cba, 5,657.80 KiB (1,171.24 KiB gzipped), startup 368 ms, the Workflow learn-mcp-step-13-sales-report created by the deploy, the producer for the import queue and the consumers for both queues; `/mcp` without a token answers 401 with the sign-in pointer. Then, as in step 12: four made-up people by script (passwords made inside it, never printed), `db:tenant:saffron:live` (saffron-retail in the new D1; Saffron's rows already on the branch), each admin invited a member who signed up and accepted, `db:seed:live` (200 orders) and `embed:live` (18 passages, 27 products) for the shared company.
- [X] T047 [US8] The scripted live check (a scratchpad script, not in the repo) with `wrangler tail`,
  in both companies: a member starts a report and gets the run ID in under 5 seconds (SC-001); it
  reaches `waiting` within 2 minutes (SC-002); the member's approval is refused; an admin's approval
  publishes it; the other company's run ID gets the not-found answer.
  - Done 2026-12-09 with a scratchpad script (live-check-13.mjs) and `wrangler tail`, for 2026, in both companies: the member's start_sales_report answered with the run ID in 3.6 s and 2.6 s (SC-001: under 5 s); the run reached `waiting` after 11.1 s and 6.2 s (SC-002: within 2 minutes) with the year's totals (188 orders, 980,075.00 PKR; 205 orders, 1,087,075.00 AED); the member's approve_report was refused ("Only company admins can approve reports. Your role in this company is member.") and the run still waited; the admin's approval claimed it and the run was published 5.1 s and 4.8 s later; a second approval answered "already published". Each company's admin and member, with the other company's run ID, got "No report run with that ID in this company.", as for an unknown ID. Tail: every tool call HTTP 200; one Workflow invocation per run (14.2 s and 10.4 s of wall time, 36 ms and 47 ms of CPU, including the wait); `wrangler workflows instances describe` shows both instances Completed, every step done on its first try.
- [X] T048 [US8] The claude.ai check: start a report for 2026, check until it is ready, approve it as
  an admin, see it published; save `claude.png`, cropped of anything private.
  - Done 2026-12-09, as the shared company's made-up admin: "Use the Stockroom step 13 connector: start a year-end sales report for 2026, then check its status until it is ready for approval." called start_sales_report and get_report_status (run 96f69f7a-0317-4276-9f7c-306e35e47898: 188 orders, 980,075.00 PKR, deadline 2026-12-16 17:57 UTC), and Claude left the approval to an admin ("that's an admin's call"). "I'm an admin of this company. Approve the report, then check its status once more." called approve_report and get_report_status: published 2026-12-09 17:57 UTC. Tail: the four calls HTTP 200, one Workflow invocation (48.5 s of wall time, 41 ms of CPU). `claude.png` is cropped to the conversation.
- [X] T049 [US8] The ChatGPT check ("Allow once"); save `chatgpt.png`, cropped.
  - Done 2026-12-09, 18:05 to 18:07 UTC, as the same made-up admin: the server added under Plugins as a custom MCP server (OAuth; our consent page showed "From: chatgpt.com"), picked with "@" in a new chat. The same request started run 4c5a9dd0-2bbc-432e-b6d9-6e706f6f6176 and showed it waiting, with the totals, the months and the top 5s; "Allow once" was asked only for approve_report. The first status check after the approval showed "Approved — checking rights, then publishing."; "Check its status again." showed it published. Tail: start_sales_report, approve_report and four get_report_status calls, all HTTP 200, one Workflow invocation (91.4 s of wall time, 42 ms of CPU). `chatgpt.png` (2026-12-10) is cropped from a full-page screenshot to the conversation, with no sidebar, title bar or account name; it starts at ChatGPT's first answer, because the first prompt had scrolled above the page.
- [X] T050 [US8] Find the runs in the dashboard (Workflows, `learn-mcp-step-13-sales-report`), or
  with `npx wrangler workflows instances list` and `describe`: each run's steps, tries, timing and a
  step's CPU time. Write where they are, with the date, for NOTES.md.
  - Done with Wrangler, not the dashboard: `describe` on 2026-12-09 for the scripted check's two instances: Completed, trigger Binding, 14 s and 11 s; start run, read orders page 1 and save report 1 s each, compute totals 0 s, wait for approval 9 s and 5 s, publish report 1 s; one try each. Neither `describe` nor the tail gives CPU per step; the tail gives each run's one invocation: 36 and 47 ms (scripted), 41 ms (claude.ai), 42 ms (ChatGPT). In NOTES.md, "Where the runs are".

**Checkpoint**: the README's live checks are done and recorded.

---

## Phase 11: Polish & Cross-Cutting Concerns

- [X] T051 Write `NOTES.md` as quickstart section 6 lists, with the live `/mcp` URL first and the
  known limits: at most 200 pages (100,000 orders) a report; finished instances kept 3 days (the
  record stays in Neon); 10 ms of CPU per step on the free plan; one approver; a report is a snapshot
  as its pages were read. The Reflection is left for the learner.
  - Done 2026-12-10: written from the draft and checked against the code, the tests, the logs and the README's submission checklist, with the live URL first, these known limits, the going-live record, the mistakes and the final run. The Reflection is left for the learner.
- [X] T052 The final run, one file at a time with memory checks: every Workers file, every Node file,
  and `npm run typecheck`. Record the counts in NOTES.md.
  - Done 2026-12-09 in groups (Workers files 5 at a time, Node files 6 at a time, one vitest run at a time, at least 900 MB free before each): typecheck ok; 98 of 99 files and 1,637 of 1,638 tests passed (Workers 86 files, 1,504 of 1,505; Node 13 files, 133 of 133). The one failure, `test/migrations.test.ts`, failed again alone: the test database's log showed `DROP DATABASE … WITH (FORCE)` refused ("permission denied to terminate process") because an autovacuum worker had opened the scratch database. Fixed in `test/helpers/pg.ts` (a plain DROP for 42501 only); then migrations 12/12, first-normal-form 2/2 and seed 11/11. The fallback was never seen failing first: the race can't be forced. Typecheck again on 2026-12-10 after the config and helper changes: ok.
- [X] T053 The review round: with the learner's yes, a review-only Codex pass on a secret-free copy,
  with every tool disabled, from an empty folder. Fix what holds up, test first, and record the round
  in NOTES.md.
  - Done 2026-12-10 with the learner's yes ("haaa"): Codex CLI 0.162.1 (gpt-6-luna, reasoning high), review only, from an empty folder with every tool disabled, on a bundle of the 57 new or changed files (new ones in full, changed ones as diffs against step 12), the two contracts and the spec, scanned first (no secrets, no account values; the subdomain and resource IDs hidden). Its log shows no tool call. Four findings: (1) exactly 100,000 orders refused: fixed, test first (red: "expected 'too_many' to be 'next'"), then totals, store and workflow 46 of 46, workflow-config 7 of 7, typecheck ok; (2) a publish step failing every try leaves the run approved: already a known limit, the status reads the instance; (3) cents as JavaScript numbers: a known limit now, exact to 2^53 cents; (4) any error from the wait ends the run as expired: kept, it fails closed. In NOTES.md, "Review round". Redeployed with the learner's yes ("haaa"): version b33abb54-3add-40b7-a40c-625608b2219c (5,657.83 KiB, 1,171.25 KiB gzipped, startup 153 ms); `/mcp` without a token answers 401; the live check in Saffron passed again (run 583ebe28-7c64-443d-8e0d-16d3c0719083: waiting after 6.3 s, the member's approval refused, published 4.9 s after the admin's, a second approval "already published").
- [X] T054 The hand-off scan of the step folder and `specs/step-13-cloudflare-workflows/`: NUL bytes,
  invisible characters, secrets, account IDs and emails.
  - Done 2026-12-10 with a scratchpad script (self-tested first on planted findings) over the 300 new files git would add (the step folder, the specs and the PHRs): no NUL bytes or invalid UTF-8; none of the 27 values in the made-up accounts file; no real email (only example.com, stockroom.test and a made-up Neon host); every secret-like match a placeholder or test-only value; no account ID (the one 32-hex string besides the binding IDs is the `wrangler types` hash); three invisible characters, deliberate and on the same lines as committed step 10 (the BOM `split.ts` strips, that BOM in its test, a U+2028 in a widget test). `.dev.vars`, `.env`, `.env.live`, `.env.test`, `.wrangler` and `node_modules` are git-ignored. The screenshots were checked by eye.
- [X] T055 Bring `plan.md` ("Changed while building") and this file up to date.
  - Done 2026-12-10: "Changed while building" gained the scratch database's drop fallback, the review round's page rule and the Wrangler route for T050; this file is current.
- [X] T056 Offer the learner options for their Reflection; the words are theirs.
  - Done 2026-12-10: three options for each of the three lines, from what happened in this step. The learner chose 1a, 2c and 3a, and Claude wrote them out in NOTES.md, as in step 10.
- [X] T057 The hand-off: a short summary, then ask the learner whether to commit, tag `step-13-done`
  and push (keeping PHRs 109 and 110 out). Their call.
  - Done 2026-12-10: the learner said yes; committed as fee0157 (302 files), tagged `step-13-done` and pushed to the fork's origin with steps 11 and 12; PHRs 109 and 110 kept out.
  - The computer restarted after step 13 was staged and before it was committed, and `.git/index` came back as zeros. A read-only check first found the refs, the reflogs, the pack and all 1,213 loose objects written that day intact, and no file changed that day zeroed. The zeroed index was moved aside and rebuilt from HEAD (step 12, no tracked file changed), and step 13 was staged again (the same 302 files). All 303 objects of the three new commits read in full before the push.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: after step 12's final test run ends. Step 12's working folder is the source.
- **Foundational (Phase 2)**: after Setup. Blocks every story.
- **US1 (Phase 3)**: after Foundational. The MVP.
- **US6 (Phase 4)**: after US1 (it hardens `start run` and the store).
- **US2 (Phase 5)**: after US1 (it reads the runs US1 saves). It doesn't need US3 to US7.
- **US3 (Phase 6)**: after US1 and US2 (its "not found" answer is US2's).
- **US4 (Phase 7)**: straight after US3 (it changes `publishReport`).
- **US5 (Phase 8)**: after US1; done after US4 so its failure tests cover the whole run.
- **US7 (Phase 9)**: after US3 (the wait it times out).
- **US8 (Phase 10)**: after every other story and the learner's yes.
- **Polish (Phase 11)**: after US8, except T052 to T055, which can run before the live setup.

### Within each story

- The failing tests come first and are seen to fail.
- Pure modules (`names`, `params`, `totals`, `authority`) before `store`, `store` before the
  Workflow, the Workflow before the tools.
- Test files run one at a time, never two Vitest runs at once.

### Parallel opportunities

- Phase 2: T007, T008, T011 and T013 are different files.
- US1: T016, T017, T018 and T020 together; T019 after T012.
- US6: T026 and T027 together.
- US2: T029 and T030 together.
- US3: T032, T033 and T034 together.
- US4: T036 beside T037.
- Writing files can be parallel; running tests never is (one Vitest run at a time).

### Parallel example: User Story 1

```text
Write together (different files):
  T016 test/reports/totals.test.ts
  T017 test/reports/store.test.ts
  T018 test/start-sales-report.test.ts
  T020 the tool lists
Then run them one file at a time, and see each fail.
```

## Implementation Strategy

1. **MVP**: Phases 1 to 3. A report is built in the background and waits; stop and check it with
   the Inspector.
2. **Safe to show**: Phases 4 and 5. Runs stay inside their company, and the model can follow them.
3. **The README's core**: Phases 6 and 7. Approval, and the re-check before publishing.
4. **Durable**: Phases 8 and 9. Retries, failures and expiry.
5. **Live**: Phase 10, after the learner's yes. Then Phase 11.
