# Implementation Plan: Step 06 Production Data Tools on Neon

**Branch**: `main` (no feature branch) | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/step-06-neon-production/spec.md`

## Summary

Step 06 copies step 05's server into `step-06-neon-production/` and makes its sales data
production-ready. Sign-in on D1 stays as it is.

- **The connection**: the Worker reaches Neon only through a Hyperdrive configuration with
  caching off, as a new connector role, `stockroom_app`, that can't bypass row-level security.
  The server's settings hold no connection string. Locally, the same binding reaches the
  `step-06-dev` branch from a git-ignored file.
- **The rules**: migration `0010` forces row-level security on the eight tables that hold company
  rows, with one policy per table for every account, on reads and writes. One helper,
  `forTenant`, opens each tool call's transaction and sets the company with `set_config(..., $1,
  true)`, so the setting ends with the transaction.
- **The tools**: `list_orders` (filters and signed, stable page markers), `get_sales_summary`
  (reusing step 05's queries) and `create_order` (one transaction, catalog prices, the company's
  next number under a lock, the creator recorded). Step 05's three tools carry over, now through
  the helper.
- **The proof**: a data matrix, run as the connector and as a no-bypass account with every row
  right, and a query check that compares each tool's answers with the rules on and off. Three bugs
  are planted by hand to show which check catches which.
- **The deploy**: `learn-mcp-step-06`, with its own D1 database in eastern North America, on the
  `step-06` branch, with evidence that live calls went through Hyperdrive.

## Technical Context

**Language/Version**: TypeScript 7.0.2, strict, `noEmit`. Wrangler bundles the Worker. The scripts
run in Node 26, which strips TypeScript types itself.

**Primary Dependencies**: step 05's exact pins (`agents` 0.34.1, `@modelcontextprotocol/server` and
`@modelcontextprotocol/core` 2.4.0, `zod` 4.6.7, `better-auth`, `@better-auth/mcp`,
`@better-auth/oauth-provider` and `@better-auth/cimd` 1.7.29, `pg` 8.23.1). No new package:
Hyperdrive is a binding, and the page marker uses Web Crypto (research R1, R9).

**Dev Dependencies**: step 05's pins (`wrangler` 4.170.0, `typescript` 7.0.2, `@types/node`
26.6.11, `@types/pg` 8.23.1, `vitest` 5.1.2, `@cloudflare/vitest-plugin` 1.10.2,
`@modelcontextprotocol/client` 2.4.0, `auth` 1.7.29).

**Storage**:
- D1 `learn-mcp-step-06-auth` (`DB`), location hint `enam`: sign-in data only (research R18).
- Neon project `learn-mcp` (`aws-us-east-1`, Postgres 18.7), database `neondb`:
  - `step-06` (from `step-05`) for the live server, reached through Hyperdrive
  - `step-06-dev` (from `step-06`) for local work
- Hyperdrive `learn-mcp-step-06` (`HYPERDRIVE`): the `step-06` branch's direct host, as
  `stockroom_app`, caching off (research R2).

**Testing**:
- Vitest in workerd. The global setup starts a throwaway local Postgres 18 on `127.0.0.1:54330`,
  in its own folder, and makes the test roles (research R22).
- Miniflare binds `HYPERDRIVE` to that server as `stockroom_app` (research R4).
- The MCP Inspector, locally.
- claude.ai and ChatGPT on the live server, `wrangler tail`, `pg_stat_activity` and the
  Hyperdrive dashboard (research R17).

**Target Platform**: Cloudflare Workers, free plan, at `learn-mcp-step-06.yaseen-fde.workers.dev`

**Project Type**: a single Worker project, with the step folder as its root

**Performance Goals** (SC-009):
- While Neon is awake, 95% of tool calls answer within 1 s from claude.ai (Ashburn) and within 3 s
  from ChatGPT (Singapore), measured on the server.
- Each caller's median is below its step 05 median for the same tool.
- After an idle period, the first call answers within 5 s.
- A call costs three statements around its queries: `BEGIN`, `set_config` and `COMMIT`. The
  timeout is a role setting, not a statement (research R1).

**Constraints**:
- No data in memory between requests: one `pg.Client` per tool call, on Hyperdrive's pool.
- `compatibility_date` is `2026-12-05`, with no `nodejs_compat` flag, as AGENTS.md says.
- Workers Free allows 10 ms of CPU. Steps 04 and 05 already run over it without failing. This step
  measures it again.
- Neon Free: 10 branches per project. This step brings the project to 5.
- Hyperdrive on Workers Free: 100,000 queries a day, about 20 origin connections, 60 s per query
  (research R21).
- No secret in git, chat, specs, NOTES.md, screenshots or logs.

**Scale/Scope**: demo level: one demo company (200 orders, 400 lines), two test companies, the test
accounts' copies, and a generated company with more than 1,000 orders in one test (SC-003).

No NEEDS CLARIFICATION remains; see [research.md](./research.md).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- [x] G1 ✅ The scope is the README's build, as the spec sets it out (I, II):
  - Hyperdrive with caching off, and a least-privilege connector role made in a migration with
    `NOBYPASSRLS` and a test of it
  - `list_orders` and `get_sales_summary` with pages, and `create_order` in one transaction
  - row-level security forced on every table that holds company rows, one helper per transaction,
    the lesson 19.10 gaps, the data matrix, the planted bugs
  - the deploy on the `step-06` branch, the client checks, and NOTES.md

  The additions are justified in research: the signed page marker (R9), the test-only roles (R5,
  R14, R22) and the retired reader (R13). Only new files go under `step-06-neon-production/` and
  `specs/step-06-neon-production/`. The step's `README.md` is untouched, and its Practice questions
  were not read.
- [x] G2 ✅ Tenant isolation is designed (III):
  - The company comes only from the token, through step 05's guard and identity.
  - Every query still binds it as `$1`, and the keys still carry it.
  - Row-level security is forced on all eight tables, with `USING` and `WITH CHECK` on
    `current_setting('app.tenant_id', true)`, and the company is set per transaction by one
    helper (`setCompany` in `db/tenant.ts`, called by `forTenant` and the seed).
  - The connector role has no `BYPASSRLS`, and Hyperdrive caching is off.
  - "Not found" is identical for missing and other-company rows.
  - The tests: `data-matrix.test.ts` (SC-005), `query-check.test.ts` (FR-027),
    `row-level-security.test.ts` (SC-008), `connector-role.test.ts` (SC-007) and the copied
    `sales-isolation.test.ts`.
- [x] G3 ✅ Secrets (IV):
  - The connector's password lives only in the Hyperdrive configuration (live) and in the
    git-ignored `.env` (dev). The server has no `DATABASE_URL` secret at all.
  - `BETTER_AUTH_SECRET` goes through `.dev.vars` and `wrangler secret put`, as in step 05.
  - The owner URLs live only in `.env` and `.env.live`.
  - The scripts never print a URL or a password. Wrangler's output is captured and masked.
  - The tests use trust login on a throwaway local server.
  - The repository gets `.dev.vars.example` and `.env.example`, with placeholders only.
- [x] G4 ✅ Every check is mapped (V):
  - FR-001, FR-002, FR-029, SC-010 → the copied sign-in, role, tool and isolation tests, and the
    live check of steps 01 to 05
  - FR-004, FR-005, FR-009, FR-025 (rights, functions, views, `TRUNCATE`), SC-007 →
    `connector-role.test.ts`
  - FR-006, FR-007 → `hyperdrive-binding.test.ts` locally, and research R17's evidence live
  - FR-008 → `connector-password.test.ts` (the script's core in `db/connector.ts`), and the runs on
    both branches
  - FR-010 to FR-012, FR-014, SC-001, SC-003 → `list-orders.test.ts`, `page-marker.test.ts`
  - FR-013, FR-014, SC-002, SC-003 → `sales-summary.test.ts`
  - FR-015 to FR-019, SC-004 → `create-order.test.ts`
  - FR-020, FR-030, SC-014 → `contract.test.ts`, `capabilities.test.ts`
  - FR-021 to FR-023, SC-008 → `row-level-security.test.ts`
  - FR-024, FR-031, SC-013 → `seed.test.ts`, `migrations.test.ts`, and the live migration output
  - FR-025 (no rows in logs) → `db-errors.test.ts`; (caching off) → `wrangler hyperdrive get`
  - FR-026, SC-005 → `data-matrix.test.ts`
  - FR-027 → `query-check.test.ts`
  - FR-028, SC-006 → the three planted bugs, recorded in NOTES.md
  - FR-032, FR-033, SC-009, SC-012 → the live checks in quickstart.md
  - FR-034 → NOTES.md, at the end-of-step review
  - FR-035, SC-011 → the secret scan before the commit
- [x] G5 ✅ The stack complies (VI):
  - `createMcpHandler`, SDK v2, Zod 4 `z.object` for every input and output, correct annotations
  - Hyperdrive and row-level security arrive in step 6, as the constitution places them
  - `pg` through Hyperdrive, Neon for business data, D1 for sign-in only
  - no `McpAgent`, sessions, Sampling or prompts
- [x] G6 ✅ The step is isolated (VII): its own folder, lockfile and config, the Worker
  `learn-mcp-step-06`, the D1 database `learn-mcp-step-06-auth`, the Neon branches `step-06` and
  `step-06-dev`, the Hyperdrive configuration `learn-mcp-step-06`, and its own test server folder
  and port. Nothing is imported from step 05.
- [x] G7 ✅ Human in the loop (I):
  - Claude doesn't commit, tag or push unless the learner asks in their own words.
  - These each wait for the learner's yes: creating the D1 database and the Hyperdrive
    configuration (asked again before each, as the learner wanted), the remote D1 migrations, the
    secret, the live migrations, the connector password on `step-06`, the live seed and the deploy.
  - The fork sync and the two Neon branches were approved on 2026-12-05 ("Haan, dono kar do").

**Skipped on purpose**: `update-agent-context.ps1`, because it rewrites the bootcamp-owned
`CLAUDE.md` (II).

**Post-design re-check (after Phase 1)**: ✅ All seven gates still pass. The design adds:
- one D1 database and one Hyperdrive configuration, both waiting for the learner's yes
- two Neon branches, approved and made
- four migrations, three tools, one script, and no new package
- no import from another step

Claims checked in docs, packages or a spike, not assumed:
- Hyperdrive: transaction-mode pooling with a reset before reuse, `SET` inside a transaction,
  transaction-level advisory locks, node-postgres prepared statements, the direct host for Neon,
  `--caching-disabled`, `require` validating certificates, the local environment variable and its
  TLS support, and the `application_name` it shows (Cloudflare docs, through Context7).
- Miniflare 5.20261129.0-beta has a `hyperdrives` option (the installed package).
- Wrangler's D1 location hints include `enam` (Cloudflare docs).
- On this Neon project: the owner bypasses row-level security; a SQL-made role doesn't; a forced
  policy refuses another company's row with `42501`; the owner can revoke its own `TRUNCATE`; the
  company setting is `NULL`, then `''`, when not set (spike, rolled back).

## Project Structure

### Documentation (this feature)

```text
specs/step-06-neon-production/
├── spec.md
├── plan.md              # this file
├── research.md          # R1 to R23, and the spike's results
├── data-model.md        # the changed orders table, the policies, the roles, the migrations
├── quickstart.md        # setup, run, test, planted bugs, deploy, live checks
├── contracts/
│   ├── mcp-tools.md     # the seven tools' annotations; the three new tools in full; errors
│   └── db-scripts.md    # migrate, connector-password, seed
├── checklists/requirements.md
└── tasks.md             # made by /sp.tasks
```

### Source Code (step folder is the project root)

```text
step-06-neon-production/
├── wrangler.jsonc           # learn-mcp-step-06; D1 learn-mcp-step-06-auth; hyperdrive HYPERDRIVE; BETTER_AUTH_URL
├── package.json             # db:connector replaces db:reader
├── tsconfig.json            # copied
├── vitest.config.ts         # HYPERDRIVE bound to the local test server as stockroom_app; owner and matrix URLs
├── worker-configuration.d.ts  # from `wrangler types`: HYPERDRIVE, no DATABASE_URL
├── .dev.vars.example        # BETTER_AUTH_SECRET, BETTER_AUTH_URL placeholders
├── .env.example             # DATABASE_OWNER_URL and the local Hyperdrive line, placeholders
├── migrations/              # D1 sign-in migrations, copied
├── db/
│   ├── migrations/          # 0001 to 0006 copied unchanged; 0007 to 0010 new
│   ├── runner.ts            # copied
│   ├── mask.ts              # copied
│   ├── tenant.ts            # new: setCompany, the only set_config
│   ├── connector.ts         # new: the password statement, the local URL, the .env line (no Node APIs)
│   └── seed.ts              # changed: temporary tables, the company set twice
├── scripts/
│   ├── connector-password.ts  # new, replaces reader-password.ts
│   └── migrate.ts, seed.ts, owner-url.ts, migration-files.ts, sample-data-plan.ts, generate-sample-data.ts  # copied
├── src/
│   ├── auth/                # unchanged
│   ├── sales/
│   │   ├── db.ts            # forTenant and runInTenantTransaction, in place of withReadOnly
│   │   ├── periods.ts       # + the date checks for list_orders and create_order
│   │   ├── questions.ts     # + the summary's product, customer and period-total queries
│   │   ├── orders.ts        # new: list_orders' query, create_order's steps
│   │   ├── page-marker.ts   # new: the signed marker
│   │   └── schema-info.ts, compare.ts  # unchanged queries
│   ├── tools/
│   │   ├── list-orders.ts, get-sales-summary.ts, create-order.ts  # new
│   │   ├── describe-schema.ts, answer-business-question.ts, compare-designs.ts  # through forTenant
│   │   ├── list-company-members.ts  # unchanged
│   │   └── results.ts
│   ├── index.ts, server.ts  # step 06's name; seven tools
│   └── tenant.ts            # unchanged
└── test/
    ├── global-setup.ts      # port 54330, its own folder, the roles stockroom_owner and matrix_writer
    ├── fixtures/sales.ts    # + company B's customer 9
    ├── helpers/             # + clients as the owner and as matrix_writer
    └── *.test.ts            # listed in G4; read-only.test.ts gives way to connector-role.test.ts,
                             # and db-connect.test.ts stays for the owner's socket path
```

**Structure Decision**: the step folder is the project root, as in steps 01 to 05. The Worker's
database code stays in `src/sales/`, and the code shared with the scripts stays in `db/`, with no
Node APIs, so the tests run it in workerd.

## Design Notes

### A tool call

1. Step 05's guard checks the token, re-reads the role from D1, and passes the identity on.
2. Zod checks the input. A bad input is refused here, before any database work.
3. `forTenant({ connectionString: env.HYPERDRIVE.connectionString, orgId: identity.orgId, mode }, work)`:
   - opens a `pg.Client` on Hyperdrive, with the `error` listener and no `application_name`
   - `BEGIN READ ONLY` (read tools) or `BEGIN` (`create_order`)
   - `setCompany`: `SELECT set_config('app.tenant_id', $1, true)`
   - the tool's fixed queries, with the company as `$1`
   - `COMMIT`, and `end()` in a `finally`
4. The tool shapes the rows and returns a short text and `structuredContent`.
5. A connection failure becomes step 05's retryable error with a reference. The log line starts with
   the company, holds no rows, and masks any URL.

`runInTenantTransaction(client, ctx, work)` is the part between connect and end, so the
SC-008 test can run 100 calls on one connection.

### Recording an order

One `BEGIN` … `COMMIT` in `forTenant`:
1. `pg_advisory_xact_lock(<orders key>, hashtext($1))`
2. the customer by number
3. the product codes
4. `coalesce(max(order_id), 0) + 1`
5. `INSERT` the order, with `created_by`
6. `INSERT … SELECT` the lines from `products`

If step 2 or 3 finds nothing, the tool rolls back and returns the "not found" error. The lock ends
with the transaction, before Hyperdrive reuses the connection (research R8, R12).

### Three layers, then four

Step 05 checked the company in the token, in every `WHERE org_id = $1` and in every key. Step 06
adds the database's own rules, so a query that forgets its filter, or runs without the helper, still
can't reach another company. The query check exists because the rules would otherwise hide a
missing filter (research R15).

### The order of the live setup

1. D1 created (`enam`) and migrated, and `BETTER_AUTH_SECRET` set.
2. `.env.live`, then `db:migrate:live`, which makes `stockroom_app` on `step-06`.
3. `db:connector:live` gives it a password, then creates the Hyperdrive configuration, which tries
   that login first. Its ID goes into `wrangler.jsonc`.
4. Deploy, sign up a test account, and seed its company.

Each step waits for the learner's yes.

### Known limits, for NOTES.md

- On Neon, `neondb_owner` has `BYPASSRLS` through `neon_superuser`, so `FORCE` doesn't hold the
  owner there. Only the owner's scripts use it, from the learner's computer (research R5).
- The owner revoked its own `TRUNCATE`, and could grant it back (research R7).
- If `db:connector:live` changes the password but Hyperdrive's update fails, the live server can't
  reach Neon until the script runs again (research R20).
- Wrangler's arguments, including the new password, are visible to the learner's own programs while
  it runs (research R20).

## Spec Amendments

Two Assumptions were updated with what the plan found:
- **The fork sync** happened on 2026-12-05, after the learner's yes: a local merge commit, pushed
  only with step 06 and only if the learner asks.
- **Neon's owner bypasses the rules**: recorded, with how the seed and the tests handle it.

## Complexity Tracking

No gate is violated. One difference from AGENTS.md is recorded:

| Difference | Why | Simpler alternative rejected because |
| --- | --- | --- |
| No temporary `DATABASE_URL` secret, which AGENTS.md lets step 6 use before Hyperdrive | The server uses Hyperdrive from its first deploy, so it ends where AGENTS.md ends, without a secret to delete | Setting and deleting a secret holding a connection string adds a step that can leak, for no gain |
