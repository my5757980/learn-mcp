# Research: Step 12 Background Work with Queues

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md) | **Date**: 2026-12-09

Each entry gives the decision, why, and what else was considered. Facts about Cloudflare come from its
docs, read on 2026-12-09 (Queues pricing, limits, batching and retries, JavaScript APIs; Workers
limits and pricing; the Vitest plugin's queue helpers).

## R1. What Queues allows on the Workers Free plan

**Decision**: build and run step 12 on the Free plan. Its budget:

| Limit (Free plan, 2026-12-09) | Value | What it means here |
| --- | --- | --- |
| Operations | 10,000 a day | An operation is one write, read or delete of up to 64 KB. A message processed once costs 3; each retry adds a read; a move to the dead-letter queue adds a write. |
| Queues per account | 10,000 | Step 12 adds 2. |
| Message retention | 24 hours, fixed | A message not consumed in 24 hours expires. |
| One send (`sendBatch`) | at most 100 messages, 128 KB each, 256 KB in all | Shapes the size limit (R5). |
| Consumer batch | `max_batch_size` 1 to 100 (default 10); `max_batch_timeout` 0 to 60 s (default 5) | R2. |
| Retries | `max_retries` default 3, then the dead-letter queue | R2, R10. |
| CPU time | 10 ms per invocation (time waiting on the network doesn't count) | The consumer does little but wait on the database. |
| Subrequests | 50 per invocation; 1,000 to Cloudflare services | Each message uses a few. |

**Rationale**: a 1,000-row import is 20 messages, about 60 operations. The tests run on the local
queue and cost nothing. The live checks use a few hundred operations a day.

**Alternatives considered**: the Paid plan (more retention, longer CPU time). Not needed, and the
bootcamp asks for the free plans.

## R2. One queue, one dead-letter queue, one Worker

**Decision**:

- A producer binding `ORDER_IMPORTS` on `learn-mcp-step-12-order-imports`.
- The same Worker that serves `/mcp` consumes both queues. Its `queue` handler switches on
  `batch.queue`.
- Consumer settings for the main queue: `max_batch_size` 5, `max_batch_timeout` 5,
  `max_retries` 3, `max_concurrency` 1, `dead_letter_queue` `learn-mcp-step-12-order-imports-dlq`.
- The dead-letter queue's consumer: `max_batch_size` 5, `max_batch_timeout` 5, `max_retries` 3,
  `max_concurrency` 1, with no queue after it.

**Rationale**:

- AGENTS.md: queues are part of the MCP server, defined and bound in the Worker that serves `/mcp`.
  A queue has one consumer, so the names carry the step number.
- **5 messages a delivery**: up to 250 rows, handled one message at a time, well inside 10 ms of CPU.
- **One consumer at a time**: batches of one import take turns on the import's lock anyway (R8), and
  the free Neon compute isn't flooded. One consumer clears a 1,000-row import in well under a minute.
- **Three retries** (four tries in all) with growing delays (R10) ride out a short database outage.

**Alternatives considered**:

- **A separate consumer Worker**: refused by AGENTS.md (same Worker), and it would need its own copy
  of the tenant code.
- **A Workflow** (step 13): fits one job with ordered steps and waits. An import is many independent
  batches, which is what a queue is for.
- **The writes inside the tool call**: a large file would run past the request's time and the model
  would wait. This is the problem the step exists to solve.
- **The default concurrency** (scale out): parallel consumers would mostly wait on the import's
  lock. Raise it later when many companies import at once.

## R3. The message

**Decision**: one message per batch of up to 50 rows, sent as JSON (`contentType: "json"`, the default
since 2024-03-18, given explicitly so the dashboard can show it):

```json
{
  "v": 1,
  "envelope": { "orgId": "fixture-a", "userId": "u_123", "requestId": "3c1f…" },
  "import_id": "0b9e6c1e-…",
  "batch": 1,
  "batches": 3,
  "rows": [
    { "row": 2, "order_date": "2026-11-01", "customer_id": "12", "product_code": "P-01", "quantity": "5" },
    { "row": 5, "problem": "values", "detail": "has 3 values" }
  ]
}
```

- The envelope is `envelopeFor(ctx)` from step 7: the company, the person and the request. No role,
  token, email or company name.
- Values stay text, as typed. The consumer checks them (R7).
- A row the parser couldn't use (not four values, an unclosed quote, a value over 100 characters)
  carries its problem instead (R4).
- One Zod schema, in `src/imports/message.ts`, builds the message and checks it on arrival.

**Rationale**: the consumer must not trust a message's shape, and a version field lets a later step
change the format while old messages drain.

**Alternatives considered**: one message per row (1,000 messages per import, 20 times the operations);
the CSV text itself in the message (the consumer would parse it again, and the row numbers would
depend on where it was cut).

## R4. Reading the CSV

**Decision**: a small parser in `src/imports/csv.ts`, by lines:

- A leading byte-order mark is removed. Lines end with `\r\n`, `\n` or `\r`.
- Row numbers are line numbers in the file, as a spreadsheet shows them. Blank lines are skipped and
  not counted.
- The first non-blank line is the header. It must name exactly `order_date`, `customer_id`,
  `product_code` and `quantity`, once each, in any order, ignoring case and spaces around them.
- Values are split on commas. A value may be wrapped in double quotes, and `""` inside quotes is one
  quote. Spaces around a value are removed.
- A quote can't span lines. A line with an unclosed quote becomes a row with the problem `quote`.
- A row with other than four values becomes a row with the problem `values`.
- A row with a value over 100 characters becomes a row with the problem `long`. No valid value is
  longer than 32 characters, so the row could never be imported, and this keeps every message small.

**Rationale**: order rows never need a line break inside a value. Keeping one row per line makes
every row number match what the admin sees in their spreadsheet.

**Alternatives considered**: a CSV library (a new dependency; quoted line breaks would break the row
numbers); splitting on commas without quotes (a spreadsheet quotes values when it saves).

## R5. The limits, and one send per import

**Decision**:

- At most 100,000 characters: the input schema's `max`, so the client sees it.
- At least 1 and at most 1,000 data rows.
- The batches must fit one send: every message under 120 KB and all of them under 250 KB, measured
  exactly as JSON (UTF-8 bytes of `JSON.stringify`, plus 100 bytes a message for the queue's own
  data).
- All three are checked before anything is recorded or queued. The import then goes out in one
  `sendBatch` (at most 20 messages).

**Rationale**: an ordinary file of 1,000 rows is 25 to 65 KB, and its batches about 100 to 140 KB.
Only a file of very long values or non-Latin text can pass 250 KB, and it is refused with "split the
file" instead of failing half-way.

**Alternatives considered**: several sends per import (a failure part way leaves some batches queued);
a lower character limit (would refuse some ordinary 1,000-row files).

## R6. Starting an import

**Decision**: `bulk_import_orders` does, in order:

1. The step 11 change limit, first.
2. The role: an admin, or the refusal.
3. The parser and the limits (R4, R5). A problem is refused here, with nothing recorded.
4. A new import ID (`crypto.randomUUID()`), and the import saved as `queued` in one write
   transaction, through `withTenant`.
5. One `sendBatch`.
6. The answer: the import ID, the rows and batches queued, and how to check.

If the send fails, the import is marked `failed` and the answer says so, asking the person to check
its status before trying again.

**Rationale**:

- The import is saved before its batches leave, so a batch always finds its import.
- The docs don't say whether `sendBatch` is all or nothing, so the design doesn't depend on it: a
  batch of a `failed` import writes nothing, and a batch that ran before the mark shows in the status
  as done. The answer can't promise "nothing was imported", so it asks to check.

**Alternatives considered**:

- A `sending` state until the send returns: the consumer often gets the first batch within
  milliseconds (a full batch of 5 is delivered at once), so it would burn retries waiting.
- A UUID or a per-company counter for the import ID: a counter needs a lock to hand out numbers. A UUID
  is made without the database and can't be guessed. The README calls it an import ID.

## R7. Each batch, in the background

**Decision**: for each message, one at a time:

1. **Check the message** against the schema. A message that fails is logged (its ID and the reason, no
   row data) and acknowledged. Trying again can't fix it.
2. **The company's tier** with `resolveTier` (the KV cache, then the tenants table). An unknown
   company is logged and acknowledged.
3. **The person's current role**, read from D1 with `lookupRole(userId, orgId)` right before the write.
   (Changed after the Codex review, 2026-12-09: it is now read inside the transaction, after step
   4.1's lock and step 4.4's stopped check, so a demotion while the batch waits is seen.)
4. **One write transaction** through `withTenant`, under row-level security for the envelope's
   company:
   1. Lock the import's row (`FOR UPDATE`). No row (another company's import, or none), or one
      started by someone else: nothing is written, the message is logged and acknowledged.
   2. A `failed` import: nothing is written.
   3. Skip the rows this import has already recorded (R8).
   4. A `stopped` import: its other rows are recorded as failed with the import's reason.
   5. **Authority at run time**: no role means the person is no longer a member; `member` means no
      longer an admin. Either way the import is marked `stopped` with that reason, the batch's rows
      are failed with it, and no order is written.
   6. Otherwise each row is checked against `create_order`'s rules: a real date written YYYY-MM-DD,
      not after today in UTC; a customer number; a product code; a whole quantity from 1 to 1,000.
      Then the company's own customers and products are looked up for the whole batch. Valid rows
      become orders (R9); the rest are failed with a reason.
   7. The finish check (R12).
5. **Acknowledge** the message. On an error that may pass, **retry** that message alone (R10).

**Rationale**:

- The company and person come only from the envelope, and the import must belong to both, so a
  message that names another company's import writes nothing anywhere.
- The role is read on every batch, never carried in the message (AGENTS.md: authority at run time).
- A stop is final: giving the person their rights back doesn't restart work they lost the right to
  start.
- Recording the stop and the failed rows writes only the company's own import records, which
  AGENTS.md asks for ("records a clear reason").

**Alternatives considered**: checking the role once per import (misses a removal mid-run); trusting
the role in the message (the problem AGENTS.md describes).

## R8. Never twice

**Decision**:

- Each batch locks its import's row first, so the batches of one import take turns.
- Under the lock it reads which of its row numbers are already recorded and handles only the rest.
- `import_rows` has the key `(org_id, import_id, row_number)`. A row's orders and its `import_rows`
  record are written in the same transaction, so both exist or neither does.
- The insert has no `ON CONFLICT DO NOTHING`. If the key ever clashed, the transaction would fail and
  roll back, orders included, and the message would be tried again and skip the row. A silently
  skipped record could never leave an extra order behind.
- Lock order: the import's row, then the company's order-number lock. `create_order` takes only the
  second, so nothing can wait in a circle.

**Rationale**: delivery is at least once (AGENTS.md: every consumer write must be idempotent). Import
ID plus row number is the key the README names.

**Alternatives considered**: a column on `orders` for the import and row (changes a step 5 table that
every order tool reads); an idempotency key on the message ID (a retried message keeps its ID, but a
re-sent one wouldn't).

## R9. Writing the orders

**Decision**: valid rows are written in bulk, the way `create_order` writes one:

- the same `LOCK_ORDER_NUMBERS` and `NEXT_ORDER_NUMBER` (imported from `src/sales/orders.ts`), with
  numbers handed out in row order;
- the starter (the envelope's person) as `created_by`;
- each line at the product's `list_price`;
- one `INSERT … SELECT FROM unnest(…)` for the orders, one for their lines and one for the
  `import_rows` records.

A batch takes about eight statements whatever its size.

**Rationale**: the same rules and the same records as `create_order`, in a fraction of the round
trips.

**Alternatives considered**: calling `createOrder` once per row (about 300 statements per batch, and
one failed statement would end the whole transaction).

## R10. What is tried again

**Decision**:

| What happened | Action |
| --- | --- |
| The company's database didn't answer (`DatabaseUnavailableError`), or Postgres said `40001` (serialization), `40P01` (deadlock), `55P03` (lock not available), `57014` (cancelled, a timeout), `53300` (too many connections) or a connection error (`08…`) | Retry this message |
| D1 or the tier lookup failed | Retry this message |
| Any other error (unknown) | Retry this message: it may pass, and the dead-letter queue ends it if not |
| A message that fails the schema, an unknown company, an import not in the company or not the person's, a `failed` import | Log, acknowledge, write nothing |
| A row that breaks a rule, or an unknown customer or product | Record the row as failed, acknowledge |
| The person was removed or demoted | Stop the import, record the rows as failed, acknowledge |

Retries wait 30 seconds after the first try, 2 minutes after the second and 5 minutes after the third
(`msg.retry({ delaySeconds })`). Each message is acknowledged or retried on its own
(`msg.ack()`, `msg.retry()`), so one failing batch doesn't send the others round again.

**Rationale**: a retry can only help with a problem that may pass. A problem in the data or the
rights would fail the same way every time.

**Alternatives considered**: `retryAll()` (repeats batches that already succeeded; harmless because
of R8, but wasteful); no delay (a database that is down for a minute would use all four tries in a
second).

## R11. The dead-letter queue

**Decision**: the dead-letter consumer checks the message, the company and the import as in R7, then
records every row of the batch that isn't recorded yet as failed: "couldn't be imported after 4
tries: the database didn't answer. Import this row again." It runs the finish check (R12). It writes
no order, so it doesn't re-check the person's role.

If it can't reach the database either, its own three retries follow. After those the message is
dropped, and that import stays `running`. This is a known limit for NOTES.md.

**Rationale**: every import must finish (User Story 5), and the admin must see which rows to import
again.

**Alternatives considered**: a time limit in the status tool ("unfinished after 24 hours"): more rules
for a case that needs the database to be down for many minutes.

## R12. Finishing exactly once

**Decision**: under the import's lock, after recording, count its `import_rows`. When the count
reaches `rows_total`, set `finished_at`, and the status becomes `finished` if it was `queued` or
`running`. A `stopped` import keeps its status and gets `finished_at` once its last row is recorded.
A `failed` import gets `finished_at` when it is marked failed.

**Rationale**: the lock means no two batches count at once, so exactly one sees the last row.

**Alternatives considered**: counters on the import row (one more thing to keep right on a retry);
counting outside the lock (two batches could each miss the other's rows and neither finish).

## R13. Reading the status

**Decision**: `get_import_status` reads in one read-only transaction:

- the import, matched on its ID **and** `created_by = ctx.userId`, or the caller's latest when no ID
  is given;
- the counts done and failed;
- the first 10 failed rows by row number;
- the failures counted by reason.

Another person's import, another company's (row-level security hides it) and an ID that doesn't
exist all get the same answer. Members may use it too: a demoted admin can still read their own
imports.

**Rationale**: the README says "the caller's own imports only". A small answer stays small however
many rows failed.

**Alternatives considered**: every import in the company for admins (wider than the README asks).

## R14. The tenant router for work with no request

**Decision**:

- `withTenant` uses only the company, the tier and the request ID, so its parameter becomes
  `Pick<TenantContext, "orgId" | "tier" | "requestId">`. This is a type-only change, and every
  caller still passes a full context.
- The consumer builds that from the envelope and `resolveTier`. The envelope's request ID goes on
  every log line, so a batch can be traced to the tool call that queued it.

**Rationale**: the consumer has no token and no role to put in a full context. Making up a role would
blur the one rule that matters here: the role read from D1 just before the write decides.

**Alternatives considered**: a second router function (two ways to open a tenant transaction); the
tier in the envelope (the README's envelope is company, person and request, and a tier can change).

## R15. Testing

**Decision**:

- **Pure units**: the parser, the batches and their size, the row rules, and the retry choice and
  delays.
- **The consumer**, in the Workers runtime: call the Worker's `queue` handler with
  `createMessageBatch` and read `getQueueResult` (acknowledged or retried, per message). Then check
  the database.
- **Failures**: an unreachable database is a copy of `env` whose Hyperdrive binding points at a
  closed port, as step 7's database-error tests do. D1 failing is a stub that throws.
- **Authority mid-run**: the test delivers batch 1, removes the person from the company in D1 (or
  makes them a member), delivers batch 2, then gives the rights back and delivers batch 3.
- **The tools**: the MCP test client, in both tiers (`describe.each`).
- **End to end**: one test imports through the tool and waits for the local queue (Miniflare's broker
  runs the Worker's `queue` handler) to finish the import. Every test that calls
  `bulk_import_orders` lives in one file and waits for its imports to finish, so no background
  write runs into another file.
- **A failing send**: `startImport` takes the send function, so a test can pass one that throws.
- **Cross-tenant**: new attempts in `test/tenancy/cross-tenant.test.ts`, and the two new tables in
  the shared table lists, so the data-matrix, connector-role and row-level-security tests cover them.

**Rationale**: deliveries in tests are deterministic only when the test makes them. The one
end-to-end test proves that the same Worker consumes the queue.

**Alternatives considered**: driving every test through the local broker (timing-dependent);
removing the consumer from the test config (then nothing would prove it runs).

## R16. Going live on the free plans

**Decision**: step 12 goes on the second free Cloudflare account, beside step 11, with its own D1
database, KV namespace, two Hyperdrive configurations and two queues
(`npx wrangler queues create <name>`). Neon is at 10 of 10 branches. The branch `step-12` needs room,
made as `docs/costs-and-cleanup.md` says (delete a branch no step needs, with the learner's yes, or
use a second Neon project). The live check finds the two queues in the dashboard and records where
they are, with the date, as step 11 did for its objects.

**Rationale**: the bootcamp asks for one Worker, one sign-in database and one branch per step.

**Alternatives considered**: sharing step 11's resources (AGENTS.md forbids it; a shared queue would
let one step take another's messages).
