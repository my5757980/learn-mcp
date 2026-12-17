# Architecture: the server's boundaries

Coding agents write most of this server's code, so nobody reads every line of it. These rules govern
its shape instead (book lesson 15.10). Each rule says which file may do something dangerous, and
`scripts/check-architecture.sh` fails CI when a change does it anywhere else.

The first seven rules were proposed from the code as it stood, and the learner chose them on
2026-12-12. Step 20 adds two (R8 and R9) and lets a few more files do what R5 and R7 govern. They were
written before step 20's code, in a commit of their own.

**Changing a rule.** A rule and the code it governs never change in the same commit. Change the rule
first, in its own commit with the reason, and the code after it. A pull request that moves a boundary
then shows up as a change to this file, which a person reviews.

**Running the check.** `npm run check:architecture` (or `bash scripts/check-architecture.sh`).

| Exit | Meaning |
| --- | --- |
| 0 | every rule holds |
| 1 | a rule is crossed; each place is printed as `R<n> <rule>: <file>:<line>: <the line>` |
| 2 | a folder or an allowed file is missing, or a search failed, so the check can't vouch for the code |

## The rules

### R1 database-driver: only `src/sales/db.ts` imports the database driver

- **Why:** one file opens every connection, sets its timeouts and turns driver errors into safe
  messages. A tool that imported `pg` could open a connection outside the tenant transaction, where
  row-level security has no company set.
- **Allowed:** `src/sales/db.ts`.
- **The check:** an import or require of `pg` (or `pg/…`) anywhere else in `src/`.

### R2 transactions: only `src/sales/db.ts` starts a transaction and sets the company

- **Why:** the company must be set inside the same transaction as the work, with
  `set_config(…, true)`, so it ends at `COMMIT` and can't carry over to the next request on a pooled
  connection.
- **Allowed:** `BEGIN` and `setCompany` in `src/sales/db.ts`; `set_config` only in `db/tenant.ts`, which
  `db.ts` imports. The owner's scripts in `db/` (migrations, the seed) may also start transactions and
  set the company: they run on the learner's computer, not in the Worker. From step 20, `db.ts` also
  asks the one question that has no company yet: `company_for_checkout`, for Stripe's webhook, which
  returns a company's ID and nothing else.
- **The check:** a string that starts with `BEGIN` or `START TRANSACTION`, a call of `setCompany`, or
  `company_for_checkout` anywhere else in `src/`; a call of `set_config` anywhere else in `src/` or
  `db/`.

### R3 hyperdrive: only the tenant router reads a Hyperdrive binding

- **Why:** the router picks a company's database from its tier, shared or dedicated. A tool that read
  `HYPERDRIVE` itself could send a dedicated company's work to the shared database.
- **Allowed:** `src/tenancy/router.ts`.
- **The check:** `HYPERDRIVE` or `HYPERDRIVE_<NAME>` anywhere else in `src/`.

### R4 tool-inputs: no tool takes a company or a person as input

- **Why:** the company and the person come only from the verified token. A tool input for either would
  let the model, or whoever calls the tool, pick another company.
- **Allowed:** nowhere.
- **The check:** a Zod field named `orgId`, `userId`, `companyId` or `tenantId` (or `org_id` and so on)
  in `src/tools/`. Queue messages and Workflow parameters do carry the tenant envelope: the server builds
  them from the verified context, and they live outside `src/tools/`.

### R5 object-names: only the two object clients name a Durable Object, with `tenantObjectName`

- **Why:** an object's name is its key. Built from the verified company and person
  (`org:<orgId>:user:<userId>`), it means one person can never reach another person's draft. Built from
  the company alone (`org:<orgId>`, step 20), it means one company can never use up another's credits.
- **Allowed:** `src/state/user-state-client.ts` and `src/billing/usage-client.ts`, and their calls must
  use `tenantObjectName`.
- **The check:** `getByName`, `idFromName`, `idFromString` or `newUniqueId` anywhere else in `src/`, or a
  call in those files that doesn't use `tenantObjectName`.

### R6 kv-keys: only the settings and tier caches use KV, with keys from `tenantKey`

- **Why:** every KV key starts with the company (`org:<orgId>:…`), so one company's cached settings or
  tier can never be read as another's.
- **Allowed:** `src/tenancy/settings.ts` and `src/tenancy/tier.ts`, with every key made by `tenantKey`.
- **The check:** `CACHE` anywhere else in `src/`; in the two files, a line that uses `CACHE` with a key
  that isn't `key` (made by `const key = tenantKey(…)`) or a `tenantKey(…)` call.

### R7 secrets: each secret is read only where it is needed

- **Why:** the fewer places touch a secret, the fewer places can log it or return it.
- **Allowed:** `BETTER_AUTH_SECRET` in `src/auth/auth.ts`, `src/auth/page-routes.ts`, `src/index.ts`,
  `src/sales/page-marker.ts` and, from step 20, `src/billing/upgrade-link.ts` (which signs a link with a
  key derived from it); `CONFIRM_STATE_KEY` in `src/security/confirm.ts`; `STRIPE_SECRET_KEY` and
  `STRIPE_WEBHOOK_SECRET`, also from step 20, in `src/billing/stripe.ts`.
- **The check:** one of the first two names anywhere else in `src/` (the check allows both in all six
  files), or a Stripe secret anywhere but `src/billing/stripe.ts`.

### R8 plan-changes: only Stripe's webhook changes a company's plan

- **Why:** a plan is what a company paid for. If a tool or a page could write it, someone could get a
  plan without paying, or the server could believe a person who only came back from the payment page.
- **Allowed:** the statements that write `company_plans`, `checkout_sessions` and `stripe_events` live in
  `src/billing/store.ts`, and only `src/billing/webhook.ts` calls `applyPlanEvent`, the one function that
  changes a plan. Nothing in the server writes `plans`: only a migration does.
- **The check:** `INSERT INTO`, `UPDATE` or `DELETE FROM` on those three tables anywhere else in `src/`, or
  on `plans` anywhere in `src/`; and `applyPlanEvent(` outside those two files.

### R9 stripe-client: only `src/billing/stripe.ts` imports Stripe's library

- **Why:** one file makes the client, refuses any key that isn't a test key, and checks a webhook's
  signature. A tool that imported `stripe` could take a payment from inside the chat, or skip those
  checks.
- **Allowed:** `src/billing/stripe.ts`.
- **The check:** an import or require of `stripe` (or `stripe/…`) anywhere else in `src/`.

## What the check can't catch

It reads text; it doesn't understand the code. So it misses:

- code that reaches the same thing another way: a dynamic import, a renamed re-export of `pg`, a
  binding read through a variable (`env[name]`), or a secret copied into another variable and passed on;
- a match in a comment at the end of a line: a line that starts with `//` or `*` is skipped as a
  comment, but any other line counts, even when the match is in its trailing comment;
- whether an allowed file uses its permission well: `db.ts` may import `pg`, and nothing here checks
  what it does with it;
- a tool's input schema built in another file and imported, or an ID field with an unusual name;
- the scripts in `scripts/` and `db/`, which run on the learner's computer with the owner's connection,
  outside the Worker.

The tests cover what a search can't: row-level security, the connector role without `BYPASSRLS`, the
cross-tenant suite and the data matrix (see the test plan in [NOTES.md](./NOTES.md)).
