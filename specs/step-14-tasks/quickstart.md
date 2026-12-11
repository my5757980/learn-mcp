# Quickstart: Step 14 Long-Running Work with Tasks

**Date**: 2026-12-10 | **Plan**: [plan.md](plan.md)

## 1. Set up the copy

1. Copy step 13, following AGENTS.md "Copying a step":
   - skip `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars`, the
     screenshots and any git-ignored `.env*` file;
   - rename `step-13` to `step-14` (the Worker, `package.json`, the server name, `BETTER_AUTH_URL`,
     the queue names, the Workflow name, the resource names);
   - set `compatibility_date` to the day of the copy, in UTC;
   - give the step its own test port and test cluster, one above step 13's.
2. `npm install`, then `npm run typecheck`, then the step 13 tests one file at a time. All must pass
   before anything new is added (FR-002).

## 2. Build and test

1. Add the migration `db/migrations/0018_report_tasks.sql` ([data-model.md](data-model.md)). The test
   setup applies every migration to both test databases (shared and Saffron's).
2. Move the report code from a year to a period, keeping every step 13 test green
   ([contracts/report-task-workflow.md](contracts/report-task-workflow.md)).
3. Add the extension ([contracts/tasks-extension.md](contracts/tasks-extension.md)) and the screen
   ([contracts/report-tools.md](contracts/report-tools.md)); `npm run build:widgets`.
4. Build test first, as `tasks.md` orders it. One test file at a time, never two runs at once, free
   memory checked before each run.
5. The tests that matter most:
   - `test/tasks/generate-sales-report.test.ts`: a handle at once, the period rules, `-32021` for a
     2026 client without Tasks, the fallback words for a 2025 client;
   - `test/tasks/lifecycle.test.ts`: working, then completed with totals equal to an independent SQL
     sum, both tiers; the result unchanged after publishing; a failed run as an error result;
   - `test/tasks/confirmation.test.ts`: 18 months asks first, stating months and orders; confirmed
     completes; declined and unanswered end cancelled with no report;
   - `test/tasks/authority.test.ts`: the starter removed while the task waits: cancelled, with the
     reason, and no report, both when the answer arrives and when the wait ends;
   - `test/tasks/cancel.test.ts`: cancelling terminates the instance and leaves no report; a member who
     didn't start it is refused; an admin may; a finished task doesn't change;
   - `test/tenancy/cross-tenant.test.ts`: `tasks/get`, `tasks/update` and `tasks/cancel` with another
     company's handle: the same answer as an unknown handle, and neither run changes.

## 3. Look before deploying

1. `npm run dev`, then the MCP Inspector on `http://localhost:8787/mcp`, signed in as a made-up
   member. If this Inspector follows tasks, start `generate_sales_report` for 18 months, answer the
   form, and watch it complete; otherwise use the scripted check below against the local Worker.
2. `start_sales_report` and `get_report_status` still work as in step 13.

## 4. Live setup (after the learner's one yes)

On the second free Cloudflare account, beside steps 11 to 13:

1. The Neon branch `step-14` from `step-13`, after the learner makes room in the Neon Console as
   `docs/costs-and-cleanup.md` says. Then `npm run db:migrate:all:live` applies 0018 to every tenant
   database.
2. `npx wrangler d1 create learn-mcp-step-14-auth`, then the sign-in migrations with `--remote`.
3. The KV namespace and the two Hyperdrive configurations (`npm run db:connector:live`), with query
   caching off.
4. `npx wrangler queues create learn-mcp-step-14-order-imports` and the `-dlq` queue.
5. The IDs into `wrangler.jsonc`; `npx wrangler secret put BETTER_AUTH_SECRET`; `npm run deploy`. The
   deploy creates the Workflow.
6. The made-up people and companies, as step 13 did (`db:seed:live`, `db:tenant:saffron:live`).
7. A scripted check through the live `/mcp` with the made-up people's tokens: a member starts a
   12-month task and follows it to completed; an 18-month task asks, is confirmed and completes;
   another is cancelled and its instance shows terminated; another company's handle is not found.

## 5. Check in Claude and ChatGPT (the test plan the README asks for)

1. Run `npx wrangler tail` while checking: each call's log line says whether the client declared
   Tasks.
2. Read the client support matrix in a browser; note what it says for Claude and ChatGPT, with the
   date.
3. In claude.ai: ask for a sales report for the last 12 months. If the client follows tasks: the
   handle comes back at once, the progress shows, and the finished report arrives; then ask for 18
   months and answer the form; then start one more and cancel it. If it doesn't: use
   `start_sales_report` and `get_report_status`, and record the support note. Save `claude.png`,
   cropped of anything private.
4. The same in ChatGPT ("Allow once"). Save `chatgpt.png`.
5. As an admin, approve one finished report with `approve_report`: it is published.

## 6. NOTES.md

The live `/mcp` URL first. Then:

- the task lifecycle, and how each status comes from the run and its job;
- how a handle maps to one job run, and why any copy of the server can answer for it;
- the ownership check, and the one answer for another company's, malformed and unknown handles;
- the question for long reports, and the re-check of the starter when the answer arrives;
- cancellation and progress;
- the fallback tools, and `-32021` for clients without Tasks;
- the TaskStatus screen;
- each client's support for Tasks, from the matrix and from the live logs, with the date;
- the live checks and the known limits;
- the submission checklist;
- the Reflection, last, written by the learner.
