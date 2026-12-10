# Quickstart: Step 13 Durable Jobs with Cloudflare Workflows

**Date**: 2026-12-09 | **Plan**: [plan.md](plan.md)

## 1. Set up the copy

1. Copy step 12, following AGENTS.md "Copying a step":
   - skip `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars`, the
     screenshots and any git-ignored `.env*` file;
   - rename `step-12` to `step-13` (the Worker, `package.json`, the server name, `BETTER_AUTH_URL`,
     the queue names, the resource names);
   - set `compatibility_date` to `2026-12-09` (UTC);
   - give the step its own test port and test cluster, one above step 12's.
2. `npm install`, then `npm run typecheck`, then the step 12 tests one file at a time. All must pass
   before anything new is added (FR-002).

## 2. Build and test

1. Add the migration `db/migrations/0017_sales_reports.sql` ([data-model.md](data-model.md)). The
   test setup applies every migration to both test databases (shared and Saffron's).
2. Add the Workflow to `wrangler.jsonc` ([contracts/sales-report-workflow.md](contracts/sales-report-workflow.md))
   and run `npx wrangler types`, so `Env` has `SALES_REPORT`.
3. Build test first, as `tasks.md` orders it. Run one test file at a time, never two runs at once,
   and check free memory before each run.
4. The tests that matter most:
   - `test/reports/workflow.test.ts`: a run's totals equal an independent SQL sum, both tiers; a page
     step that fails once is retried and the totals are the same; a step that always fails ends the
     run `failed`; a second save adds nothing;
   - `test/reports/authority.test.ts`: the approver demoted between approval and publish, the approver
     removed, the starter removed: the run ends `refused` and nothing is published;
   - `test/reports/approve-report.test.ts` and `test/reports/get-report-status.test.ts`: the tools;
   - `test/tenancy/cross-tenant.test.ts`: status and approval with another company's run ID.

## 3. Look before deploying

1. `npm run dev`, then the MCP Inspector on `http://localhost:8787/mcp`, signed in as a made-up
   member: start a report for 2026, and ask for its status until it says it is waiting.
2. Sign in as a made-up admin of the same company and approve it; status then says published.
3. `npx wrangler workflows instances list learn-mcp-step-13-sales-report --local` (if this Wrangler
   offers `--local`) shows the instance and its steps.

## 4. Live setup (after the learner's one yes)

On the second free Cloudflare account, beside steps 11 and 12:

1. The Neon branch `step-13` from `step-12`, after the learner makes room in the Neon Console as
   `docs/costs-and-cleanup.md` says. Then `npm run db:migrate:all:live` applies 0017 to every tenant
   database.
2. `npx wrangler d1 create learn-mcp-step-13-auth`, then the sign-in migrations with `--remote`.
3. The KV namespace and the two Hyperdrive configurations (`npm run db:connector:live`), with query
   caching off.
4. `npx wrangler queues create learn-mcp-step-13-order-imports` and the `-dlq` queue.
5. The IDs into `wrangler.jsonc`; `npx wrangler secret put BETTER_AUTH_SECRET`; `npm run deploy`. The
   deploy creates the Workflow; nothing to create by hand.
6. The made-up people and companies, as step 12 did (`db:seed:live`, `db:tenant:saffron:live`).
7. A scripted check through the live `/mcp` with the made-up people's tokens: a member starts a
   report, it reaches `waiting`, a member's approval is refused, an admin's approval publishes it.

## 5. Check in Claude and ChatGPT

1. Run `npx wrangler tail` while checking.
2. In claude.ai: start a report for 2026, ask for its status until it is ready, approve it as an
   admin, and ask once more: published. Save `claude.png`, cropped of anything private.
3. The same in ChatGPT ("Allow once"). Save `chatgpt.png`.
4. In the dashboard: Workers & Pages, then Workflows, then `learn-mcp-step-13-sales-report`: the
   instances, each one's steps, tries and timing. Or `npx wrangler workflows instances describe
   learn-mcp-step-13-sales-report <instance id>`. Write where they are, with the date, in NOTES.md,
   with the CPU time of a step.

## 6. NOTES.md

The live `/mcp` URL first. Then:

- the steps, what each one saves, and why each is safe to run again;
- what the run does while it waits for approval, and the 7-day window;
- the re-check before publishing, and the test that demotes the approver;
- how a failed step is retried, and how to test it (the test's `mockStepError`, and the tries shown by
  `wrangler workflows instances describe`);
- Workflow, Queue or Durable Object, and when each fits;
- the free plan's limits and pricing that matter, with the date;
- where the runs are in the dashboard, with the date;
- the live checks and the known limits;
- the submission checklist;
- the Reflection, last, written by the learner.
