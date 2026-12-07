# Implementation Plan: Step 07 Multi-Tenant MCP Servers and Databases

**Branch**: `main` (no feature branch; `SPECIFY_FEATURE=step-07-multi-tenancy`) | **Date**: 2026-12-06 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/step-07-multi-tenancy/spec.md`

## Summary

Step 06's server becomes multi-tenant by design.
- **The tenant context.** The /mcp guard builds one context per request: company and person from
  the token, role from D1 (read on every request, as before), tier from a `tenants` table in the
  shared database (cached in KV), and a request ID.
- **The router.** One file turns the context into a database connection: shared-tier companies go
  through the shared Hyperdrive binding with the company set per transaction, and the dedicated
  company, `saffron-retail`, through its own binding to its own database, `tenant_saffron`.
- **Migrations.** One numbered set runs in both databases, through `db:migrate:all`.
- **Five new tools**: `list_my_companies`, `get_company_settings`, an admin-only
  `update_company_settings` (cached under `org:<orgId>:settings`), `invite_member` (a link plus the
  matching email, accepted on a new page) and `remove_member`.
- **Changes to step 06's seven tools**: every tool's input becomes a strict object; money carries
  the company's currency; and `list_orders` marks orders at or above the company's threshold.
- **Helpers**: `tenantKey`, `tenantObjectName` and `TenantEnvelope` prepare later steps.
- **The proof**: a cross-tenant suite in `test/tenancy/` tries every way between a shared and a
  dedicated company, and `TENANCY.md` records the comparison, the decision and the results.

## Technical Context

**Language/Version**: TypeScript 7 (strict, `noEmit`, types from `wrangler types`); Node 26 runs the
scripts directly.
**Primary Dependencies**: as step 06, pinned, with no new package: `agents` 0.34.1
(`createMcpHandler`), `@modelcontextprotocol/server` 2.4.0, `zod` 4.6.7, `better-auth` and
`@better-auth/oauth-provider` 1.7.29, `pg` 8.23.1, `wrangler` 4.170.0.
**Storage**:
- Neon Postgres 18, project `learn-mcp`, branches `step-07` (live) and `step-07-dev` (made
  2026-12-06), each with the databases `neondb` (shared) and `tenant_saffron` (dedicated), each
  reached through its own Hyperdrive configuration with caching off.
- D1 `learn-mcp-step-07-auth`, for sign-in only.
- Workers KV `learn-mcp-step-07-cache`, for the tier and settings cache.
**Testing**: Vitest 5.1.2 with `@cloudflare/vitest-plugin` 1.10.2, in the Workers runtime, on a
throwaway local Postgres 16+ with two databases (`stockroom_test`, `stockroom_test_saffron`), a fresh
D1 per test file, and Miniflare's KV.
**Target Platform**: Cloudflare Workers, Streamable HTTP at `/mcp`, MCP 2026-07-28; clients claude.ai,
Claude Desktop and ChatGPT.
**Project Type**: one Worker project in `step-07-multi-tenancy/`.
**Performance Goals**: SC-009: 95% of awake tool calls from claude.ai within 1 s for both tiers. The
cache adds one or two KV reads per call (milliseconds), and saves a database query on most calls.
**Constraints**:
- Free plans (Neon: 7 of 10 branches).
- No secret in git or chat.
- No data in the Worker's memory between requests.
- No tool input names a company or a person.
- Bootcamp files untouched.
**Scale/Scope**: the demo companies plus one dedicated company; 12 tools; one new page; two new
tables; 5 new test files, and step 06's tests updated where answers change.

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - Every story maps to the README's prompts 1 to 8. Optional prompt 6 (single sign-on) is
    explained, not built (the learner's choice, 2026-12-06).
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - The step's `README.md` is never copied or edited.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - The design: the context from the token and D1; the router as the only connection maker; the
    rules forced on all 10 tables that hold company rows; strict inputs; names from `tenantKey`.
  - The tests: `test/tenancy/cross-tenant.test.ts`, `test/tenancy/routing.test.ts`,
    `test/tenant.test.ts`, and step 06's `data-matrix`, `row-level-security` and `query-check`,
    extended to the new tables.
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅
  - `BETTER_AUTH_SECRET` is in `.dev.vars` and in `wrangler secret put`.
  - The owner strings are only in the git-ignored `.env` and `.env.live`.
  - The connector's password is only in the Hyperdrive configurations and the git-ignored `.env`.
  - `.dev.vars.example` and `.env.example` are committed with placeholders.
- [x] **G4 Every Testing target maps to a test or a manual check, and the cross-tenant suite
  runs.** ✅
  - claude.ai and Claude Desktop, and ChatGPT: US6, checked with Playwright, with screenshots.
  - `test/tenancy/` runs in `npm test`.
- [x] **G5 Stack and spec comply.** ✅ `createMcpHandler`, SDK v2 (2.4.0), Zod 4 strict objects, MCP
  2026-07-28. No `McpAgent`, and no `nodejs_compat` flag.
- [x] **G6 The step is isolated.** ✅ Its own folder; the Worker `learn-mcp-step-07`; its own D1,
  branches, two Hyperdrive configurations and KV namespace. Steps 01 to 06 keep theirs.
- [x] **G7 Human in the loop.** ✅
  - Claude doesn't commit or push unless the learner asks in their own words for this step.
  - The D1 database, the dedicated databases, the Hyperdrive configurations, the KV namespace, the
    secret, the deploy and anything on the live branch each wait for a yes.
  - The two branches were made after the learner's yes ("haaaaa", 2026-12-06).

**Re-check after Phase 1**: still ✅ on all seven. The design added no dependency, no bootcamp-file
edit and no secret path. One new right appeared: `stockroom_app` may now `UPDATE`, but only the
setting columns of `company_settings`. It is recorded in data-model.md and tested in
`connector-role.test.ts`.

## Project Structure

### Documentation (this feature)

```text
specs/step-07-multi-tenancy/
├── spec.md              # /sp.specify
├── plan.md              # this file
├── research.md          # R1 to R24
├── data-model.md        # tenants, company_settings, KV keys, invitation states, TenantContext
├── quickstart.md        # setup, tests, Inspector checks, live setup and checks
├── contracts/
│   ├── mcp-tools.md     # 12 tools: annotations, the 5 new ones in full, changes to step 06's
│   ├── pages.md         # GET and POST /accept-invitation
│   └── db-scripts.md    # db:migrate:all, db:connector for two configurations, db:tenant:saffron
├── checklists/requirements.md
└── tasks.md             # /sp.tasks, not made here
```

### Source Code (the step folder is the project root)

A copy of step 06's code (R21). The files this step adds or changes:

```text
step-07-multi-tenancy/
├── TENANCY.md                         # NEW: comparison, decision, data-touch inventory, company life, limits, SSO, suite results
├── NOTES.md                           # NEW for this step
├── wrangler.jsonc                     # CHANGED: name, D1, HYPERDRIVE + HYPERDRIVE_SAFFRON, kv CACHE, date 2026-12-06
├── package.json                       # CHANGED: name; db:migrate:all(:live), db:tenant:saffron(:live)
├── .env.example                       # CHANGED: SAFFRON_DATABASE_OWNER_URL, the second local binding line
├── db/
│   ├── migrations/
│   │   ├── 0011_tenants.sql           # NEW
│   │   └── 0012_company_settings.sql  # NEW
│   ├── runner.ts                      # CHANGED: applyMigrationsToEvery, stops at the first failing database
│   └── seed.ts                        # CHANGED: removeDemoCompany (R24)
├── scripts/
│   ├── migrate.ts                     # CHANGED: --all, every tenant database in order
│   ├── connector-password.ts          # CHANGED: both local lines, both Hyperdrive configurations
│   └── dedicated-tenant.ts            # NEW: D1 org + admin, tenants row, seed into tenant_saffron, then remove the demo rows
├── src/
│   ├── tenant.ts                      # CHANGED: TenantContext (tier, requestId), tenantKey, tenantObjectName, TenantEnvelope
│   ├── tenancy/
│   │   ├── tier.ts                    # NEW: tier from KV, else the shared tenants row
│   │   ├── router.ts                  # NEW: the only reader of Hyperdrive bindings; withTenant()
│   │   ├── settings.ts                # NEW: currencies, defaults, cached read, upsert + cache clear
│   │   └── members.ts                 # NEW: my companies, invitations and removal through the adapter
│   ├── auth/
│   │   ├── mcp-guard.ts               # CHANGED: builds the TenantContext (tier, requestId)
│   │   ├── auth.ts                    # CHANGED: invitationExpiresIn, requireEmailVerificationOnInvitation: false
│   │   ├── invitation-page.ts         # NEW: GET/POST /accept-invitation
│   │   └── page-routes.ts             # CHANGED: routes the new page
│   ├── sales/db.ts                    # CHANGED: TenantContext renamed TenantConnection
│   ├── sales/orders.ts                # CHANGED: large mark (exact paisa)
│   ├── server.ts                      # CHANGED: registers 12 tools with the context
│   └── tools/
│       ├── *.ts (step 06's seven)     # CHANGED: strict inputs, withTenant, company currency
│       ├── list-my-companies.ts       # NEW
│       ├── get-company-settings.ts    # NEW
│       ├── update-company-settings.ts # NEW
│       ├── invite-member.ts           # NEW
│       └── remove-member.ts           # NEW
├── test/
│   ├── global-setup.ts                # CHANGED: two databases
│   ├── tenant.test.ts                 # CHANGED: helper unit tests
│   ├── company-settings.test.ts       # NEW
│   ├── members.test.ts                # NEW: list_my_companies, invite_member, remove_member
│   ├── invitation-page.test.ts        # NEW
│   ├── tenancy/
│   │   ├── cross-tenant.test.ts       # NEW: the nine kinds of attempt, both directions
│   │   └── routing.test.ts            # NEW: each company's data in its own database only
│   └── (step 06's tests)              # CHANGED where answers change: currency, large, strict inputs, 10 tables
└── vitest.config.ts                   # CHANGED: HYPERDRIVE_SAFFRON, CACHE
```

**Structure Decision**: one Worker, as in every step. New tenancy code lives in `src/tenancy/`, so the
"only the router reads a Hyperdrive binding" rule can be checked with one grep:
`grep -rn "HYPERDRIVE" src/ --include=*.ts` should find only `router.ts` and the generated types.

## Design Notes

### A tool call

```text
POST /mcp ──► guard: verify token (org_id, sub)
            ├─ D1: role of sub in org_id (every request)  ── none → 403
            ├─ tier: KV org:<org>:tier, else shared tenants row (company set) → KV, 300 s
            └─ TenantContext { orgId, userId, role, tier, requestId, clientId }
          ──► createServer(ctx) ──► tool (strict input)
            ├─ money tools: settings from KV org:<org>:settings, else company DB → KV
            └─ withTenant(ctx, env, mode, work)
                 router: tier.kind === "shared" ? env.HYPERDRIVE : DEDICATED[tier.binding] (unknown → error)
                 forTenant(conn): BEGIN [READ ONLY]; set_config('app.tenant_id', org, true); work; COMMIT
```

### Changing settings

`update_company_settings` runs in this order:
1. Checks `ctx.role === "admin"`.
2. Upserts the row in a write transaction through the router.
3. Deletes `org:<org>:settings` from KV after the commit.
4. Returns the saved row.

If the cache delete fails, the copy expires within 60 seconds. The failure is logged with the company
and the request ID.

### Inviting and accepting

`invite_member` (admin) works like this:
1. Normalizes the email.
2. Refuses a current member.
3. Sets any pending invitation for that email in this company to `canceled`.
4. Creates the invitation with Better Auth's adapter (48 hours).
5. Returns the link.

The person then:
1. Opens the link and signs in, or signs up, with the invited email on the page.
2. Presses Accept. The page calls `auth.api.acceptInvitation` with the session, and the membership
   row appears.
3. Reconnects in Claude or ChatGPT, and picks the company.

### The order of the live setup (each step after a yes, asked together as in step 06)

1. Copy the step, then `npm ci`, the typecheck and the tests, before any change.
2. Create D1 `learn-mcp-step-07-auth` (`enam`) and apply its migrations.
3. Make `tenant_saffron` on `step-07-dev` and on `step-07`.
4. Run `db:migrate:all`, `db:connector`, the seeds and `db:tenant:saffron` (development); then the
   `:live` versions.
5. Create the two Hyperdrive configurations (through `db:connector:live`) and the KV namespace. Put
   their IDs in `wrangler.jsonc`.
6. Set the secret, then deploy.
7. Check the live server: the 401, the two people, the two-company person, the database check,
   steps 01 to 06, and the screenshots.

### Known limits, for NOTES.md

- Both databases share the `step-07` branch's compute: a busy dedicated company can slow the shared
  one. A Neon project per company would fix that (R2).
- The invitation link is the only proof: addresses aren't verified and no email is sent (the
  learner's choice).
- Settings may be up to 60 seconds old outside the admin's own location. In one rare race (a read
  that fetched the old settings just before a change, and refilled the cache just after it), the
  old values can last about 2 minutes (R9).
- A tier change would take up to 5 minutes to reach every call, but tier moves aren't supported.
- A company with no `tenants` row is served as shared-tier.
- A password rotation updates two Hyperdrive configurations. A failure between them leaves one on
  the old password until the script is re-run.
- The currency is a label: amounts are never converted.
- Migrations 0001 to 0005 load the demo company's rows into every database they run on. The setup
  script copies them into Saffron, then deletes them from `tenant_saffron` (R24). A later migration
  that loads demo rows would need the same clean-up.
- Step 06's limits carry over: Neon's owner bypasses the rules, there is no idempotency key for
  `create_order`, and the CPU is above the free plan's 10 ms.

## Spec Amendments

These parts of spec.md are updated to the plan's decisions:
- **FR-025 and SC-005**: "within 60 seconds" is now KV's usual time, not a hard bound, with about 2
  minutes at worst, because of the race in R9.

And these Assumptions:
- **The dedicated database**: a second database, `tenant_saffron`, on `step-07` and `step-07-dev`
  (R2), instead of "chosen in the plan".
- **The dedicated company**: Saffron Retail Group, ID `saffron-retail`.
- **The Neon branches**: made on 2026-12-06.

## Decisions worth an ADR (only with the learner's consent)

📋 Architectural decision detected: tenant routing. Most companies share one database under forced
row-level security; an enterprise company gets its own database on the same branch, reached
through its own Hyperdrive configuration; and the tier records live in the shared database, cached
in KV. Document reasoning and tradeoffs? Run `/sp.adr step-07-tenant-routing`.

## Complexity Tracking

No gate is violated, so nothing needs justifying. The one choice that adds moving parts, a second
database on the same branch instead of a Neon project, is the smaller of the two (R2).
