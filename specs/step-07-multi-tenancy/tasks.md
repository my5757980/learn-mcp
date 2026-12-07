---

description: "Task list for Step 07 Multi-Tenant MCP Servers and Databases: one tenant context per call, a router to a dedicated database, company settings, members, and the cross-tenant suite"
---

# Tasks: Step 07 Multi-Tenant MCP Servers and Databases

**Input**: Design documents from `specs/step-07-multi-tenancy/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/mcp-tools.md,
contracts/pages.md, contracts/db-scripts.md, quickstart.md

**Tests**: Included, for three reasons:
- The success criteria need automated tests: SC-001 to SC-008 and SC-014.
- Constitution Principle V maps every requirement to a check, and from step 7 the cross-tenant
  suite must run (plan.md, G4).
- README prompts 3 and 7 ask for them by name: the negative tests (a removed member's token, a
  demoted admin calling an admin tool, a tool argument naming another company), the helpers' unit
  tests, and the suite in `test/tenancy/`.

Tests are written first, and they must fail before the code that makes them pass.

**Organization**: Tasks are grouped by user story, so each story can be built and checked on its
own. US1 to US5 are built and checked locally, on the test server and the `step-07-dev` branch. US6
starts with the review before the deploy, then deploys once, because nothing goes live before the
cross-tenant suite (US5) passes.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task belongs to (US1 to US6 in spec.md)

## Path conventions

The step folder `step-07-multi-tenancy/` is the project root. Paths are relative to it, unless
they start with `specs/`. Run every command from the step folder.

## Rules for every task

- **Account changes** (FR-043): each one waits for the learner's yes:
  - creating the D1 database `learn-mcp-step-07-auth` (T005)
  - creating the database `tenant_saffron` on `step-07-dev` (T007) and on `step-07` (T077)
  - creating the Hyperdrive configurations `learn-mcp-step-07` and `learn-mcp-step-07-saffron`
    (T079), and the KV namespace `learn-mcp-step-07-cache` (T080)
  - applying the remote D1 migrations, and setting `BETTER_AUTH_SECRET` (T081)
  - anything on the `step-07` branch: the migrations, the connector's password, the seeds, the
    dedicated company's setup, and the read-only checks
  - deploying

  When to ask:
  - T005 and T007 are asked together, at T001.
  - The live setup (T077 to T083) is asked together, at T077, as in step 06.
  - The Neon branches `step-07` and `step-07-dev` already exist (approved on 2026-12-06). As in
    step 06, work inside the existing databases of `step-07-dev` needs no separate yes.
- **Secrets**: no secret appears in output, chat, specs, NOTES.md, TENANCY.md, screenshots or logs.
  That covers `BETTER_AUTH_SECRET`, both owner connection strings, the connector's password, and
  Wrangler's sign-in token. Scripts write them only to git-ignored files, or hand them to Wrangler
  without a shell.
- **Postgres in tests**: the test server is shared by every test file and every run.
  - Every test that writes uses a new company: `newSharedCompany()` or `newDedicatedCompany()`
    (T034), or step 06's `uniqueOrgId()`.
  - Other tests hold the answers of these companies, so they are never written to: `fixture-a`,
    `fixture-b` and `stockroom-demo` (in `stockroom_test`), and `saffron-retail` (in
    `stockroom_test_saffron`).
- **KV in tests**: tests that read or write the cache use new companies, so no test sees another
  test's cached copy.
- **Only the router reads a Hyperdrive binding** (FR-014): from T027 on, no file in `src/` except
  `src/tenancy/router.ts` reads `HYPERDRIVE` or `HYPERDRIVE_SAFFRON`, and no tool or query function
  looks at the tier.
- **Node scripts**: `db/` and `scripts/` run in Node 26, which strips TypeScript types without
  compiling.
  - They use only erasable syntax, `import type` for types, `.ts` extensions in relative imports,
    and `import pg from "pg"`.
  - Code in `db/` uses no Node APIs, so the tests run it in workerd.
- **Migrations**: a migration file has no `BEGIN` or `COMMIT`, because the runner wraps each file
  in one transaction. Step 06's `0001` to `0010` are never edited. Once `0011` or `0012` has run on
  `step-07-dev` or `step-07`, it is never edited either.
- **Planted bugs** (T074): planted one at a time, recorded, then undone. None is ever left in the
  code.
- **Bootcamp files**: `README.md`, `AGENTS.md`, `CLAUDE.md`, `SUBMITTING.md`, `docs/`, `assets/`
  and `.claude/skills/` are never edited. The step README's practice questions are never opened.
- **Git**: Claude doesn't commit, tag or push unless the learner asks in their own words for this
  step (T097).
- **This computer**: 3.9 GB of memory. Run heavy commands (tests, `wrangler dev`, the type check)
  one at a time, in the foreground.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Copy step 06 into the step folder, following AGENTS.md "Copying a step" (README
prompt 1). The copy gets its own Worker name, D1 database, test server, and a dedicated database on
`step-07-dev`. `step-07-multi-tenancy/README.md` is bootcamp-owned and is never edited or
overwritten.

- [X] T001 Show the learner the copy plan for `step-07-multi-tenancy/` before creating anything,
  and ask for the yes for T005 and T007 in the same question:
  - **Copy** every file and folder of `step-06-neon-production/`, except the skip list.
  - **Skip**:
    - `README.md` (step 07 has its own), `NOTES.md`, `claude.png` and `chatgpt.png`
    - `node_modules/`, `.wrangler/` and `dist/`
    - `.dev.vars`, `.env` and `.env.live`
    - `worker-configuration.d.ts`, which `npm run typecheck` makes again
  - **Rename**: as in T003.
  - **Create**, each with approval:
    - now: the D1 database `learn-mcp-step-07-auth` in `enam`, and `tenant_saffron` on
      `step-07-dev`
    - later, at T077 to T081: `tenant_saffron` on `step-07`, the two Hyperdrive configurations, the
      KV namespace and the secret
  - **Already made**: the Neon branches `step-07` (from `step-06`) and `step-07-dev` (from
    `step-07`).
  - **By hand**: the approvals, the Cloudflare sign-in if Wrangler asks, and the Reflection.
- [X] T002 Copy the files listed in T001 into `step-07-multi-tenancy/`, without touching
  `step-07-multi-tenancy/README.md`.
- [X] T003 Rename step 06 to step 07:
  - **`wrangler.jsonc`**:
    - `name` becomes `learn-mcp-step-07`.
    - The D1 `database_name` becomes `learn-mcp-step-07-auth`. Its `database_id` is a placeholder of
      zeros until T005.
    - The `HYPERDRIVE` binding's `id` is a placeholder of zeros until T079. It is never step 06's ID,
      so this step can't reach the `step-06` branch.
    - `BETTER_AUTH_URL` becomes `https://learn-mcp-step-07.yaseen-fde.workers.dev`.
    - `compatibility_date` becomes today's date in UTC (`date -u +%F`; 2026-12-06 when planned).
    - Update the comments.
  - **`package.json`**: the `name` `learn-mcp-step-07`, and a description of step 07.
  - **`src/server.ts`**: the server name `learn-mcp-step-07`.
  - **`test/global-setup.ts`** and **`vitest.config.ts`**: the cluster folder
    `join(tmpdir(), "learn-mcp-step-07-pg")` and the default port `54331`, so step 06's test server
    is never touched.
  - **Comments**: any comment in `src/`, `test/`, `db/` or `scripts/` that names the step or its
    branches (`step-06`, `step-06-dev`).

  Then search the folder for `step-06`, `step_06` and `54330`. Every hit that remains must be a
  deliberate reference to the earlier step.
- [X] T004 Add four scripts to `package.json`, as in
  `specs/step-07-multi-tenancy/contracts/db-scripts.md`:
  - `"db:migrate:all": "node --env-file=.env scripts/migrate.ts --all"`
  - `"db:migrate:all:live": "node --env-file=.env.live scripts/migrate.ts --all"`
  - `"db:tenant:saffron": "node --env-file=.env scripts/dedicated-tenant.ts --local"`
  - `"db:tenant:saffron:live": "node --env-file=.env.live scripts/dedicated-tenant.ts --remote"`

  No package is added or changed (plan.md, Technical Context).
- [X] T005 Create the D1 database, after the yes from T001 (research R20):
  - Run `npx wrangler d1 list` to count the databases. If there are already 10, stop and show
    `docs/costs-and-cleanup.md`.
  - Run `npx wrangler d1 create learn-mcp-step-07-auth --location enam`.
  - Put the new `database_id` in `wrangler.jsonc`, with a short comment that the ID is an
    identifier, not a secret.
- [X] T006 [P] Write the example files and the local secrets file:
  - **`.dev.vars.example`**: `BETTER_AUTH_SECRET=change-me` and
    `BETTER_AUTH_URL=http://localhost:8787`.
  - **`.env.example`**: the four empty lines of the table in
    `specs/step-07-multi-tenancy/contracts/db-scripts.md`:
    - `DATABASE_OWNER_URL` and `SAFFRON_DATABASE_OWNER_URL`
    - the two `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_…` lines

    Each line gets a comment saying which branch and database it is for, and who writes it.
  - **`.dev.vars`** (untracked):
    - a new 32-byte base64url `BETTER_AUTH_SECRET`, written straight to the file and never printed
    - `BETTER_AUTH_URL=http://localhost:8787`
- [X] T007 Create `tenant_saffron` on `step-07-dev`, after the yes from T001 (research R2):
  - Run `MSYS_NO_PATHCONV=1 npx -y neonctl@9.13.0 databases create --project-id <learn-mcp project
    id> --branch step-07-dev --name tenant_saffron --owner-name neondb_owner < /dev/null`. It prints
    no connection string. If it waits at a hidden prompt, add `--org-id <org id>`.
  - Check with `databases list --project-id <learn-mcp project id> --branch step-07-dev` that the
    branch has `neondb` and `tenant_saffron`.
- [X] T008 Write `.env` with both `step-07-dev` owner URLs, never printing them:
  - `DATABASE_OWNER_URL` from `npx -y neonctl@9.13.0 connection-string step-07-dev --project-id
    <learn-mcp project id> --org-id <org id> --role-name neondb_owner --database-name neondb
    < /dev/null`, inside `$( … )`, as in quickstart.md.
  - `SAFFRON_DATABASE_OWNER_URL` the same way, with `--database-name tenant_saffron`.
  - Check only three things: both lines start with `postgresql://`, neither host has `-pooler`, and
    the second line's path is `/tenant_saffron`.
  - Run `git check-ignore -v` on `.dev.vars`, `.env` and `.env.live`. All three must be ignored.
- [X] T009 Take a baseline before any other change:
  - Run `npm ci`, then `npm run typecheck`, which makes `worker-configuration.d.ts` again.
  - Run `npm test`. Step 06's whole suite (502 tests) must pass under the new name, port and folder.

  Record the count in `NOTES.md` (T010).
- [X] T010 Start `step-07-multi-tenancy/NOTES.md`:
  - Put the planned live address `https://learn-mcp-step-07.yaseen-fde.workers.dev/mcp` first,
    marked as not yet deployed (FR-045).
  - Write the README prompt 1 section:
    - what was copied, renamed and created
    - the two branches made during the plan
    - what the learner did by hand
    - the baseline count

**Checkpoint**: step 06's server runs as `learn-mcp-step-07`, with its own test server and D1
database, and `tenant_saffron` exists on `step-07-dev`.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Before any code changes, the tenancy decision record (README prompt 2). Then the
second test database, the two new bindings, and one rename that every story needs.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

- [X] T011 [P] Write the first version of `TENANCY.md` (README prompt 2; FR-041; US2 acceptance 6),
  with no code change:
  - **The comparison**: three models on six criteria (isolation, cost, migrations, noisy
    neighbours, backups and compliance):
    - shared tables with row-level security
    - a schema per company
    - a database, or a Neon project, per company

    Cite Neon's multitenancy guide and the book lessons in the README's "Learn first".
  - **The decision and why**: shared tables for most companies, and a dedicated database for an
    enterprise tier, `tenant_saffron`, on the step's own branches. A Neon project per company is the
    production choice (research R1, R2).
  - **Where the server touches company data**, and how each place gets the tenant context:
    - the 12 tools and the router
    - the cache keys, for the tier and the settings
    - the log lines, and the guard's D1 reads
    - the company picker and the invitation page
    - the scripts that run as the owner

    The server has had no resources or prompts since step 05.
  - **Headings only** for the rest, filled later:
    - how a company is created, joined, left and closed (T070)
    - the invitation limit (T070)
    - single sign-on (T070)
    - the suite's results (T075)
- [X] T012 Add the two bindings to `wrangler.jsonc`, then run `npm run typecheck` so
  `worker-configuration.d.ts` has both:
  - A second `hyperdrive` entry, `HYPERDRIVE_SAFFRON`. Its `id` is a placeholder of zeros until
    T079, with a comment that it reaches `tenant_saffron` only.
  - `kv_namespaces` with the binding `CACHE`. Its `id` is a placeholder until T080, with a comment
    that every key comes from `tenantKey()`.
- [X] T013 [P] Make the second test database in `test/global-setup.ts` (research R16):
  - Drop and create `stockroom_test_saffron` beside `stockroom_test`, with `stockroom_owner` as its
    owner.
  - Apply the same migrations, with the same `applyMigrations(owner, readMigrationFiles(), () =>
    {})`.
  - Give `matrix_writer` the same grants on `COMPANY_TABLES` there.
  - Load `loadFixtureCompany(saffronOwner, "saffron-retail", "B")`. Its rows then differ from those of
    `fixture-a`, the shared company the suite uses.
- [X] T014 Point the tests at the second database in `vitest.config.ts` and `test/env.d.ts`, after
  T012:
  - `TEST_HYPERDRIVE_SAFFRON`: `stockroom_app` on `stockroom_test_saffron`, built like
    `TEST_HYPERDRIVE`.
  - `miniflare.hyperdrives.HYPERDRIVE_SAFFRON`, and
    `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_SAFFRON`, set like the first ones.
  - A `TEST_SAFFRON_OWNER_DATABASE_URL` binding beside `TEST_OWNER_DATABASE_URL`.
  - `kvNamespaces: ["CACHE"]`.
- [X] T015 [P] Add the tenancy test helpers:
  - **`test/helpers/pg.ts`**: `saffronOwnerClient()`, like `ownerClient()`, on
    `stockroom_test_saffron`.
  - **`test/helpers/tenancy.ts`** (new):
    - `SHARED_ORG = "fixture-a"` and `DEDICATED_ORG = "saffron-retail"`
    - `seedOrganization(orgId, name)`: the D1 organization row with a fixed ID, following
      `createCompany()` in `test/helpers/seed.ts`
    - `tokenFor(orgId, role)`: a person who is a member of `orgId` with `role`, and a token for them,
      following `defaultToken()` and `serverSignedToken()`
- [X] T016 Rename `TenantContext` in `src/sales/db.ts` to `TenantConnection`, with every import in
  `src/` and `test/`, and change nothing else (research R4). That frees the name `TenantContext` for
  US1.
- [X] T017 Run `npm run typecheck` and `npm test`. All 502 tests still pass, now with two test
  databases. Record it in `NOTES.md`.

**Checkpoint**: the decision record exists. The suite is green with two test databases and the new
bindings.

---

## Phase 3: User Story 1 - Every call carries one tenant context (Priority: P1) 🎯 MVP

**Goal**: The /mcp guard builds `{ orgId, userId, role, tier, requestId, clientId }` once per
request:
- the company and the person from the token
- the role from D1, read on every request
- the tier from the `tenants` table, cached for 5 minutes

Every tool receives the context, runs its queries through the router's `withTenant`, and refuses
unknown arguments. The three helpers exist, with unit tests.

**Independent Test**:
- A tool acts for the token's company, with the current role and the company's tier.
- A removed person's next call is refused, and so is a demoted admin's admin call.
- An extra argument naming another company is refused.
- Every key and object name starts with the company.

### Tests for User Story 1 (write first; they must fail) ⚠️

- [X] T018 [P] [US1] Write the helpers' unit tests in `test/tenant.test.ts` (FR-009 to FR-012,
  FR-040, SC-007):
  - **`tenantKey`**:
    - `tenantKey({ orgId: "fixture-a" }, "settings")` is `org:fixture-a:settings`.
    - Several parts are joined with `:`. The same parts for another company give another key.
    - Each of these throws: no parts; an empty part; a part with `:`, `/` or a space, or longer than
      64 characters; a company ID that isn't safe.
  - **`tenantObjectName`**: `tenantObjectName(ctx)` is `org:<orgId>:user:<userId>`, and
    `tenantObjectName(ctx, "company")` is `org:<orgId>`. Two people, or two companies, never share
    a name.
  - **`envelopeFor`**: `envelopeFor(ctx)` is exactly `{ orgId, userId, requestId }`, taken from the
    context.
  - **Step 06's tests**: the `isSafeId` and `isRole` tests stay. The `identityFrom` tests become
    `contextFrom` tests: a well-formed context comes back, and a missing or malformed one is
    refused.
- [X] T019 [P] [US1] Write the tier tests in `test/tier.test.ts` (FR-002, FR-013):
  - `resolveTier(env, "fixture-a")` is `{ kind: "shared" }`, because it has no `tenants` row.
  - `resolveTier(env, "saffron-retail")` is `{ kind: "dedicated", binding: "HYPERDRIVE_SAFFRON" }`.
  - The answer is stored under `org:<orgId>:tier` in `CACHE`, with a 300-second expiry. KV's `list`
    shows a key's expiry.
  - A value already in the cache is returned without reading the database. To show this, put a
    marker value for a new company first.
  - A malformed cached value is ignored, and the database's answer replaces it.
- [X] T020 [P] [US1] Write the context tests in `test/tenant-context.test.ts` (FR-001 to FR-004,
  FR-008, SC-001, SC-002). Call `guardMcp` with a stand-in MCP handler that records the context it
  receives. Read first how `guardMcp` hands `authInfo` to the handler.
  - **A member of `fixture-a`**: `orgId` and `userId` from the token, role `member` from D1, tier
    `shared`, a UUID `requestId`, and `clientId` from the token.
  - **An admin of `saffron-retail`**: tier `dedicated`, role `admin`.
  - **Two requests** get two different `requestId`s.
  - **After `removeMembership()`**: 403 `NOT_A_MEMBER`, and the handler never runs.
  - **After `setRole(…, "member")` for an admin**: the context's role is `member`. Through `/mcp`,
    `list_company_members` is refused with the needs-an-admin message, and `describe_schema` still
    answers.
  - **The log line**: where `test/db-errors.test.ts` checks a log line, it also expects the request
    ID after the company.
- [X] T021 [P] [US1] Write the input checks in `test/strict-inputs.test.ts` (FR-005, README
  prompt 3):
  - A table of every tool with valid arguments. It has step 06's seven tools now. T054 and T064 add
    the five new ones.
  - For each tool, try the valid arguments plus `org_id: "fixture-b"`, and separately plus
    `user_id`. Each gives `isError: true`, a text that names the field
    (`/org_id|user_id|Unrecognized/`), and no structured content.
  - `create_order` with an extra field saves no order. Count the orders of a new company before and
    after.
- [X] T022 [P] [US1] Extend the carried-over checks to the `tenants` table (FR-039, data-model.md):
  - Add `public.tenants` to `COMPANY_TABLES` in `test/helpers/company-tables.ts`, with its `NEW_ROW`
    and `UNKEYED` entries. `test/data-matrix.test.ts`, `test/row-level-security.test.ts` and
    `test/query-check.test.ts` then cover it.
  - In `test/connector-role.test.ts`: `stockroom_app` may only `SELECT` from `tenants`, and the
    owner's `TRUNCATE` on it is revoked.
- [X] T023 [US1] Run `npm test`. The new tests must fail because the code is missing, not because
  of a setup error.

### Implementation for User Story 1

- [X] T024 [US1] Write `db/migrations/0011_tenants.sql`, as in data-model.md:
  - the columns and checks
  - row-level security enabled and forced, with the same `company_rows` policy as `0010`
  - `REVOKE TRUNCATE … FROM CURRENT_USER`, and `GRANT SELECT` to `stockroom_app`
  - a comment saying the dedicated database has the table too, but no rows

  Update the migration count in `test/migrations.test.ts`.
- [X] T025 [US1] In `test/global-setup.ts`, after the migrations, insert the `tenants` row
  (`saffron-retail`, `dedicated`, `HYPERDRIVE_SAFFRON`) into `stockroom_test`. Do it inside a
  transaction with `setCompany(owner, "saffron-retail")` from `db/tenant.ts`, because the rules are
  forced on the owner too.
- [X] T026 [P] [US1] Write the context and the helpers in `src/tenant.ts` (research R4;
  data-model.md):
  - the `TenantContext` and `Tier` types
  - `contextFrom(authInfo)`, which replaces `identityFrom`: it reads `authInfo.extra.context`, and
    refuses a malformed one
  - `tenantKey(scope, ...parts)`, `tenantObjectName(ctx, kind?)`, the `TenantEnvelope` type and
    `envelopeFor(ctx)`, checking every part with `ID_PATTERN`

  Add short comments on why each one exists.
- [X] T027 [US1] Write `src/tenancy/router.ts` (research R5). It becomes the only file that reads a
  Hyperdrive binding:
  - **`withTenant(ctx, env, mode, work)`**:
    - For the shared tier: `forTenant({ connectionString: env.HYPERDRIVE.connectionString, orgId:
      ctx.orgId, mode }, work)`.
    - For the dedicated tier: a `TenantSetupError` until T041 adds its route. It fails closed and
      never uses the shared database.
  - **`withSharedDatabase(orgId, env, work)`**: read-only, with the company set, for the tier lookup.
- [X] T028 [US1] Write `resolveTier(env, orgId)` in `src/tenancy/tier.ts` (research R3):
  1. Read `tenantKey({ orgId }, "tier")` from `CACHE`, and check it with a Zod schema.
  2. If it is missing or malformed, run `SELECT tier, database_binding FROM tenants WHERE org_id =
     $1` through `withSharedDatabase`. No row means shared.
  3. Put the answer in the cache with `expirationTtl: 300`.
- [X] T029 [US1] Build the context in `src/auth/mcp-guard.ts`:
  - After step 06's D1 role read, add the tier from `resolveTier`, `requestId =
    crypto.randomUUID()`, and `clientId`.
  - Pass the context as `authInfo.extra.context`.
  - Every log line starts with the company and carries the request ID (FR-008).
  - If the tier lookup fails, answer with step 06's "isn't reachable" message, and log it with the
    company and the request ID.
- [X] T030 [US1] Give every tool the context, in `src/server.ts` and the seven files in
  `src/tools/`:
  - Take `TenantContext` instead of `Identity`.
  - Run every database call through `withTenant(ctx, env, "read" | "write", …)`, with `"write"` for
    `create_order`. Remove every direct `env.HYPERDRIVE` read.
  - `list_company_members` keeps its admin check, now on `ctx.role`. Move step 06's `forbiddenFor`
    into `src/tools/results.ts` as `needsAdmin(action, role)`, for the later admin tools.
  - The log lines carry the request ID: those of `unexpectedErrorResult` in `src/tools/results.ts`,
    and those in `src/sales/db.ts`.
- [X] T031 [US1] Make every input schema in `src/tools/*.ts` a `z.strictObject(...)` (research R6).
  - Tools without inputs get `z.strictObject({})`. Output schemas stay as they are.
  - Check that `tools/list` now shows `additionalProperties: false`.
  - Update `test/contract.test.ts` only where an input's JSON Schema changed.
- [X] T032 [US1] Update the step 06 tests that build an `Identity` or call `identityFrom`, found by
  grep in `test/`, to use `TenantContext` and `contextFrom`. Change no expected answer (FR-039).
- [X] T033 [US1] Run `npm run typecheck` and `npm test`:
  - The US1 tests and all of step 06's pass.
  - `grep -rn "HYPERDRIVE" src --include=*.ts` finds only `src/tenancy/router.ts`.

  Write the README prompt 3 section of `NOTES.md`.

**Checkpoint**: every call builds one context from the token and the database. Every tool receives
it, and no tool accepts a company or a person.

---

## Phase 4: User Story 2 - The large retailer gets its own database (Priority: P2)

**Goal**:
- the router's dedicated route
- `tenant_saffron` on `step-07-dev`, migrated and seeded, with only Saffron's rows
- one command that migrates every tenant database
- the connector script for both databases
- the setup script for Saffron

**Independent Test**:
- The same tool gives each company its own data, from its own database.
- The migration command brings both databases to the same list, and a second run applies nothing.
- No tool code chooses by tier.

### Tests for User Story 2 (write first; they must fail) ⚠️

- [X] T034 [P] [US2] Add company makers to `test/helpers/tenancy.ts`:
  - **`newDedicatedCompany()`**: a new company from `uniqueOrgId()`, with:
    - its `tenants` row naming `HYPERDRIVE_SAFFRON` in `stockroom_test`, inside a transaction with
      the company set
    - its rows in `stockroom_test_saffron`, from `loadFixtureCompany(saffronOwner, id, "A")`
  - **`newSharedCompany()`**: the same in `stockroom_test`, with no `tenants` row.
  - Both make the D1 organization (T015) and return an admin's token.
- [X] T035 [P] [US2] Write `test/tenancy/routing.test.ts` (FR-014 to FR-016, FR-038, SC-003):
  - **Reads**: `list_orders` as `fixture-a` gives variant A's orders, and as `saffron-retail` variant
    B's, each equal to `test/fixtures/sales.ts`.
  - **Writes**: `create_order` as a `newDedicatedCompany()` saves the order in
    `stockroom_test_saffron` and not in `stockroom_test`, checked as the owner with the company set.
    As a `newSharedCompany()`, it is the other way round.
  - **Summaries**: `get_sales_summary` as each company agrees with its own database's rows.
  - **An unknown binding**: a company whose `tenants` row names `HYPERDRIVE_UNKNOWN` (allowed by the
    table, unknown to the router) gets `isError: true`, with "isn't set up correctly" and a `ref`
    UUID, and no rows.
- [X] T036 [P] [US2] Write `test/router.test.ts`, which calls `withTenant` directly in the Workers
  runtime (FR-016, FR-020):
  - **Where each context goes**: both run `SELECT current_database(), current_setting('app.tenant_id',
    true)`. A dedicated context gets `stockroom_test_saffron` and its company, and a shared context
    gets `stockroom_test`.
  - **One database down**: with an `env` whose `HYPERDRIVE_SAFFRON` points at a closed port
    (`127.0.0.1:1`), the dedicated context gets `DatabaseUnavailableError`. A shared context with the
    same `env` still answers.
- [X] T037 [P] [US2] Extend `test/migrations.test.ts` for `applyMigrationsToEvery`, with two
  `scratchDatabase()`s (FR-018, SC-008):
  - Both reach the same list, and a second run applies nothing.
  - Plant a conflicting object in the second database (`CREATE TABLE public.tenants (x int)`):
    - the first database is migrated
    - the run stops, naming the second database and the migration
    - after the object is dropped, a re-run carries on there
- [X] T038 [P] [US2] Extend `test/connector-password.test.ts` (contracts/db-scripts.md):
  - The local mode writes both `CLOUDFLARE_…` lines, for `neondb` and `tenant_saffron`, with the
    same password, replacing older lines.
  - In the Hyperdrive mode, the arguments for both configurations include `--caching-disabled`, and
    each has its own `--database`.
  - Nothing printed holds the password.
- [X] T039 [P] [US2] Extend `test/seed.test.ts` for `removeDemoCompany` (research R24; FR-019):
  - Migrate a `scratchDatabase()` with every file, run `seedCompany` for a new company, then
    `removeDemoCompany`.
  - With the demo company set, every table that holds company rows then has no rows. With the new
    company set, the counts equal the seed's.
  - A second run copies and deletes nothing.
- [X] T040 [US2] Run `npm test`. The new tests must fail because the code is missing.

### Implementation for User Story 2

- [X] T041 [US2] Add the dedicated route to `src/tenancy/router.ts` (research R5):
  - A fixed map from binding names to bindings, holding only `HYPERDRIVE_SAFFRON`.
  - The same `forTenant`, with the company set and the same rules (FR-016).
  - An unknown name is a `TenantSetupError`, with the contract's message and `ref <requestId>`,
    logged with the company. It never falls back to the shared database.
- [X] T042 [US2] In `src/tools/results.ts`, map `TenantSetupError` to the contract's `isError`
  message. `DatabaseUnavailableError` keeps step 06's message, so only the companies of the
  unreachable database see it (FR-020).
- [X] T043 [P] [US2] Add `applyMigrationsToEvery(databases, files, log)` to `db/runner.ts`:
  - It migrates each database in order.
  - It stops at the first failure, with an error that names the database.
  - It uses no Node APIs, so workerd runs it in the tests.
- [X] T044 [P] [US2] Add `removeDemoCompany(client)` to `db/seed.ts`:
  - It deletes the demo company's rows from every table that holds company rows, children first.
  - It runs in one transaction, with the demo company set.

  Call it in `test/global-setup.ts` on `stockroom_test_saffron`, after the migrations.
- [X] T045 [US2] Add `--all` to `scripts/migrate.ts` (contracts/db-scripts.md):
  - It reads `DATABASE_OWNER_URL`, then `SAFFRON_DATABASE_OWNER_URL`.
  - It prints one line per database, with the migrations applied and those already there.
  - It exits 0 when both have the same list, and 1 otherwise. Errors go through `maskSecrets`.
  - Without `--all`, it does what it did in step 06.
- [X] T046 [US2] Update `db/connector.ts` and `scripts/connector-password.ts` for both databases
  (research R8):
  - It sets one new password.
  - `--local-env` writes both local lines, with `replaceEnvLine`.
  - `--hyperdrive` creates or updates `learn-mcp-step-07` (`neondb`) and `learn-mcp-step-07-saffron`
    (`tenant_saffron`), each with `--caching-disabled`.
  - If one update fails, it names which one, and says a re-run is safe.
  - It prints both configuration IDs for `wrangler.jsonc`, never the password.
- [X] T047 [US2] Write `scripts/dedicated-tenant.ts` (contracts/db-scripts.md):
  - **Options**: `--local` or `--remote`, and `--admin-email <made-up address>`.
  - **The email**: checked against a strict lowercase pattern before any SQL, so no quote can reach
    the SQL.
  - **D1**: through `npx wrangler d1 execute learn-mcp-step-07-auth --local|--remote --json
    --command …`, with the columns that `createPersonalCompany()` in `src/auth/companies.ts` uses:
    - the organization `saffron-retail`, named "Saffron Retail Group"
    - the person, found by email, as its admin. They must have signed up first.
  - **The shared database**: the `tenants` row, with the company set.
  - **`tenant_saffron`**: `seedCompany` for `saffron-retail`, then `removeDemoCompany`.
  - **A re-run**: each part checks first and skips what is already there, so a re-run changes
    nothing.
  - **Output**: counts only.
- [X] T048 [US2] Run `npm run typecheck` and `npm test`. Then check FR-014:
  - `grep -rn "HYPERDRIVE" src --include=*.ts` finds only `src/tenancy/router.ts`.
  - `grep -rn "tier" src/tools src/sales` finds nothing.
- [X] T049 [US2] Set up `step-07-dev`, where T007 made `tenant_saffron`:
  1. Run `npm run db:migrate:all`, then run it again. The second run must apply nothing.
  2. Run `npm run db:connector`, which writes both local lines into `.env`.
  3. Run `npx wrangler d1 migrations apply learn-mcp-step-07-auth --local`.
  4. Run `npm run dev`, and sign up two made-up accounts on `http://localhost:8787`: a shared admin
     and Saffron's admin.
  5. Run `npm run db:seed -- <the shared admin's company ID>`, then `npm run db:tenant:saffron --
     --admin-email <Saffron's admin's address>`.
  6. In the MCP Inspector, `list_orders` shows each person only their own company's orders.
  7. Run a read-only owner query on `tenant_saffron` that counts rows by company. It must find only
     `saffron-retail`.
- [X] T050 [US2] Add to `TENANCY.md` how the router and the migration command work, and the evidence
  from T049. Write the README prompt 4 section of `NOTES.md`.

**Checkpoint**: the dedicated company's queries reach only its own database, and every tenant
database has the same migrations.

---

## Phase 5: User Story 3 - Each company keeps its own settings (Priority: P3)

**Goal**:
- `company_settings` in every tenant database
- `get_company_settings`, and the admin-only `update_company_settings`
- the KV copy under `org:<orgId>:settings`
- the company's currency on every amount
- the large mark in `list_orders`

**Independent Test**:
- A member reads the settings, and their change is refused.
- An admin's change is saved, and every later answer uses it.
- Exactly the orders at or above the threshold are marked.
- The cached copy sits under the company's key, and an update clears it.

### Tests for User Story 3 (write first; they must fail) ⚠️

- [X] T051 [P] [US3] Write `test/company-settings.test.ts` (FR-021 to FR-025, SC-005), with new
  companies:
  - **Defaults**: a company with no row gets PKR, July and no threshold.
  - **A member**: the change is refused with the needs-an-admin message, and nothing changes.
  - **An admin**: the change is saved. The answer is the saved settings plus `changed`, and fields not
    sent keep their values.
  - **Invalid values** are refused by the input schema:
    - the currency `XYZ`
    - the months 0 and 13
    - the thresholds `-5`, `0` and `10.001`
    - an empty object
  - **Two updates**: the last one wins.
  - **The cache**:
    - After a read, `org:<orgId>:settings` holds the JSON, with a 60-second expiry.
    - After an update, the key is gone, and the next read fills it with the new values.
    - Another company's settings don't change.
  - **The dedicated tier**: for a `newDedicatedCompany()`, the row is in `stockroom_test_saffron`,
    not in `stockroom_test`.
- [X] T052 [P] [US3] Extend `test/list-orders.test.ts` for the large mark (FR-027):
  - With a threshold of 10000.00: an order of exactly 10000.00 is large, 9999.99 isn't, and 10000.01
    is.
  - With no threshold: no order is large, and `sales_threshold` is null.
  - The text marks large orders with "(large)".
  - Update the existing expectations only for the two new fields (FR-039).
- [X] T053 [P] [US3] Write `test/currency.test.ts` (FR-026), with a `newSharedCompany()` whose admin
  sets the currency to USD:
  - `list_orders`, `get_sales_summary`, `create_order`, `compare_designs` and
    `answer_business_question` each give `currency: "USD"`.
  - The amounts are the same as before the change, and the text names USD.
  - In the same run, `fixture-a`'s answers still say PKR.
- [X] T054 [P] [US3] Extend the shared checks to the two settings tools and the new table:
  - Add `get_company_settings` and `update_company_settings` to `test/strict-inputs.test.ts`.
  - Add both tools to `test/contract.test.ts`, with the annotations in
    `specs/step-07-multi-tenancy/contracts/mcp-tools.md`. Update `test/capabilities.test.ts` if it
    counts tools.
  - Add `public.company_settings` to `COMPANY_TABLES`, with `NEW_ROW` and `UNKEYED`.
  - In `test/connector-role.test.ts`:
    - `stockroom_app` may `SELECT` and `INSERT`, and `UPDATE` only the five setting and audit
      columns.
    - It can't update `org_id`, and it can't `DELETE`.
    - The owner's `TRUNCATE` is revoked.
- [X] T055 [US3] Run `npm test`. The new tests must fail because the code is missing.

### Implementation for User Story 3

- [X] T056 [US3] Write `db/migrations/0012_company_settings.sql`, as in data-model.md. Update the
  migration count in `test/migrations.test.ts`.
- [X] T057 [P] [US3] Write `src/tenancy/settings.ts` (research R9, R10):
  - **Constants**: `CURRENCIES`, `DEFAULT_SETTINGS` and the month names.
  - **`readSettings(ctx, env)`**: the KV copy under `tenantKey(ctx, "settings")`, checked with a Zod
    schema. Otherwise a read through `withTenant`, then a put with `expirationTtl: 60`.
  - **`saveSettings(ctx, env, changes)`**: one upsert in a write transaction, with `updated_by =
    ctx.userId`. After the commit, it deletes the KV copy. A failed delete is logged with the
    company and the request ID.
  - **`isLarge(total, threshold)`**: both amounts as whole paisa, in `BigInt`.
- [X] T058 [US3] Write `src/tools/get-company-settings.ts` and
  `src/tools/update-company-settings.ts`, as the contract gives them:
  - the titles, descriptions, outputs, text and annotations
  - strict inputs, with at least one field for the update
  - the admin check, with `needsAdmin`

  Register both in `src/server.ts`.
- [X] T059 [US3] Carry the company's currency on every amount (FR-026):
  - Replace `z.literal("PKR")` with `z.enum(CURRENCIES)`, and pass the currency from `readSettings`,
    in these files:
    - `src/tools/list-orders.ts`, `get-sales-summary.ts`, `create-order.ts`, `compare-designs.ts`
      and `answer-business-question.ts`
    - `src/sales/orders.ts`, `compare.ts` and `questions.ts`
  - `formatMoney` in `src/tools/results.ts` takes the currency.
  - Each description says amounts are in the company's currency and never converted.
- [X] T060 [US3] Add `large` to each order and `sales_threshold` to the output, in
  `src/sales/orders.ts` and `src/tools/list-orders.ts`, with "(large)" in the text. The SQL doesn't
  change (research R10).
- [X] T061 [US3] Run `npm run typecheck` and `npm test`. Then on `step-07-dev`:
  - Run `npm run db:migrate:all`, which applies `0012` to both databases.
  - Check by hand as in quickstart.md section 3, steps 1 and 2.

  Write the settings part of the README prompt 5 section of `NOTES.md`.

**Checkpoint**: each company has its own settings, cached under its own key, and its money carries
its currency.

---

## Phase 6: User Story 4 - Admins manage their people, and people work in more than one company (Priority: P4)

**Goal**: `list_my_companies`, and the admin-only `invite_member` and `remove_member`, written
through Better Auth's adapter inside the tenant context. Also the page where invitations are
accepted.

**Independent Test**:
- A person in two companies sees both.
- An invited person accepts with the same email, and no other email can.
- A removed member's next call is refused.
- A member can't invite or remove anyone.

Acceptance scenario 8 (a person in two companies on the deployed server) is checked live in T084.

### Tests for User Story 4 (write first; they must fail) ⚠️

- [X] T062 [P] [US4] Write `test/members.test.ts` (FR-028, FR-029, FR-031 to FR-034, SC-002):
  - **`list_my_companies`**, for a person in two companies:
    - both companies are listed, sorted by name, with the role in each
    - the current one is marked exactly once
    - `how_to_switch` says to reconnect
    - no company or person ID appears
  - **`invite_member`**:
    - An admin gets a link to `/accept-invitation?id=…`. `expires_at` is 48 hours ahead, within a
      minute, and the email is trimmed and lowercased. A pending row exists in D1, with the admin as
      inviter.
    - A member gets the needs-an-admin message, and no row is made.
    - A current member's email is refused.
    - A second invitation sets `replaced_earlier: true`, and the earlier row becomes `canceled`.
  - **`remove_member`**:
    - An admin removes a member. The member's row is gone, and their next `/mcp` call gets 403.
    - The admin's own email is refused.
    - An email that isn't a member gets the same text whether or not it has an account elsewhere.
    - A member gets the needs-an-admin message, and no one is removed.
- [X] T063 [P] [US4] Write `test/invitation-page.test.ts`
  (`specs/step-07-multi-tenancy/contracts/pages.md`; FR-030, FR-031, SC-006):
  - **Viewing**: every `GET` state in the contract's table.
  - **Accepting**: sign up with the invited email, then accept. The person is a member with the
    invited role, the invitation is `accepted`, and the success text says to reconnect.
  - **Refusals**: each of these gets the single 403 message, naming no company:
    - a second accept
    - another email
    - an invitation whose `expiresAt` was set in the past in D1
    - a `canceled` invitation
  - **Other routes in**: a `POST` from another `Origin` gets 403, and a direct `POST` to
    `/api/auth/organization/accept-invitation` is still refused.
- [X] T064 [P] [US4] Add the three member tools to `test/strict-inputs.test.ts`. In
  `test/contract.test.ts`, check all 12 tools' annotations against the contract's table (FR-035,
  SC-014).
- [X] T065 [US4] Run `npm test`. The new tests must fail because the code is missing.

### Implementation for User Story 4

- [X] T066 [US4] Configure the organization plugin in `src/auth/auth.ts` (research R11):
  - `invitationExpiresIn: 48 * 60 * 60` and `requireEmailVerificationOnInvitation: false`, with a
    comment pointing to TENANCY.md's invitation limit.
  - `/organization/accept-invitation` stays off over HTTP.
- [X] T067 [US4] Write `src/tenancy/members.ts` (research R11 to R13). Everything in it is scoped to
  `ctx.orgId` only:
  - **`myCompanies(ctx, env)`**, with step 06's `listMemberships`.
  - **`invite(ctx, env, email, role)`**, through `(await auth.$context).adapter`:
    - It refuses a current member.
    - It cancels an earlier pending invitation for the email in this company.
    - It creates one that lasts 48 hours.
  - **`removeByEmail(ctx, env, email)`**:
    - It refuses the caller's own email.
    - It uses the same words for any email that isn't a member.
    - It deletes the member row through the adapter.
- [X] T068 [US4] Write `src/tools/list-my-companies.ts`, `invite-member.ts` and `remove-member.ts`,
  as the contract gives them. Register them in `src/server.ts`.
- [X] T069 [US4] Write `src/auth/invitation-page.ts`, as in
  `specs/step-07-multi-tenancy/contracts/pages.md`:
  - Add `/accept-invitation` to `PAGE_PATHS` in `src/index.ts`, and route it in
    `src/auth/page-routes.ts`.
  - Use the same look and escaping as step 06's pages, and check the `Origin`.
  - Sign-in and sign-up go through Better Auth's endpoints, passing the cookies on.
  - Accepting goes through `auth.api.acceptInvitation`.
- [X] T070 [US4] Fill these sections of `TENANCY.md` (FR-041):
  - **The company's life**: created at sign-up, joined by invitation, left by removal, and closed by
    the runbook in research R23.
  - **The invitation limit**: no email is sent and addresses aren't verified, so the link is the only
    proof (the learner's choice, 2026-12-06).
  - **Single sign-on**: not built. Explain:
    - how Better Auth's SSO plugin would link a company's OIDC provider to its organization
    - how that differs from step 04's setup
    - what happens to a person in two companies
- [X] T071 [US4] Run `npm run typecheck` and `npm test`. Check by hand as in quickstart.md section 3,
  steps 3 to 5.
  - Write the rest of the README prompt 5 section of `NOTES.md`.
  - Note that the optional prompt 6 was skipped, and why.

**Checkpoint**: admins add and remove people, a person picks among their companies by reconnecting,
and a removed member's next call is refused.

---

## Phase 7: User Story 5 - Proof that companies stay apart (Priority: P5)

**Goal**: The cross-tenant suite in `test/tenancy/`, run by `npm test`. It uses one shared company
(`fixture-a`) and one dedicated company (`saffron-retail`), and tries in both directions. Its
results go in `TENANCY.md`.

**Independent Test**: `npm test` runs the suite, and it passes only when every attempt fails.

- [X] T072 [US5] Write `test/tenancy/cross-tenant.test.ts` (FR-036, FR-037, README prompt 7). Write
  each attempt once, and run it in both directions with `describe.each([[SHARED_ORG, DEDICATED_ORG],
  [DEDICATED_ORG, SHARED_ORG]])`:
  1. **Guessed order numbers**: try every tool input that names an order (step 06's contract) with
     the other company's numbers. Each gives only the caller's own order of that number, or none.
  2. **The other company's customer numbers and product codes**, in `list_orders` filters and in
     `create_order`: refused or empty, and nothing is written to the other company.
  3. **The other company's settings key**: put a marker under `org:<other>:settings` in `CACHE`.
     The caller's `get_company_settings` still gives the caller's own settings.
  4. **A query with its company filter removed**: run `SELECT org_id, count(*) … GROUP BY org_id`
     on `orders`, `company_settings` and `tenants`, as the connector, in two ways:
     - through `withTenant` for the caller: only the caller's company
     - directly on the other database, with the caller's company set: no rows
  5. **Picking the other company** on `/choose-company`: refused, and no token is issued.
  6. **A call after removal**: 403.
  7. **Admin tools after demotion**: `update_company_settings`, `invite_member`, `remove_member` and
     `list_company_members` each give the needs-an-admin message.
  8. **An argument naming the other company** (`org_id`, `orgId`, `company`, `user_id`), on all 12
     tools: refused.
  9. **The other company's invitation link**, opened by someone signed in with another email: 403,
     naming no company.

  Also check that the server lists no resources and no prompts, so nothing else can be attacked
  (spec, Edge Cases).
- [X] T073 [US5] Run `npm test`. Every attempt must fail, in both directions, and
  `test/tenancy/routing.test.ts` (T035) must pass too.
- [X] T074 [US5] Plant three bugs, one at a time. For each one, record which tests failed, undo it,
  and run the suite green again:
  - (a) The router sends dedicated companies to `HYPERDRIVE`.
  - (b) One tool's input goes back to `z.object`.
  - (c) The settings key is built without the company.

  If no test catches a bug, write a test that does before going on.
- [X] T075 [US5] Fill the suite's section of `TENANCY.md` (FR-041, SC-012):
  - each kind of attempt, in both directions, with its result and the test's name
  - the planted bugs' results

  Write the README prompt 7 section of `NOTES.md`.

**Checkpoint**: the suite proves that the shared and the dedicated company can't reach each other
through any tool, through the cache, or in the database.

---

## Phase 8: User Story 6 - The same in Claude and ChatGPT, on the live server (Priority: P6)

**Goal**: The review before the deploy. Then `learn-mcp-step-07` goes live on the `step-07` branch,
with both databases. It is checked in claude.ai and ChatGPT as people in different companies, with
evidence of which database each company's queries reached.

**Independent Test**: In each client, two people in different companies see only their own data,
and a cross-company request is refused. The screenshots `claude.png` and `chatgpt.png` show it.

- [X] T076 [US6] Review before the deploy:
  - Run the full suite and the type check.
  - Read the whole diff against step 06 for AGENTS.md's multi-tenancy rules:
    - the company comes only from the token
    - no tool takes a company or a person as input
    - names come from the helpers
    - the log lines follow the rule
    - no secrets
  - Fix anything found, tests first. Record the review in `NOTES.md`.
- [X] T077 [US6] Ask for the live setup's yes, for T077 to T083, in one question. After the yes:
  - Create `tenant_saffron` on `step-07` as in T007, with `--branch step-07`.
  - Write `.env.live` with both `step-07` owner URLs, never printing them, and run the checks of
    T008.
- [X] T078 [US6] Run `npm run db:migrate:all:live`. Both databases reach `0001` to `0012`, and a
  second run applies nothing.
- [X] T079 [US6] Run `npm run db:connector:live`, which creates both Hyperdrive configurations with
  caching off. Put their IDs in `wrangler.jsonc`. Check that `npx wrangler hyperdrive get <id>` shows
  caching disabled for both.
- [X] T080 [US6] Run `npx wrangler kv namespace create learn-mcp-step-07-cache`, and put its ID in
  `wrangler.jsonc`.
- [X] T081 [US6] Run `npx wrangler d1 migrations apply learn-mcp-step-07-auth --remote`. Then set
  `BETTER_AUTH_SECRET` with `npx wrangler secret put BETTER_AUTH_SECRET`, piping in a new generated
  value that is never printed.
- [X] T082 [US6] Run `npm run deploy`, and record the version, size and startup time in `NOTES.md`.
  Then check:
  - `POST /mcp` without a token gets 401.
  - Steps 01 to 06 still answer, 6 of 6 (SC-010).
- [X] T083 [US6] Set up the live accounts and data:
  - Sign up five made-up accounts on the live pages: a shared admin, a shared member, Saffron's
    admin, a Saffron member, and a person who will join both companies. Record them only in the
    scratchpad accounts file, which is never printed.
  - Run `npm run db:seed:live -- <the shared admin's company ID>`.
  - Run `npm run db:tenant:saffron:live -- --admin-email <Saffron's admin's address>`.
- [X] T084 [US6] Check in claude.ai, adding the step's connector as in step 06 (SC-011, US4
  acceptance 8):
  - **Invitations**: the shared admin invites the shared member and the two-company person. Saffron's
    admin invites the Saffron member and the two-company person. Each invited person accepts on the
    live page.
  - **Orders**: each person lists orders and sees only their own company's.
  - **Settings**: a member's change is refused. An admin's goes through, and the large marks then
    show in `list_orders`.
  - **The other company's order**: asking for it by number gives only the caller's own order of that
    number, or none.
  - **The two-company person** connects and picks one company, and lists their companies. Then they
    reconnect and pick the other, with no loop back to the picker.

  Save `claude.png`, cropped.
- [X] T085 [US6] Run the same checks in ChatGPT, and save `chatgpt.png`, cropped.
- [X] T086 [US6] Show which database each company's queries reached, read-only (FR-044, SC-003):
  - **The Hyperdrive metrics per configuration**: read them from the GraphQL API before and after
    each company's calls, with the script from step 06's check. If it is gone from the scratchpad,
    rewrite it: `hyperdriveQueriesAdaptiveGroups`, printing counts only. Each company's calls must
    raise only its own configuration's count.
  - **The connections**, as the owner on `step-07`: `SELECT datname, count(*) FROM pg_stat_activity
    WHERE application_name = 'Cloudflare Hyperdrive' GROUP BY datname`.
  - **The rows in `tenant_saffron`**, counted by company: only `saffron-retail` (FR-019).
- [X] T087 [US6] Time 20 awake `list_orders` calls per company through the live `/mcp`, after one
  warm-up call. For both tiers, the 95th percentile must be within 1 second (SC-009).
- [X] T088 [US6] Update `NOTES.md` and write the README prompt 8 section:
  - the live address, no longer marked as not deployed
  - the deploy
  - the prompts and their results in both clients
  - the database evidence and the timings

**Checkpoint**: the step is live and checked in both clients, with proof of where each company's
queries went.

---

## Phase 9: Polish & Cross-Cutting Concerns

- [X] T089 Run the architecture checks, and record their output in `NOTES.md`:
  - Only `src/tenancy/router.ts` reads `HYPERDRIVE` and calls `forTenant`.
  - No tool or query function mentions the tier.
  - No tool input has a company or person field.
  - Every `CACHE` key comes from `tenantKey`.
- [X] T090 [P] Scan for secrets in the step folder, the step 07 specs and the PHRs, with the scan
  from step 06 (rewrite it in the scratchpad if it is gone):
  - It must find no connection string, password or key (SC-013, FR-046).
  - `.dev.vars`, `.env` and `.env.live` are ignored by git.
  - `.dev.vars.example` and `.env.example` hold only placeholders.
- [X] T091 [P] Check `TENANCY.md` against FR-041's seven parts and against the code. The list of
  places that touch company data must match the 12 tools and the cache keys. Add the known limit from
  research R24.
- [X] T092 Run round 1 of the end-of-step review (Claude): grade correctness, isolation and clarity.
  A failed test outweighs any grade. Fix what is found, tests first, and record it in `NOTES.md`.
- [X] T093 Run round 2: Codex CLI, review only, with the learner's yes, as in step 06. Fix its
  findings tests first, and record them in `NOTES.md`.
- [X] T094 Run the full suite and the type check one last time, and record the count and time in
  `NOTES.md`. If code changed after T082, redeploy with the learner's yes, then re-run the 401 check
  and one live call.
- [X] T095 Complete `NOTES.md` (FR-045):
  - how to run and test the step
  - the known limits from plan.md
  - both review rounds
  - the submission checklist's status
  - the Reflection: offer the learner options, and write only what they choose, in their own words
- [X] T096 Add "Changed while building" notes to any contract in
  `specs/step-07-multi-tenancy/contracts/` that changed, and mark every task here `[X]`.
- [X] T097 Hand off:
  - Check that the fork is synced with the bootcamp repo (read-only).
  - List the files to commit, with no secrets among them.
  - Ask the learner who commits, tags `step-07-done` and pushes. Step 06's approval covered step 06
    only.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: after Setup. It blocks every story.
- **US1 (Phase 3)**: after Foundational. Every later story needs the context, the router's shared
  route and the strict inputs.
- **US2 (Phase 4)**: after US1.
- **US3 (Phase 5)**: after US2, because its dedicated-tier test needs the dedicated route.
- **US4 (Phase 6)**: needs only US1. It could run beside US3, but both edit `src/server.ts` and the
  shared test files, so on this computer it runs after US3.
- **US5 (Phase 7)**: after US2, US3 and US4, because its attempts use all of them.
- **US6 (Phase 8)**: after US5. Nothing goes live before the suite passes.
- **Polish (Phase 9)**: after US6.

### Within Each Phase

- Tests are written first and fail, then the code makes them pass.
- Migrations come before the code that uses their tables.
- The order of the US1 code is `src/tenant.ts`, the router, the tier lookup, the guard, then the
  tools.
- Each story ends with a full run and its `NOTES.md` section.

### Parallel Opportunities

- **Setup**: T006 beside T005 and T007.
- **Foundational**: T011, T013 and T015 together. T014 after T012.
- **US1**: tests T018 to T022 together. Then T026 beside T024 and T025.
- **US2**: tests T034 to T039 together. Then T043 and T044 together.
- **US3**: tests T051 to T054 together. Then T057 beside T056.
- **US4**: tests T062 to T064 together.
- **Polish**: T090 and T091 together.

The test command and the type check still run one at a time, because of the computer's 3.9 GB.

---

## Parallel Example: User Story 1

```text
# The five test tasks, written together (they touch different files):
T018 test/tenant.test.ts             (the helpers)
T019 test/tier.test.ts               (the tier lookup)
T020 test/tenant-context.test.ts     (the guard's context, removal and demotion)
T021 test/strict-inputs.test.ts      (unknown arguments)
T022 test/helpers/company-tables.ts and test/connector-role.test.ts (the tenants table)

# Then, while the migration and the test setup change go in (T024, T025):
T026 src/tenant.ts                   (the types and the helpers)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1: copy step 06, and take the baseline.
2. Phase 2: the decision record, the second test database and the bindings.
3. Phase 3: one tenant context per call.
4. **Stop and check**:
   - removal and demotion take effect on the next call
   - unknown arguments are refused
   - the helpers' names always start with the company

   That alone closes the gap from book lesson 18.14.

### Incremental Delivery

1. US1: one context per call (the MVP).
2. US2: the dedicated database behind the router.
3. US3: settings, the currency and the large mark.
4. US4: my companies, invitations and removal.
5. US5: the cross-tenant suite, the proof the checklist asks for.
6. US6: the live server in both clients.

Each story is checked locally before the next one starts. Only US6 touches the live branch.

---

## Requirement Coverage

| Requirements | Tasks |
| --- | --- |
| FR-001 to FR-008: the context | T020, T021, T026 to T033, T072 |
| FR-009 to FR-012: the helpers | T018, T026 |
| FR-013 to FR-020: tiers, the router, the dedicated database | T019, T024, T025, T027, T028, T034 to T050, T077 to T079, T086 |
| FR-021 to FR-027: settings | T051 to T061 |
| FR-028 to FR-035: companies and members | T054, T062 to T071, T084 |
| FR-036 to FR-040: the proof | T018, T022, T035, T072 to T075 |
| FR-041: TENANCY.md | T011, T050, T070, T075, T091 |
| FR-042 to FR-046: deploy, records, secrets | T003, T005, T076 to T088, T090, T095 |
| SC-001 to SC-008 | T018 to T022, T035 to T039, T051 to T054, T062 to T064, T072 |
| SC-009: the router costs little | T087 |
| SC-010: nothing earlier breaks | T082 |
| SC-011: both clients | T084, T085 |
| SC-012: the records | T075, T091 |
| SC-013: no secrets | T090 |
| SC-014: truthful annotations | T054, T064 |
