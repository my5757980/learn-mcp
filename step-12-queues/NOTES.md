# Step 12 notes: Background Work with Queues

**Live MCP server:** https://learn-mcp-step-12.yaseen-fde2.workers.dev/mcp

This is Stockroom's server from step 11 with bulk order imports that run in the background on
Cloudflare Queues, in the same Worker that serves `/mcp`. Two new tools:

- **`bulk_import_orders`** (admins only): checks the change limit, the role, the CSV's header and its
  rows (1 to 1,000), saves a new import in Neon as `queued`, sends the rows in batches of 50 with one
  `sendBatch`, and answers at once with the import's ID. The model never waits for the writes.
- **`get_import_status`**: the caller's own imports only, with counts, the first 10 failed rows with
  their line numbers and reasons, and the failures counted by reason. With no ID it shows the
  caller's latest import.

The CSV header is `order_date,customer_id,product_code,quantity`, and each row becomes one order. The
design is in `specs/step-12-queues/` (spec, plan, research, data model, contracts and tasks).

## The queues and their settings

| | `learn-mcp-step-12-order-imports` | `learn-mcp-step-12-order-imports-dlq` |
| --- | --- | --- |
| Job | the import's batches | batches that failed four tries |
| Producer | `bulk_import_orders` | Cloudflare, after the last retry |
| Consumer | this Worker's `queue` handler | this Worker's `queue` handler |
| Batch size | 5 messages (up to 250 rows) | 5 |
| Batch wait | 5 seconds | 5 seconds |
| Retries | 3 (four tries in all), then the dead-letter queue | 3, then the message is dropped |
| Concurrency | 1 consumer at a time | 1 |

Why these numbers:

- **5 messages a delivery** (up to 250 rows), handled one message at a time. The plan expected each
  run to stay inside the Free plan's 10 ms of CPU, since the consumer mostly waits on the database.
  The live runs measured 19 to 81 ms each, and every one finished ok (Known limits, below).
- **One consumer at a time**: the batches of one import take turns on the import's lock anyway, and
  the free Neon compute isn't flooded. One consumer finished 1,000 rows in 34 seconds.
- **Three retries with growing delays** (30 seconds, 2 minutes, 5 minutes) ride out a short database
  outage instead of using all four tries in a second.

Every message carries the step 7 tenant envelope (company, person, request), the import's ID, and
its rows with their line numbers.

## What is retried and what isn't

A retry can only help with a problem that may pass. A problem in the data or in the person's rights
would fail the same way every time.

| What happened | What the consumer does |
| --- | --- |
| The company's database didn't answer, or Postgres reported a serialization failure, a deadlock, a lock not available, a timeout, too many connections or a lost connection | retries this message |
| D1 or the tier lookup failed | retries this message |
| Any other, unknown error | retries this message: it may pass, and the dead-letter queue ends it if not |
| A message that fails its schema, an unknown company, an import that isn't the company's or the person's, or an import already failed | logs, acknowledges, writes nothing |
| A row that breaks a rule, or names a customer or product the company doesn't have | records the row as failed with its reason, acknowledges |
| The person was removed or is no longer an admin | stops the import with the reason, records its rows as failed, acknowledges |

Each message is acknowledged or retried on its own (`msg.ack()`, `msg.retry({ delaySeconds })`), so
one failing batch doesn't send the others round again.

**The dead-letter queue's consumer** checks the message, the company and the import the same way,
then records every row of the batch not yet recorded as failed ("couldn't be imported after 4 tries:
the database didn't answer. Import this row again."), so the import still finishes and the admin
sees which rows to import again. It writes no order.

## How the consumer stays idempotent

Delivery is at least once, so a batch can arrive twice. Each batch:

- locks its import's row first, so the batches of one import take turns;
- reads, under the lock, which of its row numbers are already recorded, and handles only the rest;
- writes each row's order and its record in `import_rows`, keyed by company, import ID and row
  number, in the same transaction. Both exist or neither does.

The insert has no `ON CONFLICT DO NOTHING` on purpose: if a key ever clashed, the transaction would
roll back, orders included, and the retry would skip the row. A silently skipped record could leave
an extra order behind.

Finishing happens once: under the lock, after recording, the batch counts the import's rows, and the
one that reaches the total sets `finished_at`.

## Authority at run time

The consumer reads the starter's current role from D1 inside each batch's write transaction, once it
holds the import's lock and right before it writes anything, never the role from when the import
began. A person no longer a member, or no longer an admin, stops the import for good: the reason is
recorded, the remaining rows are failed with it, and nothing more is written. Tests remove and demote
the starter between batches, and demote them while a batch waits for the import's lock, in both
tiers.

## Tenant isolation

- The consumer takes the company and the person only from the envelope, and the import must belong
  to both. Rows are written under row-level security through `withTenant`, as every tool writes.
- No tool takes a company or person ID. `get_import_status` matches the import's ID **and** the
  caller as its starter, so another person's import, or another company's, reads as not found.
- The cross-tenant suite has four new attempts, each in both directions:
  - **20**: a batch whose envelope names company A and company B's import writes nothing in either,
    including a company in the caller's own database, where only the rules keep them apart.
  - **21**: a batch naming another person than the import's starter writes nothing.
  - **22**: an import naming the other company's customers and products fails those rows with the
    same words as ones that exist nowhere, and writes no order in either company.
  - **23**: `get_import_status` with the other company's import ID gets the not-found answer.

## Queue or Workflow

- **A queue** fits many independent pieces of work: an import is up to 20 batches that don't depend
  on each other, each retried on its own, with a dead-letter queue for the ones that keep failing.
- **A Workflow** (step 13) fits one job with ordered steps, waits and a status of its own, such as
  "check stock, wait for approval, then place the order".
- **Writing inside the tool call** would make the model wait, and a large file would run past the
  request's time. That is the problem this step solves.

## With MCP File Uploads

Today the CSV is text in the tool's arguments, so the model reads every row and the 1,000-row limit
protects its context. With File Uploads:

- the client would upload the file through a pre-signed URL to R2, under an `org:<orgId>:` key built
  from the verified token;
- `bulk_import_orders` would take the file's reference instead of its text, and check that the key
  belongs to the caller's company;
- the model would never see the rows, so the limits could grow, with the consumer reading the file
  from R2 batch by batch.

## Going live

All on 2026-12-09, on the second free Cloudflare account that step 11 uses.

- **Neon**: the free plan's 10 branches were all in use. Claude's attempt to delete `step-07-dev` was
  refused by the permission system, and `docs/costs-and-cleanup.md` says the learner deletes a branch
  in the Neon Console. So the learner deleted it there, after Claude checked that only step 07's
  local `npm run dev` used it. Then the branch `step-12`, made from `step-11`, and
  `db:migrate:all:live` applied `0016_order_imports` to both tenant databases: 16 migrations each.
- **Resources**, all new: the D1 database `learn-mcp-step-12-auth` with both sign-in migrations, the
  KV namespace `learn-mcp-step-12-cache`, the two queues, and the Hyperdrive configurations
  `learn-mcp-step-12` and `learn-mcp-step-12-saffron` (caching off). `BETTER_AUTH_SECRET` was set
  from random bytes and never printed.
- **Deploy**: version `fb9ec671-c154-4283-88ef-a6bf3d407fd1`, 5,620.47 KiB (1,161.47 KiB gzipped),
  startup 144 ms, the producer for the import queue and the consumer for both queues.
- **People and data**: four made-up people signed up on the live pages (each company's admin and
  member). `db:tenant:saffron:live` made Saffron in the new D1, each admin invited their member,
  `db:seed:live` copied the demo sales into the shared company, and `embed:live` loaded its policies
  and product embeddings.
- **Scripted check** (`live-check` script and `wrangler tail`), in both companies:
  - the member's `bulk_import_orders` is refused: "Only company admins can import orders. Your role
    in this company is member.";
  - the admin's 10-row CSV, with an unknown product, a quantity of 0 and a date after today, returned
    its ID in about 2 seconds and finished in about 11 seconds: 7 imported, rows 5, 8 and 11 failed
    with their reasons;
  - in the shared company, 1,000 rows in 20 batches started in 1.9 seconds and finished in 34.3
    seconds, all imported.
  - `wrangler tail`: 6 queue runs on the main queue, all ok, none on the dead-letter queue, and 22
    `import.batch.written` events.
- **ChatGPT**, as the shared company's made-up admin: the README's sample CSV (6 rows) was queued at
  once; the next status answer showed it finished with 3 imported and rows 4, 6 and 7 failed: the
  unknown customer, the date in the future and the quantity of 0. Before the import ran, ChatGPT
  guessed rows "6" and "8" from the text; the server's own report gave the right row numbers. The
  tail showed one queue run: 1.4 seconds of wall time and 28 ms of CPU. See `chatgpt.png`.
- **claude.ai**, as the same made-up admin: the same sample CSV, queued at once (Claude warned that
  three rows would likely fail and that importing the file again would import its good rows again);
  the next status answer, from `get_import_status`, gave "Row 4: customer 999999 isn't one of this
  company's customers. Row 6: order_date 2027-01-05 is after today. Row 7: quantity must be a whole
  number from 1 to 1,000." with 3 of 6 imported. The tail showed one queue run: 1.2 seconds of wall
  time and 19 ms of CPU. See `claude.png`.
- **The dashboard**: it didn't open in the browser Claude used (every page answered "Page not found"
  for that session), so the queues, their consumer settings and the CPU time per run were read from
  Cloudflare's API, `wrangler queues info` and `wrangler tail` instead, on 2026-12-09: both queues
  exist, the main queue's consumer has batch size 5, 3 retries, a 5-second wait, concurrency 1 and
  the dead-letter queue set, and each run used 19 to 81 ms of CPU (1.2 to 7.4 seconds of wall time),
  counting the scripted check's six runs and the two clients' one run each.
  The learner can see the same on the dashboard's Queues page.

## Review round

**Codex CLI, review only, 2026-12-09**, with the learner's yes. Codex read a bundle of 35 files from a
copy with no secrets, from an empty folder, with every tool turned off. It ran no tool. Two findings,
nothing about tenant isolation:

- **Medium, fixed: the role was read too early.** The consumer read the starter's role from D1
  before it opened the transaction and took the import's lock. If the starter was demoted while the
  batch waited for the database or the lock, the batch still wrote orders with the old role. Now the
  role is read inside the transaction, after the lock and right before anything is written; if D1
  fails there, the transaction rolls back and the batch is tried again. **Test first:** a new test,
  in both tiers, holds the import's row in another transaction so the batch waits, demotes the
  starter, then lets the lock go. Before the fix it failed (the batch wrote 3 orders); after it, the
  batch writes nothing and the import is stopped. The authority, consumer, dead-letter,
  cross-tenant, import-tables, bulk-import and status test files all pass. Redeployed the same day
  (version `171b25fb-71bd-4251-9228-4624d23673ff`), and the small live check passed again in
  Saffron: the member refused, and 10 rows finished in 11.3 seconds with 7 imported and rows 5, 8
  and 11 failed.
- **Low, didn't hold up: "a failed import always says 0 rows were imported".** The text uses the
  import's real count of imported rows; the test shows 0 only because its import has none.

Codex also listed as sound: tenant scoping for import reads and writes, the lookups under row-level
security, rows and orders in one transaction, the lock and row-key idempotency, the stopped state,
the dead-letter rows, migration 0016, and the retry rules.

## Mistakes and how they were fixed

- **A password that starts with "-".** `db:connector:live` makes a random password for the connector
  role. The first one began with "-", so Wrangler read `--origin-password <value>` as short flags
  and refused the command. The password now goes as one argument, `--origin-password=<value>`, in
  steps 11 and 12, with a new test for a password starting with "-". The test was written after the
  fix, so it was never seen failing.
- **A shell edit lost words.** A note sent through the shell with backticks ran a command instead of
  saving the text. Text with backticks is now edited with the Edit tool.

## How to run and test

From `step-12-queues/`:

- `npm install`, then copy `.dev.vars.example` to `.dev.vars` with a new `BETTER_AUTH_SECRET`.
- The tests need PostgreSQL with pgvector: name its `bin` folder in `.env.test` as `PG_BIN`. Then
  `npm run typecheck` and `npm test`. On a small computer run one file at a time with
  `npx vitest run <file>`, never two runs at once: they share the test database.
- The consumer is tested by calling the Worker's `queue` handler with `createMessageBatch`, and one
  test lets the local queue run an import end to end.
- The final run (2026-12-09, after the review round's fix, five files per run with a memory check
  before each): 75 Workers test files with 1,275 tests and 12 Node test files with 126 tests, all
  passing, and the type check. (The run before the live setup had 1,272 Workers tests; one test timed
  out once under load and passed alone. After the connector fix, `connector-password` passes 14 of 14.)
- `npm run dev` serves the Worker on http://localhost:8787 for the MCP Inspector at `/mcp`; the local
  queue runs the batches in the same process.
- The `:live` scripts read `.env.live`, which points at the `step-12` branch and is never committed.

## Known limits

- **A dead-letter message dropped after its own retries** (the database down for many minutes)
  leaves its import `running` for good.
- **One consumer at a time**: many companies importing at once would wait in line. Raise the
  concurrency when that happens.
- **Messages last 24 hours** on the Free plan: a batch not consumed in that time expires.
- **One row is one order**: rows aren't grouped into orders with several lines.
- **Importing a file again imports it again**: the key is the import and the row, not the row's
  content.
- **1,000 rows per import**, because the CSV travels as text through the model (see File Uploads).
- **CPU per run is above the Free plan's documented 10 ms**: the live consumer runs used 19 to 81 ms
  (the tool calls themselves use about 20 to 100 ms). Cloudflare ran them all, but a
  busier day could hit the limit. Smaller batches, or the Paid plan's longer CPU time, are the
  options if it does.
- **Step 11's known limits carry over.**

## Credits

- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan and
  tasks in `specs/step-12-queues/`, which the learner approved.
- **Neon**: the learner deleted `step-07-dev` in the Neon Console; Claude made the `step-12` branch
  with Neon's command-line tool.
- **The data** is step 05's made-up demo data and step 08's policies. Every name in it is made up,
  and so are the test accounts.

## Submission checklist

- [ ] Fork synced with the bootcamp repo
- [ ] All code in `step-12-queues/` and pushed
- [ ] No secrets committed (`.dev.vars.example` only)
- [x] Deployed to the learner's own Cloudflare account, and `/mcp` works
- [x] Tenant isolation: every message carries the tenant envelope, the consumer re-checks it before
  writing, and an import can't write into another company (attempts 20 to 23)
- [x] Authority at run time: a test removes the person mid-import, and the remaining batches are
  refused instead of written
- [x] Works in claude.ai
- [x] Works in ChatGPT
- [x] `claude.png` and `chatgpt.png` in this folder, cropped, showing an import started and its
  status with failed rows
- [x] NOTES.md starts with the live `/mcp` URL
- [x] Reflection: the learner's three lines, below
- [x] Tagged `step-12-done` and pushed: done on 2026-12-10
- [ ] Submitted through the form: later, once, after the last step, before 13 Dec

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

The learner chose each line on 2026-12-10, and Claude wrote it out.

- What I learned: A dead-letter queue takes the batches that keep failing, so they stop being
  retried.
- What was hard and how I got past it: A random password starting with "-" made Wrangler read it as
  flags. I passed it as one argument and added a test.
- What I will learn next on my own: Cloudflare Workflows, for one job with steps and an approval
  (step 13).
