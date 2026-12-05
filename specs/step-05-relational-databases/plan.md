# Implementation Plan: Step 05 Relational Databases, a Sales Database in Third Normal Form

**Branch**: `main` (no feature branch) | **Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/step-05-relational-databases/spec.md`

## Summary

Step 05 copies step 04's signed-in server into `step-05-relational-databases/` and replaces the KV
notes with a sales database on Neon Postgres. Sign-in on D1 stays as it is.

- **The design**: six numbered migrations take a year of demo sales in three stages:
  - from a messy spreadsheet (`staging.flat_sales`)
  - through first normal form (`staging.sales_1nf`)
  - to the third-normal-form tables `customers`, `categories`, `products`, `orders` and
    `order_items`

  Every key carries the company. The price paid stays on each line on purpose.
- **The tools**: three read-only tools answer from this design: `describe_schema`,
  `answer_business_question` (ten fixed, parameterized questions) and `compare_designs` (flat
  against normalized).
- **The access**: the Worker connects per tool call, as a role that can only read, through Neon's
  pooler. The migrations, the seed and the role's password run from the learner's computer with
  the owner's URL, from git-ignored files.
- **The tests**: they run in workerd against a real, throwaway local Postgres that the run owns.
- **The deploy**: the step deploys as `learn-mcp-step-05`, with its own D1 database, on the fresh
  `step-05` branch.

## Technical Context

**Language/Version**: TypeScript 7.0.2, strict, `noEmit`. Wrangler bundles the Worker with
esbuild. The scripts run in Node 26, which strips TypeScript types itself (R5).

**Primary Dependencies**: step 04's exact pins (`agents` 0.34.1, `@modelcontextprotocol/server` and
`@modelcontextprotocol/core` 2.4.0, `zod` 4.6.7, `better-auth`, `@better-auth/mcp`,
`@better-auth/oauth-provider` and `@better-auth/cimd` 1.7.29), plus `pg` 8.23.1 (R2).

**Dev Dependencies**: step 04's pins (`wrangler` 4.170.0, `typescript` 7.0.2, `@types/node`
26.6.11, `vitest` 5.1.2, `@cloudflare/vitest-plugin` 1.10.2, `@modelcontextprotocol/client` 2.4.0,
`auth` 1.7.29), plus `@types/pg` 8.23.1.

**Storage**:
- D1 `learn-mcp-step-05-auth` (`DB`): sign-in data only, from step 04's two migrations.
- Neon project `learn-mcp` (`aws-us-east-1`, Postgres 18), database `neondb`:
  - branch `step-05` for the live server
  - branch `dev` for local work

  The schemas are `staging`, `public` and `meta` (data-model.md).
- No KV.

**Testing**:
- Vitest in workerd. The global setup runs in Node and starts a throwaway local Postgres 18
  cluster on `127.0.0.1:54329` (R6).
- The MCP Inspector, locally.
- claude.ai, Claude Desktop and ChatGPT, on the live server.
- `wrangler tail`, for the tool calls, the timings and the CPU.

**Target Platform**: Cloudflare Workers, free plan, at `learn-mcp-step-05.yaseen-fde.workers.dev`

**Project Type**: a single Worker project, with the step folder as its root

**Performance Goals** (SC-009):
- Once Neon is awake, 95% of tool calls answer within 3 s.
- The first call after an idle period answers within 10 s.
- Each call costs one pooled connection and one read-only transaction of one to three queries
  (R16).

**Constraints**:
- No data in memory between requests, so there is one `Client` per tool call.
- `compatibility_date` is `2026-12-05`, with no `nodejs_compat` flag, as AGENTS.md says.
- Workers Free allows 10 ms of CPU, and step 04 already runs over it without failing (median
  38 ms). This step keeps that known limit, and measures it again.
- Neon Free allows 10 branches per project. This step uses three: `main`, `step-05` and `dev`.
- D1: this is the second of the account's 10 free databases (checked on 2026-12-05: one exists).
- No secret in git, chat, specs, NOTES.md, screenshots or logs (R17).

**Scale/Scope**: demo level: one demo company (about 30 customers, 25 products, 200 orders and 400
lines), two test companies, and the test accounts' copies.

No NEEDS CLARIFICATION remains; see [research.md](./research.md).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- [x] G1 ✅ The scope is the README's build:
  - the Neon connection with `pg` and a secret
  - the migration runner and the numbered migrations
  - the flat table and its anomalies
  - the 1NF, 2NF and 3NF walkthrough, the price kept on purpose, and the company in every key
  - the seed, and the three read-only tools
  - the deploy on a fresh branch, the client checks, and NOTES.md

  Two small additions are justified in R4 and R5: the read-only role, and the runner's checksums.
  Only new files go under `step-05-relational-databases/` and `specs/step-05-relational-databases/`.
  The step's `README.md`, including its practice questions, is untouched (I, II).
- [x] G2 ✅ Tenant isolation is designed (III):
  - The company comes only from the token, through step 04's guard and `identityFrom`.
  - Every query binds it as `$1`.
  - Every primary and foreign key includes `org_id`, so a cross-company reference can't be stored.
  - No tool takes a company, a user or query text.
  - The tests: `sales-isolation.test.ts` (SC-005), `design.test.ts` (the cross-company foreign
    key, SC-003) and `contract.test.ts` (no such inputs, SC-007).
- [x] G3 ✅ Secrets (IV):
  - The reader URL lives only in `.dev.vars` and `wrangler secret put DATABASE_URL`.
  - The owner URLs live only in `.env` and `.env.live`, which `.gitignore` already covers.
  - The scripts never print a URL or a password.
  - Project creation used `--no-secrets`, and no Neon connector call returns a password.
  - The tests use trust login on a throwaway local server, with no password.
  - The repository gets `.dev.vars.example` and `.env.example`, with placeholders only.
- [x] G4 ✅ Every check is mapped (V):
  - FR-005, FR-013 and SC-001 → `migrations.test.ts`, `seed.test.ts`
  - FR-006 to FR-012, SC-002, SC-003 and SC-004 → `design.test.ts`
  - FR-014 and the database half of SC-007 → `read-only.test.ts`
  - FR-015 and SC-006 (describe) → `describe-schema.test.ts`
  - FR-016, FR-020, FR-021, FR-023 and SC-005 → `questions.test.ts`
  - FR-017 and SC-006 (compare) → `compare-designs.test.ts`
  - FR-008, FR-019 and SC-005 → `sales-isolation.test.ts`
  - FR-018, FR-019, FR-003 and the input half of SC-007 → `contract.test.ts`, `capabilities.test.ts`
  - FR-024, FR-025 and SC-008 → `db-errors.test.ts`
  - FR-001, FR-002 and SC-011 → step 04's sign-in, consent, role and security tests, kept
  - FR-026 → the secret scan before the commit
  - FR-028, FR-029, SC-009 and SC-010 → the live checks with `wrangler tail`, and the step 01 to
    04 URLs
  - FR-030, FR-031 and SC-012 → NOTES.md, at the end-of-step review
- [x] G5 ✅ The stack complies (VI):
  - `createMcpHandler`, SDK v2, and Zod 4 `z.object` for every input and output
  - the tool annotations set
  - `pg` as the README names it
  - Neon Postgres for business data, and D1 for sign-in only
  - Vitest with the Workers plugin
  - no `McpAgent`, sessions, Sampling or prompts
- [x] G6 ✅ The step is isolated (VII): its own folder, lockfile and config, the Worker
  `learn-mcp-step-05`, the D1 database `learn-mcp-step-05-auth` and the Neon branch `step-05`.
  Nothing is imported from step 04.
- [x] G7 ✅ Human in the loop (I):
  - Claude doesn't commit, tag or push unless the learner asks in their own words.
  - These each wait for the learner's yes: creating the D1 database, applying the remote
    migrations, setting the secrets, running the live migrations and seed, and deploying.
  - The Neon project and branches were approved on 2026-12-05 ("haaa"), with the CLI authorized
    in the learner's browser.

**Skipped on purpose**: `update-agent-context.ps1`, because it rewrites the bootcamp-owned
`CLAUDE.md` (II).

**Post-design re-check (after Phase 1)**: ✅ All seven gates still pass. The design adds:
- one D1 database and one Neon project with two branches, all approved
- two secrets, never committed
- three tools, six migrations and four scripts
- no import from another step

Claims checked in docs, tools or a spike, not assumed:
- Node.js compatibility is on by default from 2026-08-04 (Cloudflare docs).
- SQL-created Neon roles aren't members of `neon_superuser`, and need 60 bits of password entropy
  (Neon docs).
- `pg` needs an `error` listener for drops (pg docs).
- Miniflare connects a Worker to a TCP server on `127.0.0.1` (workers-sdk tests).
- A local Postgres 18 cluster starts from `initdb` in 25 s and refuses writes to a SELECT-only role
  (spike).
- `neonctl --no-secrets` keeps passwords out of its output.

## Project Structure

### Documentation (this feature)

```text
specs/step-05-relational-databases/
├── spec.md
├── plan.md              # this file
├── research.md          # R1 to R19
├── data-model.md        # schemas, tables, keys, rules, the reader role, the ER diagram
├── quickstart.md        # setup, run, test, deploy, live checks
├── contracts/
│   ├── mcp-tools.md     # the three tools: inputs, outputs, annotations, errors
│   └── db-scripts.md    # migrate, reader-password, seed, generate-sample-data
├── checklists/requirements.md
└── tasks.md             # made by /sp.tasks
```

### Source Code (step folder is the project root)

```text
step-05-relational-databases/
├── wrangler.jsonc           # learn-mcp-step-05; D1 learn-mcp-step-05-auth; no KV; BETTER_AUTH_URL
├── package.json             # + pg; db:migrate, db:reader, db:seed (and :live)
├── tsconfig.json            # + allowImportingTsExtensions, for db/ and scripts/
├── vitest.config.ts         # + globalSetup and the test DATABASE_URL (reader, local)
├── .dev.vars.example        # BETTER_AUTH_SECRET, DATABASE_URL placeholders
├── .env.example             # DATABASE_OWNER_URL placeholder
├── migrations/              # D1 sign-in migrations, copied from step 04
├── db/
│   ├── migrations/          # 0001_staging_flat_sales.sql … 0006_reader_role.sql
│   ├── runner.ts            # the migration runner's core (no Node APIs)
│   └── seed.ts              # the seed's core (no Node APIs)
├── scripts/
│   ├── migrate.ts           # Node: reads db/migrations, calls db/runner.ts
│   ├── seed.ts              # Node: checks the ID, calls db/seed.ts
│   ├── reader-password.ts   # Node: sets the reader's password, writes .dev.vars or the secret
│   └── generate-sample-data.ts  # Node: wrote 0001 once, refuses to overwrite it
├── src/
│   ├── auth/                # unchanged from step 04
│   ├── sales/
│   │   ├── db.ts            # one Client per call, read-only transaction, error mapping
│   │   ├── periods.ts       # YYYY-MM months to a date range
│   │   ├── questions.ts     # the ten fixed queries
│   │   ├── schema-info.ts   # describe_schema's catalog queries
│   │   └── compare.ts       # compare_designs' flat queries and differences
│   ├── tools/
│   │   ├── describe-schema.ts
│   │   ├── answer-business-question.ts
│   │   ├── compare-designs.ts
│   │   ├── list-company-members.ts   # unchanged
│   │   └── results.ts
│   ├── index.ts             # step 04's, without notes
│   ├── server.ts            # tools only: the three sales tools and list_company_members
│   └── tenant.ts            # identity and the safe ID pattern; the note-key helpers removed
└── test/
    ├── global-setup.ts      # Node: local Postgres, migrations, reader role, test companies
    ├── fixtures/sales.ts    # two test companies' rows, and their answers worked out by hand
    ├── helpers/             # step 04's helpers, plus pg.ts (owner client for setup and rules tests)
    └── *.test.ts            # listed in G4
```

**Structure Decision**: The step folder is the project root, as in steps 01 to 04. Two migration
folders sit side by side: `migrations/` for D1 sign-in, through Wrangler, and `db/migrations/` for
Neon business data, through this step's runner. NOTES.md explains why.

## Design Notes

### A tool call

1. Step 04's guard checks the token, re-reads the role from D1, and passes the identity to
   `createServer(identity)`.
2. Zod checks the tool's input. A bad input is refused here, before any database work.
3. `src/sales/db.ts` does the database work:
   - It opens a `Client` on `env.DATABASE_URL`, the reader through the pooler, and attaches the
     `error` listener.
   - It runs `BEGIN READ ONLY` and `SET LOCAL statement_timeout = '5s'`.
   - It runs the fixed query, with `[identity.orgId, …]` as values.
   - It commits, and runs `end()` in a `finally`.
4. The tool shapes the rows: money as strings and dates as `YYYY-MM-DD`. It returns a short text
   and `structuredContent`.
5. A connection failure becomes the retryable error with a reference. The log line starts with
   the company, and any URL in it is masked.

### Changing the database

`npm run db:migrate` runs on the learner's computer:
1. It takes the advisory lock, and checks each file's checksum against `meta.schema_migrations`.
2. Each new file runs in a transaction, together with its record.
3. `npm run db:reader` then gives the read-only role a fresh password, and puts its URL where the
   Worker reads it.

### Why each piece is where it is

- **The tools never see SQL or the driver.** They call `src/sales/*`, which holds every query as a
  constant. This prepares step 17's architecture rule ("tools never import the database driver").
- **The runner and seed cores take a client** and never touch the file system, so the tests run
  them in workerd on throwaway databases. The scripts add only file and argument handling.
- **The company check is enforced three times**: once in the token, once in every `WHERE org_id =
  $1`, and once in the keys. Step 6 adds row-level security as a fourth layer.

## Spec amendments from planning

The plan changed no requirement. It settled three Assumptions, all now recorded in spec.md:
1. The sample spreadsheet also has a **category code**, so the category name's dependency is a
   real transitive one (R7).
2. The **test database** is a throwaway local Postgres cluster, started by the test run (R6).
3. **The Neon project and branches** were created by Claude with `neonctl`, after the learner
   approved and authorized it (R1).

## Complexity Tracking

No gate is violated. Two items go beyond the README's words, both kept small:

| Addition | Why it is needed | Simpler alternative rejected because |
| --- | --- | --- |
| A read-only role for the Worker (R4) | A bug or a future change can't alter data, and step 6 builds its connector role on it | Connecting as the owner leaves writes one bug away |
| Checksums in the migration runner (R5) | It catches an edited migration before the databases drift apart, as FR-005 asks | Without them, an edit to an applied file goes unnoticed |
