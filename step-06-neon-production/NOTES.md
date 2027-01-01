https://learn-mcp-step-06.yaseen-fde.workers.dev/mcp

# Step 06 notes: Stockroom's sales data, production-ready

**Done when:** from the live `/mcp` address, a request without a token gets the unauthorized
answer. In claude.ai and in ChatGPT, a signed-in test account pages through orders, gets a summary,
and creates an order, which then shows in the list. Row-level security is forced on every table
that holds company rows, and the connector role has no bypass. The data matrix and the query check
pass, and each caught its planted bug. Live requests are shown to go through Hyperdrive, and steps
01 to 05 still answer. No secret is committed. NOTES.md starts with the URL and ends with the
Reflection.

**Answer: yes.**
- **The live 401.** On 2026-12-06 a POST to the live `/mcp` with no token got 401, with the
  sign-in pointer in `WWW-Authenticate` (see "The live checks before signing in").
- **Orders in claude.ai and ChatGPT.** On 2026-12-06 a made-up test account paged through orders,
  got the summary by month, and recorded an order that then came first in the list: order 1201 in
  claude.ai and order 1202 in ChatGPT. Claude Desktop gave the summary too (`claude.png`,
  `chatgpt.png`).
- **The rules.** Forced on all eight tables that hold company rows, locally and on the live branch,
  and `stockroom_app` has no bypass (see "Least privilege on the live branch"). The data matrix and
  the query check pass, and each caught its planted bug (see "The three planted bugs").
- **Through Hyperdrive.** Neon showed the Worker's only connection as `Cloudflare Hyperdrive`, and
  the Worker holds no connection string. Cloudflare's metrics counted 204 queries through it, none
  answered from a cache, and its caching is off (see "Through Hyperdrive").
- **Steps 01 to 05 still answer.** Checked after the deploy (see "The live checks before signing
  in").
- **No secret is committed.** The scan on 2026-12-06 found none (see "The README's submission
  checklist").
- **The tests.** All 502 tests in 32 files pass, and the typecheck is clean.
- **This file** starts with the URL and ends with the learner's Reflection: the learner chose each
  of the three lines, and Claude wrote them out.

Stockroom's sales data, made ready for production. The Worker reaches Neon only through
Hyperdrive, with caching off, as a connector role (`stockroom_app`) that can't bypass row-level
security, and the rules are forced on every table that holds company rows. One helper,
`forTenant`, opens each call's transaction and sets the company for that transaction only. Three
tools join step 05's: `list_orders` pages through orders with stable, signed page markers,
`get_sales_summary` totals sales by month, product or customer, and `create_order` records an order
and its lines in one transaction, at the catalog prices. Step 05's three read-only tools and
`list_company_members` carry over. Sign-in is step 04's Better Auth, with this step's own D1
database (`learn-mcp-step-06-auth`).

## Run

Node 26 runs the TypeScript scripts directly. From `step-06-neon-production/`:

```bash
npm ci                 # installs exactly what package-lock.json lists
# Only if there is no .dev.vars yet: a new random secret, written straight to the file, never shown
[ -f .dev.vars ] || node -e "process.stdout.write('BETTER_AUTH_SECRET=' + require('crypto').randomBytes(32).toString('base64') + '\nBETTER_AUTH_URL=http://localhost:8787\n')" > .dev.vars
npx wrangler d1 migrations apply learn-mcp-step-06-auth --local
# The step-06-dev branch's owner connection string, written into .env without being printed
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string step-06-dev --project-id <project id> --org-id <org id> --role-name neondb_owner --database-name neondb < /dev/null)" > .env
npm run db:migrate     # applies db/migrations/ to step-06-dev
npm run db:connector   # gives stockroom_app a new password, and writes the binding's local connection string into .env
npm run dev            # http://localhost:8787/mcp, reaching step-06-dev through the HYPERDRIVE binding
```

Then run `npx @modelcontextprotocol/inspector`, connect to `http://localhost:8787/mcp` with
Streamable HTTP, sign up a made-up account and allow access. Its company has no sales yet, so find
its ID and copy the demo data into it:

```bash
npx wrangler d1 execute learn-mcp-step-06-auth --local --command "SELECT o.id, o.name FROM organization o JOIN member m ON m.organizationId = o.id JOIN user u ON u.id = m.userId WHERE u.email = 'you@example.com'"
npm run db:seed -- <company id>
```

Now call `list_orders` with `page_size` 5, then again with its `next_cursor`, then
`get_sales_summary` by month, then `create_order` for customer 2 with a line such as 1 × `P-07`,
and see the new order first in `list_orders`.

The live server uses the same steps with `.env.live` (the `step-06` branch), the `:live` scripts
and `--remote`, and `db:connector:live` sends the password to the Hyperdrive configuration instead
of `.env`. Each of those changes the live server, so each waits for the learner's yes (see "Deploy
and test").

## Test

```bash
npm run typecheck      # wrangler types && tsc
npm test               # 502 tests in 32 files, in the Workers runtime, on a throwaway local Postgres
```

- **PostgreSQL 16 or later** must be installed, for its server programs `initdb` and `pg_ctl`.
  `test/global-setup.ts` looks for them in `PG_BIN`, then on `PATH`, then in
  `C:\Program Files\PostgreSQL\<version>\bin`. Set `PG_BIN` if yours are somewhere else.
- **The test server** listens on `127.0.0.1:54330` (step 05's used 54329). Set `TEST_PG_PORT` if
  that port is taken. It logs in by trust on that address only, and keeps its cluster in the temp
  folder between runs. Every run makes a fresh `stockroom_test` database and applies the
  migrations with the same runner as `db:migrate`. No Neon branch and no password are involved.
- **On Ubuntu**, run the tests from `main`. At this step's tag the test server can't start there: it keeps
  Ubuntu's own socket folder, where a usual user can't write. Found and fixed on 1 January 2027, when
  Claude Code ran every step's tests from a fresh clone on GitHub's Linux machines.
- **The roles mirror Neon's.** `stockroom_owner` stands in for `neondb_owner` and bypasses the
  rules, so no test treats it as the Worker. `matrix_writer` makes the data matrix's writes under
  the rules, and the migrations make `stockroom_app` as they do on Neon.
- **The Hyperdrive binding** reaches that server in the tests: `vitest.config.ts` sets its local
  connection string to a trust login as `stockroom_app`, which holds no real password.
- **The two env files** stay out of git, and the tests use neither. `.env` holds the `step-06-dev`
  owner's connection string and the binding's local connection string for `npm run dev`;
  `.env.live` holds only the `step-06` owner's, for the `:live` scripts. `.dev.vars` holds the
  sign-in secret.
- **The sign-in tests** get a fresh D1 database for each test file, migrated from `migrations/`,
  and sign people in through the real OAuth flow, as in steps 04 and 05.

## What was copied, renamed and created (README prompt 1)

Step 06 starts from a copy of step 05 (AGENTS.md, "Copying a step"). The copy plan was task T001 in
`specs/step-06-neon-production/tasks.md`, which the learner approved before the copy ("haaa
shuruuu carooooo").

- **Copied** from `step-05-relational-databases/`, 79 tracked files:
  - `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc`
  - `.dev.vars.example`, `.env.example`, `auth-schema.config.ts`
  - `src/`, `test/`, `migrations/` (the D1 sign-in migrations, unchanged), `db/` and `scripts/`
- **Not copied**:
  - this step's `README.md`, which is the bootcamp's own
  - step 05's `NOTES.md`, `claude.png` and `chatgpt.png`
  - `node_modules/`, `.wrangler/`, `.dev.vars`, `.env` and `.env.live`
  - `worker-configuration.d.ts`, which `npm run typecheck` regenerates
- **Renamed**:
  - The Worker `learn-mcp-step-05` became `learn-mcp-step-06`, in `wrangler.jsonc`, `package.json`
    and the server name in `src/server.ts`. The test client's name and the smoke test's expected
    server name followed.
  - `compatibility_date` stays `2026-12-05`, which is today's date in UTC.
  - `BETTER_AUTH_URL` became `https://learn-mcp-step-06.yaseen-fde.workers.dev`.
  - The test Postgres moved to its own folder (`learn-mcp-step-06-pg` in the temp folder) and port
    (`54330`), so it never touches step 05's (`54329`).
  - The scripts' comments now name the `step-06-dev` and `step-06` branches. Comments that say what
    step 05 introduced stay as they are.
- **Changed**: `db:reader` and `db:reader:live` became `db:connector` and `db:connector:live` (see
  "Run"). No package was added.
- **Created**:
  - **On Neon**, during the plan, after the learner's yes ("Haan, dono kar do"): the branches
    `step-06` (from `step-05`), for the live server, and `step-06-dev` (from `step-06`), for local
    work. Claude made them with Neon's command-line tool, without showing any password. The project
    now has 5 of the free plan's 10 branches.
  - **On Cloudflare**: the D1 database `learn-mcp-step-06-auth`, in region ENAM (eastern North
    America), after the learner's yes ("Haan, bana do"). Step 05's was in Asia Pacific, while
    claude.ai's calls arrive in Ashburn, Virginia, next to Neon. The account now has 3 of the free
    plan's 10 D1 databases.
  - **Locally**:
    - `.dev.vars`, with a newly generated `BETTER_AUTH_SECRET` written straight to the file
    - `.env`, with the `step-06-dev` branch's owner connection string, written without being
      printed

    Both files are git-ignored. The committed `.dev.vars.example` and `.env.example` hold
    placeholders only.
- **By hand**: the learner approved the two branches and the D1 database.
- **Baseline**, before any other change: `npm run typecheck` was clean, and all 243 tests in 23
  files passed under the new name (186.2 s).
  - npm 11.20 skipped the install scripts of `esbuild` and `workerd` and printed a warning, as in
    steps 04 and 05. The tests pass without them.

## The plan (README prompt 2)

The whole plan is in `specs/step-06-neon-production/`: the spec, the plan, the research notes
(R1 to R23), the data model, the contracts, the quickstart and the 85 tasks. The learner approved
each before the next was written. In short:

- **The connection**: Hyperdrive in front of Neon, with caching off, as a new connector role that
  can't bypass row-level security. The Worker's settings hold no connection string, and locally
  the same binding reaches the `step-06-dev` branch from a git-ignored file.
- **The rules**: row-level security forced on the eight tables that hold company rows, one policy
  per table for every account, and one helper, `forTenant`, that opens each call's transaction and
  sets the company with `set_config(..., $1, true)`, so the setting ends with the transaction.
- **The tools**: `list_orders` (filters, and signed, stable page markers), `get_sales_summary`
  (step 05's queries reused) and `create_order` (one transaction, catalog prices, the company's
  next order number under a lock, the creator recorded).
- **The proof**: a data matrix and a query check, and three bugs planted by hand to show which
  check catches which.
- **The deploy**: `learn-mcp-step-06` on the `step-06` branch, with its own D1 database in eastern
  North America, and evidence that live calls go through Hyperdrive.

## The test server and the one helper (tasks T010 to T017)

- **Roles like Neon's.** The test server used to run everything as `postgres`, a superuser, which
  Neon gives nobody. `test/global-setup.ts` now uses `postgres` only to set up, and makes:
  - `stockroom_owner` (`LOGIN NOSUPERUSER CREATEDB CREATEROLE BYPASSRLS`), which stands in for
    `neondb_owner`. It owns `stockroom_test`, runs the migrations and loads the fixtures.
  - `matrix_writer` (`LOGIN NOSUPERUSER NOBYPASSRLS`), with `SELECT`, `INSERT`, `UPDATE` and
    `DELETE` on the eight company tables, each named, and never `TRUNCATE`. The data matrix uses it.
  - Each run drops `stockroom_app` and `stockroom_reader` after dropping the old databases, so
    the migrations make them again as `stockroom_owner`, as on a fresh Neon branch.
- **No test relied on superuser powers.** With the owner changed, all 243 copied tests passed
  without a fix (166.8 s).
- **`forTenant`.** `src/sales/db.ts` replaced step 05's `withReadOnly` with `forTenant(ctx, work)`,
  where `ctx` is `{ connectionString, orgId, mode }`. Each call:
  1. checks the company ID, before connecting
  2. opens one `pg.Client`, with no `application_name`
  3. runs `BEGIN READ ONLY` (`mode: "read"`) or `BEGIN` (`mode: "write"`)
  4. sets the company with `setCompany`, in `db/tenant.ts`, the step's only `set_config`
  5. runs the tool's queries, with the company as `$1`
  6. commits, or rolls back on any failure, and closes the connection
- **Changes to the plan.**
  - Step 05's `SET LOCAL statement_timeout` is gone, because migration `0007` will give the
    connector role the timeout. Its test moves to `connector-role.test.ts`.
  - The interface `ReadOnlyDb` is now `TenantDb`, because a `write` call uses it too.
  - A failed call now rolls back before the connection is closed or reused. Step 05 relied on
    closing the connection alone.
- **The tests.** `test/sales-db.test.ts` was rewritten first, and failed until the helper existed.
  It now checks that:
  - the company is set, and sent as `$1`
  - `read` mode refuses an `INSERT` with `25006`, and `write` mode can write a temporary table
  - no company is left on a connection after a call, even a failed one
  - a bad company ID is refused before any statement or connection
  - its pattern equals `ID_PATTERN`

  The whole suite: 247 tests in 23 files passed (158.6 s).

## Hyperdrive, branches and a least-privilege role (README prompt 3)

### The two branches

| Branch | Made from | Used by | Reached by |
| --- | --- | --- | --- |
| `step-06` | `step-05` | the live server | the Hyperdrive configuration `learn-mcp-step-06` (created in task T074) |
| `step-06-dev` | `step-06` | `npm run dev` and the scripts | `.env`, which is git-ignored |

Both started with step 05's data and migrations `0001` to `0006` already recorded. Step 05's own
branch, `step-05`, stays as it was, so step 05's live server keeps working while it is graded.

### The two roles

- **The owner, `neondb_owner`**, runs the migrations, the seed and the password script, from the
  owner's connection string in `.env` (dev) or `.env.live` (live). The Worker never sees it.
- **The connector, `stockroom_app`**, is the only role the Worker uses. Migration `0007` makes it
  in SQL, because on Neon a role made in the console or the API joins `neon_superuser` and can
  bypass row-level security. It has:
  - `NOBYPASSRLS`, `NOSUPERUSER`, `NOCREATEDB` and `NOCREATEROLE`, and no membership in any role
    that is a superuser or bypasses the rules. The migration refuses to run if a role of that name
    already exists with any of these powers.
  - `SELECT` on the eight company tables, and `INSERT` on `orders` and `order_items` only, because
    `create_order` is the only tool that writes
  - no `UPDATE`, `DELETE`, `TRUNCATE` or `CREATE`, nothing in `meta`, and no default privileges, so
    a table added later stays closed until a migration grants it
  - `statement_timeout = 5s`, set on the role, so it costs no statement per call
- **Step 05's `stockroom_reader`** is retired by migration `0008`. It loses every right and its
  login, but the role stays, so the migration can run again safely.
- **The password** comes from `npm run db:connector`:
  - It makes 32 random bytes, sets them as the password with `ALTER ROLE`, and writes the local
    connection string into `.env`. It never prints either.
  - Running it again replaces the password, and the old one stops working.
  - `--hyperdrive` sends the password to the Hyperdrive configuration instead.

### What pooling changes

- **Before:** in step 05, every tool call opened its own connection to Neon, through Neon's pooler.
  - Each call paid for a new TCP connection, a TLS handshake and a password login.
  - From this computer, that alone took 3.4 to 8.9 s, measured on 2026-12-05.
- **After:** Hyperdrive keeps a pool of connections open to Neon, close to the database, and hands
  each call one of them.
  - The Worker still opens a `pg.Client` per call, but it reaches Hyperdrive inside Cloudflare's
    network, and the expensive setup to Neon happens once per pooled connection, not per call.
- **The pool works per transaction.** A connection belongs to a call only between `BEGIN` and
  `COMMIT`, then goes back to the pool, where the next call, for any company, may get it.
  - That is why the company is set with `set_config(..., true)`, which ends with the transaction.
  - It is also why `forTenant` rolls back any failed call before the connection is released.
  - A setting made outside a transaction, or a session-level lock, could leak into the next
    company's call.
  - The scripts keep using the owner's direct connection, because the migration runner holds a
    session-level lock.

### Why caching is off

Hyperdrive can cache the answers to read queries. It recognises a repeated query by its text and
its values. The company setting is part of neither (book lesson 19.9).

- A query that left the company to row-level security, with no company value in it, would look the
  same for every company.
- The cache could then hand company B the answer it saved for company A.
- Every query here also sends the company as `$1`, but correctness must not depend on that, so the
  configuration is created with `--caching-disabled`.

### The local check (US1, independent test 3)

Done on 2026-12-05, with `npm run dev`:
- Wrangler read `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` from `.env` and printed
  "Hyperdrive will connect to this database during local development", with the binding `local`.
- `.env` points at `step-06-dev`, as `stockroom_app`, through Neon's pooler, with
  `sslmode=require`.

**Setting it up:**
- `npm run db:migrate` applied `0007` and `0008` (`2 applied, 6 already applied, 0 errors`), and a
  second run applied none.
- `npm run db:connector` wrote the binding's line into `.env`. The file was checked by line names
  only.
- A local script signed up a made-up account (`local.d698a89d@stockroom.test`), did what the MCP
  Inspector does, and got a token for "Local Check's company".
  - The company query in `contracts/db-scripts.md`, run with `--local`, gave the same company ID.
- `npm run db:seed -- <id>` copied the demo data: 200 orders and 400 order lines, with the other
  tables.

**The calls:**

| Call | Result | Time |
| --- | --- | --- |
| `describe_schema` | 8 tables. The company's orders run from 2025-12-01 to 2026-11-30. | 16.7 s, then 17.3 s |
| `answer_business_question`, `best_customers`, 2026-11 | Mahnoor Iqbal (Karachi, Rs 14,000.00) first, as in step 05 | 17.2 s |
| `compare_designs`, `revenue_by_city` | 4 rows skipped by a spreadsheet sum, and Lahore and Islamabad differ because Hamza Siddiqui moved, as in step 05 | 9.6 s |

**What was slow, and what failed:**
- Two of the six calls failed:
  - `compare_designs` on the first round, and `answer_business_question` on the second
  - both after about 10 s, with the retryable message and a reference
  - Each log line had the company first, `kind: "connect"` and "Connection terminated
    unexpectedly", and no connection details.
- The 10 s is `forTenant`'s connection limit. Locally there is no pool: Wrangler's stand-in for
  Hyperdrive opens a new connection to Neon, across the internet, for every call.
- A direct connection from this computer to the same pooler took 3.4 to 8.9 s, so a slow moment
  goes past 10 s.
- The limit was left as it is. It is right for production, where Hyperdrive's connections are
  already open. The live times will come from `wrangler tail` after the deploy.

### Building it (tasks T018 to T033)

- **Tests first.** `hyperdrive-binding.test.ts`, `connector-password.test.ts` and
  `connector-role.test.ts` were written first, and all three failed until the code existed.
  `connector-role.test.ts` replaces step 05's `read-only.test.ts`.
- **The tests' binding.** `vitest.config.ts` points `HYPERDRIVE` at the throwaway local server as
  `stockroom_app`, in two places, so no test can reach Neon:
  - the process environment, which Wrangler reads
  - `miniflare.hyperdrives`, applied over Wrangler's options

  `hyperdrive-binding.test.ts` proves it: the binding reaches `stockroom_test` on the test port,
  as `stockroom_app`, with the 5 s timeout.
- **Changes to the plan:**
  - Miniflare refuses a Hyperdrive connection string without a password. So the tests' string has
    a made-up one, which the trust login never asks for.
  - Node runs the scripts by stripping their types, and it can't turn a constructor parameter into
    a field. `scripts/connector-password.ts` failed to start until the field was declared on its
    own line. It failed before doing anything, so no password changed.
  - Migration `0007` also refuses a `stockroom_app` that belongs to a role that bypasses the rules,
    not only one that bypasses them itself, matching the test.
  - Wrangler accepts the placeholder Hyperdrive ID for `npm run dev`, the tests and
    `wrangler types`.
- **Removed:**
  - `DATABASE_URL`, from `.dev.vars`, `.dev.vars.example`, the tests and `src/`
  - `scripts/reader-password.ts`
- **The whole suite:** 263 tests in 25 files passed (153.6 s), and `npm run typecheck` was clean.

## The list and summary tools (README prompt 4)

- **Small answers.** A page holds 20 orders by default and 50 at most, and a summary lists 12
  groups by default and 50 at most, with the count of groups left out. Neither ever shows an email
  address.
- **Reused queries.** `get_sales_summary` by month runs `answer_business_question`'s
  `monthly_revenue` query itself. By product and by customer it runs copies of `top_products` and
  `best_customers` with two columns added, in the same file, so the two tools can't drift apart.
- **Stable pages.** `list_orders` pages by position (the last order's date and number), not by
  counting rows, so an order that arrives while someone reads page 3 can't shift page 4.

### Building it (tasks T034 to T044)

- **Tests first.** `page-marker.test.ts`, `list-orders.test.ts` and `sales-summary.test.ts` were
  written first. All 77 of their tests failed until the code existed.
- **What was built:**
  - `list_orders`: newest first, by date and then order number, one page at a time. The next page
    starts after the last order's position (keyset paging), and the marker that carries it is
    signed and bound to the company and the filters.
  - `get_sales_summary`: by month it runs `monthly_revenue`'s query as it is; by product and by
    customer it runs sibling queries of `top_products` and `best_customers`. One period-totals
    query gives the total.
- **What the tests prove:**
  - The demo company's 200 orders come in 10 pages of 20, each once, in the same order as the
    owner's own query (SC-001).
  - An order added between page 3 and page 4 neither repeats nor skips an order: the pages hold
    exactly the original 200 (SC-001).
  - For `fixture-a` and the demo company (the whole period, and March to August 2026), the groups
    equal step 05's answers to the paisa (SC-002).
  - A generated company with 1,100 orders (109 months, 60 products and 60 customers) gets at most
    50 orders a page and 50 groups (SC-003).
- **Changes to the plan:**
  - The marker keeps the whole 32-byte MAC, not the first 16 bytes. Web Crypto's `verify` compares
    whole MACs only, in constant time. The longest marker is 88 characters. Research R9 and
    `data-model.md` now say so.
  - A marker is read only if its MAC is written exactly as its bytes encode. The last character of
    a 32-byte MAC has two spare bits, so without this check one changed character could still pass.
  - Research R9's refusal text differed from the contract's, so the contract's text was kept.
  - When a page is empty, the message reuses step 05's query for the company's first and last
    order dates, instead of a second copy of it.
  - The text summaries put one order or group per line, quote stored names as data (step 05's
    rule), and write months as `YYYY-MM`.
  - `test/helpers/orders.ts` writes orders straight into the database as the owner, for the
    between-pages test and the 1,100-order company.
- **The whole suite:** 370 tests in 28 files passed (248.2 s), and `npm run typecheck` was clean.

## The write tool (README prompt 5)

- **One transaction.** `create_order` runs in `forTenant`'s write mode:
  1. the company's lock (`pg_advisory_xact_lock`), so orders for one company take numbers one at a
     time
  2. the customer and the products, both looked up every time
  3. the next number, `max(order_id) + 1`, read under the lock
  4. the order, with `created_by` from the verified token
  5. the lines, priced by the `INSERT` itself from `products.list_price`

  If anything fails, the transaction rolls back and nothing is saved. The lock ends with the
  transaction, before Hyperdrive reuses the connection.
- **Strict validation.** The input schema refuses no lines, more than 20, a product twice, a
  quantity outside 1 to 1,000, a malformed date, and any field it doesn't have, such as a price, a
  company or a person. The tool then refuses a date after today (UTC) before any query runs.
- **The annotations.** `readOnlyHint: false` and `idempotentHint: false`, because every call adds
  an order; `destructiveHint: false`, because nothing that exists changes; `openWorldHint: false`,
  because it touches only the company's own data.
- **Errors that say whether to retry:**
  - A customer or product that isn't found: the message names every one, and reads the same
    whether the row is missing or another company's.
  - A connection lost before `COMMIT`: "The order was not saved", so trying again is safe.
  - A connection lost after `COMMIT` was sent: "may or may not have been saved", with the advice
    to check `list_orders` first, because a blind retry could save the order twice.

### Building it (tasks T045 to T052)

- **Tests first.** `create-order.test.ts` was written first, and failed until the code existed.
  It works in companies loaded from the fixtures for that test only. Among other things it proves:
  - a failure planted in the lines statement, after the order's row was written, leaves nothing
  - 20 orders made at the same moment get 20 different, consecutive numbers
- **Migration `0009`.** It adds `created_by` and `created_at` to `orders`, and swaps the date index
  for one on `(org_id, order_date DESC, order_id DESC)`. `step-06-dev` got it with
  `npm run db:migrate`.
- **Changes to the plan:**
  - Both lookups always run, so one answer names a missing customer and missing products together.
  - Only an error raised by the connection now counts as the database being unreachable. Before
    this, an error was judged by its words, so a "not found" naming a product called `closed`
    would have read as a dropped connection.
  - `0009` lets an order have a creation time only together with its creator. So the seed copies
    both columns, and the fixtures and the test helper write `created_at` as `NULL`.
- **The local check** (`npm run dev`, the local test company on `step-06-dev`): the seven tools
  were listed. `create_order` saved order 1201 for customer 1, with two of the company's own
  products at catalog prices, in 3.8 s. It then came first in `list_orders`, and December 2026
  appeared in `get_sales_summary`. All six calls answered, in 2.5 to 3.8 s each.
- **The whole suite:** 396 tests in 29 files passed (470.5 s), and `npm run typecheck` was clean.

## Row-level security (README prompt 6)

- **The rules.** Migration `0010` enables and forces row-level security on the eight company
  tables, each with one policy, `company_rows`:
  - `FOR ALL TO PUBLIC`, with `USING (org_id = current_setting('app.tenant_id', true))` and the
    same `WITH CHECK`
  - `TO PUBLIC`, so the rules hold every account without the bypass, not only the connector role.
    `FORCE` holds the tables' owner too, wherever the owner has no bypass.
  - `USING` decides which rows a query sees, changes or removes. `WITH CHECK` decides which rows
    may be written, so a row can't be added for another company or moved to one.
- **No company set means nothing.** The spike on Neon showed that the setting is `NULL` before
  any call sets it, and `''` in a later transaction on the same connection. Neither equals an
  `org_id`, so with no company set a query sees no rows and an insert is refused. The tests prove
  both as `matrix_writer`.
- **One helper, `forTenant(ctx, work)`** (`src/sales/db.ts`). Every tool's database work runs in it:
  1. `BEGIN`, or `BEGIN READ ONLY` for the read tools
  2. `setCompany`: `SELECT set_config('app.tenant_id', $1, true)`, with the company from the
     verified token as `$1`
  3. the tool's queries, each with the company as `$1` too
  4. `COMMIT`, or `ROLLBACK` on any error
- **Why the setting can't outlive its transaction.** The `true` makes it local, so it ends at
  `COMMIT` or `ROLLBACK`. Hyperdrive hands the pooled connection to the next call, for any company,
  as soon as the transaction ends, so a setting that outlived it would leak.
  - 100 calls on one connection, alternating two companies, each saw only their own orders.
  - After every call, that connection had no company set (SC-008).
- **The architecture check** (T061):
  - In `src/`, only `src/sales/db.ts` imports `pg`.
  - `new pg.Client` appears only there, in `scripts/owner-url.ts` and in the tests.
  - `set_config` is written only in `db/tenant.ts`, and read in one test.
  - All six sales tools call `forTenant`. `list_company_members` reads only D1.

### The gaps from lesson 19.10

- **The company in every key**: kept from step 05. Every primary key starts with `org_id`.
- **An identical "not found"**: `list_orders` and `create_order` answer another company's customer
  or product exactly as one that exists nowhere. The data matrix and the tools' own tests check it.
- **Nothing that runs with its owner's rights**: the connector role can't run a `SECURITY DEFINER`
  function, or read a view that isn't `security_invoker` or a materialized view.
  `test/connector-role.test.ts` reads the catalog for each.
- **No `TRUNCATE`**: row-level security doesn't cover it, and it empties a table for every company
  at once.
  - The connector role never had the right.
  - `0010` revokes the owner's own. The owner could grant it back to itself, so this stops a
    mistake, not the owner.
- **Hyperdrive's cache off**: see "Why caching is off" above. The configuration is made in US5.
- **No rows in logs or errors**: an unexpected error logs only the company, the tool, the
  reference, the error's kind and its code, and the answer gives only the reference.
  - A test inserts a second order 101 for `fixture-a`, and checks that neither the log line nor
    the answer holds the row.
  - Found on the way: with the rules on a table, Postgres itself leaves the key out of a duplicate
    key error's detail, so the error can't show a row the rules would hide.

### The data matrix, as two accounts

`test/data-matrix.test.ts` acts as company A:

- **On each of the eight tables**, it reads, adds, changes, removes and moves company B's rows,
  checks B's counts afterwards, and checks that A sees all of its own rows.
  - As `stockroom_app`, most of these are refused because the role lacks the right (`UPDATE`,
    `DELETE`), so a pass there proves little about the rules.
  - As `matrix_writer`, which has every right on the tables and no bypass, only the rules can
    refuse. So the test also checks for Postgres's words "violates row-level security policy".
- **Through all seven tools**, as A's people, it looks for B's order numbers, names, cities,
  products and totals, and checks that A sees all of its own orders, sales and customers.
  - `list_orders` filtered by B's customer 9 or product `P-9` reads exactly like customer 99 or
    `P-99`.
  - `create_order` refuses B's customer 9 and product `P-9` exactly as 99 and `P-99`, saves
    nothing, and prices the shared code `P-2` as A's product, at A's price. These writes go to a
    fresh copy of A, so `fixture-a` never changes.

### The three planted bugs

Each was planted alone, with its file's SHA-256 recorded first. After the run, the file was put
back, its SHA-256 matched, and the same test files passed again.

| Bug | Planted in | Caught by | Not caught by |
| --- | --- | --- | --- |
| 1. `WITH CHECK (true)` on the `orders` policy | `db/migrations/0010_row_level_security.sql` | the data matrix and the rules tests: 4 tests | |
| 2. `list_orders` on a client of its own, outside `forTenant` | `src/tools/list-orders.ts` | the data matrix: 1 test | |
| 3. `LIST_ORDERS` with `$1::text IS NOT NULL` instead of `o.org_id = $1` | `src/sales/orders.ts` | the query check: 11 tests | the data matrix, 22 of 22 passed |

- **Bug 1** (SHA-256 `1ca976f9…3c6f1e`, the test database only; `db:migrate` wasn't run). The
  failing tests:
  - `data-matrix.test.ts` › the tables, as `stockroom_app` with `fixture-a` set › `public.orders`:
    B's rows can't be read, added, changed, removed or taken. Line 108: the row for B was saved,
    `expected 1 to match object { code: '42501' }`.
  - The same test as `matrix_writer`.
  - `row-level-security.test.ts` › the catalog › gives each of those tables one policy. Line 77:
    `with_check` was `"true"`.
  - `row-level-security.test.ts` › with no company set, the rules fail closed › `public.orders`
    refuses its INSERT. Line 96: the row was saved with no company set.

  Why: `WITH CHECK (true)` lets any row be written. `USING` still hid B's rows, so reading stayed
  safe, but writing a row for B, or with no company at all, went through. A policy with no
  `WITH CHECK` at all wouldn't leak, because Postgres then checks new rows with `USING`.
- **Bug 2** (SHA-256 `a48acd12…e74b48`). The failing test: `data-matrix.test.ts` › the tools, as
  `fixture-a`'s people › show A all of its own orders, sales and customers. Line 187:
  `expected [] to deeply equal [ 105, 104, 103, 102, 101 ]`.

  Why: outside `forTenant` no company is set, so the rules hide every row, A's included. It fails
  closed: nothing leaks, but the tool stops working. The matrix catches it only because it also
  checks that A sees its own orders.
- **Bug 3** (SHA-256 `f6545f4c…4187d6`). The failing tests are all `query-check.test.ts`, line 36,
  where the answers with the rules on and off must be equal:
  - for `fixture-a`: `list_orders` with no filters, `from_date`, `to_date`, both dates, customer
    1, product `P-2`, and the second page
  - for the demo company: no filters, `from_date`, customer 1, and the second page

  With the rules on, `fixture-a` got its 5 orders. With them off, it got 20 orders, starting with
  the demo company's order 1200.

  Why: the data matrix passed because the rules still hid B's rows, so every answer A saw was
  right. The query check runs the same work as `stockroom_owner`, which bypasses the rules, so the
  missing filter shows. Four filter sets passed even with the bug, because no other company had
  matching orders (customer 99, for example). That is why the check runs several.

### Neon's owner bypasses the rules

`neondb_owner` has `BYPASSRLS` (the spike), so `FORCE` doesn't hold it on Neon.

- **The seed** still sets the company the same way. Under one company the rules hide the demo
  company's rows, so it copies them through temporary tables, which have no rules:
  1. With the new company set: stop if it already has orders.
  2. With the demo company set: copy the demo rows of each table into a temporary table.
  3. With the new company set again: insert them, with `org_id` set to the new company.

  `test/seed.test.ts` runs it as `matrix_writer`, which is held to the rules, so the tests prove
  that it works where the rules apply.
- **The migrations** after `0010` change only the design and touch no company rows, so they need
  no company. A later migration that moved company rows would have to set each company, or rely on
  the owner's bypass knowingly.
- **The tests' owner**, `stockroom_owner`, mirrors `neondb_owner` with `BYPASSRLS`. That is what
  the query check's rules-off side needs.

### Building it (tasks T053 to T067)

- **Tests first.** Company B got customer 9, with no orders, so B's answers didn't change. Then the
  rules tests, the data matrix, the query check, the seed test and the log test were written,
  before `0010`.
  - 49 of 127 tests failed. Most failed because the rules didn't exist yet.
  - A few timed out, because one failing check had left its transaction open (fixed, below).
- **`0010` with the old seed**: run as `matrix_writer`, the seed copied nothing, and 3 of 10 seed
  tests failed. After the seed change they passed.
- **Changes to the plan:**
  - The data matrix gained a check through the tools that A sees its own orders, sales and
    customers. Without it, bug 2 passed every check, because a tool that sees nothing leaks nothing.
  - The query check runs for the demo company too, because only the demo has spreadsheet rows for
    `compare_designs` to compare.
  - T058 expected Postgres's message in the log line. It stays out, as step 05 decided, because
    some messages hold stored values, such as `invalid input syntax for type integer: "…"`. The
    error's code (here `23505`) says what failed.
  - The seed checks the new company first and then copies, in tasks.md's order. The contract had
    the copy first. The result is the same, with no copying when the seed stops, and the contract
    now says so.
  - A failed check inside an open transaction left it open. The owner's `TRUNCATE` then waited for
    its lock, every later query on `orders` queued behind it, and tests in other files timed out.
    The tests now end every transaction in a `finally` block, and the `TRUNCATE` attempt has a 2 s
    `lock_timeout`.
- **`step-06-dev`**: `npm run db:migrate` applied `0010`. The local tools still answered for the
  local test company: order 1202 was saved and came first in `list_orders`, with each of the six
  calls taking 2.3 to 3.3 s.
- **The whole suite**, after the planted bugs were removed: 500 tests in 32 files passed (277.2 s),
  and `npm run typecheck` was clean.

## Before the deploy (tasks T068 to T073)

### The security review (T068)

- **Queries**: every business query is fixed SQL written with the `sql` tag, whose type accepts no
  values inside the text, and each sends the company as `$1`. The only queries without `$1` are
  `describe_schema`'s three catalog reads (table, column and constraint names). Those are the same
  for every company, and go through `catalog()`, which sends no values at all.
- **Access**: every sales tool goes through `forTenant` (T061). `connector-role.test.ts`,
  `row-level-security.test.ts` and the data matrix prove the connector's rights and the rules.
- **Errors and logs**: no rows (the log test above), and no connection URLs or passwords. A URL in
  a message is masked before it is logged, and the tests break a URL that holds a password to
  prove it never shows.
- **Scripts**: `npm run db:connector` prints neither the password nor a connection string. It
  starts Wrangler with Node itself, not through a shell, and captures Wrangler's output instead of
  showing it.
  - Known limit: Wrangler takes the password only as an argument (`--origin-password`), so while
    that one command runs, the password is in this computer's process list.
- **The secret scan**:
  - `.dev.vars`, `.env` and `.env.live` are ignored by git, and the two example files are not.
  - No secret, connection string with a password, account ID or private email appears in the
    step, its specs or its records.
  - The only connection strings with a password are made-up test values: a fake owner URL in
    `connector-password.test.ts`, the masking examples in `sales-db.test.ts`, and the trust login
    in `vitest.config.ts`, which explains why it isn't a secret.
  - The only 32-character hex strings were the placeholder ID (all zeros), since replaced by the
    Hyperdrive configuration's ID (an identifier, not a secret), and the hash that
    `wrangler types` writes into `worker-configuration.d.ts`.
- Nothing needed fixing.

### The pre-deploy checks (T069)

- **`npm ci`** installed from the lockfile. npm now skips install scripts that haven't been
  approved, and it skipped three: `core-js-pure`, `esbuild` and `workerd`. Nothing needed them:
  esbuild and workerd run from their platform packages (`@esbuild/win32-x64` and
  `@cloudflare/workerd-windows-64`), and the tests and the dry run passed.
- **`npm run typecheck`**: clean.
- **`npm test`**: 500 tests in 32 files passed (327.2 s).
- **`npx wrangler deploy --dry-run --outdir .wrangler/dry-run`**: `Total Upload: 4019.45 KiB /
  gzip: 715.24 KiB`, about 6% of the 64 MiB limit that step 05 recorded. The bindings are `DB`
  (`learn-mcp-step-06-auth`), `HYPERDRIVE` (still the placeholder until T074) and `BETTER_AUTH_URL`.

### The whole story, locally (T070)

On `step-06-dev`, with `npm run dev`, as the local test company:

- Two pages of 5 orders: 1202 down to 1198, then 1197 down to 1193, with no order twice.
- The summary by month: December 2025 to December 2026, 1,047,925.00 from 202 orders.
- `create_order` saved order 1203 for customer 2, and it then came first in `list_orders`.
- The six calls took 2.1 to 3.4 s each.

### Wrangler's Hyperdrive flags (T073)

In Wrangler 4.170.0, `npx wrangler hyperdrive create --help` and `update --help` still list every
flag that `scripts/connector-password.ts` uses: `--origin-host`, `--origin-port`, `--database`,
`--origin-user`, `--origin-password` and `--caching-disabled`. Nothing needed changing.

## Deploy and test (README prompt 7, tasks T071 to T080)

Done on 2026-12-06. The deploy followed the learner's yes ("Haan, sab kar do"), and the checks in
the clients their second yes ("Haan, shuru karo").

### The resources and the deploy

- **The sign-in database.** `npx wrangler d1 migrations apply learn-mcp-step-06-auth --remote`
  applied the two auth migrations.
- **The sign-in secret.** A new 32-byte `BETTER_AUTH_SECRET` went straight from `node` into
  `wrangler secret put`, and was never printed. The Worker didn't exist yet, so Wrangler created it
  to hold the secret.
- **The live branch.**
  - `neonctl` wrote the `step-06` branch's owner connection string straight into `.env.live`
    (git-ignored).
  - A check of its shape printed no part of it, only that it is `neondb_owner` on `neondb`, at
    the direct host (not `-pooler`), with `sslmode=require`, and on a different host from
    `.env`'s `step-06-dev`.
  - `npm run db:migrate:live` printed `4 applied, 6 already applied, 0 errors.` (`0007` to
    `0010`). A second run printed `0 applied, 10 already applied, 0 errors.` (FR-031, SC-013).
- **Hyperdrive.**
  - There was no Hyperdrive configuration before this.
  - `npm run db:connector:live` gave `stockroom_app` a new password on `step-06`, and created
    the configuration `learn-mcp-step-06` (`89c67195baa643ca85608fc9a29ddcd8`). Neither the
    password nor a connection string was printed.
  - Its ID replaced the placeholder in `wrangler.jsonc`, and `npm run typecheck` was clean.
  - `npx wrangler hyperdrive get` showed caching disabled, the origin user `stockroom_app`, the
    database `neondb`, port 5432 and the direct Neon host, not `-pooler`. It doesn't show the
    password.
- **The deploy.** `npm run deploy` uploaded 4,019.45 KiB (715.24 KiB gzip) as version
  `ef26741c-9414-466a-a074-c12b1a1ef500`, with a startup time of 181 ms, at
  https://learn-mcp-step-06.yaseen-fde.workers.dev/mcp. Its bindings are `DB`, `HYPERDRIVE` and
  `BETTER_AUTH_URL`.

### The live checks before signing in (T075)

- **No token.** `POST /mcp` without one answers `401 Unauthorized`, with
  `WWW-Authenticate: Bearer resource_metadata="https://learn-mcp-step-06.yaseen-fde.workers.dev/.well-known/oauth-protected-resource/mcp", scope="sales"`.
- **Discovery.** The protected-resource document names
  `https://learn-mcp-step-06.yaseen-fde.workers.dev/api/auth` as the authorization server, with
  the scope `sales`.
- **The earlier steps still answer (SC-010).**
  - Step 01 lists `greet` and `get_time`, and steps 02 and 03 list their four notes tools.
    These were listed through the MCP client. A bare `tools/list` sent with curl got `400`, because
    the 2026-07-28 revision asks for a `_meta` envelope on every request, and the client adds it.
  - Steps 04 and 05 answer `401` without a token.
- **DNS.** As in steps 04 and 05, this computer's DNS gave `*.workers.dev` addresses that timed
  out. So these checks used Cloudflare's resolver: `curl --doh-url https://cloudflare-dns.com/dns-query`,
  and for Node a preload that looks names up through 1.1.1.1.

### The test account and its data (T076)

- **The account.**
  - The local-check script, pointed at the live address, registered an app, signed up a made-up
    account through the live sign-in pages (`live.9bb9d44a@stockroom.test`, "Live Check"), and
    consented. The consent page was the only page after the sign-up.
  - Its password stays in a scratchpad file, and was never printed.
  - The token had the scope `sales offline_access`, a lifetime of 3,600 s, and the live `/mcp`
    as its audience.
- **The company.** A read-only query on the sign-in database (`--remote`) found its one company,
  "Live Check's company", with the account as `admin`: the same company as in the token.
- **The seed.** `npm run db:seed:live -- <id>` copied the demo data into that company on
  `step-06`: 394 spreadsheet rows, 400 first-normal-form rows, 3 resolved conflicts,
  5 categories, 27 products, 32 customers, 200 orders and 400 order lines, the same as step 05.
- **A first call**, from this computer, through Hyperdrive:
  - The script listed the seven tools.
  - It then read two pages of 5 orders: 1200 down to 1196, then 1195 down to 1191, with no order
    twice.
  - The summary by month covered 2025-12 to 2026-11: 1,035,625.00 from 200 orders, step 05's
    total for the year.
  - The three calls took 1.8 to 3.1 s, measured from here, so this computer's own distance to
    Cloudflare is part of each time. The server-side times come from `wrangler tail` (T080).
  - The first try failed with `fetch failed` before it reached the Worker. One fetch of the
    discovery document then took 10.9 s from here, so this computer's network was slow at that
    moment. The second try passed.

### The consent page, corrected (found in T077)

- **What claude.ai showed.** Before **Allow**, the live consent page still had step 05's words:
  "Claude wants to read your company's Stockroom sales data." and "It can't change anything." That
  stopped being true in this step, because `create_order` records orders.
- **Tests first.** `test/auth-flow.test.ts` got the new wording in its escaping test, and a new
  test, "says the app can record new orders, and that it can't change or delete what is already
  there". Both failed against the old page.
- **The fix**, in `src/auth/pages.ts`:
  - The consent page now says "… wants to read your company's Stockroom sales data and record new
    orders.", and below it: "If you allow it, the app can read this company's sales data and
    record new orders in it, and an admin can also list its members. It can't change or delete
    what is already there. Access lasts until you disconnect it."
  - The company page, for a person in more than one company: "The app will read sales data and
    record orders in the company you choose, and in no other."
  - The file's 17 tests then passed, and `npm run typecheck` was clean.
- **The redeploy.** `npm run deploy` uploaded 4,019.54 KiB (715.27 KiB gzip) as version
  `0fc49203-c194-4eab-b9af-233644878384`, with a startup time of 200 ms. Reloaded, the consent
  page showed the new words, and only then was **Allow** pressed.

### claude.ai (T077)

- **Connecting.** **Plugins**, **Add**, **Add custom connector**: the `/mcp` address, named
  "Stockroom step 06". claude.ai found OAuth and used its own client document (CIMD,
  `https://claude.ai/oauth/mcp-oauth-client-metadata`), asking for `sales offline_access`. The test
  account signed in, and the consent page named Claude, from claude.ai, and "Live Check's company".
  **Allow** brought it back to claude.ai.
- **The chat.** Permission mode Auto, with Opus 5.5. Only Stockroom step 06 was on in the test
  chat: Stockroom steps 01, 02, 04 and 05 and Claude in Chrome were switched off (step 03 was
  already off), then back on afterwards.
- **Checking.** Each answer was compared with the tool's result, and each call with
  `wrangler tail` (see "Times and CPU").

| Prompt | Tool call | Claude's answer, against the tool's result |
| --- | --- | --- |
| 1. "Show me our 5 most recent orders." | `list_orders`, 5 a page | Orders 1200 down to 1196, together 22,970.00. Correct. |
| 2. "Show me the next 5." | `list_orders`, with the first page's cursor | 1195 down to 1191, together 20,850.00, none repeated. Correct. |
| 3. "Give me a summary of our sales by month." | `get_sales_summary`, by month | Twelve months, PKR 1,035,625 from 200 orders and 1,648 units. The figures Claude worked out from them were checked by hand, and are right. |
| 4. "And the 5 after that?" | `list_orders`, the third page | 1190 down to 1186, together 29,725.00. Correct. |
| 5. "Record a new order for customer 2: 1 × P-07 and 3 × P-05." | `create_order` | Order 1201 for Ayesha Khan, at the catalog prices, 9,700.00. Correct. |
| 6. "Show me the 3 most recent orders again." | `list_orders` | 1201 first, then 1200 and 1199. Correct. |

- **The write, without a question.** In Auto mode, Claude ran `create_order` without asking first,
  although the tool is marked as a write (`readOnlyHint: false`, `idempotentHint: false`).
  Whether to ask is the client's choice, so the server can't count on it. A confirmation that the
  server asks for itself, through elicitation, comes in step 16.
- **A later chat, for the timings (T080).** With every connector back on, a new chat named the
  connector: "Use the Stockroom step 06 connector to answer three questions, one
  answer_business_question call each: our top products, our best customers, and our revenue by
  category. Keep the answer short." The tail shows the three calls reaching step 06. Claude put
  Black Tea 950g first (160,050.00, 96 units), Bushra Kazmi as the best customer (85,845.00,
  11 orders) and Beverages as the first category (301,090.00, 28.7%).
- **The screenshot.** `claude.png` runs from prompt 4 to prompt 6: the third page, the order
  recorded, and the list with order 1201 first. Cropped to the chat.

### Claude Desktop (T077)

- **Connecting.** Nothing to do. Claude Desktop shares the claude.ai account's connectors. Its list
  (**+**, **Plugins**, **Connectors**) showed Stockroom step 06 on and the others off, as in
  claude.ai at that moment.
- **The prompt.** In a new chat, in Auto mode: "Give me a summary of our sales by month." Desktop
  called `get_sales_summary` without asking (it only reads), drew a chart of revenue by month, and
  said "PKR 1,048,825 across 202 orders and 1,654 units". That is the year's 1,035,625 plus the
  orders recorded from claude.ai and ChatGPT (9,700 and 3,500), with their 6 units. Correct. The
  call came through IAD in 853 ms, the first call after Neon had suspended the compute.
- **How.** A small script drove the window, as in steps 04 and 05. It types only when Claude is the
  front window. Its screenshots showed the account's name, so they were deleted.

### ChatGPT (T078)

- **Connecting.** **Plugins**, **Add**, **Add custom MCP server**: the name "Stockroom step 06",
  the description "Stockroom's sales data: orders, summaries, and recording new orders.", OAuth,
  and the box that accepts the risk of a custom server, then **Create as a plugin** and
  **Continue**.
  - The test browser was still signed in as the test account, so the sign-in went straight to the
    consent page. It named ChatGPT, from chatgpt.com, and "Live Check's company", and **Allow**
    finished the connection.
  - ChatGPT's client document is `https://chatgpt.com/oauth/client.json`. It asked for
    `openid email offline_access sales`, and read `userinfo` after connecting, as in step 05.
  - Because of this computer's DNS (see T075), the test browser used Cloudflare's secure DNS for
    the sign-in pages, and went back to the OS default afterwards.
- **The prompts**, in a new chat that names the plugin (`@Stockroom step 06`). ChatGPT asked to
  confirm nothing, `create_order` included, under the plugin's default setting, "Allow low-risk
  tools". Each answer matches the tool's result, and `wrangler tail` showed each call.

| Prompt | Tool call | ChatGPT's answer, against the tool's result |
| --- | --- | --- |
| 1. "Show me our 5 most recent orders." | `list_orders`, 5 a page | 1201 (Claude's order) down to 1197, together 31,890.00. Correct. |
| 2. "Show me the next 5." | `list_orders`, with the cursor | 1196 down to 1192, together 19,370.00. Correct. |
| 3. "Give me a summary of our sales by month." | `get_sales_summary`, by month | December 2025 to December 2026, 1,045,325.00 from 201 orders and 1,652 units: the year plus order 1201. Correct. |
| 4. "Record a new order for customer 1: 2 × P-07." | `create_order` | Order 1202 for Adeel Rehman, 3,500.00. Correct. |
| 5. "Show me the 3 most recent orders again." | `list_orders` | 1202, 1201 and 1200, together 27,200.00. Correct. |
| 6. "And the next 3?" | `list_orders`, with the cursor | 1199, 1198 and 1197, together 8,190.00. Correct. |

- **A later chat, for the timings (T080).** "@Stockroom step 06 Answer three questions, one
  answer_business_question call each: our top products, our best customers, and our revenue by
  category. Keep the answer short." Three calls, and the same products, customers and categories as
  Claude's answer.
- **The screenshot.** `chatgpt.png` runs from prompt 4 to prompt 6: the order recorded, the list
  with order 1202 first, and the next page. Cropped to the chat.

### Through Hyperdrive (T079)

How to confirm that the live requests go through Hyperdrive:

1. **The Worker has no connection string.** Its only database binding is `HYPERDRIVE`, and
   `npx wrangler secret list` shows one secret, `BETTER_AUTH_SECRET`. So the Hyperdrive
   configuration is its only way to Neon.
2. **Neon sees Hyperdrive.** Right after the client checks, as the owner on `step-06`, inside a
   read-only transaction (a scratch script run with `node --env-file=.env.live`), quickstart.md's
   query:

   ```sql
   SELECT usename, application_name, state, backend_start
   FROM pg_stat_activity
   WHERE application_name = 'Cloudflare Hyperdrive';
   ```

   At 07:43:55 UTC, and again at 07:44:16, it returned one row: `stockroom_app`,
   `Cloudflare Hyperdrive`, `idle`, opened at 07:41:51, one second after Claude Desktop's call. It
   was still open two minutes after that call had ended: the pool keeping it. The only other
   connections were Neon's own monitors (`cloud_admin`) and the check itself (`neondb_owner`).
3. **The metrics.** The learner asked Claude to read them ("ya bhii tum khud hii confirm kar
   loo"), so on 2026-12-06 Claude read the same data without the dashboard:
   - `npx wrangler hyperdrive get` on the configuration showed `"caching": { "disabled": true }`.
   - Cloudflare's GraphQL Analytics API serves the same datasets as the dashboard's **Metrics**
     page. A scratch script used Wrangler's own sign-in and printed counts only. It read
     `hyperdriveQueriesAdaptiveGroups` for this configuration. In the 24 hours to 08:36 UTC it
     counted 204 queries, every one `complete`, and none in the 24 hours before that.
   - By cache status: 126 `transaction`, 48 `uncacheable` and 30 `disabled`. Not one was a `hit`
     or a `miss`, so no answer came from Hyperdrive's cache.

Neon's operations log agrees: each first call after a quiet spell started the compute (see "Times
and CPU"). And Neon still suspended the compute about 5 minutes after the last query each time, for
example at 07:49:31 after the owner's check at 07:44:16, so Hyperdrive's idle connection didn't
keep it awake.

### Least privilege on the live branch (T079)

In the same read-only transaction, with the queries of `test/connector-role.test.ts` (SC-007):

| Check | Result on `step-06` |
| --- | --- |
| `stockroom_app`'s flags | Can log in. Not a superuser, and no `BYPASSRLS`, `CREATEROLE` or `CREATEDB`. `statement_timeout=5s`. |
| Roles that are superusers or bypass the rules | `cloud_admin`, `neon_service`, `neon_superuser` and `neondb_owner`. `stockroom_app` is a member of none. |
| `SECURITY DEFINER` functions it can run, outside the system schemas | None. |
| Views without `security_invoker`, and materialized views, it can read | None. |
| `stockroom_reader` | Can't log in. |
| The eight company tables | Row-level security enabled and forced on each, with one policy. `INSERT` only on `orders` and `order_items`, and no `UPDATE`, `DELETE` or `TRUNCATE` on any. |
| Orders 1201 and 1202 | Recorded on 2026-12-06 at 07:20:54 and 07:32:25 UTC, each with its creator set. |

### Times and CPU (T080)

From `wrangler tail`: 85 requests between 06:59:36 and 07:59:15 UTC, all `ok`. Neon's operations
log (`neonctl api /projects/<project id>/operations`) has each start and suspend of the `step-06`
compute, which shows which calls found Neon awake. A Worker runs in the Cloudflare location that
receives the request.

**While Neon was awake:**

| Caller | Location | Tool calls (server time) | Within the target | Median |
| --- | --- | --- | --- | --- |
| claude.ai | IAD (Ashburn, Virginia) | `create_order` 110 ms, `list_orders` 141 ms, `answer_business_question` 106, 163 and 170 ms | 5 of 5 within 1 s | 141 ms |
| ChatGPT | SIN (Singapore) | `list_orders` 1,894, 1,794 and 1,908 ms, `get_sales_summary` 2,441 ms, `create_order` 3,180 ms, `answer_business_question` 1,992, 2,230 and 2,076 ms | 7 of 8 within 3 s | 2,034 ms |
| The script, from this computer | MCT (Muscat) | `list_orders` 2,028 ms, `get_sales_summary` 2,685 ms, `describe_schema` 3,264 ms, `answer_business_question` 2,293, 2,346 and 2,326 ms, `compare_designs` 3,489 ms | no target | 2,346 ms |

**The same tool as in step 05:**

| Caller | Tool | Step 05 | Step 06 |
| --- | --- | --- | --- |
| claude.ai (IAD) | `answer_business_question` | 897 to 941 ms | 106 to 170 ms, median 163 ms |
| ChatGPT (SIN) | `answer_business_question` | 3,633 to 3,862 ms | 1,992 to 2,230 ms, median 2,076 ms |
| The script | `answer_business_question` | 3,382 to 3,506 ms (SIN), and 3,082 and 3,099 ms once awake (MCT) | 2,293 to 2,346 ms (MCT), median 2,326 ms |
| The script | `describe_schema` | 5,387 ms (SIN) | 3,264 ms (MCT) |
| The script | `compare_designs` | 5,320 ms (SIN) | 3,489 ms (MCT) |

Claude Desktop made one call, right after a suspend (below), so it has no awake time to compare.
It runs through IAD, as claude.ai does.

**The first call after Neon suspended the compute:**

| Neon suspended | Neon started (start time) | Caller | Location | First call | Server time |
| --- | --- | --- | --- | --- | --- |
| 06:59:16 | 07:10:45 (446 ms) | claude.ai | IAD | `list_orders` | 815 ms |
| 07:19:16 | 07:19:28 (476 ms) | claude.ai | IAD | `list_orders` | 890 ms |
| 07:27:01 | 07:30:14 (586 ms) | ChatGPT | SIN | `list_orders` | 2,994 ms |
| 07:39:46 | 07:41:51 (418 ms) | Claude Desktop | IAD | `get_sales_summary` | 853 ms |
| 07:49:31 | 07:51:10 (453 ms) | The script | MCT | `list_orders` | 2,730 ms |

The last one was planned: a scratch script asked Neon's API every minute until the compute showed
`idle`, and only then made the call.

- **SC-009, awake, from Claude: met.** All 5 calls answered within 1 second, and so did the 2 after
  a suspend. Two more claude.ai calls, the second page and the summary, came while the tail had
  lost its connection on this computer's network, so they have no time. Their answers were checked
  in the chat.
- **SC-009, awake, from ChatGPT: missed.** 7 of 8 answered within 3 seconds (88%, against 95%):
  `create_order` took 3,180 ms. See "Known limits".
- **SC-009, the medians: met.** Every caller and tool measured in both steps is faster in step 06:
  about 5.5 times from IAD, and 0.8 to 2.1 seconds from SIN and MCT. Step 05 opened a new
  connection to Neon for every call, while Hyperdrive keeps its connections open.
- **SC-009, after a suspend: met.** All 5 first calls answered within 5 seconds (815 to 2,994 ms).
  Neon's start took 418 to 586 ms, and a first call took 0.7 to 1.1 s longer than an awake call
  from the same place. In step 05 the first calls took 4,214 and 5,515 ms.
- **Distance still sets the time.** Hyperdrive keeps its pool near the database, in US East, and
  the Worker runs where the request lands. From IAD each statement is a short hop. From SIN and MCT
  each one crosses an ocean, and every call sends several (`BEGIN`, the company, its queries,
  `COMMIT`). `create_order` sends the most, because it reads the prices and then writes the order
  and its lines in one transaction, so it was the slowest from SIN.
- **The sign-in database is near Claude this time.** `learn-mcp-step-06-auth` is in ENAM, and every
  MCP request reads the person's role from it. From IAD, claude.ai's token exchange took 355 ms
  (5,708 ms in step 05, whose D1 database was in APAC) and `tools/list` 64 to 89 ms (788 ms). From
  SIN it is the other way round: ChatGPT's token exchange took 6,606 ms (558 ms in step 05) and
  `tools/list` 764 ms (87 ms). The script's token refresh, through MCT, took 4,653 ms.
- **CPU above the free plan's 10 ms, but nothing failed.** The 85 requests used 0 to 146 ms of CPU
  (median 40 ms), and 82 were over 10 ms. The 25 tool calls used 24 to 146 ms (median 49 ms; step
  05's used 31 to 79 ms, median 63 ms). Every request ended `ok`, with no exception and no
  Error 1102.
- **The other answers.** 74 requests answered 200, 5 answered 302 (the sign-in pages' redirects),
  5 answered 401 (each client's first requests, before it had a token) and 1 answered 404 (a
  `GET /`, through SEA).

## End-of-step review

Graded with the Panaversity AI Method on 2026-12-06, in rounds. A failed test or checklist item
would outweigh any grade.

### Round 1: Claude

On the code as deployed after the consent fix, the typecheck was clean, and all 501 tests in 32
files passed (268.3 s). Claude then read again the code that every call goes through: `forTenant`
and its transaction (`src/sales/db.ts`, `db/tenant.ts`), the queries of `list_orders` and
`create_order` (`src/sales/orders.ts`), the page marker (`src/sales/page-marker.ts`),
`create_order`'s input rules and migration `0010`. It also checked the step against AGENTS.md:
`createMcpHandler` with SDK v2, no `McpAgent`, no `nodejs_compat` flag, the tool annotations, and
the company only from the token.

| Area | Grade | Evidence |
| --- | --- | --- |
| Correctness | 9 / 10 | All tests pass, and every live answer in claude.ai, Claude Desktop and ChatGPT matched its tool's result. ChatGPT's calls from Singapore missed the 3-second target once (`create_order`, 3,180 ms): a limit of distance, not of the code. |
| Security and tenant isolation | 9.5 / 10 | The company comes only from the verified token and is set per transaction with `set_config(..., true)`. The rules are forced on all eight tables, the connector can't bypass them or write beyond `orders` and `order_items`, and the page marker is signed over the company and the filters. The live branch showed the same (T079). |
| Clarity | 9 / 10 | Each file says why it exists, and this file answers every README prompt with dates and evidence. It is long, so the "Done when" summary at the top now points to the evidence. |

Round 1 found nothing else to fix. The consent page had already been found by the live check (see
"The consent page, corrected").

### Round 2: a second AI, Codex

Done on 2026-12-06 by Codex CLI 0.162.1 (OpenAI), with the model `gpt-6-luna` at high reasoning
effort, at the same time as round 1 and without Claude's grades. It ran read-only, without the
user's Codex settings, and with its shell, browser and computer tools turned off. It got the step's
files in its prompt: the 101 files git would add from this folder, except the lockfile, the
generated types and the bootcamp's README, and with most rows of the generated data migration left
out. The bundle was scanned for secrets first.

| Area | Codex's grade |
| --- | --- |
| Correctness | 8 / 10 |
| Security and tenant isolation | 9 / 10 |
| Clarity | 8 / 10 |

- **Its finding (medium): `compare_designs` could cut the spreadsheet side without saying so.**
  Each side reads up to 500 rows. The normalized side counted its rows before that limit, but the
  spreadsheet side didn't. With more than 500 spreadsheet rows, the message still said "Every row
  was compared", and a real customer past row 500 showed up as missing from the spreadsheet.
  - **Tested first.** A company with 505 extra made-up spreadsheet customers, each bigger than any
    real one. The new test in `test/compare-designs.test.ts` failed on the old code: the message
    claimed every row was compared.
  - **Fixed.** Each spreadsheet query now counts its rows before the limit (`count(*) OVER ()`),
    as the normalized side does, and the count never reaches the answer. When a side is cut, the
    message says so ("The spreadsheet answer has more than 500 rows, so no difference past them is
    listed"), and a key missing from that side is no longer listed as a difference.
  - **Live.** The demo data has at most 33 rows a side, so no live answer changes.
- **It couldn't check** the tests' results, the deployed Worker, the live roles or Hyperdrive's
  cache setting, because it ran nothing. Claude's test runs and the live checks above cover those.
- **On clarity**, it found this file very long, but easy to find one's way in by its headings.

After round 2, the typecheck was clean, and all 502 tests in 32 files passed (306.4 s).

### The grades after both rounds

| Area | Grade | Evidence |
| --- | --- | --- |
| Correctness | 9.5 / 10 | The typecheck is clean, and all 502 tests pass, including Codex's case. Every live answer matched its tool's result. ChatGPT's one slow write is a known limit of distance (see "Known limits"). |
| Security and tenant isolation | 9.5 / 10 | The company comes only from the verified token, Postgres enforces it on every table that holds company rows, and the connector role has no bypass and only the rights the tools need, locally and on the live branch. Errors and logs carry no rows and no connection details. |
| Clarity | 9.5 / 10 | Every file says why it exists, `compare_designs` now says when either side was cut, and this file opens with what was done and where the evidence is. |

### The redeploy

The fix changes what `compare_designs` can return, so it needed a new deploy. After the learner's
yes ("Haan, deploy karo"), on 2026-12-06, `npm run deploy` uploaded 4,020.14 KiB (715.38 KiB gzip)
as version `987e0d45-f1fd-4960-a02a-a4677dbe37b2`, with a startup time of 145 ms. Then, live:
- `POST /mcp` without a token still answered 401, with the same sign-in pointer.
- The test account refreshed its token and listed the same seven tools. Two pages of 5 orders ran
  from 1202 down to 1193, with no order twice, and the summary by month answered.
- `describe_schema`, `answer_business_question` (three questions) and `compare_designs`
  (`top_products`) all answered.

### The README's submission checklist

| Item | Status |
| --- | --- |
| The fork is synced with the bootcamp repo | Done during the plan: the local merge of the bootcamp's latest main, commit `53ebb35`, which goes up with this step. Checked again at hand-off on 2026-12-06: the fork had every commit of the bootcamp's main. |
| All code is in `step-06-neon-production/` and pushed | Done. The spec records and prompt records live outside it, in `specs/` and `history/`, and went in the same commit. At the learner's request ("haaa jaldieee karooo"), Claude committed it and pushed it to the fork's `origin` on 2026-12-06. |
| No secrets are committed | Done (see "The secret scan" below). `.dev.vars`, `.env` and `.env.live` are git-ignored, and `.dev.vars.example` and `.env.example` hold placeholders. |
| Deployed to the learner's own Cloudflare account, and `/mcp` works | Done (see "Deploy and test"), and deployed again with the review's fix (see "The redeploy"). |
| Row-level security forced, no `BYPASSRLS`, the data matrix and the query check pass and caught each planted bug | Done, locally (see "Row-level security") and on the live branch (see "Least privilege on the live branch"). |
| It works in claude.ai or Claude Desktop | Done, in both. |
| It works in ChatGPT | Done. |
| `claude.png` and `chatgpt.png`, cropped, showing paging and creating an order in Claude and ChatGPT | Done: each shows a page asked for after the first, the order recorded, and the list with it first, with nothing private. |
| NOTES.md starts with the live `/mcp` URL | Done. |
| The Reflection | Done: the learner chose each of the three lines, and Claude wrote them out. |
| Tagged `step-06-done` and pushed | Done, in the same request: Claude tagged the commit and pushed the tag to the fork's `origin`. |
| Submitted through the form | Later: once, after the last step, before 13 Dec. |

The Hyperdrive metrics for `learn-mcp-step-06` (T079): done, read by Claude at the learner's
request (see "Through Hyperdrive").

**The secret scan**, run again on 2026-12-06 over 123 files (everything git would add for this
step, its specs and its prompt records), found no connection string with a real password, no Neon
password or API key, no auth secret, no token and no account ID. Its 14 matches were harmless: two
all-zero placeholder IDs, the Hyperdrive configuration's ID twice (an identifier, not a secret),
the made-up connection strings and endpoint names in two test files and `vitest.config.ts`, and
Wrangler's hash of the generated types.

## Known limits

- **Neon's owner bypasses the rules.** `neondb_owner` has `BYPASSRLS`, so `FORCE` doesn't hold it
  on Neon. Only the scripts use it, from the git-ignored `.env` and `.env.live`, and the seed sets
  the company anyway (see "Neon's owner bypasses the rules").
- **The owner could grant itself `TRUNCATE` again.** Row-level security doesn't cover `TRUNCATE`,
  so migration `0010` revokes the owner's right. That stops a mistake, not the owner.
- **A password change can cut the live server off.** `npm run db:connector:live` commits the new
  password before it updates Hyperdrive, because Hyperdrive tests the login before it saves. If
  that update fails, the live server can't reach Neon until the script runs again, and the script
  says so.
- **Wrangler's arguments are visible while it runs.** Wrangler takes the connector's password only
  as `--origin-password`, so during that one command other programs of the same user on this
  computer could read it in the process list.
- **CPU above the free plan's 10 ms.** The tool calls used 24 to 146 ms in the live checks, and all
  still ended `ok`, as in steps 04 and 05. Heavy use would need the Workers Paid plan.
- **ChatGPT's calls from Singapore (SC-009).** 7 of 8 awake calls from ChatGPT answered within
  3 seconds, against a target of 95%: `create_order` took 3,180 ms. Hyperdrive's pool sits near
  Neon in US East, so every statement of a call that lands in Singapore crosses the Pacific, and
  the sign-in database in ENAM adds its own trip to every request (764 ms for `tools/list`). Still,
  the same tool is 1.6 to 1.8 seconds faster than in step 05.
- **Hyperdrive's idle connections and Neon's suspend.** Neon still suspends the compute about
  5 minutes after the last query, whatever Hyperdrive keeps open, and the pool's connections end
  with it. The next call then waits for Neon to start (418 to 586 ms here) and for a new
  connection: 0.7 to 1.1 s more in all, within the 5-second target.
- **No idempotency key for `create_order`.** A call retried after a lost answer records a second
  order. The tool says which order it saved, so a person can spot the repeat, but nothing prevents
  it.
- **The branch limit.** Neon's Free plan allows 10 branches per project, and this one now has 5
  (`main`, `dev`, `step-05`, `step-06` and `step-06-dev`). The learner deletes a step's branches in
  the Neon Console once that step is graded (`docs/costs-and-cleanup.md`).
- **Step 04's sign-in limits still apply**: unverified email addresses, 100,000 PBKDF2 iterations,
  no invitations, and open dynamic registration for the MCP Inspector (see step 04's NOTES).

## Credits

- **Neon**: Claude (Claude Code, Opus 5.5) created the branches `step-06` and `step-06-dev` on
  2026-12-05 with Neon's command-line tool, after the learner's yes. Only the learner deletes
  branches, in the Neon Console.
- **Cloudflare**: Claude created the D1 database `learn-mcp-step-06-auth` and the Hyperdrive
  configuration `learn-mcp-step-06`, set the secret and deployed the Worker, each after the
  learner's yes.
- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan
  and tasks in `specs/step-06-neon-production/`, which the learner approved. At the learner's
  request, Claude committed, tagged and pushed it to the fork.
- **The second review**: Codex CLI (OpenAI), read-only, on 2026-12-06 (see "End-of-step review").
- **The sample data**: step 05's made-up demo data, copied into each company by `db:seed`. Every
  name in it is made up.

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

- What I learned: Row-level security makes the database itself keep each company's rows apart.
  Each tool call sets its company for that one transaction, with `set_config(..., true)`, and a
  policy on every table compares each row's `org_id` with it. So even a query that forgets its
  company filter can't read another company's rows.
- What was hard and how I got past it: Proving that my checks really catch a leak, instead of just
  passing. With Claude, I planted three bugs by hand, one at a time, and watched which test failed.
  One surprised me: a query that had lost its company filter still passed the data matrix, because
  the rules hid the other companies' rows. Only the query check, which runs each tool with the rules
  on and off, caught it.
- What I will learn next on my own: Multi-tenancy at a bigger scale, which step 07 covers: one
  tenant context for every request, and when a large client should get its own database instead of
  sharing tables with everyone else.
