# Feature Specification: Step 09 Generative UI with MCP Apps: Screens in the Chat

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-07
**Status**: Draft
**Input**: User description: "Step 09 of the learn-mcp bootcamp: step-09-generative-ui-mcp-apps (Generative UI with MCP Apps). Copy step 08 into step-09-generative-ui-mcp-apps as its own Worker learn-mcp-step-09 with its own resources (AGENTS.md "Copying a step"). Add React widgets bundled as self-contained ui:// resources with the standard @modelcontextprotocol/ext-apps APIs only (nothing Claude- or ChatGPT-specific): an OrdersTable linked to list_orders, a SalesChart linked to get_sales_summary, and an OrderForm that calls create_order back through the host. A build:widgets script runs before deploy. Tool and widget descriptions let the model pick the table, chart or form from what the user asks, and every tool still returns a text answer behind the screen. Widgets show only the signed-in company's data, and every tool a widget calls re-checks the caller's company. Respect payload size, theming and accessibility. Deploy and test in Claude and ChatGPT. Source: step-09-generative-ui-mcp-apps/README.md (never its practice questions, lines 129-229)."
**Source**: `step-09-generative-ui-mcp-apps/README.md`: Stockroom's ask, Learn first, Why this step
matters, the technology section, What you will learn, What you will build, Key concepts, Outline,
the seven prompts, Testing targets and the Submission checklist. Its Practice questions section was
not read.
**Decisions taken before writing**: none were asked. Where the README leaves a choice, the spec takes
a reasonable default and lists it under Assumptions, so the plan can change it.

## User Scenarios & Testing *(mandatory)*

Stockroom's customers' staff find long text tables hard to read in a chat. In this step the server
gives its answers a face: an orders table, a sales chart and an order form appear inside Claude and
ChatGPT when someone asks, filled only with the signed-in company's data. The model picks the screen
from what the person asked, and a client that shows no screens still gets the whole answer as text.

The people are the same as in step 08: a **member** or an **admin** of a company, working in Claude
or ChatGPT through a connection bound to one company, and the **learner**, Stockroom's FDE, who
builds, tests and deploys the step. Two companies have data: a shared-tier company and Saffron
Retail Group, the dedicated-tier company with its own database.

### User Story 1 - Orders appear as a table (Priority: P1)

A member asks "Show me our latest orders". The orders table appears in the chat with the company's
newest orders, beside the model's text answer. The person reads it at a glance and loads the next
page from the table itself, without typing.

**Why this priority**: The table is the step's first screen (README prompt 4) and the pattern the
other two follow.

**Independent Test**: As a member of the shared-tier company, ask for the latest orders: the table
shows that company's orders, newest first; its button for more adds the next page; the text answer
lists the same orders.

**Acceptance Scenarios**:

1. **Given** a member of a company with orders, **When** they ask for the latest orders, **Then** the
   table shows up to 20 of the company's newest orders, each with its number, date, customer, city,
   number of lines and total in the company's currency, and marks the large ones when the company has
   a sales threshold.
2. **Given** more orders than one page, **When** the person asks the table for more, **Then** the next
   page is added through the same orders tool, with the same filters, and the button goes away on the
   last page.
3. **Given** a question with filters ("orders from customer 12 in November"), **When** the table
   appears, **Then** it shows which filters were used.
4. **Given** no orders in the range, **When** the table appears, **Then** it says there are none, and
   so does the text answer.

---

### User Story 2 - Every screen stays inside its company (Priority: P1)

A screen shows only the signed-in company's data, and every tool a screen calls is checked again for
the caller's company and role, exactly like a call from the model.

**Why this priority**: A cross-tenant leak fails a step outright (SUBMITTING.md rubric), and the
step's checklist has a Tenant isolation item.

**Independent Test**: The cross-tenant suite, extended to the new tool and to calls made the way a
screen makes them, passes for both tiers; the screens' files hold no data.

**Acceptance Scenarios**:

1. **Given** a member of the shared-tier company and a member of Saffron, **When** each opens the same
   screen, **Then** each sees only their own company's orders, totals, customers and products.
2. **Given** an open screen, **When** it calls a tool (more orders, another grouping, a new order),
   **Then** the server takes the company, person and role from that call's own token and checks the
   membership again, as for the model's calls; no tool input names a company or a person.
3. **Given** a person removed from the company, or whose connection expired, while a screen is open,
   **When** the screen calls a tool, **Then** the call is refused as any refused call is, and the screen
   shows the refusal without showing any data.
4. **Given** the three screens, **When** anyone reads their files, **Then** they hold no company data,
   personal data or secret: they are the same for every company, and data arrives only in the
   caller's own tool results.

---

### User Story 3 - Sales appear as a chart (Priority: P2)

A member asks "How did our sales go month by month this year?". A bar chart of revenue appears, by
month, product or customer, with the period's total. The person can switch the grouping inside the
chart.

**Why this priority**: The chart is the second screen (README prompt 5) and the first that calls a
tool back to change what it shows.

**Independent Test**: As a member, ask for sales by month: the bars follow the calendar, labelled in
the company's currency; switching to products shows the biggest first, for the same months.

**Acceptance Scenarios**:

1. **Given** sales by month, **When** the chart appears, **Then** it shows one bar per month in calendar
   order, the period, the total revenue, orders and units, and how many groups were left out.
2. **Given** sales by product or by customer, **When** the chart appears, **Then** the biggest come
   first.
3. **Given** an open chart, **When** the person picks another grouping, **Then** the chart asks the sales
   summary tool again for the same months and redraws.
4. **Given** no sales in the range, **When** the chart appears, **Then** it says so instead of drawing
   empty bars.
5. **Given** a person who can't see the bars, **When** they use a screen reader, **Then** the same
   numbers are available as text.

---

### User Story 4 - Record an order from a form (Priority: P2)

A member says "I want to enter a new order". The order form appears with the company's own customers
and products to choose from. The person picks a customer, adds lines, and sends. The form records the
order through the order tool, shows its number and total, and tells the model, so the conversation
can carry on.

**Why this priority**: The form is the screen that writes, and it shows a screen calling a tool back
through the host (README prompt 5).

**Independent Test**: As a member, open the form, record an order of two lines: exactly one new order
exists, with catalog prices; asking the model "what did I just order?" names it.

**Acceptance Scenarios**:

1. **Given** the form, **When** it opens, **Then** it offers only the company's customers and products,
   with each product's catalog price in the company's currency.
2. **Given** a customer and one to 20 lines, **When** the person sends, **Then** exactly one order is
   recorded through the order tool, under the same rules as a typed request (prices from the catalog,
   quantities from 1 to 1,000, each product once, a date not after today), and the form shows its
   number, lines and total.
3. **Given** a mistake (no customer, no lines, a quantity of 0, a product twice, a future date),
   **When** the person sends, **Then** the form says what to fix before anything is sent; and when the
   server refuses anyway, its message is shown and nothing is saved.
4. **Given** a slow answer, **When** the person clicks send again, **Then** no second order is
   recorded: sending is blocked while a call is in flight and after success.
5. **Given** a recorded order, **When** the person asks the model about it, **Then** the model knows its
   number from the form.

---

### User Story 5 - The model picks the right screen (Priority: P2)

From what the person asks, the model shows the table, the chart, the form, or no screen at all.

**Why this priority**: The screens are fixed and the model selects one per request (book lesson
20.10); a wrong pick hides the right answer.

**Independent Test**: A list of twelve prompts (three per screen, three that need no screen) is tried
in Claude and ChatGPT, and each result is recorded in NOTES.md.

**Acceptance Scenarios**:

1. **Given** a request to list or find orders, **When** the model answers, **Then** it shows the table.
2. **Given** a question about totals, trends or the best products or customers, **When** the model
   answers, **Then** it shows the chart.
3. **Given** a request to enter an order, **When** the model answers, **Then** it shows the form.
4. **Given** a policy question or a question about the schema, **When** the model answers, **Then** no
   screen appears, and the answer is text as in step 08.

---

### User Story 6 - A text answer behind every screen (Priority: P3)

A client that shows no screens, or a screen that fails to load, loses nothing but the picture: every
tool still returns its full text answer and its structured result (book lesson 20.9).

**Why this priority**: The same server has to work in every client, including ones without MCP Apps.

**Independent Test**: A test client with no screen support calls the three tools and gets the same
text and data as in step 08, plus the new form tool's text.

**Acceptance Scenarios**:

1. **Given** a client without screens, **When** it calls the orders or sales tools, **Then** the text
   and the structured result are the same as in step 08.
2. **Given** a client without screens, **When** it calls the form's tool, **Then** the text lists the
   company's customers and products and says how to record an order by asking in words.
3. **Given** every step 08 tool, **When** called as before, **Then** it behaves as before.

---

### User Story 7 - Screens fit the chat (Priority: P3)

The screens follow the host's look, work with a keyboard and a screen reader, and stay small.

**Why this priority**: The README asks for payload size, theming and accessibility, and a screen that
is slow or unreadable is worse than text.

**Independent Test**: Each screen is checked in light and dark themes, with the keyboard only, at a
narrow and a wide chat width, and its file size is checked by the build.

**Acceptance Scenarios**:

1. **Given** a light or a dark host theme, **When** a screen appears, **Then** it follows the theme, and
   text stays readable in both.
2. **Given** the keyboard only, **When** the person uses a screen, **Then** every control can be reached
   and is labelled, the table has headers, and errors and success are announced.
3. **Given** the build, **When** a screen's file grows past its budget, **Then** the build fails and says
   which screen.
4. **Given** a narrow chat, **When** a screen appears, **Then** it stays usable; only the table may
   scroll sideways, inside itself.

---

### User Story 8 - Live in Claude and ChatGPT (Priority: P4)

The learner deploys step 09 as its own server, tests the screens in Claude and ChatGPT, and records
what each client does differently.

**Why this priority**: The step is done only when it works live in both clients (Testing targets and
Submission checklist).

**Independent Test**: The live `/mcp` URL is connected in Claude and ChatGPT as made-up members; each
screen renders and calls back; screenshots are saved.

**Acceptance Scenarios**:

1. **Given** step 08 live and graded, **When** step 09 is deployed, **Then** step 08's server and data
   are unchanged.
2. **Given** Claude and ChatGPT, **When** a made-up member asks for each screen, **Then** the table, the
   chart and the form render with that company's data, the table loads more, the chart switches
   grouping, and the form records an order.
3. **Given** the screenshots, **When** they are committed, **Then** `claude.png` and `chatgpt.png` each
   show a screen rendering in that client, cropped to the chat.
4. **Given** NOTES.md, **When** the step is handed off, **Then** it starts with the live `/mcp` URL and
   holds the test checklist and every difference found between the clients.

---

### Edge Cases

- The client shows no screens, or a screen fails to load: the text answer is complete (Story 6).
- The connection expires or the person is removed while a screen is open: the screen's next call is
  refused and the screen shows the refusal, with no data.
- Two people of a company record orders at the same moment: each gets its own number, as in step 06.
- A product or customer disappears after the form opened: the order tool refuses it by name, and the
  form shows that message.
- A company has more customers or products than the form lists: the form says so and accepts a typed
  customer number or product code.
- Names, cities and product names containing markup or instructions: shown as plain text, never run
  or obeyed.
- The host's theme changes while a screen is open: the screen follows.
- One month, or the most groups allowed, in the chart: both stay readable, with long labels shortened
  and given in full on focus.
- The database is unreachable: the tool's error text is shown in the screen and in the answer.
- The person types an order instead of using the form: the model calls the order tool as in step 08.

## Requirements *(mandatory)*

### Functional Requirements

**Starting the step**

- **FR-001**: Step 09 MUST start as a copy of step 08's code in `step-09-generative-ui-mcp-apps/`,
  following AGENTS.md "Copying a step": its own Worker `learn-mcp-step-09`, its own sign-in database,
  key-value namespace, Neon branches (`step-09` from `step-08`, `step-09-dev` from `step-08-dev`),
  connection configurations for the shared database and Saffron's, and a new sign-in secret. Nothing
  of step 08 may be changed or shared.
- **FR-002**: Before anything new is added, the copy's type check and every step 08 test MUST pass.
- **FR-003**: No secret or connection string may be committed; the example files hold placeholders.

**The screens**

- **FR-004**: The server MUST offer three screens, each a single self-contained file that the server
  itself serves as a UI resource: the orders table, the sales chart and the order form. A screen MUST
  NOT load anything from any other address.
- **FR-005**: `list_orders` MUST point to the orders table, `get_sales_summary` to the sales chart, and
  a new read-only tool, `open_order_form`, to the order form. The two existing tools keep their
  inputs, outputs and text answers.
- **FR-006**: `open_order_form` MUST take no company, person or role, and MUST return the company's
  customers (number, name, city) and products (code, name, category, catalog price), sorted by name,
  at most 100 of each with a count of any left out, the company's currency and today's date (UTC). It
  is read-only, idempotent, and open to every member.
- **FR-007**: Each screen MUST draw only from the tool result the host hands it, and MUST get anything
  more only by calling the server's tools through the host: the table its next page (`list_orders`
  with the cursor and the same filters), the chart another grouping (`get_sales_summary`), the form a
  new order (`create_order`).
- **FR-008**: Every call a screen makes MUST pass the same tenant resolution, membership check and role
  check as a call from the model.
- **FR-009**: The screens MUST NOT contain company data, personal data or secrets, and MUST be the same
  for every company and person.
- **FR-010**: The order form MUST check before sending what it can (a customer, 1 to 20 lines, each
  product once, quantities from 1 to 1,000, a date not after today), send exactly one `create_order`
  call per submit, block sending while a call is in flight and after success, show the server's
  message when it refuses, and after success show the order's number, lines and total and tell the
  model the new order's number.
- **FR-011**: The chart MUST show revenue by month (calendar order), product or customer (biggest
  first), the period, the totals and how many groups were left out; let the person switch the
  grouping; and give the same numbers as text.
- **FR-012**: The table MUST show each order's number, date, customer, city, lines and total in the
  company's currency, mark large orders, show the filters used, load further pages, and say when
  there are no orders.
- **FR-013**: Text from the database MUST appear on every screen as plain text, never as markup.

**Choosing the screen**

- **FR-014**: Each tool's description MUST say which screen it shows and when it fits, so the model
  picks the table, the chart, the form or no screen; NOTES.md MUST list twelve example prompts (three
  per screen, three for no screen) with each client's result.

**A text answer behind every screen**

- **FR-015**: Every tool with a screen MUST still return its full text answer and structured result,
  so a client without screens loses only the picture; every step 08 tool MUST behave as before.

**Fitting the chat**

- **FR-016**: Screens MUST follow the host's light or dark theme, and its fonts and colours when the
  host provides them, with text contrast of at least 4.5 to 1 in both themes.
- **FR-017**: Every control MUST be reachable by keyboard and labelled; the table MUST have headers;
  errors and success MUST be announced to screen readers; colour MUST NOT be the only signal.
- **FR-018**: Each screen's file MUST stay under a size budget set in the plan, and the build MUST fail
  above it; the data for one screen stays one page or one summary, as in step 08.
- **FR-019**: Screens MUST stay usable from a narrow to a wide chat.

**Building, testing and shipping**

- **FR-020**: A `build:widgets` script MUST build the screens, and deploying MUST build them first; the
  tests MUST check that the built screens are served and linked.
- **FR-021**: The screens and the server MUST use only the standard MCP Apps interfaces: nothing that
  works in one client only.
- **FR-022**: A CI workflow for step 09 MUST run the type check, the screen build and the tests
  (the retrieval question set included) on every push that changes the step.
- **FR-023**: With the learner's yes, the step MUST be deployed to the learner's Cloudflare account as
  `learn-mcp-step-09`, and its live `/mcp` MUST work in Claude and ChatGPT.
- **FR-024**: NOTES.md MUST start with the live `/mcp` URL; hold the client test checklist (rendering,
  theming, tool callbacks, error states) and the differences found between clients; say where this
  step sits among fixed, approved-parts and open screens (book lesson 20.10); and end with the
  learner's Reflection.
- **FR-025**: `claude.png` and `chatgpt.png` MUST each show a screen rendering in that client, cropped
  to the chat.

### Key Entities

- **Screen (UI resource)**: a self-contained page the server serves under a `ui://` address, the same
  for everyone; it holds no data of its own.
- **Link from a tool to its screen**: what tells the host which screen to show with a tool's result.
- **Order form data**: the company's customers and products, with prices and currency, that fill the
  form's choices.
- **Host**: Claude or ChatGPT, which renders a screen in a sandbox and passes its tool calls to the
  server over the person's own connection.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In each of Claude and ChatGPT, at least 8 of the 9 screen prompts show the intended
  screen with the signed-in company's data, and none of the 3 no-screen prompts shows a screen.
- **SC-002**: No screen, and no call a screen makes, returns another company's data, in either tier:
  the automated cross-tenant suite and the live check both find zero leaks.
- **SC-003**: A person records a two-line order from the form in under one minute, and repeated clicks
  still create exactly one order.
- **SC-004**: A client without screens gets every fact the screens show, as text.
- **SC-005**: A screen appears within two seconds of the tool's answer on a typical connection, and
  each screen's file stays under its budget.
- **SC-006**: Every action on every screen can be done with the keyboard only, and text contrast is at
  least 4.5 to 1 in both themes.
- **SC-007**: Every step 08 test and every new test pass, and the step's CI run passes.
- **SC-008**: Step 08's live server and data are unchanged after step 09 is deployed.

## Assumptions

- The new tool is called `open_order_form`; it lists at most 100 customers and 100 products, which
  covers the demo companies; past that, the form takes a typed number or code.
- Sending the form is the person's own confirmation of the order, so the form asks no second
  question; confirmations by elicitation come in step 16.
- The chart is a bar chart; the summary tool's months, products and customers are its three groupings.
- The table shows the orders tool's page size (20 by default) and its filters as given by the model.
- The screens are built with React, as AGENTS.md requires from step 9, and with the standard MCP Apps
  SDK; the build, the bundler and the size budget are the plan's choices.
- No new tables or migrations: the screens use the data and tools of step 08.
- Step 09's sign-in database is new, so the made-up people and companies are signed up again on it;
  the business data comes with the Neon branches.
- The learner says yes before any cloud resource is created, any secret is set and any deploy, and
  signs in to Claude, ChatGPT, Cloudflare and Neon themselves.

## Dependencies

- Step 08's code, tests, Neon branches and data.
- The learner's Cloudflare account (Workers, the sign-in database, key-value storage, database
  connections, Workers AI) and Neon project.
- The MCP Apps standard and its SDK, and Claude and ChatGPT rendering MCP Apps (the extensions client
  matrix).

## Out of Scope

- Composing a screen from approved parts (step 19) and open screens the model writes itself.
- Anything that works in one client only, and a separate web app.
- Keeping a screen's state between visits (step 11) and confirmations by elicitation (step 16).
- Screens for policy search, products or company settings: those answers stay text.
- Any change to step 08's tool inputs, outputs or answers.
