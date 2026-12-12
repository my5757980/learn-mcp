# Step 14 notes: Long-Running Work with Tasks

**Live MCP server:** https://learn-mcp-step-14.yaseen-fde2.workers.dev/mcp

This is Stockroom's server from step 13, with the sales report offered as an MCP task (the
`io.modelcontextprotocol/tasks` extension, version 2026-07-28). The work still runs on step 13's
Cloudflare Workflow, in the same Worker that serves `/mcp`. Tasks is the standard face that a client
follows. The server has 27 tools, one of them new:

- **`generate_sales_report`** (any member or admin) builds a report for whole months, from
  `start_month` to `end_month`. A period is at most 24 months, and the default runs from January to
  this month. For a client that declares Tasks it answers at once with a task handle. A period over 12
  months asks the person who started it to confirm first. Publishing still needs an admin's
  `approve_report`.
- **`get_report_status`** now also gives:
  - the run's `task_id` and its `period`;
  - its `progress` while it builds;
  - the answer deadline while it waits for an answer;
  - the reason, if it was cancelled.
- **`start_sales_report`** and **`approve_report`** work as before for their callers.
- **Three task methods**: `tasks/get`, `tasks/update` (the answer to the task's question) and
  `tasks/cancel`.
- **The TaskStatus screen** (`ui://stockroom/task-status-…`) is linked from `generate_sales_report`
  and `get_report_status`.

The design is in `specs/step-14-tasks/`: the spec, plan, research, data model, contracts and tasks.

## The task lifecycle

A task is never stored. It is a view of one report run (its `sales_reports` row in Neon) and that
run's Workflow instance, built fresh at each `tasks/get`.

| Run state | Task status | What the client sees |
| --- | --- | --- |
| `building` | `working` | the run's step, such as "reading orders, page 3 of 10" |
| `awaiting_confirmation`, no answer yet | `input_required` | the question (`inputRequests["confirm-period"]`) and the answer deadline |
| `awaiting_confirmation`, answer recorded | `working` | "taking the answer" |
| `waiting`, `approved`, `published`, `refused`, `expired` | `completed` | the report, as the tool's result |
| `failed` | `completed` | the run's error, with `isError: true` |
| `cancelled` | `cancelled` | the reason |
| still in progress, but the instance errored, was terminated or is gone | `failed` | -32603 "The report's job stopped before it finished. Start a new report." |

The run in Neon is the record. The server asks the instance only while the run is in progress. So a
finished task still reads after Cloudflare drops the instance's details (3 days on the Free plan).

## One handle, one run, any copy of the server

A task's handle is its Workflow instance's ID, `<orgId>-<runId>`. The run ID is a random UUID (122
random bits), so nobody can guess or list a handle.

Nothing about a task lives in the Worker's memory. Every `tasks/get` reads the run from Neon and,
while the run is in progress, asks the instance by its ID. So any copy of the server, anywhere,
answers for any task, and a redeploy loses nothing. After the redeploy for the gate's log line
(below), the live check's earlier tasks still answered as before: completed, or cancelled.

## Ownership: one answer for every handle that isn't yours

The company comes only from the verified token. Before any query, a handle counts only if it is
exactly the caller's company's prefix followed by a run ID (`runIdFor` in `src/tasks/handle.ts`). So
another company's handle never reaches a database. Another company's handle, a malformed handle and
an unknown handle all get the same answer: -32602 "Task not found."

Inside the company:

- any member or admin can read a task (`tasks/get`);
- only the person who started it can answer its question (`tasks/update`);
- that person or an admin can cancel it (`tasks/cancel`).

Cross-tenant attempts 28 to 31 (`test/tenancy/cross-tenant.test.ts`) cover four cases:

- another company's handle with all three methods;
- the same person in two companies;
- a job that names another company's run;
- another company's handle with the caller's own database down. It is still "Task not found.",
  because no database is asked.

## The question for long reports

A period over 12 months asks before the report reads any orders. `start run` counts the period's
orders, then the run moves to `awaiting_confirmation` and the task to `input_required`. The task
carries one form question with a yes or no answer, for example: "Build the sales report for 2025-06
to 2026-11? It covers 18 months and reads 200 orders." The person who started it has 24 hours to
answer.

- **Recording the answer.** `tasks/update` records the answer in Neon with a conditional update, then
  sends the Workflow the `report-confirmation` event. The job reads the answer from the run, never
  from the event.
- **The re-check.** When the job takes the answer, it locks the run and reads the starter's
  membership in D1 just before it writes (authority at run time).
  - A starter removed in the meantime ends the run `cancelled`, whatever the answer.
  - A starter demoted from admin to member still counts, because any member may build a report.
  - `test/tasks/authority.test.ts` removes the starter after the answer, and again with no answer
    given, and both runs end `cancelled`.
- **No answer.** If no answer comes within 24 hours, the run ends `cancelled`: "no answer in time".
- **No form support.** A client that doesn't declare form elicitation can't show the question. It
  is refused any period over 12 months and told to choose 12 months or fewer.

## Cancelling and progress

- **Cancelling.** `tasks/cancel` (from the starter or an admin) does two things to a run that is
  `building` or `awaiting_confirmation`. It moves the run to `cancelled`, recording who and why, then
  terminates its instance.
  - A run in any other state is acknowledged and left alone.
  - If the terminate fails, the next step that writes finds the run no longer `building`. It writes
    nothing and the job ends, so no report is ever saved for a cancelled run.
- **Progress.** Each page step saves `pages_read` and its step ("reading orders, page n of N"), so
  `tasks/get` and `get_report_status` both show it. `progress.pages_total` is `null` until
  `start run` has counted the orders.

## Clients without Tasks: the fallback, and -32021

- **The 2026-07-28 gate.** A 2026-07-28 call of `generate_sales_report` that doesn't declare Tasks
  gets JSON-RPC -32021 with HTTP 400, and the message names the fallback. A small gate between the
  `/mcp` guard and the MCP handler answers it (`src/tasks/gate.ts`).
- **2025 calls.** A 2025 call has no `Mcp-Method` header, so it reaches the tool, which answers with
  `isError` and the same words.
- **The fallback.** Step 13's tools work on the same runs: `start_sales_report` (a calendar year),
  then `get_report_status`, then `approve_report`. `get_report_status` gives any run's `task_id`, so
  a client with Tasks can follow a run however it was started.
- **The log line.** Every `generate_sales_report` call and every task request logs one JSON line. It
  has the company and request first, then `tasks_declared` and the outcome, and never an email or a
  figure. The gate logs the tool's line too. That is how the live checks below saw what each client
  declared.

## The TaskStatus screen

The screen is in `widgets/task-status/`. It is React, built into one self-contained file of 453.5 KB
(the budget is 500 KB).

- **A tool result with a report** shows the report: the period, the totals, each month, and the top
  5 products and customers, in the company's currency.
- **A run in progress** shows the state, the step, a progress bar and the answer deadline. The
  screen asks `get_report_status` every 3 seconds, through the MCP Apps bridge, until the report is
  saved or the run ends.
- **A task handle** gives the run ID from its last 36 characters.
- **A failed ask** stops the asking, and the screen says why.

## Client support for Tasks (2026-12-10)

- **The client support matrix**, read in a browser on 2026-12-10. The page shows no date of its own.
  - The Tasks column has a check for Claude (web) and Claude Code, and nothing for Claude Desktop or
    ChatGPT.
  - Its other columns: Claude (web) has MCP Apps and Skills, Claude Desktop has MCP Apps, and ChatGPT
    has MCP Apps, Skills "Partial" and Events "Webhook".
- **ChatGPT, live.** It speaks 2026-07-28 (`openai-mcp/1.0.0`) and doesn't declare Tasks.
  - Its `generate_sales_report` got the gate's -32021, and the tail logged
    `tasks_declared: false`.
  - It told the person that the connection doesn't support Tasks, and offered a calendar year,
    because the fallback builds only those.
  - It then used the fallback: `start_sales_report`, then `get_report_status`, which drew the
    TaskStatus screen with the 2026 report (`chatgpt.png`).
- **claude.ai, live.** It also speaks 2026-07-28 (`Claude-User`). On 2026-12-10 it doesn't declare
  Tasks either, although the matrix checks Tasks for Claude (web).
  - Its `generate_sales_report` got the gate's -32021 with HTTP 400, and the tail logged
    `tasks_declared: false`.
  - Claude said the server had refused the tool because this client doesn't support its task mode.
    It offered the calendar year through `start_sales_report`, since the fallback builds only
    calendar years.
  - On a yes, it called `start_sales_report`, then `get_report_status`, which drew the TaskStatus
    screen (`claude.png`).
- **So today neither client follows a task.** Both reach the report through the fallback. The task
  path itself is shown by the tests and by the scripted live check, which speaks for a client that
  declares Tasks.

## Going live

On the second free Cloudflare account, beside steps 11 to 13, with the learner's one yes
(2026-12-10):

- **Neon.** The project `learn-mcp` was full: 10 branches in one chain from step 05, and Neon won't
  delete a branch that has children. So step 14 lives in a second project, `learn-mcp-2`
  (aws-us-east-1, Postgres 18). It is on a branch `step-14` from that project's `main`, with the
  database `tenant_saffron` beside `neondb`. With no step-13 branch to copy, `npm run
  db:migrate:all:live` built both databases from 0001 to 0018.
- **Cloudflare resources:**
  - D1 `learn-mcp-step-14-auth`, with its two sign-in migrations applied remotely;
  - the KV namespace and both queues;
  - two Hyperdrive configurations (`npm run db:connector:live`, query caching off);
  - `BETTER_AUTH_SECRET`, from 32 random bytes and never printed.
- **The deploy.** `npm run deploy` built the screens and created the Workflow
  `learn-mcp-step-14-sales-report`. On this network the upload to the Cloudflare API timed out on the
  local DNS answer, so Wrangler ran with a lookup through 1.1.1.1 (a preload file kept outside the
  repo).
- **The made-up people and data.** As in step 13: each company's admin and member, signed up through
  the live pages (passwords only in a git-ignored accounts file outside the repo). Saffron Retail
  Group has its own database with 200 orders. The shared company has 200 orders, the standard
  policies (18 passages) and 27 product embeddings.

### The scripted live check

The check ran through the live `/mcp`, with the made-up people's own tokens, in both companies, while
`wrangler tail` ran. It used a raw 2026-07-28 client, because the SDK client refuses a task handle.
All checks passed:

- **The gate.** A call without Tasks got -32021 with HTTP 400.
- **12 months** (2025-12 to 2026-11):
  - the handle came back in 2.4 to 3.7 seconds (SC-001: under 5);
  - the task completed 14.8 and 16.8 seconds after the call (SC-002: within 2 minutes), with 200
    orders and revenue PKR 1,035,625.00;
  - `get_report_status` gave the same `task_id`.
- **18 months** (2025-06 to 2026-11):
  - the task asked within about 12 seconds: "It covers 18 months and reads 200 orders.";
  - the admin's answer was refused: "Only the person who started this report can answer its
    question.";
  - the member's yes was acknowledged, and the task completed in about 12 seconds.
- **Cancel.** A third task was cancelled while it waited for its answer:
  - the task became `cancelled`: "cancelled by the person who started it";
  - `npx wrangler workflows instances describe` shows the instance `Terminated`;
  - by the instance's own end time, it stopped 2 seconds after the cancel arrived (SC-005: within
    10).
- **Approval.** The admin's `approve_report` published the 12-month report in about 5.5 seconds.
- **The other company's handle.** In both directions, `tasks/get`, `tasks/update` and `tasks/cancel`
  got -32602 "Task not found.", the same as a malformed or unknown handle. `get_report_status` didn't
  find the other company's run. Each company's own task was still completed afterwards.

**The tail found one gap.** The gate's -32021 answer logged nothing, so a client without Tasks left
no line. A test was written first (red), the gate now logs the tool's line with
`tasks_declared: false`, and after a redeploy the live tail shows it in both companies.

### In the clients

- **ChatGPT.**
  - **Sign-in.** It was connected as Saffron's member (Saffron Retail Group), signed in through a
    one-time local hand-over, so no password passed through the chat.
  - **What it did.** See "Client support" above. It asked no "Allow once", because
    `start_sales_report` isn't destructive.
  - **The screenshot.** `chatgpt.png` shows the TaskStatus screen with the 2026 report (188 orders,
    revenue PKR 980,075.00), waiting for an admin's approval, under ChatGPT's own words.
- **claude.ai.**
  - **Sign-in.** It was connected as the shared company's admin, through Claude's own OAuth client
    (a Client ID Metadata Document) and the same one-time hand-over. Step 13's connector was
    switched off for the check, so that only step 14's report tools were offered. It was switched
    back on afterwards.
  - **What it did.** See "Client support" above. The admin then asked it to approve the report. It
    called `approve_report`, then `get_report_status`, and the screen showed the report
    `published`. It asked for no permission, because the chat ran in claude.ai's Auto mode.
  - **The screenshot.** `claude.png` shows the approval, the TaskStatus screen with the published
    2026 report, and Claude's summary.
- **The same figures in both companies.** The live seed copies the demo company's sales into each
  company (`scripts/seed.ts`), so claude.ai (the shared company) and ChatGPT (Saffron) show the same
  2026 report. Each call's log line names its own company, and the cross-company checks found
  nothing.

## Mistakes and how they were fixed

- **Migration 0018's confirmation check.** It used `=`, which gives NULL for a missing answer, and a
  check lets NULL through. The red test T007 caught it. The check now uses
  `answer IS NOT DISTINCT FROM 'confirmed'`.
- **The gate logged nothing.** This was found live, as above, and fixed test first.
- **A late answer was taken.** The review round found it (below), and it was fixed test first.

## Review round

**Codex CLI, review only, 2026-12-10**, with the learner's yes.

- **What Codex read:** a bundle of step 14's 70 new or changed files (new files in full, changed ones
  as diffs against step 13), the three contracts, the data model, the research decisions and the
  spec.
- **How it ran:** from a copy with no secrets, with the account's subdomain, the resource IDs and the
  password of every connection string hidden. It ran from an empty folder with every tool turned
  off, and it ran no tool.

It made three findings, none about tenant isolation:

- **Medium, fixed: an answer sent just after the 24 hours still built the report.**
  - **Why:** `end wait` runs a moment after the window ends: its timer starts after
    `ask for confirmation` has set `answer_by`, and a retry adds more time. It takes any answer
    recorded by then. `tasks/update` recorded an answer without looking at `answer_by`, so a yes sent
    in that moment built a report. FR-015 says no answer within 24 hours ends the task cancelled.
  - **The fix:** an answer is now recorded only while `answer_by > now()`. A late answer is
    acknowledged and changes nothing, as for a task that no longer waits (`tasks/update`, item 2 of
    the contract).
  - **Test first:** the new store test, "records no answer once the 24 hours are over…", failed in
    both tiers before the fix ("expected true to be false") and passes after it.
  - **Checks:** the store (50), confirmation (21) and task authority (6) test files pass, and so
    does the type check.
  - **Live:** redeployed the same day (version `8b9c9f3a-a4e6-48a1-b1c1-ae463882683f`), and the full
    scripted check passed again in Saffron. The 18-month task asked, the admin's answer was refused,
    and the member's yes was acknowledged and built the report.
- **Medium, not a defect: every round of the answer wait uses the same step names.** Codex said a
  second round could replay the first round's saved result instead of waiting again. Cloudflare's
  docs say that steps sharing a name and type, for example inside a loop, are told apart by a count
  that starts at 1 (`step.count` in the step context, and the `count` that `restart` takes). A new test
  shows it: a job woken with no answer recorded waits again, then takes the answer of the next round.
  The confirmation test file now has 23 tests, all passing. Nothing else changed.
- **Medium, kept on purpose: any error from the answer wait counts as the end of the window.**
  Cloudflare's docs show only this pattern: a `try…catch` around `waitForEvent`, with the catch
  meaning the timeout. They name no timeout error that could be told apart from other errors. The
  choice fails closed: with no answer recorded, nothing is built, and the task ends cancelled. Step
  13 made the same choice for its approval wait.

Codex found nothing else. It found no path from one company to another's data, no way to tell whose
handle a task is, and no role check made against the wrong person.

## How to run and test

From `step-14-tasks/`:

- **Set-up.** Run `npm install`, then copy `.dev.vars.example` to `.dev.vars` with a new
  `BETTER_AUTH_SECRET`.
- **The tests.** They need PostgreSQL with pgvector: name its `bin` folder in `.env.test` as
  `PG_BIN`. Then run `npm run typecheck` and `npm test`. On a small computer, run one file at a time
  with `npx vitest run <file>`, and never two runs at once, because they share the test database. The
  screen's tests run in Node: `npx vitest run --config vitest.widgets.config.ts <file>`.
- **How tasks are tested.** Tests send raw 2026-07-28 requests (`test/helpers/tasks-client.ts`),
  because the SDK client refuses a task handle. The Workflow runs in the Workers runtime against the
  local test database, watched with `introspectWorkflow` from `cloudflare:test`.
- **Local server.** `npm run dev` serves the Worker on http://localhost:8787, for the MCP Inspector at
  `/mcp`.
- **Live scripts.** The `:live` scripts read `.env.live`, which points at the `step-14` branch of
  `learn-mcp-2` and is never committed.
- **The final run (2026-12-10)**, after the review round's fix, one file per run with a memory check
  before each: all 110 test files and all 1,931 tests pass. That is 99 Workers files (1,814 tests) and
  11 Node files for the build and the screens (117 tests). `npm run typecheck` passes too.

## Known limits

- **At most 24 months and 100,000 orders a report.**
- **One question per task**, with 24 hours to answer.
- **No status notifications**: clients ask `tasks/get` (every 5 seconds, as the handle says). Events
  are step 15.
- **Tasks don't expire** (`ttlMs: null`): a task reads from its run in Neon for as long as the run is
  there.
- **Finished instances are kept 3 days** on the Free plan. After that, only the run's record in Neon
  is left, which is what tasks read.
- **Neither claude.ai nor ChatGPT follows tasks yet** (2026-12-10). Both use the fallback tools,
  which build calendar years only.
- **Steps 11 to 13's known limits carry over.**

## Credits

- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan and
  tasks in `specs/step-14-tasks/`, which the learner approved.
- **Neon**: with the learner's yes, Claude made the project `learn-mcp-2` and its `step-14` branch
  with Neon's command-line tool.
- **The data**: step 05's made-up demo data and step 08's policies. Every name in it is made up, and
  so are the test accounts.

## Submission checklist

- [ ] Fork synced with the bootcamp repo
- [x] All code in `step-14-tasks/` and pushed (commit `b60aa85`, 2026-12-11)
- [x] No secrets committed (`.dev.vars.example` only; the hand-off scan found none)
- [x] Deployed to the learner's own Cloudflare account, and `/mcp` works
- [x] Tenant isolation: another company's task ID is refused by `tasks/get`, `tasks/update` and
  `tasks/cancel` (attempts 28 to 31, and the live check)
- [x] Authority at run time: a test removes the starter while the task waits in `input_required`, and
  the task is cancelled instead of continuing (`test/tasks/authority.test.ts`)
- [x] Works in claude.ai, through the fallback tools: on 2026-12-10 claude.ai doesn't declare Tasks
  yet, although the matrix checks it
- [x] Works in ChatGPT, through the fallback tools: ChatGPT doesn't declare Tasks, as the matrix says
- [x] `claude.png` and `chatgpt.png` in this folder, cropped
- [x] NOTES.md starts with the live `/mcp` URL
- [x] Reflection: the learner's three lines, below
- [x] Tagged `step-14-done` and pushed
- [ ] Submitted through the form: later, once, after the last step, before 13 Dec

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

The learner chose each line on 2026-12-11, and Claude wrote it out.

- What I learned: a client that doesn't declare Tasks gets -32021 from the gate, and can still build
  the same report through the fallback tools, `start_sales_report` and `get_report_status`.
- What was hard and how I got past it: an answer sent just after the 24 hours was still taken. The
  Codex review caught it; I wrote a failing test first, then fixed it, and the live check passed
  again.
- What I will learn next on my own: the Events extension in step 15, so that clients don't have to
  poll and a report's status reaches them by itself.
