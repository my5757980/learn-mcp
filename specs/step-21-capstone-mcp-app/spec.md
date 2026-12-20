# Feature Specification: Step 21, Capstone: Stockroom Inventory

**Feature folder**: `step-21-capstone-mcp-app/`
**Created**: 2026-12-17
**Input**: the step 21 README (Stockroom's ask, the requirements table, the prompts, the submission
checklist)

> Stockroom's sales assistant is selling, and its customers now want inventory and purchasing too. This
> time Stockroom hands over a brief instead of prompts.

**Done when**: a shop's staff and manager can, from Claude and from ChatGPT, see their own company's
stock, order what is low, have the order approved, receive it and see the stock go up, and nobody from
another company can see or change any of it.

## Who it is for

A small shop, distributor or retailer: a few hundred products, one to ten people, a handful of suppliers
reached by phone and WhatsApp, and stock kept in a notebook or in someone's head. They already use Claude
or ChatGPT on a phone or a computer. They write in English, Urdu or Roman Urdu.

A real shopkeeper is the client for this step. The interview (`CLIENT.md`) confirms or changes what is
marked **(to confirm)** below. Their name stays out of this repository until they say it may be used.

## Starting point

Step 20's server: sign-in with companies and roles in D1, business data in Neon under row-level security,
confirmations, audit log, MCP Apps screens, tests in the Workers runtime. The sales product itself isn't
carried over: no sales table, tool or screen stays.

## User stories

### US1, A new product on its own resources (P1)

The learner copies step 20 into `step-21-capstone-mcp-app/`, renames the Worker to `learn-mcp-step-21`,
and then takes out everything that was about sales. The product has its own D1 database, its own Neon
project and its own secrets, for staging and for production.

### US2, A company with staff and managers (P1)

A person signs up and gets a company of their own, as its manager. They name it, set its currency and the
largest order that needs no approval, and invite their staff with a link. Staff run the stockroom.
Managers also keep the catalog, the suppliers, the approvals and the people.

### US3, Knowing what is in stock (P1)

Anyone in the company asks what is in stock, what is low or what has run out, and sees it as a table. They
record what was sold, used, damaged or returned, or they count the shelves once a week: a count is enough,
because the app works out what went since the last one. Nothing recorded is ever changed or deleted.

### US4, Suppliers and their prices (P1)

The company keeps its suppliers with their phone, delivery time, minimum order and payment terms, and what
each one charges for each product.

### US5, A purchase order from start to finish (P1)

Staff ask what to reorder, and a form opens with the low products and a suggested quantity for each. They
make the order. Above the company's limit it waits for a manager, who approves it on a form that says what
will happen. The order is sent by the person, with a WhatsApp message the app writes for them. When the goods
come, they are received against the order, all at once or in parts, and the stock goes up.

### US6, The right screen for the question (P1)

The model picks the screen from what the person wants: the stock table, the reorder form, the
purchase-order card, or a dashboard made of the parts that answer the question. Every screen's numbers are
in the text answer too.

### US7, The shop's way of working, Extra 1: know-how (P2)

A `weekly-reorder-review` skill leads the model through the weekly check: what is low, what is late, one
order per supplier, and why. A company's own playbook (its reorder rules and who approves) is served only to
that company.

### US8, Long lists in one go, Extra 2: background work (P2)

A manager gives a list (the first catalog, a supplier's new prices, a stock count) as CSV, or as a photo
that the model reads into CSV. The app works through it in the background and reports every row that failed
and why.

### US9, Safe against attack (P1)

Notes, names and reasons typed by people or suppliers are data, never instructions. Each tool needs the
least access that does its job, and an action that commits money or removes access asks the person first.

### US10, Proven, watched and released with care (P1)

Every rule has a test. Every call leaves a log line and a trace. A change goes to staging first, is checked
there, and reaches production after a person approves, with one command to go back.

### US11, A product with a price and a client (P1)

`NOTES.md` holds the architecture, the setup for a new client, the limits, the demo script, the evaluation
and the price. `CLIENT.md` holds the interview, the proposal, the price with its costs, the live demo's
feedback and five acceptance tests in the client's words.

### US12, Right by the client's own measure (P1)

The client's acceptance tests become questions with a right answer, and the learner works each answer out from the
stock rows, without the server. Before a release the app's answers are compared with them. An agent then opens the app
in a real browser, asks the questions that show a screen, and keeps what it saw. (Added on 2026-12-20, when the
bootcamp asked for verification at four levels.)

## Functional requirements

### Companies, people and access

- **FR-001** The company comes only from the verified token, chosen when the person connects. No tool,
  resource or skill takes a company's or a person's ID.
- **FR-002** There are two roles, `staff` and `manager`. The role is read from the database on every
  request. A role that isn't one of the two grants nothing.
- **FR-003** There are three scopes: `inventory:read`, `inventory:write` and `company:manage`. Each tool
  names the ones it needs, and a tool without an entry can't be called.
- **FR-004** A person may make 120 calls a minute, and 30 changes a minute.
- **FR-005** A company has a name, a currency (a label: nothing is converted) and an **approval limit**:
  an order whose total is above it waits for a manager. The limit starts at 0, so every order waits until a
  manager sets another one. **(to confirm: the client's amount)**
- **FR-006** A manager invites people with a link that works for 48 hours, lists them and removes them. The
  server sends no email. A removed person is refused on their next call.

### Products and stock

- **FR-007** A product has a code, a name, a unit, a category, other names people use for it (such as
  "cheeni" for sugar), a reorder level and a target level. A code is made when none is given. A product is
  never deleted: it is retired, and can come back.
- **FR-008** Stock on hand is the sum of the product's movements. It is never stored on its own, so it can't
  disagree with its history.
- **FR-009** A movement is one of: opening stock, bought without an order, returned by a customer (in);
  sold, used, damaged, lost, returned to the supplier (out); received against an order; or the difference
  found by a count. Movements are only ever added.
- **FR-010** Stock can't go below zero, even when two people record at the same moment. The refusal says how
  much there is and suggests a count.
- **FR-011** A count records what was found and works out the difference itself. A count that finds no
  difference is recorded too, so the last count's date is known.
- **FR-012** Units that come in pieces take whole numbers. Kilograms, litres and metres take up to three
  decimals.
- **FR-013** A product is **low** at or below its reorder level, and **out** at zero. How fast it is used is
  worked out from the last 28 days, and from that about how many days are left.

### Suppliers

- **FR-014** A supplier has a name, a WhatsApp phone number with its country code, a delivery time in days, a
  minimum order, payment days and notes. A supplier can be retired.
- **FR-015** What a supplier charges for a product is one price per pair, changed by managers only.

### Purchase orders

- **FR-016** An order is for one supplier and 1 to 50 products, each once, with the price taken from the
  supplier's saved prices unless the person gives another.
- **FR-017** An order waits for approval when its total is above the approval limit, or when a price on it is
  not the supplier's saved one. So nobody gets under the limit by typing a lower price.
- **FR-018** Its states: `waiting_for_approval`, `approved`, `sent`, `partly_received`, `received`,
  `cancelled`. Every change is kept with who made it, when and why. An order is never edited: it is cancelled
  and made again.
- **FR-019** Only a manager approves or cancels, and the app asks them to confirm first.
- **FR-020** An approved order comes with a ready WhatsApp message. The person opens and sends it. The server
  never says that it sent anything.
- **FR-021** A delivery is recorded against its order with a number of its own (1, 2, 3). Sending the same
  delivery twice records it once. More than what is still expected is refused.
- **FR-022** Receiving adds the stock and moves the order in one step: both happen or neither does.
- **FR-023** Cancelling an order that has partly arrived keeps what arrived and stops expecting the rest.
- **FR-024** The suggestion for a product is its target level, less what is in stock and less what is on open
  orders, so the same thing isn't ordered twice.

### Screens

- **FR-025** Four screens: the stock table, the reorder form, the purchase-order card and the dashboard. Each
  works in light and dark, at 320 pixels, with a keyboard and with a screen reader.
- **FR-026** The dashboard is made of parts the model chooses, 1 to 6 of them, in the order to show them. The
  model never writes markup.
- **FR-027** A screen calls the same tools as the model, as the signed-in person, and is checked the same way.

### Extra 1: know-how

- **FR-028** The skill `weekly-reorder-review` is the same for every company. The skill `company-playbook` is
  built on each request from the caller's company's own rows, which only its managers change.
- **FR-029** Where a client has no skills (ChatGPT today), `get_company` gives the same playbook, and the
  tools' own descriptions are enough to do the review.

### Extra 2: background work

- **FR-030** An import takes up to 1,000 rows of products, of one supplier's prices, or of a stock count. It
  asks first, saying how many rows it will try.
- **FR-031** Rows are worked through in pieces on a queue. A piece that is delivered twice changes nothing
  twice. A row that can't be used is reported with its line number and its reason, and doesn't stop the
  others. A piece that keeps failing ends in a dead-letter queue and is reported.
- **FR-032** Before each piece the importer's membership and role are read again. If they lost either, the
  import stops there and says why.

### Security

- **FR-033** Approving or cancelling an order, inviting or removing a person, importing, changing the playbook
  and raising the approval limit ask for a confirmation that is sealed, tied to the company, the person, the
  tool and its arguments, good for five minutes, and used once. A client without forms gets the same in two
  calls.
- **FR-034** Every tool call is logged with who, what, when, how long and how it ended, and never with its
  arguments, its results, a name or an email.
- **FR-035** The connector's database role can't bypass row-level security, can't empty a table, and can
  change only the columns a tool changes. The migration refuses to run if that isn't so.

### Releases

- **FR-036** Staging and production have their own Worker, databases, queue and secrets, and nothing in
  common.
- **FR-037** On every push, the architecture check, the typecheck, the tests and both builds run. From main,
  the same build goes to staging, is checked there, and goes to production after a person approves.
- **FR-038** One command puts the version before back.

### Verification

- **FR-039** `VERIFICATION.md` covers four levels for the commit it names: the source code's checks, the tests and the
  prompts, the running app on staging in a real browser, and its answers against the learner's. It says what failed,
  what changed because of it, and what it doesn't prove.
- **FR-040** `verification/oracle.md` has a case for each acceptance test that has a right answer, and one case that must
  not match. Each says who asks, the answer, and how the learner worked it out. `npm run oracle:staging` asks the server
  nothing until every answer is there, compares the tools' structured results with them exactly, and ends with an error
  when one is off.
- **FR-041** In the browser the learner signs in the made-up people, and the agent types no password. After a mismatch
  no code changes until the learner has read it and decided which side is wrong.

## Success criteria

- **SC-001** All tests, the typecheck and the architecture check pass from a fresh clone, on an empty
  PostgreSQL 16, with no secret.
- **SC-002** The cross-tenant suite covers every tool that takes a number or a code, every table, the skill
  and the import's messages, and passes live on staging and on production.
- **SC-003** `/mcp` works in claude.ai and in ChatGPT. `claude.png` and `chatgpt.png` show at least three
  different screens, each chosen from what the person asked.
- **SC-004** Of the 25 prompts, at least 23 get the expected tool and screen in each client tried.
- **SC-005** One change goes from a push to production through staging and an approval, and one rollback is
  tried.
- **SC-006** The client's five acceptance tests are marked passed or failed by the client.
- **SC-007** `NOTES.md` starts with the live `/mcp` URL and ends with the learner's Reflection.
- **SC-008** For the commit that is tagged, every case comes out as it should on staging, and each screen in the browser
  shows the same numbers as the oracle.

## Constraints

- Free plans only: Cloudflare account 4 (it already holds step 20) and Neon. No paid resource.
- Secrets and Hyperdrive passwords are set by the learner in their own terminal.
- One test run at a time on this computer (4 GB of memory); CI runs the whole suite.
- Bootcamp-owned files stay unchanged.

## Out of scope

- Selling: invoices, customers, receipts and tills. (Stockroom's sales assistant does that.)
- Accounting: payments to suppliers, tax and average costs. Stock is valued at the supplier's current price.
- Several warehouses, batches, expiry dates, barcodes and unit conversions (a carton is its own unit).
- Sending anything by itself: no email, no WhatsApp API, no reminder at night.
- Editing an order after it is made.
