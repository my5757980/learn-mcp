# Feature Specification: Step 15 Events: Order and Sales-Target Events for Each Company

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-11
**Status**: Draft
**Input**: User description: "Step 15 of the learn-mcp bootcamp: Events (step-15-events/, feature dir specs/step-15-events/, built from a copy of step-14-tasks). Stockroom's ask: managers want to hear when something happens (a new order, a monthly sales target crossed) instead of asking every hour, through the MCP Events extension (io.modelcontextprotocol/events, Beta, delivery by poll, push or webhook). Two events: order.created (order ID, total, customer name; never full personal data) and sales.threshold_reached (month, total, threshold; a configurable monthly threshold per company). Clients subscribe per company; subscriptions and the last threshold sent live in Durable Object state (per user in UserState, or one object per company: decide and explain in NOTES.md). Each event is written to an outbox table in the same transaction as the change that caused it (transactional outbox), then published through a Queue so a slow client never blocks create_order, a failed send after commit never loses an event, and a rolled-back order never sends one. Every event carries the tenant envelope and a unique ID, so a duplicate delivery is ignored; events reach only subscribers in the same company. Webhook URLs, if used, are checked by the server: https only, no private or local hosts, no redirects followed. A list_recent_events tool returns the same events for clients without the extension (as of the client matrix, Claude lists no Events support and ChatGPT webhook only). Show how an event can lead the model to start a report task or show a widget. Tests: one company never receives another company's events or subscriptions, and a duplicate delivery is ignored. Deployed as learn-mcp-step-15 with its own resources; live checks in claude.ai and ChatGPT with screenshots, or a support note where the extension isn't supported. Never read or answer the README's practice questions."
**Source**: `step-15-events/README.md`. Read: the summary, Stockroom's ask, the support note, Learn
first, Why this step matters, the technology section, What you will learn, What you will build, Key
concepts, Outline, Prerequisites, the six prompts, Testing targets, the Submission checklist and
References. Not read: the Practice questions (lines 118 to 218, never opened).
**Decisions taken before writing**: none were asked; the learner leaves choices within the
requirements to Claude. Where the README leaves a choice, the spec takes a reasonable default and
lists it under Assumptions, so the plan can change it. The two choices the README leaves to the plan
(which delivery modes, and where subscriptions live) are recorded as open for the plan.

## User Scenarios & Testing *(mandatory)*

Up to step 14, the model learns about the business only when someone asks: a manager who wants to
know about new orders, or whether this month's target has been reached, has to ask again and again.
The MCP Events extension lets the server tell the client when something happens. It is a Beta
extension with three ways to deliver an event: the client polls, the server pushes, or the server
calls a webhook. Client support is still thin, so every event can also be read with a plain tool.

So in this step the sales server gets two events. When an order is placed, the company's subscribers
hear `order.created`, with the order's number, total and customer name, and nothing more about the
customer. When a month's sales first reach the company's monthly target, they hear
`sales.threshold_reached`, with the month, the total and the target. An event is recorded together
with the change that caused it, so an order that is rolled back never sends one, and an event is never
lost once its order is saved. Events are delivered in the background, so placing an order is never
slowed by a slow listener.

The people are the same as in step 14:

- An **admin** of a company, who may set the company's monthly target and approve reports, working in
  Claude or ChatGPT through a connection bound to one company.
- A **member**, who may place orders, subscribe to events and read them.
- The **learner**, Stockroom's FDE, who builds, tests and deploys the step.

Two companies have data: a shared-tier company and Saffron Retail Group, the dedicated-tier company
with its own database. Events work the same way in both, and never cross between them.

### User Story 1 - A subscriber hears about a new order (Priority: P1)

A member subscribes to `order.created` for their company. Someone in the company places an order. The
subscriber receives an `order.created` event with the order's number, total and customer name, and an
event ID.

**Why this priority**: this is Stockroom's ask: hear about new orders instead of asking every hour.

**Independent Test**: subscribe as a member, place an order as another member of the same company, and
receive one `order.created` event for it, with the order's number, total, customer name and an event
ID, and no other customer details.

**Acceptance Scenarios**:

1. **Given** a member subscribed to `order.created`, **When** an order is placed in their company,
   **Then** they receive one event naming the order's number, its total and the customer's name.
2. **Given** that event, **When** its content is examined, **Then** it holds no customer email, phone
   or address, and no order lines.
3. **Given** a member not subscribed, **When** an order is placed, **Then** nothing is delivered to
   them, though the event can still be read with the fallback tool.
4. **Given** a subscriber, **When** they unsubscribe and an order is placed, **Then** nothing is
   delivered to them.

---

### User Story 2 - A subscriber hears when the month's sales reach the target (Priority: P1)

An admin sets the company's monthly sales target: the monthly revenue target in the company's
playbook (step 10). When an order takes this month's total sales to or above the target for the first
time, subscribers receive `sales.threshold_reached` with the month, the
month's total and the target. It is sent once for that month and target, not again for every order
after it.

**Why this priority**: the second half of Stockroom's ask: hear when a monthly target is crossed.

**Independent Test**: set a target just above the month's sales, place an order that crosses it, and
receive one `sales.threshold_reached` event; place another order the same month and receive no second
one.

**Acceptance Scenarios**:

1. **Given** a target the month's sales are below, **When** an order takes the month to or above it,
   **Then** subscribers receive one event with the month, the month's total and the target.
2. **Given** the event was sent for this month and target, **When** more orders arrive the same month,
   **Then** no second event is sent.
3. **Given** the event was sent, **When** an admin raises the target above the month's sales and a later
   order crosses the new target, **Then** one event is sent for the new target.
4. **Given** a new month, **When** its sales reach the target, **Then** one event is sent for that
   month.
5. **Given** a company with no target set, **When** orders arrive, **Then** no threshold event is sent.
6. **Given** a member, **When** they try to set the target, **Then** they are refused, because only an
   admin may.

---

### User Story 3 - Events are never lost, never sent for a change that didn't happen, and never slow an order (Priority: P1)

An event is recorded in the same unit of work as the change that caused it, then delivered in the
background. If the order fails and is rolled back, no event exists. If delivery fails after the order
is saved, the event is delivered later. Placing an order takes about as long as before.

**Why this priority**: the README's transactional outbox: without it, events are lost or invented.

**Independent Test**: place an order whose save fails after the event would have been written: no
event exists. Make delivery fail once after an order is saved: the event is delivered on a later try.
Compare the time to place an order with step 14.

**Acceptance Scenarios**:

1. **Given** an order that fails and is rolled back, **When** events are read, **Then** there is no
   event for it.
2. **Given** an order saved, **When** the first delivery attempt fails, **Then** the event is delivered
   on a later attempt, and recorded as delivered once.
3. **Given** a slow or failing listener, **When** an order is placed, **Then** the order is confirmed
   without waiting for any delivery.
4. **Given** repeated failures, **When** the attempts run out, **Then** the event is set aside with the
   reason, and it can still be read with the fallback tool.

---

### User Story 4 - A duplicate delivery does no harm (Priority: P1)

Background delivery may handle the same event twice. Every event carries a unique ID; the server
delivers each event to each subscriber at most once, and a client that does receive a copy can tell it
from the ID.

**Why this priority**: the README's test "a duplicate delivery is ignored".

**Independent Test**: handle the same event twice in the background: each subscriber gets it once, and
the event's ID is the same in every place it appears.

**Acceptance Scenarios**:

1. **Given** an event handled twice, **When** delivery runs, **Then** each subscriber receives it once.
2. **Given** an event, **When** it is read through delivery and through the fallback tool, **Then** it
   has the same ID in both.

---

### User Story 5 - Events stay inside their company (Priority: P1)

A subscription belongs to one person in one company, taken from their connection, never from what
they type. Events reach only subscribers of the company where the change happened, and the fallback
tool lists only the caller's company's events.

**Why this priority**: a cross-tenant leak fails a step outright (the bootcamp's rubric), and the
README's checklist item: events and subscriptions never cross companies.

**Independent Test**: subscribe in each company (one in each tier), place orders in both, and check that
each subscriber receives only their own company's events; try to read, subscribe to or unsubscribe
from another company's events by every input the tools accept: each attempt fails without saying
whether the other company exists.

**Acceptance Scenarios**:

1. **Given** subscribers in two companies, **When** an order is placed in one, **Then** only that
   company's subscribers receive it.
2. **Given** a member, **When** they list recent events, **Then** they see only their company's.
3. **Given** a member, **When** they name another company, another person or another subscription in
   any input, **Then** nothing of the other company is read or changed, and the answer is the same as
   for something that doesn't exist.
4. **Given** a subscriber who is removed from the company, **When** an event is delivered, **Then** they
   no longer receive it.

---

### User Story 6 - Clients without Events read the same events with a tool (Priority: P2)

In a client that doesn't support the extension, a member asks what has happened, and the model calls
`list_recent_events`, which returns the company's recent events, newest first, with the same IDs and
content as delivered events.

**Why this priority**: the README keeps this fallback; Claude lists no Events support yet, and ChatGPT
only webhooks.

**Independent Test**: place an order and cross the target, then call `list_recent_events`: both
events are listed, newest first, with their IDs.

**Acceptance Scenarios**:

1. **Given** recent events, **When** a member lists them, **Then** they are returned newest first, a
   page at a time, with each event's ID, type, time and content.
2. **Given** a filter by event type, **When** a member lists events, **Then** only that type is
   returned.
3. **Given** an event older than the time events are kept, **When** events are listed, **Then** it is
   not returned.

---

### User Story 7 - An event leads to the next step (Priority: P2)

An event tells the model what it can do next: after `sales.threshold_reached` it can start a report
task for that month or show the sales chart; after `order.created` it can show the order. NOTES.md
records an example flow.

**Why this priority**: the README's step "connect to tasks and widgets".

**Independent Test**: from a threshold event (delivered or listed), ask the model what to do: it can
start a sales report for that month or open the sales chart, with the month from the event.

**Acceptance Scenarios**:

1. **Given** a threshold event, **When** the model reads it, **Then** it has the month it needs to
   start a report or open the chart.
2. **Given** an order event, **When** the model reads it, **Then** it has the order's number to show the
   order.

---

### User Story 8 - Live in Claude and ChatGPT (Priority: P3)

The learner deploys the step and, in each client, triggers each event and confirms it arrived: through
the extension where the client supports it, or through `list_recent_events` and a support note where it
doesn't.

**Why this priority**: it proves the work outside the tests, after everything else is built.

**Independent Test**: in each client, place an order and cross the target, then see both events
arrive, by the extension or by the fallback tool.

**Acceptance Scenarios**:

1. **Given** the deployed server, **When** an order is placed in a client, **Then** its event can be
   seen there, by the extension or by the fallback tool.
2. **Given** a client without the extension, **When** the learner checks, **Then** NOTES.md records the
   support status from the client support matrix, with the date.

---

### Edge Cases

- An order is placed by the draft tools (step 11) instead of `create_order`: it is still an order
  placed by a person, and it sends `order.created`.
- Orders arrive by a bulk import (step 12): they count toward the month's total, so they can cross the
  target, but they send no `order.created` each, so an import of thousands of rows doesn't flood
  subscribers.
- Two orders cross the target at the same moment: one threshold event is sent for that month and
  target.
- An order is cancelled or changed later: the threshold event already sent is not taken back.
- An order dated in an earlier month counts toward that month's sales, but raises no threshold event:
  the event is news about the current month.
- The target is lowered below the month's sales: the next order that month sends the event for the new
  target, once.
- A customer's name contains text that reads like an instruction: the event carries it as data, short
  and marked as data, never as an instruction.
- A subscriber subscribes twice: they hold one subscription and receive each event once.
- A subscriber is demoted from admin to member: they keep receiving events, since members may.
- A subscriber is removed: no further event reaches them, even one already waiting to be delivered.
- A webhook address (if webhooks are offered) is plain http, a local or private address, or redirects:
  it is refused when given, and no event is sent there.
- A webhook stops answering: delivery is retried a limited number of times, then the event is set aside,
  and the order is unaffected.
- The fallback tool is asked for many events: it returns a page and says how to get the next.
- A company's dedicated database is unreachable when an order would be placed: the order fails as
  before, and no event exists.

## Requirements *(mandatory)*

### Functional Requirements

**Setting up the step**

- **FR-001**: Step 15 MUST start as a copy of step 14's code in `step-15-events/`, following AGENTS.md
  "Copying a step": its own server (`learn-mcp-step-15`), sign-in database, cache, Neon branch
  `step-15` made from `step-14`, database connections for the shared database and Saffron's, its own
  Durable Object namespace, queues and Workflow (named for step 15). Earlier steps keep their own
  resources and keep working.
- **FR-002**: Before anything new is added, the copy's type checks and every step 14 test MUST pass.
- **FR-003**: No secret or connection string may be committed; the example files hold placeholders.

**The events**

- **FR-004**: The server MUST support the MCP Events extension (`io.modelcontextprotocol/events`) for
  clients that use it, and declare the two events it offers: `order.created` and
  `sales.threshold_reached`, each with a description and the shape of its content.
- **FR-005**: `order.created` MUST carry the order's number, its total with currency, the customer's
  name, the time it was placed, and nothing more about the customer.
- **FR-006**: `sales.threshold_reached` MUST carry the month, the month's total sales with currency,
  the target, and the time it was reached.
- **FR-007**: Every event MUST carry a unique ID, its type, its company and the time it happened. Its
  content MUST be small, carry IDs rather than full records, and hold no personal data beyond the
  customer's name.
- **FR-008**: Text in an event that came from people (the customer's name) MUST be carried as data,
  limited in length, and the event's description MUST say it is data, not instructions.

**Raising events**

- **FR-009**: An order placed by a person (by `create_order` or by submitting a draft) MUST raise
  `order.created`, recorded in the same unit of work as the order: if the order is rolled back, no
  event exists; if the order is saved, the event is saved.
- **FR-010**: Each company's monthly sales target MUST be the monthly revenue target of its playbook
  (step 10), which only an admin may set or clear. A company starts with none. (Decided while planning:
  the company setting `sales_threshold` is the per-order "large order" line, not a monthly target.)
- **FR-011**: When a change that adds orders (an order placed by a person, or a bulk import's batch)
  takes the current month's (UTC) total sales to or above the target for the first time for that month
  and target,
  `sales.threshold_reached` MUST be raised in the same unit of work as that change. It MUST be raised at
  most once per company, month and target, even when two changes cross it at once.
- **FR-012**: Bulk imports MUST NOT raise `order.created` for each order.

**Delivery**

- **FR-013**: Events MUST be delivered in the background, so placing an order never waits for a
  delivery. A delivery that fails MUST be retried a limited number of times (decided while planning:
  5 tries over about 7.5 minutes); an event whose attempts run out MUST be set aside with the reason,
  and stay readable with the fallback tool.
- **FR-014**: Each event MUST be delivered to each subscriber at most once, however many times the
  background work handles it.
- **FR-015**: The server MUST offer the extension's delivery modes that suit it, chosen in the plan from
  the extension's docs (the README asks to plan for poll, push and webhook) with the reasons recorded.
  If it offers webhooks, it MUST check each address itself when given and before each send: https only,
  a host that is not a private, local or otherwise internal address, and no redirects followed.
  (Decided while planning: poll and webhook are offered; push is refused as unsupported.)
- **FR-016**: Each delivery MUST go only to people who are members of the company at that moment; a
  removed subscriber gets nothing more, and the removal clears their subscriptions.

**Subscriptions**

- **FR-017**: A member MUST be able to subscribe to and unsubscribe from either event for their own
  company. The company and the person MUST come from the verified connection, never from input.
- **FR-018**: A subscription MUST be held once per person and event, however many times they
  subscribe.
- **FR-019**: Where subscriptions and the threshold state live (each person's own state, or one place
  per company) MUST be decided in the plan, and the trade-off explained in NOTES.md. (Decided while
  planning: subscriptions live in each person's own state; the record of which month and target
  already raised an event is kept with the events, in the same unit of work as the order.)

**The company boundary**

- **FR-020**: Events MUST reach only subscribers in the company where the change happened. Reading,
  subscribing and unsubscribing MUST be limited to the caller's company, and a reference to another
  company's event or subscription MUST get the same answer as one that doesn't exist.
- **FR-021**: Every event, background message and delivery MUST carry the tenant envelope (company,
  person, request), and the background work MUST re-check it before reading or sending anything.
- **FR-022**: Any read or listing whose result depends on the caller MUST be marked private, so no
  shared cache hands one company's events to another.

**The fallback**

- **FR-023**: A read-only tool, `list_recent_events`, MUST return the caller's company's recent events,
  newest first, a page at a time, optionally of one type, with the same IDs and content as delivered
  events. Events MUST be kept at least 7 days.
- **FR-024**: Everything from step 14 MUST keep working, including tasks, the TaskStatus screen and the
  step 13 report tools.

**Next steps from an event**

- **FR-025**: Each event's description MUST say what the model can do next (for a threshold event,
  start a sales report task for that month or show the sales chart; for an order event, show the
  order), and NOTES.md MUST record one example flow from an event to a report task or a screen.

**Proof**

- **FR-026**: Automated tests MUST show, for both tiers:
  - an order placed raises one `order.created` with the right content, and a rolled-back order raises
    none;
  - crossing the target raises one `sales.threshold_reached`, and later orders the same month raise no
    second one; a new target or a new month raises one again;
  - only an admin may set the target;
  - a delivery that fails is retried, and an event handled twice reaches each subscriber once;
  - a removed subscriber receives nothing more;
  - subscribers receive only their own company's events, and the fallback tool lists only the caller's
    company's;
  - if webhooks are offered, unsafe addresses are refused;
  - the cross-tenant suite still passes, with new attempts for events and subscriptions.
- **FR-027**: The step MUST have its own CI workflow, as step 14 does.

**Live**

- **FR-028**: The step MUST be deployed as its own server and checked in claude.ai and in ChatGPT: each
  event is triggered and seen to arrive, by the extension where the client supports it, or by the
  fallback tool, with NOTES.md recording the support status from the client support matrix, with the
  date. `claude.png` and `chatgpt.png` show this, cropped of anything private.
- **FR-029**: NOTES.md MUST start with the live `/mcp` URL and cover: the two events and their content;
  how an event is recorded with its change and then delivered; duplicates; the delivery modes offered
  and why; where subscriptions live and the trade-off; the company boundary; the fallback tool; the
  example flow to a task or a screen; each client's support for Events, with the date; the live checks;
  the known limits; the submission checklist; the project defence link (a milestone step); and the
  learner's Reflection last.

### Key Entities

- **Event**: something that happened in a company: its ID, type (`order.created` or
  `sales.threshold_reached`), company, the person and request behind it, the time, and its small
  content. Kept at least 7 days.
- **Outbox entry**: an event waiting to be delivered, saved with the change that caused it; it records
  whether it has been handed to delivery.
- **Subscription**: one person's wish to hear one event type in their company, and how to reach them.
- **Delivery**: one event sent to one subscriber, recorded once, with its attempts and outcome.
- **Monthly target**: the playbook's monthly revenue target, set by an admin. The record of which
  month and target already raised a threshold event is kept with the events.

## Success Criteria *(mandatory)*

**Done when**: step 15 is live as its own server, both events are triggered and seen to arrive in each
client (by the extension or the fallback tool, with a support note), and every test, including the
cross-tenant suite, passes.

### Measurable Outcomes

- **SC-001**: A subscriber can see an `order.created` event within 30 seconds of the order being
  placed.
- **SC-002**: Placing an order takes no more than 1 second longer than in step 14.
- **SC-003**: 0 events exist for rolled-back orders, and 0 events are lost for saved orders, in the
  tested failure cases.
- **SC-004**: Each tested event reaches each subscriber exactly once, even when the background work
  handles it twice.
- **SC-005**: Crossing the target raises exactly one threshold event per company, month and target in
  100% of tested runs, including two orders crossing it at once.
- **SC-006**: 0 events or subscriptions cross between companies in the cross-tenant suite.
- **SC-007**: In a client without the extension, both events can be read with the fallback tool within
  30 seconds of being raised.
- **SC-008**: The screenshots show an event received in each client, by the extension or the fallback
  tool, or the support note.

## Assumptions

- Any member may subscribe to either event and read recent events; only an admin sets the target.
- The monthly target is the playbook's monthly revenue target, one amount per company in its currency,
  compared with the current month's total sales from the same orders the sales summary counts.
- Orders placed by a person (one at a time, or a draft submitted) raise `order.created`; bulk imports
  raise only the threshold event, to avoid flooding.
- Events are kept 30 days; the fallback tool returns 20 a page by default, up to 50.
- Delivery is tried 5 times in all, over about 7.5 minutes, before an event is set aside.
- A threshold event is not taken back when orders are cancelled later.

## Dependencies

- Step 14's code and live setup (the second Neon project `learn-mcp-2`, the second Cloudflare account).
- The MCP Events extension docs and the client support matrix, read at plan time.
- The step 11 per-person state, the step 12 queues and the step 07 tenant module.

## Out of Scope

- Events other than the two named, and events for other people's actions outside a company.
- Email, Slack or other notifications outside MCP.
- Taking back or editing an event once raised.
- Webhook delivery to clients that don't give a webhook address.
