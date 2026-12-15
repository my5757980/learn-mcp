# Feature Specification: Step 20, Billing and Distribution: Charging for Your Server and Listing It

**Feature folder**: `step-20-billing-and-distribution/`
**Created**: 2026-12-15
**Input**: the step 20 README (Stockroom's ask, the prompts, the submission checklist)

> Stockroom wants to charge its customers for the sales assistant, and to be found in the directories
> where people look for connectors.

## Starting point

Step 19's server (production release 1.1.1): 29 tools, five MCP Apps screens, companies and roles in
D1, sales data in Neon under row-level security, drafts in Durable Objects, imports on a queue and
reports in a Workflow. Every tool call is already counted per person (120 a minute), logged in
`audit_log`, and checked for its scope. Nothing costs a company anything, and nothing stops one
company from using the server without end.

## User stories

### US1, A new step with its own resources (P1)

The learner copies step 19 into `step-20-billing-and-distribution/` so it deploys as
`learn-mcp-step-20` with its own D1, KV, queues, Workflow, Hyperdrive configurations, Neon branch and
secrets, while steps 16 to 19 keep working.

### US2, Plans that cover their costs (P1)

Stockroom sells three plans. Each plan has a price and a monthly allowance, written in Neon, and the
allowance is worked out from what Cloudflare, Neon and Stripe charge, so no plan can cost more to
serve than it brings in.

### US3, Usage counted and limited per company (P1)

Every tool call counts against the company's allowance for the month. At the limit the person gets a
clear message that says what happened, when the allowance starts again, and where to upgrade. Nothing
else about the company's data changes, and its plan can still be read and upgraded.

### US4, Paying through Stripe, in test mode (P1)

An admin of a company buys a plan on Stripe's own Checkout page. The company's plan changes only when
Stripe tells the server, through a signed webhook, and only for the company the server itself
recorded when it made that Checkout session.

### US5, Plan and upgrade from the chat (P1)

Anyone in the company can ask "what plan are we on?" and see the plan and the month's usage. An admin
can ask to upgrade: the client asks for consent and opens the payment page in the browser. Nothing in
the chat ever asks for a card. An action that would use a large part of the month's allowance says so
and asks first.

### US6, Ready to be listed (P2)

`DISTRIBUTION.md` holds what Claude's and ChatGPT's directories ask for: the completed checklist, the
privacy policy and terms drafts, the reviewer's test account plan, the screenshots needed, the
setting for a ChatGPT listing, and what is still missing.

## Functional requirements

### Plans and limits

- **FR-001** Three plans are rows in Neon: Free, Pro and Team, each with its rank, monthly price,
  monthly credits and (for the paid ones) the name Stripe's price is looked up by. A company with no
  plan of its own is on Free.
- **FR-002** A **credit** is what usage is counted in. Each tool has a fixed cost, or a cost worked out
  from its arguments (a report's months, an import's lines). Reading the plan, upgrading, the status of
  a run, listing members and removing a member cost nothing, so a company at its limit can still see
  its plan, upgrade, follow work it already paid for and take someone's access away.
- **FR-003** The month's credits are counted in a Durable Object named `org:<orgId>`, built from the
  verified company by the tenant helper. It checks and adds in one step, so calls that arrive together
  can't go past the limit. The month is the calendar month in UTC.
- **FR-004** The company's plan is read from Neon and its usage from the Durable Object at the start of
  every tool call that costs credits. If either can't be read, the tool doesn't run and the answer says
  to try again.
- **FR-005** A call that didn't do its work (an error, a question to the person, a failure) gives its
  credits back.
- **FR-006** At the limit, the tool returns a recoverable error: the plan's allowance, what is used, what
  this call needs, when the allowance starts again, and, where links are allowed, a link that opens
  outside the chat.

### Paying

- **FR-007** Stripe runs in test mode only. A key that isn't a test key is refused, and so is an event
  marked live.
- **FR-008** A Checkout session is made by the server, for the company the signed-in person belongs to,
  only if they are its owner or admin at that moment. Its ID is saved against that company in Neon
  before anyone sees its link.
- **FR-009** The webhook verifies Stripe's signature over the raw body before it reads anything. It
  finds the company only from the saved Checkout session, through one database function that returns
  only the company's ID, and never from metadata or anything else in the event. It then sets that
  company with the tenant helper before it writes.
- **FR-010** Each event changes a plan at most once, and an event older than the change already applied
  changes nothing.
- **FR-011** A company that already pays changes or cancels its plan in Stripe's customer portal, so it
  can't end up paying twice.
- **FR-012** The Stripe secrets are set by the learner in their own terminal. Before they are set, the
  server runs, counts and limits usage, and says that payments aren't set up yet.

### In the chat

- **FR-013** `get_my_plan` shows the plan, the credits used and left, and when they start again, as text
  and as a small screen. The screen holds no checkout: at most a button that opens the plans page in the
  browser.
- **FR-014** `upgrade_plan` (owners and admins) returns `input_required` with a URL-mode elicitation and
  a sealed `requestState`. A client without URL mode gets the same link as text. The link holds no name,
  email or ID of the person or the company, and works only for the person and company it was made for.
- **FR-015** The server never says a plan has changed because someone came back from Checkout or
  accepted the link: only the webhook's write counts.
- **FR-016** An action that needs 20% or more of the month's credits asks first, with a form that states
  the credits and the share, through step 16's sealed confirmation (and its two-call fallback).

### Work that runs later

- **FR-017** A report run and an import keep the plan they began on. Each run-time check reads the
  company's plan again: if it is lower now, the work stops there, writes nothing more, and records why.

### Listing

- **FR-018** One setting turns every upgrade link, plan name and price off and takes `upgrade_plan` away,
  for a ChatGPT listing. The limits stay.

## Billing tests (from the README)

- **BT-1** A member who isn't an owner or admin tries to upgrade the company and is refused.
- **BT-2** A webhook for a Checkout session recorded against company A can't change company B's plan,
  even when its metadata names B.
- **BT-3** The same event delivered twice changes the plan once.
- **BT-4** An older event arriving after a newer one doesn't undo it.
- **BT-5** Twenty tool calls at once can't go past the usage limit.
- **BT-6** A cancellation while a report or an import is queued stops the work at its next run-time
  check.

## Success criteria

- **SC-001** BT-1 to BT-6 pass, with the typecheck, the whole test suite (cross-tenant suite included)
  and the architecture check.
- **SC-002** `/mcp` on `learn-mcp-step-20` works in claude.ai and ChatGPT. `claude.png` and `chatgpt.png`
  show a usage limit being reached and `get_my_plan` after a test-mode upgrade.
- **SC-003** In the cost model, each plan's worst month costs less than the plan brings in after
  Stripe's fees.
- **SC-004** `DISTRIBUTION.md` covers both directories, and says what is missing before a real
  submission.
- **SC-005** `NOTES.md` starts with the live `/mcp` URL and ends with the learner's Reflection.

## Constraints

- A new free Cloudflare account, because account 3 holds 10 of its 10 Hyperdrive configurations.
- Stripe doesn't open accounts for businesses in Pakistan. Test mode needs an account or a Stripe
  sandbox that the learner sets up honestly. The code, the tests and the limits don't wait for it.
- Secrets, Hyperdrive passwords and Stripe keys are set by the learner in their own terminal.
- Production only, as in step 19. Bootcamp-owned files stay unchanged. One test run at a time.

## Out of scope

- Live payments, tax, invoices of our own, refunds, yearly prices, trials and coupons.
- Submitting the server to a directory.
- Charging for what is stored, or per person.
