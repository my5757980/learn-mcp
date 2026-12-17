# Architecture: the server's boundaries

Coding agents write most of this server's code, so nobody reads every line of it. These rules govern its
shape instead (book lesson 15.10). Each rule says which file may do something dangerous, and
`scripts/check-architecture.sh` fails CI when a change does it anywhere else.

Step 21 is a new product, so these are its own rules. They were written before its code, in a commit of
their own.

**Changing a rule.** A rule and the code it governs never change in the same commit. Change the rule first, in
its own commit with the reason, and the code after it. A pull request that moves a boundary then shows up as
a change to this file, which a person reviews.

**Running the check.** `npm run check:architecture` (or `bash scripts/check-architecture.sh`).

| Exit | Meaning |
| --- | --- |
| 0 | every rule holds |
| 1 | a rule is crossed; each place is printed as `R<n> <rule>: <file>:<line>: <the line>` |
| 2 | a folder or an allowed file is missing, or a search failed, so the check can't vouch for the code |

## Who is asking, and for which company

### R1 database-driver: only `src/tenancy/db.ts` imports the database driver

- **Why:** one file opens every connection, sets its timeouts and turns driver errors into safe messages. A
  tool that imported `pg` could open a connection outside the tenant transaction, where row-level security has
  no company set.
- **The check:** an import or require of `pg` (or `pg/…`) anywhere else in `src/`.

### R2 transactions: only `src/tenancy/db.ts` starts a transaction and sets the company

- **Why:** the company must be set inside the same transaction as the work, with `set_config(…, true)`, so it
  ends at `COMMIT` and can't carry over to the next request on a pooled connection.
- **Allowed:** `BEGIN` and `setCompany` in `src/tenancy/db.ts`; `set_config` only in `db/tenant.ts`, which
  `db.ts` imports. The owner's scripts in `db/` (migrations, sample data) may also start transactions and set
  the company: they run on the learner's computer or in CI, not in the Worker.
- **The check:** a string that starts with `BEGIN` or `START TRANSACTION`, or a call of `setCompany`, anywhere
  else in `src/`; a call of `set_config` anywhere else in `src/` or `db/`.

### R3 hyperdrive: only `src/tenancy/db.ts` reads the Hyperdrive binding

- **Why:** there is one way to the database, and it always has a company. Reading the binding elsewhere is how a
  second way would start.
- **The check:** `HYPERDRIVE` anywhere else in `src/`.

### R4 tool-inputs: no tool takes a company or a person as input

- **Why:** the company and the person come only from the verified token. A tool input for either would let the
  model, or whoever calls the tool, pick another company.
- **Allowed:** nowhere.
- **The check:** a Zod field named `orgId`, `userId`, `companyId` or `tenantId` (or `org_id` and so on) in
  `src/tools/`. Queue messages do carry the tenant envelope: the server builds it from the verified context, and
  it lives outside `src/tools/`.

### R5 people: only `src/auth/` and `src/tenancy/members.ts` query the sign-in database

- **Why:** D1 holds every company's people. Each query there must name the company, so the queries stay in two
  places a person can read in full.
- **The check:** a call of `.prepare(` anywhere else in `src/`.

## What may change, and where

### R6 stock-ledger: only `src/inventory/movements.ts` adds to the stock ledger

- **Why:** stock is the sum of its movements. That file locks the product, checks that stock can't go below zero,
  and only then writes. A second writer could skip the lock.
- **The check:** `INSERT INTO`, `UPDATE` or `DELETE FROM` on `stock_movements` anywhere else in `src/`. The
  database refuses the last two to everyone but the owner.

### R7 order-history: only `src/inventory/orders.ts` writes purchase orders

- **Why:** an order's state is the last event in its history. One function checks every move from state to state,
  so no tool can approve an order by writing a row.
- **The check:** the same three statements on `purchase_orders`, `purchase_order_lines` or
  `purchase_order_events` anywhere else in `src/`.

### R8 confirmations: only `src/security/confirm.ts` spends a confirmation

- **Why:** each confirmation works once, because its ID is written in the same transaction as the action. A tool
  that wrote or read the table itself could act without one.
- **The check:** `used_confirmations` anywhere else in `src/`.

## What leaves the server's hands

### R9 limits: only `src/security/limits.ts` counts calls, with keys from `tenantKey`

- **Why:** each counter's key starts with the company (`org:<orgId>:user:<userId>:…`), so one company can't use up
  another's calls.
- **The check:** `CALL_LIMIT` or `CHANGE_LIMIT` anywhere else in `src/`; a `key:` in that file that isn't made by
  `tenantKey(…)`.

### R10 queue: only `src/imports/queue.ts` sends work to the background

- **Why:** every message carries the company, the person and the request that started it, built from the verified
  context with `envelopeFor`. The consumer trusts nothing else in a message.
- **The check:** `.send(` or `.sendBatch(` anywhere else in `src/`, or that file without `envelopeFor(`.

### R11 secrets: each secret is read only where it is needed

- **Why:** the fewer places touch a secret, the fewer places can log it or return it.
- **Allowed:** `BETTER_AUTH_SECRET` in `src/auth/auth.ts`, `src/auth/page-routes.ts` and `src/index.ts`;
  `CONFIRM_STATE_KEY` in `src/security/confirm.ts`.
- **The check:** either name anywhere else in `src/`.

## What the check can't catch

It reads text; it doesn't understand the code. So it misses:

- code that reaches the same thing another way: a dynamic import, a renamed re-export of `pg`, a binding read
  through a variable (`env[name]`), a table name built from parts, or a secret copied into another variable;
- a match in a comment at the end of a line: a line that starts with `//` or `*` is skipped as a comment, but any
  other line counts, even when the match is in its trailing comment;
- whether an allowed file uses its permission well: `db.ts` may import `pg`, and nothing here checks what it does
  with it;
- a tool's input schema built in another file and imported, or an ID field with an unusual name;
- the built screens in `src/widgets/bundles.generated.ts`: text that runs in the client's sandbox, never in the
  Worker, made from the files in `src/widgets/`, which are searched like all others;
- the scripts in `scripts/` and `db/`, which run with the owner's connection, outside the Worker.

The tests cover what a search can't: row-level security on every table, the connector role's narrow rights, the
cross-tenant suite, and two people changing the same stock at once.
