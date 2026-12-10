# Contract: tools

Four new tools build an order over several calls, and every tool that changes something gets one new
refusal: the change limit. Every other step 10 input, output and answer stays as it is (FR-022).

Every new tool is for **every member and admin** of the caller's company, as `create_order` is. The
company and person come from the verified token. Every input is a strict object, so an argument such
as `org_id`, `user_id` or a store name is refused as unknown (FR-004).

## The limit, for every write tool

**Which tools**: `add_to_draft`, `clear_draft`, `submit_draft`, `create_order`,
`update_company_settings`, `update_company_playbook`, `invite_member`, `remove_member` and
`add_policy_document`: every tool whose `readOnlyHint` is `false`.

**When**: first, in the handler, after the SDK's input check and before the role check and any
database work (research R6).

**Over the limit** (`isError: true`, nothing changed, the call not counted):

> Too many changes: you can make 20 changes a minute, and you have made 20 in the last minute.
> Nothing was changed. Try again in 12 seconds.

The number is a whole number of seconds from 1 to 60, the true time until a change is accepted
again (research R5). The text always has "Try again in N second(s)." as its last sentence.

**The person's store can't be reached** (`isError: true`, nothing changed):

> Your change limit couldn't be checked just now, so nothing was changed. Try again in a few seconds.
> (ref 3f9c…)

## New tool: `add_to_draft`

**Title**: Add to the draft order.
**Annotations**: `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`,
`openWorldHint: false`. It may replace the customer or a quantity, as `update_company_settings`
overwrites values, so it is destructive; the answer shows the old and new values, so a change can be
undone. Sending the same call twice leaves the same draft.

**Description** (for the model):

> Adds to this person's draft order, which is kept between messages until it is sent with
> submit_draft or cleared. Set the customer, add lines of product code and quantity (1 to 1,000), or
> both. A product already in the draft gets the new quantity. The draft holds at most 20 lines, each
> product once. Customers and products are checked against this company's own data, and prices are
> the catalog's when the order is sent. Use it when the person builds an order over several
> messages; for an order given all at once, create_order is enough.

### Input

| Field | Type | Rule |
| --- | --- | --- |
| `customer_id` | integer, optional | 1 to 2,147,483,647, as `create_order` |
| `lines` | array, optional | 1 to 20 items, each `{ product_code, quantity }` with `create_order`'s rules; each product once |

At least one of the two must be given ("give a customer_id, lines, or both").

### Refusals (`isError: true`, the draft unchanged)

- The customer or a product isn't the company's: `create_order`'s own wording ("customer_id: no
  customer with number 999 was found…", "lines: no product with code P-99 was found…").
- The draft would pass 20 lines: "The draft has 18 lines and this adds 3 new products; a draft holds
  at most 20. Send it with submit_draft, or clear some lines first."
- The draft is being sent: "The draft is being sent right now, so nothing was changed. Wait a
  moment, then view it."
- The database can't be reached: "The sales database isn't reachable right now. Try again in a
  moment. (ref …) The draft wasn't changed."
- The person's object fails: "Your draft couldn't be reached just now, so nothing was changed. Try
  again in a few seconds. (ref …)"
- The change is saved but the draft can't be shown afterwards: the database's text, then "The draft
  was changed, but it couldn't be shown: call view_draft in a moment.", or, when nothing changed,
  "Nothing in the draft changed, but it couldn't be shown: call view_draft in a moment." (changed
  after the end-of-step review, round 1).

### Output (`structuredContent`)

`{ draft: DraftView, changes: DraftChange[] }` (data-model.md).

**Text**: `Draft updated: customer set to #12 "Al Noor Traders"; added 40 × P-03 "Basmati Rice 5 kg";
P-01 quantity 10 → 25.` then the draft as `view_draft` shows it. Names are quoted, as data. A call
that changes nothing starts "Nothing changed: the draft already has those values."

## New tool: `view_draft`

**Title**: Show the draft order.
**Annotations**: `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`,
`openWorldHint: false`. Not limited, and viewing isn't a change (the 24 hours don't restart).

**Description**:

> Shows this person's draft order: the customer, each line with today's catalog name and price, and
> an estimated total in the company's currency. Prices are fixed only when the order is sent.

### Input

`{}` (no arguments; strict).

### Output

`{ draft: DraftView }`.

**Text**: `Draft for #12 "Al Noor Traders", "Lahore": 25 × P-01 "Ghee 1 kg" at 1,250.00 = 31,250.00;
40 × P-03 "Basmati Rice 5 kg" at 2,100.00 = 84,000.00. Estimated total 115,250.00 PKR at today's
catalog prices. Last changed 2026-12-08 14:02 UTC.` Or "The draft is empty." Names are quoted, as
data.

If the person's object can't be reached: "Your draft couldn't be read just now. Try again in a few
seconds. (ref …)". If the database can't be reached: its text alone.

A line whose product left the catalog shows "(no longer in the catalog)" and no price; a customer
that no longer exists shows "Draft for customer #12 (no longer found in this company)".

## New tool: `clear_draft`

**Title**: Clear the draft order.
**Annotations**: `readOnlyHint: false`, `destructiveHint: true`, `idempotentHint: true`,
`openWorldHint: false`. It removes what the person built.

**Description**:

> Clears this person's draft order, or only the products named. Confirm with the person before
> clearing the whole draft.

### Input

| Field | Type | Rule |
| --- | --- | --- |
| `product_codes` | string array, optional | 1 to 20 product codes, each once; left out, the whole draft is cleared |

### Refusals

- The draft is being sent (as for `add_to_draft`).
- The person's object fails, or the draft can't be shown afterwards: as for `add_to_draft`. A code
  that wasn't in the draft changed nothing, so it gets the "Nothing in the draft changed" sentence.

### Output

`{ draft: DraftView, changes: DraftChange[] }`. A code that wasn't in the draft gives a
`not_in_draft` change; it isn't an error.

**Text**: "Removed 10 × P-02. P-07 wasn't in the draft." then the draft; or "The draft was cleared."
or "The draft was already empty."

## New tool: `submit_draft`

**Title**: Send the draft as an order.
**Annotations**: `readOnlyHint: false`, `destructiveHint: false`, `idempotentHint: false`,
`openWorldHint: false`, as `create_order`: each success records a new order, and the draft it came
from becomes that order.

**Description**:

> Records this person's draft as a new order, exactly as create_order would: catalog prices, the
> company's next order number, and the date today (UTC) unless you give an earlier `order_date`. The
> draft is cleared only after the order is saved. Show the person the draft (view_draft) and confirm
> before sending. Don't send again to retry unless an error said nothing was saved.

### Input

| Field | Type | Rule |
| --- | --- | --- |
| `order_date` | string, optional | `YYYY-MM-DD`, a real date, not after today (UTC), as `create_order` |

### Refusals and failures (`isError: true`)

| Case | Text (ends) | The draft |
| --- | --- | --- |
| An `order_date` after today | `create_order`'s own refusal, before the draft is marked | unchanged |
| No draft | "The draft is empty: it has no customer and no lines yet. Add them with add_to_draft, then send it." | none |
| No customer, or no lines | "The draft has no customer yet. Set one with add_to_draft, then send it." (or "no lines yet. Add them…") | unchanged |
| Another send under way | "The draft is being sent right now. Wait a moment, then check list_orders." | unchanged |
| An earlier send was interrupted | "An earlier send of this draft didn't finish, so it may or may not have been recorded. Check list_orders: if the order is there, clear the draft; if not, send it again." | unchanged; the mark is cleared |
| A customer or product not found | `create_order`'s text, then "The draft is kept." | unchanged |
| The database can't be reached, or the company's setup is wrong | "The order was not saved: …" (or the setup text), then "The draft is kept." | unchanged |
| The save still running 40 seconds after the send began | rolled back before COMMIT, and answered as the database not reachable, then "The draft is kept." | unchanged |
| The outcome is unknown, or an unexpected error | `create_order`'s "may or may not have been saved…" (or "submit_draft failed…"), then "The draft is kept: check list_orders before sending it again." | unchanged |
| The person's object can't be reached | "Your draft couldn't be reached just now, so nothing was sent. Try again in a few seconds. (ref …)" | unchanged |
| Any failed save, when the draft's 24 hours ran out during the send | the failure's text, then "The draft was last changed more than 24 hours ago, so it has now been cleared." (added after the end-of-step review, round 1) | cleared, with the mark |

### Output

`create_order`'s `CreatedOrderOutput` and text, unchanged. If the order was saved but the draft
couldn't be cleared, the answer adds "The draft couldn't be cleared: clear it with clear_draft in a
minute, so it isn't sent again." and is still a success. ("In a minute": while the send's mark lasts,
clear_draft is refused as "being sent".)

## Tests that list every tool

`test/helpers/tool-arguments.ts` gets valid arguments for the four new tools, so the strict-input,
contract and cross-tenant tests that loop over every tool include them. A new test checks the limit
across `tools/list` (research R6).
