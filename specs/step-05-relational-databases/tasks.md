---

description: "Task list for Step 05 Relational Databases: a sales database in third normal form"
---

# Tasks: Step 05 Relational Databases, a Sales Database in Third Normal Form

**Input**: Design documents from `specs/step-05-relational-databases/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/mcp-tools.md,
contracts/db-scripts.md, quickstart.md

**Tests**: Included, for three reasons:
- The success criteria need automated tests: SC-001 to SC-008 and SC-011.
- Constitution Principle V maps every requirement to a check (plan.md, G4).
- README prompt 2 asks for tests against a real database that the test run owns, not a mock
  (FR-027).

Tests are written first, and they must fail before the code that makes them pass.

**Organization**: Tasks are grouped by user story, so each story can be built and checked on its
own. The security story (US5) runs before the deploy story (US4), because nothing is deployed
before the security review. Step 04 used the same order.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task belongs to (US1 to US5 in spec.md)

## Path conventions

The step folder `step-05-relational-databases/` is the project root. Paths are relative to it,
unless they start with `specs/`. Run every command from the step folder.

## Rules for every task

- **Account changes**: Each one waits for the learner's yes:
  - creating the D1 database and applying its remote migrations
  - setting secrets
  - running the migrations, the reader password and the seed on `step-05`
  - deploying

  The Neon project and its branches already exist (approved on 2026-12-05).
- **Secrets**: No secret appears in output, chat, specs, NOTES.md, screenshots or logs. That
  covers `BETTER_AUTH_SECRET`, any connection string, and the reader's password. Scripts write
  them only to git-ignored files, or pipe them into Wrangler.
- **Postgres in tests**: The test Postgres is shared by every test file and every run, unlike D1
  and KV, which Vitest isolates. So every test that writes uses a new company ID from
  `uniqueOrgId()` (T016), and any rows it changes are changed inside a transaction that is rolled
  back.
- **Node scripts**: `db/` and `scripts/` run in Node 26, which strips TypeScript types without
  compiling. So they use only erasable syntax (no `enum`, `namespace` or parameter properties),
  `import type` for types, `.ts` extensions in relative imports, and `import pg from "pg"`.
- **Migrations**: A migration file has no `BEGIN` or `COMMIT` of its own: the runner wraps each
  file in one transaction. Once a file has run on `dev` or `step-05`, it is never edited.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Copy step 04 into the step folder, following AGENTS.md "Copying a step" (README
prompt 1). The copy gets its own Worker name and D1 database. `step-05-relational-databases/README.md`
is bootcamp-owned and is never edited or overwritten.

- [X] T001 Show the learner the copy plan for `step-05-relational-databases/` before creating
  anything:
  - **Copy** from `step-04-auth/`:
    - `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc`
    - `.dev.vars.example`, `auth-schema.config.ts`
    - `src/`, `test/` and `migrations/`
  - **Skip**: `README.md` (step 05 has its own), `NOTES.md`, every `.png` file, `node_modules/`,
    `.wrangler/`, `dist/`, `.dev.vars` and `worker-configuration.d.ts` (`npm run typecheck`
    regenerates it).
  - **Rename**: `learn-mcp-step-04` becomes `learn-mcp-step-05`, `compatibility_date` becomes
    `2026-12-05`, and `BETTER_AUTH_URL` becomes
    `https://learn-mcp-step-05.yaseen-fde.workers.dev`.
  - **Remove**: the notes, their tests and the KV binding (README: the notes are gone in this
    step).
  - **Create**, each with approval:
    - the D1 database `learn-mcp-step-05-auth`
    - later, the secrets `BETTER_AUTH_SECRET` and `DATABASE_URL`, and the reader's password on
      `dev` and then on `step-05`
  - **Already made**: the Neon project `learn-mcp`, with the branches `step-05` and `dev`.
  - **By hand**: the approvals above, and the Cloudflare sign-in if Wrangler asks for it.
- [X] T002 Copy the files listed in T001 into `step-05-relational-databases/`, without touching
  `step-05-relational-databases/README.md`.
- [X] T003 Rename step 04 to step 05:
  - **`wrangler.jsonc`**:
    - `name` becomes `learn-mcp-step-05`, and `compatibility_date` becomes `2026-12-05`
    - the D1 `database_name` becomes `learn-mcp-step-05-auth`
    - `BETTER_AUTH_URL` becomes `https://learn-mcp-step-05.yaseen-fde.workers.dev`
    - update the comments
  - **`package.json`**: the `name` `learn-mcp-step-05`, and a description of step 05.
  - **`src/server.ts`**: the server name `learn-mcp-step-05`.
  - **Comments**: any comment in `src/` or `test/` that says which step this is.

  Then search the folder for `step-04` and `step_04`. Every hit that remains must be a deliberate
  reference to the earlier step.
- [X] T004 In `package.json`:
  - Install the new pins (R2): `npm install --save-exact pg@8.23.1` and
    `npm install --save-exact -D @types/pg@8.23.1`.
  - Add the six scripts exactly as the table in
    `specs/step-05-relational-databases/contracts/db-scripts.md` gives them: `db:migrate`,
    `db:migrate:live`, `db:reader`, `db:reader:live`, `db:seed` and `db:seed:live`.
- [X] T005 [P] In `tsconfig.json`:
  - Add `"allowImportingTsExtensions": true`.
  - Add `"db"` and `"scripts"` to `include`.
  - Keep `moduleResolution: "bundler"`, `isolatedModules`, `noEmit` and the two `types`.
- [X] T006 Create the D1 database, with approval (AGENTS.md "Copying a step"):
  - Run `npx wrangler d1 list` to count the databases. At 10, stop and show
    `docs/costs-and-cleanup.md`.
  - Show the learner `npx wrangler d1 create learn-mcp-step-05-auth`, and run it after the yes.
  - Put the new `database_id` in `wrangler.jsonc`, with a short comment that the ID is an
    identifier, not a secret.
  - The `NOTES` KV binding stays until T011, because the baseline (T009) still runs the notes
    code.
- [X] T007 [P] Write the example files and the local secrets file (R17):
  - **`.dev.vars.example`**: keep step 04's two placeholders, `BETTER_AUTH_SECRET=change-me` and
    `BETTER_AUTH_URL=http://localhost:8787`. Add `DATABASE_URL=` with a one-line comment: the
    value comes from `npm run db:reader`.
  - **`.env.example`**: `DATABASE_OWNER_URL=`, with a comment: the `dev` branch's owner URL,
    written by `neonctl` as in quickstart.md.
  - **`.dev.vars`** (untracked):
    - a new 32-byte base64url `BETTER_AUTH_SECRET`, written straight to the file and never printed
    - `BETTER_AUTH_URL=http://localhost:8787`
    - a local `DATABASE_URL` placeholder with no password,
      `postgresql://stockroom_reader@127.0.0.1:54329/stockroom_test?sslmode=disable`, so that
      `wrangler types` adds `DATABASE_URL` to `Env`. T036 replaces it.
- [X] T008 [P] Write `.env` with the `dev` branch's owner URL, never printing it:
  - Run `npx -y neonctl@9.13.0 connection-string dev --project-id <learn-mcp project id>
    --role-name neondb_owner --database-name neondb < /dev/null` inside `$( … )`, as in
    `specs/step-05-relational-databases/quickstart.md`.
  - Check only that the file has one line starting with `DATABASE_OWNER_URL=postgresql://`.
  - Run `git check-ignore -v` on `.dev.vars`, `.env` and `.env.live`. All three must be ignored.
- [X] T009 Take a baseline before any other change:
  - Run `npm run typecheck`. It regenerates `worker-configuration.d.ts` with `DB`,
    `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` and `DATABASE_URL`.
  - Run `npm test`. Step 04's whole suite must pass under the new name.

  Record the test count in `NOTES.md` (T010).
- [X] T010 Start `step-05-relational-databases/NOTES.md`:
  - Put the planned live address `https://learn-mcp-step-05.yaseen-fde.workers.dev/mcp` first,
    marked as not yet deployed (FR-031).
  - Write the README prompt 1 section (FR-030): what was copied, renamed, removed and created, what
    the learner did by hand, and the baseline count.

**Checkpoint**: step 04's server runs as `learn-mcp-step-05`, with its own D1 database.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Remove the notes, then add the test Postgres, the migration runner and the database
access layer. Every story needs them.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T011 Remove the notes from `src/` (FR-003, R15):
  - Delete `src/notes/`, `src/resources/` and `src/prompts/`.
  - Delete `src/tools/create-note.ts`, `list-notes.ts`, `get-note.ts` and `delete-note.ts`.
  - Remove `notesPrefix` and `noteKey` from `src/tenant.ts`.
  - Remove the `NOTES` KV namespace from `wrangler.jsonc`. It was step 04's.
  - Make `src/server.ts` register only `list_company_members`, and declare only
    `tools: { listChanged: false }`.
  - Update the comments that mention notes.
  - Done 2026-12-05. The sign-in scope `notes` became `sales`, and the consent and company pages
    now describe read-only access to the company's sales data. Promising notes there would be
    false once they are gone (FR-003). The sign-in tests were changed to match, and
    `asData` moved from the deleted notes code to `src/tools/results.ts`.
- [X] T012 Move the generic test helpers, then delete the note-only tests:
  - Move `call`, `ToolCall` and `pause` from `test/helpers/notes.ts` into
    `test/helpers/mcp-client.ts`, and update every import.
  - Delete `test/helpers/notes.ts`.
  - Delete `test/create-get.test.ts`, `delete.test.ts`, `list.test.ts`, `persistence.test.ts`,
    `prompt.test.ts`, `resources.test.ts`, `notes-text.test.ts`, `ids.test.ts` and
    `isolation.test.ts`.

  The Notes section at the end lists each one, with what replaces it.
- [X] T013 Adapt the kept tests that used notes:
  - `test/auth-flow.test.ts`, `auth-unauthorized.test.ts`, `choose-company.test.ts`
  - `roles.test.ts`, `security.test.ts`, `tenant.test.ts`
  - `capabilities.test.ts`, `contract.test.ts`
  - `test/helpers/oauth-flow.ts`, `tokens.ts`

  Where a test only needs to show that a token works, call `list_company_members` or `tools/list`
  instead of a note tool. Drop the assertions about note keys, resources and the prompt. Leave
  `client-document-fetch.test.ts`, `password.test.ts` and `smoke.test.ts` unchanged.

  `npm run typecheck` and `npm test` must pass (SC-011).
- [X] T014 Write `test/global-setup.ts`, which runs in Node (R6):
  - **Find the programs**: `initdb` and `pg_ctl`, through `PG_BIN`, then `PATH`, then the highest
    `C:\Program Files\PostgreSQL\<n>\bin`. If none is found, stop with "Install PostgreSQL 16 or
    later, or set PG_BIN".
  - **Call them safely**: use `execFile`, never a shell, because the path has spaces.
  - **The cluster**: it lives in `os.tmpdir()/learn-mcp-step-05-pg`. Run
    `initdb -U postgres --auth=trust --encoding=UTF8 --locale=C` only when its `PG_VERSION` file
    is missing.
  - **Start**:
    - Stop any server left running there.
    - Start one with `pg_ctl start -w`, on `127.0.0.1` at the port `TEST_PG_PORT` or `54329`,
      logging to a file in the same folder.
    - If the port is taken, the error names `TEST_PG_PORT`.
  - **The database**:
    - Run `DROP DATABASE IF EXISTS stockroom_test WITH (FORCE)`, then create it fresh.
    - Drop any database named `scratch_%` that a crashed run left behind.
  - **Teardown**: return a function that stops the server.
- [X] T015 Update `vitest.config.ts` and `test/env.d.ts`:
  - **`vitest.config.ts`**:
    - Add `globalSetup: ["./test/global-setup.ts"]`.
    - Add three test-only bindings beside `TEST_MIGRATIONS`, with the port from
      `process.env.TEST_PG_PORT ?? "54329"`:
      - `DATABASE_URL`:
        `postgresql://stockroom_reader@127.0.0.1:<port>/stockroom_test?sslmode=disable`
      - `TEST_OWNER_DATABASE_URL`:
        `postgresql://postgres@127.0.0.1:<port>/stockroom_test?sslmode=disable`
      - `TEST_PG_MIGRATIONS`: every `db/migrations/*.sql` as `{ name, sql }`, sorted by name, read
        in Node. It is an empty list while the folder is missing.
    - Add a comment that the two URLs are trust logins on a throwaway local server, not secrets.
  - **`test/env.d.ts`**: declare `TEST_OWNER_DATABASE_URL: string` and
    `TEST_PG_MIGRATIONS: { name: string; sql: string }[]` in the `Cloudflare.Env` interface.
  - Done 2026-12-05. Vitest also pre-bundles `pg` (`deps.optimizer.ssr`, with Node's built-in
    modules kept outside). Inside workerd, the plugin couldn't load pg's CommonJS files on this
    Windows path ("Module not found: ./client"). `scripts/migration-files.ts` reads the
    migrations for the config, the global setup and `scripts/migrate.ts` alike.
- [X] T016 [P] Write `test/helpers/pg.ts`:
  - **`ownerClient(database = "stockroom_test")`**: connects to `TEST_OWNER_DATABASE_URL`, with
    the database swapped, and attaches an `error` listener.
  - **`inRolledBackTransaction(client, fn)`**: runs `fn` between `BEGIN` and `ROLLBACK`.
  - **`scratchDatabase()`**: creates `scratch_<random>`, returns a client on it, and drops it
    afterwards.
  - **`uniqueOrgId(prefix)`**: returns `<prefix>-<8 random hex characters>`, which matches
    `ID_PATTERN`.
- [X] T017 Write `test/db-connect.test.ts`. From inside workerd, `ownerClient()` runs `SELECT 1`
  against the throwaway server.

  Run it now, and it must pass. Every database test stands on this socket path, so fix any failure
  here before going on.
- [X] T018 Write `test/migrations.test.ts`, for the runner's part of SC-001 (US1 scenarios 1 to
  4). Each case runs on a `scratchDatabase()`, with small inline migrations:
  - a fresh run applies every file in order and records each one
  - a second run applies none
  - a failing second file leaves neither its table nor its record, and the error names the file
  - an applied file that was edited stops the run, which names the file and applies nothing
  - a repeated number, or a name in the wrong form, is refused before anything runs

  It must fail, because `db/runner.ts` doesn't exist yet.
- [X] T019 Write `db/runner.ts`, `applyMigrations(client, migrations, log)`, with no Node APIs
  (R5):
  - **Names**: check that every name matches `^\d{4}_[a-z0-9_]+\.sql$`, with unique, increasing
    numbers.
  - **Lock and records**:
    - Take `pg_advisory_lock` with a fixed key, and release it in `finally`.
    - Create `meta` and `meta.schema_migrations` if they are missing.
  - **Checksums**: compute each file's SHA-256 in hex with `crypto.subtle`.
  - **Each file**:
    - If its checksum matches the record, skip it.
    - If the checksum has changed, stop, naming the file.
    - Otherwise `BEGIN`, run the file, insert its record, and `COMMIT`.
    - On an error, `ROLLBACK` and stop, naming the file.
  - **Return** `{ applied, skipped }`.

  T018 must now pass.
- [X] T020 Extend `test/global-setup.ts`:
  - Once `stockroom_test` is created, apply `db/migrations/*.sql` (none yet) through
    `db/runner.ts`.
  - Then, if the role `stockroom_reader` exists, run `ALTER ROLE stockroom_reader LOGIN`. Trust
    login needs no password.
- [X] T021 [P] Write `scripts/migrate.ts`, the Node 26 command
  (`specs/step-05-relational-databases/contracts/db-scripts.md`):
  - Read `DATABASE_OWNER_URL`. If it is missing, name the env file.
  - Read and sort `db/migrations/*.sql`.
  - Connect with an `error` listener, and call `db/runner.ts`.
  - Print one line per file, then the counts.
  - On a failure, exit `1` naming the file, with any URL in the error masked.
- [X] T022 [P] Write `test/sales-db.test.ts`, which checks `withReadOnly` against
  `env.TEST_OWNER_DATABASE_URL`:
  - `query(sql\`SELECT $1::text AS org\`)` returns the company it was given.
  - An `INSERT` inside it is refused as a write in a read-only transaction.
  - A `SELECT pg_sleep(6)` is stopped by the 5 s statement timeout, and becomes the retryable
    error.

  It must fail, because `src/sales/db.ts` doesn't exist yet.
- [X] T023 Write `src/sales/db.ts` (R2, R3, R13):
  - **The `sql` tag**: it returns a branded constant and refuses interpolated values
    (`...values: never[]`), so every query is fixed text.
  - **`withReadOnly(databaseUrl, orgId, work)`**:
    - Open a `pg` `Client`, with `connectionTimeoutMillis: 10000` and `query_timeout: 8000`.
    - Attach `client.on("error", …)` before `connect()`.
    - Run `BEGIN READ ONLY` and `SET LOCAL statement_timeout = '5s'`.
    - Call `work({ query, catalog })`, then `COMMIT`. Always `end()` in `finally`.
  - **`query(fixedSql, ...rest)`**: sends `[orgId, ...rest]`. Every business query gets the
    company as `$1`, and can't forget it.
  - **`catalog(fixedSql)`**: sends no values. Only `src/sales/schema-info.ts` uses it, and only to
    read the catalog.
  - **Errors**:
    - A connection error, a timeout or a drop becomes a `DatabaseUnavailableError`, with a
      `crypto.randomUUID()` reference.
    - The log is one JSON line, `{ event: "db_error", org, ref, kind, code }`, with any
      `postgres://…@` or `postgresql://…@` masked.
    - No error message carries connection details.

  T022 must now pass.

**Checkpoint**: the suite is green without notes, the throwaway Postgres starts, the runner works,
and a Worker can read inside a read-only transaction.

---

## Phase 3: User Story 1 - The sales history becomes a well-designed database (Priority: P1) 🎯 MVP

**Goal**: Six migrations do the work:
- They load the messy spreadsheet into staging.
- They take it through 1NF, 2NF and 3NF, and add the database's rules.
- They keep the price on purpose, and log the conflicts.
- They create the read-only role.

The seed copies the demo data.

**Independent Test**: On an empty database, the migrations run with no errors. The totals
reconcile, the bad rows are refused, and the anomaly queries show their problems (spec, US1).

### Tests for User Story 1 (write first; they must fail) ⚠️

- [X] T024 [P] [US1] Write `test/design.test.ts`, with `ownerClient()` on `stockroom-demo`:
  - **SC-002**: The order lines, the units and the revenue are the same in three places: in
    `public.order_items`, in `staging.sales_1nf`, and in `staging.flat_sales` with its cells
    split.
  - **US1 scenario 6**: each customer email, product code and category code appears exactly once.
  - **FR-012**: at least two products were never sold.
  - **FR-011**: `staging.resolved_conflicts` lists the planted city, product-name and
    product-category conflicts, and each kept value comes from the latest order.
  - **SC-004**: in a rolled-back transaction, raising a `list_price` leaves every past order's
    total unchanged.
  - **SC-003**: each of these is refused, each inside its own rolled-back transaction:
    - a missing required value
    - a quantity of zero or less
    - a negative price
    - a second customer with the same email in the same company
    - an order line for a product that doesn't exist
    - an order line that points at another company's product

    The same email in two companies is accepted.
- [X] T025 [P] [US1] Write `test/first-normal-form.test.ts`:
  - On a `scratchDatabase()`, create `staging.flat_sales` as in data-model.md.
  - Insert one good row, and one row whose lists don't line up.
  - Run the `0002` SQL from `env.TEST_PG_MIGRATIONS`.
  - Expect an error naming the bad row's `row_no`, with nothing written to `staging.sales_1nf`.
- [X] T026 [P] [US1] Write `test/seed.test.ts`, for FR-013 and SC-001's last two cases:
  - `seedCompany(client, uniqueOrgId("seed"))` copies every `stockroom-demo` table, and the
    counts equal the demo's.
  - A second call copies nothing, and reports the existing order count.
  - `bad id!` is refused.
  - The ID pattern in `db/seed.ts` equals `ID_PATTERN` in `src/tenant.ts`.
- [X] T027 [P] [US1] Write `test/read-only.test.ts`, for FR-014 and the database half of SC-007.
  Connected as `stockroom_reader` through `env.DATABASE_URL`:
  - `SELECT` works on every table in `public` and `staging`.
  - `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `CREATE TABLE` and `DROP TABLE` are refused, even
    after `SET TRANSACTION READ WRITE`.
  - `meta.schema_migrations` can't be read.
  - `SHOW default_transaction_read_only` returns `on`.

### Implementation for User Story 1

- [X] T028 [US1] Write `scripts/generate-sample-data.ts` (R7), then run it once. It writes
  `db/migrations/0001_staging_flat_sales.sql`, holding the schema `staging`, `staging.flat_sales`
  as in data-model.md, and the rows.
  - **The data**:
    - a seeded random generator, so the output is reproducible
    - Pakistani cities, amounts in PKR, and made-up names, with emails only on `example.com`
    - twelve months, from `2025-12-01` to `2026-11-30`
    - at least 30 customers, 25 coded products in 5 coded categories, and 200 orders that split
      into 400 lines
    - every row under `stockroom-demo`
  - **The planted problems**, with fixed names the tests can look for:
    - one customer with two cities
    - one product spelled two ways
    - one product under two categories
    - at least three rows with several products per cell, with lists in step, separated by `; `
    - one product that appears in a single row
    - one real price change
  - **Safety**: it refuses to overwrite an existing `0001`, and prints the counts and the planted
    problems.
  - Done 2026-12-05. The plan (names, planted problems, sizes) is in `scripts/sample-data-plan.ts`,
    which the tests read too. The output has 394 rows for 200 orders and 400 lines. The email
    written with capitals is on one order (two rows).
- [X] T029 [US1] Write `db/migrations/0002_first_normal_form.sql`:
  - `staging.sales_1nf`, as in data-model.md
  - a `DO` block that raises an exception naming the first row whose list lengths differ
  - an `INSERT … SELECT` with `unnest(string_to_array(…, '; '), …) WITH ORDINALITY`. It trims the
    values, lower-cases the emails, and casts the prices and quantities.
- [X] T030 [US1] Write `db/migrations/0003_second_normal_form.sql`:
  - **The tables**, each with the keys, foreign keys and checks in data-model.md:
    - `staging.resolved_conflicts`
    - `public.products`, keeping `category_code` and `category_name` for now
    - `public.orders`, keeping the three customer columns for now
    - `public.order_items`
  - **Filling them**: from `staging.sales_1nf`, where the most recent order wins
    (`DISTINCT ON … ORDER BY order_date DESC, order_number DESC`).
  - **The log**: every replaced product name and category goes into `resolved_conflicts`.
- [X] T031 [US1] Write `db/migrations/0004_third_normal_form.sql`:
  - **New tables**: `public.categories` and `public.customers`. The most recent order wins, the
    conflicts are logged, and `customer_id` is numbered in email order within each company.
  - **`orders.customer_id`**: add it, fill it, then make it `NOT NULL` with its foreign key. Then
    drop the three customer columns.
  - **`products`**: drop `category_name`, and add the foreign key to `categories`.
  - **Indexes**: the ones in data-model.md.
- [X] T032 [US1] Write `db/migrations/0005_catalog_and_descriptions.sql`:
  - two never-sold products for `stockroom-demo`, in existing categories
  - `COMMENT ON TABLE` for all seven tables. These give `describe_schema` its one-line purposes.
  - the last checks: names not blank, and emails in lower case with an `@`
- [X] T033 [US1] Write `db/migrations/0006_reader_role.sql` (R4):
  - Create `stockroom_reader`, `NOLOGIN`, if it is missing.
  - `GRANT CONNECT` on the current database, in a `DO` block using
    `format('%I', current_database())`.
  - `GRANT USAGE` on `public` and `staging`, and `SELECT` on all their tables.
  - `ALTER DEFAULT PRIVILEGES` in both schemas, `GRANT SELECT ON TABLES`.
  - `ALTER ROLE stockroom_reader SET default_transaction_read_only = on`.
  - Nothing on `meta`.
- [X] T034 [P] [US1] Write the seed (contracts/db-scripts.md):
  - **`db/seed.ts`**: `seedCompany(client, orgId)`, with no Node APIs.
    - It checks the ID pattern.
    - In one transaction, it copies every `stockroom-demo` row into `orgId`, swapping only
      `org_id`. That covers both staging tables, the conflict log and the five business tables.
    - If the company already has orders, it copies nothing.
    - It returns the counts.
  - **`scripts/seed.ts`**: reads the ID from the arguments, calls `db/seed.ts`, and prints the
    counts or the "already has N orders" line.
- [X] T035 [P] [US1] Write `scripts/reader-password.ts` (contracts/db-scripts.md):
  - **The password**: generate 32 random bytes as base64url, and run
    `ALTER ROLE stockroom_reader LOGIN PASSWORD` with `client.escapeLiteral`.
  - **The reader URL**: build it from the owner URL, changing the user, the password, the host (to
    the `-pooler` one) and `sslmode=require`.
  - **`--dev-vars`**: replace or add the `DATABASE_URL=` line in `.dev.vars`.
  - **`--secret`**: pipe the URL into the standard input of `npx wrangler secret put DATABASE_URL`.
    On Windows, start it with `shell: true`. That is safe because the arguments are fixed.
  - **Output**: neither the URL nor the password is printed.
  - Done 2026-12-05, with two changes. The URL asks for `sslmode=verify-full`, not `require`: pg
    treats `require` as `verify-full` today and warns that pg 9 will check less, so this keeps the
    same checks without the warning (`scripts/owner-url.ts` does the same for the owner URLs).
    And the password change commits only after the URL is stored, so a failure keeps the old one.
- [X] T036 [US1] Run `npm test` until T018 and T024 to T027 pass, along with every earlier test.
  Then, on the `dev` branch:
  - Run `npm run db:migrate`. It must apply 6, with 0 errors.
  - Run `npm run db:reader`. It replaces the placeholder in `.dev.vars`.
  - Run the update, insert and delete anomaly queries on `staging.flat_sales`, and keep each query
    with its result for `NOTES.md`.
  - Done 2026-12-05. `npm test`: 160 tests in 18 files passed. On `dev`: `6 applied, 0 already
    applied, 0 errors`, then `0 applied, 6 already applied` on a second run. `db:reader` wrote
    `.dev.vars` without printing anything, and the anomaly queries ran as the read-only account.
- [X] T037 [US1] Write the README prompt 2 to 5 sections of `NOTES.md` (FR-030):
  - **Prompt 2, the plan**: why `pg` (step 6 puts Hyperdrive in front of it), the migration
    runner, the branches and the test database.
  - **Prompt 3, the connection**:
    - the connection and the secrets, without a value
    - how to run the migrations
    - tables, rows, primary keys and foreign keys, explained with this step's tables
  - **Prompt 4, the flat table**: its three anomalies, with the T036 queries and results.
  - **Prompt 5, the design**:
    - the 1NF, 2NF and 3NF walkthrough: the rule, the exact columns that break it, and the
      migration that fixes it
    - the price kept on purpose, and the company in every key
    - the database rules
    - the conflict rule, with every replaced value from `staging.resolved_conflicts`
    - the seed
    - the Mermaid ER diagram from data-model.md

**Checkpoint**: the design is live on `dev`, and US1's tests pass.

---

## Phase 4: User Story 2 - Ask business questions about your own company's sales (Priority: P2)

**Goal**: `answer_business_question` answers ten fixed questions, for the caller's company only.

**Independent Test**: With two companies' data loaded, every answer matches the one worked out by
hand, and no answer crosses companies (spec, US2).

### Tests for User Story 2 (write first; they must fail) ⚠️

- [X] T038 [US2] Write `test/fixtures/sales.ts`, and load it in `test/global-setup.ts`:
  - **`loadFixtureCompany(client, orgId, variant)`**, where `variant` is `"A"` or `"B"`: it
    inserts a small company of customers, categories, products, orders and lines.
    - Variant A has a product never sold, a customer with several orders, and a line sold below
      today's catalog price, so that every question has a real answer.
    - Variant B reuses one of A's emails and one of its product codes.
  - **The expected answers**: A's answer to each of the ten questions, and B's answer to two of
    them. Each is worked out by hand in a comment, with money as exact strings.
  - **`test/global-setup.ts`**: after the migrations, load A as `fixture-a` and B as `fixture-b`.
  - Done 2026-12-05. A has 5 orders in January to March 2026, with two ties to check the sort by
    name. B shares A's email `ali@example.com` and product code `P-2`.
- [X] T039 [P] [US2] Write `test/questions.test.ts`, for SC-005, FR-016, FR-020 to FR-023 and
  SC-007's no-email rule:
  - **Sign in**: `seedPerson({ userId, orgId: "fixture-a", role: "member" })`, then
    `connectClient("modern", { token })`.
  - **Answers**: call all ten questions with `call()`. Each equals its fixture, with money as exact
    strings.
  - **Arguments**:
    - `from_month` and `to_month` narrow an answer, and the period is stated.
    - `limit` is used, and the contract's row caps hold.
  - **Edge cases**:
    - a company with no rows (`uniqueOrgId("empty")`) gets the "no sales data yet" message
    - a period outside the data gets the company's data range
  - **Refused before any query**: `from_month` after `to_month`, an unknown question, a bad
    month, and `limit: 21`.
  - **Emails**: no answer contains an `@`.
  - Done 2026-12-05, with three more cases: the demo company's lists stop at 20 rows ("20 of
    25"), an empty `repeat_customers` says no one ordered twice, and an argument the tool doesn't
    have (`sql`) is refused.
- [X] T040 [P] [US2] Write `test/sales-isolation.test.ts`, for SC-005, FR-008 and FR-019:
  - One person in `fixture-a` and one in `fixture-b` call every question.
  - No answer to one holds a customer, product, order or total that belongs only to the other.
  - The shared email and product code show only their own company's numbers.

### Implementation for User Story 2

- [X] T041 [P] [US2] Write `src/sales/periods.ts`:
  - It turns the optional `from_month` and `to_month` into `[firstDay, dayAfter)`.
  - Without them, it uses the company's own first and last order months.
  - It refuses `from_month` after `to_month`.
- [X] T042 [US2] Write `src/sales/questions.ts`: ten `sql` constants, each with
  `WHERE org_id = $1`, and their row shapers, as in contracts/mcp-tools.md:
  - revenue worked out in `numeric`, with money sent as strings with two decimals
  - dates made with `to_char`, and ties sorted by name
  - the limit as a parameter in the ranked questions
  - the caps: 20 rows in lists, and 24 months
- [X] T043 [US2] Write `src/tools/answer-business-question.ts`:
  - the input and output as Zod 4 `z.object`s, as in the contract
  - the description and annotations, word for word from the contract
  - the database call `withReadOnly(env.DATABASE_URL, identity.orgId, …)`
  - a text summary, plus `structuredContent`
  - a `DatabaseUnavailableError` turned into the retryable `isError` result, through
    `src/tools/results.ts`
  - Done 2026-12-05. The input is a strict object, so an unknown argument is refused rather than
    dropped. Any other error returns a reference that matches a log line with the company first
    (`unexpectedErrorResult` in `src/tools/results.ts`). Each query also counts its rows before
    `LIMIT`, so a cut list says "The list shows 20 of 25 rows". The description is the
    contract's wording, with the ten names in one sentence instead of a Markdown list.
- [X] T044 [US2] Register the tool in `src/server.ts`. Extend `test/capabilities.test.ts` and
  `test/contract.test.ts` for it: its name, its annotations, an input schema with no free-text
  field, and its output schema.

  `npm test` must pass.

  Done 2026-12-05: 210 tests in 20 files passed.

**Checkpoint**: Stockroom's question, "who bought the most last month?", is answered from the
caller's own data.

---

## Phase 5: User Story 3 - The model explains the design and why normalization matters (Priority: P3)

**Goal**: `describe_schema` and `compare_designs`.

**Independent Test**: The description matches the catalog, and on the demo data every planted
anomaly is reported (spec, US3).

### Tests for User Story 3 (write first; they must fail) ⚠️

- [X] T045 [P] [US3] Write `test/describe-schema.test.ts`, for SC-006 and FR-015. A person whose
  company was copied with `seedCompany(owner, uniqueOrgId("schema"))` calls the tool:
  - **Completeness**: every table, column, primary key and foreign key in `public` and `staging`
    appears. The test reads them from the catalog as the owner.
  - **Purposes**: they match the table comments.
  - **Counts and dates**: the row counts are the caller's company's, and `company_first_order`
    and `company_last_order` are set.
  - **Hidden**: `meta` is absent.
  - Done 2026-12-05, with a sixth case: a company with no data gets zero rows and no dates.
- [X] T046 [P] [US3] Write `test/compare-designs.test.ts`, for SC-006 and FR-017. The same kind of
  copied company compares each of the six questions. Each planted anomaly that affects a question
  appears in its `anomalies`:
  - the customer with two cities, for `best_customers` and `revenue_by_city`
  - the product spelled two ways, for `top_products`
  - the product under two categories, for `revenue_by_category`
  - the cells with several products, for `monthly_revenue`, with `rows_skipped` of at least 3

  Also:
  - `unsold_products` explains that the flat design can't record those products.
  - A company with no flat rows gets a clear message.
  - No answer contains an `@`.

### Implementation for User Story 3

- [X] T047 [P] [US3] Write `src/sales/schema-info.ts`:
  - the catalog queries (R11), through `catalog()`
  - one fixed count query per table, through `query()`
- [X] T048 [P] [US3] Write `src/sales/compare.ts` (R12):
  - the six flat queries, in the style of a spreadsheet pivot, counting the rows they skip because
    a cell holds several values
  - the differences between the flat and the normalized answers
  - the anomalies, read from `staging.resolved_conflicts`
  - Done 2026-12-05. The normalized side reuses each question's own query (`runQuestion`, split
    out of `answerQuestion`). For `unsold_products` the anomalies are computed from the data: a
    product with no line anywhere is an insert anomaly, and a product on a single line (P-25) a
    delete anomaly. A test checks that no difference is left unexplained.
- [X] T049 [US3] Write `src/tools/describe-schema.ts`: input `z.object({})`, the output from the
  contract, and the description and annotations word for word.
- [X] T050 [US3] Write `src/tools/compare-designs.ts`: an input enum of the six names plus the
  months, the output from the contract, and the description and annotations word for word.
- [X] T051 [US3] Register both tools in `src/server.ts`. Extend `test/capabilities.test.ts` and
  `test/contract.test.ts` to four tools in all.

  `npm test` must pass.

  Done 2026-12-05: 234 tests in 22 files passed.
- [X] T052 [US3] Write the README prompt 6 section of `NOTES.md` (FR-030): the three tools, the
  ten questions, and why the model never writes SQL.

**Checkpoint**: all three sales tools work locally against the throwaway database.

---

## Phase 6: User Story 5 - A reviewer can trust the data access (Priority: P5, done before the deploy)

**Goal**: The security review is done, with proof that errors and inputs are safe.

**Independent Test**: The error path leaks nothing. No input accepts query text, a company or a
user. The secret scan is clean (spec, US5).

- [X] T053 [P] [US5] Write `test/db-errors.test.ts`, for SC-008, FR-024 and FR-025. Call
  `withReadOnly` with a URL to a closed port, and then with an unknown user. Each time:
  - the error is a `DatabaseUnavailableError` with a reference
  - its message holds no URL, password or stack
  - the log line holds the company, and any URL in it is masked
  - the tool result is the retryable `isError` text from `src/tools/results.ts`
  - Done 2026-12-05. The tool half runs each sales tool with `DATABASE_URL` pointing at a
    closed port, through `withEnv` from `cloudflare:workers`, which replaces the env for one
    request.
- [X] T054 [P] [US5] Extend `test/contract.test.ts` for the input half of SC-007:
  - No tool input has a property beyond the enums, the months and `limit`.
  - No property name contains `sql`, `query`, `org`, `company`, `tenant` or `user`.
  - Every tool has all four annotations.
  - Done 2026-12-05. `list_company_members`, unchanged from step 04, takes one more input,
    `cursor`: a page marker the server issued, at most 200 characters, checked before any read.
    It isn't query text, a company or a user, so the test names it as the one exception and
    checks its length limit.
- [X] T055 [US5] Review the security of the whole step folder:
  - **Queries**: fixed SQL only, through the `sql` tag, and the company as `$1` in every business
    query.
  - **Connections**: one connection per call, closed in `finally` (FR-024).
  - **The reader role**: its grants.
  - **Errors**: the error messages and the logs.
  - **Scripts**: the seed and the password script.
  - **A secret scan**:
    - `.dev.vars`, `.env` and `.env.live` are ignored.
    - No secret value, connection string with a password, or account ID appears in the step, its
      specs or its records.

  Fix or explain every finding in `NOTES.md`.

  Done 2026-12-05. See "The security review" in `NOTES.md`. Sending the reader's password as its
  SCRAM hash was tried and then removed, because Neon accepts only plaintext passwords. It is
  recorded as a known limit.
- [X] T056 [US5] Run the pre-deploy checks:
  - `npm ci`, `npm run typecheck` and `npm test`, all clean.
  - `npx wrangler deploy --dry-run --outdir .wrangler/dry-run`, for the bundle size against the
    free plan's limit.

  Record the counts and the size in `NOTES.md`.

  Done 2026-12-05: 243 tests in 24 files passed. Three of them, for the removed password hash, went
  with it, which leaves 240 tests in 23 files. The bundle is 3,980.09 KiB uncompressed (706.65 KiB
  gzip). Cloudflare's limit counts only the uncompressed size: 64 MiB on both plans.

**Checkpoint**: ready to deploy.

---

## Phase 7: User Story 4 - The same in ChatGPT, on the live server (Priority: P4)

**Goal**: `learn-mcp-step-05` is live on the fresh `step-05` branch, and checked in claude.ai,
Claude Desktop and ChatGPT.

**Independent Test**: In each client, the model explains the schema and answers the questions
from the tools. The screenshots are saved (spec, US4).

- [X] T057 [US4] Check locally with the MCP Inspector, on `npm run dev` and the `dev` branch:
  - Run `npx wrangler d1 migrations apply learn-mcp-step-05-auth --local`.
  - Sign up a test account with a made-up email.
  - Find its company ID with the query in contracts/db-scripts.md (`--local`), and run
    `npm run db:seed -- <id>`.
  - Call the three tools, and record the results in `NOTES.md`.
  - Done 2026-12-05, with a script that does what the Inspector does (dynamic registration, the
    sign-in pages, consent, PKCE), instead of the Inspector's page, to save memory on a 3.9 GB
    computer. The script stayed in the scratchpad, so it isn't committed. All three tools answered
    from the `dev` branch over verified TLS. The results are in `NOTES.md`.
- [X] T058 [US4] After the learner's yes:
  - Run `npx wrangler d1 migrations apply learn-mcp-step-05-auth --remote`.
  - Pipe a new 32-byte `BETTER_AUTH_SECRET` into `npx wrangler secret put BETTER_AUTH_SECRET`,
    never printing it.
  - Done 2026-12-05. Wrangler created the Worker to hold the secret, since it wasn't deployed yet.
- [X] T059 [US4] After the learner's yes:
  - Write `.env.live` with the `step-05` branch's owner URL, as T008 did for `dev`.
  - Run `npm run db:migrate:live`. It must apply 6 with 0 errors on the fresh branch (FR-028).
  - Run `npm run db:reader:live`.
  - Done 2026-12-05: 6 applied, 0 errors. The reader's URL is the Worker's `DATABASE_URL` secret.
- [X] T060 [US4] After the learner's yes, run `npm run deploy`. Then check that:
  - the live `/mcp` gives the unauthorized answer
  - steps 01 to 04 still answer at their live addresses (SC-010)

  Record both in `NOTES.md`.

  Done 2026-12-05: `401` with `WWW-Authenticate`. Steps 01 to 03 list their tools, and step 04
  answers `401`. The checks used DNS over HTTPS, because this computer's DNS fails for `workers.dev`.
- [X] T061 [US4] Sign up a live test account with a made-up email. Find its company ID
  (`--remote`), and run `npm run db:seed:live -- <id>`.
  - Done 2026-12-05: "Live Check's company", seeded with the full demo data.
- [X] T062 [US4] Check in claude.ai:
  - Add the connector and sign in as the test account.
  - Ask the five prompts in quickstart.md, and check each answer against `wrangler tail`.
  - Save `claude.png`, cropped, showing the schema explained and a business question answered.

  Then check in Claude Desktop. Record both in `NOTES.md`.
  - claude.ai done 2026-12-05: all five prompts correct, checked against the tail, and
    `claude.png` saved. Claude Desktop done too (Manual mode, Allow once): correct.
- [X] T063 [US4] Check ChatGPT the same way, and save `chatgpt.png`. Record it in `NOTES.md`.
  - Done 2026-12-05: every figure correct, with "9 tables" and made-up example rows around them.
- [X] T064 [US4] From `wrangler tail`, record in `NOTES.md` the call times, awake and after an idle
  period, and the CPU, for SC-009 and the known limits.
  - Done 2026-12-05. After an idle period: met (4.2 s and 5.5 s). Awake: met from Claude (IAD, about
    1 s), not from ChatGPT (SIN, 3.6 to 5.5 s). CPU 0 to 164 ms, all `ok`.

**Checkpoint**: the step is live and checked in both clients.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T065 Finish `step-05-relational-databases/NOTES.md`:
  - **The top**: the live `/mcp` address, now deployed, and the done-when answer.
  - **How to run and test it**: including PostgreSQL 16 or later for the tests, and `PG_BIN`.
  - **Prompt 7**: the deploy, the fresh branch, and the prompts tried in Claude and ChatGPT, with
    their results.
  - **Credits**: who created the Neon project and branches.
  - **The known limits**:
    - the CPU
    - Neon waking up
    - the reader password's rotation
    - the branch limit
    - the made-up sample data
  - **The review**: the end-of-step review.
  - **Practice questions**: an empty, optional heading for the learner's answers.
  - **Reflection**: the placeholder, last.
  - Done 2026-12-05. Added the done-when answer, "Run", "Test", "Known limits" (with SC-009 from
    Singapore, D1 in APAC, ChatGPT's made-up details and no row-level security yet), "Credits",
    "Practice questions" and the Reflection placeholder.
- [X] T066 Run the end-of-step review (Panaversity AI Method), and record the grades in
  `NOTES.md`:
  - Grade correctness, security and tenant isolation, and clarity, in rounds toward 9.5.
  - Include a second AI's review: Codex on the same folder, review only, or a zip Claude makes for
    ChatGPT on the web.
  - A failing test always outweighs a grade.
  - Run the typecheck and the tests again after each round.
  - Done 2026-12-05. Round 1 (Claude): stored values JSON-quoted in `compare_designs`, a guard
    against Neon's pooled host for the owner scripts, `describe_schema`'s description and
    `quickstart.md` fixed. Round 2 (Codex, read-only: 8, 9, 9): `compare_designs` now compares
    every row and says which lists it cut, and `rows_skipped` counts every row. 243 tests pass.
    Final grades 9.5, 9.5, 9.5. The fixes reach the live server only with a new deploy.
- [X] T067 Walk through the submission checklist in `step-05-relational-databases/README.md`, and
  mark each item in `NOTES.md` as done, the learner's, or deferred. Run the secret scan from T055
  again.
  - Done 2026-12-05. Ten items done, the Reflection and the tag and push are the learner's, and
    the form comes later. The scan found no secret, only 3 harmless matches.
- [X] T068 Reflection: offer the learner short options for each of the three lines, as in steps 01
  to 04. The learner picks, and Claude polishes them into the last section of
  `step-05-relational-databases/NOTES.md`.
  - Done 2026-12-05. The learner picked normalization (what I learned), Neon refusing the password
    hash (what was hard), and row-level security (what next). The same answer approved a redeploy
    of the review's fixes: version `a867f23e-a23c-4189-97c4-f150a7782125`, checked live.
- [X] T069 Hand off `step-05-relational-databases/`. The learner reads the diff, then commits, tags
  `step-05-done` and pushes in GitHub Desktop. Claude does any of these only if the learner asks
  in their own words, and pushes only to the fork's `origin`.
  - Done 2026-12-05. The learner asked Claude to do it ("tum arr doo jaldee arooo"), so Claude
    committed the step, its specs and its prompt records, tagged the commit `step-05-done`, and
    pushed both to the fork's `origin`. Step 04's commit went up with it. Its tag waits for its
    Reflection and defence video.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: needs nothing. T006 needs the learner's yes.
- **Foundational (Phase 2)**: needs Setup. It blocks every story.
- **US1 (Phase 3)**: needs Foundational. US2 and US3 need its migrations, and US3 also needs
  T034's seed.
- **US2 (Phase 4)** and **US3 (Phase 5)**: each needs US1, and they are otherwise independent.
  Their edits to `src/server.ts` and to the capabilities and contract tests (T044, T051) must run
  one after the other.
- **US5 (Phase 6)**: needs US2 and US3, so that it reviews every tool.
- **US4 (Phase 7)**: needs US5, because nothing is deployed before the review.
- **Polish (Phase 8)**: needs US4, for the URL, the screenshots and the timings.

### Within Each Phase

- Tests come first, and must fail.
- Then the `src/sales/*` modules, then the tools, then registering them.
- The migrations T028 to T033 go strictly in order, since each builds on the one before.
- A story is done when its tests pass and its checkpoint holds.

### Parallel Opportunities

- Setup: T005, T007 and T008.
- Foundational: T016 while T014 and T015 are written, then T021 alongside T022.
- US1: the four test files T024 to T027 together, then T034 and T035 alongside the migrations.
- US2: T039 and T040 together, then T041 alongside T042.
- US3: T045 and T046 together, then T047 and T048 together.
- US5: T053 and T054.

## Parallel Example: User Story 1

```text
Task: "T024 [P] [US1] design tests in test/design.test.ts"
Task: "T025 [P] [US1] 1NF list check in test/first-normal-form.test.ts"
Task: "T026 [P] [US1] seed tests in test/seed.test.ts"
Task: "T027 [P] [US1] read-only role tests in test/read-only.test.ts"
```

## Implementation Strategy

### MVP First

1. Phases 1 and 2: the copy, the removed notes, the test Postgres, the runner and the database
   layer.
2. Phase 3, US1: the design. Stop and check that the migrations run cleanly on `dev`, and that the
   design tests pass.
3. Phase 4, US2: the first useful tool, which answers Stockroom's ask.

### Incremental Delivery

US3 adds the explanations, US5 makes the step reviewable, and US4 takes it live, once. Polish
finishes NOTES.md.

### One Deploy

As in step 04, deploy once, after US5, so that the live checks and the screenshots show the
finished server.

## Notes

- **Removed tests (T012)**:

  | Removed | Replaced by |
  | --- | --- |
  | `isolation.test.ts` (notes per person and company) | `sales-isolation.test.ts` and `design.test.ts` (the company in every key) |
  | `create-get`, `delete`, `list`, `persistence`, `prompt`, `resources`, `notes-text`, `ids` | nothing: the README removes their features (FR-003) |
  | `helpers/notes.ts` | `call`, `ToolCall` and `pause` moved to `helpers/mcp-client.ts` |

- **New test files beyond plan.md's list**:
  - `db-connect.test.ts`, which proves the socket path first
  - `sales-db.test.ts`, which checks the read-only transaction and the timeout
  - `first-normal-form.test.ts`, which checks 0002's list check

  Each serves a requirement already mapped in G4.
- **Practice questions**: The README's practice questions are the learner's own, answered without
  AI. No task touches them.
- **Records**: Every learner prompt gets a PHR in `history/prompts/step-05-relational-databases/`.
