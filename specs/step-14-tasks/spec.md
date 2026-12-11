# Feature Specification: Step 14 Long-Running Work with Tasks: Sales Reports as MCP Tasks

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-10
**Status**: Draft
**Input**: User description: "Step 14 of the learn-mcp bootcamp: Long-Running Work with Tasks (step-14-tasks/, feature dir specs/step-14-tasks/). Copy step 13 into step-14-tasks/ per AGENTS.md "Copying a step" (Worker learn-mcp-step-14, its own D1, KV, Hyperdrive configs, queues and Workflow renamed to step 14, Neon branch step-14 from step-13). Expose the step 13 sales-report Workflow through the MCP Tasks extension (io.modelcontextprotocol/tasks, Beta): a task-based generate_sales_report tool starts a Workflow instance for the signed-in user (carrying the tenant envelope) and returns a task handle right away (the Workflow instance ID, checked against the caller's company); tasks/get reads the task's status and progress (working, input_required, completed, failed or cancelled, mapped from the Workflow instance and the run's saved state) and, once the report is saved, returns it as the task's result; cancelling the task terminates the Workflow run. A report covers a period of whole months; when the period covers more than 12 months, the task moves to input_required with an elicitation form that states the size (months and orders) and asks the user to confirm; the Workflow waits for the answer with step.waitForEvent and continues or cancels when the client answers with tasks/update. The answer is accepted only from the same company and user who started the task, and only if that user is still a member of the company when it arrives; a task whose user was removed while it waited is cancelled with a clear reason. Every tasks/get, tasks/update and cancel checks the task belongs to the caller's company, so another company's task ID reads as not found. Publishing still needs an admin's approval, as in step 13. start_sales_report, get_report_status and approve_report stay as the fallback for clients without Tasks support, on the same runs. A TaskStatus MCP Apps widget shows progress and then the finished report. Tests: cross-tenant (tasks/get, tasks/update and cancel refuse another company's task IDs), cancelling a task terminates its Workflow run, removing the user while the task waits in input_required cancels it instead of continuing, a confirmed long report completes and a declined one is cancelled. Live: deploy as learn-mcp-step-14, record the Tasks extension's client support (claude.ai, ChatGPT) from the client support matrix in NOTES.md; claude.png and chatgpt.png showing a report task running and finishing (or the fallback tools plus a support note where a client lacks Tasks); NOTES.md with the live URL first, Reflection last (the learner's own words)."
**Source**: `step-14-tasks/README.md`. Read: the summary, Stockroom's ask, the support note, Learn
first, Why this step matters, the technology section, What you will learn, What you will build, Key
concepts, Outline, Prerequisites, the six prompts, Testing targets, the Submission checklist and
References. Not read: the Practice questions.
**Decisions taken before writing**: none were asked; the learner leaves choices within the
requirements to Claude. Where the README leaves a choice, the spec takes a reasonable default and
lists it under Assumptions, so the plan can change it.

## User Scenarios & Testing *(mandatory)*

In step 13 a sales report became a durable job, and the model followed it with Stockroom's own tools:
`start_sales_report` gave a run ID, and `get_report_status` was called again and again until the
report was ready. Every server that does this invents its own start and status tools. The MCP Tasks
extension is the standard way: a call returns a task handle at once, and any client that supports
Tasks follows the task, shows its progress and fetches the result, with no server-specific tools.

So in this step the same report job gets a standard face. A person asks for a sales report for a
period of months, and the client gets a task back within seconds. The client reads the task to see
progress, and once the report is saved, it gets the report as the task's result. A report covering
more than 12 months asks the person first, with a form that says how big it is. Cancelling the task
stops the job. Clients without Tasks keep using the step 13 tools on the same runs.

The people are the same as in step 13:

- An **admin** of a company, who may approve reports, working in Claude or ChatGPT through a
  connection bound to one company.
- A **member**, who may start a report, follow it and answer its question, but not approve one.
- The **learner**, Stockroom's FDE, who builds, tests and deploys the step.

Two companies have data: a shared-tier company and Saffron Retail Group, the dedicated-tier company
with its own database. Report tasks work the same way in both.

### User Story 1 - Someone asks for a report and the client gets a task at once (Priority: P1)

A member or an admin asks for a sales report for a period of months. Within seconds the client holds
a task handle for it, says the report is being built, and the conversation goes on.

**Why this priority**: this is Stockroom's ask: long jobs that appear as standard MCP tasks.

**Independent Test**: as a member, in a client that supports Tasks, ask for a report for a 12-month
period that has orders. A task handle comes back at once; reading the task shows it working, then
completed with the report.

**Acceptance Scenarios**:

1. **Given** a member or an admin in a client that supports Tasks, **When** they ask for a report for a
   period, **Then** the client gets a task handle at once, without waiting for any of the report's
   work, and the task is working.
2. **Given** no period, **When** they ask for a report, **Then** it covers the current year from January to
   the current month (UTC).
3. **Given** a period that starts before January 2000, ends after the current month, ends before it
   starts, or covers more than 24 months, **When** they ask, **Then** nothing is started and the answer
   says which periods are allowed.
4. **Given** a client that doesn't use Tasks, **When** it calls the task-based tool, **Then** nothing is
   started, the client gets no task, and the answer says the tool needs Tasks and points to
   `start_sales_report` and `get_report_status`.

---

### User Story 2 - The client follows the task until the report is ready (Priority: P1)

The client reads the task to see how it is going: what the job is doing now and, while it reads
orders, how far it has got. Once the report is saved, the task is completed and its result is the
report.

**Why this priority**: following progress and fetching the result without custom tools is what Tasks
is for.

**Independent Test**: start a report task and read it while it works and after it completes: the
progress moves forward, and the result gives the period's totals, each month's totals and the top
products and customers, matching the company's orders.

**Acceptance Scenarios**:

1. **Given** a working task, **When** the client reads it, **Then** it sees "working" and a short progress
   message: the step the job is on and, while orders are read, the pages read of the total.
2. **Given** a task whose report is saved, **When** the client reads it, **Then** it is completed, and the
   result is the report's summary: the period's orders, units and revenue, the totals of each month,
   and the top 5 products and top 5 customers by revenue, with a note that an admin's approval
   publishes the report.
3. **Given** a task whose job failed, **When** the client reads it, **Then** it has ended with a clear
   error that says what to do next: a completed task whose result is that error, when the job
   recorded why it failed (the Tasks extension keeps "failed" for protocol errors), or a failed task,
   when the job stopped without recording why.
4. **Given** a completed task whose report is later published, refused or expired, **When** the client
   reads it, **Then** it is still completed with the same result; `get_report_status` shows how
   publishing went.

---

### User Story 3 - A long report asks first (Priority: P1)

A report for more than 12 months reads many more orders. Before it does that work, the task stops
and asks the person who started it to confirm, with a form that states the period, how many months
it covers and how many orders it will read.

**Why this priority**: the README's `input_required` step: the person stays in control of a large job.

**Independent Test**: start a task for an 18-month period. The task moves to "input required" with a
form stating 18 months and the number of orders. Confirm it: the task goes on and completes. Start
another and decline: the task ends as cancelled, and no report is saved.

**Acceptance Scenarios**:

1. **Given** a period of more than 12 months, **When** the task starts, **Then** it counts the period's
   orders and moves to input required, with a form that states the period, its months and its orders
   and asks the person to confirm or decline, before any order is read for the report.
2. **Given** a task waiting for its answer, **When** the person who started it confirms, **Then** the task
   goes back to working and completes with the report.
3. **Given** the same, **When** they decline, **Then** the task ends as cancelled with "the person who
   started it declined the report", and no report is saved.
4. **Given** a task waiting for its answer, **When** 24 hours pass with no answer, **Then** it ends as
   cancelled with "no answer in time", and no report is saved.
5. **Given** a period of 12 months or fewer, **When** the task starts, **Then** nothing is asked.
6. **Given** a client that follows tasks but can't show forms, **When** it asks for more than 12 months,
   **Then** nothing is started, and the answer says to choose 12 months or fewer.

---

### User Story 4 - Only the person who started the task answers, and only while still a member (Priority: P1)

The question belongs to the person who started the task. Nobody else may answer it, and the answer
counts only if that person is still in the company when it takes effect. If they were removed while
the task waited, the task is cancelled with a clear reason instead of going on.

**Why this priority**: AGENTS.md's authority at run time, and the README's checklist item "a test
removes the user while the task waits in input_required, and the task is cancelled instead of
continuing".

**Independent Test**: start a long task as a member, then answer it as another member of the same
company: refused. Then remove the member who started it while the task waits, and let the answer
arrive: the task ends as cancelled with "the person who started it is no longer a member", and no
report is built.

**Acceptance Scenarios**:

1. **Given** a task waiting for its answer, **When** another person of the same company answers it,
   **Then** they are refused with a message that only the person who started the report can answer,
   and the task keeps waiting.
2. **Given** the same, **When** someone in another company answers with its handle, **Then** the answer is
   the same as for a handle that doesn't exist, and the task isn't touched.
3. **Given** the person who started a waiting task was removed from the company, **When** an answer
   reaches the job, or the wait ends, **Then** the task ends as cancelled with "the person who started
   it is no longer a member", and no report is built.
4. **Given** a task that no longer waits (it went on, was cancelled, or ended), **When** an answer comes,
   **Then** nothing changes: the answer is only acknowledged, and reading the task shows how it stands.

---

### User Story 5 - Cancelling a task stops the job (Priority: P1)

The person who started a task, or an admin of the company, can cancel it while it is working or
waiting for its answer. Cancelling stops the job for good, and no report is saved.

**Why this priority**: the README's progress-and-cancellation step, and its test "cancelling a task
terminates its Workflow run".

**Independent Test**: start a task and cancel it while it works: the task is cancelled, its job is
stopped, and no report exists for it. Cancelling it again, or cancelling a completed task, changes
nothing.

**Acceptance Scenarios**:

1. **Given** a working or waiting task, **When** the person who started it or an admin cancels it, **Then**
   the task is cancelled with who cancelled it, the job is stopped, and no report is saved.
2. **Given** another member of the same company, **When** they try to cancel it, **Then** they are refused
   with a clear message, and the task goes on.
3. **Given** a completed, failed or cancelled task, **When** someone cancels it, **Then** nothing changes:
   the cancel is only acknowledged, and reading the task shows how it ended.
4. **Given** a cancel that arrives while the report is being saved, **When** both finish, **Then** either
   the report is saved and the task is completed (the cancel changes nothing), or the task is
   cancelled and no report is saved; never both.

---

### User Story 6 - Tasks stay inside their company (Priority: P1)

A task handle names one run in one company. Every read, answer and cancel checks that the task
belongs to the caller's company, so a guessed or copied handle from another company reveals nothing
and changes nothing.

**Why this priority**: a cross-tenant leak fails a step outright (the bootcamp's rubric), and the
README's checklist item "a task ID from another company is refused by `tasks/get` and by cancel".

**Independent Test**: start a task in each company (one in each tier). Read, answer and cancel each
with the other company's handle: every answer is the same as for an unknown handle, and neither task
changes. Each report counts only its own company's orders.

**Acceptance Scenarios**:

1. **Given** a handle from another company, **When** someone reads, answers or cancels it, **Then** the
   answer is the same as for a handle that doesn't exist or is malformed, and the task isn't touched.
2. **Given** a task's job, **When** any of its steps reads or writes, **Then** the company and person come
   only from what the task was started with, never from the client's input.

---

### User Story 7 - Clients without Tasks keep the step 13 tools (Priority: P2)

Not every client supports Tasks yet. The step 13 tools keep working, on the same runs, so a person in
such a client can still start a year report, check it and approve it.

**Why this priority**: the README keeps the step 13 tools as the fallback; it matters most in a client
that doesn't support the extension.

**Independent Test**: in a client without Tasks, start a year report with `start_sales_report`, check
it with `get_report_status` and approve it with `approve_report`: it is published as in step 13. Also
check a task-started run with `get_report_status`: it shows its period and state.

**Acceptance Scenarios**:

1. **Given** a client without Tasks, **When** a person uses `start_sales_report`, `get_report_status` and
   `approve_report`, **Then** they work as in step 13.
2. **Given** a run started as a task, **When** someone checks it with `get_report_status`, **Then** it shows
   the run's period and state, including "waiting for your answer" and "cancelled", with the reason.
3. **Given** a completed task's saved report, **When** an admin approves it with `approve_report`, **Then**
   it is published after the step 13 re-check, exactly as a report started with `start_sales_report`.

---

### User Story 8 - A screen shows the task's progress and then the report (Priority: P2)

In clients that show MCP Apps screens, a TaskStatus screen shows how far a report task has got and,
once it is done, the finished report.

**Why this priority**: the README's UI step; it makes the task visible without reading raw status text.

**Independent Test**: open the screen for a working task, then for the same task once completed: it
shows progress, then the report's totals, months, top products and top customers.

**Acceptance Scenarios**:

1. **Given** a working task, **When** the screen shows it, **Then** it shows the state and the progress.
2. **Given** a completed task, **When** the screen shows it, **Then** it shows the report's summary.
3. **Given** a cancelled or failed task, **When** the screen shows it, **Then** it shows the reason or the
   error.

---

### User Story 9 - Live in Claude and ChatGPT (Priority: P3)

The learner deploys step 14 as its own server, checks it in claude.ai and in ChatGPT, and records
which client supports Tasks.

**Why this priority**: it proves the work outside the tests, after everything else is built.

**Independent Test**: in each client, start a report. Where the client supports Tasks, follow the task
until it finishes; where it doesn't, use the fallback tools. NOTES.md records each client's support
with the date.

**Acceptance Scenarios**:

1. **Given** the live server and a client that supports Tasks, **When** a report task is started and
   followed, **Then** the handle comes back at once and the task later completes with the report.
2. **Given** a client without Tasks, **When** a person uses the fallback tools, **Then** they work, and
   NOTES.md records the support status from the client support matrix.

---

### Edge Cases

- A period with no orders: the report is built with zeros, and the summary says there were no orders.
- A period that crosses a year, such as July 2025 to June 2026: 12 months, no question, months in
  order.
- A period of more than 12 months with more orders than one report may read (100,000): the task fails
  before asking, with the step 13 message, so nobody confirms a report that can't be built.
- An answer sent twice, or after the task was cancelled: the first answer that reached the task counts;
  the rest change nothing and are only acknowledged.
- A client that follows tasks but can't show forms asks for more than 12 months: nothing is started,
  and the answer says to choose 12 months or fewer.
- An answer and a cancel at the same moment: one of them wins; the task never both goes on and ends
  as cancelled.
- The starter is demoted from admin to member while the task waits: still a member, so their answer
  counts.
- The starter is removed after the report is saved: the task stays completed; the step 13 re-check
  refuses publishing.
- The company's database doesn't answer when a task is read, answered or cancelled: a clear,
  recoverable error, and nothing changes.
- The server is redeployed while tasks work or wait: they carry on from their last finished step, and
  a waiting task still waits for its answer.
- A client reads a task very often: reading changes nothing and isn't counted as a change.
- The change limit from step 11: starting a report task is one change; reading, answering and
  cancelling aren't counted.
- A run started with `start_sales_report`: it can also be read as a task by its handle, and it never
  asks, since a calendar year is 12 months.

## Requirements *(mandatory)*

### Functional Requirements

**Setting up the step**

- **FR-001**: Step 14 MUST start as a copy of step 13's code in `step-14-tasks/`, following AGENTS.md
  "Copying a step": its own server (`learn-mcp-step-14`), sign-in database, cache, Neon branch
  `step-14` made from `step-13`, database connections for the shared database and Saffron's, its own
  Durable Object namespace, its own two queues and its own Workflow (named for step 14). Earlier steps
  keep their own resources and keep working.
- **FR-002**: Before anything new is added, the copy's type checks and every step 13 test MUST pass.
- **FR-003**: No secret or connection string may be committed; the example files hold placeholders.

**Starting a report task**

- **FR-004**: The server MUST support the MCP Tasks extension (`io.modelcontextprotocol/tasks`) for
  clients that use it. A new tool, `generate_sales_report`, MUST run as a task: it records a run for
  the caller's company and the caller, starts the durable job, and answers at once with a task
  handle, without waiting for any of the report's work.
- **FR-005**: `generate_sales_report` MUST take a period of whole months, from a start month to an end
  month, both included: starting from January 2000, ending no later than the current month (UTC), and
  at most 24 months long. With no period, it covers the current year from January to the current
  month. Any other period starts nothing, and the answer says which periods are allowed.
- **FR-006**: The task handle MUST name exactly one run in one company: the run's job instance ID,
  built from the caller's company and the run's ID. The run MUST carry the step 7 tenant envelope of
  the request that started it (company, person and request) and the period, and no role, no token and
  nothing from another company.
- **FR-007**: Starting a report task MUST count as one change against the step 11 limit, checked first.
  If the job can't be started, the run MUST be marked failed and the answer MUST be a recoverable
  error.
- **FR-008**: A client that doesn't declare Tasks on its call MUST NOT get a task, and nothing is
  started: the answer says the tool needs Tasks and points to `start_sales_report` and
  `get_report_status` (for a client of the 2026-07-28 protocol, as the extension's "missing required
  client capability" error).

**Reading a task**

- **FR-009**: Reading a task MUST give its status: working (the report is being built), input required
  (it waits for its starter's answer), completed (the report is saved; or the job recorded why it
  failed, and the result is that error with what to do next), failed (only when the job stopped
  without recording why, with what to do next) or cancelled (with the reason: who cancelled it,
  declined, no answer in time, or the starter is no longer a member). While working, it MUST give a short progress message: the step
  the job is on and, while orders are read, the pages read of the total.
- **FR-010**: The status MUST come from the run's saved state, with the job's own state checked for a
  job that stopped on its own (errored or terminated); such a task reads as failed with what to do
  next.
- **FR-011**: Once completed, the task's result MUST be the saved report's summary, the same as
  `get_report_status` gives (the period's orders, units and revenue, each month's totals, the top 5
  products and top 5 customers by revenue), with a note that an admin's approval publishes it. The
  result MUST stay the same after the run is published, refused or expired.
- **FR-012**: Reading a task MUST change nothing and MUST NOT count against the change limit.

**The question for long reports**

- **FR-013**: When the period covers more than 12 months, the job MUST count the period's orders
  first, then move the task to input required with an elicitation form that states the period, its
  months and its orders and asks the starter to confirm or decline, before it reads any order for the
  report. While it waits it uses no work. It waits up to 24 hours. A period of more than 12 months
  MUST start only for a client that can show forms; otherwise nothing is started, and the answer
  says to choose 12 months or fewer.
- **FR-014**: An answer MUST be accepted only from the person who started the task, in the same
  company, and only while the task waits for it. Another person of the same company MUST be refused
  with a clear message; an answer for a task that no longer waits MUST change nothing: it is only
  acknowledged, and reading the task shows how it stands.
- **FR-015**: A confirmation MUST let the job go on and build the report. A refusal MUST end the task
  as cancelled ("the person who started it declined the report"); no answer within 24 hours MUST end
  it as cancelled ("no answer in time"). Neither saves a report.
- **FR-016**: When an answer reaches the job, and when the wait ends without one, the job MUST re-check
  in the sign-in database that the starter is still a member of the company. If not, it MUST end the
  task as cancelled with "the person who started it is no longer a member", and build no report.

**Cancelling a task**

- **FR-017**: The person who started a task and any admin of the company MUST be able to cancel it while
  it is working or waiting for its answer. Cancelling MUST mark the run cancelled (with who cancelled
  it), stop the job for good, and leave no saved report. Any other member MUST be refused with a clear
  message.
- **FR-018**: A completed, failed or cancelled task MUST NOT change when it is cancelled; the cancel is
  only acknowledged, and reading the task shows how it ended. A report MUST never be saved for a cancelled task, and a task whose report is
  saved can no longer be cancelled.

**The company boundary**

- **FR-019**: Every way of reaching a task (reading it, answering it, cancelling it) MUST check,
  through the company's own data under its row-level security, that the task belongs to the caller's
  company. A handle from another company, a malformed handle and an unknown handle MUST get the same
  answer, which reveals nothing, and the run MUST NOT be touched. There is no list of tasks: a client
  reaches a task only by its handle.
- **FR-020**: Every step of a task's job MUST take the company and person only from what the task was
  started with, every query through the step 7 tenant router.

**The fallback and what stays**

- **FR-021**: `start_sales_report`, `get_report_status` and `approve_report` MUST keep working for clients
  without Tasks, on the same runs. `start_sales_report` still takes a calendar year. `get_report_status`
  MUST also show runs started as tasks, with their period and the new states (waiting for the
  starter's answer; cancelled, with the reason).
- **FR-022**: Publishing MUST still need an admin's approval and the step 13 re-check before publishing,
  for runs started either way.
- **FR-023**: Every other step 13 tool, skill and screen, the draft store and the imports MUST keep
  their inputs, outputs and answers.
- **FR-024**: The new tool's hints MUST match what it does: `generate_sales_report` starts a new run every
  time and is not idempotent, deletes nothing and reaches nothing outside the server.

**The screen**

- **FR-025**: A TaskStatus screen MUST show a report task's state and progress while it works and, once
  completed, the report's summary; for a cancelled or failed task, the reason or the error. It uses
  the same data as the status, follows the host's theme and stays small.

**Proof**

- **FR-026**: Automated tests MUST show, for both tiers:
  - a report task answers at once with its handle and completes with the right totals for its period;
  - a period of more than 12 months asks first, stating its months and orders; a confirmed one
    completes, and a declined or unanswered one is cancelled with no report;
  - an answer from another person of the same company is refused;
  - removing the starter while the task waits for its answer cancels it instead of going on, with the
    reason, and builds no report (authority at run time);
  - cancelling a task stops its job and leaves no report; cancelling a finished task changes nothing;
  - reading, answering and cancelling refuse another company's handles with the same answer as an
    unknown handle;
  - the fallback tools still work, including on runs started as tasks;
  - the cross-tenant suite still passes, with new attempts for tasks.
- **FR-027**: The step MUST have its own CI workflow, as step 13 does.

**Live**

- **FR-028**: The step MUST be deployed as its own server and checked in claude.ai and in ChatGPT. Where
  a client supports Tasks, a report task is started and followed until it finishes. Where it doesn't,
  the fallback tools are used, and NOTES.md records the support status from the client support
  matrix, with the date. `claude.png` and `chatgpt.png` show this, cropped of anything private.
- **FR-029**: NOTES.md MUST start with the live `/mcp` URL and cover: the task lifecycle and how each
  status comes from the run and its job; how a handle maps to one job run, and why any copy of the
  server can answer for it; the ownership check; the question for long reports and the re-check of
  the starter; cancellation and progress; the fallback tools; the TaskStatus screen; each client's
  support for Tasks, with the date; the live checks; the known limits; the submission checklist; and
  the learner's Reflection last.

### Key Entities

- **Report task**: a report run seen through the Tasks extension: its handle, its status, its progress
  message and, once completed, its result.
- **Report run**: as in step 13, plus its period (start month and end month), the question for a long
  report (asked when, answered how and by whom), its progress (pages read of the total), and, when
  cancelled, who or what cancelled it and why.
- **Answer**: the starter's confirm or decline for a long report: who answered and when. Re-checked
  before it takes effect.
- **Report**: the saved result of one run: the period's totals of orders, units and revenue, and the
  totals by month, by product and by customer. One per run, in the company's data.
- **Order**: as in step 13. A report only reads orders.

## Success Criteria *(mandatory)*

**Done when**: step 14 is live as its own server, a report task is started and followed until it
finishes in each client that supports Tasks (the fallback tools and a support note in any client that
doesn't), and every test, including the cross-tenant suite, passes.

### Measurable Outcomes

- **SC-001**: Starting a report task gives a handle in under 5 seconds, before any of the report's work
  is done.
- **SC-002**: A report task for 12 months of up to 5,000 orders completes within 2 minutes of being
  started, on the free plan.
- **SC-003**: A report task's result matches the company's orders for its period exactly, in 100% of
  the tested runs.
- **SC-004**: 100% of tested periods longer than 12 months ask before any order is read for the report,
  and 0 reports are built for tasks that were declined, unanswered, cancelled, or whose starter was
  removed while they waited.
- **SC-005**: A cancelled task's job is stopped within 10 seconds of the cancel, and 0 reports are saved
  for cancelled tasks.
- **SC-006**: 0 tasks, answers or cancellations cross between companies in the cross-tenant suite.
- **SC-007**: In a client without Tasks, a year report can still be started, checked and approved with
  the step 13 tools.
- **SC-008**: The screenshots show a report task running and finishing in each client that supports
  Tasks, or the fallback tools and the support note.

## Assumptions

- **Who may do what**: any member or admin may start a report task and read the company's report tasks,
  as `get_report_status` already lets them; only the starter may answer the question, as the README
  says; the starter or an admin may cancel, since an admin manages the company's work and other
  members shouldn't stop a colleague's report.
- **The period**: whole months, from January 2000 to the current month in UTC, at most 24 months, with
  the current year from January to the current month by default. The 24-month bound keeps a report
  inside the 100,000 orders one report may read in most companies; the plan may change it.
  `start_sales_report` keeps its calendar-year input.
- **When to ask**: whenever the period covers more than 12 months, whatever the number of orders,
  because the README's rule is about the period; the form states the months and the orders.
- **The answer window**: 24 hours, long enough for a person to come back to the chat, short enough that
  a forgotten task ends.
- **When a task completes**: when its report is saved. Approval and publishing follow, as in step 13,
  and don't change the task's result.
- **Progress**: the step the job is on and, while it reads orders, the pages read of the total.
- **The change limit**: starting a report task counts as one change, like `start_sales_report`.
  Reading, answering and cancelling don't count: each acts once on a task that already exists.
- **Client support**: the README says Claude supports Tasks for Pro, Max and Ultra plans since 24
  November 2026. The learner's own plan, ChatGPT's support and support for answering a task's question
  are checked in the client support matrix and live, with the date; the fallback covers the rest.
- **The extension is Beta**: the plan reads the extension's current documentation (task handles,
  reading, answering, cancelling) and the installed SDK, with the date, and follows them.
- **The accounts**: step 14 is deployed on the same second free Cloudflare account as steps 11 to 13.
  Neon needs room for one more branch; only the learner deletes a branch.
- **Where data lives**: runs, reports and answers are business records, in Neon, under row-level
  security, in both tiers. The job keeps each step's saved result only for the run.

## Dependencies

- Step 13's code and tests (the starting point), and its Neon branch `step-13`.
- The second free Cloudflare account and its workers.dev subdomain, for the live setup.
- Cloudflare Workflows on that account; Neon; the claude.ai and ChatGPT accounts used in earlier steps.
- The MCP Tasks extension's documentation and the extensions client support matrix.

## Out of Scope

- Notifications when a task's status changes: the client reads the task (events are step 15).
- Turning other tools, such as imports, into tasks.
- A cancel tool for clients without Tasks, cancelling a task after its report is saved, editing a
  saved report, or un-publishing one.
- Answering a long report's question without the Tasks extension: clients without Tasks use year
  reports through `start_sales_report`.
- Periods longer than 24 months, measures other than the sales report's, and exporting a report as a
  file.
