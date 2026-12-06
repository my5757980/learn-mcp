# Research: Step 06 Production Data Tools on Neon

**Date**: 2026-12-05 | **Spec**: [spec.md](./spec.md) | **Plan**: [plan.md](./plan.md)

Each decision was checked in the docs (through Context7), in the installed packages, or in a
spike, not assumed. The spike ran on the new `step-06-dev` branch inside one transaction that was
rolled back, so the branch is unchanged. It printed role attributes and counts only.

## The spike's results (2026-12-05, Neon Postgres 18.7, as `neondb_owner`)

| Check | Result |
| --- | --- |
| `neondb_owner` attributes | not a superuser, `rolbypassrls = true`, `rolcreaterole = true`, a member of `neon_superuser` |
| `neon_superuser` | `rolbypassrls = true`, no login |
| A role made with `CREATE ROLE ... NOBYPASSRLS` | `rolbypassrls = false`, not a member of `neon_superuser` |
| `app.tenant_id` before any `set_config` | `NULL` |
| `app.tenant_id` in a later transaction, after a local `set_config` | `''` (empty), not `NULL` |
| A forced policy, read as `neondb_owner` | all rows, with or without a company set: the owner bypasses it |
| The same table, read as the SQL-made role with company `a` | only `a`'s row |
| That role inserting a row for company `b` | refused: `42501 new row violates row-level security policy` |
| That role running `TRUNCATE` | refused: `42501 permission denied` |
| `public.orders` ACL | `neondb_owner=arwdDxtm`, `stockroom_reader=r` |
| `REVOKE TRUNCATE ... FROM neondb_owner`, then `TRUNCATE` as the owner | refused: `42501 permission denied for table orders` |
| `neon_superuser`'s `TRUNCATE` right on `orders` | none |
| `ALTER ROLE stockroom_reader NOLOGIN` as the owner | allowed |

## R1. The connection: `pg`, one Client per call, through Hyperdrive

- **Decision**: keep `pg` 8.23.1. Each tool call opens `new pg.Client({ connectionString:
  env.HYPERDRIVE.connectionString })`, runs one transaction, and ends the client in `finally`.
  The client sends no `application_name`, so Neon shows Hyperdrive's connections as
  `Cloudflare Hyperdrive` (R17).
- **The statements per call**: `forTenant` sends three statements around the tool's own queries:
  `BEGIN` (`BEGIN READ ONLY` for the read tools), `SELECT set_config('app.tenant_id', $1, true)`,
  and `COMMIT`. The 5 s statement timeout is a setting of the connector role
  (`ALTER ROLE stockroom_app SET statement_timeout = '5s'` in `0007`), so it costs no statement.
  `set_config` is written once, in `db/tenant.ts` (`setCompany`), which `forTenant` and the seed
  both call.
- **Rationale**:
  - Hyperdrive's docs create a new `pg` Client per request: "Hyperdrive maintains the underlying
    database connection pool, so creating a new client is fast". They recommend pg 8.16.3 or
    later.
  - Hyperdrive pools in transaction mode. `SET` inside a `BEGIN`/`COMMIT` takes effect, and a
    connection is `RESET` before it goes back to the pool. So a setting made for one transaction
    can't reach the next caller (R6).
  - It supports node-postgres's prepared statements and transaction-level advisory locks (R8).
  - Step 05's queries, the `sql` tag and the error handling carry over unchanged.
  - Every statement is a round trip between the Worker and the database, so calls that land far
    from Virginia, like ChatGPT's in Singapore, pay for each one. A role setting keeps the timeout
    without one. A role setting is applied when the server starts the connection, and a pooled
    connection is reset to it.
- **Alternatives**: Neon's serverless driver over HTTP (the README names Hyperdrive with a
  standard driver as the stack's choice); a client kept between requests (AGENTS.md forbids state
  in memory); session-level `SET` (it would outlive the call in a pool).

## R2. The Hyperdrive configuration

- **Decision**: one configuration, `learn-mcp-step-06`, for the `step-06` branch:
  - the origin is the branch's **direct** host, not the `-pooler` one, as user `stockroom_app`,
    database `neondb`
  - `--caching-disabled`
  - TLS mode left at Hyperdrive's default, `require`
  - the default origin connection limit (about 20 on the free plan)

  The Worker binds it as `HYPERDRIVE`, with its ID in `wrangler.jsonc`. The ID names a resource,
  like the D1 `database_id` already committed, and is not a secret.
- **Rationale**:
  - Cloudflare's Neon guide says to "uncheck the connection pooling" for the string Hyperdrive
    uses, because Hyperdrive is the pool.
  - `wrangler hyperdrive create <name> --connection-string=... --caching-disabled` is the
    documented command, and `wrangler hyperdrive update <id>` changes it later.
  - For Hyperdrive, `require` already validates the server's certificate against the public web
    PKI. `verify-full` would need a CA certificate uploaded first, and Neon's certificates are
    publicly trusted.
  - Hyperdrive tries the credentials before it saves a configuration, so the role must have its
    password first (R20).
- **Alternatives**: Neon's pooler behind Hyperdrive (two pools in a row); caching on (R6 explains
  why not); `verify-full` with an uploaded CA (more setup, no gain for a public CA).

## R3. Local development

- **Decision**: `npm run dev` reaches the `step-06-dev` branch as `stockroom_app`, through Neon's
  pooled host with `sslmode=require`, the mode Hyperdrive's local-development docs give for a remote
  database. The connection string is the line
  `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE=...` in the git-ignored `.env`, written
  by `npm run db:connector` and never printed. `wrangler.jsonc` has no `localConnectionString`.
- **Rationale**:
  - Hyperdrive's local-development docs recommend the environment variable "to avoid committing
    credentials to source control". It takes precedence over `localConnectionString`.
  - Wrangler loads system environment variables from a `.env` file in the project folder. Because
    the step has a `.dev.vars`, values in `.env` are not added to the Worker's `env`, so the
    owner's URL in `.env` never reaches the Worker.
  - Locally there is no pooling (the docs say so), so each call opens a connection, which is what
    Neon's pooler is for.
  - Since 2025-12-04 (Hyperdrive's release notes), the variable may point at a remote database over
    TLS. The docs say to give the TLS mode in the string.
- **Alternatives**: `localConnectionString` (the password would be in a committed file);
  `.dev.vars` (that file holds Worker bindings, not Wrangler's own variables).

## R4. Tests bind `HYPERDRIVE` to the local test Postgres

- **Decision**: `vitest.config.ts` gives Miniflare
  `hyperdrives: { HYPERDRIVE: "postgresql://stockroom_app@127.0.0.1:54330/stockroom_test?sslmode=disable" }`.
  It also sets `process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` to the same
  value before the plugin reads the Wrangler config. A test checks that the Worker's connection
  reaches `stockroom_test` on the test port, as `stockroom_app`.
- **Rationale**:
  - The installed Miniflare (5.20261129.0-beta) has a `hyperdrives` option. Its own tests show the
    binding's `connectionString` pointing at a local proxy, with the user, password, database and
    port kept.
  - Miniflare reads `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_<name>` before the binding's
    own value. Setting it in the config means a learner's `.env`, which points at Neon, can never
    send test writes to Neon.
  - Trust login on `127.0.0.1` needs no password, so these strings are not secrets, as in step 05.
- **Verify first**: the setup phase starts with a small test that connects through the binding.
  If Miniflare's proxy and `pg` don't work together inside workerd, the fallback is step 05's way:
  a plain `DATABASE_URL` binding used only when `HYPERDRIVE` is absent.

## R5. Roles on Neon, and who is held to the rules

- **Decision**:
  - The connector role `stockroom_app` is made by migration `0007` with `NOBYPASSRLS`, as the
    README says. A test reads `rolbypassrls`, and also checks that the role is a member of no role
    that bypasses the rules (a member could `SET ROLE` to it).
  - `neondb_owner` stays the owner that runs the migrations and the seed. On Neon it bypasses
    row-level security (spike), so `FORCE` doesn't hold it there. The seed still sets the company
    per transaction, as the README asks (R19), and NOTES.md records this as a known limit.
  - In the tests, the migrations run as `stockroom_owner`, a role the test setup makes to mirror
    `neondb_owner`: it can log in, isn't a superuser, and has `CREATEROLE` and `BYPASSRLS`. So the
    owner's `TRUNCATE` revoke is real in the tests. A superuser ignores privileges, so step 05's
    `postgres` owner couldn't test it.
- **Rationale**: Neon's docs say roles made in the Console, CLI or API join `neon_superuser`, which
  has `BYPASSRLS`, and that roles made with SQL don't. The spike confirmed both on this project.
- **Alternatives**: a second SQL-made owner without bypass, owning the tables on Neon (another
  password to manage, and ownership changes on a live branch, for little gain in this step).

## R6. The rules, and why the cache is off

- **Decision**: migration `0010` does this, for each of the 8 tables that hold company rows:
  - `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`
  - one policy, `company_rows`, `FOR ALL TO PUBLIC`, with
    `USING (org_id = current_setting('app.tenant_id', true))` and the same `WITH CHECK`

  `forTenant` sets the company with `SELECT set_config('app.tenant_id', $1, true)` inside the
  transaction.
- **Rationale**:
  - **Fail closed.** With no company set, `current_setting(..., true)` is `NULL`, and after an
    earlier local set in the same session it is `''` (spike). Neither matches a row, because
    `org_id` is always 1 to 64 characters.
  - **Every role, and writes too.** A policy for every role means a mistake made as any account
    without bypass is caught. `WITH CHECK` stops a row being written, or moved, to another company.
  - **No cache.** Hyperdrive's cache keys a read on the query text and its values. A query that
    relied only on the rules, with no company value in it, would look identical for every
    company, so a cached answer for one company could be handed to the next (book lesson 19.9).
    Every query here also passes the company as `$1`, but the cache stays off, so correctness
    never depends on that.
- **Alternatives**: a policy only for the connector role (the README rejects it); `NULLIF(...)` in
  the policy (same effect, less close to the book's text).

## R7. `TRUNCATE`

- **Decision**: `0010` also runs `REVOKE TRUNCATE ON <each of the 8 tables> FROM CURRENT_USER`, the
  owner that runs the migration. The connector role was never granted it.
- **Rationale**: row-level security doesn't apply to `TRUNCATE`. The spike showed that the owner
  is refused once it revokes its own right. The owner could grant it back to itself, so NOTES.md
  says this guards against a mistake, not against the owner.

## R8. Order numbers

- **Decision**: `create_order` takes `pg_advisory_xact_lock(6, hashtext($1))` for the company, reads
  `coalesce(max(order_id), 0) + 1`, and inserts. The primary key `(org_id, order_id)` stays as the
  last guard.
- **Rationale**: Hyperdrive supports the transaction-level advisory lock functions, which end with
  the transaction, before the connection goes back to the pool. They need no table right, so the
  connector keeps `SELECT` and `INSERT` only.
- **Alternatives**: `SELECT ... FOR UPDATE` (needs the `UPDATE` right); a counter table (needs
  `UPDATE`); a sequence per company (DDL per tenant); retrying on a duplicate key (more code).

## R9. The page marker

- **Decision**: the marker is `base64url(JSON {d, o})`, the last order's date and number, then a dot
  and the whole 32-byte HMAC-SHA256 over `company | filters | position`, all base64url. The
  filters are the dates, the customer number and the product code. The page size isn't one: it may
  change between pages without breaking the order. The key is derived from `BETTER_AUTH_SECRET`
  with the label `list_orders cursor v1`, through Web Crypto. A marker longer than 200 characters,
  with other characters, or with a wrong MAC is refused with the contract's text: "That page marker
  isn't valid for these filters. Call list_orders again without a cursor to start from the newest
  order."
  - *Changed while building (T038)*: the plan kept the first 16 bytes of the MAC. Web Crypto's
    `verify` compares a whole MAC only, in constant time, so the marker keeps all 32 bytes and still
    fits in 88 characters at most.
- **Rationale**: the company and the filters inside the MAC mean a marker from another company, or
  for other filters, fails the check. One existing secret is reused with a purpose label, so the
  learner has no new secret to manage.
- **Alternatives**: step 04's unsigned marker (it can't detect a change); offset paging (repeats
  and gaps when orders arrive); a new secret for markers.

## R10. Paging

- **Decision**: keyset paging, newest first: `ORDER BY o.order_date DESC, o.order_id DESC`, with
  `(o.order_date, o.order_id) < ($d, $o)` after a marker. Each page fetches `page_size + 1` rows, to
  know whether more follow. Migration `0009` replaces the index `(org_id, order_date)` with
  `(org_id, order_date DESC, order_id DESC)`.
- **Rationale**: a new order sorts before every page already served, so following pages neither
  repeat nor skip an order (SC-001). The index serves both the paging and step 05's date ranges.

## R11. The summary's queries

- **Decision**: `group_by: "month"` reuses `monthly_revenue`'s query object as it is. Product and
  customer use sibling queries in the same file, with the same joins, filters and order, plus the
  columns the questions don't have (orders and units per product; customer number and units per
  customer).
  - **Months** come in calendar order from the start of the range, as `monthly_revenue` gives them.
    The answer says how many later months were left out, so the model can ask for a later
    `from_month`.
  - **Groups left out** are counted with `count(*) OVER ()`, before the limit.
  - **The overall total** comes from one period-totals query that all three groupings share.
    Adding up the orders per product would count an order with two products twice.
- **Rationale**: one query for "revenue by month" means both tools always agree (SC-002), and step
  05's answers keep their columns (FR-029).

## R12. `create_order`

- **Decision**: one write transaction in `forTenant`:
  1. Take the company's lock (R8).
  2. Check the customer number. Not found, whatever the reason, gives the same message.
  3. Look up the listed product codes. Any not found are named in one message, the same whether
     the product is missing or another company's.
  4. Read the next number.
  5. Insert the order, with `created_by` from the token. `created_at` comes from its default,
     `now()`.
  6. Insert the lines with `INSERT ... SELECT` from `products`, so the price paid is the catalog
     price inside the same transaction.
  7. Return the lines and the total, then commit.

  The date defaults to today in UTC, and a future date is refused before any query. If the
  connection fails after `COMMIT` was sent, the answer says the order may have been saved and to
  check `list_orders` before trying again.
- **Rationale**: the rules hide another company's customers and products, so "not found" is
  naturally identical. Reading the price inside the transaction means the price paid is the price
  at the moment of saving.

## R13. The connector role's rights, and retiring the reader

- **Decision**:
  - `0007` makes `stockroom_app` (`NOLOGIN NOBYPASSRLS` at first). It grants `CONNECT`, `USAGE` on
    `public` and `staging`, `SELECT` on the 8 company tables, and `INSERT` on `orders` and
    `order_items`, each named. There are no default privileges, so a future table is closed until
    a migration opens it.
  - `0008` retires `stockroom_reader`: it revokes its table rights, its default privileges (from
    `0006`), `USAGE` and `CONNECT`, and sets `NOLOGIN`. The role stays, so the migration is safe to
    re-run on the shared test server, and step 05's own branch is untouched.
- **Rationale**: least privilege (README prompt 3). The spike showed the owner may `ALTER ROLE` the
  reader.

## R14. The data matrix

- **Decision**: `test/data-matrix.test.ts`, with the fixtures `fixture-a` and `fixture-b`:
  - B already shares customer numbers 1 and 2, product code `P-2` and an email with A, has its own
    order numbers (201 and up), and has a product code A lacks (`P-9`).
  - B gains customer 9, a number A doesn't have, with no orders, so B's totals don't change. Any
    hand-worked answer for B that counts customers is updated in the same task.
  - **Tables**, as `stockroom_app` and as `matrix_writer` (a test-only role with every row right
    on the 8 tables and no bypass, made by the test setup, never on Neon), with company A set:
    read B's rows (0), insert a row for B (refused), update and delete B's rows (0 rows), and move
    one of A's rows to B (refused). A sees all of its own rows.
  - **Tools**, as A's signed-in test person: all 7. No answer holds B's order numbers, names,
    cities or totals. `list_orders` filtered by customer 9 or product `P-9` returns nothing, in the
    same words as customer 99 or product `P-99`. `create_order` with customer 9 or product `P-9`
    gets the same "not found" as with 99 or `P-99`, and saves nothing. With the shared code `P-2`,
    it uses A's product and A's price.
- **Rationale**: running as both roles tests the rules themselves, not only the connector's missing
  rights (FR-026).

## R15. The query check

- **Decision**: `test/query-check.test.ts` runs each tool's work function for `fixture-a` twice:
  through `forTenant` as `stockroom_app` (rules on), and with a client connected as
  `stockroom_owner` (it bypasses the rules) with the same company set. The two results must be
  equal. It covers `list_orders` with several filter sets, the three summaries, the ten
  questions, the six comparisons, `describe_schema`'s counts and `create_order`'s lookups.
- **Rationale**: with the rules off, a query that forgot `org_id = $1` returns B's rows too, so the
  answers differ. That is the bug the matrix can't see (FR-027).
- **Alternatives**: searching the SQL text for `org_id = $1` (fooled by joins and aliases).

## R16. The planted bugs

- **Decision**: planted by hand, one at a time, in the step's real files: a policy with
  `WITH CHECK (true)`, a `list_orders` query run outside `forTenant`, and `list_orders` without
  `o.org_id = $1`. After each, the relevant test files run, and the failing test names and lines go
  into NOTES.md. Then the edit is undone and the files run again, green.
- **Rationale**: this is what the README asks, and the record shows each check catching its bug.
  No planted bug is ever left in the code.

## R17. Showing that live requests go through Hyperdrive

- **Decision**: three pieces of evidence, recorded in NOTES.md:
  1. On the `step-06` branch, as the owner, `SELECT usename, application_name, state FROM
     pg_stat_activity WHERE application_name = 'Cloudflare Hyperdrive'` shows `stockroom_app`
     connections, still open after the calls end.
  2. `npx wrangler hyperdrive get <id>` shows caching disabled, and the origin's host and user
     (never the password).
  3. The learner's dashboard: **Hyperdrive**, the configuration, **Metrics**, with query counts
     and the cache status `disabled`.

  `wrangler tail` gives each call's time, to compare with step 05's.
- **Rationale**: Hyperdrive's docs say its connections show `Cloudflare Hyperdrive` as the
  `application_name` when the driver sends none (R1). The `neon_superuser` role includes
  `pg_monitor`, so the owner can see other roles' sessions.

## R18. The D1 database

- **Decision**: `npx wrangler d1 create learn-mcp-step-06-auth --location enam`, after the learner's
  yes, then the two sign-in migrations with `--remote`.
- **Rationale**: Wrangler's docs list `enam` (Eastern North America) as a location hint. Neon is in
  `aws-us-east-1`, and claude.ai's calls arrive in Ashburn (step 05's measurements).

## R19. The seed with the rules on

- **Decision**: in one transaction, `db/seed.ts`:
  1. sets the company to the demo company
  2. copies the demo rows into temporary tables (temporary tables have no rules)
  3. sets the company to the target company
  4. inserts from the temporary tables, with the target's `org_id`

  It still refuses a company that already has orders.
- **Rationale**: a single `INSERT ... SELECT` would read nothing under the target company, because
  the rules hide the demo rows. `seed.test.ts` runs the seed as `matrix_writer`, which is held to
  the rules, and expects step 05's row counts.

## R20. The connector password and the configuration

- **Decision**: `scripts/connector-password.ts`, run as `npm run db:connector` (dev) or
  `npm run db:connector:live` (step-06):
  - It makes a random password (`randomBytes(32)`, base64url). It runs `ALTER ROLE stockroom_app
    LOGIN PASSWORD <literal>` and commits, because Neon refuses pre-hashed passwords (step 05).
  - **Dev** writes the local connection string into `.env`.
  - **Live** creates the Hyperdrive configuration the first time, or updates its password after
    that. It starts Wrangler without a shell, so the connection string is never printed or kept
    in shell history, and prints only the configuration ID.
- **Order**: the password must work before Hyperdrive tries it, so the change commits first. If the
  Hyperdrive update then fails, the live server can't reach Neon until the script runs again. The
  script says so, and NOTES.md lists it as a known limit.
- **Exposure**: while Wrangler runs, its arguments are visible to other programs of the same user on
  the learner's computer, as with any command-line tool.

## R21. Free-plan budget

| Resource | Limit | This step |
| --- | --- | --- |
| Hyperdrive queries | 100,000 a day (Workers Free) | 4 to 7 statements per tool call |
| Hyperdrive origin connections | about 20 per configuration | at most a handful at demo scale |
| Hyperdrive query duration | 60 s | 5 s statement timeout |
| Neon branches | 10 per project | 5: `main`, `step-05`, `dev`, `step-06`, `step-06-dev` |
| D1 databases | 10 per account | 3 |
| Workers CPU | 10 ms per request | over it, as in steps 04 and 05: measured again |

## R22. The test server

- **Decision**: step 06's own cluster folder (`learn-mcp-step-06-pg`) on port `54330`, so it never
  shares a folder or a port with step 05's.
  - **Roles**: `postgres` (the superuser, for setup only), `stockroom_owner` (runs the migrations
    and loads the fixtures), `stockroom_app` (made by `0007`, trust login), `matrix_writer`
    (test only) and `stockroom_reader` (made by `0006`, retired by `0008`).
  - The database is made fresh on every run, owned by `stockroom_owner`.
- **Rationale**: roles belong to the whole server and outlive each run's database, so the setup
  makes its own roles only if they're missing.

## R23. Things to observe in the live checks, not assumed

- Whether Hyperdrive's idle connections (kept up to 10 minutes) delay Neon's suspend after 5
  minutes. The "after an idle period" timing (SC-009) waits until Neon reports the compute
  suspended.
- Whether ChatGPT and Claude ask before calling `create_order`, which isn't read-only.
- The CPU per request, against the free plan's 10 ms.
