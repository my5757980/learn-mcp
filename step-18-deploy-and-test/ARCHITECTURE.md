# Architecture: the server's boundaries

Coding agents write most of this server's code, so nobody reads every line of it. These rules govern
its shape instead (book lesson 15.10). Each rule says which file may do something dangerous, and
`scripts/check-architecture.sh` fails CI when a change does it anywhere else.

The rules were proposed from the code as it stands, and the learner chose all seven on 2026-12-12.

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
  set the company: they run on the learner's computer, not in the Worker.
- **The check:** a string that starts with `BEGIN` or `START TRANSACTION`, or a call of `setCompany`,
  anywhere else in `src/`; a call of `set_config` anywhere else in `src/` or `db/`.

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

### R5 object-names: only the user-state client names a Durable Object, with `tenantObjectName`

- **Why:** an object's name is its key. Built from the verified company and person
  (`org:<orgId>:user:<userId>`), it means one person can never reach another person's draft.
- **Allowed:** `src/state/user-state-client.ts`, and its call must use `tenantObjectName`.
- **The check:** `getByName`, `idFromName`, `idFromString` or `newUniqueId` anywhere else in `src/`, or a
  call in that file that doesn't use `tenantObjectName`.

### R6 kv-keys: only the settings and tier caches use KV, with keys from `tenantKey`

- **Why:** every KV key starts with the company (`org:<orgId>:…`), so one company's cached settings or
  tier can never be read as another's.
- **Allowed:** `src/tenancy/settings.ts` and `src/tenancy/tier.ts`, with every key made by `tenantKey`.
- **The check:** `CACHE` anywhere else in `src/`; in the two files, a line that uses `CACHE` with a key
  that isn't `key` (made by `const key = tenantKey(…)`) or a `tenantKey(…)` call.

### R7 secrets: the two secrets are read only where they are needed

- **Why:** the fewer places touch a secret, the fewer places can log it or return it.
- **Allowed:** `BETTER_AUTH_SECRET` in `src/auth/auth.ts`, `src/auth/page-routes.ts`, `src/index.ts` and
  `src/sales/page-marker.ts`; `CONFIRM_STATE_KEY` in `src/security/confirm.ts`.
- **The check:** either name anywhere else in `src/`. (The check allows both names in all five files.)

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
