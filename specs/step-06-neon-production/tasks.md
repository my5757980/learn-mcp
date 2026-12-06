---

description: "Task list for Step 06 Production Data Tools on Neon: Hyperdrive, a connector role, paging, a write tool and forced row-level security"
---

# Tasks: Step 06 Production Data Tools on Neon

**Input**: Design documents from `specs/step-06-neon-production/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/mcp-tools.md,
contracts/db-scripts.md, quickstart.md

**Tests**: Included, for three reasons:
- The success criteria need automated tests: SC-001 to SC-008, SC-013 and SC-014.
- Constitution Principle V maps every requirement to a check (plan.md, G4).
- README prompts 3 and 6 ask for them by name: the bypass-flag test, the data matrix, the planted
  bugs and the check of the queries themselves.

Tests are written first, and they must fail before the code that makes them pass.

**Organization**: Tasks are grouped by user story, so each story can be built and checked on its
own. US1 to US4 are built and checked locally. US5 starts with the review before the deploy, then
deploys once, because nothing goes live before row-level security (US4) is in place.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task belongs to (US1 to US5 in spec.md)

## Path conventions

The step folder `step-06-neon-production/` is the project root. Paths are relative to it, unless
they start with `specs/`. Run every command from the step folder.

## Rules for every task

- **Account changes**: each one waits for the learner's yes, asked when the task is reached:
  - creating the D1 database `learn-mcp-step-06-auth` (asked again, as the learner wanted)
  - creating the Hyperdrive configuration `learn-mcp-step-06` (asked again, as the learner wanted)
  - applying the remote D1 migrations, and setting `BETTER_AUTH_SECRET`
  - anything on the `step-06` branch: the migrations, the connector's password, the seed, and the
    read-only checks
  - deploying

  The Neon branches `step-06` and `step-06-dev` already exist (approved on 2026-12-05). Work on
  `step-06-dev`, the development branch, needs no separate yes, as with step 05's `dev`.
- **Secrets**: no secret appears in output, chat, specs, NOTES.md, screenshots or logs. That covers
  `BETTER_AUTH_SECRET`, every connection string, and the connector's password. Scripts write them
  only to git-ignored files, or hand them to Wrangler without a shell.
- **Postgres in tests**: the test Postgres is shared by every test file and every run. So every
  test that writes uses a new company from `uniqueOrgId()`, and any rows it changes in an existing
  company are changed inside a transaction that is rolled back. `fixture-a`, `fixture-b` and
  `stockroom-demo` are never written to, because other tests hold their answers worked out by hand.
- **Node scripts**: `db/` and `scripts/` run in Node 26, which strips TypeScript types without
  compiling. They use only erasable syntax, `import type` for types, `.ts` extensions in relative
  imports, and `import pg from "pg"`. Code in `db/` uses no Node APIs, so the tests run it in
  workerd.
- **Migrations**: a migration file has no `BEGIN` or `COMMIT`: the runner wraps each file in one
  transaction. Once a file has run on `step-06-dev` or `step-06`, it is never edited, except for the
  planted bug in T064, which is undone before any migration runs.
- **Planted bugs**: planted one at a time, recorded, then undone. None is ever left in the code.
- **This computer**: 3.9 GB of memory. Run heavy commands (tests, `wrangler dev`, the type check)
  one at a time, in the foreground.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Copy step 05 into the step folder, following AGENTS.md "Copying a step" (README
prompt 1). The copy gets its own Worker name, D1 database and test server.
`step-06-neon-production/README.md` is bootcamp-owned and is never edited or overwritten.

- [X] T001 Show the learner the copy plan for `step-06-neon-production/` before creating anything:
  - **Copy** from `step-05-relational-databases/`:
    - `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc`
    - `.dev.vars.example`, `.env.example`, `auth-schema.config.ts`
    - `src/`, `test/`, `migrations/`, `db/` and `scripts/`
  - **Skip**: `README.md` (step 06 has its own), `NOTES.md`, `claude.png`, `chatgpt.png`,
    `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars`, `.env`, `.env.live` and
    `worker-configuration.d.ts` (`npm run typecheck` regenerates it).
  - **Rename**: `learn-mcp-step-05` becomes `learn-mcp-step-06`, `compatibility_date` stays
    `2026-12-05` (today in UTC), `BETTER_AUTH_URL` becomes
    `https://learn-mcp-step-06.yaseen-fde.workers.dev`, and the test server moves to its own
    folder (`learn-mcp-step-06-pg`) and port (`54330`).
  - **Create**, each with approval: the D1 database `learn-mcp-step-06-auth` in `enam`; later the
    secret `BETTER_AUTH_SECRET` and the Hyperdrive configuration `learn-mcp-step-06`.
  - **Already made**: the Neon branches `step-06` (from `step-05`) and `step-06-dev` (from
    `step-06`).
  - **By hand**: the approvals, the Cloudflare sign-in if Wrangler asks, the client screenshots,
    and a look at the Hyperdrive dashboard.
- [X] T002 Copy the files listed in T001 into `step-06-neon-production/`, without touching
  `step-06-neon-production/README.md`.
- [X] T003 Rename step 05 to step 06:
  - **`wrangler.jsonc`**: `name` becomes `learn-mcp-step-06`; the D1 `database_name` becomes
    `learn-mcp-step-06-auth`; `BETTER_AUTH_URL` becomes
    `https://learn-mcp-step-06.yaseen-fde.workers.dev`; update the comments.
  - **`package.json`**: the `name` `learn-mcp-step-06`, and a description of step 06.
  - **`src/server.ts`**: the server name `learn-mcp-step-06`.
  - **`test/global-setup.ts`** and **`vitest.config.ts`**: the cluster folder
    `join(tmpdir(), "learn-mcp-step-06-pg")` and the default port `54330`, so step 05's test server
    is never touched.
  - **Comments**: any comment in `src/`, `test/`, `db/` or `scripts/` that says which step this is.

  Then search the folder for `step-05` and `step_05`. Every hit that remains must be a deliberate
  reference to the earlier step.
- [X] T004 In `package.json`, replace `db:reader` and `db:reader:live` with `db:connector` and
  `db:connector:live`, exactly as the table in
  `specs/step-06-neon-production/contracts/db-scripts.md` gives them. No package is added or
  changed (plan.md, Technical Context).
- [X] T005 Create the D1 database, with approval (research R18):
  - Run `npx wrangler d1 list` to count the databases. At 10, stop and show
    `docs/costs-and-cleanup.md`.
  - Ask the learner again, as promised. After the yes, run
    `npx wrangler d1 create learn-mcp-step-06-auth --location enam`.
  - Put the new `database_id` in `wrangler.jsonc`, with a short comment that the ID is an
    identifier, not a secret.
  - Until the yes, `database_id` holds a placeholder of zeros, never step 05's ID, so this step can't
    reach step 05's sign-in data.
- [X] T006 [P] Write the example files and the local secrets file:
  - **`.dev.vars.example`**: keep `BETTER_AUTH_SECRET=change-me` and
    `BETTER_AUTH_URL=http://localhost:8787`. Keep step 05's `DATABASE_URL=` line for now: T027
    removes it.
  - **`.env.example`**: `DATABASE_OWNER_URL=` (the `step-06-dev` owner URL, direct host, written
    by `neonctl` as in quickstart.md) and `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=`
    (written by `npm run db:connector`; it holds a password, so it lives only in `.env`, never in
    `wrangler.jsonc`).
  - **`.dev.vars`** (untracked):
    - a new 32-byte base64url `BETTER_AUTH_SECRET`, written straight to the file and never printed
    - `BETTER_AUTH_URL=http://localhost:8787`
    - for now, step 05's local `DATABASE_URL` placeholder with no password,
      `postgresql://stockroom_reader@127.0.0.1:54330/stockroom_test?sslmode=disable`, so the baseline
      type check still knows it. T027 removes it.
- [X] T007 [P] Write `.env` with the `step-06-dev` owner URL, never printing it:
  - Run `npx -y neonctl@9.13.0 connection-string step-06-dev --project-id <learn-mcp project id>
    --org-id <org id> --role-name neondb_owner --database-name neondb < /dev/null` inside `$( … )`,
    as in `specs/step-06-neon-production/contracts/db-scripts.md`.
  - Check only that the file has one line starting with `DATABASE_OWNER_URL=postgresql://`, and that
    its host has no `-pooler`.
  - Run `git check-ignore -v` on `.dev.vars`, `.env` and `.env.live`. All three must be ignored.
- [X] T008 Take a baseline before any other change:
  - Run `npm install`, then `npm run typecheck`, which regenerates `worker-configuration.d.ts`.
  - Run `npm test`. Step 05's whole suite must pass under the new name, on the new port and folder.

  Record the test count in `NOTES.md` (T009).
- [X] T009 Start `step-06-neon-production/NOTES.md`:
  - Put the planned live address `https://learn-mcp-step-06.yaseen-fde.workers.dev/mcp` first,
    marked as not yet deployed (FR-034).
  - Write the README prompt 1 section: what was copied, renamed and created, the two branches made
    during the plan, what the learner did by hand, and the baseline count.

**Checkpoint**: step 05's server runs as `learn-mcp-step-06`, with its own test server and D1
database.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The test server's roles and the one helper that opens every tool call's transaction.
Every story needs them.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T010 Change `test/global-setup.ts` to mirror Neon's roles (research R5, R22):
  - Connect as `postgres` (trust login) only to set up.
  - Create, if missing:
    - `stockroom_owner`: `LOGIN NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS`, like `neondb_owner`
    - `matrix_writer`: `LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`, for the data matrix
  - After dropping the old `stockroom_test` and any `scratch_%` database, drop the roles
    `stockroom_app` and `stockroom_reader` if they exist. They own nothing once the databases are
    gone, so the migrations re-create them as `stockroom_owner` on every run, as on a fresh branch.
    (A role made by `postgres` in the baseline run couldn't be altered by `stockroom_owner`.)
  - Create the database with `CREATE DATABASE stockroom_test OWNER stockroom_owner`.
  - Run the migrations and load the fixtures as `stockroom_owner`, not as `postgres`.
  - After the migrations, as `stockroom_owner`, grant `matrix_writer` `USAGE` on `public` and
    `staging`, and `SELECT, INSERT, UPDATE, DELETE` on the eight company tables, each named. Not
    `TRUNCATE`, which row-level security doesn't cover and SC-007 tests on its own.
  - Keep step 05's `ALTER ROLE stockroom_reader LOGIN` for now. T024 replaces it.
- [X] T011 Update `vitest.config.ts` and `test/env.d.ts`:
  - `TEST_OWNER_DATABASE_URL` becomes
    `postgresql://stockroom_owner@127.0.0.1:<port>/stockroom_test?sslmode=disable`.
  - Add `TEST_MATRIX_DATABASE_URL`:
    `postgresql://matrix_writer@127.0.0.1:<port>/stockroom_test?sslmode=disable`.
  - Keep step 05's `DATABASE_URL` binding for now. T028 replaces it with the Hyperdrive binding.
  - Declare the new binding in `test/env.d.ts`.
  - A comment says these are trust logins on a throwaway local server, not secrets.
- [X] T012 [P] Update `test/helpers/pg.ts`:
  - `ownerClient()` now connects as `stockroom_owner`, through the new URL.
  - Add `matrixClient()`, on `TEST_MATRIX_DATABASE_URL`, with an `error` listener.
  - `scratchDatabase()` creates and drops its databases as `stockroom_owner`, which has
    `CREATEDB`.
  - Keep `uniqueOrgId()` and `inRolledBackTransaction()`.
- [X] T013 Run `npm test`. The copied suite must pass with an owner that isn't a superuser. Fix any
  test that relied on superuser powers, and list each fix in `NOTES.md`.
- [X] T014 [P] Rewrite `test/sales-db.test.ts` for `forTenant` (FR-022, FR-023):
  - `forTenant({ connectionString: env.TEST_OWNER_DATABASE_URL, orgId: "fixture-a", mode: "read" }, …)`
    returns `$1` and `current_setting('app.tenant_id', true)`, both `fixture-a`.
  - In `read` mode, an `INSERT` is refused as a write in a read-only transaction (`25006`).
  - In `write` mode, a write to a temporary table succeeds.
  - After `runInTenantTransaction` on one client, a query on that same client sees no company set
    (`NULL` or `''`).
  - A company ID outside `^[A-Za-z0-9_-]{1,64}$` is refused before any statement is sent.
  - `db/tenant.ts`'s pattern equals `ID_PATTERN` in `src/tenant.ts`.
  - Step 05's 5 s timeout case moves to T020, because the timeout becomes the connector role's
    setting.

  It must fail, because `forTenant` doesn't exist yet.
- [X] T015 Write `db/tenant.ts`, with no Node APIs:
  - `setCompany(client, orgId)` checks the ID against `^[A-Za-z0-9_-]{1,64}$`, then runs
    `SELECT set_config('app.tenant_id', $1, true)`, with the company as a value.
  - A comment says this is the only place in the step that writes `set_config` (constitution III),
    and that `true` ends the setting with the transaction.
- [X] T016 In `src/sales/db.ts`, replace `withReadOnly` with README prompt 6's `forTenant(ctx, fn)`
  (research R1, plan.md "A tool call"):
  - `ctx` is `{ connectionString, orgId, mode: "read" | "write" }`.
  - `forTenant` opens a `pg.Client` with the `error` listener, `connectionTimeoutMillis: 10000` and
    `query_timeout: 8000`, and no `application_name`. It calls `runInTenantTransaction`, and always
    runs `end()` in `finally`.
  - `runInTenantTransaction(client, ctx, work)`: `BEGIN READ ONLY` or `BEGIN`, then
    `setCompany(client, ctx.orgId)`, then `work(db)`, then `COMMIT`.
  - `db` keeps step 05's `query` (the company as `$1`) and `catalog`.
  - No `SET LOCAL statement_timeout`: migration `0007` gives the connector role the timeout
    (T022).
  - Keep step 05's error mapping and masked log line.
  - Move the three step 05 tools to
    `forTenant({ connectionString: env.DATABASE_URL, orgId: identity.orgId, mode: "read" }, …)` for
    now. T029 switches them to Hyperdrive.

  T014 must now pass.
- [X] T017 Run `npm run typecheck` and `npm test`. All green.

**Checkpoint**: the suite is green on step 06's own test server, with an owner that isn't a
superuser, and every tool's database work goes through `forTenant`.

---

## Phase 3: User Story 1 - The server reaches the database the production way (Priority: P1) 🎯 MVP

**Goal**: The connector role `stockroom_app`, made in a migration with `NOBYPASSRLS`; step 05's
reader retired; the Worker bound to Postgres only through `HYPERDRIVE`; locally, the same binding
on `step-06-dev` from a git-ignored file.

**Independent Test**: The migrations create the connector role, and a test fails if its bypass flag
is set. As that role, creating, changing, dropping and emptying a table are refused. Locally, step
05's three tools answer through the binding from `step-06-dev` (spec, US1). The live
configuration's cache setting is checked when it is created, in T074.

### Tests for User Story 1 (write first; they must fail) ⚠️

- [X] T018 [P] [US1] Write `test/hyperdrive-binding.test.ts` (FR-006, FR-007, research R4). From
  inside workerd, a `pg.Client` on `env.HYPERDRIVE.connectionString` runs
  `SELECT current_user, current_database(), current_setting('port'), current_setting('statement_timeout')`
  and gets `stockroom_app`, `stockroom_test`, `54330` (or `TEST_PG_PORT`) and `5s`. This proves the
  tests never reach Neon, even when `.env` points there.
- [X] T019 [P] [US1] Write `test/connector-password.test.ts` for `db/connector.ts` (FR-008):
  - `newPassword()` gives 43 base64url characters, and two calls differ.
  - `passwordStatement(password)` gives `ALTER ROLE stockroom_app LOGIN PASSWORD '<literal>'`, with
    any `'` doubled.
  - `localConnectionString(ownerUrl, password)` gives user `stockroom_app`, the same database, the
    `-pooler` host (added once, even when given twice), `sslmode=require` and no other parameter,
    with the password percent-encoded. The owner's password never appears in it.
  - `replaceEnvLine(text, name, value)` replaces only that line, appends it when missing, and keeps
    every other line and comment.
- [X] T020 [P] [US1] Write `test/connector-role.test.ts`, which replaces step 05's
  `test/read-only.test.ts` (FR-004, FR-005, FR-009, FR-025, SC-007):
  - **Attributes**, read as the owner from `pg_roles`: `stockroom_app` can log in (in the tests),
    and `rolsuper`, `rolbypassrls`, `rolcreaterole` and `rolcreatedb` are all false. Its
    `rolconfig` holds `statement_timeout=5s`.
  - **No borrowed bypass**: for every role that has `rolsuper` or `rolbypassrls`,
    `pg_has_role('stockroom_app', <role>, 'MEMBER')` is false.
  - **Rights**: `SELECT` on each of the eight company tables; `INSERT` only on `orders` and
    `order_items`; no `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES` or `TRIGGER` anywhere; no `CREATE`
    on `public` or `staging`; nothing on `meta`.
  - **Refused**, as `stockroom_app` through the binding, each with `42501`: `CREATE TABLE` in `public`
    and in `staging`, `ALTER TABLE public.orders ADD COLUMN`, `DROP TABLE public.order_items`,
    `TRUNCATE public.orders`, an `UPDATE` of `public.products` and a `DELETE` from
    `public.customers`.
  - **The timeout**: `SELECT pg_sleep(6)` through `forTenant` becomes `DatabaseUnavailableError`
    with kind `timeout`.
  - **Lesson 19.10**: no `SECURITY DEFINER` function outside `pg_catalog` and `information_schema`
    that `stockroom_app` may execute; no view it can read without `security_invoker=true`; no
    materialized view it can read.
  - **The reader**: `stockroom_reader` can't log in, holds no right on any table in `public` or
    `staging`, has no `USAGE` on either schema, and has no default privileges left.

### Implementation for User Story 1

- [X] T021 [US1] Write `db/connector.ts`, with no Node APIs, as T019 describes: `newPassword()`
  (`crypto.getRandomValues`, base64url), `passwordStatement()`, `localConnectionString()` and
  `replaceEnvLine()`. T019 must now pass.
- [X] T022 [US1] Write `db/migrations/0007_connector_role.sql` (data-model.md, research R13):
  - If `stockroom_app` exists with `rolsuper` or `rolbypassrls`, raise an error that says to drop it
    in the Neon console first. Otherwise create it if missing:
    `NOLOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE`.
  - `ALTER ROLE stockroom_app SET statement_timeout = '5s'`.
  - Grant `CONNECT` on the current database (read with `current_database()`, as `0006` does),
    `USAGE` on `public` and `staging`, `SELECT` on the eight company tables, and `INSERT` on
    `public.orders` and `public.order_items`, each named. No default privileges.
  - A header comment says why the role is made in SQL (README prompt 3: a role made in the console
    or the API joins `neon_superuser` and gets `BYPASSRLS`).
- [X] T023 [US1] Write `db/migrations/0008_retire_reader.sql` (research R13). If `stockroom_reader`
  exists:
  - revoke its rights on every table in `public` and `staging`
  - revoke the default privileges `0006` gave it
  - revoke `USAGE` on both schemas and `CONNECT` on the database
  - `ALTER ROLE stockroom_reader NOLOGIN`

  The role stays, because step 05's own branch still uses it.
- [X] T024 [US1] In `test/global-setup.ts`, stop turning on `stockroom_reader`'s login, and turn on
  `stockroom_app`'s instead (`ALTER ROLE stockroom_app LOGIN`; trust login needs no password).
  Delete `test/read-only.test.ts`.
- [X] T025 [US1] Write `scripts/connector-password.ts`, as
  `specs/step-06-neon-production/contracts/db-scripts.md` describes:
  - Take the owner URL from `scripts/owner-url.ts`. Stop with "run the migrations first" if
    `stockroom_app` doesn't exist.
  - Run `passwordStatement(newPassword())` and commit.
  - **`--local-env`**: write `localConnectionString()` into `.env` with `replaceEnvLine()`.
  - **`--hyperdrive`**: read the Hyperdrive ID from `wrangler.jsonc`. With only the placeholder,
    create `learn-mcp-step-06`; with a real ID, update its password. Both use `--caching-disabled`
    and the origin flags in the contract.
  - Start Wrangler as `spawn(process.execPath, ["node_modules/wrangler/bin/wrangler.js", …])`,
    without a shell. Capture its output, and print only the configuration's ID and "caching
    disabled". On a failure, print its error with the password and any connection string masked,
    and say that the live server can't reach Neon until the script succeeds.
  - Exit codes as in the contract.

  Delete `scripts/reader-password.ts`.
- [X] T026 [US1] In `wrangler.jsonc`, add
  `"hyperdrive": [{ "binding": "HYPERDRIVE", "id": "00000000000000000000000000000000" }]`. A comment
  says the ID is a placeholder until T074, that the ID isn't a secret, and that the local
  connection string comes only from `.env` or the test config, never from this file. If Wrangler
  refuses the placeholder for local work, stop and tell the learner: the configuration would then
  have to be created first, after their yes.
- [X] T027 [US1] Remove `DATABASE_URL` from `.dev.vars` and `.dev.vars.example`. Run
  `npm run typecheck`: `worker-configuration.d.ts` must have `HYPERDRIVE: Hyperdrive` and no
  `DATABASE_URL`.
- [X] T028 [US1] Bind Hyperdrive in the tests, in `vitest.config.ts` and `test/env.d.ts`
  (research R4):
  - At the top of the config, set
    `process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` to
    `postgresql://stockroom_app@127.0.0.1:<port>/stockroom_test?sslmode=disable`.
  - Add `miniflare.hyperdrives: { HYPERDRIVE: <the same string> }`.
  - Remove the `DATABASE_URL` binding and its declaration.
  - A comment explains both: the tests never reach Neon, even when `.env` points there.

  Run T018 now. It must pass. If Miniflare's proxy and `pg` don't work together inside workerd,
  stop and tell the learner (research R4's fallback).
- [X] T029 [US1] Switch the Worker to the binding:
  - `src/tools/describe-schema.ts`, `answer-business-question.ts` and `compare-designs.ts` call
    `forTenant({ connectionString: env.HYPERDRIVE.connectionString, orgId: identity.orgId, mode: "read" }, …)`.
  - Update the comments in `src/sales/db.ts` and `src/tenant.ts` that describe the connection.
  - A search for `DATABASE_URL` in `src/` and `test/` finds nothing.
- [X] T030 [US1] Update `test/db-errors.test.ts` for the binding. The tool half replaces
  `HYPERDRIVE` through `withEnv` with
  `{ connectionString: "postgresql://stockroom_app@127.0.0.1:1/stockroom_test?sslmode=disable" }`,
  and keeps every assertion: the retryable `isError` text, the reference, the masked log, and no
  URL, password or stack.
- [X] T031 [US1] Run `npm run typecheck` and `npm test`. All green, including T018 to T020. Record
  the counts in `NOTES.md`.
- [X] T032 [US1] On `step-06-dev`:
  - `npm run db:migrate` applies `0007` and `0008`, and a second run applies none.
  - `npm run db:connector` writes the local Hyperdrive line into `.env`. Check the file by line
    prefixes only.
- [X] T033 [US1] Check locally (US1 independent test 3):
  - Run `npx wrangler d1 migrations apply learn-mcp-step-06-auth --local`, then `npm run dev`.
  - Sign up a test account with a made-up email, find its company ID (`--local`, as in the
    contract), and run `npm run db:seed -- <company id>`.
  - Call `describe_schema`, `answer_business_question` (`best_customers`, `2026-11`) and
    `compare_designs` through a local client script, as step 05's T057 did.
  - Write the README prompt 3 section of `NOTES.md`: the branches, the two roles, what pooling
    changes, and why caching is off (book lesson 19.9).

**Checkpoint**: the Worker reaches Postgres only through `HYPERDRIVE`, as a role that can't bypass
the rules, change the design or empty a table, and step 05's tools answer from `step-06-dev`.

---

## Phase 4: User Story 2 - Page through orders, and get summaries (Priority: P2)

**Goal**: `list_orders`, with filters and signed, stable page markers, and `get_sales_summary`, which
reuses step 05's queries.

**Independent Test**: On the demo company, every order appears once across the pages, newest
first. Every filtered page matches its filters. The summaries equal step 05's answers for the same
period (spec, US2).

### Tests for User Story 2 (write first; they must fail) ⚠️

- [X] T034 [P] [US2] Write `test/page-marker.test.ts` for `src/sales/page-marker.ts` (FR-011,
  research R9):
  - A marker made for a company, its filters and a position reads back the same position.
  - One changed character, in the payload or in the MAC, makes it invalid.
  - Other filters (each of the dates, the customer and the product), another company, or another
    `BETTER_AUTH_SECRET` make it invalid.
  - A marker over 200 characters, or with a character outside base64url and the dot, is invalid
    before any cryptography runs.
  - The page size isn't part of the marker.
  - A marker for the largest order number and date stays under 200 characters.
- [X] T035 [P] [US2] Write `test/list-orders.test.ts`, through the MCP client, with people from
  `seedPerson()` (FR-010 to FR-012, FR-014, SC-001, SC-003):
  - **SC-001**: as a member of `stockroom-demo`, the default page size gives 10 pages of 20, newest
    first by date and then number, 200 different orders, and `has_more: false` with
    `next_cursor: null` on page 10.
  - **A new order between pages**: in a `uniqueOrgId()` copy of the demo company, read 3 pages,
    insert an order dated today as the owner, then read the rest. The orders seen are exactly the
    original 200, with 0 repeats and 0 gaps.
  - **Filters**, on `fixture-a`: customer 1 gives orders 105, 103 and 101; product `P-3` gives 105,
    104 and 102, each with its full order total; January 2026 gives 102 and 101; a combination
    narrows further.
  - **Page sizes**: 1 and 50 work, 20 is the default, and 0 and 51 are refused by the schema.
  - **Markers**: a marker used with other filters, altered, or issued to `fixture-b` is refused with
    the contract's exact text.
  - **No emails**: no answer has an `email` field or an email address.
  - **Nothing found**: filters that match nothing give the message with the company's first and
    last order dates; a company with no orders gives "This company has no orders yet."
  - **Dates**: `from_date` after `to_date` gives the contract's error.
  - **SC-003**: a `uniqueOrgId()` company with 1,100 generated orders, inserted as the owner, gets
    at most 50 orders with `page_size: 50`, and `has_more: true`.
- [X] T036 [P] [US2] Write `test/sales-summary.test.ts` (FR-013, FR-014, SC-002, SC-003):
  - **SC-002**: for `fixture-a` and `stockroom-demo`, over the same period, the groups by month
    equal `monthly_revenue`'s rows, by product equal `top_products`' revenue and units, and by
    customer equal `best_customers`' spending and orders, exact to the paisa. With nothing left
    out, the groups add up to `total`.
  - **Worked out by hand**: `fixture-a`'s totals by product and by customer, from
    `test/fixtures/sales.ts`.
  - **Limits**: 12 by default, 1 to 50, and 0 or 51 refused. With `limit: 2` by product,
    `groups_left_out` is 1.
  - **Order**: months in calendar order from the start of the period; products and customers
    biggest first, ties by name.
  - **Periods**: the missing ends default to the company's data, `from_month` after `to_month` is an
    error, and a period with no sales gives empty groups and a message.
  - **SC-003**: the 1,100-order company gets at most 50 groups.

### Implementation for User Story 2

- [X] T037 [US2] In `src/sales/periods.ts`, add `DATE_PATTERN`, `isRealDate()` (a real calendar
  date), the `from_date` error text, and `todayUtc()`.
- [X] T038 [US2] Write `src/sales/page-marker.ts` (research R9):
  - The key: HKDF-SHA256 from `BETTER_AUTH_SECRET`, with the info `list_orders cursor v1`, giving
    an HMAC-SHA256 key, through `crypto.subtle`.
  - `makeMarker(orgId, filters, position)` and `readMarker(orgId, filters, marker)`, which checks
    the pattern and the 200-character limit first, then the MAC with `crypto.subtle.verify`.
  - The filters are written in one fixed order, so the same filters always give the same MAC.

  T034 must now pass.
- [X] T039 [US2] Write `src/sales/orders.ts`, part 1 (research R10):
  - `LIST_ORDERS`, through the `sql` tag: `WHERE o.org_id = $1`, each filter as a nullable value,
    the product filter as an `EXISTS` on `order_items`, the keyset condition
    `(o.order_date, o.order_id) < ($d, $o)` after a marker,
    `ORDER BY o.order_date DESC, o.order_id DESC`, and `LIMIT page_size + 1`.
  - `ORDER_DATES`: the company's first and last order dates, for the empty message.
  - `listOrders(db, input, position)`: the rows, `has_more`, and the last row's position. It is
    exported for the query check (T056).
- [X] T040 [US2] In `src/sales/questions.ts`, add `SUMMARY_BY_PRODUCT` and `SUMMARY_BY_CUSTOMER`
  (with the same joins, filters and order as `top_products` and `best_customers`, plus the orders,
  units and customer number) and `PERIOD_TOTALS`. Add `salesSummary(db, groupBy, period, limit)`:
  months use `DEFINITIONS.monthly_revenue.query` as it is, and `groups_left_out` comes from
  `total_rows` (research R11). Export it for the query check.
- [X] T041 [US2] Write `src/tools/list-orders.ts`, as `contracts/mcp-tools.md` describes:
  - the Zod input and output (`z.object`), the title, the description and the annotations
  - the dates and the marker checked before any database work
  - `forTenant` in `read` mode
  - the text summary, and the errors in the contract
- [X] T042 [US2] Write `src/tools/get-sales-summary.ts` the same way, as the contract describes.
- [X] T043 [US2] Register both tools in `src/server.ts`. Update `test/capabilities.test.ts` (six
  tools) and `test/contract.test.ts`:
  - the annotations as the contract's table gives them
  - no input name containing `sql`, `query`, `org`, `company`, `tenant` or `user`
  - `cursor` named as the one exception, with its 200-character limit
- [X] T044 [US2] Run `npm run typecheck` and `npm test`. T034 to T036 pass, and so does the whole
  suite.

**Checkpoint**: Stockroom's staff can page through every order and get summaries that agree with
step 05.

---

## Phase 5: User Story 3 - Record a new order (Priority: P3)

**Goal**: `create_order`: validated, saved in one transaction at the catalog price, with the
company's next number and the creator recorded.

**Independent Test**: A two-line order is saved at catalog prices and then comes first in
`list_orders`. Every bad input is refused with nothing saved. A failure inside the transaction
leaves nothing. 20 orders at once get 20 numbers (spec, US3).

### Tests for User Story 3 (write first; they must fail) ⚠️

- [X] T045 [P] [US3] Write `test/create-order.test.ts`, in `uniqueOrgId()` companies loaded from
  the demo data or the fixtures, never in `fixture-a`, `fixture-b` or `stockroom-demo` (FR-015 to
  FR-019, SC-004):
  - **A valid order** with two lines: the number is the company's highest plus one, each
    `unit_price` equals the product's `list_price`, the total is right, `created_by` is the token's
    person, `created_at` is set, and the order comes first in `list_orders`.
  - **Eight refused inputs**, each with nothing saved: no lines, 21 lines, a product twice, a
    quantity of 0, a quantity of 1,001, a future date, an unknown customer and an unknown product.
  - **Identical "not found"**: a customer number and a product code that exist only in a second
    company get exactly the same text as ones that exist nowhere.
  - **No customers yet**: an empty company gets the not-found text with "This company has no
    customers yet."
  - **All or nothing**: a test wrapper around the database object fails the lines statement after
    the order's row was written. Checked as the owner, nothing of that order remains.
  - **Concurrency**: 20 `create_order` calls at once for one company get 20 different, consecutive
    numbers.
  - **Dates**: no `order_date` gives today in UTC, and a past date is kept.
  - **Unknown outcome**: a client wrapper whose `COMMIT` fails with a connection error gives the
    "may or may not have been saved" text. A failure before `COMMIT` gives "The order was not
    saved".

### Implementation for User Story 3

- [X] T046 [US3] Write `db/migrations/0009_order_creator.sql` (data-model.md):
  - add `created_by text`, with `CHECK (created_by ~ '^[A-Za-z0-9_-]{1,64}$')`
  - add `created_at timestamptz` without a default, then `SET DEFAULT now()`, so the spreadsheet's
    orders keep `NULL`
  - `CHECK ((created_by IS NULL) = (created_at IS NULL))`
  - replace `orders_org_id_order_date_idx` with
    `orders_org_id_newest_idx (org_id, order_date DESC, order_id DESC)`
  - comments for each column
- [X] T047 [US3] Write `src/sales/orders.ts`, part 2: `createOrder(db, userId, input)`, in the order
  of plan.md's "Recording an order" (research R8, R12):
  - `pg_advisory_xact_lock(<a fixed key for orders>, hashtext($1))`
  - the customer, and the products with `product_code = ANY(…)`
  - one not-found error type that builds the identical message from the numbers it was given, with
    the "no customers yet" line when the company has none
  - the next number, `coalesce(max(order_id), 0) + 1`
  - the order's `INSERT`, with `created_by`
  - the lines as `INSERT … SELECT` from `products` joined to the given codes and quantities, with
    `RETURNING`, in the order given

  Export the customer and product lookups for the query check (T056).
- [X] T048 [US3] In `src/sales/db.ts`, make `write` mode note when `COMMIT` has been sent. A
  connection failure after that becomes `OrderOutcomeUnknownError`, with a reference, logged like
  the others. A failure before it stays `DatabaseUnavailableError`.
- [X] T049 [US3] Write `src/tools/create-order.ts`, as the contract describes:
  - the Zod input, with the one-product-once check and its message
  - the future-date check against `todayUtc()`
  - the annotations `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`,
    `openWorldHint: false`
  - the title, the description and the text summary
  - `forTenant` in `write` mode, with `identity.userId`
  - the errors in the contract
- [X] T050 [US3] Register `create_order` in `src/server.ts`. Update `test/capabilities.test.ts`
  (seven tools) and `test/contract.test.ts` (its annotations, and no price, company or person in
  its input).
- [X] T051 [US3] Run `npm run typecheck` and `npm test`. All green. Then on `step-06-dev`, run
  `npm run db:migrate`: it applies `0009`.
- [X] T052 [US3] Check locally with `npm run dev`: record an order for the local test company
  (customer 1, two lines), and see it first in `list_orders`. Write the README prompt 4 and prompt 5
  sections of `NOTES.md`.

**Checkpoint**: Stockroom's staff can record orders, whole or not at all, at catalog prices.

---

## Phase 6: User Story 4 - The database keeps companies apart, even when a query has a bug (Priority: P4)

**Goal**: Row-level security forced on the eight company tables, the seed working with it, the
lesson 19.10 gaps closed, and the proof: the data matrix, the query check and the three planted
bugs.

**Independent Test**: The data matrix finds nothing of company B's, as the connector and as a
no-bypass account with every row right. Each planted bug is caught by the check the spec names. The
query check finds equal answers with the rules on and off (spec, US4).

- [X] T053 [US4] In `test/fixtures/sales.ts`, give company B customer 9 (a made-up name, email and
  city), with no orders, so B's totals don't change. Update any test whose hand-worked answer for B
  counts customers.

### Tests for User Story 4 (write first; they must fail) ⚠️

- [X] T054 [P] [US4] Write `test/row-level-security.test.ts` (FR-021 to FR-023, FR-025, SC-007,
  SC-008):
  - **The catalog**: each of the eight tables has `relrowsecurity` and `relforcerowsecurity`, and
    exactly one policy, `company_rows`, for every command and for `PUBLIC`, whose `USING` and
    `WITH CHECK` both compare `org_id` with `current_setting('app.tenant_id', true)`. No other
    table in `public` or `staging` has an `org_id` column without these.
  - **Fail closed**, as `matrix_writer` with no company set: every table reads 0 rows, and an
    `INSERT` is refused (`42501`). After a transaction that set `fixture-a`, the next transaction on
    the same connection sees no company and 0 rows.
  - **SC-008**: 100 calls of `runInTenantTransaction` on one client through the binding,
    alternating `fixture-a` and `fixture-b`. Each sees only its own orders, and a query on that
    connection after each call sees no company set.
  - **The owner's `TRUNCATE`**: refused (`42501`) on each of the eight tables, as `stockroom_owner`,
    inside a rolled-back transaction.
- [X] T055 [P] [US4] Write `test/data-matrix.test.ts` (FR-026, SC-005, research R14):
  - **Tables**, for each of `stockroom_app` (through the binding) and `matrix_writer`, with
    `fixture-a` set, in rolled-back transactions, on each of the eight tables:
    - reading B's rows finds 0
    - adding a row for B is refused
    - changing and removing B's rows touch 0 rows (`matrix_writer`) or are refused
      (`stockroom_app`)
    - moving one of A's rows to B is refused
    - A sees exactly as many of its own rows as the owner counts for A

    B's row counts, read as the owner afterwards, are unchanged.
  - **Tools**, as members, on all seven tools:
    - No answer to `fixture-a`'s member holds B's order numbers, customer names, cities, product
      names or totals.
    - `list_orders` filtered by customer 9 or product `P-9` reads exactly like customer 99 or
      product `P-99`.
    - The write cases run as a member of a fresh `uniqueOrgId()` copy of company A (through
      `loadFixtureCompany`), so `fixture-a`'s answers never change: `create_order` with customer 9 or
      `P-9` gets the same not-found as 99 or `P-99`, and saves nothing; with the shared code `P-2`,
      it uses A's product and A's price.
    - `list_company_members`, as A's admin, lists none of B's people.
- [X] T056 [P] [US4] Write `test/query-check.test.ts` (FR-027, research R15). For `fixture-a`, run
  each work function twice and compare the results deeply:
  - with the rules on: `forTenant` on `env.HYPERDRIVE.connectionString`, as `stockroom_app`
  - with the rules off: `forTenant` on `env.TEST_OWNER_DATABASE_URL`, as `stockroom_owner`, which
    bypasses them

  Cover `listOrders` (no filters, each filter, and a second page), `salesSummary` for all three
  groupings, the ten questions, `compare_designs`' comparisons, `describe_schema`'s counts and
  dates, and `createOrder`'s customer and product lookups. A guard first checks that the owner side
  really sees `fixture-b`'s rows, so the check can't pass with the rules on both sides.
- [X] T057 [P] [US4] Update `test/seed.test.ts` (FR-024, SC-013). Run the seed as `matrix_writer`,
  which is held to the rules, into a `uniqueOrgId()` company:
  - it copies step 05's row counts, 8 of 8 tables
  - a company that already has orders gets "already has N orders", and nothing is copied
  - the copied rows are visible only with that company set

  It must fail once `0010` exists, until T060 changes the seed.
- [X] T058 [P] [US4] Extend `test/db-errors.test.ts` for "no business rows in logs" (FR-025): a
  duplicate order number for `fixture-a`, inserted as `stockroom_app` inside a rolled-back
  transaction, fails. Its log line holds the company, the reference and Postgres's message, but no
  `detail` and no row values, and the tool's error text holds none either. Changed while building:
  the log line keeps the error's code, not its message, as step 05 decided (NOTES.md).

### Implementation for User Story 4

- [X] T059 [US4] Write `db/migrations/0010_row_level_security.sql` (data-model.md, research R6,
  R7). For each of the eight tables:
  - `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`
  - `CREATE POLICY company_rows … FOR ALL TO PUBLIC USING (org_id = current_setting('app.tenant_id', true)) WITH CHECK (…the same…)`
  - `REVOKE TRUNCATE … FROM CURRENT_USER`

  The comments explain: no company set matches nothing (`NULL`, or `''` later in a session); the
  policy covers every account; Neon's owner bypasses it (a known limit); and row-level security
  doesn't cover `TRUNCATE`.
- [X] T060 [US4] Change `db/seed.ts` as research R19 and the contract describe, in one transaction:
  1. `setCompany(target)`, and stop if it already has orders.
  2. `setCompany(DEMO_COMPANY)`, and copy the demo rows of the eight tables into temporary tables
     (`ON COMMIT DROP`).
  3. `setCompany(target)`, and insert them in foreign-key order with `org_id` set to the target.

  `scripts/seed.ts` doesn't change. T057 must now pass.
- [X] T061 [US4] Check that every tool's database work goes through `forTenant`. `new pg.Client`
  appears only in `src/sales/db.ts`, `scripts/` and `test/`. `set_config` appears only in
  `db/tenant.ts` and the tests. Record the result in `NOTES.md`.
- [X] T062 [US4] Run `npm run typecheck` and `npm test`. T054 to T058 pass, and so does the whole
  suite.
- [X] T063 [US4] On `step-06-dev`, run `npm run db:migrate`: it applies `0010`. Then call the local
  tools again for the local test company: they still answer.
- [X] T064 [US4] Plant bug 1, a write rule that allows anything:
  - Record the SHA-256 of `db/migrations/0010_row_level_security.sql`.
  - Change the `orders` policy to `WITH CHECK (true)`. Don't run `db:migrate` while it is planted.
  - Run `npx vitest run test/data-matrix.test.ts test/row-level-security.test.ts`, and copy the
    failing tests' names and lines into `NOTES.md`.
  - Undo the change, check that the SHA-256 matches, and run the same files again: green.
- [X] T065 [US4] Plant bug 2, a query outside the helper:
  - Record the SHA-256 of the file you change.
  - Make `list_orders` run its query on a client of its own, on
    `env.HYPERDRIVE.connectionString`, without `forTenant`.
  - Run `npx vitest run test/data-matrix.test.ts`: A no longer sees its own orders. Copy the failing
    tests into `NOTES.md`.
  - Undo it, check the SHA-256, and run it again: green.
- [X] T066 [US4] Plant bug 3, a query with no company filter:
  - Record the SHA-256 of `src/sales/orders.ts`.
  - In `LIST_ORDERS`, replace `o.org_id = $1` with `$1::text IS NOT NULL`. That keeps `$1` in the
    query, so Postgres doesn't refuse an unused value: the bug is a missing filter, not a broken
    query.
  - Run `npx vitest run test/data-matrix.test.ts test/query-check.test.ts`. The data matrix passes,
    because the rules still hide B's rows. The query check fails, because the owner's side sees B's
    orders. Copy both results into `NOTES.md`.
  - Undo it, check the SHA-256, and run both files again: green.
- [X] T067 [US4] Write the README prompt 6 section of `NOTES.md`:
  - the rules: forced, one policy for every account, and what the spike showed about an unset
    company
  - `forTenant`, and why the setting can't outlive its transaction on a pooled connection
  - each lesson 19.10 gap, and how it is closed
  - the data matrix, and why it runs as two accounts
  - the three planted bugs, with their failing tests, which check caught which, and why. A policy
    with no `WITH CHECK` at all wouldn't leak, because Postgres then checks new rows with `USING`
    (README prompt 6).
  - Neon's owner bypassing the rules, and how the seed and the tests handle it

**Checkpoint**: the database keeps companies apart on its own, and the tests prove it, including
against the bugs they were built to catch.

---

## Phase 7: User Story 5 - The same in Claude and ChatGPT, on the live server (Priority: P5)

**Goal**: The review before the deploy, then `learn-mcp-step-06` live on the `step-06` branch
through Hyperdrive, checked in claude.ai, Claude Desktop and ChatGPT, with the Hyperdrive evidence.

**Independent Test**: In each client, a test account pages through orders, gets a summary and
records an order that then comes first. The screenshots are saved, and the live requests are shown
to go through Hyperdrive (spec, US5).

- [X] T068 [US5] Review the security of the whole step folder:
  - **Queries**: fixed SQL only, through the `sql` tag, and the company as `$1` in every business
    query.
  - **Access**: every tool through `forTenant` (T061), the connector's rights, the policies.
  - **Errors and logs**: no rows, URLs or passwords.
  - **Scripts**: nothing printed, and Wrangler started without a shell.
  - **A secret scan**: `.dev.vars`, `.env` and `.env.live` are ignored, and no secret value,
    connection string with a password, or account ID appears in the step, its specs or its records.

  Fix or explain every finding in `NOTES.md`.
- [X] T069 [US5] Run the pre-deploy checks: `npm ci`, `npm run typecheck`, `npm test`, and
  `npx wrangler deploy --dry-run --outdir .wrangler/dry-run` for the bundle size. Record the counts
  and the size in `NOTES.md`.
- [X] T070 [US5] Check the whole story locally on `step-06-dev` first: two pages of `list_orders`, a
  summary by month, and an order recorded that then comes first. Record the results in `NOTES.md`.
- [X] T071 [US5] After the learner's yes:
  - Run `npx wrangler d1 migrations apply learn-mcp-step-06-auth --remote`.
  - Pipe a new 32-byte `BETTER_AUTH_SECRET` into `npx wrangler secret put BETTER_AUTH_SECRET`,
    never printing it.
- [X] T072 [US5] After the learner's yes:
  - Write `.env.live` with the `step-06` owner URL, as T007 did for `step-06-dev`.
  - Run `npm run db:migrate:live`. It applies 4 (`0007` to `0010`) with 0 errors. A second run
    applies none (FR-031, SC-013).
- [X] T073 [US5] Before the Hyperdrive step, read `npx wrangler hyperdrive create --help` and
  `npx wrangler hyperdrive update --help`, and confirm that the flags `scripts/connector-password.ts`
  uses still exist in Wrangler 4.170.0. Fix the script and its test first if they don't.
- [X] T074 [US5] After the learner's yes (asked again, as promised):
  - Run `npm run db:connector:live`. It gives `stockroom_app` a password on `step-06`, then creates
    the Hyperdrive configuration `learn-mcp-step-06` with caching disabled.
  - Put its ID in `wrangler.jsonc`, in place of the placeholder.
  - Run `npx wrangler hyperdrive get <id>`: caching disabled, the origin is the direct host, and the
    user is `stockroom_app`. Record that in `NOTES.md`, without the password.
- [X] T075 [US5] After the learner's yes, run `npm run deploy`. Then check that:
  - the live `/mcp` gives the unauthorized answer
  - steps 01 to 05 still answer at their live addresses (SC-010)

  Record both in `NOTES.md`.
- [X] T076 [US5] Sign up a live test account with a made-up email, and find its company ID
  (`--remote`). After the learner's yes, run `npm run db:seed:live -- <company id>`, and record the
  counts.
- [X] T077 [US5] Check in claude.ai:
  - Add the connector and sign in as the test account.
  - Page through at least two pages, ask for a summary by month, record an order, and see it first
    in the list. Check each answer against `wrangler tail`, and note whether Claude asks to confirm
    the write.
  - Save `claude.png`, cropped, showing paging and the order recorded.

  Then check in Claude Desktop. Record both in `NOTES.md`.
- [X] T078 [US5] Check ChatGPT the same way, and save `chatgpt.png`. Record it in `NOTES.md`.
- [X] T079 [US5] Show that the live requests went through Hyperdrive (FR-033, research R17). After
  the learner's yes, as the owner on `step-06`, right after the client checks:
  - Run the `pg_stat_activity` query in quickstart.md. Expect `stockroom_app` rows named
    `Cloudflare Hyperdrive`, still open after the calls end.
  - Run the least-privilege checks of quickstart.md (SC-007): the connector's flags, no reachable
    `SECURITY DEFINER` function, no view that skips the rules, no materialized view, and
    `stockroom_reader` unable to log in.
  - The learner opens the dashboard's Hyperdrive metrics for `learn-mcp-step-06`: the query counts,
    with the cache status `disabled`.

  Record how each was confirmed in `NOTES.md`.
- [X] T080 [US5] From `wrangler tail`, record in `NOTES.md` (SC-009):
  - the call times while Neon is awake, from claude.ai (95% within 1 s) and ChatGPT (95% within
    3 s), and each median against step 05's
  - the first call after Neon's compute has suspended (within 5 s)
  - the CPU

  A target that is missed goes into the known limits, with the measurements.

**Checkpoint**: the step is live and checked in both clients, with the Hyperdrive evidence.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T081 Finish `step-06-neon-production/NOTES.md` (FR-034):
  - **The top**: the live `/mcp` address, now deployed.
  - **How to run and test it**: PostgreSQL 16 or later and `PG_BIN` for the tests, port `54330`,
    and the two env files.
  - **Prompt 2**: the plan, in short, with a pointer to `specs/step-06-neon-production/`.
  - **Prompt 7**: the deploy, the prompts tried in Claude and ChatGPT with their results, and the
    Hyperdrive evidence.
  - **Known limits**:
    - Neon's owner bypasses the rules
    - the owner could grant itself `TRUNCATE` again
    - the gap if the password changes but Hyperdrive's update fails
    - Wrangler's arguments visible to the learner's own programs while it runs
    - the CPU
    - ChatGPT's calls from Singapore
    - Hyperdrive's idle connections and Neon's suspend
    - no idempotency key for `create_order`
  - **Credits**: who made the branches, the D1 database and the Hyperdrive configuration.
  - **The review**: the end-of-step review (T082).
  - **Practice questions**: an empty, optional heading for the learner's own answers.
  - **Reflection**: the placeholder, last.
- [X] T082 Run the end-of-step review (Panaversity AI Method), and record the grades in
  `NOTES.md`:
  - Grade correctness, security and tenant isolation, and clarity, in rounds toward 9.5.
  - Include a second AI's review: Codex on the same folder, review only, or a zip Claude makes for
    ChatGPT on the web.
  - A failing test always outweighs a grade.
  - Run the type check and the tests again after each round. A fix reaches the live server only with
    a new deploy, after the learner's yes.
- [X] T083 Walk through the submission checklist in `step-06-neon-production/README.md`, and mark
  each item in `NOTES.md` as done, the learner's, or deferred. Run the secret scan from T068 again.
  The fork sync is the local merge commit made during the plan, which goes up with this step.
- [X] T084 Reflection: offer the learner short options for each of the three lines, as in steps 01
  to 05. The learner picks, and Claude polishes them into the last section of
  `step-06-neon-production/NOTES.md`.
- [X] T085 Hand off `step-06-neon-production/`. The learner reads the diff, then commits, tags
  `step-06-done` and pushes in GitHub Desktop. Claude does any of these only if the learner asks
  in their own words, and pushes only to the fork's `origin`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: needs nothing. T005 needs the learner's yes.
- **Foundational (Phase 2)**: needs Setup. It blocks every story.
- **US1 (Phase 3)**: needs Foundational. Every later story runs through its binding and role.
- **US2 (Phase 4)**: needs US1.
- **US3 (Phase 5)**: needs US1. It uses `list_orders` (US2) only to show a new order first, so build
  US2 first.
- **US4 (Phase 6)**: needs US2 and US3, because the data matrix and the query check cover every
  tool.
- **US5 (Phase 7)**: needs US4, because nothing is deployed before the rules and their proof.
- **Polish (Phase 8)**: needs US5, for the URL, the screenshots and the timings.

### Within Each Phase

- Tests come first, and must fail.
- Then `db/` and `src/sales/*`, then the tools, then registering them.
- The migrations are written in number order: `0007` and `0008` (US1), `0009` (US3), `0010` (US4).
  So `step-06-dev` always applies them in order.
- The planted bugs (T064 to T066) run one at a time, each undone before the next.
- A story is done when its tests pass and its checkpoint holds.

### Parallel Opportunities

- Setup: T006 and T007.
- Foundational: T012 and T014, while T010 and T011 are written.
- US1: the three test files T018 to T020 together.
- US2: T034 to T036 together.
- US4: T054 to T058 together, after T053.

## Parallel Example: User Story 4

```text
Task: "T054 [P] [US4] row-level security tests in test/row-level-security.test.ts"
Task: "T055 [P] [US4] data matrix in test/data-matrix.test.ts"
Task: "T056 [P] [US4] query check in test/query-check.test.ts"
Task: "T057 [P] [US4] seed under the rules in test/seed.test.ts"
Task: "T058 [P] [US4] no rows in logs in test/db-errors.test.ts"
```

## Implementation Strategy

### MVP First

1. Phases 1 and 2: the copy, the test server's roles, and `forTenant`.
2. Phase 3, US1: the connector role and the binding. Stop and check that step 05's tools answer
   from `step-06-dev` through Hyperdrive's local binding.

### Incremental Delivery

US2 adds paging and summaries, US3 the write tool, and US4 the rules and their proof. Each is
checked locally on `step-06-dev`.

### One Deploy

As in steps 04 and 05, deploy once, in US5, after the review. The live checks and the screenshots
then show the finished server, with row-level security in place.

## Notes

- **Removed and replaced files**:

  | Removed | Replaced by |
  | --- | --- |
  | `test/read-only.test.ts` (step 05's reader) | `test/connector-role.test.ts` |
  | `scripts/reader-password.ts` | `scripts/connector-password.ts` and `db/connector.ts` |
  | `withReadOnly` in `src/sales/db.ts` | `forTenant` and `runInTenantTransaction` |
  | `DATABASE_URL` (test binding and `.dev.vars`) | the `HYPERDRIVE` binding |

- **New test files beyond plan.md's list**: `test/page-marker.test.ts` and
  `test/sales-db.test.ts`'s rewrite, each serving a requirement already mapped in G4.
- **The migration numbers** changed during task generation, from the plan's first draft, so that
  they follow the order the stories write them. data-model.md and research.md use the new numbers.
- **Practice questions**: the README's practice questions are the learner's own, answered without
  AI. No task touches them.
- **Records**: every learner prompt gets a PHR in `history/prompts/step-06-neon-production/`.
