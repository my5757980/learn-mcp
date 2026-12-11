# Tasks: Step 12 Background Work with Queues

**Input**: Design documents from `specs/step-12-queues/` (plan.md, spec.md, research.md,
data-model.md, contracts/, quickstart.md)

**Tests**: yes, failing first, as the constitution requires (V, tests outrank grades) and as in step
11.

- Server tests run in the Workers runtime, one file at a time, never two Vitest runs at once. Check
  free memory before each run: below about 500 MB, don't start.
- The Node tests (`test/build/`, `test/widgets/`) run with `vitest.widgets.config.ts`.

**Paths**: relative to `step-12-queues/`, unless they start with `specs/` or `.github/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story from spec.md (US1 to US7).

**Story order**: the P1 stories come first, then P2, then P3. Among the P1 stories, US6 (company
and rights) comes straight after US1, so the background writer is never without its role check for
longer than one phase.

---

## Phase 1: Setup

- [X] T001 Check, read-only, where step 11 stands: `git status` and `git log -1`. Step 11 is not yet
  committed or tagged (its live setup and hand-off wait for the new Cloudflare account), so step 12 is
  copied from the working folder as it is now. Any later fix to step 11 is carried into step 12 too,
  and noted here.
  ((Done 2026-12-09: HEAD is e874341 "step-10: Skills over MCP", the only step tag is `step-10-done`, and step 11 is untracked, so step 12 is copied from step 11's working folder.))
- [X] T002 Copy step 11 into `step-12-queues/`, following AGENTS.md "Copying a step". List the plan
  before creating anything:
  - Copy source and config only. Leave out README.md, NOTES.md, the screenshots, `node_modules/`,
    `.wrangler/`, `dist/`, `.dev.vars`, `.env*` (but keep `.env.example` and `.dev.vars.example`) and
    the generated modules (built skills and screens).
  - Keep the step folder's own `.gitignore`.
  ((Done 2026-12-09: 238 files copied with tar, leaving out README.md, NOTES.md, node_modules/, .wrangler/, dist/, .dev.vars, .env.live, .env.test and the two generated modules. The step's own README.md, already in the folder, is unchanged.))
- [X] T003 Rename step 11's identifiers to step 12's, and give the step its own settings:
  - the Worker (`learn-mcp-step-12`), `package.json`, the server's name in `src/server.ts`,
    `BETTER_AUTH_URL` (a placeholder until the live setup), the D1 name `learn-mcp-step-12-auth`, and
    the other resource names in `wrangler.jsonc`, with placeholder IDs;
  - `compatibility_date` set to the UTC day of the copy (`date -u +%F`);
  - the test port 54336 and the test cluster `learn-mcp-step-12-pg` (`vitest.config.ts`,
    `test/global-setup.ts`, `.env.example`);
  - a fresh `.dev.vars` from `.dev.vars.example` with a newly generated `BETTER_AUTH_SECRET`, never
    printed.
  ((Done 2026-12-09: 20 files renamed by a script that leaves `specs/step-11-durable-objects/` references alone. `compatibility_date` stays 2026-12-06, as in step 11: the installed workerd (1.20261129.1) runs dates up to 2026-12-06, and the comment says so. `.dev.vars` has a new secret, never printed; `.env.test` has port 54336.))
- [X] T004 `npm install`, then `npm run typecheck`.
  ((Done 2026-12-09: npm install added 336 packages; `npm run typecheck` passed.))
- [X] T005 Run every step 11 test in the copy, one file at a time: the Workers files, then the Node
  files. All must pass before anything new is added (FR-002). Record the counts here.
  (In progress 2026-12-09: free memory was 150 to 950 MB, so only the four files the renames touch ran now: smoke, connector-password, hyperdrive-binding and migrations, 29 tests, all passing. The full run of the 65 Workers files and 11 Node files is done with T058.)
  (Done 2026-12-09, late: memory held the full run back until Phases 2 to 8 were built, so the step 11 files ran with step 12 in place, in shards of 5 to 8 files with a memory check before each: 75 Workers files, 1,272 tests, every one passing; one of them (choose-company, "is asked to choose") timed out at 20 s in its shard, under load, and its file passed alone, 6 of 6 in 34 s. Node files: 12 files, 126 tests, all passing. `npm run typecheck` passes and leaves worker-configuration.d.ts unchanged.)
- [X] T006 [P] Add the CI workflow `.github/workflows/step-12-queues.yml`, from
  `.github/workflows/step-11-durable-objects.yml`, with the step folder, port and cluster changed
  (FR-024).
  ((Done 2026-12-09: `.github/workflows/step-12-queues.yml`.))

**Checkpoint**: step 12 is step 11 under a new name, and every step 11 test passes.

---

## Phase 2: Foundational (blocks every story)

- [X] T007 [P] Write failing `test/imports/import-tables.test.ts`, on both test databases, for
  migration 0016 (data-model.md):
  - the tables, their keys and foreign keys;
  - the checks: the five statuses; `stop_reason` set exactly when `stopped` or `failed`;
    `finished_at` never while `queued` or `running` and always when `finished` or `failed`;
    `rows_total` 1 to 1,000; `batches_total` 1 to 20; `row_number` 2 or more; `order_id` exactly
    when `done`; `reason_code` (one of the codes) and `reason` exactly when `failed`; no control
    characters in the texts;
  - row-level security enabled and forced, the `company_rows` policy, the owner's `TRUNCATE`
    revoked;
  - the connector role's rights, exactly: on `imports` SELECT, INSERT and UPDATE of `status`,
    `stop_reason` and `finished_at` only; on `import_rows` SELECT and INSERT only.
  (Done 2026-12-09: 42 tests, on both databases: keys, foreign keys, the starter index, the comments, row-level security enabled and forced with one `company_rows` policy each, the owner's TRUNCATE taken, stockroom_app's rights exactly, and every check, including the request ID's. They failed before migration 0016 existed and pass now.)
- [X] T008 [P] Add `public.imports` and `public.import_rows` to the shared table lists, so the
  existing tests cover them and fail until the migration exists:
  - `test/global-setup.ts` (`COMPANY_TABLES`);
  - `test/helpers/company-tables.ts` (`COMPANY_TABLES`, the matrix insert for each table, the column
    each table's tests change), with a fixture import for fixture-b so an `import_rows` insert
    passes its foreign key and only the rules can refuse it;
  - `test/connector-role.test.ts`.
  (Done 2026-12-09: both tables added to the three lists, with matrix inserts and the columns each test changes (`status`, `outcome`); `imports` joins APP_MAY_CHANGE. A finished fixture import with one failed row is loaded for fixture-a and fixture-b by the new `test/fixtures/imports.ts`, with the same ID in both, and connector-role.test.ts checks the column UPDATE rights.)
- [X] T009 Write `db/migrations/0016_order_imports.sql` as data-model.md and migration 0015 say. Then
  run, one file at a time: `test/imports/import-tables.test.ts`, `test/migrations.test.ts`,
  `test/data-matrix.test.ts`, `test/row-level-security.test.ts`, `test/connector-role.test.ts` and
  `test/policy-tables.test.ts`.
  (Done 2026-12-09: migration 0016 written. Run one file at a time: import-tables, describe-schema, data-matrix, row-level-security, connector-role, policy-tables and migrations, 163 tests, all passing.)
- [X] T010 Add the two tables to `describe_schema`'s row counts: first the expectation in
  `test/describe-schema.test.ts` (failing), then `ROW_COUNTS` in `src/sales/schema-info.ts`.
  (Done 2026-12-09: the test company gets one import and one row record, the test failed on `public.import_rows` (0 instead of 1), and passes with the two lines added to ROW_COUNTS.)
- [X] T011 Add the queues to `wrangler.jsonc` exactly as contracts/order-import-queue.md shows, then
  `npx wrangler types`, so `Env` has `ORDER_IMPORTS`. `npm run typecheck`.
  (Done 2026-12-09: the queues block added as the contract shows, with comments. `npm run typecheck` (which runs `wrangler types`) passes, and `Env` has `ORDER_IMPORTS: Queue`.)
- [X] T012 [P] Write failing `test/build/queue-config.test.ts` (Node): it reads `wrangler.jsonc`
  (comments allowed) and checks the producer, both consumers and their settings against
  `src/imports/queue-names.ts`. Then write `src/imports/queue-names.ts`: `ORDER_IMPORTS_QUEUE`,
  `ORDER_IMPORTS_DLQ`, `MAX_RETRIES` (3) and `MAX_TRIES` (4).
  (Done 2026-12-09: 5 Node tests; they failed while queue-names.ts was missing and pass now. The test also checks that the queue names start with the Worker's name.)
- [X] T013 Narrow what the tenant router asks for (research R14): `withTenant` and `connectionFor` in
  `src/tenancy/router.ts` take `Pick<TenantContext, "orgId" | "tier" | "requestId">`. Type change
  only. `npm run typecheck`, then `test/router.test.ts`.
  (Done 2026-12-09: `TenantScope = Pick<TenantContext, "orgId" | "tier" | "requestId">` in router.ts. Typecheck passes; router.test.ts and tenancy/routing.test.ts pass (12 tests).)
- [X] T014 [P] Write failing `test/imports/message.test.ts` (contracts/order-import-queue.md):
  - `ImportBatch` accepts a good message and refuses an unknown key, a role, a bad company or user
    ID, `v` other than 1, 0 or 51 rows, duplicate row numbers, a row number under 2 and a value over
    100 characters;
  - `buildBatches` splits 120 rows into batches of 50, 50 and 20, numbered 1 to 3 of 3, rows and
    their numbers unchanged, each with the same envelope and import ID;
  - `measureBatches` gives each message's size (UTF-8 bytes of its JSON, plus 100) and the total,
    and `fitsOneSend` refuses a message over 120 KB or a total over 250 KB.
  (Done 2026-12-09: 35 tests; they failed while message.ts was missing. Also refused: an email in the envelope, a batch number over the batch count, a row missing or adding a value, a number for a value, a problem row with values. The size test uses a 1,000-row import of ordinary values (fits) and of 100-character values (doesn't).)
- [X] T015 Write `src/imports/message.ts` until T014 passes.
  (Done 2026-12-09: `src/imports/message.ts` with ImportBatch, buildBatches, measureBatches, fitsOneSend and isProblemRow; 1 KB is counted as 1,000 bytes, the stricter reading. T014 passes.)

**Checkpoint**: the tables exist in every tenant database under forced row-level security, the
queues are bound, and the message has one schema.

---

## Phase 3: User Story 1 - An admin starts an import and the chat keeps going (P1) 🎯 MVP

**Goal**: an admin hands in a CSV, gets an import ID at once, and the valid rows become orders in
the background.

**Independent Test**: as an admin, import 120 valid rows: the answer comes at once with an import ID
and "120 rows queued in 3 batches", and the local queue then writes 120 orders.

### Tests for User Story 1 (failing first)

- [X] T016 [P] [US1] Write failing `test/imports/csv.test.ts` (research R4):
  - the header in any order, any case, with spaces; a byte-order mark; `\r\n`, `\n` and `\r`;
  - blank lines skipped while row numbers stay the file's line numbers;
  - quoted values, `""` inside quotes, spaces around values;
  - problem rows: `values` (3 or 5 values), `quote` (unclosed), `long` (a value over 100
    characters);
  - refusals with the contract's texts: a wrong header (missing, repeated or extra column), no rows,
    1,001 rows.
  (Done 2026-12-09: 23 tests, written before csv.ts. Their first run came after csv.ts existed, so they weren't seen failing. Also covered: a quoted header, a quote inside an unquoted value kept as it is, the first line quoted without its control characters, problem rows counted toward 1,000.)
- [X] T017 [P] [US1] Write failing `test/imports/rows.test.ts`: `create_order`'s rules for one row,
  with today given:
  - a valid row gives typed values (the date, customer number, product code, quantity);
  - each rule gives its code and `create_order`'s own text: `order_date` (not a real date),
    `future_date` (after today in UTC), `customer_id`, `product_code`, `quantity` (0, 1,001, 2.5).
  (Done 2026-12-09: 28 tests, written before rows.ts and first run after it. The `future_date` text is data-model.md's ("order_date 2027-01-05 is after today (2026-12-09, UTC)"), not create_order's, which ends "Leave it out for today".)
- [X] T018 [US1] Write failing `test/imports/consumer.test.ts`, in both tiers (`describe.each`). An
  import is saved with the store, and its batches are delivered by calling the Worker's `queue`
  handler with `createMessageBatch`, then read with `getQueueResult`:
  - valid rows become orders exactly as `create_order` records one: the customer, date, product and
    quantity of the row, the catalog price, the starter as `created_by`, the company's next order
    numbers in row order;
  - each row is recorded once: `done` with its order, or `failed` with its rule's reason;
  - two rows with the same values become two orders;
  - the import goes `queued`, then `running`, then `finished` with `finished_at`, exactly once, when
    the last row is recorded;
  - a message that fails the schema, and one naming an import ID that doesn't exist, are acknowledged
    and write nothing;
  - a batch of a `failed` import is acknowledged and writes nothing.
  (Done 2026-12-09: 7 tests in each tier (14), written before store.ts and consumer.ts and first run after them. Also covered: one log line per message with the contract's keys in order, and no row value in any log line.)
- [X] T019 [US1] Write failing `test/bulk-import-orders.test.ts`, in both tiers:
  - an admin's import answers with the import ID, the rows and batches (the contract's text and
    output schema), and the import is saved `queued` with its totals, starter and request ID;
  - a 1,000-row import answers in under 5 seconds (SC-001);
  - a wrong header, no rows, 1,001 rows and batches too large for one send are refused with the
    contract's texts, and nothing is saved;
  - a member is refused with the admin refusal, and nothing is saved;
  - the step 11 limit comes first: over the limit, even a member gets the limit refusal;
  - a send that fails (`startImport` given a send that throws) marks the import `failed` with its
    reason and `finished_at`, and answers with the check-status text;
  - **end to end**: one import finished by the local queue (wait with `vi.waitUntil`). The file
    waits for every import it started before it ends.
  (Done 2026-12-09: 10 tests in each tier plus the end-to-end one (21). The end-to-end import is finished by Miniflare's broker running this Worker's queue handler, and the file waits for all 7 imports it starts. The too-large case uses 1,000 rows of a three-byte character, because 100,000 characters of ASCII can't pass 250 KB.)
- [X] T020 [P] [US1] Add `bulk_import_orders` to the tool lists, failing until the tool exists:
  - `test/helpers/tool-arguments.ts` (a small valid CSV);
  - `test/capabilities.test.ts`;
  - `test/contract.test.ts` (hints: not read-only, not destructive, not idempotent, closed world;
    the description);
  - `test/write-limit-tools.test.ts` (`WRITE_TOOLS`);
  - `test/strict-inputs.test.ts` (refuses `org_id`, `user_id` and any other key).
  (Done 2026-12-09: the tool added to tool-arguments, capabilities, contract (hints, description, input, output, and a PARSED_TEXT list for the bounded CSV text), write-limit-tools (10 write tools) and strict-inputs. strict-inputs leaves it out of the valid calls, as it does create_order, and checks that an extra field saves no import.)

### Implementation for User Story 1

- [X] T021 [P] [US1] Write `src/imports/csv.ts` until T016 passes.
  (Done 2026-12-09: `parseOrdersCsv` and `MAX_ROWS`. Rows are counted before any is split. The BOM is found by its code (0xFEFF) and control characters by `\p{Cc}`, so the source has no invisible characters.)
- [X] T022 [P] [US1] Write `src/imports/rows.ts`, with the rules and texts from
  `src/shared/order-rules.ts` and today from `todayUtc`, until T017 passes.
  (Done 2026-12-09: `checkRow`, `ReasonCode`, `unknownCustomer`, `unknownProduct` and `GAVE_UP` (built from MAX_TRIES).)
- [X] T023 [US1] Write `src/imports/store.ts`, with its SQL as `sql` constants as in
  `src/sales/orders.ts`:
  - `saveImport`: the import as `queued`;
  - `markImportFailed`: `failed`, the reason "The import couldn't be queued." and `finished_at`;
  - `applyBatch`: lock the import's row (`FOR UPDATE`); no row means unknown; a `failed` import
    writes nothing; rows through `rows.ts`; the valid rows written in bulk with
    `LOCK_ORDER_NUMBERS` and `NEXT_ORDER_NUMBER` from `src/sales/orders.ts` (research R9); the
    `import_rows` records; `queued` becomes `running`; the finish check (research R12).
  (Done 2026-12-09: `saveImport`, `markImportFailed` and `applyBatch`, about eight statements a batch. An order line that isn't written throws, so the batch rolls back and is retried rather than leaving an order without lines.)
- [X] T024 [US1] Write `src/imports/consumer.ts`, `handleImportBatches`, one message at a time:
  - the schema check (a failure is logged and acknowledged);
  - the tier with `resolveTier` (an unknown company is logged and acknowledged);
  - `withTenant(…, "write", …)` with `applyBatch`, then acknowledge;
  - one log line per message, as the contract lists (company first, request ID, import ID, batch,
    attempt, event, counts; no row values).
  (Done 2026-12-09: `handleImportBatches`. A tier naming an unknown database (TenantSetupError) is `unknown_company`, acknowledged. Any other error is retried, without a delay for now: the delays come with User Story 5 (T046 to T048).)
- [X] T025 [US1] Add the `queue` handler to `src/index.ts`: the main queue goes to
  `handleImportBatches`; any other queue name is logged. T018 passes.
  (Done 2026-12-09: the main queue goes to the consumer. Any other queue is logged and `retryAll()`ed, because a handler that returns acknowledges everything.)
- [X] T026 [US1] Write `src/tools/bulk-import-orders.ts`: `startImport(ctx, env, csv, send)` and the
  tool (input, output schema, hints and description from contracts/mcp-tools.md; the order of checks
  in research R6), and register it in `src/server.ts`. T019 and T020 pass.
  (Done 2026-12-09: `startImport` and the tool, registered in server.ts. If the save's answer is lost after COMMIT, the import is marked failed if it exists and the answer is the usual database message. If marking failed after a failed send also fails, the answer leaves out "so it was marked failed".)
- [X] T027 [US1] Run, one file at a time: the four new US1 files, then `capabilities`, `contract`,
  `write-limit-tools` and `strict-inputs`.
  (Done 2026-12-09: run one file at a time: csv and rows (51), consumer (14), bulk-import-orders (21), then capabilities, contract, write-limit-tools and strict-inputs (119). All pass, and the typecheck passes.)

**Checkpoint**: US1 works on its own: valid imports finish in the background.

---

## Phase 4: User Story 6 - Background work stays inside its company and its rights (P1)

**Goal**: every batch re-checks the company, the import's owner and the person's current role before
it writes; a removal or a demotion stops the import for good.

**Independent Test**: remove the starter after batch 1: batch 2 writes nothing and the import is
`stopped` with the reason. The same with a demotion. A batch naming another company's import writes
nothing anywhere.

### Tests for User Story 6 (failing first)

- [X] T028 [P] [US6] Write failing `test/imports/authority.test.ts`, in both tiers, with an import of
  three batches:
  - batch 1 written; the starter removed from the company in D1; batch 2 writes no order, the import
    is `stopped` with "…no longer a member of this company.", and batch 2's rows are failed with it;
    the membership given back; batch 3 still writes nothing and fails its rows;
  - the same with a demotion to member ("…no longer an admin of this company.");
  - the starter removed and added back before any batch ran: the next batch writes (the check reads
    the current rights).
  (Done 2026-12-09: 3 tests in each tier (6): a removal and a demotion between two batches (it.each), and a removal undone before any batch ran. They came after applyBatch already read the role (T023, T024), so they weren't seen failing. When the last batch of a stopped import is recorded, the import keeps `stopped` and gets its end time.)
- [X] T029 [P] [US6] Add failing attempts to `test/tenancy/cross-tenant.test.ts`, both directions,
  both tiers:
  - a batch whose envelope names company A and company B's import ID: acknowledged, nothing written
    in A or in B;
  - a batch whose envelope names another person in the same company than the import's starter:
    acknowledged, nothing written.
  (Done 2026-12-09: attempts 20 and 21, both directions. Attempt 20 tries two other companies: one of the other tier, and one in the caller's own database, where only the rules keep them apart, with the same person ID an admin in both. Written after the code existed.)

### Implementation for User Story 6

- [X] T030 [US6] In `src/imports/consumer.ts`, read the role with `lookupRole` from
  `src/auth/companies.ts` right before the write transaction. In `src/imports/store.ts`,
  `applyBatch` takes it:
  - another starter than the envelope's person: unknown, nothing written (logged
    `starter_mismatch`);
  - no role, or `member`: the import is `stopped` with the reason, and the batch's new rows are
    failed with it;
  - an import already `stopped`: its new rows are failed with its reason.
  T028 and T029 pass.
  (Done 2026-12-09: the role was already read with `lookupRole` right before the write transaction (T024), and `applyBatch` already took it. Added here: the outcome says why an import is unknown (`not_found` or `starter_mismatch`), and the `import.batch.unknown_import` log line (the contract's event) carries it as `why`.)
- [X] T031 [US6] Run, one file at a time: `authority`, `cross-tenant`, `consumer`.
  (Done 2026-12-09: authority, consumer and rows (55), then cross-tenant (50, with attempts 20 to 22 in both directions). All pass.)

**Checkpoint**: no batch writes without its company, its owner and a current admin.

---

## Phase 5: User Story 2 - Bad rows are reported, good rows still go in (P1)

**Goal**: rows the company's data or the parser can't accept are recorded with clear reasons, and
every other row is imported.

**Independent Test**: import 10 rows of which 3 are bad in different ways: 7 orders, and 3 failed
rows, each with its row number and a reason that says what to fix.

### Tests for User Story 2 (failing first)

- [X] T032 [P] [US2] Add failing cases to `test/imports/consumer.test.ts`, both tiers:
  - 10 rows with an unknown customer, a date after today and a quantity of 0: 7 done, 3 failed, each
    with its reason;
  - an unknown product;
  - the parser's problem rows (`values`, `quote`, `long`) recorded as failed with their reasons;
  - a value quoted in a reason is cut to 40 characters and loses its control characters;
  - done + failed = the rows queued.
  (Done 2026-12-09: 2 tests in each tier: 10 rows with 3 bad ones (7 done, 3 failed, 10 recorded, the import finished), and an unknown product with the parser's three problems. A quoted value is cut and cleaned by `quoted()`, tested in rows.test.ts rather than here: every value a reason quotes has already passed a rule that keeps it under 40 characters and free of control characters, so no row can reach the cut. Written after the store's lookups existed; `quoted()`'s tests came before it.)
- [X] T033 [P] [US2] Add a failing attempt to `test/tenancy/cross-tenant.test.ts`: an import in
  company A naming company B's customer numbers and product codes fails those rows with the same
  reasons as numbers and codes that exist nowhere, and writes nothing in B.
  (Done 2026-12-09: attempt 22, both directions: the other company's customer and product fail with the same words as ones that exist nowhere, and no order is written in either company.)

### Implementation for User Story 2

- [X] T034 [US2] In `src/imports/store.ts`, look up the batch's customers and products in the
  company (one `= ANY` query each) and fail the unknown ones (`unknown_customer`,
  `unknown_product`); record the problem rows; in `src/imports/rows.ts`, the helper that cuts a
  quoted value to 40 characters and removes control characters. T032 and T033 pass.
  (Done 2026-12-09: the `= ANY` lookups and the problem rows were already in store.ts (T023). Added `quoted()` in rows.ts (control characters removed with `\p{Cc}`, then the first 40 code points), used by the future-date, unknown-customer and unknown-product reasons.)
- [X] T035 [US2] Run, one file at a time: `consumer`, `cross-tenant`, `rows`.
  (Done 2026-12-09: consumer, cross-tenant and rows run one file at a time (with T031). All pass, and the typecheck passes.)

**Checkpoint**: a messy file imports what it can and says exactly what it couldn't.

---

## Phase 6: User Story 3 - The admin checks on an import (P1)

**Goal**: the caller sees how their import is going: its state, counts, the failed rows and why.

**Independent Test**: start an import and ask for its status while it runs and after: the counts only
grow, and the last answer says it has finished.

### Tests for User Story 3 (failing first)

- [X] T036 [P] [US3] Write failing `test/get-import-status.test.ts`, both tiers:
  - by ID, and the latest when no ID is given;
  - each state (`queued`, `running`, `finished`, `stopped`, `failed`) with its counts,
    `rows_waiting`, `started_at` and `finished_at`, in the contract's text and output schema;
  - 32 failures: the first 10 by row number, then the counts by reason;
  - one not-found text for another person's import, another company's and an unknown ID; the
    "no imports" text;
  - a member reads their own imports (an admin demoted after importing);
  - it isn't counted against the step 11 limit.
  (Done 2026-12-09: 8 tests in each tier (16): by ID and the latest; queued, running then finished (the counts only grow, and a finished import gives the same answer twice), stopped (read by its starter after the demotion, so it also covers a member reading their own import), failed; 42 failures (the first 10, then "And 32 more: 20 unknown product, 12 bad quantity"); one not-found text for another person's import, another company's in the same database (started by the caller's own person ID there) and an unknown ID, and the no-imports text; 21 status calls leave all 20 changes. Written after readStatus and the tool, so not seen failing.)
- [X] T037 [P] [US3] Add `get_import_status` to the tool lists, failing until the tool exists:
  `test/helpers/tool-arguments.ts`, `test/capabilities.test.ts`, `test/contract.test.ts` (hints as
  the other read-only tools), `test/strict-inputs.test.ts`.
  (Done 2026-12-09: tool-arguments (`{}`), capabilities, contract (read-only hints, description, input, output, and `import_id` in the allowed inputs) and strict-inputs. A person with no imports is refused, as the contract says, so strict-inputs and write-limit-tools (not named in this task) first save an import for their admin, never sent, so the valid call still answers. The first contract run failed once: the allowed-inputs list didn't have the tool yet.)
- [X] T038 [P] [US3] Add a failing attempt to `test/tenancy/cross-tenant.test.ts`: `get_import_status`
  in company A with company B's import ID gets the same not-found text, both directions, both tiers.
  (Done 2026-12-09: attempt 23, both directions. A person with the fixture imports' starter ID (fixture_admin) in the copy of the caller sees neither fixture import, the other company's or the caller's own fixture's in the same database, and gets the no-imports text with no ID.)

### Implementation for User Story 3

- [X] T039 [US3] Write `readStatus` in `src/imports/store.ts` (one read-only transaction: the import
  by ID and `created_by`, or the latest; the counts; the first 10 failures; the counts by reason) and
  `src/tools/get-import-status.ts` (contracts/mcp-tools.md), and register it in `src/server.ts`.
  T036 to T038 pass.
  (Done 2026-12-09: `readStatus` (three queries in one read-only transaction: the import by ID and starter, or the latest; the rows counted by outcome and reason; the first 10 failed rows) and the tool, registered in server.ts. Not given by the contract, so chosen here: the queued text ("is queued: 0 of 3 rows recorded so far. Ask again in a minute."), a short label for each reason code, the failed rows listed in every state, and "And 32 more: …" with a capital because it starts a sentence. Those counts are each reason's total less the listed rows; `failures_by_reason` counts every failed row.)
- [X] T040 [US3] Run, one file at a time: `get-import-status`, `capabilities`, `contract`,
  `strict-inputs`, `cross-tenant`.
  (Done 2026-12-09: get-import-status (16), then capabilities, contract, strict-inputs and write-limit-tools (124 after the fix, contract alone 56), then cross-tenant (52). All pass, and the typecheck passes.)

**Checkpoint**: an admin can follow an import from start to finish in the chat.

---

## Phase 7: User Story 4 - A retried batch never doubles an order (P1)

**Goal**: a batch delivered again, or tried again after a problem that may pass, never adds an order
or changes a count; only such problems are retried.

**Independent Test**: deliver one batch three times, and a batch that fails on an unreachable
database and then succeeds: each row has exactly one order.

### Tests for User Story 4 (failing first)

- [X] T041 [P] [US4] Write failing `test/imports/retry.test.ts` (research R10): which errors may pass
  (`DatabaseUnavailableError`; Postgres `40001`, `40P01`, `55P03`, `57014`, `53300`, `08…`; D1 and
  tier failures; unknown errors) and which don't; the delays 30, 120 and 300 seconds by attempt.
  (Done 2026-12-09: 14 tests. Written with retry.ts, so not seen failing. R10 retries every error but an unknown company, so `mayPass` is false only for TenantSetupError; the listed Postgres codes, D1 and unknown errors are each tested as R10's table gives them.)
- [X] T042 [US4] Add failing cases to `test/imports/consumer.test.ts`, both tiers:
  - one batch delivered three times: one order per row, the counts unchanged;
  - a delivery with an unreachable database (a copy of `env` whose Hyperdrive points at a closed
    port): the message is retried and nothing is written; delivered again with the real `env`, every
    row has exactly one order;
  - D1 failing during the role read: retried, nothing written;
  - a delivery of two messages where one fails: only that one is retried, the other acknowledged;
  - two batches of one import delivered at the same moment: no order lost or doubled, and the import
    finishes once.
  (Done 2026-12-09: 5 cases in each tier (10): one batch delivered three times; the database down for three tries (waits 30, 120, 300) and then back; D1 failing the role read; two messages where only one fails; two batches of one import written at the same moment. The wait checks were seen failing first (4 failures: the consumer retried with no wait); the rest passed at once, because the store already skipped recorded rows (T023). The waits are seen through a spy on each message's retry(), because the test queue records only which messages were retried. The last case runs applyBatch in two transactions at once, so it can count which batch finished the import.)

### Implementation for User Story 4

- [X] T043 [P] [US4] Write `src/imports/retry.ts` until T041 passes.
  (Done 2026-12-09: `RETRY_DELAYS_SECONDS`, `retryDelay(attempts)` and `mayPass(error)`.)
- [X] T044 [US4] In `src/imports/store.ts`, skip the rows already recorded, under the lock (research
  R8). In `src/imports/consumer.ts`, acknowledge or retry each message on its own:
  `msg.retry({ delaySeconds })` for a problem that may pass, `msg.ack()` otherwise. T042 passes.
  (Done 2026-12-09: the rows already recorded were skipped under the lock since T023. The consumer now retries with `retry({ delaySeconds: retryDelay(message.attempts) })` and logs the wait and any database code; an unknown company is still acknowledged.)
- [X] T045 [US4] Run, one file at a time: `retry`, `consumer`.
  (Done 2026-12-09: retry (14) and consumer (28) pass, and the typecheck passes.)

**Checkpoint**: at-least-once delivery can't double an order.

---

## Phase 8: User Story 5 - An import always finishes (P2)

**Goal**: a batch that keeps failing is set aside after four tries and its rows are marked failed,
so the import finishes.

**Independent Test**: a batch handed to the dead-letter consumer: its unrecorded rows are failed with
"couldn't be imported after 4 tries…", and the import is finished.

### Tests for User Story 5 (failing first)

- [X] T046 [US5] Write failing `test/imports/dead-letter.test.ts`, both tiers:
  - a batch delivered to the dead-letter queue: its unrecorded rows failed (`gave_up`, the contract's
    reason), its recorded rows untouched, and the import finished when nothing else is waiting;
  - a message that fails the schema, an unknown company and an unknown import: acknowledged, nothing
    written;
  - an unreachable database: retried.
  (Done 2026-12-09: 5 tests in each tier (10): the rows not recorded yet failed with the contract's reason and the recorded ones untouched, the import finished; the import left running while another batch waits, and that batch finishes it; a message failing the schema, an unknown company and an unknown import acknowledged, each with its own `why` in the log (the router's tenant_setup_error line carries the same reference); a failed import's batch writes nothing (FR-009, a case the contract's dead-letter table doesn't list); the database down, retried after 30 s. Written after the code, so not seen failing; the first run failed once on the test's own log count, which hadn't expected the router's line.)

### Implementation for User Story 5

- [X] T047 [US5] Write `giveUpRows` in `src/imports/store.ts`, `handleDeadBatches` in
  `src/imports/consumer.ts`, and the dead-letter branch in `src/index.ts`. T046 passes.
  (Done 2026-12-09: `giveUpRows` (the rows not recorded yet become `gave_up`; `running` when it records any; the finish check), `handleDeadBatches`, and the dead-letter branch in index.ts. Chosen here: a failed import's batch writes nothing and is logged `import.dead.import_failed` (FR-009); a stopped import's rows get `gave_up`, as R11 and FR-017 say. Both queues now share one error path (an unknown company acknowledged, anything else retried with the same waits), and applyBatch and giveUpRows share `unrecorded()`. The main consumer test also gained an unknown-company message.)
- [X] T048 [US5] Run, one file at a time: `dead-letter`, `consumer`.
  (Done 2026-12-09: dead-letter (10) and consumer (28) pass, and the typecheck passes.)

**Checkpoint**: every import reaches an end the admin can see.

---

## Phase 9: User Story 7 - Live in Claude and ChatGPT (P3)

**Goal**: step 12 deployed as its own server and checked in both clients.

**Independent Test**: in each client, a made-up admin imports the sample CSV with bad rows and asks
for its status until it finishes.

- [X] T049 [US7] Ask the learner for one yes covering: the room for the Neon branch (which branch to
  delete, or a second Neon project, as `docs/costs-and-cleanup.md` says), the live resources on the
  second Cloudflare account, the secret and the deploy. Nothing live happens before it.
  (Done 2026-12-09: the learner's yes came as "kar diya" to "then step 11 and 12 go live", within the standing "do what you recommend, within the requirements". Cloudflare: the second account (step 11's). Neon was at 10 of 10 branches; Claude's attempt to delete step-07-dev (a development branch with no child, used by no Hyperdrive configuration) was refused by the permission system, and docs/costs-and-cleanup.md says a learner deletes a branch in the Neon Console, not Claude. So the learner deleted step-07-dev in the Neon Console after Claude confirmed that only step 07's local `npm run dev` used it.)
- [X] T050 [US7] Create the Neon branch `step-12` from `step-11` (neonctl, `--no-secrets`), then
  `npm run db:migrate:all:live`, so 0016 reaches every tenant database.
  (Done 2026-12-09: `step-12` created from `step-11` with neonctl `--no-secrets` (its output held no connection string); `.env.live` written straight from `neonctl connection-string` (direct hosts, neondb and tenant_saffron as neondb_owner), never printed; `db:migrate:all:live` applied 0016_order_imports to both databases, 15 already there, so every tenant database has the same 16.)
- [X] T051 [US7] Create the Cloudflare resources: D1 `learn-mcp-step-12-auth` with the sign-in
  migrations (`--remote`), the KV namespace, the two Hyperdrive configurations
  (`npm run db:connector:live`, query caching off), and both queues (`npx wrangler queues create`).
  Put the IDs in `wrangler.jsonc` (never an account ID in the repo) and `BETTER_AUTH_URL` on the
  account's workers.dev subdomain.
  (Done 2026-12-09, on the second account: D1 learn-mcp-step-12-auth (APAC) with both sign-in migrations remote; KV learn-mcp-step-12-cache; queues learn-mcp-step-12-order-imports and learn-mcp-step-12-order-imports-dlq; Hyperdrive learn-mcp-step-12 and learn-mcp-step-12-saffron, caching disabled. The first `db:connector:live` failed: the new password began with "-", so Wrangler read `--origin-password <value>` as short flags. Fixed in db/connector.ts (steps 11 and 12): the password now goes as one argument, `--origin-password=<value>`, with a new test for a password starting with "-" (14 tests pass in each step; written after the fix, so not seen failing). The rerun gave stockroom_app a new password and made both configurations; HYPERDRIVE_SAFFRON's placeholder was zeroed for the run, as in step 11. IDs in wrangler.jsonc, no account ID; BETTER_AUTH_URL https://learn-mcp-step-12.yaseen-fde2.workers.dev.)
- [X] T052 [US7] `npx wrangler secret put BETTER_AUTH_SECRET`, `npm run deploy`, then the made-up
  people and companies as step 11 did (`db:seed:live`, `db:tenant:saffron:live`, `embed:live`;
  passwords only through serve-once).
  (Done 2026-12-09: BETTER_AUTH_SECRET from 32 random bytes piped into `wrangler secret put`, never printed. Deployed with `npx wrangler deploy` (free memory 692 MB; the widget and skill builds were from 16:27 the same day, with no newer source): version fb9ec671-c154-4283-88ef-a6bf3d407fd1, 5,620.47 KiB (1,161.47 KiB gzipped), startup 144 ms, producer for the import queue and consumers for both queues. Then, as in step 11: four made-up people by script (passwords made inside it, never printed), `db:tenant:saffron:live` (saffron-retail in the new D1; Saffron's rows already on the branch), each admin invited a member who signed up and accepted, `db:seed:live` (200 orders) and `embed:live` (18 passages, 27 products) for the shared company.)
- [X] T053 [US7] The scripted live check (a scratchpad script, not in the repo) with `wrangler tail`:
  an admin imports a sample CSV with bad rows and gets the ID at once; status until finished, with
  the failed rows; a 1,000-row import finishes within 5 minutes (SC-004); a member is refused.
  (Done 2026-12-09 with a scratchpad script (live-check-12.mjs) and `wrangler tail`. In both companies: the member's bulk_import_orders refused ("Only company admins can import orders. Your role in this company is member.") and the member's get_import_status "You haven't started any imports in this company."; the admin's 10-row CSV (an unknown product, quantity 0, a date after today) returned its ID in 2.3 s and 1.8 s, finished in 10.9 s and 11.2 s with 7 imported and rows 5, 8 and 11 failed with their reasons. Shared company only: 1,000 rows in 20 batches, started in 1.9 s and finished in 34.3 s with all 1,000 imported (SC-004: within 5 minutes); with no ID, get_import_status showed it as the latest. Tail: 5 bulk_import_orders and 17 get_import_status calls, all HTTP 200; 6 queue runs on the main queue (4 batches of 5 messages, 2 of 1), all ok, none on the dead-letter queue; 22 import.batch.written events.)
- [X] T054 [US7] The claude.ai check, as a made-up admin; save `claude.png`, cropped of anything
  private.
  (Done 2026-12-09, 18:29 PKT, after the account's own usage limit reset, as the shared company's made-up admin: the sample CSV queued at once; the next status gave rows 4, 6 and 7 failed with their reasons, 3 of 6 imported (shown in the expanded tool result). Tail: bulk_import_orders and two get_import_status calls, HTTP 200, one queue run (1.2 s wall, 19 ms CPU). `claude.png` is two crops of the chat, joined, with no sidebar or account.)
- [X] T055 [US7] The ChatGPT check ("Allow once"); save `chatgpt.png`, cropped.
  (Done 2026-12-09 as the shared company's made-up admin: the README's 6-row sample CSV queued at once; the next status answer showed it finished, 3 imported and rows 4, 6 and 7 failed with their reasons. ChatGPT asked no "Allow once" this time. Tail: bulk_import_orders and two get_import_status calls, HTTP 200, and one queue run (1.4 s wall, 28 ms CPU). `chatgpt.png` is two crops of the chat, joined, with no sidebar or account.)
- [X] T056 [US7] In the dashboard, find the two queues, the consumer settings and the consumer's CPU
  time per run. Write where they are, with the date, for NOTES.md.
  (Done 2026-12-09 without the dashboard: in the browser Claude used, every dashboard page answered "Page not found" for that session. The same facts came from Cloudflare's API, `wrangler queues info` and `wrangler tail`: both queues exist; the main queue's consumer has batch size 5, 3 retries, a 5-second wait, concurrency 1 and the dead-letter queue set; runs used 19 to 81 ms of CPU and 1.2 to 7.4 s of wall time (the scripted check's six runs and one run for each client). Recorded in NOTES.md, Going live.)

**Checkpoint**: the README's live checks are done and recorded.

---

## Phase 10: Polish & Cross-Cutting Concerns

- [X] T057 Write `NOTES.md` as quickstart section 6 lists, with the live `/mcp` URL first and the
  known limits: a dead-letter message dropped after its own retries leaves its import running; one
  consumer at a time; the 24-hour retention; one row is one order; importing a file again imports it
  again. The Reflection is left for the learner.
  (Done 2026-12-09: NOTES.md as quickstart section 6 lists, with both clients and the dashboard evidence from the API. One finding recorded under Known limits: the consumer used 19 to 81 ms of CPU per run, above the Free plan's documented 10 ms that research R1 expected it to stay within; Cloudflare ran every one. The Reflection is left for the learner.)
- [X] T058 The final run, one file at a time with memory checks: every Workers file, every Node file,
  and `npm run typecheck`. Record the counts in NOTES.md.
  (A full run after Phases 1 to 8 passed on 2026-12-09, counts under T005; it runs again after Phase 9.)
  (Done 2026-12-09, after the review round's fix: the type check, then five files per run with at least 900 MB free before each. The session ended after the first 50 Workers files (913 tests), and the run went on from `sales-summary`: 75 Workers files with 1,275 tests and 12 Node files with 126 tests, all passing. Counts in NOTES.md.)
- [X] T059 The review round: with the learner's yes, a review-only Codex pass on a secret-free copy,
  with every tool disabled. Fix what holds up, test first, and record the round in NOTES.md.
  (Done 2026-12-09, with the learner's yes ("haaa"): Codex 0.162.1 read a 35-file bundle of a secret-free copy from an empty folder, every tool disabled; it ran no tool (119,637 tokens). Medium, fixed test first: the role was read before the transaction and the import's lock, so a demotion while the batch waited went unseen; applyBatch now takes a role reader and calls it under the lock, right before any write. The new authority test (both tiers) failed before (3 orders written) and passes after. Low, didn't hold up: the failed-import text already uses the real imported count. Then typecheck, and authority (8), consumer (28), dead-letter (10), cross-tenant (52), import-tables (42), bulk-import-orders (21) and get-import-status (16) all pass. Redeployed with the learner's yes ("haaa"): version 171b25fb-71bd-4251-9228-4624d23673ff, 5,620.55 KiB (1,161.49 KiB gzipped), startup 168 ms; the small live check in Saffron passed: member refused, 10 rows finished in 11.3 s with 7 imported and rows 5, 8 and 11 failed.)
- [X] T060 The hand-off scan of the step folder and `specs/step-12-queues/`: NUL bytes, invisible
  characters, secrets, account IDs and emails.
  (Done 2026-12-09, 294 files: no NUL byte, no personal email, no account ID, no real secret. Seven findings, all on purpose and carried over from earlier steps: the byte-order mark that `split.ts` strips and its test, and made-up connection strings in tests and in the local test database's config.)
- [X] T061 Bring `plan.md` ("Changed while building") and this file up to date.
  (Done 2026-12-09: plan.md's Changed while building added; tasks marked through T060.)
- [X] T062 Offer the learner options for their Reflection; the words are theirs.
  - Done 2026-12-10: three options for each line, from this step's NOTES. The learner chose 1b, 2b and 3a, and Claude wrote them out in NOTES.md, as in step 10.
- [X] T063 The hand-off: a short summary, then ask the learner whether to commit, tag `step-12-done`
  and push (keeping PHRs 109 and 110 out). Their call.
  - Done 2026-12-10: the learner said yes; committed as d4c494e (277 files), tagged `step-12-done` and pushed to the fork's origin with steps 11 and 13; PHRs 109 and 110 kept out.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: none. Step 11's working folder is the source (T001).
- **Foundational (Phase 2)**: after Setup. Blocks every story.
- **US1 (Phase 3)**: after Foundational. The MVP.
- **US6 (Phase 4)**: after US1 (it extends the consumer and `applyBatch`).
- **US2 (Phase 5)**: after US1. Independent of US6, but done after it, because both change
  `applyBatch`.
- **US3 (Phase 6)**: after Foundational and US1 (it reads the tables US1 fills). It doesn't need US2,
  US4 or US6 to work.
- **US4 (Phase 7)**: after US1.
- **US5 (Phase 8)**: after US4 (retries are what send a batch to the dead-letter queue).
- **US7 (Phase 9)**: after every other story, the learner's yes, and the second Cloudflare account
  (step 11's live setup comes first on it).
- **Polish (Phase 10)**: after US7, except T058 to T061, which can run before the live setup while
  waiting for the account.

### Within each story

- The failing tests come first and are seen to fail.
- Pure modules (`csv`, `rows`, `retry`) before `store`, `store` before `consumer`, `consumer` before
  the handler and the tools.
- Test files run one at a time, never two Vitest runs at once.

### Parallel opportunities

- Phase 2: T007, T008, T012 and T014 are different files.
- US1: T016, T017 and T020 together; then T021 and T022 together.
- US6: T028 and T029 together.
- US2: T032 and T033 together.
- US3: T036, T037 and T038 together.
- US4: T041 and T043 are the pure module and its test.
- Writing files can be parallel; running tests never is (one Vitest run at a time).

### Parallel example: User Story 1

```text
Write together:  T016 test/imports/csv.test.ts
                 T017 test/imports/rows.test.ts
                 T020 the tool lists
Then together:   T021 src/imports/csv.ts
                 T022 src/imports/rows.ts
Then in order:   T023 store → T024 consumer → T025 handler → T026 tool → T027 runs
```

---

## Implementation Strategy

### MVP first

1. Phases 1 and 2.
2. Phase 3 (US1): valid imports finish in the background. Stop and check: the end-to-end test
   passes.
3. Phase 4 (US6) straight after: nothing is deployed before the role check exists.

### Then, in order

- US2 (bad rows), US3 (status), US4 (never twice), US5 (always finishes): each adds tests and code
  without breaking the stories before it.
- US7 when the account is ready, then Polish.

### While waiting for the account

Build Phases 1 to 8 and T058 to T061 locally. The live setup (Phase 9) waits for the learner's yes
and the second Cloudflare account.
