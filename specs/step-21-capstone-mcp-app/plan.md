# Implementation Plan: Step 21, Capstone: Stockroom Inventory

**Spec**: [spec.md](./spec.md)

## Technical context

- Step 20's skeleton: TypeScript, `createMcpHandler` with MCP SDK v2, Better Auth on D1 with the
  organization plugin, Neon through Hyperdrive with forced row-level security, MCP Apps screens built with
  React and Vite, Vitest in the Workers runtime, the Cloudflare CLI. Nothing new is added to the stack, and
  a lot is taken out.
- Cloudflare account 4 already runs step 20. Staging and production add 2 Workers, 2 D1 databases, 2
  Hyperdrive configurations and 4 queues, all inside the free plan's limits of 10, 10 and 10,000.
- A new Neon project, `stockroom-inventory`, in AWS `us-east-1`, with a branch for production, one for
  staging and one for development.

## What it runs on, and what it doesn't

| Piece | Used for | Why this one |
| --- | --- | --- |
| Worker | `/mcp`, the sign-in pages and the queue's consumer | One program to run and to release |
| D1 | Accounts, companies, roles, invitations, OAuth | Better Auth's own data only |
| Neon + Hyperdrive | Every business row | One source of truth, with row-level security |
| Rate-limit bindings | 120 calls and 30 changes a minute per person | A setting, not an object to look after |
| Queue + dead-letter queue | Extra 2, imports | Below |
| KV, Durable Objects, Workflows, Workers AI, Stripe | Not used | No need in the brief calls for them |

## Extras (proposed; the interview confirms or changes them)

| Extra | The need | Why something simpler isn't enough | Running cost |
| --- | --- | --- | --- |
| Know-how: `weekly-reorder-review`, `everyday-stock-work` and a company playbook | The owner wants the weekly check done the shop's own way, whoever does it, and the staff understood in their own words | A tool's description is the same for every company and describes one tool. It can't hold a procedure across five tools, or this shop's rules | Nothing of its own: text inside the Worker, and one short read of Neon when a chat loads it |
| Background work: imports from CSV | A shop starts with hundreds of products, and a supplier's new price list changes most of its prices in one day | One call per product is hundreds of calls. One call that writes 1,000 rows outlives a chat's patience and the free plan's CPU time, and a dropped connection leaves nobody knowing which rows were saved | 20 messages for 1,000 rows, about 60 queue operations. The free plan has 10,000 a day. The paid plan includes 1,000,000 a month, then charges $0.40 a million |

Left out, one line each:

- **Resources and prompts**: ChatGPT doesn't show them, and the skill covers "weekly stock check" better.
- **Company sign-in (SSO)**: a shop of ten people has no identity provider.
- **A dedicated database**: no small shop asks for one, and it adds a compute bill per company.
- **Search by meaning**: there are no documents to search. The model already translates, and "other names"
  on a product cover the shop's own words.
- **KV cache**: settings are read in the same transaction as the work, so a cache would only add staleness.
- **Durable Objects**: an order that waits for approval is a row in Postgres, and the limits are a binding.
- **Workflows**: an order's state and its expected date already say what it waits for. A reminder would have
  to leave the server, and it has no channel to a person.
- **Tasks**: the stock's value is one query that answers in the same call.
- **Events**: neither Claude nor ChatGPT listens to them yet.
- **Self-serve billing**: a few shops, sold to by hand, are invoiced.
- **Directory listing**: this client is met in person. It comes later, when strangers should find the app.

## Key decisions

1. **Stock is a ledger.** `stock_movements` is insert-only and the stock is its sum. A wrong entry is put
   right by another entry, so the owner can always see who recorded what. One SQL fragment works out the
   stock, what is on order and how fast it goes, and every tool and screen uses it.
2. **A weekly count is enough.** Nobody in a small shop will type every sale into a chat. A count records the
   difference, and that difference is the use. So the app is worth having from the first week.
3. **The product's row is the lock.** Anything that changes stock locks its products, in code order, adds up
   the movements, and only then inserts. Two people can't both sell the last one.
4. **Numbers belong to a company.** Orders and suppliers count from 1 in each company. A global number would
   tell one company how busy the others are.
5. **An order is never edited.** Its lines are written once, and its state is the last event in its history, as
   the stock is the sum of its movements. No table has a status column, so nothing can disagree with the history.
   One function checks every move and adds the event. The approval is then about exactly the order that was shown.
6. **The approval rule can't be walked around.** It looks at the total and at the prices: a price that isn't the
   supplier's saved one always waits for a manager.
7. **Approving is a person's act.** The form (or the second call) says the supplier, the total and the number of
   lines. A manager may approve an order they made: in a small shop the owner is often the only manager.
8. **A confirmation is spent inside the action.** Its ID goes into `used_confirmations` in the same transaction
   as the change. Both happen or neither does, and no other store has to agree. Step 20 needed a Durable Object
   for this, because its confirmed actions were spread over several stores. For the two that change D1 (invite,
   remove), the ID is spent first, so a failure in between asks again rather than acting twice.
9. **A delivery has a number.** The card and the tools give the next one. Sending it again returns what was
   recorded. It works as an idempotency key that a person can read.
10. **A delivery is an event, and its lines are stock movements.** The event holds the delivery's number, and a
    received line is a movement that names the order and that number. There is no second table to disagree with
    either, and what is still expected is a subtraction.
11. **WhatsApp is a link.** `https://wa.me/<number>?text=…` opens the person's own WhatsApp with the message
    written. They read it and send it, so the server needs no WhatsApp account, and never claims to have sent
    anything. `mark_order_sent` records that they did.
12. **Screens use the same tools.** The order card's buttons for sending and receiving call `mark_order_sent` and
    `receive_delivery` through the host, after a yes on the card. Approving and cancelling commit money, so those
    two buttons put the request into the chat as the person's own message, and the tool asks for the confirmation
    there, as it always does. The card shows only the buttons that the server says this person may use now.
13. **The dashboard is built from parts** (step 19's design): the model picks 1 to 6 from a list, the server fills
    them in one read transaction, the library's widgets draw them.
14. **The playbook has two readers.** Claude reads it as a skill. ChatGPT has no skills, so `get_company` returns
    the same lines. Both quote every line as data.
15. **Settings are never cached.** Currency and limit are read in the transaction that uses them, so a change counts
    from the next call, and there is no cache to key by company.
16. **Roles are the company's words.** Better Auth stores `staff` and `manager` itself. Nothing translates them.
17. **Requests run next to the databases**, as step 20 learned: the sign-in database is made with the `enam` hint, and
    `placement` runs the Worker in `aws:us-east-1`.
18. **The same build goes to both environments.** CI builds staging and production from one commit, deploys staging,
    runs the live cross-tenant checks there, and waits for a person before production. The deploy jobs run only when
    the repository variable `STEP_21_DEPLOYS` is `on`, because they need a Cloudflare token that only the learner can
    make. Until then the same scripts deploy from this computer, staging first.
19. **Rules before code.** `ARCHITECTURE.md` and its check change in a commit of their own before the sales code goes.
20. **Version 1.0.0** is the first release to production.
21. **Views hold the arithmetic.** `stock_levels`, `purchase_order_states` and `purchase_order_progress` are the one
    definition of stock, of an order's state and of what is still expected. They run with the caller's own rights
    (`security_invoker`), so row-level security holds inside them.
22. **A skill's description is read before any tool.** In a new chat, claude.ai gives its model the skills'
    descriptions, and the tools only after a search. The first claude.ai pass (0.9.0) showed two Roman Urdu messages
    from staff answered in the chat instead of with the server, so `everyday-stock-work` exists mostly for its
    description: it says that a shop's words about its stock, in English or Roman Urdu, are for this server.
23. **A confirmation that a model can copy.** In an app without forms, the model writes the confirmation out again in
    its second call. The SDK's sealed state is over 200 characters, and in the ChatGPT pass (0.10.1) one of six came
    back wrong, so a manager's yes was refused. That call now takes 36 characters written like a UUID: the time it
    stops working, four random digits, a check that tells a slip from another call, and an HMAC over the same binding,
    cut to 64 bits. It is still stateless, good for five minutes, and used once. The forms keep the SDK's codec: there
    the app carries the state, not the model. A code saved in the database could be shorter still, but then the first
    call would write something, and it must change nothing.
24. **The oracle counts in days ago** (added on 2026-12-20). The sample companies are worked out from today backwards, and
    the same sample gives the same quantities every time. So the rows for the oracle are written with days ago instead of
    dates, and `npm run oracle:staging` first puts the two sample companies back. The learner's answers then hold on any
    day and for every release. Putting them back needs the owner's address, which stays off CI, so the comparison runs
    from the learner's computer before production is approved, as the Neon migrations do.

## Data (3NF)

Every table has `org_id`, row-level security enabled and forced, one `company_rows` policy with `USING` and
`WITH CHECK`, and no TRUNCATE. The connector role gets only what a tool needs. Keys start with the company, and
every foreign key carries it, so a row can't point at another company's.

| Table | Key | Holds | The connector may |
| --- | --- | --- | --- |
| `company_settings` | company | currency, approval limit | add, change those |
| `categories` | company, category number | the name, once | add |
| `products` | company, product code | name, category, unit, reorder and target level, usual supplier, active | add, change those |
| `product_names` | company, name | another name for a product | add, remove |
| `suppliers` | company, supplier number | name, phone, delivery days, minimum order, payment days, notes, active | add, change those |
| `supplier_prices` | company, supplier, product | what they charge, since when | add, change the price, remove |
| `purchase_orders` | company, order number | supplier, note | add |
| `purchase_order_lines` | company, order, product | quantity and unit price, as ordered | add |
| `purchase_order_events` | company, order, event number | the state from then on, who, when, why, the delivery's number, the expected date | add |
| `stock_movements` | company, movement (a random ID) | product, reason, signed quantity, note, who, when, the order and delivery it came in | add |
| `used_confirmations` | company, confirmation | until when it counts | add, remove the expired |
| `audit_log` | company, entry (a random ID) | who called which tool, how it ended, how long | add |
| `playbook_lines` (extra 1) | company, kind, position | one rule or one approver | add, remove |
| `imports`, `import_rows` (extra 2) | company, import (and row) | the list, each row's state and reason | add, change the state |

- Derived and never stored: stock on hand, on order, use per day, days left, an order's total, what was received.
- The people are in D1. A business row holds a person's ID, and their name is looked up among the company's members
  when it is shown. Someone who left is "a former member".
- The category's name, the supplier's terms and the product's name are each stored once.

## Tools

`R` is `inventory:read`, `W` is `inventory:write`, `M` is `company:manage` and the manager role.

| Tool | Access | Screen | Annotations |
| --- | --- | --- | --- |
| `show_stock` | R | stock table | read |
| `get_product` | R | | read |
| `list_stock_movements` | R | | read |
| `list_suppliers`, `get_supplier` (one, with its prices) | R | | read |
| `open_reorder_form` | R | reorder form | read |
| `list_purchase_orders` | R | | read |
| `show_purchase_order` | R | order card | read |
| `show_inventory_dashboard` | R | dashboard | read |
| `get_company` | R | | read |
| `record_stock_movements` | W | | change |
| `record_stock_count` | W | | change |
| `create_purchase_order` | W | order card | change |
| `mark_order_sent` | W | order card | change |
| `receive_delivery` | W | order card | change, safe to repeat |
| `add_product`, `update_product` | M | | change |
| `add_supplier`, `update_supplier`, `set_supplier_prices` | M | | change |
| `approve_purchase_order`, `cancel_purchase_order` | M | order card | confirmed |
| `update_company_settings` | M | | change; confirmed when the approval limit goes up |
| `list_company_members` | M | | read |
| `invite_member`, `remove_member` | M | | confirmed |
| `update_company_playbook` (extra 1) | M | | confirmed |
| `import_from_csv` (extra 2) | M | | confirmed |
| `get_import_status` (extra 2) | M | | read |

That is 29 tools. Each takes a strict object, so an argument it doesn't know (a company, a person) is refused. Each
answers with structured content and a text that stands on its own. Errors say what to do next.

A product is named by its code, its exact name or one of its other names, and a supplier by its number or its exact
name, because that is how people say it. The answer says which one it was. A name that isn't known gets the close
ones back, and nothing is guessed.

## Files

- `src/tenancy/`: `db.ts` (the only file with `pg` and the Hyperdrive binding), `settings.ts`, `members.ts`,
  `playbook.ts`.
- `src/inventory/`: `stock.ts` (the one definition of stock), `products.ts`, `movements.ts`, `suppliers.ts`,
  `orders.ts`, `reorder.ts`, `whatsapp.ts`.
- `src/dashboard/`, `src/skills/`, `src/imports/`, `src/security/`, `src/observability/`, `src/auth/`, `src/tools/`
  (one file per tool), `src/widgets/`, `src/shared/` (rules that the server and the screens share).
- `widgets/`: `stock-table/`, `reorder-form/`, `purchase-order/`, `dashboard/`, `lib/`, `shared/`.
- `db/`: migrations, runner, sample companies. `scripts/`: what Claude and CI run.
- `verification/`: the oracle, the rows it is worked out from, the last comparison and the browser's pictures.
- Docs: `NOTES.md`, `CLIENT.md`, `SECURITY.md`, `ARCHITECTURE.md`, `OBSERVABILITY.md`, `RELEASE.md`, `VERIFICATION.md`,
  `CHANGELOG.md`, `evals/`.
- `.github/workflows/step-21-release.yml`, committed on its own.

## Evaluation

- `evals/prompts.json`: 25 prompts as a stockroom worker and a manager would type them, some in Roman Urdu, each with
  the tools and the screen expected, and what must not happen. The same file drives the manual pass in claude.ai,
  Claude Desktop and ChatGPT, and the automated run.
- The automated run (`npm run evals`) goes through the Claude API's MCP connector, as in step 17, and needs paid API
  credit. Without it the results in `NOTES.md` come from the manual passes, and say so.
- A manual pass counts a prompt as passed in its first turn when the expected tool is called with the expected
  arguments, the expected screen shows, and nothing it must not do happens. A prompt that needed one short answer from
  the person first (a question back, or "yes" before a change) is counted apart, and so is a server question (a
  confirmation form) answered as the person would.
- The prompts say whether the right tool and screen came. The oracle (decision 24) says whether the number was right.

## Risks

- **The interview changes the plan.** The extras sit in folders and migrations of their own, so either can go without
  touching the core.
- **The sample data grows old.** The dashboard looks at the last weeks, and grading may come in February. One command
  puts the two sample companies back to fresh data, and it refuses any other company.
- **The free plan's CPU time.** Step 12's imports used 19 to 81 ms a run where the plan documents 10. Pieces stay at 50
  rows, and the price in `CLIENT.md` assumes the $5 plan.
- **A client's own way with confirmations.** claude.ai shows the server's form. ChatGPT makes the second call after
  asking. A screen may get either, so the card handles both.
