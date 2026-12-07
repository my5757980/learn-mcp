# Feature Specification: Step 07 Multi-Tenant MCP Servers and Databases

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-06
**Status**: Draft
**Input**: User description: "Step 07 of the learn-mcp bootcamp: step-07-multi-tenancy (multi-tenant architecture: a TENANCY.md decision record comparing shared schema with row-level security, schema per tenant and database per tenant, with shared tables for most companies and a dedicated Neon database for an enterprise tier; one tenant context { orgId, userId, role, tier } resolved once per request from the verified token, with membership and role re-checked against the database on every request; tenant-scoped helpers tenantKey() for KV keys, tenantObjectName() for Durable Object names and a TenantEnvelope type for later queue messages, Workflow runs, tasks and events; a tenants table and a tenant router that sends shared-tier companies through the shared Hyperdrive config with the company set per transaction, and an enterprise company through its own Hyperdrive config to its own Neon database, with the same migrations run across every tenant database; company tools list_my_companies, get_company_settings, an admin-only update_company_settings stored in Neon and cached in Workers KV under org:<orgId>:settings, and admin-only invite_member and remove_member through Better Auth's organization data, with invitations accepted on a signed-in page; optional per-company single sign-on; and a cross-tenant test suite in test/tenancy/ for one shared-tier and one dedicated-tier company), as described in learn-mcp/step-07-multi-tenancy/README.md, building on step 06's live server (Better Auth sign-in on D1 with companies and roles, the sales database on Neon reached only through Hyperdrive as a least-privilege connector role with forced row-level security set per transaction by forTenant, and the list_orders, get_sales_summary, create_order, describe_schema, answer_business_question, compare_designs and list_company_members tools) for the client Stockroom."
**Source**: `step-07-multi-tenancy/README.md`: Stockroom's ask, Learn first, What you will learn, What you will build, the eight prompts, Testing targets and the Submission checklist. Its Practice questions section was not read: those questions are the learner's own. On 2026-12-06 the fork had every commit of the bootcamp's main, so nothing needs syncing first.
**Decisions taken before writing** (the learner's answers, 2026-12-06):
- Invitations: an admin gets a link and sends it themselves. Only a person signed in with the invited email can accept it. The server sends no email and doesn't verify addresses, so that limit is written in TENANCY.md.
- Company settings change answers in two ways: money is labelled with the company's currency (the label only, nothing is converted), and orders at or above the company's sales threshold are marked. The fiscal year start is stored and shown.
- The optional per-company single sign-on is not built. TENANCY.md explains how it would work.

## User Scenarios & Testing *(mandatory)*

Stockroom is signing many small distributors on a shared plan and one large retailer that insists
on its own database. One deployment must serve them all, and one leak between them would end
Stockroom's business.

Step 06's server already keeps companies apart in one shared database: the company comes from the
verified token, the person's role is read again on every call, and the database's own rules
(row-level security) hide every other company's rows. In this step multi-tenancy becomes the
design of the whole server:
- the choice of how to keep each kind of customer's data apart is compared and written down
- every call carries one tenant context, built once from the token, that every tool uses
- the large retailer's data lives in its own database, and one router picks the right database, so
  no tool knows which kind of customer it serves
- each company gets its own settings, and admins manage their own people
- naming helpers make every key, object and message that later steps add start with the company
- a cross-tenant test suite tries every way across the line, and every attempt must fail

Sign-in stays step 06's, and step 06's seven tools keep their inputs and meaning.

### User Story 1 - Every call carries one tenant context (Priority: P1)

The learner is Stockroom's FDE. Before adding any customer feature, they make the server build one
tenant context at the start of every call: the company, the person, their role and the company's
tier (shared or dedicated). It comes only from the verified token and the database:
- **The company** is the one the person chose when they connected. A token speaks for that one
  company for its whole life.
- **Membership and role** are read again on every call, so a person removed from the company, or an
  admin made a member, loses that access on their very next call.
- **The tier** says where the company's data lives.

Every tool receives this context, and no tool takes a company or a person as input. The learner
also adds three small helpers that every later step must use: one names a stored key, one names a
per-person or per-company object, and one is the envelope (company, person, request) that every
later background message, run, task and event will carry.

**Why this priority**: Everything else depends on it. The router needs the tier, the settings and
member tools need the role, and later steps need the helpers. One place that builds the context is
one place to get right.

**Independent Test**:
1. Call any tool with a valid token. The tool sees the company and the person from the token, the
   role from the membership record, and the company's tier.
2. Remove the person from the company, then call again. The call is refused.
3. Make an admin a member, then call an admin-only tool. It is refused.
4. Call a tool with an extra argument that names another company. The call is refused, and no data
   comes back.
5. Unit tests show that every key and object name the helpers make starts with the company, and
   that a part which could break the name is refused.

**Acceptance Scenarios**:

1. **Given** a valid token for company A, **When** any tool runs, **Then** it acts for company A,
   with the person's current role and company A's tier, and with nothing taken from the tool's
   arguments.
2. **Given** a person removed from company A after their token was issued, **When** they call any
   tool, **Then** the call is refused on that very call.
3. **Given** an admin made a member after their token was issued, **When** they call an admin-only
   tool, **Then** it is refused with a clear message that the tool needs an admin, and member tools
   still work.
4. **Given** any tool, **When** it is called with an extra argument naming a company or a person,
   **Then** the input check refuses it.
5. **Given** the helpers, **When** a key or an object name is made for company A, **Then** it starts
   with company A's prefix, and the same parts for company B give a different name.
6. **Given** the envelope helper, **When** an envelope is made, **Then** it holds the company, the
   person and the request, all taken from the tenant context.

---

### User Story 2 - The large retailer gets its own database (Priority: P2)

Most of Stockroom's customers share one database, where the rules keep each company's rows apart.
The large retailer wants its data in a database of its own. The learner:
- **Compares the three ways** to keep tenants' data apart (shared tables with row-level security, a
  schema per company, and a database or Neon project per company) on isolation, cost, migrations,
  noisy neighbours, backups and compliance, and writes the comparison and the decision in
  `TENANCY.md`: shared tables for most companies, and a dedicated database for an enterprise tier.
- **Keeps a list of companies and their tier.** Each company is shared or dedicated. A dedicated
  company's record names the connection that reaches its own database.
- **Builds one router**: the only place that turns a tenant context into a database connection.
  Shared companies go through the shared connection, with the company set for each transaction as
  in step 06. The dedicated company goes through its own connection to its own database.
- **Runs one set of migrations everywhere**, with one command that applies them to every tenant
  database.

No tool knows which tier it serves: the same tool code gives each company its own data.

**Why this priority**: It is the main new capability, and what the large retailer is paying for.
Settings and member tools use the router too.

**Independent Test**:
1. Make a shared company and a dedicated company. Call the same tool as each. Each gets its own
   data. The dedicated company's queries reach its own database, and the shared company's reach the
   shared one.
2. Run the migrations command twice. The first run brings every tenant database to the same
   migration list. The second applies nothing.
3. Search the tool code for any choice made by tier. There is none: only the router knows.

**Acceptance Scenarios**:

1. **Given** a shared-tier company, **When** any of its tools runs, **Then** its queries go to the
   shared database, with its company set for that transaction only.
2. **Given** the dedicated-tier company, **When** any of its tools runs, **Then** its queries go to
   its own database, and the shared database receives none of them.
3. **Given** the dedicated database, **When** its rows are counted by company, **Then** it holds
   only the dedicated company's rows.
4. **Given** a new migration, **When** the migrations command runs, **Then** it is applied to every
   tenant database. If one database fails, the command stops and says which one.
5. **Given** the dedicated database can't be reached, **When** the dedicated company calls a tool,
   **Then** it gets the usual "isn't reachable" message, and shared companies are not affected.
6. **Given** `TENANCY.md`, **When** it is read, **Then** it compares the three models on at least six
   criteria, states the decision and why, and lists every place the server touches company data
   with how each gets the tenant context.

---

### User Story 3 - Each company keeps its own settings (Priority: P3)

Each company has its own settings: its currency, the month its fiscal year starts, and a sales
threshold. Any member can read them. Only an admin can change them.
- **Money is labelled with the company's currency.** Every amount the tools return carries the
  company's currency code instead of a fixed one. Only the label changes: amounts are never
  converted, and the tools say so.
- **Big orders are marked.** When a threshold is set, each order in the order list whose total is
  at or above it is marked as a large order.
- **The fiscal year start** is stored and shown, for later steps.

Settings are kept in the company's own database, under the same rules as its other rows, and a copy
is cached under a key that starts with the company. A change clears the cached copy.

**Why this priority**: It shows that the server keeps per-company rules without per-company code,
and it gives the cross-tenant suite a cache to attack.

**Independent Test**:
1. As a member, read the settings. They come back. Try to change them. The change is refused.
2. As an admin, set the threshold and change the currency. The list of orders then marks exactly
   the orders at or above the threshold, and every amount carries the new currency code.
3. Show that the cached copy sits under the company's own key, and that an update clears it.

**Acceptance Scenarios**:

1. **Given** a member of company A, **When** they read the settings, **Then** they get company A's
   currency, fiscal year start and threshold (or that no threshold is set).
2. **Given** a member who is not an admin, **When** they try to change a setting, **Then** it is
   refused with a clear message that only an admin can change settings, and nothing changes.
3. **Given** an admin, **When** they change a setting to a valid value, **Then** it is saved, the
   answer shows the new settings, and every later answer uses them.
4. **Given** a threshold of 10,000.00, **When** the order list is read, **Then** every order with a
   total of 10,000.00 or more is marked large, and no other order is.
5. **Given** company A's currency set to another code, **When** any tool returns money for company
   A, **Then** the amounts are unchanged and carry the new code, and company B's answers are
   unaffected.
6. **Given** an invalid value (an unknown currency, a month outside 1 to 12, a negative threshold,
   or more than two decimals), **When** an admin sends it, **Then** the input check refuses it.

---

### User Story 4 - Admins manage their people, and people work in more than one company (Priority: P4)

A company's life goes on after sign-up: people join, change companies and leave.
- **My companies.** Anyone can list the companies they belong to, with their role in each and which
  one this connection speaks for. To work in another company, they reconnect and pick it: no tool
  changes the company a token speaks for.
- **Invite.** An admin invites a person by email, as a member or an admin. The answer is a link the
  admin sends themselves, because the server sends no email. The invited person opens the link,
  signs in or signs up with that same email, and accepts on a page of the server. They then belong
  to the company with the invited role.
- **Remove.** An admin removes a member by email. The removed person's next call is refused.

**Why this priority**: Real customers add and remove staff every week, and a removed person who
keeps access is a leak. It completes the company's life from lesson 18.14.

**Independent Test**:
1. A person in two companies lists their companies: both show, with the current one marked.
2. An admin invites an email. The person signs up with that email, opens the link and accepts. They
   can now connect to the company. A person signed in with any other email can't accept the same
   link.
3. An admin removes a member. That member's next call is refused, and they no longer see the company
   in their list.
4. A member calls invite or remove. Both are refused.

**Acceptance Scenarios**:

1. **Given** a person in companies A and B, connected to A, **When** they list their companies,
   **Then** both are shown with their role in each, A is marked as current, and the answer says to
   reconnect to work in B.
2. **Given** an admin of A, **When** they invite an email as a member, **Then** they get a link to
   the server's accept page, and the invitation waits for that email only.
3. **Given** a pending invitation, **When** a person signed in with the invited email accepts it,
   **Then** they become a member of A with the invited role, and the invitation can't be used again.
4. **Given** a pending invitation, **When** a person signed in with a different email opens it,
   **Then** it is refused, and nothing about the company is shown.
5. **Given** an expired or cancelled invitation, **When** anyone opens it, **Then** it is refused.
6. **Given** an admin of A, **When** they remove a member by email, **Then** the member is removed,
   and the member's next call to A is refused.
7. **Given** an admin, **When** they try to remove themselves, or an email that isn't a member of
   their company, **Then** it is refused, and for an email that isn't a member the words are the
   same whether or not that person exists anywhere else.
8. **Given** a person in two companies on the deployed server, **When** they connect, pick one,
   reconnect and pick the other, **Then** each connection works in the company picked, with no loop
   back to the picker.

---

### User Story 5 - Proof that companies stay apart (Priority: P5)

The learner writes a cross-tenant test suite in `test/tenancy/` with two companies, one shared and
one dedicated. Acting as each company in turn, it tries to reach the other through every tool:
- order numbers guessed from the other company's range, and the other company's customer numbers
  and product codes
- the other company's settings key in the cache
- a query with its company filter removed, which the database rules must still stop
- picking, when connecting, a company the person doesn't belong to
- a call after the person is removed, and an admin tool after demotion
- a tool argument that names the other company
- an invitation link used by someone signed in with another email

Every attempt must fail, and the suite runs with the rest of the tests. Its results go in
`TENANCY.md`.

**Why this priority**: It is the proof the submission checklist asks for, and it guards every later
step.

**Independent Test**: Run the test command. The suite runs, acts as each of the two companies, and
passes only when every attempt fails.

**Acceptance Scenarios**:

1. **Given** the suite, **When** it runs, **Then** every attempt to cross from one company to the
   other fails, in both directions, for every tool.
2. **Given** a query with its company filter removed, **When** the shared company calls it, **Then**
   the database rules still return only that company's rows.
3. **Given** the suite's results, **When** `TENANCY.md` is read, **Then** it lists each kind of
   attempt with its result.

---

### User Story 6 - The same in Claude and ChatGPT, on the live server (Priority: P6)

The learner deploys and tries the server in claude.ai and ChatGPT as two people in different
companies, one shared and one dedicated:
- each lists their orders and sees only their own company's
- a member's settings change is refused, and an admin's goes through
- a request for the other company's order by number gets only the caller's own order of that
  number, or none
- a person in both companies reconnects and picks each in turn
- the learner shows which database each company's queries reached

**Why this priority**: The step is done only when it works for real people in both clients.

**Independent Test**: In claude.ai and in ChatGPT, run the prompts above. Save `claude.png` and
`chatgpt.png`, showing two people in different companies each seeing only their own data, and a
cross-company request being refused.

**Acceptance Scenarios**:

1. **Given** the deployed server, **When** a request arrives without a token, **Then** it gets the
   unauthorized answer.
2. **Given** two people in different companies, **When** each lists orders in claude.ai and in
   ChatGPT, **Then** each sees only their own company's orders.
3. **Given** the live server, **When** the learner checks where each company's queries went,
   **Then** the shared company's reached the shared database, and the dedicated company's reached
   its own.
4. **Given** the deploy, **When** steps 01 to 06 are called, **Then** they still answer.

---

### Edge Cases

- **A person with no company left** (removed from every company) connects: the picker shows no
  company, and they can't reach `/mcp` with a token for a company they've left.
- **A company with no tier record yet**, such as one created at sign-up, is served as a shared-tier
  company, the default. The dedicated company's record exists before any of its data is loaded.
- **A crafted company choice.** A request to the picker naming a company the person doesn't belong
  to is refused, and no token is issued for it.
- **A person who is an admin in one company and a member in another** gets admin rights only while
  connected to the first.
- **Order numbers are per company.** Every company has its own order 1, 2, 3 and so on, so a guessed
  number can only ever name the caller's own order.
- **The cache is stale or empty.** Settings are read from the database. A cached copy can never be
  another company's, because every key starts with the company from the token.
- **Two admins change settings at once.** The last change wins, and both answers show what was saved.
- **Inviting a current member** is refused. **Inviting an email again** replaces the earlier pending
  invitation, whose link stops working.
- **An invited person who isn't signed up yet** signs up with the invited email on the server's
  pages, then accepts.
- **The admin removing themselves** is refused, so every company keeps at least one admin.
- **A member removed while a call is running** keeps that one call; their next call is refused.
- **A migration fails on the dedicated database.** The command stops, says which database failed,
  and a later run carries on from there. Nothing is half applied, because each migration runs in one
  transaction.
- **The dedicated database is down.** Only the dedicated company's calls fail, with the usual message.
- **A tool's extra arguments.** An unknown field is refused by the input check, so a field naming a
  company can never be silently ignored.
- **The server has no resources or prompts** (none since step 05), so the suite covers tools, the
  cache and the database. If a later step adds resources or prompts, they must use the same context.

## Requirements *(mandatory)*

### Functional Requirements

**The tenant context**

- **FR-001**: At the start of every call to `/mcp`, the server MUST build one tenant context: the
  company, the person, their role, the company's tier and an ID for the request.
- **FR-002**: The company and the person MUST come only from the verified token. The role MUST come
  from the membership record, read on every call. The tier MUST come from the company's tier record.
- **FR-003**: A call from a person who is no longer a member of the token's company MUST be refused,
  on that call.
- **FR-004**: A call to an admin-only tool by a person whose current role isn't admin MUST be
  refused with a clear message, even if their token was issued when they were an admin.
- **FR-005**: Every tool MUST receive the tenant context, and MUST NOT accept a company or a person
  as input. Every tool's input check MUST refuse unknown fields.
- **FR-006**: No tool MAY change the company a token speaks for. Working in another company MUST
  mean reconnecting and picking it.
- **FR-007**: The company picker MUST offer only the companies the person belongs to, and MUST refuse
  any other company sent to it.
- **FR-008**: Every log line about company data MUST start with the company, and MUST hold no rows
  and no connection details, as in step 06.

**The tenant helpers**

- **FR-009**: A key helper MUST build every stored key as the company's prefix followed by the given
  parts (for example `org:<company>:settings`), from the tenant context only.
- **FR-010**: An object-name helper MUST name per-person objects from the company and the person,
  and company-wide objects from the company alone, from the tenant context only.
- **FR-011**: The helpers MUST refuse a part that is empty or could change the name's shape, so two
  different sets of parts never give the same name.
- **FR-012**: An envelope type MUST carry the company, the person and the request ID, made from the
  tenant context, for later steps' background messages, runs, tasks and events.

**Tiers, the router and the dedicated database**

- **FR-013**: The server MUST keep a tier record for each company: shared, or dedicated with the name
  of the connection that reaches its own database.
- **FR-014**: One router MUST be the only code that turns a tenant context into a database
  connection. No tool or query function MAY choose by tier.
- **FR-015**: For a shared-tier company, the router MUST use the shared connection and set the
  company for each transaction only, as in step 06.
- **FR-016**: For the dedicated-tier company, the router MUST use the connection to its own
  database. The same company setting and the same row rules MUST apply there too, so its rows stay
  protected even inside its own database.
- **FR-017**: Each tenant database MUST be reached only through its own pooled connection with query
  caching off, as the connector role, with no connection string in the server's settings.
- **FR-018**: One numbered set of migrations MUST apply to every tenant database. One command MUST
  apply it to all of them, stop at the first failure and name the database. A second run MUST apply
  nothing.
- **FR-019**: The dedicated database MUST hold only the dedicated company's rows, loaded by the seed.
- **FR-020**: When a tenant database can't be reached, only that database's companies MUST get the
  "isn't reachable" message.

**Company settings**

- **FR-021**: Each company MUST have settings: a currency code from a fixed list, the month its
  fiscal year starts (1 to 12), and a sales threshold (an amount with at most two decimals, or not
  set).
- **FR-022**: Settings MUST be stored in the company's own database, under the row rules, and MUST
  have defaults for every company: the currency PKR, July as the fiscal year start, and no
  threshold.
- **FR-023**: A `get_company_settings` tool MUST return the company's settings to any member.
- **FR-024**: An admin-only `update_company_settings` tool MUST change one or more settings, MUST
  refuse non-admins with a clear message, and MUST return the settings as saved.
- **FR-025**: Settings MUST be cached under the company's key (`org:<company>:settings`). An update
  MUST clear the cached copy, and every answer MUST use the new settings within 60 seconds in the
  usual case (KV's usual time, not a hard bound), and within about 2 minutes at worst (research R9).
- **FR-026**: Every amount the tools return MUST carry the company's currency code. Amounts MUST NOT
  be converted, and the settings tools MUST say so.
- **FR-027**: When a threshold is set, `list_orders` MUST mark each order whose total is at or above
  it as large, and no other order.

**Companies and members**

- **FR-028**: A `list_my_companies` tool MUST list the companies the caller belongs to, with their
  role in each and which one this connection speaks for, and MUST say to reconnect to work in
  another.
- **FR-029**: An admin-only `invite_member` tool MUST take an email and a role (member by default, or
  admin), MUST refuse a current member, and MUST return a link to the server's accept page. A new
  invitation for the same email MUST replace the earlier pending one.
- **FR-030**: The accept page MUST require the person to be signed in. It MUST accept only when the
  signed-in email matches the invitation's, the invitation is pending, and it hasn't expired. It
  MUST then add the person to the company with the invited role and close the invitation.
- **FR-031**: Invitations MUST expire 48 hours after they are made.
- **FR-032**: An admin-only `remove_member` tool MUST take a member's email and remove them from the
  company. It MUST refuse the admin's own email, and MUST use the same words for an email that isn't
  a member whether or not that person exists anywhere else.
- **FR-033**: The member tools MUST write the membership data inside the tenant context, checking the
  caller's admin role themselves, because the sign-in library's own endpoints expect a browser
  session, not the connector's token.
- **FR-034**: Admin-only tools MUST answer non-admins with a clear, recoverable "needs an admin"
  error, and MUST make no change.
- **FR-035**: All twelve tools MUST have annotations that match what they do. The settings update and
  the member tools change data, so they MUST NOT claim to be read-only. Removing a member MUST be
  marked destructive.

**The proof**

- **FR-036**: A cross-tenant suite in `test/tenancy/`, run by the normal test command, MUST use two
  companies, one shared-tier and one dedicated-tier.
- **FR-037**: Acting as each company in turn, the suite MUST try, and see fail: guessed order
  numbers, the other company's customer numbers and product codes, the other company's settings key,
  a query with its company filter removed, picking a company the person doesn't belong to, a call
  after removal, an admin tool after demotion, a tool argument naming the other company, and an
  invitation link used by someone signed in with another email.
- **FR-038**: The suite MUST show that each company's queries reached its own database.
- **FR-039**: The tests carried over from step 06 (sign-in, roles, the data matrix, the query check
  and the tools) MUST still pass, changed only where this step changes a tool's answer.
- **FR-040**: The helpers MUST have unit tests.

**Records, deploy and the live check**

- **FR-041**: `step-07-multi-tenancy/TENANCY.md` MUST hold: the comparison of the three models on
  isolation, cost, migrations, noisy neighbours, backups and compliance; the decision and why; every
  place the server touches company data, with how each gets the tenant context; how a company is
  created, joined, left and closed; the invitation limit (no email sent, addresses not verified);
  how per-company single sign-on would work; and the suite's results.
- **FR-042**: The step MUST deploy as its own Worker, `learn-mcp-step-07`, with its own sign-in
  database, its own Neon branch made from step 06's, its own pooled connections and its own cache,
  so steps 01 to 06 keep working.
- **FR-043**: Every new cloud resource, the deploy, and anything run on the live branch MUST wait for
  the learner's yes.
- **FR-044**: The learner MUST be able to show which database each company's live queries reached.
- **FR-045**: `NOTES.md` MUST start with the live `/mcp` address and end with the learner's
  Reflection, and MUST hold how to run and test the step, the deploy, the prompts tried in Claude and
  ChatGPT with their results, the known limits and the end-of-step review.
- **FR-046**: No secret MAY be committed: only example env files with placeholders, and no
  connection string in the server's settings.

### Key Entities

- **Tenant context**: one call's company, person, role, tier and request ID, built once from the
  token and the database.
- **Company tier record**: a company and its tier (shared or dedicated), and for a dedicated company
  the name of the connection to its database.
- **Tenant database**: the shared database, or the dedicated company's own. Both have the same
  tables, migrations and row rules.
- **Company settings**: a company's currency code, fiscal year start month and sales threshold, in
  its own database, with a cached copy under the company's key.
- **Membership**: a person's role (member or admin) in one company, read on every call.
- **Invitation**: an email, a company, a role, an expiry and a state (pending, accepted, replaced or
  expired).
- **Tenant-scoped name**: a stored key or object name that starts with the company.
- **Tenant envelope**: the company, person and request carried by every later background message,
  run, task and event.

## Success Criteria *(mandatory)*

**Done when**:
- From the live `/mcp` address, a request without a token gets the unauthorized answer.
- `TENANCY.md` has the comparison of the three models, the decision and the suite's results.
- The cross-tenant suite passes for a shared-tier and a dedicated-tier company, and no tool accepts a
  company or a person as input.
- In claude.ai and in ChatGPT, two people in different companies each see only their own data, and a
  cross-company request is refused, in `claude.png` and `chatgpt.png`.
- No secret is committed.
- NOTES.md starts with the URL and ends with the Reflection.

### Measurable Outcomes

- **SC-001**: One context, every call. In tests, 100% of tool calls act for the token's company, and 0
  of the 12 tools accept a company or a person as input. Calls with an extra field naming a company
  are refused, 12 of 12 tools.
- **SC-002**: Access ends on the next call. A removed person's next call is refused, and a demoted
  admin's next admin-only call is refused, 2 of 2, with no waiting for the token to run out.
- **SC-003**: Each company reaches only its own database. In tests, 100% of the shared company's
  queries reach the shared database and 100% of the dedicated company's reach its own. The dedicated
  database holds 0 rows of any other company.
- **SC-004**: No attempt crosses the line. The cross-tenant suite runs at least nine kinds of attempt
  (FR-037), in both directions, and 100% of them fail, with 0 rows or settings of the other company
  returned.
- **SC-005**: Settings are per company. 100% of non-admin changes are refused. After an admin's
  change, every answer uses it within 60 seconds in the usual case, and within about 2 minutes at
  worst. With a threshold set, the large mark is on exactly
  the orders at or above it. 100% of amounts carry the company's currency code, and the other
  company's answers don't change.
- **SC-006**: Invitations reach only the right person. A person signed in with the invited email
  joins in one visit to the link. 100% of attempts with another email, an expired link, a replaced
  link or a used link are refused.
- **SC-007**: The names always start with the company. Unit tests show that 100% of keys and object
  names begin with the company's prefix, and that 100% of unsafe parts are refused.
- **SC-008**: The migrations run everywhere. One command brings both tenant databases to the same
  migration list, and a second run applies 0 migrations.
- **SC-009**: The router costs little. While the databases are awake, 95% of tool calls from
  claude.ai answer within 1 second for both tiers, measured on the server.
- **SC-010**: Nothing earlier breaks. Steps 01 to 06 still answer after the deploy, 6 of 6. The tests
  carried over from step 06 pass.
- **SC-011**: Both clients work. In claude.ai and in ChatGPT, two people in different companies each
  see only their own orders, a cross-company request is refused, and a person in two companies picks
  each in turn on the deployed server with no loop, 2 of 2 clients.
- **SC-012**: The records are complete. `TENANCY.md` compares the three models on 6 of 6 criteria and
  holds every item of FR-041. NOTES.md shows which database each company's live queries reached.
- **SC-013**: No secret is in the repository. A scan finds 0 connection strings, passwords or keys.
- **SC-014**: The tools describe themselves truthfully. All 12 tools have annotations that match what
  they do.

## Assumptions

- **The new resources**, created only after the learner's yes:
  - The D1 sign-in database `learn-mcp-step-07-auth`, in eastern North America like step 06's,
    because claude.ai's calls arrive in Ashburn, Virginia.
  - The Neon branches `step-07`, from `step-06`, and `step-07-dev`, from `step-07`, made on
    2026-12-06 after the learner's yes. The project now has 7 of the free plan's 10 branches.
  - The dedicated database: a second database, `tenant_saffron`, on `step-07` and on `step-07-dev`
    (decided in the plan, research R2). A Neon project of its own would give it its own compute, and
    `TENANCY.md` records that as the production choice.
  - Two pooled connections (Hyperdrive configurations) with caching off: the shared database's and
    the dedicated database's.
  - A Workers KV namespace for the cache, `learn-mcp-step-07-cache`.
- **The tiers** are named `shared` and `dedicated`. The enterprise tier is the dedicated one.
- **The dedicated company** is Saffron Retail Group (made up, ID `saffron-retail`), with a made-up
  admin. The seed loads the demo data into its own database. Every other company, including the demo companies and step 06's
  live test company, is shared-tier.
- **Settings**: the currency list is short and fixed (chosen in the plan, PKR first). July is the
  default fiscal year start, as in Pakistan, where Stockroom's customers are. No threshold is set by
  default, so step 06's answers don't change until an admin sets one.
- **Invitations** expire after 48 hours. A person must sign in, or sign up on the server's pages, with
  the invited email before accepting. The link is the only proof, because addresses aren't verified
  (step 04's limit), so `TENANCY.md` tells admins to send it only to the person invited.
- **Roles** stay member and admin. No tool changes a role. The tests demote an admin in the database.
- **Closing a company** is a written runbook in `TENANCY.md`, not a tool: no chat should be able to
  delete a company.
- **Per-company single sign-on** is not built (the learner's choice, 2026-12-06). `TENANCY.md`
  explains how it would work.
- **Step 06's limits carry over**: Neon's owner bypasses the rules, sign-in addresses are not
  verified, and `create_order` has no idempotency key.

## Dependencies

- Step 06's code (commit `1674d9f`, tag `step-06-done`), copied into `step-07-multi-tenancy/` as the
  starting point, and its `step-06` Neon branch.
- The Neon free plan project `learn-mcp`, with room for two more branches and the dedicated database.
- The learner's Cloudflare account, with room for one D1 database, two Hyperdrive configurations and
  one KV namespace.
- `neonctl` and Wrangler, both authorized, as in step 06.
- PostgreSQL 16 or later on the learner's computer, for the tests.
- The Claude and ChatGPT accounts from earlier steps, and made-up test accounts: one in each company,
  and one in both.

## Out of Scope

- **Not chosen:**
  - per-company single sign-on (explained in `TENANCY.md` only)
  - a schema per company (compared, not built)
  - moving a company between tiers
  - closing a company through a tool
  - changing a member's role through a tool
  - sending email, or verifying email addresses
  - converting money between currencies
  - per-company rate limits (step 11's Durable Objects)
- **Never** (README and AGENTS.md):
  - a tool input that names a company or a person
  - a switch-company tool
  - data kept in memory between requests
  - secrets in git, or a connection string in the server's settings
- **The learner's own:**
  - the practice questions and their answers
  - the Reflection
- **Covered in later steps:**
  - search by meaning (step 8)
  - widgets (step 9)
  - per-company skills (step 10)
  - Durable Objects, queues, workflows, tasks and events, which will use this step's helpers (steps
    11 to 15)
  - billing per company (step 20)
