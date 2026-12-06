# Feature Specification: Step 06 Production Data Tools on Neon: Hyperdrive, Writes and Row-Level Security

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-05
**Status**: Draft
**Input**: User description: "Step 06 of the learn-mcp bootcamp: step-06-neon-production (production data tools on Neon: Hyperdrive, a least-privilege connector role, paginated list and summary tools, a transactional create_order write tool, and forced row-level security proven by a data matrix and planted bugs), as described in learn-mcp/step-06-neon-production/README.md, building on step 05's live server (Better Auth sign-in on D1, companies and roles, the 3NF sales database on Neon read through a read-only role, and the describe_schema, answer_business_question and compare_designs tools) for the client Stockroom."
**Source**: `step-06-neon-production/README.md`. The bootcamp's update of 2026-12-05 (a student guide) didn't change it, and that update isn't merged into the fork yet. The README covers Stockroom's ask, What you will learn, What you will build, the prompts, Testing targets and the Submission checklist. Its Practice questions section was not read: those questions are the learner's own. The student guide's Class 5 lists the same deliverables.

## User Scenarios & Testing *(mandatory)*

Stockroom's first paying customers are coming on. Their staff will page through thousands of
orders and record new ones, and they must never see another customer's rows, even if one of the
server's queries has a bug.

Step 05's server reads a well-designed sales database. But it answers only in small, fixed
answers, it opens a new database connection for every call, and its database account can't
write. In this step its data access becomes ready for real clients:
- calls reach the database through a connection pool, Cloudflare Hyperdrive, as a database
  account with only the rights the server needs
- production and development each get their own database branch
- two new tools page through orders and summarize sales, in answers small enough for the model
- a third new tool records an order: it checks everything first, then saves all of it or none
- the database itself keeps each company's rows apart (row-level security), and tests prove it,
  with bugs planted on purpose to show which test catches what

Sign-in stays exactly as in steps 04 and 05, and step 05's tools keep working.

### User Story 1 - The server reaches the database the production way (Priority: P1)

The learner is Stockroom's FDE. Before adding any tool, they move the server's database access to
production habits:
- **Branches.** Production uses this step's own branch, `step-06`, made from step 05's. A
  development branch is made from it, so experiments never touch what clients see.
- **The server's account.** A migration creates a database account for the server. It can read
  the business tables and add orders, but it can't change the design, and it can't skip the
  database's company rules. It is made in a migration, not in the Neon console, because an account
  made in the console or through the API gets the right to skip those rules.
- **The pool.** Cloudflare Hyperdrive sits between the server and the database. Calls reuse warm
  connections instead of opening a new one each time. Its query cache is off.
- **No connection string in the server's settings.** Production's is held by the pool, and
  development's by a git-ignored file.

**Why this priority**: Every later piece runs through this connection. The write tool needs an
account that may add orders. Row-level security protects nothing if the server's account can skip
it.

**Independent Test**:
1. Run the migrations on an empty database. They create the server's account. A test reads the
   account's bypass flag and fails if it is set.
2. As that account, try to create, change, drop and empty a table. Each attempt is refused.
3. Locally, step 05's three tools answer through the pool's binding, from the development branch.
4. The pool's settings show that its query cache is off.

**Acceptance Scenarios**:

1. **Given** the migrations have run, **When** the server's account is inspected, **Then** it can
   log in, it isn't a superuser, it doesn't bypass row-level security, and it belongs to no role
   that does.
2. **Given** the server's account, **When** it tries to create, change, drop or empty a table,
   **Then** the database refuses.
3. **Given** the deployed server, **When** a tool runs, **Then** its database work goes through the
   pool, and the server's own settings hold no connection string or password.
4. **Given** the pool for this database, **When** its settings are read, **Then** caching is off,
   and NOTES.md explains why a cache that doesn't see the company setting could hand one company
   another company's rows.
5. **Given** local development, **When** the server runs on the learner's computer, **Then** it
   reaches the development branch through the same binding, with the connection string read from
   a git-ignored file.

---

### User Story 2 - Page through orders, and get summaries (Priority: P2)

A customer's staff ask "show me this week's orders", then "next page", or "what were our sales by
month this year?". Two new read-only tools answer:
- `list_orders` lists the company's orders, newest first, one page at a time. It can narrow them
  by a date range, a customer and a product. Each page ends with a marker for the next one.
- `get_sales_summary` gives totals by month, by product or by customer, for an optional range of
  months, with the overall total.

Both keep their answers small enough for the model. A page has at most 50 orders, a summary has at
most 50 groups, and each answer says what it left out.

**Why this priority**: "Page through thousands of orders" is the first half of Stockroom's ask, and
the screenshots must show paging in both clients.

**Independent Test**: On the demo company (200 orders):
1. Page through every order with the default page size. Each order appears exactly once, newest
   first, and the last page says there are no more.
2. Narrow by a customer, by a product and by a date range. Every order on every page matches.
3. Summarize by month, by product and by customer. The totals equal step 05's answers for the same
   period, and the groups add up to the overall total.

**Acceptance Scenarios**:

1. **Given** a company with more orders than fit on one page, **When** `list_orders` is called
   without a marker, **Then** it returns the newest page and a marker for the next one. Each order
   shows its number, date, customer (name, city and customer number, never the email), number of
   lines and total.
2. **Given** that marker, **When** `list_orders` is called with it and the same filters, **Then** it
   returns the next orders with no repeat and no gap, even if a new order was created in between.
3. **Given** a marker that was altered, belongs to other filters, or wasn't issued by the server,
   **When** it is used, **Then** the tool refuses it with a message to start again without a
   marker, and reveals nothing.
4. **Given** filters that match nothing, **When** `list_orders` runs, **Then** it says that no
   orders match and gives the company's first and last order dates.
5. **Given** a grouping and an optional range of months, **When** `get_sales_summary` runs, **Then**
   it returns the revenue, orders and units of each group (months in calendar order, products and
   customers biggest first), at most the number of groups asked for, the overall total, and how
   many groups it left out.
6. **Given** a bad input (a malformed date or month, an end before the start, a page size or group
   count outside 1 to 50, an unknown grouping), **When** a tool is called, **Then** it refuses with
   a message that says what is allowed.

---

### User Story 3 - Record a new order (Priority: P3)

A sales rep says "Mahnoor Iqbal wants 3 Cooking Oil 5L and 2 Wheat Flour 10kg". `create_order`
records the order for the signed-in person's company:
- The customer and each product must exist in that company.
- Each line copies the product's current catalog price into the price paid, as step 05 designed.
  The caller never sets a price.
- The order and all its lines are saved together, in one transaction, or nothing is saved.
- The new order gets the company's next order number, and records who created it and when.

**Why this priority**: "Record new ones" is the second half of the ask, and the screenshots must
show an order created in both clients.

**Independent Test**:
1. Create an order with two lines. The answer gives the new number, the lines with their prices,
   and the total. The prices equal the catalog prices, and the order then comes first in
   `list_orders`.
2. Send each kind of bad input. Each is refused with a message that says what to fix, and no order
   is saved.
3. Make the second line fail inside the database. Neither the order nor its first line is saved.
4. Create 20 orders for one company at the same moment. They get 20 different numbers.

**Acceptance Scenarios**:

1. **Given** a valid customer and lines, **When** `create_order` runs, **Then** the order and every
   line are saved in one transaction. Each line's price paid is the product's catalog price at
   that moment. The answer gives the order number, the date, the lines and the total.
2. **Given** a customer or a product that isn't in the caller's company, whether it doesn't exist
   or belongs to another company, **When** `create_order` runs, **Then** the answer is the same "not
   found" message in both cases, and nothing is saved.
3. **Given** an order with no lines, more than 20 lines, a product listed twice, a quantity outside
   1 to 1,000, or a date in the future, **When** `create_order` runs, **Then** it is refused with a
   message that names the problem, and nothing is saved.
4. **Given** a failure after the order's first row was written, **When** the transaction ends,
   **Then** nothing of that order remains.
5. **Given** two orders created at the same moment for one company, **When** both finish, **Then**
   they have different order numbers.
6. **Given** the tool's annotations, **When** a client reads them, **Then** they say the tool
   writes, doesn't destroy anything, and isn't safe to repeat, because each call makes a new order.

---

### User Story 4 - The database keeps companies apart, even when a query has a bug (Priority: P4)

The server's code already scopes every query to the caller's company. Now the database checks it
too:
- Every table that holds company rows has row-level security turned on and forced, so even the
  tables' owner is held to it, unless the platform gives the owner the right to skip the rules, as
  Neon does (see Assumptions).
- Each of those tables has one rule, for every account: a row may be seen or written only when its
  company matches the company set for the current transaction. With no company set, nothing is
  visible.
- One helper opens each tool call's transaction, sets the company from the verified token for that
  transaction only, runs the tool's work and commits. Every tool uses it.
- The gaps that row-level security leaves are closed (book lesson 19.10).

Then the learner proves it. A data matrix test acts as one company against every table and every
tool, and finds nothing of the other company's. Three bugs are planted, one at a time: two that the
matrix must catch, and one it can't, which a check of the queries themselves catches.

**Why this priority**: "They must never see another customer's rows, even if one of your queries
has a bug" is the heart of the ask, and a cross-company leak fails a step outright.

**Independent Test**:
1. Run the data matrix. As company A, try to read, add, change and remove company B's rows in
   every company table, and call every tool with B's order numbers, customer numbers and product
   codes. Nothing of B's is seen, written or changed, and A still sees all of its own rows.
2. Plant each bug, run the tests, and record which check fails. Remove the bug and run them again.
3. Run the query check: each tool's queries give company A the same answer with the database's
   rule on and with it off.

**Acceptance Scenarios**:

1. **Given** any table that holds company rows, **When** it is inspected, **Then** row-level
   security is enabled and forced, with one rule for all accounts that checks the company on reads
   (`USING`) and on writes (`WITH CHECK`).
2. **Given** a transaction with no company set, **When** an account that doesn't bypass the rules
   reads a company table, **Then** it sees no rows, and writing a row is refused.
3. **Given** a tool call for company A on a pooled connection, **When** the next call on that
   connection starts, **Then** no company is set until that call sets its own.
4. **Given** the owner's seed script, **When** it copies the demo data into a company, **Then** it
   works with the rules forced: it sets the company the same way the server does.
5. **Given** company B's order, customer or product, **When** company A asks for it through any
   tool, **Then** the answer is the same as for something that doesn't exist.
6. **Given** the server's account, **When** the database is inspected, **Then**:
   - it can't run any function that runs with its owner's rights (`SECURITY DEFINER`)
   - it can read no view that skips the rules, and no materialized view
   - neither it nor the owner may empty a table (`TRUNCATE`), which row-level security doesn't
     cover
7. **Given** any error message or log line, **When** it is written, **Then** it holds no business
   row, only references.
8. **Given** each planted bug, **When** the tests run, **Then**:
   - a write rule that allows anything (`WITH CHECK (true)`): the data matrix fails
   - a tool query run outside the helper: the data matrix fails
   - a tool query with no company filter: the data matrix passes, because the rule still hides B's
     rows, and the query check fails

   NOTES.md records each result, and explains which check catches which bug.

---

### User Story 5 - The same in Claude and ChatGPT, on the live server (Priority: P5)

The step is deployed as its own server, beside steps 01 to 05, with its migrations run on the
`step-06` branch. A test account signs in from claude.ai and from ChatGPT. In each, the model pages
through orders, gives a summary and creates an order, which then shows in the list.

**Why this priority**: The rubric gives ChatGPT the same weight as Claude, and the step must be
live.

**Independent Test**: On the deployed server, seed the demo data into a test account's company.
In claude.ai and in ChatGPT, ask the model to:
- page through orders, for at least two pages
- summarize sales by month
- create an order, then show it in the list

Each answer comes from the tools and is right. `claude.png` and `chatgpt.png` show paging and an
order created. The live requests are shown to go through Hyperdrive.

**Acceptance Scenarios**:

1. **Given** the deployed step, **When** a request without a token reaches `/mcp`, **Then** it gets
   the unauthorized answer, which points to the sign-in information.
2. **Given** a signed-in person in claude.ai, Claude Desktop or ChatGPT, **When** they ask to page
   through orders, for a summary, or to record an order, **Then** the model calls the tools and
   answers from them. The client may ask the person to confirm the order before it is saved.
3. **Given** the deploy, **When** the live requests are checked, **Then** they went through the
   pool, and NOTES.md shows how that was confirmed.
4. **Given** step 06 is deployed, **When** steps 01 to 05 are called at their live addresses,
   **Then** they still answer, unchanged.

---

### Edge Cases

- **No orders yet.** A new account's company has no rows before the seed. `list_orders` and
  `get_sales_summary` say the company has no orders yet. `create_order` answers that the customer
  isn't found, and says the company has no customers yet.
- **Many orders on one day.** Orders on the same date are ordered by number, so a page boundary
  inside a day never repeats or skips an order.
- **An order created while someone pages.** It shows on the first page of a new listing. Pages
  already being followed are unaffected.
- **A marker used with other filters**, or from an older listing, is refused. The person starts
  again without it.
- **A very large company.** Every list and summary query is bounded. A company with thousands of
  orders still gets one page or the top groups, never everything.
- **The database is asleep.** The first call wakes it and takes about a second longer, then
  answers.
- **The database can't be reached, or is too slow.** Step 05's short message with a reference,
  which says to try again in a moment. For `create_order`, a connection that drops while saving
  may leave the outcome unknown, so the message says to check `list_orders` before trying again,
  and a retry can't silently make a duplicate.
- **A price changes between a look and an order.** The price paid is the catalog price at the
  moment the order is saved.
- **A product listed twice in one order** is refused with a message to give each product once, with
  its total quantity.
- **A customer number that isn't a whole number**, or a product code in the wrong form, is refused
  by the input check before any query runs.
- **The seed with the rules forced.** Copying the demo company into a new company reads rows as one
  company and writes them as another. The seed must still copy every row, with the rules forced.
- **A pooled connection that served another company.** The company setting ends with each
  transaction, so the next call starts with none, and a query that forgets the helper sees nothing.
- **The connector's password is replaced.** The script that replaces it also updates the pool's
  settings, so the live server keeps working.
- **A person removed from the company** is refused at the next call, as in step 04.
- **ChatGPT or Claude asks to confirm the write.** That is expected for a tool that isn't
  read-only. It is recorded in NOTES.md, not worked around.

## Requirements *(mandatory)*

### Functional Requirements

**The copied server**

- **FR-001**: The step MUST start from a copy of step 05, set up as AGENTS.md's "Copying a step"
  says:
  - its own server name, `learn-mcp-step-06`
  - its own sign-in database, with the sign-in migrations applied
  - fresh local settings, with a newly generated sign-in secret
  - the sign-in address changed to step 06's
  - today's compatibility date

  Step 05's code, live server and `step-05` branch MUST stay unchanged.
- **FR-002**: Sign-in, the roles and the admin-only `list_company_members` tool MUST work exactly
  as in step 05. Step 05's tests MUST still pass, changed only where this step changes the
  connection.

**The connection**

- **FR-003**: Business data MUST live on this step's own Neon branches:
  - `step-06`, made from `step-05`, for the live server
  - a development branch made from `step-06`, for local work and experiments

  The deployed server MUST read and write only `step-06`.
- **FR-004**: A new numbered migration MUST create the server's database account (the connector
  role):
  - it can log in, and isn't a superuser
  - it has no right to bypass row-level security (`NOBYPASSRLS`), and belongs to no role that has
    it
  - it may read the tables that hold company rows, and add orders and order lines
  - it may not change, delete or empty any row, create or change any table, or read the migration
    records
- **FR-005**: A test MUST read the connector role's bypass flag (`rolbypassrls`) and fail if it is
  true.
- **FR-006**: The deployed server MUST reach Neon only through a Hyperdrive configuration bound in
  its settings, with query caching off. The server's settings MUST hold no connection string and
  no password.
- **FR-007**: Locally, the same binding MUST reach the development branch through a local
  connection string kept in a git-ignored file, never in the server's committed settings.
- **FR-008**: The connector role's password MUST be made by a script, at random, and never printed.
  It is stored only in the Hyperdrive configuration (production) and in the git-ignored local file
  (development). Running the script again MUST replace it, and update the Hyperdrive configuration
  too.
- **FR-009**: Step 05's read-only account MUST no longer be used by the server, and MUST lose its
  access on this step's branches.

**Listing and summarizing**

- **FR-010**: `list_orders` MUST list the caller's company's orders, newest first (by date, then by
  order number), one page at a time:
  - filters, all optional: a date range, a customer (by customer number) and a product (by
    product code)
  - a page size from 1 to 50, 20 by default
  - for each order: its number, date, customer name, city and customer number, number of lines,
    and total
  - whether more orders follow, with a marker for the next page

  Customer emails MUST NOT appear in its answers.
- **FR-011**: The page marker MUST be issued by the server, bound to the filters it was made for,
  and at most 200 characters long, like step 04's member-list marker. A marker that was altered,
  belongs to other filters, or wasn't issued by the server MUST be refused with a message to start
  again. A marker MUST NOT reveal or reach
  another company's data.
- **FR-012**: Paging MUST be stable: across all pages, each order MUST appear exactly once, even
  when new orders are created between pages.
- **FR-013**: `get_sales_summary` MUST total revenue, orders and units by month, by product or by
  customer, for an optional range of months:
  - months in calendar order, products and customers biggest first
  - at most the number of groups asked for, 1 to 50, 12 by default
  - the overall total, and how many groups were left out

  It MUST reuse the queries behind `answer_business_question` where they fit, so the same question
  gets the same totals from both tools.
- **FR-014**: Every answer from these tools MUST be small enough for the model: structured content
  plus a short text summary, and never more than 50 rows.

**Recording an order**

- **FR-015**: `create_order` MUST take:
  - a customer number
  - 1 to 20 lines, each a product code and a quantity from 1 to 1,000, with each product at most
    once
  - an optional order date: today by default, and never in the future

  It MUST NOT take a price, a company or a person.
- **FR-016**: `create_order` MUST save the order and all its lines in one transaction, copying each
  product's current catalog price into the line's price paid. If any part fails, nothing MUST be
  saved. The answer MUST give the order number, the date, each line with its price, and the total.
- **FR-017**: Each new order MUST get the company's next order number. Two orders created at the
  same moment for one company MUST NOT get the same number.
- **FR-018**: Each new order MUST record the person who created it and when, taken from the verified
  token, never from the input. The orders that came from the spreadsheet have no creator.
- **FR-019**: Validation errors MUST be recoverable: they name the field, say why it was refused,
  and say what is allowed. A customer or product that doesn't exist and one that belongs to another
  company MUST get the identical "not found" message.
- **FR-020**: The tools' annotations MUST be right: `list_orders` and `get_sales_summary` read only;
  `create_order` writes, isn't destructive, isn't idempotent, and works only inside the server.

**Row-level security**

- **FR-021**: Every table that holds company rows (the five business tables and the three staging
  tables) MUST have row-level security enabled and forced, with one rule that applies to every
  account. It MUST check the company on reads (`USING`) and on writes (`WITH CHECK`) against the
  company set for the current transaction. With no company set, it MUST match no rows.
- **FR-022**: One helper MUST open each tool call's transaction, set the company from the verified
  token for that transaction only, passed as a value and never joined into the query, then run the
  tool's queries and commit. Every tool's database work MUST go through it. The read-only tools
  MUST run read-only transactions.
- **FR-023**: The company setting MUST NOT outlive its transaction. A later call on the same pooled
  connection MUST start with no company set.
- **FR-024**: The owner's seed script MUST set the company the same way, and MUST still copy every
  row with the rules forced.
- **FR-025**: The gaps from book lesson 19.10 MUST be closed:
  - the company in every key (kept from step 05)
  - an identical "not found" whether a row is missing or belongs to another company
  - no function that runs with its owner's rights (`SECURITY DEFINER`) that the connector role can
    run
  - no view the connector role can read unless it runs with the caller's rights
    (`security_invoker`), and no materialized view it can read
  - no `TRUNCATE` right for the connector role or the owner
  - Hyperdrive query caching off
  - no business rows in logs or error messages
- **FR-026**: A data matrix test MUST act as company A against every table that holds company rows
  (read, add, change and remove company B's rows) and against every tool (with B's order numbers,
  customer numbers and product codes). It MUST find nothing of B's, and MUST confirm that A sees
  all of its own rows. It MUST run both as the connector role and as an account with every right
  on the tables but no bypass, so it tests the rules themselves, not only the connector role's
  missing rights.
- **FR-027**: A check of the queries themselves MUST run each tool's queries for company A, on the
  test database, as an account that bypasses the rules, and fail if the answer differs from the
  answer with the rules on. A query that forgets its company filter MUST fail this check.
- **FR-028**: Three bugs MUST be planted, one at a time, run against the tests, recorded in NOTES.md
  with the failing tests, and then removed:
  - a write rule that allows anything (`WITH CHECK (true)`), which the data matrix catches
  - a tool query run outside the helper, which the data matrix catches
  - a tool query with no company filter, which the data matrix can't catch and the query check
    does

  NOTES.md MUST explain which check catches which bug, and why. No planted bug may remain in the
  committed code.

**The step's tools as a whole**

- **FR-029**: `describe_schema`, `answer_business_question` and `compare_designs` MUST keep their
  step 05 behaviour, now through the pool, the connector role and the helper.
- **FR-030**: No tool input may name a company or a person, and the model MUST never write SQL:
  every query is written in the code, with the inputs passed as values.

**Deploying, testing and notes**

- **FR-031**: The migrations MUST run cleanly: on an empty database, all of them apply in order; on
  the `step-06` branch, made from `step-05`, only the new ones apply; a second run applies none.
- **FR-032**: The step MUST be deployed as `learn-mcp-step-06`. In claude.ai and in ChatGPT, a
  signed-in test account MUST page through orders, get a summary and create an order.
  `claude.png` and `chatgpt.png` MUST show paging through orders and creating an order, with
  nothing private in them.
- **FR-033**: NOTES.md MUST show that live requests went through Hyperdrive, and how that was
  confirmed.
- **FR-034**: NOTES.md MUST start with the step's live `/mcp` address, and cover each README prompt:
  - what was copied, renamed and created, and what the learner did by hand (prompt 1)
  - the plan (prompt 2)
  - the pool, the branches and the two roles, what pooling changes, and why caching is off
    (prompt 3)
  - the list and summary tools (prompt 4)
  - the write tool (prompt 5)
  - row-level security, the gaps closed, the data matrix, the planted bugs and the query check
    (prompt 6)
  - the deploy, the prompts tried in Claude and ChatGPT with their results, and the Hyperdrive
    evidence (prompt 7)

  It MUST also list the known limits and the end-of-step review, and end with the learner's
  three-line Reflection.
- **FR-035**: No secret MUST be committed: no connection string, password or key. Only example
  files with placeholders.

### Key Entities

- **Company (tenant)**: from the sign-in database. It owns every business row, which carries its
  ID. It comes only from the verified token.
- **Order**: a company's order: its number (the company's own sequence), date and customer. An
  order made through the tool also records its creator (a person's ID) and when it was made.
- **Order line**: one product in an order: the quantity, and the price paid, copied from the catalog
  when the order was made.
- **Customer** and **Product**: as in step 05, picked by customer number and product code.
- **Connector role**: the server's database account. It reads company tables and adds orders and
  order lines. It can't skip the rules, change the design or empty a table.
- **Owner role**: the account that runs the migrations and the seed. It sets the company the same
  way. On Neon it can skip the rules (see Assumptions), so the tests prove the seed with an account
  that can't.
- **Hyperdrive configuration**: the pool in front of the `step-06` branch. It holds the connector
  role's connection string, with caching off.
- **Page marker (cursor)**: issued by the server, bound to its filters, and pointing just after the
  last order of a page.
- **Company setting**: the value set for one transaction, which the rules compare each row's
  company with.

## Success Criteria *(mandatory)*

**Done when**:
- From the live `/mcp` address, a request without a token gets the unauthorized answer.
- In claude.ai and in ChatGPT, a signed-in test account pages through orders, gets a summary, and
  creates an order, which then shows in the list.
- Row-level security is forced on every table that holds company rows, and the connector role has
  no bypass. The data matrix and the query check pass, and each caught its planted bug.
- Live requests are shown to go through Hyperdrive, and steps 01 to 05 still answer.
- No secret is committed.
- NOTES.md starts with the URL and ends with the Reflection.

### Measurable Outcomes

- **SC-001**: Paging is complete and stable. With the default page size, paging through the demo
  company's 200 orders takes 10 pages and returns 200 different orders, newest first, with 0
  repeats and 0 gaps. With an order created after the third page, the rest of the pages still have
  0 repeats and 0 gaps.
- **SC-002**: The summaries agree with step 05. Totals by month, by product and by customer equal
  step 05's answers for the same period, 3 of 3, exact to the paisa, and each summary's groups add
  up to its overall total.
- **SC-003**: Answers stay small. In 100% of tests, no answer from `list_orders` or
  `get_sales_summary` has more than 50 rows, including for a company with more than 1,000 orders.
- **SC-004**: Orders are saved whole, at the catalog price, or not at all:
  - 100% of valid test orders are saved, with every price paid equal to the catalog price, and
    with their creator recorded
  - 100% of bad inputs are refused, with nothing saved, in at least 8 kinds: no lines, too many
    lines, a product twice, a quantity of 0, a quantity over 1,000, a future date, an unknown
    customer and an unknown product
  - a failure after the first line leaves 0 rows of that order
  - 20 orders created at once for one company get 20 different numbers
- **SC-005**: No company reaches another's rows. The data matrix finds 0 rows of company B read,
  added, changed or removed by company A, across all 8 tables that hold company rows and all 7
  tools, and company A sees 100% of its own rows in every read.
- **SC-006**: The checks catch what they should. The data matrix catches 2 of 2 planted bugs (the
  permissive write rule, and the query outside the helper). It misses the third (the missing
  company filter), which the query check catches, 1 of 1. NOTES.md shows the failing tests for
  each.
- **SC-007**: The server's account has least privilege:
  - its bypass flag is false
  - 100% of attempts to change the design or empty a table are refused, in at least four kinds
    (create, alter, drop and truncate), and the owner can't empty a table either
  - it can reach no function with its owner's rights, no view that skips the rules and no
    materialized view
  - the pool's query cache is off
  - step 05's read-only account can't log in on this step's branches
- **SC-008**: The company setting never leaks. In a test of 100 calls that alternate two companies
  on one connection, each call sees only its own company's rows, and a query on that connection
  after each call sees no company set.
- **SC-009**: The pool makes calls faster. While the database is awake, 95% of tool calls answer
  within 1 second from claude.ai and within 3 seconds from ChatGPT, measured on the server. Each
  caller's median is lower than its step 05 median for the same tool. After an idle period, the
  first call still answers within 5 seconds.
- **SC-010**: Nothing earlier breaks. Steps 01 to 05 still answer after the deploy, 5 of 5. The
  sign-in, role and tool tests copied from step 05 still pass.
- **SC-011**: No secret is in the repository. A scan finds 0 connection strings, passwords or keys.
  The only env files committed are examples with placeholders, and the server's settings hold no
  connection string.
- **SC-012**: Both clients work. In claude.ai and in ChatGPT, a signed-in test account pages through
  at least two pages, gets a summary, and creates an order that then comes first in `list_orders`,
  2 of 2. NOTES.md shows that those requests went through the pool.
- **SC-013**: The migrations and the seed run cleanly. On an empty database, all the migrations
  apply with no errors. On the `step-06` branch, only the new ones apply. A second run applies
  none. With the rules forced, the seed copies the same row counts as in step 05, 8 of 8 tables.
- **SC-014**: The tools describe themselves truthfully. All 7 tools have annotations that match
  what they do, and 0 tool inputs name a company or a person.

## Assumptions

- **The new resources**, created only after the learner's yes:
  - The D1 sign-in database `learn-mcp-step-06-auth`, created near Neon, in eastern North
    America. Step 05's ran in Asia Pacific, while claude.ai's and Claude Desktop's calls arrive in
    Ashburn, Virginia, so every sign-in check crossed the world: from claude.ai, the token exchange
    took 5.7 s and listing the tools took 788 ms. ChatGPT's calls arrive in Singapore, so they will
    cross the world instead, as they already do to reach Neon. This is the account's 3rd of the
    free plan's 10 D1 databases.
  - The Neon branches `step-06`, from `step-05`, and `step-06-dev`, from `step-06`. The project
    then has 5 of the free plan's 10 branches. The older `dev` branch stays until the learner
    deletes it in the Neon Console.
  - One Hyperdrive configuration for `step-06`, with caching off. Hyperdrive is on Cloudflare's free
    plan.
- **No temporary connection string in the server.** AGENTS.md lets step 6 point a temporary
  `DATABASE_URL` secret at the new branch until the server moves to Hyperdrive. This step's server
  uses Hyperdrive from its first deploy, so it never gets that secret.
- **The connector role** is named `stockroom_app`. It reads the eight tables that hold company rows
  and adds rows to `orders` and `order_items`. It can't update or delete, because no tool needs it
  to. Its password goes in as plain text, as step 05's reader password did, because Neon refuses
  pre-hashed passwords.
- **Step 05's `stockroom_reader`** is removed on step 06's branches by a migration. Step 05's own
  branch keeps it, so step 05 keeps working.
- **The tables that hold company rows** are the five business tables (`categories`, `products`,
  `customers`, `orders`, `order_items`) and the three staging tables (`flat_sales`, `sales_1nf`,
  `resolved_conflicts`). The migration records have no company, and the connector role can't read
  them.
- **The order inputs**: a customer is picked by its customer number, which the list and the
  customer summary show. A product is picked by its code. The order date defaults to today's date
  in UTC.
- **Order numbers** continue each company's own sequence: one more than its highest, under a lock
  held by the transaction, so two orders at once can't take the same number.
- **Who may record orders**: any member of the company, member or admin, because sales reps record
  orders.
- **The planted bugs** are planted by hand, one at a time, in the real code. The test output goes in
  NOTES.md, and then the bug is removed.
- **The query check** compares each tool's answers with the rules on and off, on the local test
  database. It doesn't search the query text.
- **How to confirm Hyperdrive** is chosen in the plan, from Cloudflare's and Neon's docs.
- **The demo data** is step 05's. The live test account's company is seeded the same way.
- **The fork sync.** The bootcamp's 2026-12-05 update (a student guide) doesn't change this step's
  README. After the learner's yes, it was merged into the fork's `main` on 2026-12-05 as a local
  merge commit. It is pushed with step 06, and only if the learner asks.
- **Neon's owner bypasses the rules.** The plan's check showed that the owner account the scripts
  use has the bypass right on Neon, through Neon's admin role, so forced rules don't hold it there.
  The connector role, made by a migration, has no bypass. The seed still sets the company the same
  way, the tests prove the seed and the rules with an account that has no bypass, and NOTES.md
  records this as a known limit.

## Dependencies

- Step 05's code (commit `2879c01`, tag `step-05-done`), copied into `step-06-neon-production/` as
  the starting point, and its `step-05` Neon branch.
- The Neon free plan project `learn-mcp`, with room for two more branches.
- The learner's Cloudflare account, with permission to create one D1 database and one Hyperdrive
  configuration, set secrets and deploy.
- `neonctl` and Wrangler, both authorized, as in step 05.
- PostgreSQL 16 or later on the learner's computer, for the tests.
- The Claude and ChatGPT accounts from earlier steps. This step's server is added beside steps 01
  to 05.

## Out of Scope

- **Not chosen:**
  - changing, cancelling or deleting orders
  - creating customers or products
  - stock levels, which belong to the capstone, Stockroom Inventory
  - a guard against the same order sent twice
  - time zones per company
  - customer emails in answers
- **Never** (README and AGENTS.md):
  - SQL written by the model
  - a tool input that names a company or a person
  - a switch-company tool
  - data kept in memory between requests
  - secrets in git, or a connection string in the server's settings
- **The learner's own:**
  - the practice questions and their answers
  - the Reflection
- **Covered in later steps:**
  - the tenant module, dedicated databases and the cross-tenant suite in every step (step 7)
  - search by meaning (step 8)
  - widgets (step 9)
  - per-person limits with Durable Objects (step 11)
  - confirmations for risky writes through elicitation (step 16)
