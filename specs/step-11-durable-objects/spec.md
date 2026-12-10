# Feature Specification: Step 11 Per-User State with Durable Objects: Draft Orders and an Exact Rate Limit

**Feature Branch**: `main` (no feature branch; constitution, Spec-Driven Workflow)
**Created**: 2026-12-08
**Status**: Draft
**Input**: User description: "Step 11 of the learn-mcp bootcamp: step-11-durable-objects (Per-User State with Durable Objects). Copy step 10 into step-11-durable-objects as its own Worker learn-mcp-step-11 with its own resources (AGENTS.md "Copying a step"). Add a UserState Durable Object, bound in the same Worker that serves /mcp, one per signed-in user and company, named only with the step 7 tenantObjectName helper (org:<orgId>:user:<userId>) from the verified token, never from tool input; the /mcp handler stays stateless (createMcpHandler), unlike the old McpAgent pattern of one Durable Object per MCP session. The object holds a draft order and a rate-limit counter. New tools add_to_draft, view_draft, clear_draft and submit_draft build an order over several calls; submit_draft validates the draft, creates the order in Neon with the existing create_order logic, and clears the draft only after the order is saved, with the right tool annotations. Every write tool checks a per-user limit of at most 20 write-tool calls per minute first, and when it is exceeded returns a clear, recoverable error that tells the model when to try again. An alarm clears a draft left untouched for 24 hours. Tests: two users with the same user ID in different companies never share an object; the limit holds under truly simultaneous calls; the cross-tenant suite still passes. Deploy, then test in claude.ai and ChatGPT: build a draft order over several messages, submit it, and trigger the rate limit (some clients run "parallel" calls one after another while the limit refills, so ask for enough calls to pass it at that pace); show where to see the Durable Object in the Cloudflare dashboard. Screenshots claude.png and chatgpt.png show a draft built over several messages and submitted, plus the rate-limit error."
**Source**: `step-11-durable-objects/README.md`. Read: Stockroom's ask, Learn first, Why this step
matters, the technology section, What you will learn, What you will build, Key concepts, Outline,
the seven prompts, Testing targets and the Submission checklist. Not read: the Practice questions.
**Decisions taken before writing**: none were asked. Where the README leaves a choice, the spec takes
a reasonable default and lists it under Assumptions, so the plan can change it.

## User Scenarios & Testing *(mandatory)*

Stockroom's reps build an order over several messages: "start an order for Al Noor Traders", "add 40
of P-03", "make the P-01 line 25", "send it". And one customer's script once hammered the write
tools. So in this step the server keeps two kinds of small, exact state for each person:

- **A draft order** that survives between messages until it is sent or cleared.
- **A count of their recent changes**, so no person can make more than 20 changes a minute.

Neither belongs in the business database (a draft isn't an order yet, and a count lives for a
minute), and neither can be a little out of date. Each person gets their own small store, which every
copy of the server reaches by the same name, so it always gives one answer. The server itself still
keeps nothing between requests.

The people are the same as in step 10:

- A **member** or an **admin** of a company, working in Claude or ChatGPT through a connection bound
  to one company.
- The **learner**, Stockroom's FDE, who builds, tests and deploys the step.

Two companies have data: a shared-tier company and Saffron Retail Group, the dedicated-tier company
with its own database. A person who belongs to both has a separate store in each.

### User Story 1 - A rep builds an order over several messages (Priority: P1)

A rep tells the assistant, over several messages, which customer the order is for and which products
and quantities to add or change. The assistant keeps the order as a draft. Whenever the rep asks, the
assistant shows the draft with each product's name, its current catalog price and an estimated
total. The draft is still there in the next message, in a new chat, or after the server has scaled
to other copies.

**Why this priority**: this is Stockroom's first ask, and the reason the step adds per-person state.

**Independent Test**: as one person, set a customer, add three products in three separate calls,
change one quantity and remove one product, then view the draft. It shows the customer and exactly
the two remaining lines, with names, prices and an estimated total.

**Acceptance Scenarios**:

1. **Given** an empty draft, **When** the rep adds a customer and a product in one call and two more
   products in two later calls, **Then** the draft holds the customer and all three lines, in the
   order they were added.
2. **Given** a draft with 10 of P-01, **When** the rep adds P-01 again with 25, **Then** the line
   holds 25, and the answer shows the change from 10 to 25.
3. **Given** a draft with three lines, **When** the rep clears only P-02, **Then** the other two lines
   stay; **When** the rep clears the draft, **Then** it is empty.
4. **Given** a product code that isn't in the company's catalog, or a customer that isn't the
   company's, **When** the rep adds it, **Then** the call is refused with what to fix, and the draft is
   unchanged.
5. **Given** a draft of 20 lines, **When** the rep adds a 21st product, **Then** the call is refused
   with the limit of 20 lines, and the draft is unchanged.

---

### User Story 2 - The rep sends the draft as a real order (Priority: P1)

When the rep says "send it", the assistant submits the draft. The server checks it, records the
order exactly as `create_order` would (catalog prices, the company's next order number, its
currency, the rep as the person who recorded it), and only then clears the draft. If anything goes
wrong, the draft stays, so nothing the rep built is lost.

**Why this priority**: a draft that can't become an order has no value.

**Independent Test**: build a two-line draft and submit it. One new order exists with exactly those
lines at catalog prices, the answer gives its number and total, and the draft is empty.

**Acceptance Scenarios**:

1. **Given** a complete draft, **When** the rep submits it, **Then** one order is recorded with the
   draft's customer and lines, the answer matches `create_order`'s answer for the same order, and the
   draft is empty afterwards.
2. **Given** a draft with no customer or no lines, **When** the rep submits it, **Then** the call is
   refused, naming what is missing, and nothing is recorded.
3. **Given** a product that left the catalog after it was added, **When** the rep submits, **Then**
   `create_order`'s refusal comes back, and the draft stays as it was.
4. **Given** the business database can't be reached, **When** the rep submits, **Then** a clear,
   recoverable error comes back, and the draft stays as it was.
5. **Given** the save's outcome is unknown (the connection dropped while the order was being saved),
   **When** the rep submits, **Then** the draft stays, and the answer tells the rep to check the
   order list before submitting again.
6. **Given** one complete draft, **When** two submits for it arrive at the same moment, **Then** at
   most one order is recorded, and the other call says the draft is already being sent or was sent.

---

### User Story 3 - Each person's state stays their own (Priority: P1)

Every person's draft and change count belong to that person in that company. The store is found only
from the company and person in the verified sign-in, never from anything the model sends. A person in
two companies has two separate drafts. Nobody else, in the same company or another, can see or change
a person's draft.

**Why this priority**: a cross-tenant leak fails a step outright (the bootcamp's rubric).

**Independent Test**: one person ID that belongs to two companies builds a different draft in each;
viewing in each company shows only that company's draft. Another person in the same company sees an
empty draft. The cross-tenant suite passes.

**Acceptance Scenarios**:

1. **Given** the same person ID in two companies, **When** they add products in each, **Then** each
   company's draft holds only what was added there.
2. **Given** two people in one company, **When** one builds a draft, **Then** the other's draft stays
   empty, and their change counts are separate.
3. **Given** any tool's input, **When** it carries a company, a person or a store name, **Then** the
   call is refused as an unknown argument; no input can choose the store.
4. **Given** a person removed from the company, **When** they call any draft tool, **Then** the call is
   refused as for every other tool, and their old draft is never shown.

---

### User Story 4 - No one can make more than 20 changes a minute (Priority: P2)

Every tool that changes something (the draft tools and every existing write tool) first counts the
call against the person's limit: at most 20 accepted changes in any 60 seconds. Over the limit, the
call does nothing and returns a clear, recoverable error that gives the limit and how many seconds to
wait. Calls that arrive at exactly the same moment can't slip past the limit together. Reading is
never limited.

**Why this priority**: Stockroom's second ask; it protects the business database from a runaway
script, but the draft flow works without it.

**Independent Test**: send 25 write calls for one person at the same moment, with no change in the
minute before. Exactly 20 are carried out, and 5 are refused with a wait between 1 and 60 seconds. After that wait, one more call succeeds.

**Acceptance Scenarios**:

1. **Given** a person with 20 accepted changes in the last 60 seconds, **When** they make another,
   **Then** it is refused with the limit and the number of seconds until the next one is accepted, and
   nothing is changed.
2. **Given** that refusal, **When** the person waits the time it gave and tries again, **Then** the
   call is accepted.
3. **Given** no change in the last minute and 25 calls arriving at the same moment, **When** they are
   counted, **Then** exactly 20 are accepted.
4. **Given** a person at their limit, **When** they read (view the draft, list orders, load a skill),
   **Then** the read works; **When** another person in the same company makes a change, **Then** it is
   accepted.

---

### User Story 5 - Forgotten drafts clean themselves up (Priority: P3)

A draft that nobody has changed for 24 hours is cleared by the store itself, with no request needed.
Each change starts the 24 hours again. A person returning after a day starts with an empty draft.

**Why this priority**: it keeps stale drafts from piling up, but nothing breaks without it for a day.

**Independent Test**: with the clock moved forward, a draft changed 25 hours ago is gone and one
changed 23 hours ago is still there.

**Acceptance Scenarios**:

1. **Given** a draft last changed 24 hours ago, **When** the clean-up time arrives, **Then** the draft
   is cleared.
2. **Given** a draft changed again after 20 hours, **When** the first 24 hours end, **Then** the draft
   stays until 24 hours after the latest change.
3. **Given** a draft that is only viewed, **When** 24 hours pass since its last change, **Then** it is
   cleared; viewing is not a change.

---

### User Story 6 - Live in Claude and ChatGPT (Priority: P4)

The learner deploys the step as its own server and tries it in claude.ai and ChatGPT: a draft built
over several messages and submitted, and the limit's refusal. NOTES.md says where the stores appear
in the Cloudflare dashboard and explains, in plain words, why the server stays stateless while the
stores hold state.

**Why this priority**: it proves the work outside the tests, after everything else is built.

**Independent Test**: in each client, build a draft over at least three messages, submit it, then ask
for enough changes, fast, to pass the limit; the screenshots show both.

**Acceptance Scenarios**:

1. **Given** the deployed server in each client, **When** a person builds a draft over three or more
   messages and sends it, **Then** one order with exactly the draft's lines is recorded.
2. **Given** a client that runs "parallel" calls one after another, **When** the person asks for enough
   changes at that pace (for example 40), **Then** the limit's refusal appears in the chat.
3. **Given** the step 10 server, **When** step 11 is deployed, **Then** step 10 still works, with its
   own data unchanged.

### Edge Cases

- **The same product twice in one call**: refused, as `create_order` refuses it; in two separate calls
  the second sets the new quantity.
- **A quantity of 0, over 1,000, or not a whole number; a malformed product code**: refused with
  `create_order`'s wording, and the draft is unchanged.
- **A different customer while one is set**: the new customer replaces the old, and the answer shows
  both.
- **Clearing a product that isn't in the draft**: the answer says it wasn't there; nothing else
  changes.
- **The limit is reached halfway through building a draft**: the refused change is not applied; the
  draft keeps every change made before it.
- **A refused call because of bad input**: a call the server rejects for its input never reaches the
  limit and isn't counted; a call that passes the input check and is then refused by the tool (an
  unknown product, a member calling an admin tool) is counted.
- **The store can't be reached**: every write tool refuses with a recoverable "try again shortly"
  error and changes nothing; reading tools, skills and screens still work.
- **The step 9 order form**: its saves go through `create_order`, so they count toward the limit like
  any other change.
- **A person with two chats open in the same company**: both see the same draft, because the draft
  belongs to the person in that company, not to a chat.
- **A removed person's draft**: it can't be reached, and the 24-hour clean-up clears it.
- **Two changes to one draft at the same moment**: both are applied, one after the other; neither is
  lost.

## Requirements *(mandatory)*

### Functional Requirements

**Setting up the step**

- **FR-001**: Step 11 MUST start as a copy of step 10's code in `step-11-durable-objects/`, following
  AGENTS.md "Copying a step": its own server (`learn-mcp-step-11`), sign-in database, cache, Neon
  branch `step-11` made from `step-10`, and database connections for the shared database and
  Saffron's. Earlier steps keep their own resources and keep working.
- **FR-002**: Before anything new is added, the copy's type checks and every step 10 test MUST pass.
- **FR-003**: No secret or connection string may be committed; the example files hold placeholders.

**Each person's store**

- **FR-004**: The server MUST keep one store per person per company, found only by a name built from
  the verified company and person (`org:<orgId>:user:<userId>`) with the step 7 tenant helper. No tool
  input may name, choose or reach a store.
- **FR-005**: The server's MCP handler MUST stay stateless: nothing is kept between requests outside
  the stores, and no store is tied to an MCP session.
- **FR-006**: A store MUST hold only that person's draft and their recent changes' times.

**The draft tools**

- **FR-007**: A new tool, `add_to_draft`, MUST set the draft's customer, add lines (a product code and
  a quantity), or both, under `create_order`'s rules: at most 20 lines, each product once, quantities
  from 1 to 1,000. It MUST check the customer and products against the caller's company's own data. A
  product already in the draft gets the new quantity. The answer shows the draft and what changed.
- **FR-008**: A new read-only tool, `view_draft`, MUST show the draft's customer and lines with each
  product's name and current catalog price and an estimated total in the company's currency, or say
  that the draft is empty.
- **FR-009**: A new tool, `clear_draft`, MUST clear the whole draft, or only the products named, and say
  what was removed.
- **FR-010**: A new tool, `submit_draft`, MUST refuse a draft without a customer or lines, naming what
  is missing. Otherwise it MUST record the order with `create_order`'s own logic and rules, with the
  same optional order date, and give `create_order`'s answer.
- **FR-011**: `submit_draft` MUST clear the draft only after the order is saved. If the save fails, the
  draft stays as it was. If the outcome is unknown, the draft stays and the answer tells the person to
  check the orders before submitting again.
- **FR-012**: One draft MUST never become more than one order, even when two submits arrive at once.
- **FR-013**: Every member and admin MUST be able to use the draft tools, as with `create_order`.
- **FR-014**: The new tools' hints MUST match what they do: `view_draft` only reads; `clear_draft` can
  remove what the person built; `submit_draft` records a new order each time it succeeds; none reaches
  outside the server.

**The limit**

- **FR-015**: Every tool that changes something (the three draft tools that change the draft and every
  step 10 write tool) MUST count the call against the person's limit before doing anything else: at
  most 20 accepted changes in any 60 seconds, per person per company.
- **FR-016**: A call over the limit MUST change nothing and return a recoverable error that gives the
  limit and the whole number of seconds (at least 1) until the next change will be accepted. A refused
  call isn't counted.
- **FR-017**: Calls arriving at the same moment MUST NOT pass the limit together.
- **FR-018**: Reading tools, skills, resources and screens MUST never be limited.
- **FR-019**: If the person's store can't be reached, write tools MUST refuse with a recoverable error
  and change nothing.

**Clean-up**

- **FR-020**: A draft that hasn't changed for 24 hours MUST be cleared by the store itself, without a
  request. Each change starts the 24 hours again; viewing doesn't.
- **FR-021**: A store MUST keep only the last 60 seconds of change times.

**What stays the same**

- **FR-022**: Every step 10 tool, skill and screen MUST keep its inputs, outputs and answers. The only
  change to the existing write tools is the new limit refusal.

**Proof**

- **FR-023**: Automated tests MUST show, for both tiers:
  - the same person ID in two companies gets two stores and two drafts;
  - one person's draft is never shown to another person, in the same company or another;
  - no input can choose a store;
  - of 25 simultaneous changes by one person, after a quiet minute, exactly 20 are accepted, and the
    refusals give a wait;
  - a draft is cleared 24 hours after its last change, and not before;
  - `submit_draft` clears the draft only after the order is saved, keeps it on failure and on an
    unknown outcome, and two simultaneous submits record one order;
  - the cross-tenant suite still passes.
- **FR-024**: A CI workflow for step 11 MUST run the type checks, the screen build and the tests on
  every change to the step.

**Live**

- **FR-025**: With the learner's yes, the step MUST be deployed as `learn-mcp-step-11`, and its live
  `/mcp` URL MUST work in claude.ai and ChatGPT.
- **FR-026**: NOTES.md MUST:
  - start with the live `/mcp` URL;
  - explain, in plain words, what each store is (its name, storage, consistency and clean-up timer),
    why the MCP handler stays stateless, and how this differs from the old pattern of one store per
    MCP session;
  - say what happens to a store when no requests arrive, and when a store is the wrong choice;
  - compare the limit with Cloudflare's built-in rate limiting;
  - say where the stores appear in the Cloudflare dashboard, with the date it was checked;
  - record the live checks and the prompts used;
  - end with the learner's Reflection.
- **FR-027**: `claude.png` and `chatgpt.png` MUST each show, in that client, a draft built over several
  messages and submitted, plus the limit's refusal, cropped of anything private. More files may be
  added.

### Key Entities

- **Person's store**: one per person per company, named from the verified company and person. Holds
  the draft and the recent change times, and its own clean-up timer.
- **Draft order**: a customer (optional until submitting) and up to 20 lines, each a product code and a
  quantity, plus when it last changed. Holds no prices: prices are the catalog's when it is
  submitted, as with `create_order`.
- **Recent changes**: the times of the person's accepted changes in the last 60 seconds.
- **Order** (existing): recorded from a draft by `create_order`'s logic, in the company's own database.

## Success Criteria *(mandatory)*

**Done when**: step 11 is live as its own server, a draft built over several messages is sent as one
order in both Claude and ChatGPT, a change past 20 in a minute is refused with a wait, and every test,
including the cross-tenant suite, passes.

### Measurable Outcomes

- **SC-001**: In each client, a draft built over at least three messages is sent as exactly one order,
  whose lines match the draft.
- **SC-002**: Zero cross-person or cross-company draft results, in both tiers, in the automated suite
  and in the live checks.
- **SC-003**: Of 25 simultaneous changes by one person after a quiet minute, exactly 20 are accepted,
  and each of the 5 refusals gives a wait from 1 to 60 seconds.
- **SC-004**: Live, the limit's refusal appears in both clients, and a change after the wait it gave is
  accepted.
- **SC-005**: A draft is gone 24 hours after its last change, and still there 23 hours after it.
- **SC-006**: Two simultaneous submits of one draft record exactly one order.
- **SC-007**: Every step 10 test and every new test pass, and the step's CI run passes.
- **SC-008**: Step 10's live server and data are unchanged after step 11 is deployed.
- **SC-009**: NOTES.md says where the stores can be seen in the hosting dashboard, with the date checked.

## Assumptions

- **Names**: the store is `UserState`; the tools are `add_to_draft`, `view_draft`, `clear_draft` and
  `submit_draft`.
- **One draft per person per company**, shared by all their chats and clients. Several drafts at once
  are out of scope.
- **Draft rules** are `create_order`'s: at most 20 lines, each product once, quantities from 1 to
  1,000. Adding a product that is already in the draft sets its new quantity.
- **Prices** aren't kept in the draft: `view_draft` shows today's catalog prices and an estimate, and
  the order uses the catalog's prices when it is submitted.
- **The order date** is given when submitting, with `create_order`'s rule (today or earlier, today if
  left out); the draft holds none.
- **Write tools** are every tool not marked read-only: `add_to_draft`, `clear_draft`, `submit_draft`,
  `create_order`, `update_company_settings`, `update_company_playbook`, `invite_member`,
  `remove_member` and `add_policy_document`. They share one limit.
- **The window** is any 60 seconds (a rolling minute), so a burst can't get 40 changes through around
  the turn of a minute.
- **What counts** is every call the server accepts as well-formed: its input check runs first, so a
  malformed call is refused before the limit and isn't counted.
- **The limit fails closed**: if the store can't be reached, write tools refuse rather than run
  without a limit, because the limit must be exact.
- **"Untouched"** means not changed; viewing is not a change.
- **Neon branches**: only `step-11`, made from `step-10`. If the project is at its branch limit, the
  learner chooses what to remove.
- **The learner's yes** comes before any cloud resource is created, any secret is set and any deploy.
  The learner signs in to Claude, ChatGPT, Cloudflare and Neon themselves.
- **Not a milestone**: step 11 needs no defence video.

## Dependencies

- Step 10's code, tests, Neon branch and data.
- The learner's Cloudflare account, with Durable Objects available on its plan, and Neon project.
- The step 7 tenant module and its object-name helper, and the step 9 order rules shared by
  `create_order` and the order form.

## Out of Scope

- **Shared or several drafts**: a draft shared by a team, or more than one draft per person.
- **Changing a recorded order**: editing or cancelling an order after it is sent.
- **Other limits**: limits per company or per plan (step 20), limits on reading, and Cloudflare's
  built-in rate-limiting binding (compared in NOTES.md only).
- **Background work and confirmations**: queues and durable jobs (steps 12 and 13), and confirmations
  by elicitation (step 16).
- **Changes to earlier work**: to the step 9 screens, the step 10 skills, or any existing tool's inputs
  and outputs.
