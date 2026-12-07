# Research: Step 07 Multi-Tenant MCP Servers and Databases

**Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)

Sources read for these decisions:
- **Docs, through Context7**: Better Auth's organization plugin (v1.7.15, the closest indexed
  release to the step's 1.7.29), Neon's plans page and changelog, Cloudflare's Workers KV pages,
  and Cloudflare's Hyperdrive metrics page.
- **The step 06 code**: the /mcp guard, the company picker, `src/tenant.ts`, `src/sales/db.ts`, the
  tools, the migrations, the test setup and `vitest.config.ts`.
- **Installed packages**: `@modelcontextprotocol/server` 2.4.0 (how it checks tool arguments) and
  `better-auth` 1.7.29 (where `disabledPaths` applies).

Every item below is a decision, with its reason and what else was considered.

## R1. The isolation models, and the choice

- **Decision**: shared tables with row-level security (the pool model) for most companies, and a
  database per company (the silo model) for an enterprise tier. A schema per company (the bridge
  model) is compared in `TENANCY.md`, not built.
- **Rationale**: step 06 already proves the pool model with forced rules and a connector role
  without bypass. A silo is what the large retailer asks for: its rows never share a table with
  anyone else's, and it can be backed up, moved or deleted on its own. A bridge keeps one database
  but multiplies every migration by the number of schemas, without the silo's separate backups.
- **Alternatives**: a database for everyone (strong isolation, but harder migrations and higher
  cost per company); a deployment per customer (every update ships many times).

## R2. Where the dedicated database lives

- **Decision**: a second database, `tenant_saffron`, on the step's own Neon branches, made on
  `step-07` (live) and on `step-07-dev` (development). Each copy gets the same migrations and its own
  seed.
- **Rationale**:
  - The bootcamp gives each step its own branch, made from the last one. A database on the branch
    comes along into step 08's branch with no extra work.
  - `step-07-dev` was made before the dedicated database exists, so it gets its own copy.
  - Neon's roles belong to the branch, so the connector role `stockroom_app` already exists for the
    new database. Its migration grants `CONNECT` on `current_database()`, and it makes the role only
    `IF NOT EXISTS`, so the same migration runs cleanly in a second database.
- **Alternatives**: a Neon project of its own. Neon's Free plan now allows 100 projects, and a project
  gives the company its own compute, storage limit and region, which is Neon's own advice for a
  database per tenant. It was not chosen because every later step would then need branches in two
  projects. `TENANCY.md` records it as the production choice. The router doesn't change: only the
  target of the company's Hyperdrive configuration does.
- **Known limit**: both databases share the branch's compute, so a heavy dedicated company can still
  slow the shared one. It goes in NOTES.md's known limits.

## R3. The tier records

- **Decision**: a `tenants` table in the shared database: the company, its tier (`shared` or
  `dedicated`) and, for a dedicated company, the name of its Hyperdrive binding.
  - The rules are forced on it, so each company can read only its own row.
  - The connector role may only read it.
  - A company with no row is shared-tier, the default, so the companies made at sign-up need no
    row.
  - The answer is cached in KV under `org:<company>:tier` for 5 minutes.
- **Rationale**: the tier is about where business data lives, so it belongs with the business data,
  and the constitution keeps D1 for sign-in data only. The cache saves the shared-database query on
  most calls, and tier moves are out of scope, so 5 minutes is safe.
- **Fail closed**: a binding name that isn't in the router's fixed list is an error, never a fallback
  to the shared database.
- **Alternatives**:
  - A tier column in D1, beside the membership read: one query fewer, but D1 would then hold
    business routing data.
  - No cache: one more query on every call.

## R4. The tenant context

- **Decision**: the /mcp guard builds the context once per request: `{ orgId, userId, role, tier,
  requestId, clientId }`.
  - It extends step 06's `Identity` in `src/tenant.ts`, renamed `TenantContext`.
  - The company and person come from the token. The role comes from D1, read on every request as in
    step 06. The tier comes from R3.
  - `requestId` is a new random UUID. It goes in logs and envelopes.
  - Step 06's connection details type in `src/sales/db.ts`, also called `TenantContext`, is renamed
    `TenantConnection`, so the name means one thing.
- **Rationale**: step 06 already reads the role on every request, so removal and demotion take
  effect on the next call. One more lookup gives the tier. Every tool already receives the guard's
  result.
- **Alternatives**: resolving the tier only when a tool needs the database (fewer lookups for
  `list_my_companies`). Rejected: the README asks for the context once per request, and the KV cache
  makes the lookup cheap.

## R5. The router

- **Decision**: `src/tenancy/router.ts` is the only file that reads a Hyperdrive binding.
  - `withTenant(ctx, env, mode, work)` picks the connection from the context's tier and runs `work`
    through step 06's `forTenant`, with the company set for that transaction.
  - A fixed map turns binding names into bindings: `HYPERDRIVE` for shared, and
    `HYPERDRIVE_SAFFRON` for the dedicated company.
  - Tools stop calling `forTenant({ connectionString: env.HYPERDRIVE.connectionString, … })`, and
    call `withTenant(ctx, env, "read" | "write", …)` instead.
- **Rationale**: one place picks the database, and a check can grep for it. The company is still set
  in the dedicated database, and its rules still apply, as a second guard.
- **Alternatives**: a router that hands tools a client. Rejected: tools would then hold a connection
  outside `forTenant`'s transaction.

## R6. Refusing unknown tool arguments

- **Decision**: every tool's input schema becomes `z.strictObject(...)`.
- **Rationale**: the server package (2.4.0) checks arguments with the tool's schema
  (`validateToolInput`). A strict object refuses unknown keys, and the failure comes back as a tool
  error, like step 06's other input refusals. The JSON Schema then says `additionalProperties:
  false`, so the model is told too. A field naming another company is refused, not silently
  dropped.
- **Alternatives**: `z.object` (unknown keys are dropped, so a test can only show they were ignored).

## R7. Migrations across every tenant database

- **Decision**: step 06's runner, unchanged, run once per database.
  - A new `db:migrate:all` reads the owner connection strings for the shared and the dedicated
    database from the git-ignored `.env`, and `db:migrate:all:live` from `.env.live`.
  - It migrates the shared database first, then each dedicated one. It stops at the first failure
    and names the database.
  - Each migration runs in its own transaction and is recorded with its checksum in that database's
    `meta.schema_migrations`, so a re-run carries on where it stopped.
- **Rationale**: one numbered set of files for every database (FR-018). The runner already locks,
  checks checksums and skips applied files.
- **Alternatives**: a migration list per database. Rejected: the databases would drift.

## R8. The connector role in two databases

- **Decision**: the same branch-level role, `stockroom_app`, connects to both databases, with the
  same password.
  - Migration `0007` grants it `CONNECT` and its table rights in each database.
  - `db:connector` sets the password once, then updates both Hyperdrive configurations.
- **Rationale**: Neon's roles belong to the branch, not to a database. One password means one rotation
  step.
- **Alternatives**: a second role for the dedicated database. It would need a second password and
  second grants, with no gain while both databases share a branch.

## R9. Company settings

- **Decision**: a `company_settings` table in every tenant database.
  - Columns: the company; `currency` (one of PKR, USD, EUR, GBP, AED, SAR); `fiscal_year_start` (1 to
    12, default 7); `sales_threshold` (positive, two decimals, or null); `updated_at`; `updated_by`.
  - A company with no row gets the defaults.
  - The connector role may read and insert rows, and may update only the three setting columns and
    the two audit columns. This is the first `UPDATE` right it has, and it is limited by column. It
    can't delete.
  - KV keeps a copy under `org:<company>:settings`, which expires after 60 seconds, KV's shortest
    expiry. An update writes the database first, then deletes the copy.
- **Rationale**: Cloudflare's KV docs say a change is usually visible at once where it was made, and
  elsewhere within 60 seconds (the default `cacheTtl`), with no hard promise. That gives the spec's
  60-second promise in the usual case. Settings live with the company's other rows, under the same
  rules (README prompt 5).
- **The one race**: a read that fetched the old settings from the database just before an update
  committed can put them back into KV just after the copy was deleted. KV has no compare-and-set to
  rule that out, so the short expiry bounds it instead: the old copy lasts at most 60 seconds, plus
  up to 60 seconds in other locations' caches, so about 2 minutes at worst. It goes in NOTES.md's
  known limits, and FR-025 and SC-005 now say so (plan.md, Spec Amendments).
- **Alternatives**: settings in D1 (not sign-in data); no cache (one more query on every money
  answer).

## R10. The large-order mark

- **Decision**: `list_orders` adds `large: true | false` to each order.
  - The comparison is exact: both amounts become whole paisa as `BigInt`.
  - The threshold comes from the cached settings.
  - The SQL doesn't change, so the page marker and the query check stay as they are.
- **Rationale**: money is a two-decimal string, and floats would misjudge an order of exactly
  10,000.00.
- **Alternatives**: a SQL parameter (exact, but it would change the paging query and its parameter
  numbers).

## R11. Invitations

- **Decision**:
  - `invite_member` writes the invitation through Better Auth's database adapter, so the ID is Better
    Auth's own opaque ID. The email is stored lowercased, with status `pending` and an expiry 48 hours
    ahead. Any earlier pending invitation for that email and company is set to `canceled` first.
  - The tool answers with a link: `<server>/accept-invitation?id=<id>`.
  - The accept page is a page of the server. Without a session, it shows sign-in and sign-up forms.
    With one, it shows the company and the role, and its Accept button calls
    `auth.api.acceptInvitation` on the server, with the browser's session.
  - The organization plugin is configured explicitly with `invitationExpiresIn` at 48 hours and
    `requireEmailVerificationOnInvitation: false`.
- **Rationale**:
  - Better Auth's acceptInvitation already requires a signed-in session whose email matches the
    invitation, and checks that it is pending and not expired.
  - Step 06 turns the plugin's HTTP path off (`disabledPaths`). `better-auth` 1.7.29 applies that
    list only in its HTTP router's `onRequest`, so a call from the server's own page still works,
    while clients still can't reach the endpoint directly.
  - The docs advise requiring verified email when unverified sessions are allowed. This server can't
    verify addresses (it sends no email), so the setting is written down, with the limit, in
    `TENANCY.md` (the learner's choice, 2026-12-06).
  - The tools can't use the plugin's own invite endpoint, because it needs a browser session and the
    tools have an OAuth token (README prompt 5).
- **Alternatives**: writing the invitation with raw D1 SQL (it would skip Better Auth's ID
  generator); adding members directly, with no acceptance step (not the README's flow).

## R12. Removing a member

- **Decision**: `remove_member` finds the member by email within the token's company, refuses the
  caller's own email, and deletes the membership row through the adapter.
  - An email that isn't a member here gets the same words whether or not that person exists
    elsewhere.
  - The removed person's next call fails at the guard's role read, as in step 06.
- **Rationale**: removal must take effect on the next call (FR-003). A company can never be left
  without an admin, because an admin can't remove themselves.

## R13. My companies

- **Decision**: `list_my_companies` reuses the picker's membership query (`src/auth/companies.ts`).
  It returns each company's name and the caller's role there, and marks the token's company as
  current. It shows no company IDs and no tier for the other companies.
- **Rationale**: the same query the picker uses, so the list and the picker always agree. Other
  companies' tiers would mean reading other companies' records.

## R14. Tool annotations

The MCP definitions apply: destructive means "may make updates that aren't additive", and idempotent
means "repeating the call has no further effect".

| Tool | readOnly | destructive | idempotent | openWorld |
| --- | --- | --- | --- | --- |
| `list_my_companies` | true | false | true | false |
| `get_company_settings` | true | false | true | false |
| `update_company_settings` | false | true (overwrites values) | true | false |
| `invite_member` | false | true (cancels an earlier pending invitation) | false (a new link each time) | false |
| `remove_member` | false | true | true | false |

Step 06's seven tools keep their annotations.

## R15. Showing which database each company's queries reached

- **Decision**:
  - **Live**, two read-only checks:
    - Cloudflare's GraphQL Analytics API, `hyperdriveQueriesAdaptiveGroups` per configuration ID:
      each company's calls raise only its own configuration's count. The script from step 06's
      metrics check is reused.
    - As the owner, `pg_stat_activity` on `step-07`, grouped by `datname`: Hyperdrive's
      `stockroom_app` connections, per database.
  - **In tests**, data placement: an order made by each company is found in its own database and in
    no other.
- **Rationale**: the metrics are per configuration, and each configuration reaches one database.

## R16. The test setup

- **Decision**:
  - The global setup makes two throwaway databases, `stockroom_test` and `stockroom_test_saffron`,
    and migrates both with the same runner.
  - `vitest.config.ts` adds `HYPERDRIVE_SAFFRON` to Miniflare's `hyperdrives`, and a `CACHE` KV
    namespace.
  - Each test file still gets a fresh D1.
- **Rationale**: the tests then use the same bindings and the same router as production.

## R17. The cross-tenant suite

- **Decision**: `test/tenancy/` holds the attempts (FR-037) and the data-placement checks (R15). It
  uses two companies seeded from the demo data: a shared one in `stockroom_test`, and
  `saffron-retail` in `stockroom_test_saffron`, with its `tenants` row pointing at
  `HYPERDRIVE_SAFFRON`.
  - Each attempt is written once and run in both directions.
  - The "company filter removed" attempt runs a query with no company filter as the connector, with
    company A set, in each database. It must return only A's rows: none in the dedicated database.
- **Rationale**: one place for the proof (FR-036). The step 06 suites (the data matrix, the query
  check) stay, and now cover the two new tables.

## R18. The company picker on the deployed server

- **Decision**: no change to the mechanism, which is checked live with a person in two companies.
  - The picker stores the choice as the session's active company.
  - The provider reads it back from D1 when issuing the code, and binds the token to it.
  - Better Auth's session cookie cache stays off, so a second connection reads the new choice, not a
    stale copy.
- **Rationale**: step 06 already ran the picker live, but only for people with one company. The
  README warns that a picker can loop once deployed, so US6 tests a two-company person on the live
  server.

## R19. The cache namespace

- **Decision**: one KV namespace, `learn-mcp-step-07-cache`, with the binding `CACHE`.
  - Keys come only from `tenantKey()`: `org:<company>:tier` and `org:<company>:settings`.
  - Values are small JSON objects, with no rows and no secrets.

## R20. New resources and the free plan

- **D1**: `learn-mcp-step-07-auth`, in `enam`, like step 06's (claude.ai's calls arrive in Ashburn).
- **Neon**: branches `step-07` and `step-07-dev`, made on 2026-12-06. The project now has 7 of its 10
  branches. One more database is added on each of the two branches.
- **Hyperdrive**: `learn-mcp-step-07` (shared) and `learn-mcp-step-07-saffron` (dedicated), both on
  the direct host with caching off, as in step 06.
- **KV**: R19.
- Each creation is announced and waits for the learner's yes, as in step 06.

## R21. Copying step 06

Follow AGENTS.md's "Copying a step":
- Copy the source and config, without step 06's `README.md`, `NOTES.md`, `node_modules/`,
  `.wrangler/`, `.dev.vars`, `.env`, `.env.live`, `claude.png` or `chatgpt.png`.
- Rename `06` to `07` everywhere: the Worker name, `package.json`, the server's name and
  `BETTER_AUTH_URL`.
- Set `compatibility_date` to `2026-12-06`, the UTC date.
- Make a fresh `.dev.vars` with a new `BETTER_AUTH_SECRET`.
- Run `npm ci`, the typecheck and the tests before any change.

## R22. Logs

Every log line about company data still starts with the company (FR-008). It now also carries the
request ID, so one call's lines can be found together. It never holds rows or connection details.

## R23. Closing a company

A runbook in `TENANCY.md`, not a tool:
1. Remove its members (D1).
2. Delete its invitations and its organization row (D1).
3. Delete its rows from every table that holds company rows in its tenant database, or drop the
   dedicated database.
4. Delete its `tenants` row.
5. Let its KV keys expire.

No chat should be able to start this.

## R24. The demo rows the migrations load

- **Found while writing the tasks**: migrations `0001` to `0005` load the demo company's
  (`stockroom-demo`) sales and build its tables from them. So running them in `tenant_saffron`
  puts the demo company's rows there too, which would break FR-019: the dedicated database must
  hold only Saffron's rows.
- **Decision**: step 06's migration files stay unedited.
  - `db:tenant:saffron` copies the demo rows into `saffron-retail` with step 06's `seedCompany`.
  - It then deletes the demo company's rows from `tenant_saffron` with a new `removeDemoCompany`
    in `db/seed.ts`, which sets the demo company and runs in one transaction.
  - A re-run finds nothing to copy or delete.
  - The test setup calls the same function on `stockroom_test_saffron`.
- **Rationale**: the migrations must stay the same in every database (FR-018), and a migration that
  has run is never edited. Deleting the rows after the copy keeps both rules.
- **Known limit**: a later migration that loads demo rows would put them back in every dedicated
  database, so it would need the same clean-up. This goes in NOTES.md's known limits and in
  `TENANCY.md`.

## R25. When the tier can't be read (decided while building user story 1)

- **Decision**: when the tier lookup fails, the /mcp guard doesn't refuse the request. The context's
  tier becomes `{ kind: "unknown", reference }`, with the reference of the failure, which forTenant
  has already logged with the company and the request ID.
  - The router refuses every database call for an unknown tier with step 06's retryable message,
    carrying that reference. It never guesses a database.
  - Sign-in and the tools that read only D1 keep working.
- **Rationale**:
  - The model gets the usual "isn't reachable" message as a tool result, and can tell the person to
    try again. A refusal at the guard would reach the client as a broken connection instead.
  - Step 06's test of an unreachable database (`test/db-errors.test.ts`) passes unchanged, as
    FR-039 asks.
- **Known limit**: the tier records live in the shared database. If it is down for longer than the
  5-minute cache, the dedicated company's calls fail at the tier lookup too, although its own
  database is up. FR-020 holds in the other direction: a dedicated database that is down affects only
  its company. A production fix would keep a copy of the tier records outside the shared database.
- **Alternatives**: refusing at the guard with HTTP 503 (simpler, but the client shows a connection
  error and the connection breaks, even for tools that need only D1).
