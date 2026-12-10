# Quickstart: Step 12 Background Work with Queues

Run every command in `step-12-queues/`. Secrets stay in the git-ignored `.dev.vars`, `.env`,
`.env.live` and `.env.test`.

## 1. Set up the copy

1. Copy step 11, following AGENTS.md "Copying a step":
   - skip `README.md`, `NOTES.md`, `node_modules/`, `.wrangler/`, `dist/` and `.dev.vars`;
   - rename `step-11` to `step-12` (the Worker, `package.json`, the server name, `BETTER_AUTH_URL`,
     the resource names);
   - set `compatibility_date` to the UTC day;
   - give the step its own test port (54336) and test cluster (`learn-mcp-step-12-pg`).
2. `npm install`, then `npm run typecheck`, then the step 11 tests one file at a time. All must pass
   before anything new is added (FR-002).

## 2. Build and test

1. Add the migration `db/migrations/0016_order_imports.sql`. The test setup applies every migration
   to both test databases (shared and Saffron's).
2. Add the queues to `wrangler.jsonc` ([contracts/order-import-queue.md](contracts/order-import-queue.md))
   and run `npx wrangler types`, so `Env` has `ORDER_IMPORTS`.
3. Build test first, as `tasks.md` orders it. Run one test file at a time, never two runs at once,
   and check free memory before each run.
4. The tests that matter most:
   - `test/imports/consumer.test.ts`: valid and invalid rows, three deliveries of one batch, a retry
     after the database didn't answer, the dead-letter queue, both tiers;
   - `test/imports/authority.test.ts`: the starter removed, then demoted, between batches;
   - `test/bulk-import-orders.test.ts`: the tool, and one import finished by the local queue;
   - `test/tenancy/cross-tenant.test.ts`: the new attempts.

## 3. Look before deploying

1. `npm run dev`, then the MCP Inspector on `http://localhost:8787/mcp`, signed in as a made-up admin.
2. Import the sample CSV below and ask for its status until it finishes. The local queue runs the
   batches in the same `wrangler dev` process.

Sample CSV (rows 4, 6 and 7 fail on purpose):

```csv
order_date,customer_id,product_code,quantity
2026-11-02,1,P-01,3
2026-11-03,2,P-02,1
2026-11-04,999999,P-01,2
2026-11-05,1,P-03,5
2027-01-05,2,P-01,1
2026-11-06,1,P-01,0
```

(The codes and customers must be the seed's. The live check picks real ones from `list_orders`.)

## 4. Live setup (after the learner's one yes)

On the second free Cloudflare account, beside step 11:

1. The Neon branch `step-12` from `step-11`, after making room as `docs/costs-and-cleanup.md` says.
   Then `npm run db:migrate:all:live` applies 0016 to every tenant database.
2. `npx wrangler d1 create learn-mcp-step-12-auth`, then the sign-in migrations with `--remote`.
3. The KV namespace and the two Hyperdrive configurations (`npm run db:connector:live`), with query
   caching off.
4. `npx wrangler queues create learn-mcp-step-12-order-imports` and
   `npx wrangler queues create learn-mcp-step-12-order-imports-dlq`.
5. The IDs into `wrangler.jsonc`; `npx wrangler secret put BETTER_AUTH_SECRET`; `npm run deploy`.
6. The made-up people and companies, as step 11 did (`db:seed:live`, `db:tenant:saffron:live`).

## 5. Check in Claude and ChatGPT

1. Run `npx wrangler tail` while checking.
2. In claude.ai, as a made-up admin: import the sample CSV (with real codes), then ask for its status
   until it finishes. Save `claude.png`, cropped of anything private.
3. The same in ChatGPT ("Allow once"). Save `chatgpt.png`.
4. As a made-up member: the import is refused.
5. In the dashboard: find the two queues, their consumer settings, and the consumer's CPU time per
   run. Write where they are, with the date, in NOTES.md.

## 6. NOTES.md

The live `/mcp` URL first. Then:

- the queue, its settings and the dead-letter queue;
- what is retried and what isn't, and why;
- how the consumer stays idempotent;
- queue or Workflow, and when each fits;
- where the queues are in the dashboard, with the date;
- how `bulk_import_orders` would change with MCP File Uploads: the client uploads the file through a
  pre-signed URL to R2, under an `org:<orgId>:` key; the tool takes the file's reference instead of
  its text; the model never sees the rows; the limits grow;
- the live checks and the known limits;
- the submission checklist;
- the Reflection, last, written by the learner.
