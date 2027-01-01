https://learn-mcp-step-05.yaseen-fde.workers.dev/mcp

# Step 05 notes: Stockroom's sales in a relational database

**Done when:** from the live `/mcp` address, a request without a token gets the unauthorized
answer. In claude.ai and in ChatGPT, a signed-in test account gets the schema explained, and
business questions answered from its own company's data. Automated tests prove the design, the ten
answers, the read-only account, and that no company sees another company's sales. The migrations
run cleanly on a fresh branch, and steps 01 to 04 still answer. No secret is committed. NOTES.md
starts with the URL, has the walkthrough and the ER diagram, and ends with the Reflection.

**Answer: yes.**
- **The live 401.** On 2026-12-05 a POST to the live `/mcp` with no token got 401, with the
  sign-in pointer in `WWW-Authenticate` (see "The live checks before signing in").
- **The schema and business questions, in claude.ai and ChatGPT.** On 2026-12-05 a made-up test
  account signed in from claude.ai, ChatGPT and Claude Desktop. Each client explained the schema
  with `describe_schema`, and answered business questions from that account's own company with
  `answer_business_question` (`claude.png`, `chatgpt.png`). ChatGPT's figures were right, but it
  added made-up example rows around them (see "ChatGPT").
- **The automated proof.** 243 tests in 23 files, run against a real local Postgres:
  - `design.test.ts`: the totals equal the spreadsheet's to the paisa, every customer, product and
    category is stored once, the price kept on purpose leaves past orders unchanged, and the
    database refuses every bad row.
  - `questions.test.ts`: each of the ten answers equals the numbers worked out by hand.
  - `read-only.test.ts`: the Worker's account can read every table, and is refused every change.
  - `sales-isolation.test.ts`: two companies that share a product code and a customer email each
    see only their own data, in all ten questions.
- **A fresh branch.** On the new `step-05` branch, `npm run db:migrate:live` printed
  `6 applied, 0 already applied, 0 errors.`
- **Steps 01 to 04 still answer.** Checked after the deploy, on 2026-12-05.
- **No secret is committed.** The scan in "The README's submission checklist" found no secret
  value in the step's files, and `.dev.vars`, `.env` and `.env.live` are git-ignored.
- **This file** starts with the URL, has the 1NF to 3NF walkthrough and the ER diagram, and ends
  with the learner's Reflection.

Stockroom's sales, moved from one flat spreadsheet into a relational database. A year of made-up
sales arrives as a spreadsheet that repeats each customer's and each product's details on every
row. Six migrations load it into Neon Postgres and normalize it to third normal form, with the
company in every key. Three read-only tools serve it to the signed-in company: `describe_schema`
explains the design, `answer_business_question` answers one of ten fixed questions, and
`compare_designs` shows what the flat design gets wrong. The Worker reads as `stockroom_reader`, an
account that can only read, with one connection per call. Sign-in is step 04's Better Auth, with
this step's own D1 database (`learn-mcp-step-05-auth`). Admins keep `list_company_members`, and the
notes tools stay in step 04.

## Run

Node 26 runs the TypeScript scripts directly. From `step-05-relational-databases/`:

```bash
npm ci                 # installs exactly what package-lock.json lists
# Only if there is no .dev.vars yet: a new random secret, written straight to the file, never shown
[ -f .dev.vars ] || node -e "process.stdout.write('BETTER_AUTH_SECRET=' + require('crypto').randomBytes(32).toString('base64') + '\nBETTER_AUTH_URL=http://localhost:8787\n')" > .dev.vars
npx wrangler d1 migrations apply learn-mcp-step-05-auth --local
# The Neon dev branch's owner connection string, written into .env without being printed
echo "DATABASE_OWNER_URL=$(npx -y neonctl@9.13.0 connection-string dev --project-id <project id> --role-name neondb_owner --database-name neondb < /dev/null)" > .env
npm run db:migrate     # applies db/migrations/ to the dev branch
npm run db:reader      # gives stockroom_reader a new password, and writes DATABASE_URL into .dev.vars
npm run dev            # http://localhost:8787/mcp
```

Then run `npx @modelcontextprotocol/inspector`, connect to `http://localhost:8787/mcp` with
Streamable HTTP, sign up a made-up account and allow access. Its company has no sales yet, so find
its ID and copy the demo data into it:

```bash
npx wrangler d1 execute learn-mcp-step-05-auth --local --command "SELECT o.id, o.name FROM organization o JOIN member m ON m.organizationId = o.id JOIN user u ON u.id = m.userId WHERE u.email = 'you@example.com'"
npm run db:seed -- <company id>
```

Now call `describe_schema`, then `answer_business_question` with `best_customers` and both months
set to `2026-11`, then `compare_designs` with `revenue_by_city`.

The live server uses the same steps with `.env.live`, the `:live` scripts and `--remote`. Each of
those changes the live server, so each waits for the learner's yes (see "The deploy").

## Test

```bash
npm run typecheck      # wrangler types && tsc
npm test               # 243 tests in 23 files, in the Workers runtime, on a throwaway local Postgres
```

- **PostgreSQL 16 or later** must be installed, for its server programs `initdb` and `pg_ctl`.
  `test/global-setup.ts` looks for them in `PG_BIN`, then on `PATH`, then in
  `C:\Program Files\PostgreSQL\<version>\bin`. Set `PG_BIN` if yours are somewhere else.
- **The test server** listens on `127.0.0.1:54329` (set `TEST_PG_PORT` if that port is taken),
  with trust login on that address only. Its cluster stays in the temp folder between runs, so
  `initdb` (about 25 s) runs once. Every run makes a fresh `stockroom_test` database, applies the
  migrations with the same runner as `db:migrate`, and stops the server at the end. No Neon branch
  and no password are involved.
- **On Ubuntu**, run the tests from `main`. At this step's tag the test server can't start there: it keeps
  Ubuntu's own socket folder, where a usual user can't write. Found and fixed on 1 January 2027, when
  Claude Code ran every step's tests from a fresh clone on GitHub's Linux machines.
- **The sign-in tests** get a fresh D1 database for each test file, migrated from `migrations/`,
  and sign people in through the real OAuth flow, as in step 04.

## What was copied, renamed and created (README prompt 1)

Step 05 starts from a copy of step 04 (AGENTS.md, "Copying a step"). The copy plan was shown first.

- **Copied** from `step-04-auth/`:
  - `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc`
  - `.dev.vars.example`, `auth-schema.config.ts`
  - `src/`, `test/` and `migrations/`. The D1 sign-in migrations are unchanged.
- **Not copied**:
  - this step's `README.md`, which is the bootcamp's own
  - step 04's `NOTES.md` and screenshots
  - `node_modules/`, `.wrangler/` and `.dev.vars`
  - `worker-configuration.d.ts`, which `npm run typecheck` regenerates
- **Renamed**:
  - The Worker `learn-mcp-step-04` became `learn-mcp-step-05`, in `wrangler.jsonc`,
    `package.json` and the server name in `src/server.ts`.
  - `compatibility_date` became `2026-12-05`, today's date in UTC.
  - `BETTER_AUTH_URL` became `https://learn-mcp-step-05.yaseen-fde.workers.dev`.
  - The test client's name and the smoke test's expected server name were updated too.
  - Comments that point to `specs/step-04-auth/` stay, because that is where the sign-in was
    designed.
- **Added**:
  - two exact pins: `pg` 8.23.1, and `@types/pg` 8.23.1 for development
  - six `db:*` scripts (see "Run")
  - `allowImportingTsExtensions` in `tsconfig.json`, so that `db/` and `scripts/` can also run in
    Node 26
- **Created**:
  - **On Neon**: the project `learn-mcp` (Postgres 18, `aws-us-east-1`), with the branches
    `step-05` (for the live server) and `dev` (for local work). Claude created them with Neon's
    command-line tool after the learner approved it and authorized the tool in their browser. No
    password was shown.
  - **On Cloudflare**: the D1 database `learn-mcp-step-05-auth` (region APAC), after the learner's
    approval. The account then had 2 of the free plan's 10 D1 databases.
  - **Locally**:
    - `.dev.vars`, with a newly generated `BETTER_AUTH_SECRET` written straight to the file
    - `.env`, with the `dev` branch's owner connection string, written without being printed

    Both files are git-ignored. The committed `.dev.vars.example` and `.env.example` hold
    placeholders only.
- **By hand**: the learner approved the Neon project, the branches and the D1 database, and
  authorized the Neon tool.
- **Baseline**, before any other change: `npm run typecheck` was clean, and all 202 tests in 20
  files passed under the new name (264.6 s).
  - npm 11.20 skipped the install scripts of `esbuild` and `workerd` and printed a warning. The
    tests pass without them, as in step 04.

## The plan (README prompt 2)

- **The driver is `pg` (node-postgres).** Neon recommends it with Hyperdrive, which step 6 puts in
  front of the database. Step 6 then changes where the connection goes, not the queries. A Worker
  keeps nothing between requests, so each tool call opens one connection and closes it at the end.
- **The migration runner** is `db/runner.ts`, run by `npm run db:migrate`. It is a short file in
  this project, not a library, so every line can be read.
  - It applies the numbered files in `db/migrations/` in order, each one at most once.
  - It records each file with its SHA-256 checksum in `meta.schema_migrations`. It refuses to run
    if an applied file was edited or deleted, so a change to the design is always a new file.
  - Each file runs in one transaction with its record, so a failing file leaves no change.
  - A lock stops two runs from applying the same file at the same time.
- **The branches**:
  - `step-05` serves the live server, and changes only with the learner's approval.
  - `dev` is for local work and experiments.
  - Step 6 starts from a branch of `step-05`, so a later migration never breaks this step while
    it is graded.
- **The test database** is a throwaway Postgres 18 that the test run owns, on `127.0.0.1:54329`.
  - Before each run, `test/global-setup.ts` starts it and creates an empty `stockroom_test`. It
    applies the same migrations, with the same runner.
  - The tests run the real SQL, not a mock, because a mock can't catch a wrong SQL statement.
  - A test that writes uses a new company of its own, or a transaction it rolls back.
  - Inside the Workers runtime, Vitest's Cloudflare plugin couldn't load `pg`'s CommonJS files on
    this Windows path ("Module not found: ./client"). So `vitest.config.ts` has Vite pre-bundle
    `pg` into one module, for the tests only. Wrangler bundles `pg` itself for `wrangler dev` and
    deploys.

## The connection (README prompt 3)

- **The connection string is a secret**, and it is never in the code or the repo.
  - Locally, `DATABASE_URL` is in `.dev.vars`, which git ignores. `npm run db:reader` wrote it
    there.
  - Live, it will be the Worker's `DATABASE_URL` secret. `npm run db:reader:live` sets it with
    `wrangler secret put` (task T059, with approval).
  - It connects as `stockroom_reader`, an account that can only read (migration `0006`). It goes
    through Neon's pooled host, with TLS and the certificate checked (`sslmode=verify-full`).
  - The owner's connection strings can change the schema. They are only in the git-ignored
    `.env` (dev) and `.env.live` (step-05) files, for the scripts, and the Worker never has them.
    Even `wrangler dev` doesn't load `.env` into the local Worker, because a `.dev.vars` file
    exists, and Wrangler then uses that file alone.
  - No value was printed, and none is written here.
- **How the Worker connects** (`src/sales/db.ts`). `withReadOnly()` does five things:
  - It opens a `pg` Client and attaches an error listener before connecting. A dropped
    connection is then logged instead of crashing the request.
  - It starts `BEGIN READ ONLY` with a 5-second statement timeout.
  - It runs the tool's fixed queries, with the company as `$1`.
  - It closes the connection in a `finally`.
  - If the database can't be reached, times out or drops the connection, it answers "The sales
    database isn't reachable right now. Try again in a moment. (ref …)". The log line starts with
    the company, and hides any connection details.
- **Running the migrations**:
  - `npm run db:migrate` applies new files to the dev branch, using `.env`.
    `npm run db:migrate:live` applies them to the step-05 branch, using `.env.live`.
  - On dev, the first run printed `applied` for `0001` to `0006`, then
    `6 applied, 0 already applied, 0 errors.`
  - A second run printed `0 applied, 6 already applied, 0 errors.`
- **Tables, rows and keys, in this step's tables**:
  - A **table** holds one kind of thing: `customers` holds customers, and `orders` holds orders.
  - A **row** is one of those things: one customer, or one order.
  - A **primary key** is the column, or columns, that pick out exactly one row. `orders` has the
    primary key `(org_id, order_id)`. Order 1001 of `stockroom-demo` is one row, and another
    company can have its own order 1001.
  - A **foreign key** says a value must exist in another table. `order_items (org_id,
    product_code)` references `products`, so an order line can't name a product that doesn't
    exist. Because `org_id` is part of the key, the line can't point at another company's product
    either.

## The flat spreadsheet and its anomalies (README prompt 4)

Migration `0001_staging_flat_sales.sql` loads the spreadsheet as it arrived, into
`staging.flat_sales`.

- It has 394 rows for 200 orders and 400 order lines, from 1 December 2025 to 30 November 2026.
- Each row repeats the customer's name, email and city, and the product's name, category and price.
- Four rows put several products in one cell, such as `P-10; P-16; P-01`.
- `scripts/generate-sample-data.ts` wrote it once, from seeded random numbers. The names are made
  up, and the emails use `example.com`.

These queries ran on the dev branch, as the read-only account.

### An update anomaly: one fact, many copies

A customer's city is repeated on each of their rows. Moving a customer means updating every row,
and missing one leaves two answers. Hamza Siddiqui moved, and the spreadsheet now has both cities:

```sql
SELECT customer_city, count(*) AS rows, min(order_date)::text AS first_order, max(order_date)::text AS last_order
FROM staging.flat_sales
WHERE lower(customer_email) = 'hamza.siddiqui@example.com'
GROUP BY customer_city
ORDER BY min(order_date);
```

| customer_city | rows | first_order | last_order |
| --- | --- | --- | --- |
| Lahore | 10 | 2025-12-05 | 2026-03-18 |
| Islamabad | 11 | 2026-06-19 | 2026-11-29 |

The same happened to a product's name, and to a product's category:

```sql
SELECT product_name, count(*) AS rows, min(order_date)::text AS first_order, max(order_date)::text AS last_order
FROM staging.flat_sales
WHERE product_code = 'P-05'
GROUP BY product_name
ORDER BY min(order_date);
```

| product_name | rows | first_order | last_order |
| --- | --- | --- | --- |
| Cooking Oil 5 Ltr | 6 | 2025-12-03 | 2026-03-23 |
| Cooking Oil 5L | 7 | 2026-04-17 | 2026-10-29 |

```sql
SELECT category_code, category_name, count(*) AS rows, min(order_date)::text AS first_order
FROM staging.flat_sales
WHERE product_code = 'P-12'
GROUP BY category_code, category_name
ORDER BY min(order_date);
```

| category_code | category_name | rows | first_order |
| --- | --- | --- | --- |
| C-GRO | Groceries | 3 | 2026-01-06 |
| C-BEV | Beverages | 15 | 2026-05-10 |

None of the four rows holding lists contains `P-05` or `P-12`, so these counts are complete.

### An insert anomaly: no row without a sale

Every column is required, and each row is an order line. So a product that hasn't sold yet can't
be recorded without inventing an order, a date and a customer.

```sql
SELECT column_name, is_nullable
FROM information_schema.columns
WHERE table_schema = 'staging' AND table_name = 'flat_sales'
ORDER BY ordinal_position;
```

All 13 columns, from `org_id` to `quantity`, came back with `is_nullable = NO`.

The two newest products in the catalog are in the normalized design, but have no row in the
spreadsheet:

```sql
SELECT p.product_code, p.name,
  (SELECT count(*) FROM staging.flat_sales AS f
   WHERE f.org_id = p.org_id AND f.product_code LIKE '%' || p.product_code || '%') AS spreadsheet_rows
FROM public.products AS p
WHERE p.org_id = 'stockroom-demo' AND p.product_code IN ('P-26', 'P-27')
ORDER BY p.product_code;
```

| product_code | name | spreadsheet_rows |
| --- | --- | --- |
| P-26 | Honey 500g | 0 |
| P-27 | Hand Sanitizer 500ml | 0 |

### A delete anomaly: deleting a sale deletes a product

Dates Gift Box 1kg (P-25) appears on one row only:

```sql
SELECT row_no, order_number, order_date::text, customer_name, product_code, product_name, category_name, unit_price
FROM staging.flat_sales
WHERE product_code LIKE '%P-25%';
```

| row_no | order_number | order_date | customer_name | product_code | product_name | category_name | unit_price |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 244 | 1124 | 2026-07-04 | Wajiha Noor | P-25 | Dates Gift Box 1kg | Snacks | 2200.00 |

If order 1124 were cancelled and its row deleted, the only record of the product would go with it:
its name, its category and its price. Nothing was deleted to show this; the read-only account
can't delete anyway. This query counts what would be left:

```sql
SELECT count(*) AS rows_left
FROM staging.flat_sales
WHERE product_code LIKE '%P-25%' AND order_number <> 1124;
```

| rows_left |
| --- |
| 0 |

## Normalizing, one form at a time (README prompt 5)

### First normal form: one value per cell

- **The rule**: each cell holds one value, and each row is identified by a key.
- **What breaks it**:
  - `product_code`, `product_name`, `category_code`, `category_name`, `unit_price` and `quantity`
    can hold lists, such as `P-10; P-16; P-01` in row 382.
  - The table has no key made of its facts, only the spreadsheet's row number.
- **The fix**: `0002_first_normal_form.sql`.
  - It checks that each row's lists have the same length. If one doesn't, it stops and names the
    row, because splitting it would pair a product with the wrong price.
  - It splits the lists into `staging.sales_1nf`, one product per row.
  - It trims the values, types the prices (`numeric(12,2)`) and quantities (integers), and puts
    emails in lower case.
  - The key is `(org_id, order_number, product_code)`.

### Second normal form: every fact depends on the whole key

- **The rule**: in a table in first normal form, no column depends on only part of the key.
- **What breaks it**: the key of `staging.sales_1nf` is `(org_id, order_number, product_code)`.
  - `order_date`, `customer_name`, `customer_email` and `customer_city` depend on the order number
    alone.
  - `product_name`, `category_code` and `category_name` depend on the product code alone.
  - `quantity` and `unit_price` depend on the whole key. The same product sold at two prices, so
    the price paid belongs to the line.
- **The fix**: `0003_second_normal_form.sql` moves the partial dependencies out.
  - `products`: the product code gives the name, the category, and today's list price (the price
    of its latest sale).
  - `orders`: the order number gives the date and, for now, the customer's email, name and city.
  - `order_items` keeps what depends on the whole key: `quantity` and `unit_price`.

### Third normal form: no fact depends on another non-key fact

- **The rule**: in a table in second normal form, no column depends on a column that isn't the
  key.
- **What breaks it**:
  - In `orders`, `customer_name` and `customer_city` depend on `customer_email`, not on the order:
    order, then email, then city.
  - In `products`, `category_name` depends on `category_code`: product, then category code, then
    category name.
- **The fix**: `0004_third_normal_form.sql`.
  - It creates `customers`, one per email, numbered by `customer_id`.
  - It creates `categories`, one per code.
  - `orders` swaps its three customer columns for `customer_id`, and `products` drops
    `category_name`.
  - Then `0005` adds the products never sold, a description of each table, and the last rules.

### The copy kept on purpose

`order_items.unit_price` repeats the price, which looks like the duplication normalization removes.
It isn't: it is a different fact. It is the price paid on that day, while `products.list_price`
is today's price.

- Black Tea 950g (P-07) went from 1600.00 to 1750.00 on 1 June 2026. Its old lines keep 1600.00,
  and the catalog says 1750.00.
- Without the copy, raising a list price would change the totals of past orders.
- A test raises every list price inside a transaction it rolls back, and checks that no order's
  total changes (SC-004).

### The company in every key

Every business table has `org_id`, and it leads every primary key, every unique rule and every
foreign key.

- `orders` is keyed by `(org_id, order_id)`, and `order_items` points at `(org_id, product_code)`
  in `products`.
- So two companies can both have order 1001, or a customer with the same email.
- No row can point at another company's row. A test tries an order line for another company's
  product, and the database refuses it.

### The database's rules

- `NOT NULL` on every column.
- `CHECK`:
  - quantities above zero
  - prices paid and list prices of zero or more
  - names and cities that aren't blank
  - emails in lower case, with an `@`
- `UNIQUE`, within a company: one customer per email, one product per name, and one category per
  name.
- **Foreign keys**: order lines to orders and products, orders to customers, and products to
  categories.
- No foreign key cascades, so a delete can't remove rows elsewhere by accident.

The tests check that each rule refuses a bad row (SC-003).

### When the spreadsheet disagrees with itself

The most recent order wins: the latest order date, then the highest order number. Every value the
rule replaced is in `staging.resolved_conflicts`:

| entity | key | field | kept | replaced | order lines with it |
| --- | --- | --- | --- | --- | --- |
| customer | hamza.siddiqui@example.com | city | Islamabad | Lahore | 10 |
| product | P-05 | name | Cooking Oil 5L | Cooking Oil 5 Ltr | 6 |
| product | P-12 | category_code | C-BEV | C-GRO | 3 |

Two other differences aren't conflicts:

- **A price change**: each line keeps the price it was sold at.
- **Sana Malik's email**, written with capitals on one order: first normal form puts emails in
  lower case, so both spellings are one customer.

### The totals reconcile

The three places agree: the spreadsheet with its lists split, first normal form, and
`order_items`. Each has 400 lines, 1,648 units and Rs 1,035,625.00 of sales (SC-002).

### The seed

The demo company `stockroom-demo` holds the sample data. `npm run db:seed -- <company id>` copies
all of it into the company you signed in with.

- It changes only `org_id`.
- It copies both staging tables, the conflict log and the five business tables, in one
  transaction.
- A company that already has orders gets nothing, so running it twice is safe.

### The design

```mermaid
erDiagram
  categories ||--o{ products : groups
  customers ||--o{ orders : places
  orders ||--|{ order_items : contains
  products ||--o{ order_items : "is sold as"

  categories {
    text org_id PK
    text category_code PK
    text name UK
  }
  products {
    text org_id PK, FK
    text product_code PK
    text name UK
    text category_code FK
    numeric list_price
  }
  customers {
    text org_id PK
    int customer_id PK
    text name
    text email UK
    text city
  }
  orders {
    text org_id PK, FK
    int order_id PK
    int customer_id FK
    date order_date
  }
  order_items {
    text org_id PK, FK
    int order_id PK, FK
    text product_code PK, FK
    int quantity
    numeric unit_price
  }
```

## The read-only tools (README prompt 6)

Three tools read the sales data. All three:

- work only for the signed-in person's company. The company comes from the verified token, never
  from an argument, and it travels to every query as `$1`.
- are marked read-only: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true` and
  `openWorldHint: false`.
- connect as `stockroom_reader`, which can only `SELECT` and can't see `meta`. Each call runs in
  one `BEGIN READ ONLY` transaction with a 5-second statement timeout.

| Tool | What it returns | When its description tells the model to use it |
| --- | --- | --- |
| `describe_schema` | Every table in `public` and `staging`, read from the catalog: columns, keys, rules and the table comments. Also the company's row count in each table, and its first and last order dates. | Someone asks how the sales data is organized or what a table means. Also to learn which months have data before answering about "last month". |
| `answer_business_question` | One of ten fixed questions, for a period the model may narrow with `from_month` and `to_month`, and a `limit` for the rankings. | A business question about this company's sales. If none of the ten fits, the model says so. |
| `compare_designs` | One of six questions, run on the old flat spreadsheet and on the normalized tables, with each difference, the anomaly behind it and a short explanation. | Someone asks why the old spreadsheet gave different numbers, or why normalization matters. |

### The ten questions

| Name | What it answers |
| --- | --- |
| `monthly_revenue` | Revenue, orders and units for each month, with totals |
| `top_products` | Products ranked by revenue |
| `best_customers` | Customers ranked by what they spent |
| `revenue_by_category` | Revenue and share for each category |
| `revenue_by_city` | Revenue and customers for each city |
| `average_order_value` | The average order for each month |
| `repeat_customers` | Customers with two or more orders, ranked |
| `largest_orders` | The biggest orders |
| `unsold_products` | Catalog products with no sale in the period |
| `price_paid_vs_catalog` | The lowest and highest price paid against the catalog price |

Every answer states the period it covers. A list that was cut short says so ("The list shows 20 of
25 rows") and tells the model what to change. An empty answer explains itself: a period with no
sales gives the months the company does have.

### Why the model never writes SQL

- **The model only picks a name.** `question` is an enum. The months must match `YYYY-MM`, and
  `limit` is a whole number from 1 to 20. The input is a strict object, so an argument the tool
  doesn't have, such as `sql`, is refused, not quietly dropped. No field takes free text.
- **Every query is fixed.** Each name runs one query written in `src/sales/questions.ts` with the
  `sql` tag, which refuses any `${...}` value. Nothing from the input can become SQL text: values
  travel only as parameters (the company `$1`, the period `$2` and `$3`, the limit `$4`).
- **The database backs it up.** Even a wrong query can't write, because both the role and the
  transaction are read-only. It can't run long either, because of the 5-second timeout. Lists stop
  at 20 rows, and monthly answers at 24 months.
- **Why it matters.** A model that writes SQL can be steered by text it reads, such as an
  instruction hidden in a product name, into reading another company's rows or running a query that
  never ends. With fixed questions, each query was reviewed once and is tested on every run,
  including against a second company (`test/sales-isolation.test.ts`). Stored names, cities and
  products are JSON-quoted in the text summaries, and the output schemas say they are data, not
  instructions.
- **The schema can't drift.** `describe_schema` reads the database's own catalog (`pg_class`,
  `pg_attribute`, `pg_constraint` and the comments from migration 0005), so it always matches the
  migrations. Only its row counts name tables, as constants.

### How `compare_designs` explains a difference

- **The spreadsheet side** works like a pivot table: it groups the text as written, and it skips the
  rows whose quantity or price cell holds several values (`rows_skipped`).
- **The normalized side** runs the same query as `answer_business_question`.
- **The reasons** come from `staging.resolved_conflicts`, the log the migrations wrote, so every
  difference is explained from the data. A test checks that no difference is left unexplained.
- **Long lists.** Each side reads up to 500 rows, so every row is compared. Each list then shows
  its first 20 rows, and `message` names the lists that were cut (added in the review).
- **Stored values** (names, cities, codes) are JSON-quoted inside the reasons and anomalies, so
  they can't read as the server's own words (also from the review).

On the demo data, `best_customers` shows the update anomaly. Hamza Siddiqui appears twice in the
spreadsheet: Lahore with Rs 29,750.00 and Islamabad with Rs 14,630.00. The normalized answer lists
this customer once, in Islamabad, with Rs 44,380.00, which is the two added up. `unsold_products`
shows the insert anomaly: P-26 and P-27 were never sold, so the spreadsheet has no row for them.
It also shows the delete anomaly: P-25 was sold on one line, row 244, so deleting that row would
erase the product.

## The security review (before the deploy)

Done on 2026-12-05, over the whole step folder, its specs and its prompt records.

| Area | What was checked | Result |
| --- | --- | --- |
| Queries | Every fixed query in `src/sales`: the tables it reads, and whether the company is `$1` | 24 queries. The 21 that read sales tables all filter on `org_id = $1`. The other 3 read only Postgres's catalog, for `describe_schema`. None has a value pasted into its text, because the `sql` tag refuses one. |
| The driver | Who imports `pg` | In the Worker, only `src/sales/db.ts`. The owner scripts (migrate, seed, reader password and their shared connection helper) run on the learner's computer, never in the Worker. |
| Connections | `withReadOnly` | One connection per call, in `BEGIN READ ONLY` with a 5-second timeout, ended in `finally` even when the work fails. |
| The reader role | Migration 0006 and `test/read-only.test.ts` | `SELECT` on `public` and `staging`, nothing on `meta`, and read-only by default. It can't log in until the password script gives it a password. |
| Errors | `test/db-errors.test.ts` | A closed port and an unknown user both give the same short message with a reference, through the tools too. The log line starts with the company and has the same reference, with no password and no unmasked URL. |
| Inputs | `test/contract.test.ts` | Only a question name, two months and `limit`. No property is named after SQL, a company or a user, and every tool has all four annotations. |
| Scripts | `db/seed.ts` and `scripts/reader-password.ts` | The seed checks the company ID before connecting, copies with fixed `INSERT ... SELECT` queries in one transaction, and refuses a company that has orders. The password script makes a random 32-byte password and stores it before committing. The URL goes to Wrangler through standard input, never on a command line or the screen. |
| Secrets | `git check-ignore`, and a scan for connection strings with a password, Neon keys, auth secrets and account IDs | `.dev.vars`, `.env` and `.env.live` are ignored. The scan found three matches, all harmless: a made-up connection string in the masking test, the command in `quickstart.md` that generates `BETTER_AUTH_SECRET`, and the hash Wrangler writes at the top of `worker-configuration.d.ts`. No account ID is in the step. |

What the review found, and what was done:

1. **The reader's password travels in an `ALTER ROLE` statement.** The Postgres docs warn that a
   password sent this way "might also be logged in the client's command history or the server log",
   and they recommend sending its SCRAM hash instead. That was tried: the hash matched the one
   Postgres computes for the same password, but Neon refused it with "Neon only supports being given
   plaintext passwords". So the script still sends the password, and this stays a known limit. The
   statement goes over a verified TLS connection to the learner's own branch, the script never
   prints the password, and running the script again replaces it. After the refused attempt, the old
   reader password no longer worked on `dev`. Running the script again the usual way fixed that, and
   the reader then connected, read-only.
2. **`list_company_members` takes a `cursor`.** The input rule in the tasks (only question names,
   months and `limit`) forgot step 04's tool. The cursor is a page marker the server issued, at most
   200 characters, and it's checked before anything is read. It isn't query text, a company or a
   user, so the contract test names it as the one exception and checks its limit.
3. **`describe_schema` shows the rule `email LIKE '_%@_%'`.** That is the rule's text: it has an `@`
   but no one's address. The answers themselves never carry an email, and the tests check that.

### The pre-deploy checks

Run on 2026-12-05, before any deploy:

- **`npm ci`**: a clean install from the lockfile. npm installed every package, but held back the
  install scripts of `esbuild` and `workerd`, as it now does until a script is approved. The
  typecheck, the tests and the build all ran without them.
- **`npm run typecheck`**: no errors.
- **`npm test`**: 243 tests in 24 files passed, in 178 s. Three of them, in one file, tested the
  password hash that Neon then refused (see the security review). They were removed with it, which
  leaves 240 tests in 23 files.
- **`npx wrangler deploy --dry-run --outdir .wrangler/dry-run`**: `Total Upload: 3980.09 KiB /
  gzip: 706.65 KiB`. Only the uncompressed size counts against Cloudflare's limit, 64 MiB on both
  the Free and Paid plans, so the Worker uses about 6% of it.

## The local check, before the deploy

Done on 2026-12-05, with `npm run dev` and `.dev.vars`: the `dev` branch, through the reader's
connection string (verified TLS, on the `-pooler` host).

- **How.** A script did what the MCP Inspector does. It registered an app (dynamic registration),
  signed up a made-up account (`local.9714a48c@stockroom.test`) through the sign-in pages, consented,
  and exchanged the code for a token with PKCE. The Inspector's own page wasn't used, to save
  memory: this computer has 3.9 GB, and 1.3 GB was free.
- **The token.** The sign-up went straight to consent, because the new account has one company,
  "Local Check's company". The token had the scope `sales offline_access`, lasted 3,600 s, and
  named that company, with `http://localhost:8787/mcp` as its audience.
- **The seed.** The query in `contracts/db-scripts.md`, run with `--local`, found the same company
  ID. `npm run db:seed -- <id>` then copied the demo data into it: 394 spreadsheet rows, 200 orders
  and 400 order lines, with the other tables.

| Call | Result | Time |
| --- | --- | --- |
| `describe_schema` | 8 tables. The company's orders run from 2025-12-01 to 2026-11-30. | 4,620 ms |
| `answer_business_question`, `best_customers`, 2026-11 | Mahnoor Iqbal (Karachi, Rs 14,000.00) first. "The list shows 5 of 14 rows. Raise limit, up to 20, to see more." | 2,661 ms |
| `compare_designs`, `revenue_by_city` | 4 rows skipped by a spreadsheet sum. Lahore and Islamabad differ because Hamza Siddiqui moved. Four other cities differ because of the rows with several products. | 3,802 ms |

- **The times.** Each call opens a new connection to Neon from this computer, over the internet:
  TCP, TLS and sign-in, then the queries. So these times are mostly round trips. The live times
  will come from `wrangler tail` after the deploy.
- **Seen on the way.** Better Auth's authorize step answered the script with
  `{ "redirect": true, "url": ... }` and status 200, not a 302, so the script followed the URL
  itself. The tests, which call the Worker directly, get the 302.

## Deploy and test (README prompt 7)

### The deploy

Done on 2026-12-05, after the learner's yes.

- **The sign-in database.** `npx wrangler d1 migrations apply learn-mcp-step-05-auth --remote`
  applied the two auth migrations.
- **The sign-in secret.** A new 32-byte `BETTER_AUTH_SECRET` went straight from `node` into
  `wrangler secret put`, and was never printed. The Worker didn't exist yet, so Wrangler created it
  to hold the secret.
- **The fresh branch.**
  - `neonctl` wrote the `step-05` branch's owner connection string straight into `.env.live`
    (git-ignored).
  - `npm run db:migrate:live` printed `6 applied, 0 already applied, 0 errors.` (FR-028).
  - `npm run db:reader:live` gave the reader a new password, and stored its connection string as
    the Worker's `DATABASE_URL` secret. Neither was printed.
- **The deploy.** `npm run deploy` uploaded 3,980.09 KiB (706.65 KiB gzip) as version
  `612944e5-7f76-4f8a-b5d6-21b8e3affb2e`. The live checks below ran on it. The end-of-step
  review's fixes went out later as version `a867f23e-a23c-4189-97c4-f150a7782125` (see "The
  redeploy").

### The live checks before signing in

- **No token.** `POST /mcp` without one answers `401 Unauthorized`, with
  `WWW-Authenticate: Bearer resource_metadata="https://learn-mcp-step-05.yaseen-fde.workers.dev/.well-known/oauth-protected-resource/mcp", scope="sales"`.
- **Discovery.** The protected-resource document names
  `https://learn-mcp-step-05.yaseen-fde.workers.dev/api/auth` as the authorization server.
- **The earlier steps still answer (SC-010).** Step 01 lists `greet` and `get_time`, and steps 02
  and 03 list their four notes tools. Step 04 answers `401` without a token.
- **DNS.** As in step 04, this computer's DNS gave `*.workers.dev` addresses that timed out. So
  these checks used Cloudflare's resolver through DNS over HTTPS
  (`curl --doh-url https://cloudflare-dns.com/dns-query`).

### The test account and its data

Done on 2026-12-05, after the learner's yes.

- **The account.** The local-check script, pointed at the live address, signed up a made-up
  account through the live sign-in pages (`live.6ba2a47e@stockroom.test`, "Live Check") and
  consented. Its password stays in a scratchpad file, and was never printed.
- **The company.** A read-only query on the sign-in database (`--remote`) found its one company,
  "Live Check's company".
- **The seed.** `npm run db:seed:live -- <id>` copied the demo data into that company on the
  `step-05` branch: 394 spreadsheet rows, 400 first-normal-form rows, 3 resolved conflicts,
  5 categories, 27 products, 32 customers, 200 orders and 400 order lines.
- **A first call.** The script then listed the four tools and called the three sales tools. All
  three answered.

### claude.ai

- **Connecting.** **Plugins**, **Add**, **Add custom connector**: the `/mcp` address, named
  "Stockroom step 05". claude.ai found OAuth and picked its own client document (CIMD). The test
  account signed in, and the consent page named Claude, from claude.ai, and "Live Check's
  company". **Allow** brought it back to claude.ai.
- **The chat.** Permission mode Auto. Only Stockroom step 05 was on in the test chat: the other
  Stockroom connectors and Claude in Chrome were switched off, then back on afterwards.
- **Checking.** `wrangler tail` showed each tool call arrive. The chat's tool panel showed the
  arguments and results, and the script made the same calls for the rest.

| Prompt | Tool call | Claude's answer, against the tool's result |
| --- | --- | --- |
| 1. "How is our sales data organized? Explain the tables and how they connect." | `describe_schema` | The five tables and the three staging tables with the right row counts, how they link, the two prices, and orders from 1 December 2025 to 30 November 2026. Correct. |
| 2. "Who bought the most last month?" | `answer_business_question`: `best_customers`, `2026-11` to `2026-11` | Mahnoor Iqbal (Karachi, Rs 14,000), the next four, and "fourteen customers" (the tool: 5 of 14 rows). Correct, and November 2026 is the month the quickstart expects. |
| 3. "What were our top 5 products from January to June 2026?" | `answer_business_question`: `top_products`, `2026-01` to `2026-06`, limit 5 | Cooking Oil 5L (Rs 106,000, 40 units) down to Wheat Flour 10kg (Rs 40,600), and 24 products sold. Correct. |
| 4. "How did revenue go month by month?" | `answer_business_question`: `monthly_revenue` | A chart, January 2026 the peak (Rs 198,560 from 26 orders), the year's Rs 1,035,625, and October second (Rs 95,600). Every figure matches. |
| 5. "Why did the old spreadsheet show one customer in two different cities?" | `compare_designs` (its figures are the `revenue_by_city` comparison) | Hamza Siddiqui: Lahore on the first 10 order lines, then Islamabad. Lahore Rs 250,160 against 220,410, and Islamabad Rs 85,425 against 115,175, so Rs 29,750 moved. It named the update anomaly, and the four rows with several products (195, 363, 382 and 387). Correct. |

`claude.png` shows prompts 1 and 2, cropped to the chat.

### Claude Desktop

- **Connecting.** Nothing to do. Claude Desktop shares the claude.ai account's connectors, so
  Stockroom step 05 was already there and signed in.
- **The prompt.** In a new chat: "Use Stockroom step 05: who bought the most last month?" The
  permission mode is Manual, so Desktop asked before each tool, with Anthropic's warning that it
  hasn't reviewed this connector. **Allow once**, both times:
  - first `describe_schema`, to see which months have data, as its description suggests;
  - then `answer_business_question`, with `best_customers` and `2026-11` to `2026-11` shown in
    the permission panel.
- **The answer.** Mahnoor Iqbal (Karachi, Rs 14,000), the same top five, and "14 customers placed
  orders that month". Correct. Both calls came through IAD, in 947 and 946 ms.
- **How.** A small script drove the window, as in step 04. It types only when Claude is the front
  window. Its screenshots showed the account's name, so they were deleted.

### ChatGPT

- **Connecting.** **Plugins**, **Add**, **Add custom MCP server**, with OAuth, then **Create as a
  plugin**.
  - The first sign-in page timed out in the test browser, because of this computer's DNS again.
    The test browser used Cloudflare's secure DNS for the check, and went back to the OS default
    afterwards.
  - The same sign-in link then opened on the consent page (the browser was still signed in as the
    test account). It named ChatGPT, from chatgpt.com, and "Live Check's company", and **Allow**
    finished the connection.
  - ChatGPT's client document is `https://chatgpt.com/oauth/client.json`. It asked for
    `openid email offline_access sales`, and read `userinfo` after connecting.
- **A prompt sent too early.** One prompt went out before the connection had finished. ChatGPT
  called no tool. It described a made-up schema, with `payments` and `employees` tables that don't
  exist, and said at the end that it was only an example. That guessing is what the tools are for.
- **The five prompts**, in a new chat that names the plugin (`@Stockroom step 05`). No
  confirmation was asked, since every tool is read-only. `wrangler tail` showed each call. The
  arguments weren't checked in ChatGPT, but each answer matches the result of the same call.

| Prompt | Tool call | ChatGPT's answer, against the tool's result |
| --- | --- | --- |
| 1 | `describe_schema` | The right counts and dates. But it said "9 tables" (there are 8), and added example rows of its own, such as a customer "Ali" and a product "P001 Green Tea", that aren't in the data. |
| 2 | `answer_business_question` | The same five customers as Claude, and "14 customers". Correct. |
| 3 | `answer_business_question` | The same five products, and "24 products". Correct. |
| 4 | `answer_business_question` | All twelve months with their revenue and orders, Rs 1,035,625, 200 orders and 1,648 units. Correct. |
| 5 | `compare_designs` | Hamza Siddiqui, Lahore on 10 order lines, then Islamabad, which the normalized design kept. Correct. Its table of orders 101, 105 and 120 is an example it made up, and it says so ("Imagine the old spreadsheet"). |

- **What it shows.** ChatGPT kept every figure the tools gave, but wrapped them in details of its
  own. A figure in its answer can be trusted only when it comes from a tool result. Claude's
  answers stayed with the tool results.
- **The screenshot.** The schema answer is about 6,000 px tall. So `chatgpt.png` joins two parts
  of the same chat, with a dashed line and a note where the rest of that answer is left out: the
  start of the schema answer, with the real counts and dates, and the whole answer to prompt 2.
  Cropped to the chat.

### Times and CPU

From `wrangler tail`, during the checks. A Worker runs in the Cloudflare location that receives
the request, and each log line names it.

| Caller | Location | `describe_schema` | `answer_business_question` | `compare_designs` |
| --- | --- | --- | --- | --- |
| claude.ai | IAD (Ashburn, Virginia) | 1,644 ms | 897 to 941 ms | 1,131 ms |
| Claude Desktop | IAD | 947 ms | 946 ms | not asked |
| ChatGPT | SIN (Singapore) | 5,515 ms | 3,633 to 3,862 ms | 5,278 ms |
| The script, from this computer | SIN | 5,387 ms | 3,382 to 3,506 ms | 5,320 ms |

- **Distance sets the time.** Every tool call opens a new connection to Neon (TCP, TLS and
  sign-in) and then runs its queries, and the `step-05` branch is in US East. From IAD each round
  trip is short, so a call took about a second. From SIN every round trip crosses the Pacific, so
  the same call took 3.5 to 5.5 seconds.
- **SC-009, awake: met from Claude, not from ChatGPT.** All 5 claude.ai calls and both Claude
  Desktop calls answered within 3 seconds. None of the 5 ChatGPT calls did, nor any of the
  script's, since both came through Singapore. Step 06 puts Hyperdrive in front of Neon, and these
  times are the baseline to compare with.
- **SC-009, after an idle period: met.** Neon suspends an idle compute (this branch keeps the
  default setting) and starts it again on the next query. Its record shows two such starts:
  - 10:17:16 UTC, after more than 15 idle minutes. It was ChatGPT's first call, `describe_schema`,
    which answered in 5,515 ms.
  - 10:30:08 UTC, after 5.5 idle minutes. The script called `answer_business_question` three times
    in a row (this time through MCT, Muscat). The first call took 4,214 ms, and the next two 3,099
    and 3,082 ms, so waking Neon added about 1.1 seconds.

  Both first calls answered within the 10 seconds.
- **Signing in has the opposite problem.** The sign-in database (D1) runs in Asia-Pacific
  (`running_in_region: APAC`, with no read replicas), since it was created from here. So
  claude.ai's token exchange at IAD took 5,708 ms, and ChatGPT's at SIN took 558 ms. Every MCP
  request also reads the person's role from D1 (`src/auth/mcp-guard.ts`), so even `tools/list`,
  which doesn't touch Neon, took 788 ms from IAD and 87 ms from SIN.
- **CPU above the free plan's 10 ms, but nothing failed.** All 60 requests in the log ended `ok`.
  They used 0 to 164 ms of CPU (median 44 ms), and 58 of them were over 10 ms. The 16 tool calls
  used 31 to 79 ms (median 63 ms). There was no Error 1102, as in step 04.

## End-of-step review

Graded with the Panaversity AI Method on 2026-12-05, in rounds. A failed test or checklist item
would outweigh any grade.

### Round 1: Claude

On the code as deployed, the typecheck was clean, and all 240 tests in 23 files passed (204 s).
Claude then read every file in `src/sales/`, `src/tools/`, `db/` and `scripts/`, and the
migrations.

| Area | Grade | Evidence |
| --- | --- | --- |
| Correctness | 9 / 10 | All tests pass, and the live prompts were answered correctly in claude.ai and Claude Desktop, with ChatGPT's figures right too. But `quickstart.md`'s first setup wrote no `BETTER_AUTH_URL` into `.dev.vars`, so a fresh local setup would have signed in against the deployed address. |
| Security and tenant isolation | 9 / 10 | Every sales query gets the company as `$1` from the verified token, the account can only read, and errors leak nothing. But `compare_designs` put stored names and cities into its sentences without the JSON quoting the other tools use, and no test proved that quoting anywhere. The migration scripts also accepted Neon's pooled host, where the runner's lock doesn't hold. |
| Clarity | 9 / 10 | Each file says why it exists, and this file answers every README prompt with dates and evidence. `describe_schema`'s description named only seven of the eight tables: it left out the conflict log. |

Fixed in round 1:
1. **Stored values in `compare_designs`' sentences.** They are JSON-quoted now
   (`src/sales/compare.ts`), as `answer_business_question` and `describe_schema` already did, so a
   name made to close its quotes and start a new line can't read as the server's own words. A new
   test gives a customer such a name and checks both tools (`test/compare-designs.test.ts`).
   Nothing in step 05 writes a name, so this closes a gap before step 12's imports rather than a
   live hole.
2. **The pooled host.** `scripts/owner-url.ts` now stops when `DATABASE_OWNER_URL` has `-pooler` in
   its host. Neon's pooler runs PgBouncer in transaction mode, which doesn't support the
   session-level advisory lock the migration runner holds (Neon's connection-pooling docs). A
   made-up pooled address was refused and a direct one accepted, and `.env` and `.env.live` both
   use the direct host.
3. **`describe_schema`'s description** names all three staging tables now, in the tool, its
   contract and its contract test.
4. **`quickstart.md`** writes `BETTER_AUTH_URL=http://localhost:8787` with the new secret.

After round 1, the typecheck was clean, and all 241 tests in 23 files passed (285 s).

### Round 2: a second AI, Codex

Done on 2026-12-05 by Codex CLI 0.162.1 (OpenAI), with the model `gpt-6-luna` at high reasoning
effort. It ran read-only, without the user's Codex settings, with its shell, browser and computer
tools turned off, and without Claude's grades. It got the step's files in its prompt: everything
git would commit from this folder, except the lockfile, the generated types and the bootcamp's
README, and with most rows of the generated data migration left out. The bundle was scanned for
secrets first.

| Area | Codex's grade |
| --- | --- |
| Correctness | 8 / 10 |
| Security and tenant isolation | 9 / 10 |
| Clarity | 9 / 10 |

- **Its finding 1 (medium): `compare_designs` could cut a list without saying so.** The questions
  that aren't rankings had a fixed `LIMIT 20` (or 24) in their SQL, so `compare_designs` couldn't
  read past it, and nothing told the caller. For a month with few sales, `unsold_products` stopped
  at P-20, so the comparison missed the never-sold products P-26 and P-27 and their insert anomaly.
  - **Fixed.** Every question now gets its row limit as `$4`: the person's limit for a ranking,
    and the question's own cap (20, or 24 for the monthly ones) for the others, so
    `answer_business_question` answers exactly as before. `compare_designs` asks for up to 500 rows
    a side, so it compares every row, shows the first 20 of each list, and says in a new `message`
    which lists were cut and how to see the rest.
  - **Tested.** `unsold_products` for January 2025, before the first order, now lists both
    never-sold products as insert anomalies, and says it shows 20 of the 27 products. The test
    fails on the old code, which found only P-01 to P-20.
- **Its finding 2 (low): `rows_skipped` stopped counting at 500.** It counted the skipped rows it
  had read, which a `LIMIT 500` caps.
  - **Fixed.** The query now counts them all with `count(*) OVER ()`, as the questions'
    `total_rows` does. The first-normal-form anomaly also lists at most 20 row numbers, then
    "and N more", so a large import can't flood the answer.
- **It couldn't check** the omitted data rows, the deployed server or the live claims in this file,
  because it ran nothing. Claude's test runs and the live checks above cover those.

After round 2, the typecheck was clean, all 243 tests in 23 files passed (192 s), and the dry-run
build was 3,982.16 KiB (707.13 KiB gzip).

### The grades after both rounds

| Area | Grade | Evidence |
| --- | --- | --- |
| Correctness | 9.5 / 10 | The typecheck is clean, and all 243 tests pass, including the hand-worked answers to the ten questions and the totals to the paisa. Both of Codex's findings were fixed, with tests. The live answers in claude.ai, Claude Desktop and ChatGPT were correct. |
| Security and tenant isolation | 9.5 / 10 for this step | The company comes only from the verified token and reaches every query as `$1`. The Worker's account and every transaction can only read, errors leak no connection detail, and stored values stay inside JSON quotes, with tests for each. Row-level security, the database's own check, comes in step 06. |
| Clarity | 9.5 / 10 | Every file says why it exists, the tool descriptions name every table and question, and this file answers each README prompt with dates and evidence. |

### The redeploy

The fixes change what `compare_designs` returns and `describe_schema`'s description, so they
needed a new deploy. After the learner's yes, on 2026-12-05, `npm run deploy` uploaded
3,982.16 KiB (707.13 KiB gzip) as version `a867f23e-a23c-4189-97c4-f150a7782125`. Then, live:
- `POST /mcp` without a token still answered 401, with the same sign-in pointer.
- The test account "Live Check" refreshed its token and listed the same four tools.
  `describe_schema`'s description now names the conflict log.
- `compare_designs` with `best_customers` said its lists show 20 of 33 spreadsheet rows and 20 of
  32 normalized rows, and quoted `customer "Hamza Siddiqui"` and `"Lahore" on 10 order lines,
  then "Islamabad"`.
- `compare_designs` with `unsold_products` for January 2025 listed both never-sold products as
  insert anomalies, P-26 ("Honey 500g") and P-27 ("Hand Sanitizer 500ml"), and said it shows 20
  of 27 products.
- `answer_business_question` answered November 2026 as before: Mahnoor Iqbal, Karachi,
  Rs 14,000.00.

### The README's submission checklist

| Item | Status |
| --- | --- |
| The fork is synced with the bootcamp repo | Done before this step (the merge of the bootcamp's latest main, commit `6ac3271`). The learner checks again in GitHub Desktop at hand-off. |
| All code is in `step-05-relational-databases/` and pushed | The code: done. Only the spec records and prompt records live outside it, in `specs/` and `history/`. Pushing is the learner's, at hand-off. |
| No secrets are committed | Done. The scan on 2026-12-05 covered the 102 files git would add for this step, its specs and its prompt records: no connection string with a password, no Neon password or API key, no auth secret, no token and no account ID. Its 3 matches were harmless: two made-up connection strings in the masking test, and Wrangler's hash of the generated types. `.dev.vars`, `.env` and `.env.live` are git-ignored, and `.dev.vars.example` and `.env.example` hold placeholders. |
| Deployed to the learner's own Cloudflare account, and `/mcp` works | Done (see "Deploy and test"), and deployed again with the review's fixes (see "The redeploy"). |
| The migrations run cleanly on a fresh Neon branch | Done: `6 applied, 0 already applied, 0 errors.` on the new `step-05` branch. |
| NOTES.md has the 1NF, 2NF and 3NF walkthrough and the ER diagram | Done (README prompt 5), with the diagram in Mermaid. |
| It works in claude.ai or Claude Desktop | Done, in both. |
| It works in ChatGPT | Done. |
| `claude.png` and `chatgpt.png`, cropped | Done: each shows the schema explained and a business question answered, with nothing private. |
| NOTES.md starts with the live `/mcp` URL | Done. |
| The Reflection | Done: the learner chose each of the three lines, and Claude wrote them out. |
| Tagged `step-05-done` and pushed | The learner's, in GitHub Desktop, at hand-off. |
| Submitted through the form | Later: once, after the last step, before 13 Dec. |

## Known limits

- **No row-level security yet.** Each company sees only its own sales because every one of the 21
  queries on the sales tables filters on `org_id = $1`, checked by the security review and by
  `sales-isolation.test.ts`. A future query that forgot the filter would read every company's rows.
  Step 06 adds row-level security, so the database itself enforces the company.
- **Slower than 3 seconds from Singapore (SC-009).** Calls through SIN, from ChatGPT and from this
  computer, took 3.4 to 5.5 seconds, because each one opens a new connection to Neon in US East.
  Calls from Claude, through IAD, took about a second. Step 06's Hyperdrive is the planned fix, and
  the table in "Times and CPU" is the baseline.
- **Neon wakes up.** The branch keeps Neon's default setting, so its compute suspends when idle and
  starts again on the next query. The first call after a quiet spell took about 1.1 seconds
  longer, still within the 10-second target.
- **The sign-in database is in Asia-Pacific.** D1 placed `learn-mcp-step-05-auth` in APAC, near
  where it was created, and every MCP request reads the person's role from it. From IAD, where
  Claude's requests run, that added about 0.7 seconds to each request, and the token exchange took
  5.7 seconds. The location is a hint given when a database is created (`wrangler d1 create
  --location`). So step 06's new sign-in database could use `enam`, near Neon and Claude, at the
  cost of slower role checks for requests that run in Asia.
- **CPU above the free plan's 10 ms.** Every tool call used more (31 to 79 ms in the live checks),
  and all still ended `ok`, as in step 04. Heavy use would need the Workers Paid plan.
- **The reader password.**
  - It doesn't expire. To change it, run `npm run db:reader:live` again. The script sets a new
    password inside a transaction, stores the new connection string as the Worker's secret, and
    only then commits. A call made during the switch can fail with the "try again" message.
  - Neon accepts only the password itself, not its hash, so it travels inside an `ALTER ROLE`
    statement, over verified TLS, to the learner's own branch (see "The security review").
- **The branch limit.** Neon's Free plan allows 10 branches per project, and this project already
  has three (`main`, `step-05` and `dev`). Each later step adds one, so the learner deletes a step's
  branch in the Neon Console once that step is graded (`docs/costs-and-cleanup.md`).
- **Made-up sample data.** `scripts/generate-sample-data.ts` wrote the spreadsheet once, from
  seeded random numbers. The names are made up, the emails use `example.com`, and the anomalies
  were planted on purpose. A new company starts empty until the learner copies the demo data into
  it with `db:seed`. Nothing loads a company's own spreadsheet yet: bulk imports come in step 12.
- **ChatGPT adds made-up details.** Its figures matched the tools, but it added example rows that
  aren't in the data ("Ali", "P001 Green Tea"), and once counted "9 tables". Before its connector
  was attached, it answered the schema question with no tool call at all, and made up a schema.
  The tools return only real rows, so the extra details come from the client.
- **Step 04's sign-in limits still apply**: unverified email addresses, 100,000 PBKDF2 iterations,
  no invitations, and open dynamic registration for the MCP Inspector (see step 04's NOTES).

## Credits

- **Neon**: Claude (Claude Code, Opus 5.5) created the project `learn-mcp` and its branches
  `step-05` and `dev` on 2026-12-05, with Neon's command-line tool. The learner approved them first
  and authorized the tool in their browser. Only the learner deletes branches, in the Neon Console.
- **Cloudflare**: Claude created the D1 database, set the two secrets and deployed the Worker, each
  after the learner's yes.
- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan
  and tasks in `specs/step-05-relational-databases/`, which the learner approved. The learner
  reviews the diff and commits it.
- **The second review**: Codex CLI (OpenAI), read-only, on 2026-12-05 (see "End-of-step review").
- **The sample data**: generated by `scripts/generate-sample-data.ts`. Every name in it is made up.

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

- What I learned: Normalization means keeping each fact in one place. The old spreadsheet copied a
  customer's city and a product's name onto every row, so one customer, Hamza Siddiqui, showed up
  in two cities. After 1NF, 2NF and 3NF, each customer and product is stored once, and
  `compare_designs` shows exactly which numbers the spreadsheet got wrong.
- What was hard and how I got past it: I wanted to send the database reader's password as a hash,
  as the Postgres docs recommend, but Neon refused it ("Neon only supports being given plaintext
  passwords"). I checked how Neon behaves, kept sending the password itself over a verified TLS
  connection to my own branch, never printed it, and wrote it down as a known limit.
- What I will learn next on my own: Row-level security, so that the database itself keeps each
  company's rows apart, instead of trusting every query to remember its `org_id` filter. The
  bootcamp covers it in step 06.
