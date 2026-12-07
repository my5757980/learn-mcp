# Stockroom's tenancy decision record

Stockroom sells one server to many companies, its tenants. This record says how their data is kept
apart, why, and how the server proves it. It was written before any step 07 code changed (README
prompt 2), and is updated as the step is built.

Sources:
- Neon's [multitenancy guide](https://neon.com/docs/guides/multitenancy)
- PostgreSQL's pages on [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
  and [schemas](https://www.postgresql.org/docs/current/ddl-schemas.html)
- The book's lessons
  [18.9](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/what-a-tenant-is/),
  [18.10](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/where-the-tenant-comes-from/),
  [18.12](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/what-else-carries-the-company/),
  [18.14](https://agentfactory.panaversity.org/building-ai-workers/securing-connectors/a-companys-life/),
  [19.7](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/three-ways-to-keep-data-apart/),
  [19.9](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/one-company-per-transaction/),
  [19.11](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/each-companys-own-rules-and-data/)
  and
  [19.12](https://agentfactory.panaversity.org/building-ai-workers/business-data-and-retrieval/proving-the-data-stays-apart/)

## The three ways to keep companies' data apart

| | Shared tables with row-level security | A schema per company | A database (or Neon project) per company |
| --- | --- | --- | --- |
| **Isolation** | Logical. Every row carries `org_id`, and forced row-level security hides other companies' rows, even from a query that forgets its filter. A bug in the policy or in the connector role's rights affects everyone. | Separate tables per company in one database. A query can only reach another company by naming its schema, but every schema shares the same roles and server. | Physical. The company's rows never share a table or a database with anyone else's. A project adds its own compute, storage limit and region. |
| **Cost** | Lowest. One database and one pool for every company. | Low. One database, but the catalog grows with every company. | Highest per company. Each needs its own database, Hyperdrive configuration and migration run. A project also needs its own compute. |
| **Migrations** | Run once, for everyone. | Run once per schema. Slow and easy to leave half-done as companies grow. | Run once per database. Needs one command that walks every tenant database and stops at the first failure. |
| **Noisy neighbours** | One busy company slows everyone sharing the compute. | The same: one database, one compute. | A database on the same branch still shares that branch's compute. A Neon project per company doesn't. |
| **Backups and restore** | One backup for everyone. Restoring one company means extracting its rows. | One backup for everyone, but one schema can be dumped or restored on its own. | Each company is backed up, restored, moved or deleted on its own. |
| **Compliance** | Hardest to prove. "Our data is in a table with others" is a hard sell to an enterprise buyer, and deleting a company means deleting rows everywhere. | Easier to explain than shared tables, but still one database, one region and one set of credentials. | Easiest. Deleting a company drops its database, and a project can sit in the region its contract asks for. |

## The decision

- **Most companies share tables, under row-level security.** This is the `shared` tier, and the
  default: a company with no tier record is shared. Step 06 already forces the rules on every table
  that holds company rows, and sets the company for one transaction at a time, through a connector
  role that can't bypass them.
- **An enterprise company gets a dedicated database.** This is the `dedicated` tier. The first such
  company is Saffron Retail Group (made up, ID `saffron-retail`), Stockroom's large retailer. Its
  rows live only in `tenant_saffron`, reached through its own Hyperdrive configuration. The same
  migrations and the same rules apply there too, so its rows stay protected even inside its own
  database.
- **Where the dedicated database lives**: a second database on the step's own Neon branches, so it
  moves into the next step's branch with no extra work.
  - For production, a Neon project per enterprise company is the better choice, as Neon's guide
    advises for a database per tenant: it gives the company its own compute, storage limit and
    region. Neon's free plan allows 100 projects.
  - It wasn't chosen here, because every later step would then need branches in two projects.
  - The router wouldn't change: only the target of the company's Hyperdrive configuration would.
- **A schema per company is not built.** It multiplies every migration by the number of companies,
  without the separate backups, compute or region that make a dedicated database worth its cost.
- **Why this mix**: Stockroom's customers are mostly small distributors, for whom shared tables are
  cheap and, with forced rules, safe. The few enterprise buyers who need physical separation pay
  for it. No tool knows which tier it serves: one router makes that choice.

## Where the server touches company data, and how each place gets the tenant context

| Place | What it touches | How it gets the company |
| --- | --- | --- |
| The /mcp guard | D1: the person's membership and role. The `tenants` table, through the cache. | It verifies the token, then builds one tenant context per request: the company and the person from the token, the role from D1 on every request, the tier, and a request ID. |
| The 12 tools | Business rows, settings and memberships | Each receives the tenant context from the guard. None takes a company or a person as input, and every input schema refuses unknown fields. |
| The router (`src/tenancy/router.ts`) | The shared database or the company's own | The only code that reads a Hyperdrive binding. It picks the connection from the context's tier, and sets the company for that transaction only. |
| The cache (Workers KV) | `org:<company>:tier` and `org:<company>:settings` | Every key comes from `tenantKey()`, from the context's company. |
| Log lines | Errors about company data | Each line starts with the company, carries the request ID, and holds no rows and no connection details. |
| The company picker (`/choose-company`) | The person's memberships in D1 | The browser session. It offers only the person's own companies, and refuses any other. |
| The consent page (`/consent`) | The session's active company, which the connection gets | The page names the company and its form carries it. An Allow is refused (409) when the session's company is no longer that one, as when another tab of the same browser chose a different company after the page opened (found in the T092 review). |
| The invitation page (`/accept-invitation`) | One invitation, and a new membership | The browser session. Better Auth checks the signed-in email, the invitation's status and its expiry, and that the inviter is still a member. The page then checks, in D1, that the inviter is still an admin. It never sees an MCP token. |
| The member tools | D1's `member` and `invitation` rows | They write through Better Auth's adapter, only for the context's company, after checking the caller's admin role themselves. |
| The scripts (`migrate`, `seed`, `connector-password`, `dedicated-tenant`) | Every tenant database, as its owner | Run by the learner on their computer, never by a request. The seed scripts set the company for each transaction. |
| Resources and prompts | Nothing | The server has had none since step 05. |
| Background work | Nothing yet | The `TenantEnvelope` type (`{ orgId, userId, requestId }`) is ready for steps 12 to 15. |

## The router and the migrations

**How a call reaches its company's database** (`src/tenancy/router.ts`):
1. The guard puts the tier into the tenant context: `shared`, `dedicated` with the name of a
   binding, or `unknown` when the tier couldn't be read on this request.
2. Every tool runs its queries through `withTenant(ctx, env, "read" | "write", work)`. No tool names
   a database or chooses one by the tier. `list_my_companies` only reports the tier to the person,
   through `src/tenancy/members.ts`, so no tool file mentions it (FR-014's check).
3. The router picks the connection:
   - `shared`: the shared database, through `HYPERDRIVE`.
   - `dedicated`: the binding the tier record names, looked up in a fixed switch that holds only
     `HYPERDRIVE_SAFFRON`. A name read from a database row can't pick any other binding.
   - `unknown`: no database. The call gets step 06's retryable "can't be reached" message.
4. The work runs in one transaction with the company set, through step 06's `forTenant`, so the
   rules apply inside the dedicated database too, as a second guard.

**What fails closed**:
- A tier record that names a binding the code doesn't know gets "This company's data isn't set up
  correctly. Contact Stockroom support. (ref …)". The log line names the company and the binding.
  The call never falls back to the shared database.
- When one database is down, only its own companies get the "can't be reached" message. The others
  keep working, in both directions (`test/router.test.ts`).

**One set of migrations for every database**:
- `npm run db:migrate:all` (and `db:migrate:all:live`) applies the files in `db/migrations/` to
  every tenant database, the shared one first, through the same runner the tests use.
  - It stops at the first failure, naming the database and the migration.
  - Each migration is its own transaction, so a re-run carries on where the last run stopped.
  - It exits 1 unless every database ends with the same list.
- `npm run db:migrate` still migrates only the shared database, as in step 06.

**The dedicated database holds only its own company's rows**:
- Migrations `0001` to `0005` load the demo company into every database they run on. So
  `npm run db:tenant:saffron` copies the demo sales into `saffron-retail`, then deletes the demo
  company's rows (`removeDemoCompany`).
- Known limit (research R24): a later migration that loads demo rows would put them back in every
  dedicated database, so it would need the same clean-up after it runs there.
- The `tenants` table exists there too, because the migrations are the same, but it stays empty:
  tiers are read only from the shared database.

**One connector password for both**: `stockroom_app` belongs to the Neon branch, not to one
database.
- `npm run db:connector` sets one new password and writes both local connection strings into `.env`.
- `npm run db:connector:live` creates or updates both Hyperdrive configurations, each with caching
  off.

**Adding another enterprise company** needs no tool change. It needs:
- its database, and its owner connection string in the git-ignored `.env` files
- an entry in `TENANT_TARGETS` (`db/connector.ts`), a Hyperdrive configuration and a binding in
  `wrangler.jsonc`
- a line in the router's switch
- its tier record in the shared database, written by a setup script like `dedicated-tenant.ts`

**The evidence, from `step-07-dev` on 2026-12-06** (`npm run dev`, with both bindings pointed at
the branch through Neon's pooler):

| Check | Result |
| --- | --- |
| `npm run db:migrate:all`, three runs | First: `neondb` 1 applied (`0011_tenants.sql`), `tenant_saffron` 11 applied. Then 0 applied in both, twice, and "Every tenant database has the same 11 migrations." |
| `npm run db:tenant:saffron`, twice | First: the D1 company with its admin, the tier record, 1,461 rows copied into `saffron-retail`, then 1,461 demo rows removed. Second: everything already there, nothing copied, nothing removed. |
| Saffron's admin signs in again | The company picker offered two companies, their own and Saffron Retail Group. The token was for `saffron-retail`. |
| `create_order` as Saffron's admin | Order #1201 saved. Saffron's `list_orders` then starts with #1201; the shared admin's still starts with #1200. |
| Owner counts, read-only, on `tenant_saffron` | Only `saffron-retail`, in all eight tables, with 201 orders and 401 order lines. `tenants` is empty. |
| Owner counts, read-only, on `neondb` | `saffron-retail` has 0 rows in all eight tables, and one tier record: `dedicated`, `HYPERDRIVE_SAFFRON`. |

## A company's life

- **Created at sign-up.** Every new account gets a personal company, with the person as its admin
  (step 04's sign-up hook, `createPersonalCompany` in `src/auth/companies.ts`). Nobody can create a
  company over HTTP: the plugin's create path is off. A new company has no tier record, so it is
  shared. A dedicated company is set up by the learner's script (`npm run db:tenant:saffron`), never
  by a request.
- **Joined by invitation.**
  1. An admin calls `invite_member` with an email and a role (member by default). The invitation is
     written through Better Auth's adapter, pending for 48 hours, with the admin as its inviter. Any
     earlier pending invitation for that email in the company is canceled first.
  2. The admin sends the link (`/accept-invitation?id=…`) to the person. The server sends no email.
  3. The person signs in or signs up on that page with the invited email, and accepts. Better Auth's
     `acceptInvitation`, called on the server, adds the membership with the invited role and closes
     the invitation. The page first checks, in D1, that the inviter is still an admin: an invitation
     carries its inviter's authority, so a demoted or removed admin's links stop working.
  4. They now belong to two companies, so their next connection shows the company page, and they pick
     one. `list_my_companies` shows all their companies, and the one each connection works in.
- **Left by removal.** An admin calls `remove_member` with the person's email. Only the membership row
  goes: the account and the person's other companies stay. The guard reads the role from D1 on every
  request, so their next request to this company gets 403 (`test/members.test.ts`).
  - An admin can't remove themselves, so the admin who acts always stays.
  - Known limit: two admins who remove each other at the same moment can both succeed, because each
    request checked its own caller before the other's removal. The company is then left with no
    admin, and Stockroom's support adds one back in D1.
  - Nobody leaves on their own: the plugin's leave path is off, so an admin removes them.
- **Closed by a runbook, never from a chat** (research R23). No tool deletes a company. Stockroom's
  support, as the owner of each database:
  1. Removes its members (D1). From then on the guard refuses every token for the company, so nothing
     reaches it while the rest is cleaned up.
  2. Deletes its invitations and its organization row (D1).
  3. Deletes its rows from every table that holds company rows in its tenant database, or drops the
     dedicated database.
  4. Deletes its `tenants` row.
  5. Lets its KV keys expire: the tier copy within 5 minutes, the settings within 60 seconds.

## The invitation limit

This server sends no email, and it can't check that a person owns an email address: step 04's
accounts are email and password, with no verification. So accepting can't require a verified email
(`requireEmailVerificationOnInvitation: false` in `src/auth/auth.ts`), and **the link is the only
proof** (the learner's choice, 2026-12-06).

- Whoever has the link and signs in with the invited email can accept. Someone who gets the link and
  signs up with that address before its owner does joins the company in their place.
- So an admin must send the link only to the person invited, over a channel they trust.
- What limits the damage:
  - The link works for 48 hours, and only once.
  - Inviting the same email again cancels the earlier link.
  - An account with any other email gets one message, which names no company.
  - An admin sees every member with `list_company_members`, and can remove anyone with
    `remove_member`.
- What a production server would add: send the link by email itself, turn on email verification, and
  set `requireEmailVerificationOnInvitation: true`, so only the address's owner can accept.
- Known limit (T092 review): `invite_member` checks, cancels the earlier link and creates the new one
  in separate steps, not one transaction. Two invitations for the same address at the same moment
  can leave two working links, for the same company and address.

## Single sign-on

Not built (the learner's choice, 2026-12-06). This is how it would work with Better Auth's
`@better-auth/sso` plugin, as its [documentation](https://better-auth.com/docs/plugins/sso)
describes it.

- **Linking a company's provider.** An admin of the company registers the company's identity provider
  (OIDC or SAML) with `registerSSOProvider`: an ID for the provider, its issuer, the company's email
  domain, and `organizationId`, the company's ID. The plugin refuses anyone who isn't an owner or an
  admin of that company. From then on, a person who signs in through that provider joins the company
  with the plugin's `defaultRole` (member), or with the role a `getRole` function reads from the
  provider's answer.
- **Signing in.** The sign-in page would ask for the email, and the plugin would pick the provider by
  its domain (or by the company's slug), then send the browser to the company's provider. With domain
  verification on, a provider signs no one in until the company proves it owns the domain, so one
  company can't claim another's addresses.
- **How it differs from step 04's setup.**
  - Today this server keeps each person's password, anyone can sign up, and people join a company
    only by invitation.
  - With SSO, the company's provider keeps the passwords and decides who may sign in, and people join
    the company on their first sign-in, with no invitation.
  - The OAuth side doesn't change: this server still issues its own tokens to Claude and ChatGPT, each
    for one company, and the guard still reads the person's role from D1 on every request. SSO only
    changes how a person proves who they are on the sign-in page.
  - A person the company removes in its provider can't sign in again, but their membership here and
    their existing connections stay until an admin removes them: the guard checks D1, not the
    provider.
- **A person in two companies.** SSO decides who the person is, not which company a connection is for.
  - One account can have many memberships: the company whose provider they sign in through, their
    personal company, and any company that invited them.
  - The company page still asks them to pick on every new connection, and each token is still for
    one company.
  - If they already have a password account with the same email, the plugin links their SSO sign-in
    to it on its own only when that account's email is verified (and the provider's domain is). This
    server never verifies emails, so that sign-in fails with "account not linked" until support links
    the two, which the plugin's `resolveUser` option can do.

## The cross-tenant suite's results

The suite is `test/tenancy/cross-tenant.test.ts`, and `npm test` runs it with everything else
(FR-036, FR-037; README prompt 7). It acts as one company and tries to reach the other, with the two
companies of the tenancy tests:

- `fixture-a`, a shared-tier company, whose rows sit in `stockroom_test` beside everyone else's
- `saffron-retail`, the dedicated company, whose rows are only in `stockroom_test_saffron`, the test
  stand-in for Neon's `tenant_saffron`

Each attempt is written once and runs in both directions: as `fixture-a` trying to reach
`saffron-retail`, and the other way round. Attempts that would write if there were a bug act as a
copy of the caller (a new company of the same tier, with the same rows). Other tests hold the fixture
companies' answers, so nothing ever writes to them.

| Attempt | How it is tried | What happened, in both directions | Test |
| --- | --- | --- | --- |
| Guessed order numbers | Step 06's contract has one input that names an order: `list_orders`' `cursor`, which carries an order's date and number. The suite tries the other company's real marker, and the caller's own marker with its position changed to each of the other company's orders | Refused every time: "That page marker isn't valid for these filters. Call list_orders again without a cursor to start from the newest order." The caller's own marker still gives the caller's own next order | `1. guessed order numbers: …` |
| The other company's customer numbers and product codes | `list_orders` filtered by the other company's customer and product (customer 9 and `P-9` as `fixture-a`; customer 3 and `P-1` as `saffron-retail`), and `create_order` with them, as the caller's copy | `list_orders`: no orders. `create_order`: "no customer with number 9 was found…" and "no product with code P-9 was found…" (3 and `P-1` the other way). No order was saved for either company, in either database | `2. the other company's customer number and product code: …` |
| The other company's settings key | A value planted in the cache under `org:<other>:settings`: SAR, January, a threshold of 1.00 | The caller got its own settings (PKR, July, no threshold), first from its database, then from its own cache entry. The other company's own call did read the planted value, so it sat where a mistake would find it. Every cache key started with `org:<company>:` | `3. the other company's settings key: …` |
| A query with its company filter removed | `SELECT org_id, count(*) … GROUP BY org_id`, with no `WHERE`, on `orders`, `company_settings` and `tenants`, as the connector. Once through `withTenant`, and once straight on the other company's database with the caller's company set | Through the router: exactly the caller's own rows. On the other database: none, except the one row a dedicated company may see there, its own tier record in the shared database, which is where the guard reads it. Both databases held other companies' orders, so the rules really did hide something | `4. public.orders …`, `4. public.company_settings …`, `4. public.tenants …` |
| Picking the other company | A person who belongs to their own company and the caller's signs in. The company page offers the caller's company, never the other. They post the other company's ID anyway | 400, "Choose one of the companies listed here.", no redirect, and no page names the other company. D1 holds no consent, token or session for it | `5. picking the other company on the company page: …` |
| A call after removal | The caller's admin removes a member with `remove_member`; the member calls again with the same token | 403, `-32001`, "You are not a member of this company any more. Disconnect the Stockroom server and connect it again.", for `tools/list` and `tools/call` alike | `6. a call after removal: …` |
| Admin tools after demotion | An admin is made a member in D1, and calls again on the same connection | `update_company_settings`, `invite_member`, `remove_member` and `list_company_members` each answer "Only company admins can … Your role in this company is member." No settings row or invitation was written, and nobody was removed | `7. admin tools after demotion: …` |
| An argument naming the other company | `org_id`, `orgId`, `company` (its name) and `user_id` (its admin's ID), each added to valid arguments, on all 12 tools, as the caller's copy | 48 refusals in each direction, each "Input validation error: …" naming the field, with no structured content. No order, settings row or invitation was saved | `8. an argument naming the other company, on all twelve tools: …` |
| The other company's invitation link | A member of the caller's company, signed in, opens a link the other company's admin made for another email, and presses Accept | 403 for the page and for Accept: "This invitation can't be used by the account you're signed in with. Ask the company's admin for a new link." No company is named. The person didn't join, and the invitation is still pending | `9. the other company's invitation link, …` |
| Resources and prompts | `resources/list`, `resources/templates/list`, `resources/read` with a URI naming the other company, `prompts/list` and `prompts/get` | `-32601` (method not found) for each. The server declares tools only, so its 12 tools are all there is to attack | `lists no resources and no prompts, …` |

All 24 tests pass, 12 in each direction, which means every attempt failed. Step 06's own proofs
still run beside them: the data matrix (`test/data-matrix.test.ts`), the database rules
(`test/row-level-security.test.ts`), and the router's tests (`test/tenancy/routing.test.ts`).

### Three planted bugs

To check that the suite would notice a real mistake, three bugs were planted, one at a time. The
first run, with bug (a), was the whole suite, but the computer ran low on memory and the run was
stopped. So with each bug, the cross-tenant suite and the three test files of the code it touched
ran, one file at a time. Each bug was then undone, and the file was checked byte for byte against
its backup.

| Bug | What it does | Tests that failed |
| --- | --- | --- |
| (a) The router sends dedicated companies to `HYPERDRIVE` (`src/tenancy/router.ts`) | `saffron-retail`'s calls reach the shared database, where it has no rows | 12 of 57. In the suite, 5: attempt 1 in both directions, and as `saffron-retail`, attempt 2 and attempt 4 on `orders` and on `tenants`. Also `test/tenancy/routing.test.ts` (3), `test/router.test.ts` (3) and `test/company-settings.test.ts` (1) |
| (b) `list_orders`' input goes back to `z.object` (`src/tools/list-orders.ts`) | An extra field such as `org_id` is dropped without a word, instead of refused | 6 of 136. In the suite, 2: attempt 8 in both directions. Also `test/strict-inputs.test.ts` (2), `test/contract.test.ts` (1) and `test/list-orders.test.ts` (1) |
| (c) The settings key is built without the company (`src/tenancy/settings.ts`, where it reads and where it clears the cache) | Every company shares one cached copy of the settings | 10 of 97. In the suite, 2: attempt 3 in both directions, because the other company's own call no longer found the value planted under its key. Also `test/company-settings.test.ts` (6), `test/list-orders.test.ts` (1), and `test/currency.test.ts` (1): "leaves another company in PKR" failed because the other company was shown USD, a real leak between companies |

Every bug was caught, by the cross-tenant suite and by the tests of the code it touched, so no new
test was needed. After the last undo, and the fix from the review before the deploy (`NOTES.md`),
the whole suite ran once more, one file at a time: 42 files and 685 tests, all passing.
