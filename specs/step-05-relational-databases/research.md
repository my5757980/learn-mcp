# Research: Step 05 Relational Databases

Each decision says what was chosen, why, and what else was considered. Claims about libraries and
services were checked on 2026-12-05 in the official docs (through Context7), in the installed
tools, or with a small spike on this machine. None is assumed.

## R1. The Neon project and its branches (done on 2026-12-05)

- **Decision**: The project is `learn-mcp`, in region `aws-us-east-1`, with Postgres 18. Its
  branches:
  - `main`, the empty default
  - `step-05`, made from `main`
  - `dev`, made from `step-05`

  Every branch has the database `neondb`, owned by the role `neondb_owner`.
  - The learner approved creating them and authorized the Neon CLI in their browser.
  - Claude created them with `neonctl` 9.13.0 and `--no-secrets`, so no password appeared in any
    output.
- **Rationale**:
  - Claude and ChatGPT call MCP servers from data centres in the US, so the Worker usually runs
    in a US location, and `us-east-1` keeps the hop from the Worker to the database short.
  - Postgres 18 matches the local test server (18.1, R6).
  - `step-05` comes from `main` because this is the first step on Neon. From step 6, each step's
    branch comes from the previous step's branch (AGENTS.md).
- **Alternatives considered**:
  - The Neon connector's `create_project`. Rejected: it returns a connection string with the
    password, which would put a secret into the chat (constitution IV).
  - The Neon console. It works, but the learner would have to click through it and copy
    connection strings by hand.
  - Singapore or Frankfurt, which are closer to the learner but farther from the callers.
- **Notes**:
  - Run `neonctl` with `--org-id` and with no input (`< /dev/null`). Without them, `projects list`
    waited at a hidden prompt.
  - The CLI's sign-in lives in `~/.config/neon`.

## R2. Reaching Neon from the Worker

- **Decision**: Use node-postgres (`pg` 8.23.1, with `@types/pg` 8.23.1).
  - Each tool call gets its own `Client`, with an `error` listener attached before `connect()`.
  - The call runs one transaction, `BEGIN READ ONLY` then `SET LOCAL statement_timeout = '5s'`,
    and `client.end()` runs in a `finally`.
  - Client options: `connectionTimeoutMillis: 10000`, which covers a sleeping Neon compute waking
    up, and `query_timeout: 8000`, a client-side backstop.
  - Leave out `nodejs_compat`. With `compatibility_date` 2026-12-05, Node.js compatibility is on
    by default (from 2026-08-04), so the flag isn't needed.
- **Rationale**:
  - The README names `pg`, because step 6 puts Hyperdrive in front of the same driver.
  - Nothing may live in memory between requests (AGENTS.md), so a pool is out.
  - Without its listener, a dropped connection becomes an unhandled error (README prompt 3, pg
    docs).
  - `SET LOCAL` and `BEGIN READ ONLY` work through Neon's transaction-mode pooler (R3). A
    `statement_timeout` startup parameter may not, because a transaction-mode pooler can reject
    startup parameters, so the timeout is set inside the transaction.
- **Alternatives considered**:
  - Neon's serverless driver over HTTP: not the README's choice, and step 6 needs `pg`.
  - Hyperdrive now: it is step 6's job.
  - A `Pool`: it keeps state across requests.

## R3. Pooled address for the Worker, direct address for the scripts

- **Decision**:
  - The Worker connects to the branch's pooled host (`-pooler`).
  - The migration, seed and password scripts connect to the direct host.
- **Rationale**:
  - The pooler is built for many short connections. One connection per tool call is that
    pattern.
  - The scripts need session features: an advisory lock, and long transactions with design
    changes.
  - Transaction-mode pooling keeps no session state between transactions. That is no limit here,
    because each tool call is one transaction.
- **Alternatives considered**: The direct host everywhere works at demo scale, but a busy server
  would use up the compute's connection slots.

## R4. A database account that can only read (FR-014)

- **Decision**: Migration `0006` creates the role `stockroom_reader`, as `NOLOGIN`, if it doesn't
  exist. Then:
  - `GRANT CONNECT` on the database
  - `GRANT USAGE` on the schemas `public` and `staging`
  - `GRANT SELECT` on all their tables, and the same for future tables with
    `ALTER DEFAULT PRIVILEGES`
  - `ALTER ROLE ... SET default_transaction_read_only = on`
  - no access to the `meta` schema, where the migration records live

  `npm run db:reader` (`scripts/reader-password.ts`) then makes the role usable:
  - It generates 32 random bytes as base64url, about 256 bits, against Neon's minimum of 60 bits.
  - It runs `ALTER ROLE stockroom_reader LOGIN PASSWORD <literal>`, escaped with pg's
    `escapeLiteral`.
  - It builds the reader's pooled URL from the owner's URL.
  - It writes that URL straight into `.dev.vars` (for `dev`), or into `wrangler secret put
    DATABASE_URL` through a pipe (for `step-05`). It never prints the URL.
- **Rationale**:
  - Roles created with SQL are not members of `neon_superuser`, so they have only what is
    granted (Neon docs, "Manage roles with SQL").
  - A password can't go in a committed migration. Splitting the work keeps the grants versioned
    and the password secret.
  - Step 6's restricted connector role builds on the same idea.
- **Alternatives considered**:
  - A role made in the console or through the API. Rejected: it joins `neon_superuser`, which can
    write.
  - The owner account in the Worker. Simplest, but a bug could then change data.

## R5. The migration runner (FR-005)

- **Decision**:
  - `db/runner.ts` is pure: it takes a pg client and a list of `{ name, sql }`.
  - `scripts/migrate.ts` reads `db/migrations/NNNN_name.sql` and calls it. Node 26 runs
    TypeScript directly, and the owner URL comes from `node --env-file`.
  - The records live in `meta.schema_migrations (name primary key, checksum, applied_at)`, with a
    SHA-256 checksum of each file.
  - A session advisory lock stops two runs from overlapping.
  - Each file runs in its own transaction, together with its record, so it is all-or-nothing.
  - A checksum that no longer matches stops the run and names the file.
  - Numbers must be unique and increasing.
- **Rationale**: The README asks for a simple runner that lives in the project. A pure core lets
  the tests run it on throwaway databases, and the same code applies the real migrations in the
  tests' global setup.
- **Alternatives considered**: node-pg-migrate, Knex or Drizzle Kit each add a dependency and
  hide the SQL the learner must read.
- **Rule**: A statement that can't run in a transaction, such as `CREATE INDEX CONCURRENTLY`,
  needs its own handling. None is used in this step.

## R6. The test database (FR-027)

- **Decision**: Vitest's global setup runs in Node and starts a throwaway local Postgres cluster:
  - It uses the PostgreSQL 18 server programs already installed here (`initdb`, `pg_ctl`).
  - The cluster has trust login on `127.0.0.1:54329`.
  - It is cached in the OS temp folder, so `initdb` (25 s in the spike) runs only once.
  - Every run makes a fresh database, applies the migrations with the same runner, sets up the
    reader role, and loads the test companies.

  Two companies get test data. The Worker under test connects as `stockroom_reader` through
  workerd's TCP sockets, so the read-only rule is tested with a real login. The tests' owner
  connection is used only for setup and for the database-rules tests.

  The programs are found through `PG_BIN`, then `PATH`, then `C:\Program Files\PostgreSQL\<n>\bin`.
  The port can be changed with `TEST_PG_PORT`.
- **Evidence**:
  - The spike on 2026-12-05: `initdb` 25 s, `pg_ctl start` worked, and a SELECT-only role got
    `ERROR: permission denied for table t` on insert.
  - Miniflare's own tests connect a Worker to a TCP server on `127.0.0.1`.
- **Alternatives considered**:
  - A Neon branch per run. It needs the network and an API key in the tests, makes about 250 ms
    round trips from Pakistan, and counts against the free plan's branch limit.
  - Docker. The daemon must be running, and the image comes through a CDN this connection
    sometimes can't reach.
  - PGlite. It allows one connection, with no real logins.
  - The `embedded-postgres` package. It works the same way, but adds about 100 MB of downloads.
- **Portability**: Running the tests needs PostgreSQL 16 or later installed. NOTES.md says so, and
  `PG_BIN` points anywhere.

## R7. The sample spreadsheet (FR-006)

- **Decision**:
  - `scripts/generate-sample-data.ts` writes `db/migrations/0001_staging_flat_sales.sql` once,
    from seeded random numbers, so it is reproducible. Both files are committed. The script must
    never be re-run after the migration has run, because the checksum would change.
  - The demo company is `stockroom-demo`, which matches the safe ID pattern in `src/tenant.ts`.
  - The columns: `order_number`, `order_date`, `customer_name`, `customer_email`,
    `customer_city`, `product_code`, `product_name`, `category_code`, `category_name`,
    `unit_price`, `quantity`.
  - The last five columns are text, because one cell can hold a list such as `P-03; P-11`. The
    others are typed.
- **Rationale**:
  - A product code and a category code make the dependencies real. Product code → name and
    category is the second-normal-form split. Category code → category name is the transitive
    dependency that third normal form removes.
  - With names alone, "one name per category" couldn't be checked (spec Assumptions, amended).
- **Planted problems**: as in the spec. The customer with two cities and the product with two
  spellings are fixed names, so the tests can look for them.

## R8. The normal forms, one migration each (FR-007)

- **`0002` first normal form**:
  - It creates `staging.sales_1nf`, one product per row, typed, keyed
    `(org_id, order_number, product_code)`.
  - A `DO` block first checks that every row's lists have the same length. If one doesn't, it
    raises an error that names the row.
  - Then `unnest(...) WITH ORDINALITY` splits the lists in step.
- **`0003` second normal form**: It removes the partial dependencies.
  - `products`: code → name, category code and name, and list price, the price of the latest sale
  - `orders`: number → date, and the customer's email, name and city
  - `order_items`: order and product → quantity and `unit_price`

  It also creates `staging.resolved_conflicts`, and records the product conflicts.
- **`0004` third normal form**: It removes the transitive dependencies.
  - `categories`: code → name
  - `customers`: email → name and city. The `customer_id` values are numbered in email order
    within each company.
  - `orders` swaps its three customer columns for `customer_id`.
  - `products` drops `category_name`.
- **`0005` catalog and descriptions**:
  - two never-sold products for the demo company
  - `COMMENT ON` each table, which `describe_schema` uses as the one-line purpose
  - the last checks: names not blank, and an email containing `@`
- **`0006`**: the reader role (R4).
- **Rationale**: One form per migration matches the walkthrough in NOTES.md. Each migration
  changes tables that already hold data, as book lesson 19.6 teaches.

## R9. Resolving conflicts (FR-011)

- **Decision**: The most recent order wins, by order date and then by order number.
  - Each replaced value goes into `staging.resolved_conflicts`, with the entity, its key, the
    field, the kept value, the replaced value and the rows involved.
  - `compare_designs` and NOTES.md read the anomalies from that table.
- **Alternatives considered**:
  - The most common value. It can tie, and it hides a recent correction.
  - Stopping the migration. The spreadsheet can't be fixed at its source here.

## R10. The ten questions (FR-016)

- **Decision**: `src/sales/questions.ts` holds one fixed SQL string per name, with the parameters
  `$1` (company), `$2` (first day) and `$3` (the day after the period), plus `$4` (limit) for the
  ranked questions.
  - The inputs are checked with Zod 4: `question` is a `z.enum` of the ten names; the months are
    `^\d{4}-(0[1-9]|1[0-2])$`; `limit` is an integer from 1 to 20, default 5.
  - An end month before the start month is refused.
  - With no period, the query covers the company's own first to last order.
  - Money stays `numeric` and goes out as strings with two decimals, plus `currency: "PKR"`.
  - Dates go out as `YYYY-MM-DD` strings, made in SQL with `to_char`.
  - The ranked questions are `top_products`, `best_customers`, `repeat_customers` and
    `largest_orders`. Every list stops at 20 rows, and the monthly answers at 24.
- **Rationale**: Fixed SQL with bound values is the README's control. Exact money meets FR-021.
  Strings avoid JavaScript's floating-point numbers and pg's time-zone shifts on `date`.

## R11. `describe_schema` (FR-015)

- **Decision**: The tool reads the database's own catalog:
  - `information_schema.columns` for the columns
  - `pg_constraint` with `pg_get_constraintdef` for the keys and rules
  - `obj_description` for each table's purpose

  It reads only the schemas `public` and `staging`, which are all the reader can see.
  - Row counts come from one fixed query per table, with the table names as constants in the
    code, never built from catalog text.
  - One more query gets the first and last order dates.
- **Rationale**: Reading the catalog keeps the description true to the migrations, so it can never
  drift (SC-006).

## R12. `compare_designs` (FR-017)

- **Decision**: For the six supported names, `src/sales/compare.ts` runs a flat query on
  `staging.flat_sales`, the way a spreadsheet pivot would:
  - It groups by the text as written: the customer's name and city, the product name, the
    category name, and the city.
  - It skips rows whose quantity or price cell holds several values, and counts them.

  The normalized answer reuses the question's query. The tool then lists:
  - the rows found only on one side
  - the totals that differ
  - the anomalies, from `staging.resolved_conflicts` and the rows holding several values

  For `unsold_products`, it returns the normalized list, and explains that the flat design can't
  hold a product without a sale.

## R13. Errors and logs (FR-024, FR-025)

- **Decision**: Every database call goes through `src/sales/db.ts`.
  - A connection failure, a timeout or a dropped connection becomes a tool result with
    `isError: true` and a fixed message: "The sales database isn't reachable right now. Try again
    in a moment." It includes a request reference from `crypto.randomUUID()`.
  - The log line is JSON, `{ event: "db_error", ref, org, kind, code }`, with the company first,
    as AGENTS.md asks.
  - Any `postgres://…@` text in a message is masked before it is logged.
  - A bad input is a separate, plain validation error.
- **Rationale**: Errors are recoverable, and no connection details reach a person, a model or a
  log.

## R14. The seed (FR-013)

- **Decision**: `npm run db:seed -- <orgId>` (`scripts/seed.ts`) uses the owner URL.
  - It checks the ID against the same pattern as `src/tenant.ts`. A test keeps the two the same.
  - In one transaction, it copies every demo row into the company, swapping only `org_id`. Every
    key includes the company, so the copies keep their own IDs.
  - If the company already has orders, it says so and copies nothing.

  The learner finds their company ID with one read-only query on step 05's sign-in database,
  given in quickstart.md.

## R15. What changes from step 04

- **Kept**:
  - `src/auth/*`
  - `src/index.ts`, without notes
  - `src/tenant.ts`, without the note-key helpers
  - `list_company_members`
  - the result helpers
  - the sign-in, consent, role and security tests, and the test helpers
- **Removed**:
  - `src/notes/*`, `src/resources/*`, `src/prompts/*` and the four note tools
  - their tests
  - the KV binding

  The server now declares tools only.
- **Added**:
  - `src/sales/*` and the three tools
  - `db/`, `scripts/`
  - the global test setup, and the sales tests, including a new cross-company test on sales data
- Each removed test is listed in tasks.md, with the requirement that replaces it, if any.

## R16. Performance and CPU

- **Expected**: A tool call opens one TLS connection to the pooler and runs one transaction of
  one to three queries.
  - That should take about 50 to 150 ms when Neon is awake.
  - The first call after five idle minutes adds 0.5 to 2 s while the compute wakes.
- **CPU**:
  - SCRAM's PBKDF2 (4,096 rounds) runs in Web Crypto, so most of the CPU goes to building Better
    Auth, as in step 04 (median 38 ms there, over the free plan's 10 ms without a failure).
  - `wrangler tail` measures it after the deploy, and NOTES.md records it as a known limit.
- **Risk**: If Neon's wake-up pushes a call past 10 s, the call returns the retryable error, and
  the live check simply asks again.

## R17. Secrets and local files (FR-026)

| File | Holds | In git? |
| --- | --- | --- |
| `.dev.vars` | the new `BETTER_AUTH_SECRET`, and `DATABASE_URL` (the reader, `dev`, pooled) | No |
| `.env` | `DATABASE_OWNER_URL` (`dev`, direct) | No |
| `.env.live` | `DATABASE_OWNER_URL` (`step-05`, direct) | No |
| `.dev.vars.example`, `.env.example` | placeholder values only | Yes |
| Wrangler secrets | `BETTER_AUTH_SECRET`, and `DATABASE_URL` (the reader, `step-05`, pooled) | No |

- The repo's `.gitignore` already ignores `.dev.vars`, `.env` and `.env.*`, and keeps both example
  files.
- The owner URLs are written with `neonctl connection-string … ` inside `$( … )`, straight into the
  file, so they are never printed.

## R18. Pins

- **New**: `pg` 8.23.1, and `@types/pg` 8.23.1 (dev). Everything else keeps step 04's exact pins.
- `neonctl` 9.13.0 runs through `npx` and is not a dependency.

## R19. The practice questions

The README's Practice questions are the learner's own, answered without AI. Claude didn't read
them and doesn't plan around them. NOTES.md gets only an empty, optional heading for them, just
before the Reflection.
