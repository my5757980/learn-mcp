# Feature Specification: Step 05 Relational Databases, a Sales Database in Third Normal Form

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-05
**Status**: Draft
**Input**: User description: "Step 05 of the learn-mcp bootcamp: step-05-relational-databases (the server connects to Neon serverless Postgres; relational design, SQL and 1NF to 3NF, with read-only schema tools), as described in learn-mcp/step-05-relational-databases/README.md, building on step 04's live server (Better Auth sign-in on D1, companies and roles, per-person notes in Workers KV) for the client Stockroom."
**Source**: `step-05-relational-databases/README.md`, as synced with the bootcamp on 2026-12-05. It covers Stockroom's ask, What you will learn, What you will build, the prompts, Testing targets and the Submission checklist. The README's Practice questions are the learner's own (see Out of Scope).

## User Scenarios & Testing *(mandatory)*

Notes aren't enough. Stockroom's customers want to ask about their sales ("who bought the most
last month?"). Their history arrives as a messy spreadsheet:
- one row per order line
- the customer's name, email and city repeated on every row
- the product's code, name, category and price repeated on every row
- sometimes several products in one cell

In this step the server gets a real business database. The spreadsheet is loaded as it arrived,
then taken through the three normal forms (first, second and third) to five tables:
- customers
- categories
- products
- orders
- order lines (`order_items`)

Every row belongs to one company, the tenant from step 04. The company is part of every key, so
no row can point at another company's row.

Three new read-only tools let Claude and ChatGPT do three things:
- describe the design
- answer ten named business questions for the signed-in person's company
- compare the old flat design with the new one

Sign-in stays exactly as in step 04. The notes storage goes away, and with it the notes tools, the
note resources and the `summarize_notes` prompt, which all read it. Sales data replaces them.

### User Story 1 - The sales history becomes a well-designed database (Priority: P1)

The learner is Stockroom's FDE. They load a year of a customer's messy sales spreadsheet as it
arrived, and show with queries what goes wrong in it. Then they design the database through the
three normal forms, one at a time.
- Each change is a numbered migration. It runs once, in order, on any fresh database, and every
  database ends up the same.
- The database itself enforces the rules that keep the data right: required values, allowed
  values, no duplicates, and no line pointing at another company's row.
- Each order line keeps the price paid, on purpose, so an old order doesn't change when the
  catalog price does.

**Why this priority**: The tools answer from this design. It is the core of Stockroom's ask
("design a proper sales database"), and it covers two checklist items: the migrations run cleanly
on a fresh branch, and NOTES.md has the walkthrough and the ER diagram.

**Independent Test**:
1. Run the migrations on an empty database. They finish without errors and create the staging
   table and the five tables. Running them again applies nothing.
2. Split the spreadsheet's cells that hold several products, then count order lines, units and
   revenue. Count the same in the normalized tables. All three totals match.
3. Run the three anomaly queries recorded in NOTES.md on the staging table. Each shows its
   anomaly.
4. Try to insert bad rows. The database refuses every one:
   - a quantity of zero
   - an order for a customer that doesn't exist
   - a second customer with the same email in the same company
   - an order line that points at another company's product

**Acceptance Scenarios**:

1. **Given** an empty database, **When** the migrations run, **Then** they apply in number order,
   each exactly once, and a record says which ran and when.
2. **Given** a database where some migrations already ran, **When** the runner runs again,
   **Then** only the new ones run, in order.
3. **Given** a migration that fails part-way, **When** the runner stops, **Then**:
   - that migration leaves no change
   - it isn't recorded as run
   - the runner names the file that failed and says why
4. **Given** a migration that already ran was edited afterwards, **When** the runner runs, **Then**
   it names the changed file and runs nothing.
5. **Given** the staging table, **When** the learner runs the three anomaly queries, **Then** each
   shows its problem:
   - **update anomaly:** one customer has two cities
   - **insert anomaly:** a new product can't be recorded without inventing an order
   - **delete anomaly:** deleting one order erases the only record of a product
6. **Given** the normalized tables, **When** the same facts are queried, **Then** each fact is
   stored once:
   - one city per customer
   - one name and one category per product
   - one name per category
7. **Given** a product's catalog price changes, **When** past orders are totalled, **Then** their
   totals don't change, because each line keeps the price paid at the time of sale.
8. **Given** the sample data, **When** it is loaded, **Then** it belongs to a demo company. A seed
   command copies it into a company the learner names, their own, so their signed-in account
   sees it.

---

### User Story 2 - Ask business questions about your own company's sales (Priority: P2)

A sales manager at a Stockroom customer signs in from claude.ai, as in step 04, and asks:
- "Who bought the most last month?"
- "What were our top products?"
- "How did revenue go month by month?"

Claude picks the right named question. The server answers it from the signed-in person's
company's data only. Each answer comes from a fixed question that the server owns, never from a
query the model wrote.

**Why this priority**: This is the value Stockroom's customers asked for.

**Independent Test**:
1. Load sales for two companies, A and B, with different numbers.
2. Sign in as a person in company A and ask each of the ten named questions. Each answer matches
   the answer worked out by hand for company A.
3. Sign in as a person in company B. No answer holds any of company A's customers, products,
   orders or totals.

**Acceptance Scenarios**:

1. **Given** a signed-in person, **When** they ask one of the ten named questions, **Then** the
   answer:
   - covers only their company's sales
   - says which period it covers
   - matches the numbers worked out by hand from the same data
2. **Given** a question with a period and a number of results, **When** the values are allowed,
   **Then** the answer uses them. **When** they aren't (a malformed month, an end before the
   start, or a count outside the allowed range), **Then** the call is refused with a message that
   says what is allowed.
3. **Given** a question name that isn't one of the ten, **When** the call is made, **Then** it is
   refused before any query runs.
4. **Given** a company with no sales yet (a new account before the seed), **When** any question is
   asked, **Then** the answer says the company has no sales yet. It isn't an error, and it holds
   no other company's data.
5. **Given** a person removed from their company in the sign-in database, **When** they call any
   tool, **Then** the next call is refused, as in step 04.

---

### User Story 3 - The model explains the design and why normalization matters (Priority: P3)

A Stockroom customer asks Claude "How is our sales data organized?" and "Why did the old
spreadsheet show one customer in two different cities?".
- With `describe_schema`, Claude explains the tables, the columns, the keys and how the tables
  relate.
- With `compare_designs`, Claude runs the same question on the old flat table and on the new
  tables. It shows where they disagree, and which anomaly causes each difference.

**Why this priority**: It lets the client see the design and trust it, and the screenshots must
show the model explaining the schema.

**Independent Test**:
1. Call `describe_schema`. Every table, column, primary key and foreign key in the database
   appears, with the number of rows the caller's company has in each table.
2. On the demo data, call `compare_designs` for best customers and for revenue by city. Each
   planted anomaly that affects the answer is listed, with the rows involved.

**Acceptance Scenarios**:

1. **Given** the database, **When** `describe_schema` runs, **Then** it lists, exactly as they are
   in the database:
   - each table, with a one-line purpose
   - its columns: name, type, and whether a value is required
   - its primary key
   - its foreign keys, and what each points to
   - its unique and check rules

   It adds the caller's company's row count for each table, and the dates of its first and last
   order.
2. **Given** one of the supported questions, **When** `compare_designs` runs, **Then** it returns,
   for the caller's company:
   - the answer from the flat table
   - the answer from the normalized tables
   - the differences between the two
   - the anomaly behind each difference, in plain words
3. **Given** a question the flat design can't answer at all (products never sold), **When** it is
   compared, **Then** the tool says why: the flat design can't record a product without a sale.
4. **Given** the demo data, **When** `compare_designs` runs, **Then** it reports every planted
   anomaly that affects that question:
   - the customer with two cities
   - the product with two names
   - the product under two categories
   - the cells that hold several products

---

### User Story 4 - The same in ChatGPT, on the live server (Priority: P4)

The step is deployed as its own server, beside steps 01 to 04. From the live address, a person
adds it in claude.ai and in ChatGPT and signs in as in step 04. In each, the model explains the
schema and answers business questions.

**Why this priority**: The rubric gives ChatGPT the same weight as Claude, and the step must be
live.

**Independent Test**: On the deployed server, seed the demo data into a test account's company.
Then, in claude.ai and in ChatGPT, ask the model to:
- explain the schema
- answer three business questions
- explain why the old spreadsheet gave a customer two different cities

Each answer is right and comes from the tools. `claude.png` and `chatgpt.png` show the schema
explained and a business question answered.

**Acceptance Scenarios**:

1. **Given** the deployed step, **When** a request without a token reaches `/mcp`, **Then** it
   gets step 04's unauthorized answer, which points to the sign-in information.
2. **Given** a signed-in person in claude.ai, Claude Desktop or ChatGPT, **When** they ask about
   the schema or ask a business question, **Then** the model calls the tools and answers from
   them.
3. **Given** step 05 is deployed, **When** steps 01 to 04 are called at their live addresses,
   **Then** they still answer, unchanged.

---

### User Story 5 - A reviewer can trust the data access (Priority: P5)

A security reviewer checks four things:
- the model can't run a query of its own
- no company sees another company's data
- the database connection details never leak
- the deployed server can't change any data

**Why this priority**: Security and tenant isolation carry 2 of the 10 points, and a
cross-company leak fails a step outright.

**Independent Test**: Automated tests prove that:
- every tool's database work is a query written in the code, with the inputs passed separately
- every answer is scoped to the caller's company
- the server's database account is refused when it tries to change anything
- a database failure reaches the model as a short, safe message with no connection details

A search of the repository finds no connection string.

**Acceptance Scenarios**:

1. **Given** any tool input, **When** the tool runs, **Then** the database receives only a query
   written in the code. The input is passed as values and never joined into the query text.
2. **Given** the server's database account, **When** anything tries to add, change or delete rows,
   or to change the design, with it, **Then** the database refuses.
3. **Given** the database can't be reached, takes longer than the time limit, or drops the
   connection, **When** a tool runs, **Then**:
   - the person gets a short error they can recover from by trying again
   - the problem is logged with a request reference
   - nothing in the answer reveals connection details
4. **Given** the repository, the screenshots, NOTES.md and the logs, **When** they are searched,
   **Then** no connection string, password or other secret appears in any of them.

---

### Edge Cases

- **No sales yet.** A new account's company has no rows before the seed. Each question says the
  company has no sales yet. `describe_schema` still works and shows zero rows.
- **A period with no sales** gives an empty answer that says so. A month outside the company's data
  is allowed. Its answer is empty and gives the company's first and last order dates, so the model
  can ask again.
- **Bad inputs are refused, saying what is allowed:**
  - a malformed month
  - an end month before the start month
  - a count outside 1 to 20
  - a question name that isn't one of the ten
- **Text that looks like a query, in any input,** is refused by the input check. Even an allowed
  value never becomes query text, because values are passed separately.
- **"Last month"** is the model's choice of month. Every answer states the period it used, so a
  wrong guess is visible.
- **A sleeping database** (one that stops when idle) makes the first call slower. The call still
  succeeds within the time limit.
- **An unreachable database or a wrong connection secret** gives a short error that can be retried.
  It is logged with a request reference, and other requests keep working.
- **A connection that drops mid-question** is logged, the call gets an error, and the next call
  works.
- **Two calls at once** each get their own connection and answer independently.
- **The flat data disagrees with itself** (a customer with two cities, a product with two names or
  two categories). The migration resolves it by one stated rule, and NOTES.md lists each value it
  replaced.
- **A product sold at two prices** (a real price change during the year) is not an error. Both stay
  as prices paid, and the catalog keeps the newest price.
- **A cell with several products** becomes separate order lines in first normal form. Quantities
  and prices split in the same order. If a cell's lists don't line up, the migration stops and
  names the row instead of guessing.
- **Seeding the same company twice** adds nothing the second time, and says so. A company ID in the
  wrong form is refused.
- **A migration that fails part-way** leaves no change and isn't recorded. After the file is fixed,
  the next run applies it.
- **An edited migration that already ran** stops the runner, which names the file.
- **A removed or demoted person** is refused on their next call, as in step 04, because membership
  is re-checked on every request.

## Requirements *(mandatory)*

### Functional Requirements

**The copied server**

- **FR-001**: The step MUST start from a copy of step 04, set up as AGENTS.md's "Copying a step"
  says:
  - its own server name, `learn-mcp-step-05`
  - its own sign-in database, with step 04's sign-in migrations applied
  - fresh local settings, with a newly generated sign-in secret
  - the sign-in address changed to step 05's
  - today's compatibility date

  Step 04's code and live server MUST stay unchanged.
- **FR-002**: Sign-in MUST work exactly as in step 04: the unauthorized answer, the consent page,
  the company chosen when connecting, the roles, and the admin-only `list_company_members` tool.
  Step 04's sign-in and role tests MUST still pass, changed only for the step number and the
  removed notes.
- **FR-003**: The notes storage, the notes tools, the note resources and `summarize_notes` MUST be
  removed. No tool, resource or prompt may still read the notes storage.

**The database and its design**

- **FR-004**: Business data MUST live in a Neon Postgres project:
  - a branch named `step-05` for this step, made from the project's main branch, because this is
    the first step on Neon
  - a dev branch made from `step-05`, for trying designs and migrations

  The deployed server MUST read only the `step-05` branch.
- **FR-005**: Every design change MUST be a numbered migration file, committed in the step under
  `db/migrations/`. A command run from the step folder MUST:
  - apply the files in number order, each only once
  - record which files ran, and when
  - run each file as all-or-nothing, and stop at the first failure
  - stop, naming the file, if a file that already ran was changed
- **FR-006**: The first migration MUST create `staging.flat_sales` and load the demo company's
  sample year into it. It has one row per order line, and repeats on every row:
  - the customer's name, email and city
  - the product's code, name, category and price

  It includes the planted problems listed in Assumptions.
- **FR-007**: The next migrations MUST take the data through first, second and third normal form,
  at least one migration per form. They end with `customers`, `categories`, `products`, `orders`
  and `order_items`. For each form, NOTES.md MUST state:
  - the rule
  - the exact columns that break it
  - the migration that fixes it
- **FR-008**: Every row in the staging table and the five tables MUST carry its company
  (`org_id`). Every primary key MUST include the company, for example `(org_id, order_id)`. Every
  foreign key MUST include the company too, so no row can point at another company's row.
- **FR-009**: The database MUST enforce three kinds of rule:
  - **required values (NOT NULL)** wherever a fact must exist
  - **allowed values (CHECK)**, such as a quantity above zero and no negative price
  - **no duplicates (UNIQUE)**, such as one customer per email and one category per name, within a
    company
- **FR-010**: Each order line MUST keep the unit price paid (`unit_price`), a deliberate copy of
  the catalog price at the time of sale. NOTES.md MUST explain why this breaks third normal form on
  purpose.
- **FR-011**: Where the flat data disagrees with itself, the migration MUST resolve it by one
  stated rule: the most recent order wins. This covers a customer with two cities, and a product
  with two names or two categories. NOTES.md MUST record the rule and every value it replaced.
- **FR-012**: The normalized catalog MUST hold at least two products that were never sold, to show
  what the flat design can't record.
- **FR-013**: A seed command, run by the learner, MUST copy the demo company's flat and normalized
  data into a company the learner names (their own), so their signed-in account sees it.
  - Running it again for the same company MUST add nothing, and say so.
  - It MUST refuse a company ID in the wrong form.
  - NOTES.md MUST say how the learner finds their own company's ID.
- **FR-014**: The deployed server MUST connect with a database account that can only read. It is
  refused if it tries to change any row or the design. The migrations and the seed run from the
  learner's computer, with the owner account. The owner's connection string is kept in a git-ignored
  file.

**The tools**

- **FR-015**: `describe_schema` MUST take no input. It returns, exactly as they are in the
  database, every table in the staging and business schemas:
  - a one-line purpose
  - the columns: name, type, and whether a value is required
  - the primary key, the foreign keys and what each points to
  - the unique and check rules

  It also returns the caller's company's row count for each table, and the dates of its first and
  last order.
- **FR-016**: `answer_business_question` MUST take a `question`, one of the ten names listed in
  Assumptions. It also takes an optional period, `from_month` and `to_month` (each a `YYYY-MM`
  month, both included). Ranked questions also take an optional count, `limit` (1 to 20, default
  5).
  - With no period, it covers all of the company's data.
  - Each name runs one fixed query, scoped to the caller's company, with the inputs passed as
    values.
  - The answer states the period it covered.
- **FR-017**: `compare_designs` MUST take a `question`, one of the six supported names listed in
  Assumptions, and the same optional period. For the caller's company, it returns:
  - the answer from `staging.flat_sales`
  - the answer from the normalized tables
  - the differences between the two
  - the anomaly behind each difference, in plain words

  For `unsold_products`, it explains that the flat design can't record a product without a sale.
- **FR-018**: The three tools MUST be marked read-only (`readOnlyHint`). They are not destructive,
  repeating a call is safe, and they reach nothing outside the server.
  - Each description MUST tell the model when to use the tool.
  - Each tool MUST return a short text summary together with a structured result.
- **FR-019**: No tool may accept query text, a company ID or a user ID. The company MUST always
  come from the verified token, as in step 04.
- **FR-020**: Answers MUST stay small enough for a model to read: at most 20 rows in a ranked or
  listed answer, and at most one row per month for monthly answers.
- **FR-021**: Money MUST be exact. Amounts are stored and added without rounding drift, and shown
  with two decimal places, in the company's currency.
- **FR-022**: Every member of the company MAY use the three sales tools. `list_company_members`
  stays admin-only.
- **FR-023**: No answer may contain a customer's email address. Customers are named by name and
  city.

**Reliability and security**

- **FR-024**: Each request MUST open its own database connection and close it when the request is
  done. Nothing is kept in memory between requests.
- **FR-025**: When a connection fails or drops, the error MUST be logged with a request reference
  and returned as a short tool error that can be retried. It must never crash the request, and no
  error shown to a person or a model may contain connection details.
- **FR-026**: The connection string is a secret:
  - It MUST be stored as a Wrangler secret for the deployed server, and in `.dev.vars` for local
    runs.
  - It MUST never appear in code, git, chat, the specs, NOTES.md, screenshots or logs.
  - `.dev.vars.example` MUST list the setting names, with placeholder values only.
- **FR-027**: Automated tests MUST run against a real database that the test run creates and
  owns, built by the same migrations. They never use a mock, and never touch the dev branch or
  `step-05`. They MUST cover:
  - the migration runner
  - the rules the database enforces
  - the price kept on each order line
  - all ten questions, on known data
  - `compare_designs` and `describe_schema`
  - the read-only account
  - the separation between companies
  - the error path

**Deployment and records**

- **FR-028**: The step MUST deploy as `learn-mcp-step-05`, with the migrations applied to a fresh
  `step-05` branch, the connection secret set, and the demo data seeded into a test account's
  company. Steps 01 to 04 MUST keep working at their live addresses.
- **FR-029**: From the live server, the model MUST explain the schema and answer business
  questions in claude.ai and in ChatGPT.
  - Claude Desktop MUST be checked, and the result recorded.
  - `claude.png` and `chatgpt.png` MUST show the model explaining the schema and answering a
    business question, with nothing private in them.
- **FR-030**: NOTES.md MUST cover each README prompt:
  - what was copied, renamed and created, and what the learner did by hand (prompt 1)
  - the plan: why this database driver (step 6 puts Hyperdrive in front of it), the migration
    runner, the branches and the test database (prompt 2)
  - the connection and the secrets, how to run the migrations, and tables, rows, primary keys and
    foreign keys explained with this step's own tables (prompt 3)
  - the flat table, and the update, insert and delete anomalies, with their queries and results
    (prompt 4)
  - the 1NF, 2NF and 3NF walkthrough (FR-007), the price kept on purpose, the company in every
    key, the database rules, the seed, and an ER diagram in Mermaid that renders on GitHub
    (prompt 5)
  - the three tools, the ten questions, and why the model never writes SQL (prompt 6)
  - the deploy, the fresh branch, and the prompts tried in Claude and ChatGPT, with their results
    (prompt 7)
  - the known limits, and the end-of-step review
- **FR-031**: NOTES.md MUST start with the step's live `/mcp` address, and end with the learner's
  three-line Reflection.

### Key Entities

- **Company (tenant)**: comes from step 04's sign-in database. It owns every business row, which
  carries its ID (`org_id`). A demo company holds the sample data.
- **Flat sales row** (`staging.flat_sales`): one row of the spreadsheet as it arrived. Customer and
  product facts repeat on every row, and some cells hold several products.
- **Customer**: a company's customer, with a name, an email and a city. An email belongs to one
  customer per company.
- **Category**: a group of products, with a name that is unique within the company.
- **Product**: a code, a name, a category and the current catalog price.
- **Order**: one customer's purchase on one date.
- **Order line** (`order_items`): one product in one order, with a quantity and the unit price
  paid.
- **Migration record**: which migration file ran, when, and a fingerprint of its content.
- **Named business question**: one of ten fixed questions, each with its allowed inputs.

## Success Criteria *(mandatory)*

**Done when**:
- From the live `/mcp` address, a request without a token gets the unauthorized answer.
- In claude.ai and in ChatGPT, a signed-in test account gets the schema explained, and business
  questions answered from its own company's data.
- Automated tests prove the design, the ten answers, the read-only account, and that no company
  sees another company's sales.
- The migrations run cleanly on a fresh branch, and steps 01 to 04 still answer.
- No secret is committed.
- NOTES.md starts with the URL, has the walkthrough and the ER diagram, and ends with the
  Reflection.

### Measurable Outcomes

- **SC-001**: The migration runner and the seed command behave correctly in automated tests, 6
  of 6:
  - on an empty database, the migrations finish with no errors
  - a second run applies no files
  - a migration made to fail leaves no change and isn't recorded
  - an edited file that already ran stops the run
  - seeding the same company twice leaves the same row counts as seeding it once
  - a company ID in the wrong form is refused by the seed
- **SC-002**: Normalization keeps every sale. Once the shared cells are split, the order-line
  count, the units and the revenue in the normalized tables equal the spreadsheet's: 3 of 3 equal,
  exact to the paisa.
- **SC-003**: In automated tests, the database refuses every bad row (100%), at least these six:
  - a missing required value
  - a quantity of zero or less
  - a negative price
  - a second customer with the same email in the same company
  - an order line for a product that doesn't exist
  - an order line that points at another company's product

  The same email in two different companies is accepted.
- **SC-004**: After a catalog price change, no past order's total changes (0 changed).
- **SC-005**: In automated tests with two companies' data:
  - each of the ten questions matches its worked-out answer for the caller's company (10 of 10)
  - no answer contains a row or a total from the other company (0)
  - `describe_schema` and `compare_designs` show none of the other company's rows or counts (0)
- **SC-006**: On the demo data, `compare_designs` reports every planted anomaly that affects each
  supported question (100%). `describe_schema` lists every table, column, primary key and foreign
  key in the database (100%).
- **SC-007**: In automated tests:
  - every attempt to change data or the design through the server's database account is refused
    (100%)
  - every unknown, malformed or out-of-range input is refused before any query runs (100%)
  - no tool has an input that accepts query text, a company or a user (0 found)
  - no tool answer contains a customer's email address (0 found)
- **SC-008**: With the database unreachable, every tool call returns a short error that can be
  retried (100%). None contains connection details (0), and the server keeps answering other
  requests.
- **SC-009**: In claude.ai and in ChatGPT, on the deployed server, the model explains the schema,
  answers three business questions correctly from the tools, and explains the customer with two
  cities. `claude.png` and `chatgpt.png` show it.
  - Once the database is awake, 95% of tool calls answer within 3 seconds.
  - The first call after an idle period answers within 10 seconds.
- **SC-010**: After step 05 is deployed, steps 01, 02, 03 and 04 still answer at their live
  addresses (4 of 4).
- **SC-011**: Step 04's sign-in, consent and role tests still pass, changed only for the step
  number and the removed notes.
- **SC-012**: When the step is tagged:
  - the repository holds no secret and no connection string, only an example file of setting
    names
  - NOTES.md starts with the URL, answers each README prompt in FR-030, shows an ER diagram that
    renders, and ends with the Reflection
  - `claude.png` and `chatgpt.png` are committed in the step folder

## Assumptions

- This feature is bootcamp Step 05, and its README is the source of scope (constitution,
  Principle II).
- **The sample data** is made up and loaded by the first migration, for a demo company. The
  defaults:
  - 12 months of sales, 1 December 2025 to 30 November 2026, so "last month" is November 2026
    during the hackathon
  - at least 30 customers, 25 products in 5 categories, 200 orders and 400 order lines (counted
    after splitting)
  - Pakistani cities, and amounts in Pakistani rupees (PKR)
  - made-up names, with email addresses only on reserved example domains, so no real person's data
    is used
  - a product code and a category code on every row, as real stock lists have. A product can then
    be told apart from the way its name is spelled, and a category's name is a fact about the
    category, which third normal form moves to its own table. The README lists the name, the
    category and the price, and the codes are added to them (added by `/sp.plan`, research R7).

  The planted problems:
  - at least one customer whose city differs between orders
  - at least one product whose name is spelled two ways
  - at least one product listed under two categories
  - at least three rows with several products in one cell
  - at least one product that appears in only one row
  - at least one real price change during the year, which is kept as the price paid and is not an
    error
- **The ten named questions** (the README names the first two and "best customers and so on"):
  1. `monthly_revenue`: revenue, orders and units per month
  2. `top_products`: products ranked by revenue, with units
  3. `best_customers`: customers ranked by money spent, with order counts. This answers "who
     bought the most last month?"
  4. `revenue_by_category`: revenue, and each category's share of the total
  5. `revenue_by_city`: revenue and number of customers per city
  6. `average_order_value`: the average order total per month, and overall
  7. `repeat_customers`: customers with two or more orders, with their order counts
  8. `largest_orders`: the biggest orders, with date, customer and total
  9. `unsold_products`: catalog products with no sales in the period
  10. `price_paid_vs_catalog`: for each product sold, the lowest and highest price paid, against
      today's catalog price. It shows the price kept on purpose.

  The learner can rename or swap them before `/sp.plan`.
- **`compare_designs` supports six of the ten:** `monthly_revenue`, `top_products`,
  `best_customers`, `revenue_by_category`, `revenue_by_city`, and `unsold_products`. In the first
  five, the flat and normalized answers can differ. The last shows what the flat design can't
  answer. The README asks for one question at a time and doesn't say which.
- **Conflicts in the flat data** follow one rule: the most recent order wins. NOTES.md lists every
  value replaced.
- **The deployed server uses a database account that can only read.** The README doesn't require
  this. It is added as defence in depth, so that even a bug can't change data, and step 6 builds
  on it with its restricted connector account. The account's password is generated, never
  committed, and stored like the connection string.
- **`list_company_members` stays**, because it is about sign-in and roles, not notes. The notes
  tools, the note resources and the prompt go, as the README says.
- **Customer email addresses are never returned by a tool**, even though the database holds them.
  No question needs them, and leaving them out keeps personal data out of chats.
- **The Neon project and branches**: on 2026-12-05 the learner approved creating them, and
  authorized Neon's command-line tool in their browser. Claude then created the project
  `learn-mcp`, with the branches `step-05` and `dev`, without any password appearing in the output
  (research R1). README prompt 2 has the learner make them, so NOTES.md says who did it. The free
  plan's limits apply.
- **Each step owns its resources** (AGENTS.md, Copying a step): a new sign-in database and a fresh
  sign-in secret. Step 04's accounts don't carry over, so test accounts sign up again on step 05.
  The plan checks that the account is below the free plan's 10 sign-in databases. Creating
  resources, setting secrets and deploying change the learner's accounts, so the learner approves
  each first.
- **Live checks use test accounts with made-up email addresses**, as in step 04. Their passwords
  never go into git, NOTES.md or screenshots.
- **The test database** is a throwaway local Postgres server, which the test run starts and owns
  (research R6). Running the tests needs PostgreSQL 16 or later installed.
- **Step 05 is not a milestone** (SUBMITTING.md: steps 4, 8, 10, 15, 18 and 21), so it needs no
  defence video. The end-of-step review follows the Panaversity AI Method, with Claude's grades in
  three areas. A second AI review is for milestone steps, but the learner can still ask for one.
- **Explaining SQL**: Claude explains every SQL statement in plain words. Predicting each result
  before running it is the learner's own exercise, as the README suggests.
- **The practice questions** at the end of the README are the learner's alone: answered without AI,
  with the code closed, and not graded. Claude doesn't read, answer or check them. NOTES.md gets
  an empty, optional heading for the learner's answers, just before the Reflection.
- The constitution (Principle VI) and the README fix the platform, the language and the libraries:
  Neon Postgres reached with node-postgres, Workers, Better Auth on D1, and Vitest with the Workers
  plugin. The plan decides the details, not this spec.

## Dependencies

- Step 04's code (commit `9a56449`), copied into `step-05-relational-databases/` as the starting
  point.
- A Neon account on the free plan, with a project, the `step-05` branch and a dev branch.
- The learner's Cloudflare account, with permission to create one sign-in database, set secrets
  and deploy.
- The Claude and ChatGPT accounts from earlier steps. This step's server is added beside steps 01
  to 04.
- The MCP Inspector, for local checks with sign-in.
- A Postgres database that the tests can own.

## Out of Scope

- **Not chosen:**
  - importing a real customer's spreadsheet, or a file upload tool
  - any tool that writes data
  - questions beyond the ten, and free-form questions turned into SQL
  - customer email addresses in answers
  - dashboards and widgets
- **Never** (README and AGENTS.md):
  - SQL written by the model
  - a tool input that names a company or a user
  - a switch-company tool
  - data kept in memory between requests
  - secrets in git
- **The learner's own:**
  - the practice questions and their answers
  - the Reflection
- **Covered in later steps:**
  - Hyperdrive, tools that write, pagination, transactions and row-level security (step 6)
  - the tenant module and the cross-tenant test suite (step 7)
  - search by meaning (step 8)
  - widgets (step 9)
