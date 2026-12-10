# Feature Specification: Step 13 Durable Jobs with Cloudflare Workflows: Year-End Sales Reports

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-09
**Status**: Draft
**Input**: User description: "Step 13 of the learn-mcp bootcamp: Durable Jobs with Cloudflare Workflows (step-13-cloudflare-workflows/, feature dir specs/step-13-cloudflare-workflows/). Copy step 12 into step-13-cloudflare-workflows/ per AGENTS.md "Copying a step" (Worker learn-mcp-step-13, its own D1, KV, Hyperdrive configs, queues renamed to step 13, Neon branch step-13 from step-12). Add a generate_sales_report Workflow, defined and bound in the same Worker that serves /mcp: it reads a year of the company's Neon orders in pages, computes totals by month, product and customer, saves the finished report to a new reports table in Neon owned by the user (forced row-level security, org_id), then a final publish step waits for an approval event with step.waitForEvent and a sensible timeout. Three tools: start_sales_report (creates a Workflow instance for the signed-in user, carries the step 7 tenant envelope as params, returns a run ID right away), get_report_status (current step, any error and, when finished, a short summary; only the caller's own company's runs), approve_report (admin only; sends the approval event to the caller's company's run). Right before publishing, the Workflow re-checks in the database that the approver is still an admin and the run's starter is still a member; if not, the run ends as refused with a clear reason. Every step idempotent and safe to retry; every query through the tenant router. Tests: cross-tenant (status and approval refuse another company's runs), a demotion between approval and publish leaves the report unpublished, a failed step retried. Live: deploy on the second free Cloudflare account, claude.png and chatgpt.png showing a report started, checked until it finishes, and approved; NOTES.md with the live URL first, Reflection last (the learner's own words)."
**Source**: `step-13-cloudflare-workflows/README.md`. Read: the summary, Stockroom's ask, Learn first,
Why this step matters, the technology section, What you will learn, What you will build, Key
concepts, Outline, Prerequisites, the six prompts, Testing targets, the Submission checklist and
References. Not read: the Practice questions.
**Decisions taken before writing**: none were asked; the learner leaves choices within the
requirements to Claude. Where the README leaves a choice, the spec takes a reasonable default and
lists it under Assumptions, so the plan can change it.

## User Scenarios & Testing *(mandatory)*

At the end of the year Stockroom's customers want a sales report: what sold, in which month, to whom.
Building it means reading a whole year of orders, which takes longer than one tool call may run, and
a manager has to approve it before it counts as the company's report. So in this step a person asks
for a year-end report, the server answers at once with a run ID, and the report is built in the
background as a series of saved steps that survive a crash or a redeploy. The model checks on the
run, shows a short summary when it is ready, and an admin approves it. Just before the report is
published, the server checks again that the people involved still have the right to do this.

The people are the same as in step 12:

- An **admin** of a company, who may approve reports, working in Claude or ChatGPT through a
  connection bound to one company.
- A **member**, who may start a report and check on it, but not approve one.
- The **learner**, Stockroom's FDE, who builds, tests and deploys the step.

Two companies have data: a shared-tier company and Saffron Retail Group, the dedicated-tier company
with its own database. Reports work the same way in both.

### User Story 1 - Someone starts a year-end report and the chat keeps going (Priority: P1)

A member or an admin asks for the sales report for a year. Within seconds the assistant answers with
a run ID and says the report is being built; the work goes on in the background.

**Why this priority**: this is Stockroom's ask, and the reason the step adds a durable job.

**Independent Test**: as a member, start a report for a year that has orders. The answer arrives at
once with a run ID; shortly after, the run's status shows it building, then ready for approval, with
totals that match the company's orders for that year.

**Acceptance Scenarios**:

1. **Given** a member or an admin of a company, **When** they start a report for a year, **Then** the
   answer gives a new run ID, the year, and how to check progress, without waiting for the report to
   be built.
2. **Given** no year, **When** they start a report, **Then** it is for the current year (UTC), as far as
   the orders go when the run reads them.
3. **Given** a year before 2000 or after the current year, **When** they start a report, **Then** nothing
   is started and the answer says which years are allowed.
4. **Given** a run that was started, **When** it runs, **Then** it reads every order of that company
   dated in that year, in pages, and builds totals by month, by product and by customer.

---

### User Story 2 - The model checks on the report until it is ready (Priority: P1)

The person asks how the report is going. The assistant shows what the run is doing now, any error,
and, once the report is built, a short summary of it.

**Why this priority**: without status nobody knows when the report is ready or why it stopped.

**Independent Test**: start a report and check its status while it runs and after: the step shown
moves forward, and once the report is built the summary gives the year's totals, the best month and
the top products and customers.

**Acceptance Scenarios**:

1. **Given** a run in the caller's company, **When** they ask for its status by run ID, **Then** they see
   its state (FR-018), the step it is on, when it started, any error, and once the report is built a
   short summary: orders, units and revenue for the year, the totals of each month, and the top 5
   products and top 5 customers by revenue.
2. **Given** no run ID, **When** they ask, **Then** they see the company's latest run.
3. **Given** a run ID of another company's run, or one that doesn't exist, **When** they ask, **Then** the
   answer is the same "no report run with that ID" in every case.
4. **Given** a run that is waiting for approval, **When** a member asks, **Then** the answer says an admin
   of the company has to approve it, and until when.

---

### User Story 3 - An admin approves the report and it is published (Priority: P1)

A report that is ready waits for an admin to approve it. When an admin approves it, it is published:
marked as the company's report for that year, with who approved it and when.

**Why this priority**: the README's approval step; a report nobody approved isn't the company's report.

**Independent Test**: as an admin, approve a run that is ready. Its status becomes "published", with
the approver and the time, and the saved report is unchanged.

**Acceptance Scenarios**:

1. **Given** a run waiting for approval in the caller's company, **When** an admin approves it, **Then** the
   answer says the approval was sent, and soon after the run is published with that admin as approver.
2. **Given** a member, **When** they try to approve, **Then** they are refused with a message that only an
   admin can approve reports, and nothing changes.
3. **Given** a run still being built, **When** an admin approves it, **Then** nothing is approved and the
   answer says the report isn't ready yet and to check its status.
4. **Given** a run already approved or published, **When** an admin approves it again, **Then** nothing
   changes and the answer says so.
5. **Given** a run that has ended without being published (refused, expired or failed), **When** an
   admin approves it, **Then** nothing changes and the answer says how it ended.
6. **Given** an admin who started the report themselves, **When** they approve it, **Then** it is
   published like any other.

---

### User Story 4 - The rights are checked again just before publishing (Priority: P1)

Time passes between starting a report, approving it and publishing it, and people are removed or
demoted in that time. So right before publishing, the server checks again that the approver is still
an admin of the company and that the person who started the run is still a member. If either has lost
that right, the report is not published.

**Why this priority**: AGENTS.md's authority at run time, and the README's checklist item "a test demotes
the approver between approval and publish, and the report is not published".

**Independent Test**: approve a report, then demote the approver before the publish step runs. The run
ends as refused with the reason, and the report is not published. Repeat with the starter removed
from the company.

**Acceptance Scenarios**:

1. **Given** the approver was demoted to member after approving, **When** the publish step runs, **Then**
   the report is not published, and the run ends as refused with "the approver is no longer an admin".
2. **Given** the approver was removed from the company, **When** the publish step runs, **Then** the same,
   with "the approver is no longer a member".
3. **Given** the person who started the run was removed from the company, **When** the publish step
   runs, **Then** the same, with "the person who started it is no longer a member".
4. **Given** a refused run, **When** an admin approves it again, **Then** nothing changes; a new report
   has to be started.

---

### User Story 5 - The job survives failures and never repeats finished work (Priority: P1)

A step that fails for a passing reason, such as a database that didn't answer, is tried again, and a
step that already finished is not run again after a crash or a redeploy. The report comes out the same
either way.

**Why this priority**: this is what durable execution is for, and the README asks for a test that a
failed step is retried.

**Independent Test**: make one step fail on its first try. The run tries it again, goes on, and the
report's totals are the same as for a run with no failure. Saving the report twice leaves one report.

**Acceptance Scenarios**:

1. **Given** a step whose database work fails for a passing reason, **When** it is tried again and
   succeeds, **Then** the run goes on and its report is the same as a clean run's.
2. **Given** a step that keeps failing, **When** its tries run out, **Then** the run ends as failed, the
   status gives a clear error that says what to do next, and nothing is published.
3. **Given** a step that saves the report, **When** it runs twice, **Then** there is one report for the run,
   with the same totals.
4. **Given** a publish step that runs twice, **When** it finishes, **Then** the report is published once,
   with one approver and one time.

---

### User Story 6 - Runs stay inside their company (Priority: P1)

Every run carries the company, the person and the request that started it, and every read and write
of the run goes through the company's own data under its rules. Nobody can see, approve or publish
another company's run.

**Why this priority**: a cross-tenant leak fails a step outright (the bootcamp's rubric).

**Independent Test**: start a report in each company (one in each tier). Ask for status and approve
across the companies with the other company's run ID: every answer is "no report run with that ID",
and neither run changes. Each report's totals come only from its own company's orders.

**Acceptance Scenarios**:

1. **Given** a run, **When** any of its steps reads or writes, **Then** the company and person come only
   from what the run was started with, never from a tool's input.
2. **Given** a run ID from another company, **When** someone asks for its status or approves it, **Then**
   the answer is the same as for an ID that doesn't exist, and the run isn't touched.
3. **Given** two companies (one in each tier) and the same person ID in both, **When** each builds a
   report, **Then** each report counts only its own company's orders.

---

### User Story 7 - A report nobody approves ends on its own (Priority: P2)

If no admin approves a report within the approval window, the run ends as expired and the report is
never published.

**Why this priority**: a run must not wait forever; a person checking later needs a clear answer.

**Independent Test**: let a ready report's approval window pass. Its status is "expired", the report is
not published, and approving it now changes nothing.

**Acceptance Scenarios**:

1. **Given** a report waiting for approval, **When** the approval window (7 days) passes, **Then** the run
   ends as expired and the report stays unpublished.
2. **Given** an expired run, **When** someone asks for its status, **Then** it says it expired, and that a
   new report has to be started.

---

### User Story 8 - Live in Claude and ChatGPT (Priority: P3)

The learner deploys step 13 as its own server and checks it in claude.ai and in ChatGPT.

**Why this priority**: it proves the work outside the tests, after everything else is built.

**Independent Test**: in each client, start a report, check it until it is ready, and approve it as an
admin; the status then says published.

**Acceptance Scenarios**:

1. **Given** the live server, **When** a report is started, checked until ready and approved in Claude,
   **Then** the run ID comes back at once, status later shows the summary, and after approval it is
   published.
2. **Given** the same in ChatGPT, **Then** the same.
3. **Given** the dashboard, **When** the learner looks for the runs, **Then** NOTES.md says where they are,
   with the date.

---

### Edge Cases

- A year with no orders: the report is built with zeros, and the summary says there were no orders
  in that year.
- An order dated on 1 January or 31 December: counted in that year; the year runs by the order's date.
- Orders added or changed while the run reads its pages: the report is a snapshot as each page was
  read. A new order may or may not be counted; no order is counted twice.
- A product or customer that only another company has: never in this company's report.
- Two reports for the same year started by two people: two runs, two separate reports. Publishing one
  doesn't change the other.
- The company's database doesn't answer during a step: the step is tried again (User Story 5).
- The sign-in database doesn't answer for the re-check before publishing: the step is tried again;
  it never publishes without the check.
- An approval sent twice, or by two admins at once: published once, with the first approval that
  reached the run.
- A run started for a person who is then removed before the report is built: the report is still
  built (it publishes nothing), and the re-check before publishing refuses it (User Story 4).
- The server is redeployed while runs are in progress: they carry on from their last finished step.
- The change limit from step 11: starting a report and approving one are one change each. The work
  done in the background isn't counted.
- Starting the run fails after the run was recorded: the run is marked failed and the answer says so,
  so no run sits as "building" forever.

## Requirements *(mandatory)*

### Functional Requirements

**Setting up the step**

- **FR-001**: Step 13 MUST start as a copy of step 12's code in `step-13-cloudflare-workflows/`,
  following AGENTS.md "Copying a step": its own server (`learn-mcp-step-13`), sign-in database, cache,
  Neon branch `step-13` made from `step-12`, database connections for the shared database and
  Saffron's, its own Durable Object namespace, its own two queues (named for step 13), and its own
  Workflow (named for step 13). Earlier steps keep their own resources and keep working.
- **FR-002**: Before anything new is added, the copy's type checks and every step 12 test MUST pass.
- **FR-003**: No secret or connection string may be committed; the example files hold placeholders.

**Starting a report**

- **FR-004**: A new tool, `start_sales_report`, MUST let any member or admin of the caller's company
  start a report for one calendar year (from 2000 to the current year in UTC; the current year when
  none is given).
- **FR-005**: It MUST record the run for the caller's company and the caller (its run ID, the year, who
  started it and when), start the durable job, and answer at once with the run ID, the year and how to
  check progress, without waiting for any of the report's work.
- **FR-006**: The run MUST carry the step 7 tenant envelope of the request that started it (company,
  person and request) and the year. It MUST carry no role, no token and nothing from another
  company.
- **FR-007**: If the job can't be started, the run MUST be marked failed and the answer MUST be a
  recoverable error that names the run and says to try again.
- **FR-008**: Starting a report MUST count as one change against the step 11 limit, checked first.

**Building the report**

- **FR-009**: The job MUST run as named steps inside the server that serves `/mcp`, each step's result
  saved, so that after a crash or a redeploy it resumes after its last finished step and never
  repeats one. It keeps nothing in the server's memory between steps.
- **FR-010**: It MUST read the company's orders dated in the run's year in pages, taking the company
  and person only from the run's envelope, every read through the step 7 tenant router under the
  company's row-level security.
- **FR-011**: It MUST compute the year's totals of orders, units and revenue, and the same totals by
  month (all 12), by product and by customer.
- **FR-012**: It MUST save the finished report in a new reports table in Neon, in the company's own
  database for either tier, carrying the company (`org_id`) and the person who started it, under
  forced row-level security. Saving MUST be keyed by the run ID, so a step run twice keeps one
  report.
- **FR-013**: Every step MUST be safe to run again: it gives the same result and changes nothing more
  the second time. A step MUST be tried again for a problem that may pass (a database that didn't
  answer, a timeout), and the run MUST end as failed, with a clear error, when its tries run out.

**Approving and publishing**

- **FR-014**: Once the report is saved, the run MUST wait for an approval for up to 7 days. While it
  waits it uses no work. If none comes in time, it MUST end as expired and the report stays
  unpublished.
- **FR-015**: A new tool, `approve_report`, MUST let only an admin of the caller's company approve a run
  of that company that is waiting for approval. It records who approved and when, and sends the
  approval to the run. A member MUST be refused with a clear message; a run not yet ready, already
  approved or published, or ended MUST be left unchanged, with an answer that says why.
- **FR-016**: Right before publishing, the job MUST re-check in the sign-in database that the approver
  is still an admin of the company and that the person who started the run is still a member. If
  either has lost that right, it MUST end the run as refused with the reason, and publish nothing.
  Otherwise it MUST publish the report exactly once: marked published with the approver and the time.
- **FR-017**: Approving a report MUST count as one change against the step 11 limit, checked first.

**Checking a report**

- **FR-018**: A new read-only tool, `get_report_status`, MUST show a run of the caller's company: by run
  ID, or the company's latest when no ID is given. It gives the state (building: the report's steps
  are running; waiting for approval: the report is saved and waits, until when; published; refused,
  with the reason; expired; failed, with the error), the step the run is on, the year, who started it
  and when, and once the report is saved a short summary: the year's orders, units and revenue, the
  totals of each month, and the top 5 products and top 5 customers by revenue.
- **FR-019**: A run of another company, and an ID that doesn't exist, MUST get the same answer, which
  reveals nothing, from both `get_report_status` and `approve_report`.

**What stays the same**

- **FR-020**: Every step 12 tool, skill, screen, the draft store and the imports MUST keep their inputs,
  outputs and answers.
- **FR-021**: The new tools' hints MUST match what they do: `get_report_status` only reads;
  `start_sales_report` starts a new run every time and is not idempotent; `approve_report` changes
  nothing the second time; none of them deletes anything or reaches outside the server.

**Proof**

- **FR-022**: Automated tests MUST show, for both tiers:
  - a run builds the right totals for a year of orders, and saves one report;
  - a step that fails once is tried again, and the report is the same as a clean run's;
  - a step that keeps failing ends the run as failed with nothing published;
  - an approval publishes the report once; a member's approval is refused;
  - a demotion of the approver between approval and publish, and a removal of the approver or of the
    starter, leave the report unpublished and the run refused with the reason (authority at run time);
  - no approval within the window ends the run as expired;
  - status and approval refuse another company's runs with the same answer as an unknown ID;
  - the cross-tenant suite still passes, with new attempts for reports.
- **FR-023**: The step MUST have its own CI workflow, as step 12 does.

**Live**

- **FR-024**: The step MUST be deployed as its own server and checked in claude.ai and in ChatGPT: a
  report started, checked until it is ready, and approved. `claude.png` and `chatgpt.png` show this,
  cropped of anything private.
- **FR-025**: NOTES.md MUST start with the live `/mcp` URL and cover: the job's steps and what each one
  saves; why each step is safe to retry; what the run does while it waits for approval; the re-check
  before publishing; Workflow, Queue or Durable Object, and when each fits; the limits and pricing
  that matter on the free plan, with the date; where the runs are in the dashboard, and how to test
  that a failed step is retried; the live checks; the known limits; the submission checklist; and the
  learner's Reflection last.

### Key Entities

- **Report run**: one request for a year-end report in one company: its run ID, the company, who
  started it and when, the year, its state, the step it is on, any error, who approved it and when,
  why it was refused, and when it was published.
- **Report**: the saved result of one run: the year's totals of orders, units and revenue, and the
  totals by month, by product and by customer. One per run, in the company's data.
- **Approval**: an admin's yes to one run waiting for approval: who and when. Re-checked before it
  takes effect.
- **Order**: as in step 12. A report only reads orders.

## Success Criteria *(mandatory)*

**Done when**: step 13 is live as its own server, a report is started, checked until ready and
approved in Claude and in ChatGPT, and every test, including the cross-tenant suite, passes.

### Measurable Outcomes

- **SC-001**: Starting a report answers in under 5 seconds, before any of the report's work is done.
- **SC-002**: A report for a year of up to 5,000 orders is ready for approval within 2 minutes of being
  started, on the free plan.
- **SC-003**: A report's totals match the company's orders for that year exactly, in 100% of the tested
  runs, including runs with a failed step that was tried again.
- **SC-004**: A run that is resumed or has a step run twice saves exactly 1 report and publishes it at
  most once.
- **SC-005**: After the approver is demoted or removed, or the starter removed, 0 reports are published
  by that run.
- **SC-006**: 0 reports, runs or approvals cross between companies in the cross-tenant suite.
- **SC-007**: A status answer stays short: the summary lists at most 5 products and 5 customers,
  whatever the number in the report.
- **SC-008**: Both clients show a report started, checked until ready and approved, in the screenshots.

## Assumptions

- **Who may start and who may approve**: any member or admin may start a report and check on it, as
  the README's re-check ("the run's starter is still a member") implies; only an admin may approve,
  as the README says. An admin may approve a report they started; a second approver isn't required.
- **Status scope**: as the README says, a person sees their own company's runs, not only the ones they
  started, since members already read the company's sales data.
- **The year**: a calendar year by the order's date, from 2000 to the current year in UTC. A report
  for the current year counts the orders up to when the run reads them.
- **Revenue**: the order lines' recorded prices times their quantities, as the earlier sales tools
  count it.
- **The approval window**: 7 days, long enough for a manager to be away for a few days, short enough
  that a forgotten run ends. The plan confirms the Workflow allows it.
- **Approval timing**: an approval is accepted only once the report is saved and waiting, so an admin
  always approves a report that exists.
- **Tries**: a failing step is tried a few times with growing waits before the run ends as failed; the
  plan sets the number and the waits.
- **The free plan**: Workflows is included in the Workers Free plan with limits that fit this step's
  tests and checks; the plan verifies the limits and pricing from the docs, with the date.
- **The accounts**: step 13 is deployed on the same second free Cloudflare account as steps 11 and 12.
  Neon needs room for one more branch, which the live setup makes as the costs guide says.
- **Where data lives**: runs, reports and approvals are business records, in Neon, under row-level
  security, in both tiers. The Workflow keeps each step's saved result only for the run.

## Dependencies

- Step 12's code and tests (the starting point), and its Neon branch `step-12`.
- The second free Cloudflare account and its workers.dev subdomain, for the live setup.
- Cloudflare Workflows on that account; Neon; the claude.ai and ChatGPT accounts used in earlier steps.

## Out of Scope

- The standard MCP Tasks extension: step 14 builds it on top of this Workflow.
- Notifications when a report is ready or published: the person asks for status (events are step 15).
- Cancelling a run, editing a saved report, or un-publishing one.
- Reports other than the year-end sales report (other periods, other measures), and exporting a
  report as a file.
- A second approver, or approval by anyone but an admin of the company.
