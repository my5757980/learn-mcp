# Implementation Plan: Step 12 Background Work with Queues

**Branch**: `main` (no feature branch) | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/step-12-queues/spec.md`

## Summary

Step 12 copies step 11's multi-tenant server and adds bulk order imports that run in the background
on Cloudflare Queues, in the same Worker that serves `/mcp`.

**Starting an import** (`bulk_import_orders`, admins only):

- The tool checks the step 11 change limit, the role, the CSV's header, its rows (1 to 1,000) and
  the size of its batches (research R4 to R6).
- It saves a new import in Neon as `queued`, with a UUID as its ID.
- It sends the rows in batches of 50 with one `sendBatch`. Each message carries the step 7 tenant
  envelope (company, person, request), the import ID and its rows with their line numbers.
- It answers at once with the import ID.

**Writing the batches** (the Worker's `queue` handler, one message at a time):

- It takes the company and person only from the envelope, and the import must belong to both.
- **Authority at run time**: it reads the person's current role from D1 right before each batch's
  write transaction. A person no longer a member, or no longer an admin, stops the import for good,
  with the reason recorded and nothing written (research R7).
- It checks each row against `create_order`'s rules and the company's own customers and products,
  then writes the valid rows as orders the way `create_order` does, in bulk, under row-level security
  through `withTenant` (research R9).
- **Never twice**: the batch locks its import's row, skips rows already recorded, and records each
  row once, keyed by import ID and row number, in the same transaction as its order (research R8).
- **Retries**: only problems that may pass are retried, with delays of 30 seconds, 2 minutes and 5
  minutes (research R10). After four tries the dead-letter queue's consumer marks the rows failed, so
  the import finishes (research R11).

**Checking** (`get_import_status`): the caller's own imports only, with counts, the first 10 failed
rows and failures counted by reason (research R13).

**New in Neon**: two tables, `imports` and `import_rows`, in every tenant database, under forced
row-level security (data-model.md). No new npm package.

## Technical Context

- **Language/Version**: TypeScript 7 (type check only), Node 26 for the scripts (unchanged).
- **Primary Dependencies**: as step 11. No new package:
  - the queue binding and `MessageBatch` types come from `wrangler types`;
  - the tests use `createMessageBatch`, `getQueueResult` and `createExecutionContext` from
    `cloudflare:test` (`@cloudflare/vitest-plugin` 1.10.2).
- **Storage**:
  - as step 11 (D1 for sign-in, KV for the cache, Neon through Hyperdrive in two tiers, the
    `UserState` Durable Objects);
  - Neon migration `0016_order_imports.sql`: `imports` and `import_rows`;
  - two queues: `learn-mcp-step-12-order-imports` and its dead-letter queue.
- **Testing**: Vitest 5.1.2 with `@cloudflare/vitest-plugin` in the Workers runtime. The consumer is
  tested by calling the Worker's `queue` handler; one test lets the local queue run an import end to
  end (research R15).
- **Target Platform**: Cloudflare Workers (`learn-mcp-step-12`) on the Workers Free plan, on the
  second free account; claude.ai, Claude Desktop and ChatGPT.
- **Project Type**: a remote MCP server (one Worker) with one Durable Object class, one queue
  producer and two queue consumers.
- **Performance Goals**:
  - The tool answers in under 5 seconds for 1,000 rows (SC-001): parsing plus one insert and one
    send.
  - A batch takes about eight statements in one transaction (research R9).
  - A 1,000-row import finishes in well under a minute with one consumer (SC-004 allows 5 minutes).
- **Constraints**:
  - Workers Free: 10 ms of CPU per invocation, 50 subrequests (1,000 to Cloudflare services).
  - Queues Free: 10,000 operations a day, 24-hour retention, 256 KB per send (research R1).
  - About 0.5 GB of free memory here, so tests run one file at a time.
  - Neon is at 10 of 10 branches (research R16).
- **Scale/Scope**: two tools, one queue handler for two queues, two tables, two companies in two
  tiers.

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - Every story maps to the README's build prompts, testing targets and submission checklist.
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - One new path outside the step folder, not bootcamp-owned: the CI workflow in
    `.github/workflows/`.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - **The design**:
    - Every message carries the envelope from `envelopeFor(ctx)`. The consumer takes the company
      and person only from it, and opens the transaction for that company only, so row-level
      security hides every other company's import, customers and products.
    - The import must exist in that company and have been started by that person, or nothing is
      written.
    - The role is read from D1 before every batch, never carried in a message.
    - Both tools take strict inputs, so `org_id` or `user_id` is refused. The status tool matches
      `created_by` as well as the company.
    - The two new tables have forced row-level security and the company in every key.
  - **The tests**:
    - `test/tenancy/cross-tenant.test.ts`: a batch naming another company's import writes nothing
      anywhere; another company's import ID gets the not-found answer; another company's customers
      and products fail as unknown. Both directions, both tiers.
    - `test/imports/authority.test.ts`: removal and demotion mid-import.
    - `test/strict-inputs.test.ts`: both tools refuse `org_id` and `user_id`.
    - The data-matrix, row-level-security and connector-role tests, through the shared table lists.
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅ Messages hold no token or
  secret. The queues need no secret. The example files keep their placeholders.
- [x] **G4 Every Testing target maps to a test or a manual check.** ✅
  - Valid and invalid rows, idempotent retries, the dead-letter queue, authority at run time,
    tenant isolation: the test files above and in quickstart section 2.
  - claude.ai and ChatGPT with an import and its failed rows: quickstart section 5.
  - The dashboard location: quickstart section 5, recorded in NOTES.md with the date.
- [x] **G5 Stack and spec comply.** ✅
  - `createMcpHandler`, SDK v2, Zod 4 strict objects, MCP 2026-07-28.
  - Queues are defined and bound in the Worker that serves `/mcp` and driven from an MCP tool, as
    AGENTS.md asks. Every consumer write is idempotent, with a dead-letter queue.
  - Nothing is kept in Worker memory between requests or deliveries.
- [x] **G6 The step is isolated.** ✅
  - Its own folder, Worker, D1 database, KV namespace, Neon branch, two Hyperdrive configurations,
    Durable Object namespace, test cluster and two queues (a queue has one consumer).
  - Step 11 keeps all of its own.
- [x] **G7 Human in the loop.** ✅
  - Claude doesn't commit or push unless the learner asks for this step.
  - Making room under the free limits is the learner's choice. The resources, the secret, the
    deploy and anything on the live branch wait for one yes.

**Re-check after Phase 1**: still ✅ on all seven.

- No new npm package. One Neon migration, applied to every tenant database.
- The connector role gains only what the import tables need (data-model.md).

## Project Structure

### Documentation (this feature)

```text
specs/step-12-queues/
├── plan.md              # this file
├── research.md          # R1 to R16
├── data-model.md        # the two tables, the states, the reasons, the message
├── quickstart.md        # setup, tests, live setup and checks
├── contracts/
│   ├── mcp-tools.md          # bulk_import_orders and get_import_status
│   └── order-import-queue.md # queue settings, the message, what the consumers do
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (the step folder is the project root)

```text
step-12-queues/
├── db/migrations/0016_order_imports.sql   # imports, import_rows, row-level security, grants
├── src/
│   ├── index.ts                    # adds the queue handler
│   ├── server.ts                   # registers the two tools
│   ├── imports/
│   │   ├── csv.ts                  # the parser: header, rows, problems (pure)
│   │   ├── message.ts              # the message schema, batches of 50, their size (pure)
│   │   ├── rows.ts                 # create_order's rules for one row, the reasons (pure)
│   │   ├── retry.ts                # what may pass, the delays (pure)
│   │   ├── queue-names.ts          # the queue names and tries, checked against wrangler.jsonc
│   │   ├── store.ts                # the SQL: save, fail, apply a batch, give up, read status
│   │   └── consumer.ts             # the two consumers: checks, authority, ack or retry, logs
│   ├── tenancy/router.ts           # withTenant takes only company, tier and request (type only)
│   ├── sales/schema-info.ts        # the two tables in describe_schema's row counts
│   └── tools/
│       ├── bulk-import-orders.ts   # startImport(ctx, env, csv, send)
│       └── get-import-status.ts
├── test/
│   ├── imports/
│   │   ├── csv.test.ts, message.test.ts, rows.test.ts, retry.test.ts
│   │   ├── consumer.test.ts        # both tiers
│   │   └── authority.test.ts       # removal and demotion mid-import
│   ├── build/queue-config.test.ts  # Node: wrangler.jsonc matches queue-names.ts
│   ├── bulk-import-orders.test.ts  # the tool, and one import end to end on the local queue
│   ├── get-import-status.test.ts
│   ├── tenancy/cross-tenant.test.ts  # new attempts
│   ├── strict-inputs.test.ts         # the two tools
│   ├── helpers/company-tables.ts     # the two tables
│   └── connector-role.test.ts        # the two tables
├── wrangler.jsonc                  # the queues; step-12 names; compatibility_date
└── NOTES.md
```

**Structure Decision**: the import code gets its own folder, `src/imports/`, as step 11's state code
got `src/state/`. The pure parts (parser, message, rows, retry) are kept apart from the parts that
touch the database or the queue, so most rules are tested without either.

## Risks

- **CPU on the Free plan** (10 ms per run): a delivery of 5 messages does little but wait on the
  database. The live check reads the consumer's CPU time in the dashboard. If it comes near the
  limit, `max_batch_size` goes down; that is a configuration change only.
- **The local queue in tests**: if the plugin's local queue doesn't run the consumer, the end-to-end
  test moves to `wrangler dev`, and the direct-delivery tests still cover every rule.
- **Neon branch room**: the live branch waits for the learner's choice of what to delete or a second
  project (research R16).

## Changed while building

- **The full step 11 run came late** (T005): free memory held it back, so the step 11 test files ran
  after Phases 2 to 8, with step 12 in place, in shards with a memory check before each.
- **The authority and cross-tenant tests came after the code** (T028, T029): `applyBatch` already
  read the role, so those tests were never seen failing.
- **The learner deleted `step-07-dev`** (T049) in the Neon Console: Claude's attempt was refused by
  the permission system, and `docs/costs-and-cleanup.md` says the learner deletes a branch.
- **The connector password goes as one argument** (T051): the first live password began with "-",
  and Wrangler read `--origin-password <value>` as flags. `db/connector.ts` (steps 11 and 12) now
  passes `--origin-password=<value>`, with a test.
- **The role is read under the import's lock** (T059, Codex review): `applyBatch` takes a function
  that reads the role and calls it inside the transaction, after the lock and right before any
  write, instead of a role read before the transaction began.
- **The dashboard evidence came from the API** (T056): the dashboard didn't open in the browser
  Claude used, so the queues, their consumer settings and the CPU per run were read from Cloudflare's
  API, `wrangler queues info` and `wrangler tail`.

## Complexity Tracking

No constitution gate is violated, so nothing needs justifying here.

📋 Architectural decision detected: bulk imports on a queue, with a per-import lock and row records
for idempotency and a role re-check before every batch. Document reasoning and tradeoffs? Run
`/sp.adr order-imports-on-queues`.
