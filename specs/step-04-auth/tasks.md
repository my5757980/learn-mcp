---

description: "Task list for Step 04 Auth: signed-in people, companies and roles"
---

# Tasks: Step 04 Auth, Signed-In People, Companies and Roles

**Input**: Design documents from `specs/step-04-auth/`
**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/http-and-mcp.md, quickstart.md

**Tests**: Included, for three reasons:
- The spec's success criteria need automated tests:
  - SC-001: six bad-token cases
  - SC-002 and SC-005: isolation across companies and people
  - SC-003: role changes
  - SC-004: the personal company
  - SC-007: step 03's tests still pass
  - SC-008: unregistered return addresses
- Constitution Principle V maps every requirement to a check, and G2 names the isolation tests.
- The README's prompt 6 asks for isolation and admin-tool tests, and its prompt 8 asks for a test
  for each fetcher case.

Tests are written first, and they must fail before the code that makes them pass.

**Organization**: Tasks are grouped by user story, so each story can be built and checked on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task)
- **[Story]**: the user story the task belongs to:
  - US1: sign in from Claude and use only your own notes (P1)
  - US2: companies and roles, where admins see who is in their company (P2)
  - US3: the same sign-in in ChatGPT (P3)
  - US4: a security reviewer can trust the sign-in (P4)
- Paths are from the repo root. `step-04-auth/` is the project root, and every command runs inside
  it.
- "The contract" means `specs/step-04-auth/contracts/http-and-mcp.md`, which holds every exact text,
  status and header. "Rn" means research.md decision n.

**Learner-only actions** (Claude never does these):
- signing in to Cloudflare (`npx wrangler login`, if the token has expired), claude.ai, Claude
  Desktop and ChatGPT
- approving each account change: the KV namespace, the D1 database, the remote migration, the
  secret and the deploy
- recording the project defence
- choosing the Reflection lines
- giving the code to the second AI reviewer
- committing, tagging and pushing in GitHub Desktop, unless the learner asks Claude again for this
  step

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Copy step 03 into the step folder, following AGENTS.md "Copying a step" (README
prompt 1), and give it its own Worker name, KV namespace and D1 database. `step-04-auth/README.md`
is bootcamp-owned and is never edited or overwritten.

- [X] T001 Show the learner the copy plan for `step-04-auth/` before creating anything (quickstart §1):
  - **Copy** from `step-03-resources-and-prompts/`: `package.json`, `package-lock.json`,
    `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc`, `.dev.vars.example`, `src/` and `test/`
  - **Skip**: `README.md` (step 04 has its own), `NOTES.md`, the five `.png` files, `node_modules/`,
    `.wrangler/`, `dist/`, `.dev.vars` and `worker-configuration.d.ts` (regenerated)
  - **Rename**: `learn-mcp-step-03` to `learn-mcp-step-04` in `wrangler.jsonc`, `package.json` and
    `src/server.ts`, and set `compatibility_date` to `2026-12-04`
  - **Create** (each with approval): the KV namespace `learn-mcp-step-04-notes`, the D1 database
    `learn-mcp-step-04-auth`, and later the secret `BETTER_AUTH_SECRET`
  - **By hand**: the approvals above, and the Cloudflare sign-in if Wrangler asks for it
- [X] T002 Copy the files listed in T001 into `step-04-auth/`, without touching `step-04-auth/README.md`
- [X] T003 Rename step 03 to step 04 in `step-04-auth/`:
  - `step-04-auth/wrangler.jsonc`: `name` `learn-mcp-step-04`, `compatibility_date` `2026-12-04`,
    and the comments
  - `step-04-auth/package.json`: `name` `learn-mcp-step-04`, and a description of step 04
  - `step-04-auth/src/server.ts`: the server name `learn-mcp-step-04`
  - any comment in `src/` or `test/` that says which step this is
- [X] T004 Install the new pins with `npm install --save-exact better-auth@1.7.29 @better-auth/mcp@1.7.29 @better-auth/cimd@1.7.29` and `npm install --save-exact -D auth@1.7.29` in `step-04-auth/` (R1):
  - Then run `npm ls zod`. If two Zod versions appear, note it for the alias fix in R1.
  - Done 2026-12-04: `@better-auth/oauth-provider@1.7.29` is pinned too, because
    `@better-auth/cimd` lists it as a peer and `src/index.ts` imports its discovery helpers. The
    Worker has one Zod (4.6.7); only the Vitest plugin keeps its own 4.6.6, in Node.
- [X] T005 Create the step's storage and record it in `step-04-auth/wrangler.jsonc` (R3, quickstart §1.3), each with approval:
  - First run `npx wrangler d1 list` to count the databases. At 10, stop and show
    `docs/costs-and-cleanup.md`.
  - Show the learner `npx wrangler kv namespace create learn-mcp-step-04-notes` and
    `npx wrangler d1 create learn-mcp-step-04-auth`, and run them after the yes.
  - In `step-04-auth/wrangler.jsonc`, set:
    - the `NOTES` KV id
    - `d1_databases: [{ binding: "DB", database_name: "learn-mcp-step-04-auth", database_id, migrations_dir: "migrations" }]`
    - `vars: { BETTER_AUTH_URL: "https://learn-mcp-step-04.yaseen-fde.workers.dev" }`
    - short comments saying the IDs are identifiers, not secrets
- [X] T006 Write `step-04-auth/.dev.vars.example`, and the untracked `step-04-auth/.dev.vars` (R11):
  - The example has the placeholders `BETTER_AUTH_SECRET=change-me` (shorter than 32 characters,
    so a copied example fails closed) and `BETTER_AUTH_URL=http://localhost:8787`.
  - Create `.dev.vars` with a newly generated 32-byte base64 secret, written straight to the file,
    never printed in chat.
  - Confirm with `git check-ignore -v step-04-auth/.dev.vars` that it is ignored.
- [X] T007 Baseline: run `npm run typecheck` (regenerates `worker-configuration.d.ts` with `DB`, `BETTER_AUTH_URL` and `BETTER_AUTH_SECRET`) and `npm test` in `step-04-auth/`:
  - Step 03's 109 tests pass under the new name, before any change.

**Checkpoint**: step 03's server runs as `learn-mcp-step-04`, with its own empty storage.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: The pieces every story needs: the tenant helper, the password hash, the auth instance,
the D1 schema, D1 in the tests, and the router with its secret guard and CORS.

**⚠️ CRITICAL**: No user story starts until this phase is complete.

- [X] T008 [P] Write `step-04-auth/test/tenant.test.ts` first (it must fail):
  - `noteKey` gives `org:<orgId>:user:<userId>:note:<noteId>`, and `notesPrefix` gives
    `org:<orgId>:user:<userId>:note:`.
  - Both throw for an ID that is empty, longer than 64 characters, or contains `:`, a space or `/`.
- [X] T009 [P] Write `step-04-auth/test/password.test.ts` first (it must fail), following contract §8:
  - the format `pbkdf2_sha256$<iterations>$<salt>$<key>`
  - two hashes of one password differ (the salt)
  - verify is `true` for the right password and `false` for a wrong one
  - verify is `false` for malformed values (wrong prefix, missing parts, bad base64)
  - 100,000 iterations work in workerd. Record what happens above that, to settle R10's cap.
    Found: local workerd accepts 100,001 too, although its binary has an "iteration counts above"
    check, so T053's live sign-in confirms 100,000 on Cloudflare.
- [X] T010 [P] Create `step-04-auth/src/tenant.ts` (data-model.md, "The identity" and "KV"):
  - the `Identity` type `{ userId, orgId, role: "member" | "admin", clientId }`
  - `ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/` and `isSafeId()`
  - `noteKey(identity, noteId)` and `notesPrefix(identity)`
  - `identityFrom(authInfo)`, which throws if `authInfo.extra.identity` is missing or malformed

  T008 now passes.
- [X] T011 [P] Create `step-04-auth/src/auth/password.ts` (R10, contract §8): `hashPassword(password)` and `verifyPassword({ hash, password })`:
  - Web Crypto PBKDF2-HMAC-SHA256, 100,000 iterations, a 16-byte salt and a 32-byte key
  - a constant-time comparison
  - a short comment on why it isn't the library's scrypt (the free plan's 10 ms of CPU)

  T009 now passes.
- [X] T012 Create `step-04-auth/src/auth/auth.ts` with `createAuth(env)` (R1 to R15). It must not import `cloudflare:workers`, because the CLI loads it in Node. It sets:
  - `baseURL: env.BETTER_AUTH_URL`, `secret: env.BETTER_AUTH_SECRET`, `database: env.DB`, and
    `telemetry: { enabled: false }`
  - `emailAndPassword`: `enabled`, `autoSignIn: true`, `minPasswordLength: 8`, and
    `password: { hash, verify }` from `password.ts`
  - `rateLimit` (R14) and `advanced.ipAddress.ipAddressHeaders: ["cf-connecting-ip"]`
  - `disabledPaths`: every `/organization/*` path except `/organization/set-active` (the list in
    R7), plus `/token`
  - the plugins:
    - `jwt()`
    - `organization({ creatorRole: "admin", allowUserToCreateOrganization: false })`
    - `mcp({ resource: \`${env.BETTER_AUTH_URL}/mcp\`, loginPage: "/sign-in", consentPage: "/consent", scopes: ["openid", "profile", "email", "offline_access", "notes"], allowDynamicClientRegistration: true, allowUnauthenticatedClientRegistration: true })`

  Each option gets a one-line comment that says why (README prompt 4).
- [X] T013 Generate the D1 schema into `step-04-auth/migrations/` (R3, quickstart §2):
  - Create `step-04-auth/auth-schema.config.ts`, a CLI-only file that exports
    `auth = createAuth({ placeholder values })`.
  - Run `npx auth generate --config auth-schema.config.ts --adapter kysely --dialect sqlite --output migrations/0001_better_auth.sql`.
  - Read the SQL. Every table in data-model.md must be there, and `session` must have
    `activeOrganizationId`.
  - If the lookup index is missing, add `step-04-auth/migrations/0002_member_lookup_index.sql`
    with `CREATE INDEX IF NOT EXISTS member_user_org ON member (userId, organizationId);`.
  - Apply with `npx wrangler d1 migrations apply learn-mcp-step-04-auth --local`.
  - If the CLI can't write SQL, use R3's fallback and record it.
  - Done: the CLI needs a database to compare against, so `auth-schema.config.ts` passes an empty
    in-memory `node:sqlite` database. The schema has 16 tables. `member` had only separate
    `userId` and `organizationId` indexes, so `0002` adds a unique `(userId, organizationId)`
    index: one membership, and so one role, per person per company.
- [X] T014 Put D1 in the tests, in `step-04-auth/vitest.config.ts` and `step-04-auth/test/setup.ts` (R18):
  - In `step-04-auth/vitest.config.ts`, switch to the async form
    `cloudflareTest(async () => ({ wrangler, miniflare: { bindings } }))`, because
    `readD1Migrations("./migrations")` is async. Its result goes in
    `miniflare.bindings.TEST_MIGRATIONS`, plus the test-only bindings
    `BETTER_AUTH_URL: "http://localhost:8787"` and
    `BETTER_AUTH_SECRET: "test-only-secret-never-used-outside-tests-00"`, labelled in a comment.
  - Add `setupFiles: ["./test/setup.ts"]`.
  - Create `step-04-auth/test/setup.ts`, which runs `applyD1Migrations(env.DB, env.TEST_MIGRATIONS)`.
  - Add `test/env.d.ts` for the `ProvidedEnv` types, if the typecheck needs it.
- [X] T015 [P] Create `step-04-auth/src/auth/cors.ts` (R13):
  - `isCorsPath(pathname)`, true only for `/.well-known/*`, `/api/auth/oauth2/token`,
    `/api/auth/oauth2/register` and `/api/auth/jwks`
  - `withCors(response)`: `Access-Control-Allow-Origin: *`, no credentials
  - `preflight()`: 204, with the allowed methods and the headers `authorization`, `content-type`,
    `mcp-protocol-version` and `dpop`
- [X] T016 Rewrite `step-04-auth/src/index.ts` as the router skeleton (contract §1):
  - **The secret guard**: with a missing or short `BETTER_AUTH_SECRET`, answer 500
    `Server is not configured.` to `/mcp`, `/api/auth/*` and the page paths, and log one line with
    no value.
  - **Routes**: `OPTIONS` on a CORS path goes to `preflight()`. `/api/auth/*` goes to
    `createAuth(env).handler`, wrapped by `withCors` where it applies. Anything else gets 404.
  - Keep the module-level `createMcpHandler(...)`. Its factory moves to identities in T033.
  - Done: the guard also covers `/.well-known/*`, which builds the sign-in service too, and it
    checks that `BETTER_AUTH_URL` is a URL.
- [X] T017 Run `npm run typecheck` and the Foundational tests (`tenant`, `password`) in `step-04-auth/`. Expect step 03's `/mcp` tests to keep passing until US1 protects the endpoint.

**Checkpoint**: the auth instance boots against D1 in workerd, and the tenant and password helpers
are tested. User stories can begin.

---

## Phase 3: User Story 1 - Sign in from Claude and use only your own notes (Priority: P1) 🎯 MVP

**Goal**:
- `/mcp` answers only to a valid token for this server, and tells clients where to sign in.
- People sign in or create an account on the server's page, and consent.
- A first sign-in creates a personal company.
- Every person sees only their own notes, through every path.

**Independent Test** (spec US1):
- Without a token, the live `/mcp` gives the 401 with discovery.
- Account A signs in from claude.ai, then saves and lists a note.
- Account B sees none of A's notes, and A's note ID is "not found" for B.

### Tests for User Story 1 (write first; they must fail) ⚠️

- [X] T018 [P] [US1] Create `step-04-auth/test/helpers/oauth-flow.ts` (R18):
  - `registerTestClient()`: dynamic registration with `redirect_uris: ["https://client.test/callback"]`,
    `token_endpoint_auth_method: "none"` and `client_name: "Test client"`
  - a small cookie jar
  - `connect({ name, email, password, mode: "sign-up" | "sign-in", chooseOrgId? })`. It:
    - makes a PKCE S256 pair
    - calls `GET /api/auth/oauth2/authorize` with `resource=<origin>/mcp` and
      `scope=notes offline_access`
    - follows every redirect by hand (`redirect: "manual"`) through `/sign-in`, `/choose-company`
      when shown, and `/consent`, posting forms with the right `Origin` and `oauth_query`
    - checks `iss`, and exchanges the code at `/api/auth/oauth2/token`
    - returns `{ accessToken, refreshToken, userId }`

  It uses the same worker entry as step 03's helpers.
  - Done 2026-12-04, with three additions the runs showed were needed:
    - a `Browser` class (cookie jar, form posts with a chosen `Origin` or none)
    - `freshAddress()`: every browser and every app sends its own `cf-connecting-ip`. Without an
      address, all requests share one rate-limit bucket per path, and the provider's built-in
      limits (register 5, token 20, authorize 30 a minute) refused the fourth test app.
    - `send()` sets `Host`, as every HTTP client does: the MCP handler checks it on localhost.
- [X] T019 [P] [US1] Create `step-04-auth/test/helpers/tokens.ts` (R18):
  - `serverSignedToken(claims)`, through `createAuth(env).api.signJWT`, with `iss`, `aud`, `azp`,
    `sub`, `scope`, `org_id` and `exp` overridable
  - `foreignToken()`, signed with a fresh Ed25519 key from Web Crypto (no new dependency)
  - `alteredToken(token)`, which changes one character of the payload
- [X] T020 [P] [US1] Update `step-04-auth/test/helpers/mcp-client.ts` and `step-04-auth/test/helpers/notes.ts`:
  - `connectClient` takes a bearer token and sends `Authorization: Bearer <token>`.
  - Helpers that read KV use the new key layout.
- [X] T021 [P] [US1] Create `step-04-auth/test/auth-unauthorized.test.ts` (FR-001, FR-002, SC-001, contract §2 and §4):
  - The six bad-request cases each get 401, with `resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp"`
    and `scope="notes"`. Presented tokens also carry `error="invalid_token"`. A note saved
    beforehand never appears in any of the bodies.
  - A token without the `notes` scope gets 403 `insufficient_scope`.
  - A token without `org_id` gets 401 with the contract's description.
  - The discovery documents have the contract's key fields: the protected-resource document at
    both paths; the authorization-server document, with `client_id_metadata_document_supported: true`,
    `registration_endpoint`, `S256` and `authorization_response_iss_parameter_supported`; and the
    OpenID configuration at the path-inserted URL.
- [X] T022 [P] [US1] Create `step-04-auth/test/auth-flow.test.ts` (FR-004 to FR-007, FR-017, FR-018, FR-020, SC-004, SC-008):
  - A sign-up through the flow gives a token that lists tools on `/mcp`.
  - The first sign-up creates exactly one personal company, with the person as `admin` (checked
    with SQL). A second connection with `sign-in` creates none.
  - A wrong password and an unknown email address both show
    `The email address or password is wrong.`
  - The consent page shows the app name, the host and the company. A `client_name` of
    `<script>x</script>` comes out escaped.
  - Deny returns to the client with `error=access_denied`, and no code.
  - Three unregistered return addresses (another host, another path, an added query) are refused,
    with no redirect to them (0 of 3).
  - A POST to `/sign-in`, `/sign-up` or `/consent` with `Origin: https://evil.example`, or with no
    Origin, gets 403 and the contract's text.
  - Every page has the contract's security headers, with no `form-action`.
  - The eleventh sign-in attempt within a minute from one `cf-connecting-ip` gets 429 and the
    too-many-attempts message.
  - With no `BETTER_AUTH_SECRET`, or a short one, `/mcp`, an `/api/auth/*` path and `/sign-in` all
    get 500 `Server is not configured.`
  - If the personal company rows are deleted right after sign-up (a failed hook), the next
    connection repairs them, and exactly one personal company exists again.
- [X] T023 [P] [US1] Create `step-04-auth/test/isolation.test.ts` (FR-009, FR-011, FR-012, SC-002, SC-005):
  - Three people:
    - A, the admin of company A, connected through the real flow
    - M, a member of company A, seeded with SQL, with a token from `serverSignedToken`
    - B, the admin of company B, connected through the real flow
  - Each saves notes.
  - Every attempt by one person on another's note fails or finds nothing: 0 successes. That covers
    `list_notes`, `get_note`, `delete_note`, `resources/list` and `resources/read note://<id>`. The
    not-found message equals the unknown-ID message exactly. Owners' own calls succeed.
  - A and M, in the same company, don't see each other's notes. Admin A doesn't see M's either.
  - B with a token for company A sees a separate set of notes from B in company B.
  - Every key in `env.NOTES.list()` starts with `org:<orgId>:user:<userId>:note:` (100%).
  - No tool input schema, prompt argument or resource template has a company or user field.
- [X] T024 [P] [US1] Create `step-04-auth/test/client-document-fetch.test.ts` (FR-019, contract §7). It uses an injected fetch, so no network is touched:
  - 301, 302, 303, 307 and 308 each throw `Client document redirects are refused (<status>)`.
  - 304 is returned unchanged, and `If-None-Match` is passed through.
  - A small 200 is returned.
  - A body over 64 KiB, or a `Content-Length` over it, throws `Client document is too large`.
  - A slow answer throws `Client document fetch timed out`.
  - `http:`, credentials, an IPv4 or IPv6 literal, `localhost` and a single-label host each throw
    `not allowed`, with no request made.
- [X] T025 [P] [US1] Adapt step 03's tests in `step-04-auth/test/` to sign in first (FR-013, SC-007):
  - The files: `step-04-auth/test/contract.test.ts`, `create-get.test.ts`, `list.test.ts`,
    `delete.test.ts`, `persistence.test.ts`, `notes-text.test.ts`, `ids.test.ts`, `smoke.test.ts`,
    `resources.test.ts` and `prompt.test.ts`.
  - Each file that calls `/mcp` connects with a test person's token. Their expectations stay the
    same, apart from the server name, per-person wording and the key layout.
  - `ids.test.ts` drops its `noteKey` test, because keys move to `src/tenant.ts`, which
    `tenant.test.ts` covers.
- [X] T026 [P] [US1] Replace `step-04-auth/test/notifications.test.ts` with `step-04-auth/test/capabilities.test.ts` (FR-014, R16):
  - The capabilities show `resources.listChanged: false`.
  - With a listen stream open, saving a note sends no list-changed notification within 2 seconds.
- [X] T027 [US1] Run `npm test` in `step-04-auth/`. Every new test fails for the right reason (red), and the failures are recorded before T028.
  - Red, 2026-12-04: 13 of 17 files failed, 19 tests failed (30 passed, 111 not run).
    - Six files failed to load: `client-document-fetch.ts` didn't exist, and `saveNote` didn't
      take an identity yet.
    - The pages answered 404 (`The sign-in page answered 404.`; `expected 404 to be 403`).
    - `/mcp` refused every test client with 403, because nothing passed the caller on yet.
    - Two failures were the helpers' own (the shared rate-limit bucket, and no `Host`), fixed in
      T018 before T028.

### Implementation for User Story 1

- [X] T028 [US1] Create `step-04-auth/src/auth/companies.ts` (data-model.md, R6, R7):
  - `createPersonalCompany(db, user)`: one D1 batch, with the `organization` row (a
    `crypto.randomUUID()` id, the name `<name>'s company` and the slug `personal-<userId>`) and the
    `admin` `member` row
  - `ensurePersonalCompany(db, user)`, only when no organization has that slug
  - `listMemberships(db, userId)`, giving `{ orgId, name, role }[]`
  - `lookupRole(db, userId, orgId)`, giving `"member"`, `"admin"` or `null`; any other role is
    `null`

  Every query uses bound parameters.
- [X] T029 [US1] Wire sign-up, the company and the token claim into `step-04-auth/src/auth/auth.ts` (R5, R7):
  - `databaseHooks.user.create.after` calls `createPersonalCompany`.
  - `mcp({ postLogin: { page: "/choose-company", shouldRedirect, consentReferenceId } })`:
    - `shouldRedirect` calls `ensurePersonalCompany`, then returns `true` for 0 companies, `false`
      for 1, and for 2 or more, `true` unless `isContinuation` with a valid active company.
    - `consentReferenceId` returns the only company, or the session's active company if the person
      is still a member, and otherwise throws a FORBIDDEN `APIError`.
  - `customAccessTokenClaims: ({ referenceId }) => (referenceId ? { org_id: referenceId } : {})`
- [X] T030 [US1] Create `step-04-auth/src/auth/client-document-fetch.ts` (R9, contract §7):
  - `createClientDocumentFetch(fetchImpl = fetch)`, with the URL rules, `redirect: "manual"`, the
    status rules, a 5 s `AbortSignal.timeout` and the 64 KiB cap
  - Register `cimd({ fetchClientMetadataResource: createClientDocumentFetch(), metadataProfile: "mcp-2026-07-28" })`
    in `src/auth/auth.ts`.

  T024 now passes.
- [X] T031 [US1] Create `step-04-auth/src/auth/pages.ts` (R12, contract §5):
  - `escapeHtml`
  - `renderSignIn({ oauthQuery, error? })`: two forms, sign in and create an account
  - `renderConsent({ appName, host, companyName, oauthQuery })`
  - `pageResponse(html, status)`, with the contract's four security headers
- [X] T032 [US1] Create `step-04-auth/src/auth/page-routes.ts` (R12, contract §5):
  - `GET /sign-in`
  - `POST /sign-in` and `POST /sign-up`, which:
    - check that `Origin` equals the origin, else 403 and the contract's text
    - forward as JSON, with `oauth_query`, the cookie and `cf-connecting-ip`, to
      `/api/auth/sign-in/email` or `/api/auth/sign-up/email`, through `auth.handler`
    - copy `Set-Cookie`, and send a 302 to the returned `url`, or show the page again with the
      contract's message (400 or 429)
  - `GET /consent`:
    - requires the session
    - the app name is `client_name` from `GET /api/auth/oauth2/public-client?client_id=<id>`
      (it needs the session), forwarded through `auth.handler`, with the host as the fallback
    - the host is the `client_id` URL's host for a client document, otherwise the host of the
      `redirect_uri` in the signed query, which the provider already matched to the registered
      addresses
    - the company is the only membership, or the active one
  - `POST /consent`: the Origin check, then a forward to `/api/auth/oauth2/consent` with `accept`
    and `oauth_query`, then a 302.
- [X] T033 [US1] Create `step-04-auth/src/auth/mcp-guard.ts` (R4, R6, contract §2 and §3). It uses `requireMcpAuth(auth, inner, { resource: \`${env.BETTER_AUTH_URL}/mcp\`, requiredScopes: ["notes"] })`. `inner`:
  - checks `sub` and `org_id` with `isSafeId`, else 401 `invalid_token` with the contract's
    description. `@better-auth/mcp` exports no challenge helper, so a small function in this file
    builds the header in exactly §2's format.
    Done differently: `createResourceServerChallenge`, which `@better-auth/oauth-provider` exports
    and `requireMcpAuth` itself uses, builds that header, so every 401 has the same format.
  - calls `lookupRole`. With `null`, it answers 403 with the contract's JSON-RPC `-32001` body.
  - otherwise calls `mcpHandler.fetch(request, { authInfo: { token, clientId: azp, scopes, expiresAt: exp, resource, extra: { identity } } })`
- [X] T034 [US1] Finish the routes in `step-04-auth/src/index.ts`:
  - The discovery routes (R17): the protected-resource paths go to `auth.handler`. The
    authorization-server paths go to `oauthProviderAuthServerMetadata(auth)`, and the
    path-inserted OpenID path to `oauthProviderOpenIdConfigMetadata(auth)`. All of them get
    `withCors`.
  - The page routes, from `page-routes.ts`.
  - `/mcp` goes to the guard from `mcp-guard.ts`.
  - Done, with two additions:
    - A browser's preflight (`OPTIONS /mcp`) carries no token, so it goes straight to the MCP
      handler. The guard's refusals get the handler's CORS headers, with `WWW-Authenticate`
      exposed (`MCP_CORS`), so a browser-based client can read the challenge.
    - The sign-in service is built only when a request uses it. The first full run hung: the
      sign-in page built it without using it, and the next request waited forever on the
      adapter loading that request had started. Building on use fixed every hang, and saves CPU
      on page views.
- [X] T035 [US1] Scope the notes code in `step-04-auth/src/` to the caller (FR-011 to FR-013):
  - `step-04-auth/src/notes/store.ts`: `saveNote`, `getNote`, `deleteNote` and `listNotes` take an
    `Identity` first, and build keys only with `noteKey` and `notesPrefix` from `src/tenant.ts`.
  - `src/notes/ids.ts` drops `NOTE_KEY_PREFIX` and `noteKey(id)`, so `src/tenant.ts` is the only
    key builder.
  - `src/tools/create-note.ts`, `get-note.ts`, `list-notes.ts` and `delete-note.ts`, and
    `src/resources/note-resources.ts`, receive the identity from `createServer`.
  - Every message stays the same.
- [X] T036 [US1] Update `step-04-auth/src/server.ts` and `step-04-auth/src/index.ts`:
  - `createServer(identity: Identity)`
  - capabilities `resources: { listChanged: false }`
  - the handler factory is `(ctx) => createServer(identityFrom(ctx.authInfo))`
  - delete `src/events.ts`, every `announce` call and the `NotesEvents` parameters (R16)
- [X] T037 [US1] Run `npm run typecheck` and `npm test` in `step-04-auth/`: every US1 test and every adapted step 03 test passes. Fix the code, never the expectation, unless the contract is wrong; if it is, amend it first.
- [X] T038 [US1] Local check of `step-04-auth/` (quickstart §3 and §4):
  - `npm run dev`, then curl the 401 and the two discovery documents.
  - In the MCP Inspector's OAuth flow, sign up `rep.a@stockroom.test`, allow access, then call
    `create_note` and `list_notes`.
  - Sign up `rep.b@stockroom.test` and list the notes. None of A's appear.
  - Test-account passwords are generated and kept only in a scratchpad file.
  - Done 2026-12-04, with the Inspector 2.17.0 web app against `wrangler dev`:
    - curl: `/mcp` with no token answered 401 with the challenge and `scope="notes"`, and
      `WWW-Authenticate` exposed to browsers. Both discovery documents answered 200 with CORS.
    - The Inspector registered itself, and the browser reached the sign-in page. The consent page
      showed "MCP Inspector", `From: 127.0.0.1:6274` and `Company: Rep A's company`.
    - Rep A: `create_note`, then `list_notes` showed that one note.
    - Rep B, after clearing the cookies and the Inspector's OAuth state: `list_notes` answered
      "No notes saved yet.", and `get_note` with A's note ID answered the not-found message.
    - KV held one key, under A's company and user. D1 showed each rep as admin of their own
      personal company.
    - Found and fixed: Chrome sent `Origin: null` on the sign-up form's post, because the pages
      had `Referrer-Policy: no-referrer`, so the Origin check refused the server's own form. The
      pages now send `same-origin` (`pages.ts`, the header test, contract §5, research R12). The
      tests had missed it because they set `Origin` themselves.
    - The Inspector chose the 2025-11-25 era (its default), and every tool call worked in it.
    - Afterwards: the Inspector's stored OAuth state cleared, and the Inspector, the local server
      and the helper that passed the passwords to the browser stopped.

**Checkpoint**: sign-in, consent, the personal company and per-person notes work locally. US1's
live part waits for the deploy (Phase 6).

---

## Phase 4: User Story 2 - Companies and roles: admins see who is in their company (Priority: P2)

**Goal**:
- `list_company_members` lists the caller's company for admins and refuses members.
- Role changes and removals take effect on the next call.
- A person in two companies chooses one when connecting.

**Independent Test** (spec US2): an admin lists exactly their company, a member is refused, and a
promotion, a demotion and a removal each take effect on the next call. A person in two companies
sees separate notes in each.

### Tests for User Story 2 (write first; they must fail) ⚠️

- [X] T039 [P] [US2] Create `step-04-auth/test/helpers/seed.ts`: SQL helpers `createCompany(name)`, `addMembership(userId, orgId, role)`, `setRole(userId, orgId, role)` and `removeMembership(userId, orgId)`, all with bound parameters
  - Done 2026-12-04. The file already existed from T018 to T020, so this task extended it:
    `createCompany`, `setRole`, an optional join date on `addMembership`, and `seedMembers`
    (many people in one D1 batch, each with a fixed join date, so a list's order is known).
- [X] T040 [P] [US2] Create `step-04-auth/test/roles.test.ts` (FR-008, FR-010, FR-015, FR-016, SC-003):
  - An admin gets exactly their own company's members (name, email, role and `joinedAt`), oldest
    first.
  - A member gets the contract's forbidden error, with `isError: true` and no member data.
  - A promotion makes the next call succeed. A demotion makes the next call forbidden. A removal
    makes the next request of any kind get 403 `-32001` (3 of 3).
  - A `member` row with the role `owner` is refused.
  - With 55 members, the first page has 50 and a `nextCursor`, and the second has 5. A bad cursor
    gets the contract's message.
  - The annotations match the contract, and the input schema has only `cursor`.
  - Red, 2026-12-04: 8 of 10 failed with `Tool list_company_members not found`. The removal and
    `owner` cases passed already: the US1 guard reads the role on every request.
- [X] T041 [P] [US2] Create `step-04-auth/test/choose-company.test.ts` (spec US2, scenario 4, and the edge cases):
  - A person in two companies sees `/choose-company`, with both names escaped.
  - Choosing company A gives a token with `org_id` A. A second connection choosing B gives
    `org_id` B. Notes saved in each company stay apart.
  - A POST with a company the person doesn't belong to is refused (400, no token).
  - A POST with a foreign or missing `Origin` gets 403.
  - A person removed from every company (the personal company still exists) sees the no-company
    message and no form, and gets no token.
  - Red, 2026-12-04: 5 of 5 failed (`/choose-company answered 404.`).

### Implementation for User Story 2

- [X] T042 [US2] Add `listMembers(db, orgId, cursor?)` to `step-04-auth/src/auth/companies.ts` (data-model.md, "Member list"):
  - `member` joined to `user`, ordered by `(createdAt, id)`, 50 per page
  - the cursor is base64url of `createdAt|id`, checked on the way in
  - Done, with `companyName(db, orgId)` for the summary. Only `member` and `admin` rows are
    listed, as any other role grants nothing. A cursor must hold a stored date and a safe ID.
- [X] T043 [US2] Create `step-04-auth/src/tools/list-company-members.ts` (contract §6):
  - the title, description and annotations
  - `z.object` input `{ cursor?: string }`, at most 200 characters, and a `z.object` output
  - the role check on `identity.role`, with the forbidden error
  - the text summary, with the company name

  Register it in `step-04-auth/src/server.ts`.
  - Done, with two refinements written into contract §6:
    - Like `list_notes`, the text summary lists every person, JSON-quoted, for clients that read
      only the text. The contract's single summary line didn't give them the names.
    - A D1 failure answers `Company data did not respond. Try again in a moment.`, and only the
      error's kind is logged.
- [X] T044 [US2] Add the company choice in `step-04-auth/src/auth/` (contract §5):
  - `renderChooseCompany({ companies, oauthQuery, error? })`, and the no-company page, in
    `step-04-auth/src/auth/pages.ts`
  - `GET /choose-company` and `POST /choose-company` in `step-04-auth/src/auth/page-routes.ts`.
    The POST checks the Origin, checks the membership, forwards to
    `/api/auth/organization/set-active`, then to `/api/auth/oauth2/continue` with
    `postLogin: true`, and sends a 302.
  - Done. The no-company page reuses `renderMessage` with `NO_COMPANY` (403), shared with the
    consent page. Any cookie `set-active` sets goes with the `continue` call and back to the
    browser. A company not in the list gets the page again with
    `Choose one of the companies listed here.` (400), now in contract §5. The unused
    `PAGE_PATHS` export in `page-routes.ts` is gone: `index.ts` keeps the one list.
- [X] T045 [US2] Run `npm test` in `step-04-auth/`: roles, choose-company and every earlier test pass. In the local Inspector, admin A calls `list_company_members` and sees one admin.
  - Done 2026-12-04: typecheck clean, 196 of 196 tests pass in 19 files.
    - Two test fixes: `contract.test.ts` pinned four tools and now lists the fifth, and the
      no-company check now expects the HTML-escaped apostrophes.
  - Inspector 2.17.0: Rep A signed in, and `list_company_members` answered
    `1 member in "Rep A's company".` with Rep A as admin.
  - Then A was added locally as a member of a second company:
    - the browser showed the company page with both names
    - the consent page named the chosen company
    - `list_company_members` refused with the member message, and `list_notes` was empty there
  - The test company was removed, the Inspector's OAuth state cleared, and every process stopped.
    The Inspector's token reached the browser through the local helper, never a tool call.

**Checkpoint**: companies and roles work locally. The role check is proven by tests, and the admin
call is shown in the Inspector.

---

## Phase 5: User Story 4 - A security reviewer can trust the sign-in (Priority: P4)

**Purpose**: README prompt 8, done before the deploy so its fixes ship in the one deploy. US3 is
only a live check (Phase 7), so it needs no local phase.

- [X] T046 [US4] Security review of `step-04-auth/src/` and `step-04-auth/wrangler.jsonc`. Record each finding with its evidence and fix. Check:
  - **Token validation**: the algorithm, `iss`, `aud`, `exp`, `azp`, the scope, and the `org_id`
    and `sub` patterns
  - **Return addresses**: exact matching, for client documents and dynamic registration
  - **Secrets**: none in the repo, specs, logs or screenshots; the guard
  - **CORS**: only R13's paths, with no credentials
  - **Forms**: the Origin checks, and the cookie `SameSite` and `Secure` flags
  - **The fetcher**: redirects, 304, and the remaining special-use-address risk, checked against
    what Cloudflare's docs say Workers' outbound fetch can reach
  - **The pages**: escaping and the CSP
  - **Limits and paths**: the rate limit, and that each disabled path answers 404 (curl them)
  - **Storage and logs**: the PBKDF2 iterations, bound SQL parameters only, and no token, password
    or email address in a log line
  - Done 2026-12-04: recorded in `specs/step-04-auth/notes-drafts.md` ("Security review").
    - One fix: the provider's app-management paths for signed-in people (make, read, change and
      delete apps, and rotate their secrets) were on but unused. Curl got 401 or 400 from them.
      They now answer 404 (`disabledPaths`; contract section 1, research R8).
    - Curl sent a GET and a POST to all 45 turned-off and server-only paths on the local Worker.
      Every answer was 404.
    - Nothing else needed a fix. Accepted risks: the DNS gap in client-document fetches, open
      dynamic registration, and app servers that share one address meeting the per-address limits.
- [X] T047 [P] [US4] Add a test in `step-04-auth/test/security.test.ts` for each finding T046 fixes (for example, the disabled paths answer 404, and no log line holds a token or password). Run `npm test`.
  - Done 2026-12-04: 5 tests:
    - the app-management paths answer 404
    - every turned-off path answers 404
    - a turned-off path stays 404 when spelled differently
    - no log line holds a password, an email address or a token
    - an unsigned token, an HS256 token signed with the public key, and a token without `azp` are
      refused
    - Red first: the app-management test failed before the fix. Typecheck clean, 201 of 201
      tests pass in 20 files.
- [X] T048 [P] [US4] Draft NOTES.md's authorization-extensions section (FR-024, R19) in `specs/step-04-auth/notes-drafts.md`:
  - what the extensions add: client credentials for machines, and Enterprise-Managed
    Authorization
  - how Enterprise-Managed Authorization differs from single sign-on
  - what accepting an ID-JAG would need: the identity provider's published keys, issuer, audience
    and expiry; mapping the subject (and email, for existing accounts) to a person and company;
    then issuing our own token
  - that `@better-auth/oauth-provider` 1.7.29 has no ID-JAG grant, so nothing is built

  Use plain words, for the learner to read and adjust.
  - Done 2026-12-04: drafted from the two MCP docs pages. A search of the installed provider found
    no jwt-bearer grant and no ID-JAG, and the 1.8 beta reference doesn't mention them either.

**Checkpoint**: the review is done, its fixes are tested, and the write-up is drafted.

---

## Phase 6: Deploy (Shared, Once)

- [X] T049 Pre-deploy checks in `step-04-auth/`:
  - `npm ci`, `npm run typecheck` and `npm test` all pass, clean.
  - `npx wrangler deploy --dry-run --outdir .wrangler/dry-run` shows the bundle size, under the
    free plan's limit.
  - A secret scan: `.dev.vars` is not tracked, and no secret value appears in tracked files or
    specs.
  - Done 2026-12-04:
    - `npm ci`, the typecheck and 201 of 201 tests are clean.
    - Dry run: Total Upload 3762.60 KiB, which is the uncompressed size that counts, and 663.23 KiB
      gzipped. Cloudflare's limits page (read 2026-12-04) sets 64 MiB uncompressed on both plans,
      with no compressed limit.
    - No secret in tracked or new files, and `.dev.vars` is ignored.
- [X] T050 Apply `step-04-auth/migrations/` to the live database with `npx wrangler d1 migrations apply learn-mcp-step-04-auth --remote`, run in `step-04-auth/` (approval)
  - Done 2026-12-04, approved by the learner: `0001_better_auth.sql` and
    `0002_member_lookup_index.sql` both applied.
- [X] T051 Set the production secret, with approval. Generate a new value on the machine and pipe it, never printing it: `node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | npx wrangler secret put BETTER_AUTH_SECRET`, run in `step-04-auth/`
  - Done 2026-12-04, approved: a new value, generated and piped, never printed. The Worker didn't
    exist yet, so Wrangler created it to hold the secret.
- [X] T052 Deploy with `npm run deploy` in `step-04-auth/` (approval):
  - The live `/mcp` gives the 401 (contract §2), and both discovery documents load.
  - Steps 01, 02 and 03 still answer at their URLs (SC-009).
  - Done 2026-12-04, approved.
    - The live `/mcp` answers 401 with
      `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource/mcp", scope="notes"`.
    - All five discovery addresses answered 200 for three rounds running. Before that, some
      Cloudflare locations answered `error code: 1042` for a few minutes while the new
      workers.dev address spread.
    - Steps 01, 02 and 03 each list their tools (200) for a complete 2026-07-28 request.
    - The live session cookie (from T053's sign-up) is
      `__Secure-better-auth.session_token; HttpOnly; Secure; SameSite=Lax`.
    - Wrangler warned that `workers_dev` and `preview_urls` aren't set in `wrangler.jsonc`, so both
      are on by default.
- [X] T053 In `step-04-auth/`, start `npx wrangler tail learn-mcp-step-04 --format json`, writing to a scratchpad file. After the first live sign-up and sign-in, read their CPU time (R10):
  - If they are often over 10 ms, lower the PBKDF2 iterations in `step-04-auth/src/auth/password.ts`.
    The stored iteration count keeps old hashes valid.
  - Then re-run the tests, redeploy with approval, and record the change.
  - Measured 2026-12-04, with a test account made on the live server for this check
    (`live.cpu.…@stockroom.test`; its password is only in the scratchpad):

    | Request | CPU time |
    | --- | --- |
    | sign-up | 90 ms |
    | sign-in (two) | 43 and 55 ms |
    | sign-in with a wrong password | 46 ms |
    | `/api/auth/ok`, no password | 17 to 53 ms |
    | discovery, no password | 11 to 38 ms |
    | `/mcp` 401, no password | 9 to 36 ms |

    - Every request ended `ok`.
    - Requests with no password cost as much, so most of the CPU is building Better Auth for each
      request (R15), not PBKDF2. Lowering the iterations can't bring sign-in under 10 ms.
    - Cloudflare's limits page says an isolate may run over "infrequently", and execution is ended
      if it goes over "consistently" (Error 1102).
    - Decided 2026-12-04 by the learner: keep 100,000 iterations, and watch the tail for
      `exceededCpu` (Error 1102) during the live checks. If it appears, the fix is the Workers Paid
      plan, not fewer iterations.
    - Watched during the live checks (T054 to T058): the tail saw 46 requests, all `ok`. CPU was
      1 to 118 ms (median 38 ms, only 2 under 10 ms), and the 17 MCP requests used 15 to 101 ms. No
      `exceededCpu`. The Claude Desktop check (T056) added 5 requests at 53 to 146 ms, all `ok`.

---

## Phase 7: Live checks in the clients

- [X] T054 [US1] claude.ai check, with its evidence in `step-04-auth/claude.png` (quickstart §6), with the learner signed in to claude.ai:
  - Add the custom connector `Stockroom step 04` with the live URL, and connect.
  - Sign up the made-up account `rep.a@stockroom.test` and allow access.
  - Save "Called Ali at Karachi Foods, wants a price list on Friday", and list the notes.
  - Time it from adding the connector to the first result: under 3 minutes (SC-006).
  - Save a cropped `step-04-auth/claude.png`.
  - From the tail, record which way Claude registered (a client-document fetch or
    `/oauth2/register`), the scopes it asked for, and whether it got a refresh token.
  - Done 2026-12-04 in claude.ai (permission mode Auto, Opus 5.5):
    - The first try broke on this computer's network. The addresses its DNS gives for
      `*.workers.dev` timed out, while the ones Cloudflare's resolver (1.1.1.1) gives answered. For
      the checks, the test browser used Cloudflare's secure DNS (put back afterwards), and the Node
      tools (wrangler tail, the Inspector) used a scratchpad preload that looks names up the same way.
    - The retry: Connect at 17:35:03 UTC, back in claude.ai at 17:37:17 (2 min 14 s, with one reload
      after a network error), and the note saved 10 s after the message. A pause to restart the tail
      came in between, so the time from adding the connector wasn't measured cleanly. The steps
      themselves took under 3 minutes (SC-006).
    - Consent page: "Claude", `From: claude.ai`, `Company: Rep A's company`.
    - Registration: a client-document fetch (CIMD), client ID
      `https://claude.ai/oauth/mcp-oauth-client-metadata`, a public client (`none`, PKCE S256). No
      `/oauth2/register` call.
    - Scopes asked: `notes offline_access`, with `prompt=consent`. A read-only count on the live D1
      shows one consent and one refresh token for Claude, with those scopes. No access-token rows
      are stored, because they are JWTs.
    - First MCP calls: `server/discover` (the 2026-07-28 era), `resources/list`, `tools/list`, then
      `create_note` and `list_notes`. The "Summarize this week's notes" prompt shows in claude.ai's
      menu.
    - The two `list_notes` calls 1 and 5 s after the save came back empty, and the one 67 s later
      showed the note. That is KV's eventual consistency (plan: up to 60 s). The screenshot keeps it.
    - `step-04-auth/claude.png` saved, cropped to the chat (no name or email).
- [X] T055 [US1] Live isolation: in the MCP Inspector on the live URL, sign in as `rep.b@stockroom.test` and list the notes. None of A's appear, and `get_note` with A's note ID is "not found". Optionally save a cropped `step-04-auth/inspector-isolation.png`.
  - Done 2026-12-04 with the Inspector 2.17.0 web app on the live URL:
    - The Inspector registered itself (a random client ID, so `/oauth2/register`), asked for
      `notes offline_access`, and reached the live sign-in page. Rep B signed up, and the consent
      page showed "MCP Inspector", `From: 127.0.0.1:6274` and `Company: Rep B's company`.
    - `list_notes` answered "No notes saved yet." (`count: 0`).
    - `get_note` with A's note ID `note_2woofy7jczq3g1g5`, saved 22 minutes before, answered
      `No note has the ID "note_2woofy7jczq3g1g5"`. Saved as `step-04-auth/inspector-isolation.png`.
    - The Inspector's backend looks names up through `dns/promises`, so the preload covers that too.
    - Afterwards: the Inspector's stored OAuth state for the live server cleared, and the Inspector
      stopped.
- [X] T056 [US1] Claude Desktop, with the learner signed in: check that the step 04 connector works (list the notes), and record the result and its date for `step-04-auth/NOTES.md` (FR-023).
  - Done 2026-12-04 in Claude Desktop for Windows (permission mode Manual), driven by a scratchpad
    script at the learner's request:
    - "Use Stockroom step 04 to list my notes." Desktop asked to use "List account notes" from
      Stockroom step 04, with Anthropic's warning that it hasn't reviewed the connector. "Allow once"
      was chosen, never "Always allow".
    - It listed both notes, newest first: Lahore Traders (saved in ChatGPT) and Karachi Foods (saved
      in claude.ai). No new sign-in was needed, because Desktop shares the account's connectors.
    - The tail showed `server/discover`, `tools/list`, `resources/list` and `tools/call list_notes`,
      all `ok`, with CPU 53 to 146 ms.
    - The tail stopped, and its log and the Desktop screenshots, which showed the account name, were
      deleted. Claude Desktop stays open.
- [X] T057 [US2] Live role check: as A, ask Claude "who is in my company?". `list_company_members` shows A as admin. Record it for `step-04-auth/NOTES.md`. The member refusal stays proven by `roles.test.ts`. A live member demo needs a one-off SQL command, run only if the learner approves it.
  - Done 2026-12-04 in claude.ai, as Rep A: "Who is in my company?" called `list_company_members`,
    and Claude answered that Rep A (`rep.a@stockroom.test`) is the only member of "Rep A's
    company", as admin. No member demo was run.
- [X] T058 [US3] ChatGPT check, with its evidence in `step-04-auth/chatgpt.png` (quickstart §6), with the learner signed in to ChatGPT:
  - Add a custom MCP server with OAuth, using the live URL, and sign in as A.
  - List the notes: the Claude note appears. Save one, and see it in Claude.
  - Save a cropped `step-04-auth/chatgpt.png`.
  - From the tail, record that ChatGPT registered with `https://chatgpt.com/oauth/client.json`, or
    record what it did instead.
  - Record whether ChatGPT now shows resources or prompts.
  - Done 2026-12-04 in ChatGPT Plugins (default permission "Allow low-risk tools"):
    - Added with Plugins → Add → Add custom MCP server, OAuth. Its advanced OAuth settings
      discovered every endpoint and chose CIMD by default: client metadata URL
      `https://chatgpt.com/oauth/client.json`, callback
      `https://chatgpt.com/connector_platform_oauth_redirect`, default scope `notes`.
    - Registration: the client document, with no `/oauth2/register` call. The live D1 shows ChatGPT
      as a confidential client that signs its token requests (`private_key_jwt`), with one consent
      and one refresh token.
    - Scopes asked: `openid email offline_access notes`. After the token it called
      `/api/auth/oauth2/userinfo`.
    - The browser still held Rep B's session from T055, so the first consent page named Rep B's
      company. It wasn't allowed: the browser's cookies for the server were cleared, the same
      request started again, and Rep A signed in, so the consent named Rep A's company.
    - `list_notes` showed the Claude note (`note_2woofy7jczq3g1g5`). ChatGPT saved "Met Sana at
      Lahore Traders, she wants 50 cartons of green tea next week" with no confirmation, and
      claude.ai's next `list_notes` showed both notes.
    - ChatGPT called only `server/discover`, `tools/list` and `tools/call`, so it still shows no
      resources or prompts.
    - `step-04-auth/chatgpt.png` saved, cropped to the chat.
    - Found in the tail: on `GET /consent`, Better Auth warned that rate limiting "could not determine
      a client IP" and fell back to one shared bucket. The consent page's app-name lookup
      (`registeredName` in `page-routes.ts`) doesn't pass on `cf-connecting-ip`, unlike `forward()`.
      So that one lookup shares a bucket across everyone, and when it runs out the page shows the
      app's host instead of its name.
    - Fixed 2026-12-05, with the learner's approval: `registeredName` now passes on
      `cf-connecting-ip` too. The new test "counts the app-name lookup against the visitor's own
      address, never one shared bucket" (`test/auth-flow.test.ts`) failed before the change and
      passes after it, and the suite passes (20 files, 202 tests). Deployed as version
      `cd6d47d5-6753-4a29-b4cf-858a3889fd30`.
    - Live check after the deploy: Rep A signed in through the live pages up to the consent page
      (never allowing it), then signed out. The page showed "Claude wants to use your Stockroom
      notes.", and a read-only query of D1's `rateLimit` table found one row for
      `/oauth2/public-client`, keyed by the visitor's address, and no shared row. Better Auth had
      deleted the old shared row itself, because it removes expired rows.
- [X] T059 Restore the claude.ai and ChatGPT connector toggles as they were before the checks, with step 04 on. Stop the tail, delete any Playwright files from the scratchpad, and confirm no log or browser file was saved inside `step-04-auth/` (logs hold test email addresses).
  - Done 2026-12-04:
    - claude.ai: Stockroom step 02 back on, after being off during the checks. Step 01 stays on,
      step 03 off as it was found, and step 04 on.
    - ChatGPT: no toggle changed, because a plugin is picked with @ in each chat. Step 04 stays
      added.
    - The tail, the Inspector and the password helper stopped.
    - The test browser: signed out of the live server, and its secure DNS put back to "OS default".
    - Deleted: today's Playwright files and the scratchpad's tail and Inspector logs.
    - `step-04-auth/` holds only the code and the three screenshots.

**Checkpoint**: the live evidence is in, for claude.ai, Claude Desktop and ChatGPT.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [X] T060 Write `step-04-auth/NOTES.md` (FR-024, FR-025):
  - the live `/mcp` URL as the first line
  - the done-when answer, with evidence
  - how to run, test and deploy
  - each README prompt's answer, from FR-024's list, using the drafts from T048
  - the live-check records, with dates
  - a table of the screenshots
  - known limits:
    - email addresses are not verified
    - PBKDF2 at the cap measured in T053, below OWASP's figure
    - no invitations
    - each client's registration way
    - the refresh-token behaviour
    - KV takes up to 60 s to spread
    - the list-changed hint is dropped
  - a "Project defence" section, waiting for the learner's link
  - the Reflection section last, left for the learner
  - Done 2026-12-05: every item above, with the T048 drafts and the live-check records moved in.
    It also gives the done-when answer, a run command that writes `.dev.vars` only when missing
    (the secret also encrypts the local signing keys), and the token lifetimes.
- [X] T061 End-of-step review of `step-04-auth/` (constitution V, `docs/panaversity-ai-method.md`):
  - Run the tests and the README's submission checklist.
  - Grade Correctness, Security and Clarity out of 10, each with evidence, and improve toward 9.5
    in at most 3 rounds. A failed test outweighs any grade.
  - Step 04 is a milestone, so a second AI reviews it. Make a zip of `step-04-auth/` in the
    scratchpad, without `.dev.vars`, `node_modules/` and `.wrangler/`, for ChatGPT on the web. Or
    the learner opens the folder in Codex in review-only mode. The reviewer doesn't see Claude's
    grades.
  - When the learner pastes the findings back, weigh each one, fix what is right, and re-run the
    tests.
  - Record the grades and the second review in `step-04-auth/NOTES.md`.
  - Progress 2026-12-05:
    - The typecheck is clean. The first full test run timed out in `isolation.test.ts`'s
      `beforeAll`, which signs two people in through the whole flow and opens four MCP clients,
      at Vitest's 10 s hook default. Its 6 tests were skipped, and 196 passed. `vitest.config.ts`
      now sets `hookTimeout: 30_000`, and the next full run passed 202 of 202 (20 files).
    - A secret scan of 86 files (the step, its specs and its records) found no secret, account
      ID, JWT-like string, private email or private key.
    - Claude's grades, 9.5 in each area, and the checklist are in NOTES.md, written after the
      zip was made so the reviewer doesn't see them.
    - The zip for ChatGPT on the web is in the scratchpad, `step-04-auth-review.zip`, with a
      `REVIEW.md` that asks for grades in the same three areas and findings with evidence and
      fixes.
  - Done 2026-12-05, the second review run by Claude at the learner's request ("ya bhii tum khudd
    kar looo"):
    - Codex CLI 0.162.1, read-only. Its config file was 3,158 zero bytes, unchanged since
      2026-10-17, so no Codex command could start. It was renamed to
      `config.toml.zero-bytes-2026-10-17` beside it, and Codex then ran on its defaults.
    - Its Windows sandbox refused every command, so the staged files went to it on stdin: the
      zip's contents without the lockfile, and without Claude's grades.
    - Grades: correctness 9, security and tenant isolation 8, clarity 9. One low finding: the
      client-document fetcher doesn't check the address a host name resolves to. That is the
      accepted risk in security check 6, so it was weighed and kept. Its fix needs an egress
      service outside the stack, and a DNS check before the fetch can't pin the address. The
      fetcher's header comment now says to revisit it if the Worker ever gets a Workers VPC
      binding.
    - On the final code the typecheck was clean and 202 of 202 tests passed. NOTES.md records
      the grades, the finding and the decision.
- [ ] T062 Help the learner prepare the defence (`SUBMITTING.md` section 10). In chat, in simple Roman Urdu, explain where each point lives in the code, but write no script to read aloud:
  - **It works**: which client to show, and what to click.
  - **One tool, end to end**: `create_note`, from its input schema, through `mcp-guard.ts` (token,
    then role), the `Identity`, `tenant.ts` (the key) and KV, back to the result the model sees.
  - **The tenant decision**: the company is chosen at consent, carried as `org_id` in the token,
    and used as the key prefix; `isolation.test.ts` proves it.
  - **One change**: one of the learner's own choices.

  The learner records it (up to five minutes), uploads it as unlisted, and shares the link. Add
  the link to `step-04-auth/NOTES.md`.
  - Progress 2026-12-05:
    - The learner asked Claude to record the video. Claude declined: SUBMITTING.md section 10 asks
      for the learner's own voice and words, and allows a live check on a call.
    - Claude set up the screen instead. VS Code shows the step's tabs in walkthrough order:
      `create-note.ts`, `index.ts`, `mcp-guard.ts`, `tenant.ts`, `store.ts`, `auth.ts`,
      `isolation.test.ts` and `page-routes.ts`. A new claude.ai chat is open.
    - The steps went to the learner in chat, in Roman Urdu: what to show, with tab and line
      numbers, and a few keywords per point, with no sentences to read.
    - Deferred the same day at the learner's request: the defence video, the Reflection (T063)
      and the tag (T064) wait until the end of the hackathon, before 13 Dec. The code shown in
      the video must match the code at the tag.
- [X] T063 Reflection: offer the learner short options for each of the three lines, as in steps 01 to 03. The learner picks, and Claude polishes them into the last section of `step-04-auth/NOTES.md`.
  - Done 2026-12-05, after step 05 was finished. The learner picked: the company comes from the
    token (what I learned), the computer's DNS and Cloudflare's resolver (what was hard), and
    single sign-on with Better Auth's SSO plugin (what next). The defence video (T062) and the
    tag (T064) still wait.
- [ ] T064 Hand-off of `step-04-auth/`:
  - The learner reads the diff, then commits, tags `step-04-done` and pushes in GitHub Desktop. If
    the learner explicitly asks Claude again, for this step, Claude:
    - syncs with upstream through a merge commit
    - commits, ending the message with the Co-Authored-By line
    - creates the annotated tag
    - pushes the tag, then the branch, and checks both with `git ls-remote`
  - The `learn-mcp-step-04` Worker, KV and D1 stay live until they are graded.
  - The submission form is filled in once, after the last step, before 13 Dec.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: in order. T002 needs T001's plan to have been shown, and T005 needs the
  learner's yes.
- **Foundational (Phase 2)**: needs Setup, and blocks every story. T008 and T009 fail before T010
  and T011. T013 needs T012. T014 needs T013's migration file.
- **US1 (Phase 3)**: needs Foundational. Tests T018 to T026 come first, and T027 records their
  failure. Then:
  - T028, T030 and T031 can be written together.
  - T029 needs T028.
  - T032 needs T031.
  - T033 needs T028.
  - T034 needs T032 and T033.
  - T035 and T036 come before T037.
- **US2 (Phase 4)**: needs US1, because it uses the flow, the guard and the pages. Tests T039 to
  T041 come first. Then T042, T043 (which needs T042) and T044.
- **US4 (Phase 5)**: needs US1 and US2's code, and comes before the deploy.
- **Deploy (Phase 6)**: needs Phases 3 to 5. T050, T051 and T052 each wait for approval, in that
  order.
- **Live checks (Phase 7)**: need T052. They run as T054, then T055 to T058, then T059.
- **Polish (Phase 8)**: needs Phase 7. T062 waits for the code to be final, and T064 comes last.

### Within Each Story

- Tests come first, and they must fail.
- The order: helpers, modules, wiring in `src/auth/auth.ts` and `src/index.ts`, passing tests, a
  local check. Then the deploy and the live check.

### Parallel Opportunities

- Foundational: T008, T009, T010 and T011, then T015.
- US1 tests: T018 to T026 are separate files, so they can be written together.
- US1 modules: T028, T030 and T031.
- US2 tests: T039 to T041.
- US4: T047 and T048.

---

## Parallel Example: User Story 1

```text
# Write the failing tests together (different files):
Task: "Create step-04-auth/test/auth-unauthorized.test.ts"      (T021)
Task: "Create step-04-auth/test/auth-flow.test.ts"              (T022)
Task: "Create step-04-auth/test/isolation.test.ts"              (T023)
Task: "Create step-04-auth/test/client-document-fetch.test.ts"  (T024)

# Then the independent modules together:
Task: "Create step-04-auth/src/auth/companies.ts"               (T028)
Task: "Create step-04-auth/src/auth/client-document-fetch.ts"   (T030)
Task: "Create step-04-auth/src/auth/pages.ts"                   (T031)

# Then, one at a time: T029 (auth.ts), T032, T033, T034 (index.ts), T035, T036, T037
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2.
2. Phase 3 (US1): sign-in, consent, the personal company and per-person notes, with tests and the
   local Inspector.
3. Deploy (T049 to T053), then T054 (claude.ai) and T055 (live isolation).
4. **Stop and validate**: a signed-in person uses only their own notes from the live URL.

### Incremental Delivery

1. US1: sign-in and per-person notes (the MVP).
2. US2: companies, the company choice and the admin tool.
3. US4: the security review and its tests.
4. US3: ChatGPT on the deployed server.
5. Polish: NOTES.md, the review with a second AI, the defence and the Reflection. Then the tag.

### One-Deploy Option (recommended)

Each deploy needs the learner's approval. Finish US1, US2 and US4 locally first (T018 to T048),
then deploy once (T049 to T052). A second deploy is needed only if T053's CPU check lowers the hash
cost.

---

## Notes

- [P] tasks touch different files and depend on no unfinished task.
- [USn] labels trace each task to its story in spec.md.
- Stop after each logical group, so the learner can read the diff.
- Learner-only:
  - the approvals in T005, T050, T051 and T052
  - the sign-ins in T054, T056 and T058
  - giving the zip or folder to the second AI in T061
  - the recording in T062
  - the choices in T063
  - the commit, tag and push in T064
- Never:
  - edit `step-04-auth/README.md` or any other bootcamp-owned file
  - print, commit or screenshot a secret or a test-account password
  - take a company or user ID from tool input
  - keep data in module scope (the MCP handler holds none, and the auth instance is per request)
  - deploy with step 03's KV id
  - commit `.dev.vars`
