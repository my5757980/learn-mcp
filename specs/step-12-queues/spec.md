# Feature Specification: Step 12 Background Work with Queues: Bulk Order Imports

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-09
**Status**: Draft
**Input**: User description: "Step 12 of the learn-mcp bootcamp (folder step-12-queues, feature name step-12-queues): Background Work with Queues. Copy step 11 (step-11-durable-objects) into step-12-queues following "Copying a step" in AGENTS.md, so it deploys as learn-mcp-step-12 with its own resources (D1 learn-mcp-step-12-auth, KV cache, Neon branch step-12 from step-11, two Hyperdrive configs, queues learn-mcp-step-12-order-imports and learn-mcp-step-12-order-imports-dlq). Stockroom's ask: new customers arrive with years of orders in a CSV file; imports must run in the background, retry what fails and report bad rows while the chat keeps answering. Build: a bulk_import_orders tool that takes CSV text, checks the header and size limits, records a new import in an imports table in Neon for the signed-in user's company, splits rows into batches of 50 and sends them to the queue, each message wrapped in the step 7 tenant envelope (orgId, userId, requestId), then returns the import ID at once. The same Worker consumes the queue in batches: validates rows, reads company and user from the envelope, checks the import belongs to that company, re-checks in the database that the user is still a member with a role that may import orders (stop and mark refused with a reason if not), inserts valid orders through the step 7 tenant router (row-level security), records failed rows with reasons, and uses import ID plus row number so a retried message never duplicates an order; it decides which errors retry and which do not. A dead-letter queue consumer marks its messages' rows failed so an import always finishes. A get_import_status tool returns rows done, rows failed with reasons (summarized when many) and whether the import finished, for the caller's own imports only. Checklist: tenant isolation (envelope on every message, consumer re-checks, no import writes into another company), authority at run time (a test removes the user mid-import and the remaining batches are refused), works in claude.ai and ChatGPT with claude.png and chatgpt.png showing an import started and its status with failed rows, NOTES.md with the live /mcp URL, how bulk_import_orders would change with MCP File Uploads (pre-signed upload to R2 under an org:<orgId>: key), Reflection last, tag step-12-done. Constraints: TypeScript strict, Zod 4 schemas, createMcpHandler stateless, MCP SDK v2, Vitest with @cloudflare/vitest-plugin, cross-tenant suite kept passing, no data kept in Worker memory, the free plan. Learner workflow: Claude never commits or pushes without the learner's yes; secrets only in git-ignored files."
**Source**: `step-12-queues/README.md`. Read: Stockroom's ask, Learn first, Why this step matters,
the technology section, What you will learn, What you will build (with its note on file uploads),
Key concepts, Outline, the seven prompts, Testing targets and the Submission checklist. Not read:
the Practice questions.
**Decisions taken before writing**: none were asked; the learner leaves choices within the
requirements to Claude. Where the README leaves a choice, the spec takes a reasonable default and
lists it under Assumptions, so the plan can change it.

## User Scenarios & Testing *(mandatory)*

Stockroom's new customers arrive with years of orders in a spreadsheet. Typing them in one by one, or
pasting thousands of rows into one tool call that runs out of time halfway, isn't an option. So in
this step an admin hands the server a CSV of orders, the server answers at once with an import ID,
and the rows are written in the background, a few dozen at a time, while the chat goes on. Rows that
can't be imported are reported with their row number and the reason, and a piece of work that fails
for a passing reason, such as a database that didn't answer, is tried again before it is given up.

The people are the same as in step 11:

- An **admin** of a company, who may import orders, working in Claude or ChatGPT through a connection
  bound to one company.
- A **member**, who may record single orders but not import them.
- The **learner**, Stockroom's FDE, who builds, tests and deploys the step.

Two companies have data: a shared-tier company and Saffron Retail Group, the dedicated-tier company
with its own database. Imports work the same way in both.

### User Story 1 - An admin starts an import and the chat keeps going (Priority: P1)

An admin pastes a CSV of past orders and asks the assistant to import it. Within seconds the
assistant answers with an import ID and how many rows were accepted for processing; the orders
are written in the background.

**Why this priority**: this is Stockroom's ask, and the reason the step adds a queue.

**Independent Test**: as an admin, import a 120-row CSV. The answer arrives at once with an import
ID and "120 rows queued in 3 batches"; shortly after, 120 new orders exist in the company, each
with its customer, date, product and quantity from its row.

**Acceptance Scenarios**:

1. **Given** an admin and a CSV whose header names the four columns, **When** they import it, **Then**
   the answer gives a new import ID, the number of rows and batches queued, and says how to check
   progress, without waiting for any order to be written.
2. **Given** an import was started, **When** the background work runs, **Then** each valid row becomes
   one order of one product in the admin's company, recorded as made by that admin, at the company's
   catalog price, exactly as `create_order` would record it.
3. **Given** a CSV whose header is wrong, that has no rows, or that is over the size limits, **When**
   it is imported, **Then** nothing is queued and no import is recorded, and the answer says what to
   fix (the expected header, or the limits and "split the file").
4. **Given** a member (not an admin), **When** they try to import, **Then** they are refused with a
   message that only an admin can import orders, and nothing is recorded.

---

### User Story 2 - Bad rows are reported, good rows still go in (Priority: P1)

Some rows in a real file are wrong: a date in the future, a customer or product the company doesn't
have, a quantity of zero. Those rows are reported with their row number and reason, and every other
row is imported.

**Why this priority**: an import that stops at the first bad row, or hides which rows failed, is
useless to a client.

**Independent Test**: import a CSV of 10 rows of which 3 are bad in different ways. Status shows 7
rows done and 3 failed, each failure with its row number (as a spreadsheet numbers it) and a reason
that says what to fix.

**Acceptance Scenarios**:

1. **Given** an import with bad rows, **When** it finishes, **Then** every row is counted exactly once,
   as done or failed, and done + failed = the rows queued.
2. **Given** a failed row, **When** status is checked, **Then** it shows the row's number in the file and
   a reason naming the problem: the column and value, and what is allowed.
3. **Given** more than 10 failed rows, **When** status is checked, **Then** it lists the first 10 and
   counts the failures by reason, so the answer stays small.

---

### User Story 3 - The admin checks on an import (Priority: P1)

The admin asks how the import is going. The assistant shows rows done, rows failed with reasons, and
whether it has finished.

**Why this priority**: without status the admin can't know when the data is ready or what to fix.

**Independent Test**: start an import, check status while it runs and after: the counts only grow,
and the last check says it has finished, with the same totals each time after that.

**Acceptance Scenarios**:

1. **Given** an import of the caller's, **When** they ask for its status by ID, **Then** they see its
   state (queued, running, finished or stopped), rows queued, done and failed, the failures as in
   User Story 2, and when it started and finished.
2. **Given** no import ID, **When** they ask for status, **Then** they see their latest import.
3. **Given** an import ID of another person's import, or of another company's, or one that doesn't
   exist, **When** they ask, **Then** the answer is the same "no import with that ID" in every case.

---

### User Story 4 - A retried batch never doubles an order (Priority: P1)

Background work can be delivered more than once, and work that fails for a passing reason is tried
again. Neither may ever create an order twice.

**Why this priority**: a duplicated order corrupts the client's sales figures, and it is the classic
failure of at-least-once delivery.

**Independent Test**: deliver the same batch three times, and a batch that fails part way, then
succeeds when tried again. Each row has exactly one order, and the counts are the same as for one
clean delivery.

**Acceptance Scenarios**:

1. **Given** a batch already written, **When** it is delivered again, **Then** no order is added and the
   counts don't change.
2. **Given** a batch whose database work failed for a passing reason (the database didn't answer or
   timed out), **When** it is tried again and succeeds, **Then** every row has exactly one order.
3. **Given** a batch with a problem that trying again can't fix (a bad row, an unknown customer),
   **When** it is processed, **Then** it is not tried again: the row is recorded as failed.

---

### User Story 5 - An import always finishes (Priority: P2)

If a batch keeps failing, it is set aside after a few tries instead of being lost or retried forever,
and its rows are marked failed with the reason, so the import still reaches "finished".

**Why this priority**: an import stuck at "running" forever leaves the admin unable to tell whether to
wait or start again.

**Independent Test**: make the database refuse one batch on every try. After the tries run out, its
rows are failed with "couldn't be imported after N tries", and the import is finished.

**Acceptance Scenarios**:

1. **Given** a batch that fails on every try, **When** its tries run out, **Then** it is set aside, its
   rows not yet recorded are marked failed with that reason, and the import finishes if nothing else is
   pending.
2. **Given** some rows of that batch were recorded before the failures, **When** it is set aside,
   **Then** those rows keep their outcome; only the unrecorded rows are marked failed.

---

### User Story 6 - Background work stays inside its company and its rights (Priority: P1)

Every piece of background work carries the company, the person and the request that started it, and
re-checks them before it writes. An import can never write into another company, and an admin who is
removed or demoted mid-import stops it.

**Why this priority**: a cross-tenant leak fails a step outright (the bootcamp's rubric), and AGENTS.md
requires work running later to re-check the person's current rights before each consequential action.

**Independent Test**: start an import in a company, remove the admin from the company after the first
batch, then let the rest run: the remaining batches write nothing, the import is "stopped" with the
reason, and those rows are failed with it. Repeat with a demotion to member. And a batch that names
one company with another company's import writes nothing anywhere.

**Acceptance Scenarios**:

1. **Given** a batch, **When** it is processed, **Then** the company and person come only from the batch's
   envelope, and the import must belong to that company and have been started by that person, or
   nothing is written.
2. **Given** the admin who started an import has been removed from the company, **When** a remaining
   batch runs, **Then** it writes no order, the import is stopped with the reason ("the person who
   started it is no longer a member"), and its rows are failed with that reason.
3. **Given** that admin was demoted to member, **When** a remaining batch runs, **Then** the same, with the
   reason "no longer an admin".
4. **Given** an import was stopped, **When** any later batch of it runs, **Then** it writes nothing, even if
   the person has been given their rights back.
5. **Given** two companies (one in each tier) and the same person ID in both, **When** each imports,
   **Then** each company's orders and import records are only its own.

---

### User Story 7 - Live in Claude and ChatGPT (Priority: P3)

The learner deploys step 12 as its own server and checks it in claude.ai and in ChatGPT.

**Why this priority**: it proves the work outside the tests, after everything else is built.

**Independent Test**: in each client, as a made-up admin, paste the sample CSV (with a few bad rows on
purpose), import it, and ask for its status until it finishes.

**Acceptance Scenarios**:

1. **Given** the live server, **When** an admin imports the sample CSV in Claude, **Then** the import ID
   comes back at once and status later shows rows done and the bad rows with reasons.
2. **Given** the same in ChatGPT, **Then** the same.
3. **Given** the dashboard, **When** the learner looks for the queue and the dead-letter queue, **Then**
   NOTES.md says where they are, with the date.

---

### Edge Cases

- A CSV with only a header, or nothing at all: refused, nothing recorded.
- The header in another order, or with extra spaces or capitals: accepted when it names exactly the
  four columns; any other header is refused with the expected one.
- Blank lines: skipped, not counted; row numbers still match the file.
- A value in double quotes: the quotes are removed. A row with the wrong number of values: failed
  with that reason.
- The same row twice in one file: two orders, because they are two rows. Importing the same file
  again is a new import and imports it again; the tool's description says so.
- A date after today (UTC), a date that isn't real (2026-02-30), a quantity of 0, 1,001 or 2.5, a
  customer number that isn't a whole number: failed rows with reasons.
- A customer or product the company doesn't have, including one that only another company has:
  failed rows, with the same reason as one that exists nowhere.
- Two batches of one import processed at the same moment: no order lost or doubled, and the import
  is marked finished exactly once, when the last row is counted.
- Two imports by one person at once: separate imports, separate counts.
- The queue can't be reached when the import is started: the import is marked failed, and the answer
  says to check its status before trying again (FR-009).
- The company's database can't be reached during a batch: the batch is tried again later; after the
  last try, User Story 5.
- The sign-in database can't be reached for the rights check: the batch is tried again; it is never
  written without the check.
- A message that isn't a valid batch (missing envelope, unknown import, wrong shape): nothing is
  written, a log line records it, and it isn't tried again.
- The import's starter left and was added back before a batch ran, without the import being stopped
  yet: the check reads the current rights, so the batch runs; once stopped, an import stays stopped.
- The change limit from step 11: starting an import is one change. The rows written in the background
  aren't counted against the person's limit.

## Requirements *(mandatory)*

### Functional Requirements

**Setting up the step**

- **FR-001**: Step 12 MUST start as a copy of step 11's code in `step-12-queues/`, following AGENTS.md
  "Copying a step": its own server (`learn-mcp-step-12`), sign-in database, cache, Neon branch
  `step-12` made from `step-11`, database connections for the shared database and Saffron's, its own
  Durable Object namespace, and its own two queues (`learn-mcp-step-12-order-imports` and
  `learn-mcp-step-12-order-imports-dlq`). Earlier steps keep their own resources and keep working.
- **FR-002**: Before anything new is added, the copy's type checks and every step 11 test MUST pass.
- **FR-003**: No secret or connection string may be committed; the example files hold placeholders.

**Starting an import**

- **FR-004**: A new tool, `bulk_import_orders`, MUST take CSV text whose first line names the columns
  `order_date`, `customer_id`, `product_code` and `quantity` (in any order, ignoring case and
  surrounding spaces), with at least 1 and at most 1,000 data rows and at most 100,000 characters, and whose batches fit
  what the queue accepts in one send. Each row is one order of one product.
- **FR-005**: It MUST refuse, before recording or queuing anything, a CSV with a wrong header, no rows,
  or over a limit, and say what to fix.
- **FR-006**: Only an admin of the caller's company MAY import. A member MUST be refused with a clear
  message, as with the other admin tools.
- **FR-007**: On success it MUST record a new import for the caller's company and the caller (its
  ID, who started it, when, the rows queued), split the rows into batches of 50, queue them, and
  answer at once with the import ID, the rows and batches queued, and how to check progress.
- **FR-008**: Every queued batch MUST carry the step 7 tenant envelope of the request that started it
  (company, person and request), the import ID and its rows with their row numbers in the file.
  It MUST carry no role, no token and nothing from another company.
- **FR-009**: If the batches can't be queued, the import MUST be marked failed, and from then on none
  of its batches may write anything. The answer MUST be a recoverable error that names the import and
  asks the person to check its status before trying again, since a send that failed part way may
  have queued some batches that ran before the import was marked failed.
- **FR-010**: Starting an import MUST count as one change against the step 11 limit, checked first.

**Processing in the background**

- **FR-011**: The server that serves `/mcp` MUST also process the queued batches, in groups, in the
  background, keeping nothing in memory between them.
- **FR-012**: Before writing, each batch MUST take the company and person only from its envelope,
  confirm that the import exists in that company and was started by that person, and re-check, in the
  sign-in database, that the person is still a member of that company and still an admin. If any check
  fails, the batch writes no order.
- **FR-013**: When the person is no longer a member, or no longer an admin, the import MUST be marked
  stopped with that reason, and the batch's rows failed with it. A stopped import MUST stay stopped:
  every later batch writes nothing and fails its rows with the import's reason.
- **FR-014**: Each row MUST be checked against `create_order`'s rules (a real date not after today in
  UTC, a customer and a product of the company, a whole quantity from 1 to 1,000). A valid row MUST
  become one order recorded as `create_order` records one: the company's next order number, the
  starter as its creator, the catalog price, under row-level security through the step 7 tenant
  router. An invalid row MUST be recorded as failed with a reason.
- **FR-015**: Each row MUST be recorded at most once per import, keyed by the import ID and the row
  number, so that a batch delivered or tried again never adds an order or changes a count.
- **FR-016**: A batch MUST be tried again only for a problem that may pass (the company's database or
  the sign-in database didn't answer, a timeout), and never for a problem in the data or the rights.
  A batch that isn't valid MUST be logged and dropped without a write.
- **FR-017**: A batch that keeps failing MUST be set aside after its last try. The set-aside batches
  MUST be processed too: their rows not yet recorded are marked failed with "couldn't be imported
  after N tries", so the import can finish.
- **FR-018**: An import MUST be marked finished exactly once, when every queued row is recorded as done
  or failed, with the time it finished.

**Checking an import**

- **FR-019**: A new read-only tool, `get_import_status`, MUST show one of the caller's own imports in
  the caller's company: by ID, or the latest when no ID is given. It gives the state (queued:
  no row recorded yet; running: some rows recorded; finished: every row recorded; stopped: refused
  part way, FR-013; failed: couldn't be queued, FR-009), the rows queued, done and failed, the first 10 failed rows
  (row number and reason), counts of failures by reason when there are more, the reason an import was
  stopped, and when it started and finished.
- **FR-020**: Another person's import, another company's, and an ID that doesn't exist MUST all get
  the same answer, which reveals nothing.

**What stays the same**

- **FR-021**: Every step 11 tool, skill, screen and the draft store MUST keep its inputs, outputs and
  answers.
- **FR-022**: The new tools' hints MUST match what they do: `get_import_status` only reads;
  `bulk_import_orders` adds orders every time it succeeds and is not idempotent; neither reaches
  outside the server.

**Proof**

- **FR-023**: Automated tests MUST show, for both tiers:
  - an import of valid and invalid rows ends with the right orders and the right failures, counted
    once each;
  - a batch delivered three times, and a batch tried again after a passing failure, add no duplicate;
  - a batch that fails on every try is set aside and its rows failed, and the import finishes;
  - removing the starter mid-import, and demoting them, stops the import, and the remaining batches
    write nothing (authority at run time);
  - a batch that names one company with another company's import writes nothing anywhere;
  - status shows only the caller's own imports;
  - the cross-tenant suite still passes, with new attempts for imports.
- **FR-024**: The step MUST have its own CI workflow, as step 11 does.

**Live**

- **FR-025**: The step MUST be deployed as its own server and checked in claude.ai and in ChatGPT with a
  sample CSV that has a few bad rows on purpose: an import started, and its status with failed rows.
  `claude.png` and `chatgpt.png` show both, cropped of anything private.
- **FR-026**: NOTES.md MUST start with the live `/mcp` URL and cover: the queue, its settings and the
  dead-letter queue; which errors are tried again and which aren't; how the consumer stays
  idempotent; queue or Workflow, and when each fits; where the queues are in the dashboard, with the
  date; how `bulk_import_orders` would change once clients support MCP File Uploads (a pre-signed
  upload to R2 under an `org:<orgId>:` key, so the file never passes through the model); the live
  checks; the known limits; the submission checklist; and the learner's Reflection last.

### Key Entities

- **Import**: one CSV handed in by one admin in one company: its ID, the company, who started it,
  when it started and finished, the rows queued, its state, and why it was stopped or failed.
- **Import row**: the outcome of one row of one import: its row number in the file, done (with the
  order it became) or failed (with a reason). One per row per import, at most.
- **Batch**: up to 50 rows of one import, with the tenant envelope and the import ID, queued for
  the background work. Never stored by the server.
- **Order**: as in step 11. An imported order is an ordinary order of one product.

## Success Criteria *(mandatory)*

**Done when**: step 12 is live as its own server, an admin imports a CSV in Claude and in ChatGPT and
sees its status with failed rows, and every test, including the cross-tenant suite, passes.

### Measurable Outcomes

- **SC-001**: Starting an import of 1,000 rows answers in under 5 seconds, before any order is written.
- **SC-002**: Every row of an import is accounted for once: done + failed = rows queued, in 100% of the
  tested imports.
- **SC-003**: Delivering a batch again, any number of times, adds 0 orders.
- **SC-004**: An import of 1,000 valid rows is finished within 5 minutes of being started, on the free
  plan.
- **SC-005**: After the starter is removed or demoted, 0 orders are written by that import.
- **SC-006**: 0 orders or import records cross between companies in the cross-tenant suite.
- **SC-007**: A batch that fails on every try leaves its import finished, not running, after its tries
  run out.
- **SC-008**: A status answer lists at most 10 failed rows, whatever the number of failures.
- **SC-009**: Both clients show an import started and its status with failed rows, in the screenshots.

## Assumptions

- **One row, one order.** Each row becomes one order of one product. An order with several products
  is several rows, which become several orders. Grouping rows into one order (by an order reference)
  is left out: it would need batches that never split an order.
- **Prices**: an imported order takes today's catalog price, as `create_order` does. The CSV has no
  price column.
- **Who may import**: admins only. A bulk import is heavier than one order, and AGENTS.md's demotion test
  needs a role to lose.
- **Status scope**: as the README says, a person sees only the imports they started.
- **Limits**: 1,000 rows and 100,000 characters per import, because the CSV passes through the model's
  context in this step, and batches that fit the queue's limit for one send (only a file of very long
  values or non-Latin text can reach it). A bigger file is split by the admin, or waits for File
  Uploads.
- **Row numbers** are the file's line numbers, as a spreadsheet numbers them: the header is row 1.
- **Tries**: a batch is tried four times in all (the first try and the queue's default of three
  retries) before it is set aside; the plan sets the delays.
- **The free plan**: Cloudflare Queues is assumed to be on the Workers Free plan with limits that fit
  this step's tests and checks; the plan verifies the limits from the docs, with the date.
- **The accounts**: step 12 is deployed on the same second free Cloudflare account as step 11, which
  has room for the configurations of steps 11 to 15. Neon needs room for one more branch, which the
  live setup makes as the costs guide says.
- **Where data lives**: imports and their rows are business records, in Neon, under row-level security,
  in both tiers. The queue holds batches only until they are processed.

## Dependencies

- Step 11's code and tests (the starting point), and its Neon branch `step-11`.
- The second free Cloudflare account and its workers.dev subdomain, for the live setup.
- Cloudflare Queues on that account; Neon; the claude.ai and ChatGPT accounts used in earlier steps.

## Out of Scope

- Uploading a file instead of pasting text (MCP File Uploads): NOTES.md describes it only.
- Importing anything but orders (customers, products), and updating or deleting existing orders.
- Undoing an import.
- Ordered, multi-step jobs with waits: step 13 (Workflows).
- Notifications when an import finishes: the admin asks for status.
