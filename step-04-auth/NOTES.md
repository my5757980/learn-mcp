https://learn-mcp-step-04.yaseen-fde.workers.dev/mcp

# Step 04 notes: sign-in, companies and roles

**Done when:** from the live `/mcp` address, a request without a token gets the unauthorized
answer with the sign-in pointer. In claude.ai and in ChatGPT, a test account signs in and saves and
lists its own notes, and a second account sees none of them. Automated tests prove that an admin
can list the members, that a member is refused and that no one reaches another person's notes.
Steps 01 to 03 still answer, no secret is committed, and NOTES.md starts with the URL, explains the
setup, links the defence and ends with the Reflection.

**Answer: yes for the server. The defence link is the learner's to add.**
- **The live 401.** On 2026-12-04 a POST to the live `/mcp` with no token got 401 and
  `WWW-Authenticate: Bearer resource_metadata="https://learn-mcp-step-04.yaseen-fde.workers.dev/.well-known/oauth-protected-resource/mcp", scope="notes"`.
- **Own notes in claude.ai and ChatGPT, and none for a second account.** On 2026-12-04 the test
  account Rep A signed in from claude.ai and saved and listed a Karachi Foods note (`claude.png`).
  Rep A then signed in from ChatGPT, saw that note and saved a Lahore Traders note (`chatgpt.png`).
  Rep B, a second test account, signed in from the MCP Inspector, had no notes, and got "not found"
  for Rep A's note ID (`inspector-isolation.png`). See "Live checks".
- **The automated proof.** `roles.test.ts`: an admin lists exactly their own company's members, a
  member gets the forbidden error, and a promotion, demotion or removal counts from the next call.
  `isolation.test.ts`: every attempt to list, read, open or delete another person's note fails
  (0 successes).
- **Steps 01 to 03 still answer.** After the first deploy, on 2026-12-04, each listed its tools.
- **No secret is committed.** A scan on 2026-12-04 found no secret value in the step's files, and
  `.dev.vars` is git-ignored. The only env file in the step is `.dev.vars.example`, with
  placeholders.
- **This file** starts with the URL, explains the setup and ends with the learner's Reflection.
  "Project defence" waits for the learner's video link.

Stockroom's account notes, now private to each sales rep. A person signs in through the server's
own pages and belongs to at least one company, with the role `member` or `admin`. A personal
company is made at sign-up. Each person sees only their own notes, in the company they chose when
they connected. Better Auth runs inside the same Worker as the OAuth server, with its data in D1
(`learn-mcp-step-04-auth`). The notes stay in Workers KV (`learn-mcp-step-04-notes`, this step's
own). Step 03's four tools, its resource and its prompt work as before, now per person, and admins
get one new tool, `list_company_members`.

## Run

```bash
cd step-04-auth
npm ci                 # installs exactly what package-lock.json lists
# Only if there is no .dev.vars yet: a new random secret, written straight to the file, never shown
[ -f .dev.vars ] || node -e "process.stdout.write('BETTER_AUTH_SECRET=' + require('crypto').randomBytes(32).toString('base64') + '\nBETTER_AUTH_URL=http://localhost:8787\n')" > .dev.vars
npx wrangler d1 migrations apply learn-mcp-step-04-auth --local
npm run dev            # http://localhost:8787/mcp
```

Keep the local secret once it exists: it also encrypts the token-signing keys stored in the local
database.

Quick checks against the local server:

```bash
curl -i -X POST http://localhost:8787/mcp -H "content-type: application/json" -d "{}"   # 401, with the sign-in pointer
curl -s http://localhost:8787/.well-known/oauth-protected-resource/mcp
curl -s http://localhost:8787/.well-known/oauth-authorization-server/api/auth
```

For the MCP Inspector, run `npx @modelcontextprotocol/inspector`, connect to
`http://localhost:8787/mcp` with Streamable HTTP, and start its OAuth flow. Create a made-up test
account, allow access, then call the tools. ChatGPT is tested on the deployed server only, because
the README warns that its client document can come back as a bot-check page locally.

## Test

```bash
npm run typecheck      # wrangler types && tsc
npm test               # 202 tests in 20 files, in the Workers runtime
```

The tests run in workerd, with a fresh D1 that `test/setup.ts` migrates from `migrations/`. Test
people are made through the real flow by one helper (`test/helpers/oauth-flow.ts`): register an
app, sign up, authorize, choose a company, consent, and exchange the code with PKCE.

## What was copied, renamed and created (README prompt 1)

- **Copied** from `step-03-resources-and-prompts/`: `package.json`, `package-lock.json`,
  `tsconfig.json`, `vitest.config.ts`, `wrangler.jsonc`, `.dev.vars.example`, `src/` and `test/`.
- **Skipped**: step 03's `README.md` (step 04 has its own, which never changes), `NOTES.md`, its
  screenshots, `node_modules/`, `.wrangler/`, `dist/`, `.dev.vars` and `worker-configuration.d.ts`,
  which `wrangler types` regenerates.
- **Renamed**: `learn-mcp-step-03` to `learn-mcp-step-04` in `wrangler.jsonc`, `package.json` and
  the server name in `src/server.ts`, with `compatibility_date` set to `2026-12-04`.
- **Created**, each after the learner's yes: the KV namespace `learn-mcp-step-04-notes`, the D1
  database `learn-mcp-step-04-auth`, the production secret `BETTER_AUTH_SECRET`, and the Worker
  `learn-mcp-step-04`.
- **New packages**, pinned exactly: `better-auth`, `@better-auth/mcp`, `@better-auth/oauth-provider`
  and `@better-auth/cimd` 1.7.29, and Better Auth's CLI, `auth` 1.7.29, as a dev dependency. The
  Worker bundles one copy of Zod (4.6.7), so the README's `ZodLazy` fix wasn't needed.
- **By hand**: the learner approved each step that created something or went live (the KV
  namespace, the D1 database, the remote migration, the production secret and each deploy), and
  made the choices listed in the next section.
- Before any change, step 03's 109 tests passed under the new name.

## The sign-in plan and its choices (README prompt 2)

The plan started from the `build-mcp-server` skill's auth reference, then checked each claim in the
installed packages or on the official page (`specs/step-04-auth/research.md`, R1 to R20).

| Question | Choice | Why |
| --- | --- | --- |
| Where sign-in runs | Better Auth inside the same Worker as `/mcp`. `mcp()` is the OAuth server, and `/mcp` is its protected resource | One deploy, one URL, and no network call between the two |
| Where sign-in data lives | D1, passed straight to Better Auth. The schema comes from Better Auth's CLI and is applied with Wrangler | AGENTS.md keeps D1 for auth data, and Better Auth's database layer talks to D1 directly |
| What a token is | A JWT signed with EdDSA, bound to `<origin>/mcp`, and checked inside the Worker by `requireMcpAuth` | No database call to check a token, and a token for another server is refused |
| The scope | One scope, `notes`, required on every `/mcp` call | The challenge and the resource metadata tell apps what to ask for |
| The company | Chosen at connect. One company needs no question; two or more get the company page. The choice goes into every token as `org_id` | No tool takes a company (AGENTS.md), and the token keeps it after a refresh |
| The role | Read from D1 on every request, never from the token | A promotion, demotion or removal counts from the next call |
| The personal company | Made at sign-up in one D1 batch, with the person as admin, and repaired at the next connection if that failed | Every account always has a company |
| Organization paths | All off over HTTP, except set-active | No invitations without email verification, and no member management in this step |
| How apps register | Client ID metadata documents first, dynamic registration as the fallback | The 2026-07-28 spec prefers documents and deprecates dynamic registration |
| Fetching client documents | Our own fetcher: https only, no redirects (a 304 passes), 5 seconds, 64 KiB | The CIMD plugin needs a safe fetcher, and a Worker can't pin DNS itself |
| Passwords | PBKDF2-SHA256 in Web Crypto, 100,000 iterations | Better Auth's default, scrypt in JavaScript, would far exceed the free plan's 10 ms of CPU |
| The pages | Plain HTML forms with no scripts. The Worker checks `Origin`, then forwards to Better Auth | Better Auth accepts only JSON, and forwarding keeps its rate limits and checks |
| CORS | Only on discovery, token, register, jwks and `/mcp`, never with credentials | Browser apps need those, and nothing that uses the session cookie may be read by another site |
| Sign-in limits | On, counted in D1 per `cf-connecting-ip` | Better Auth can't tell it runs in production on Workers, and memory isn't shared between copies |
| The auth instance | Built for each request | No plugin state stays in the Worker's memory between requests |
| The list-changed hint | Dropped | It would reach listeners from other companies |

The learner's own choices:
- **Keep 100,000 PBKDF2 iterations** (2026-12-04). The live CPU measurement showed that building
  Better Auth, not the hash, costs most of the CPU. See "Deploy, secrets and connecting".
- **Fix the consent page's shared rate-limit bucket and redeploy** (2026-12-05), after the live
  checks found it.

Single sign-on (the optional README prompt 9) isn't built: it needs an outside identity-provider
account, and it isn't in the step's submission checklist. Its written part is under "Authorization
extensions".

## The sign-in database (README prompt 3)

```bash
npx wrangler d1 list                                    # count them first: the free plan allows 10
npx wrangler d1 create learn-mcp-step-04-auth
npx wrangler kv namespace create learn-mcp-step-04-notes
```

The binding in `wrangler.jsonc` is
`d1_databases: [{ binding: "DB", database_name: "learn-mcp-step-04-auth", database_id, migrations_dir: "migrations" }]`.
The database ID is an identifier, not a secret.

Once the plugins were set, the schema:

```bash
npx auth generate --config auth-schema.config.ts --adapter kysely --dialect sqlite --output migrations/0001_better_auth.sql
npx wrangler d1 migrations apply learn-mcp-step-04-auth --local
npx wrangler d1 migrations apply learn-mcp-step-04-auth --remote   # at deploy, after the learner's yes
```

- `auth-schema.config.ts` is for the CLI only. It builds the same `createAuth()` with placeholder
  values and an empty in-memory `node:sqlite` database, because the CLI compares its schema against
  a live database.
- `0001_better_auth.sql` has 16 tables, including people and sessions, companies and members, the
  OAuth apps, consents and tokens, the signing keys and the rate-limit counts.
- `0002_member_lookup_index.sql` adds a unique `(userId, organizationId)` index. It allows one
  membership, so one role, per person per company, and it speeds up the role lookup on every
  `/mcp` request.

## Each sign-in setting, and why (README prompt 4)

From `src/auth/auth.ts`, where each setting has a comment:

| Setting | Value | Why |
| --- | --- | --- |
| `baseURL` | `BETTER_AUTH_URL`, the Worker's origin | Better Auth lives under `/api/auth`, so the token issuer is `<origin>/api/auth` |
| `secret` | `BETTER_AUTH_SECRET` | Signs sessions and encrypts the token-signing keys. Without 32 characters or more, the Worker refuses sign-in |
| `database` | `env.DB` | Better Auth's database layer talks to the D1 binding directly |
| `telemetry` | off | Nothing about the users or the setup is reported anywhere |
| `emailAndPassword` | on, with `autoSignIn` and at least 8 characters | Creating an account signs the person in, so the connection carries on to consent |
| `password.hash` and `password.verify` | PBKDF2, from `src/auth/password.ts` | Fits the free plan far better than the default scrypt |
| `rateLimit` | on, stored in D1: sign-in 10 and sign-up 5 a minute | Better Auth would turn limits on only in production, which it can't detect on Workers |
| `advanced.ipAddress.ipAddressHeaders` | `cf-connecting-ip` | Cloudflare sets it and overwrites any value a client sends, so a limit can trust it |
| `disabledPaths` | the organization paths except set-active, the OAuth app-management API, and the JWT plugin's `/token` | Less public surface. Only the OAuth token endpoint issues tokens |
| `databaseHooks.user.create.after` | makes the personal company | Every new account is the admin of its own company |
| `jwt()` | EdDSA keys kept in D1, its own session-token header off | Signs the OAuth access tokens |
| `organization()` | `creatorRole: "admin"`, `allowUserToCreateOrganization: false` | Companies and roles, and no one makes a company over HTTP |
| `mcp()` | `resource` `<origin>/mcp`, the pages `/sign-in` and `/consent`, the scopes `openid profile email offline_access notes`, dynamic registration on | It is the OAuth server, and every token is bound to `/mcp` |
| `mcp().postLogin` | the page `/choose-company`, `shouldRedirect` and `consentReferenceId` | Picks the company after sign-in and before consent, and checks the choice instead of trusting it |
| `mcp().customAccessTokenClaims` | adds `org_id` | The company travels in every token, refreshed ones included |
| `cimd()` | our fetcher, with the profile `mcp-2026-07-28` | Client ID metadata documents, the preferred way to register |

Token lifetimes are the provider's defaults: access tokens 1 hour, refresh tokens 30 days, and
authorization codes 10 minutes.

### How Claude and ChatGPT registered

Read from `wrangler tail` and a read-only count on the live D1, on 2026-12-04:

| Client | Registration | Client type | Scopes asked | Refresh token |
| --- | --- | --- | --- | --- |
| claude.ai | Client ID metadata document, `https://claude.ai/oauth/mcp-oauth-client-metadata` | Public, PKCE | `notes offline_access` | Yes |
| ChatGPT | Client ID metadata document, `https://chatgpt.com/oauth/client.json` | Confidential, signs its token requests (`private_key_jwt`) | `openid email offline_access notes` | Yes |
| MCP Inspector 2.17.0 | Dynamic registration (`/oauth2/register`) | Public, PKCE | `notes offline_access` | Yes |

Both chat apps used a client ID metadata document, which the 2026-07-28 spec prefers. Only the
Inspector registered itself. Claude Desktop shares the claude.ai account's connector, so it made no
registration of its own.

## The unauthorized answer, and how the person, company and role reach the tools (README prompt 5)

A request to `/mcp` without a valid token gets 401, a JSON-RPC error, and the header that tells an
app where to sign in:

```text
HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer resource_metadata="https://learn-mcp-step-04.yaseen-fde.workers.dev/.well-known/oauth-protected-resource/mcp", scope="notes"
```

The app reads that protected-resource document, which names the authorization server
(`<origin>/api/auth`), then reads the server's metadata and starts the sign-in.

| Case | Answer |
| --- | --- |
| No token, or an expired, malformed or altered token, or one for another server or from another sign-in service | 401, as above |
| A valid token without the `notes` scope | 403 `insufficient_scope` |
| A valid token that names no company, or has IDs outside the safe pattern | 401 `invalid_token`: "This token names no company. Connect the server again." |
| A person who is no longer a member of the token's company | 403, JSON-RPC error -32001: "You are not a member of this company any more. Disconnect the Stockroom server and connect it again." |

How a request reaches a tool (`src/auth/mcp-guard.ts`):
1. `requireMcpAuth`, from `@better-auth/mcp`, checks the token against the server's own keys: the
   signature, the issuer, the audience `<origin>/mcp`, the expiry, the `azp` claim (the app) and the
   `notes` scope.
2. The guard takes the person from `sub` and the company from `org_id`. Both must match
   `^[A-Za-z0-9_-]{1,64}$`.
3. It reads the role with one indexed query on D1,
   `SELECT role FROM member WHERE userId = ? AND organizationId = ?`. No row, or a role other than
   `member` or `admin`, is refused.
4. It hands the identity `{ userId, orgId, role, clientId }` to the MCP handler as
   `authInfo.extra.identity`, and the server for that request is built from it.
5. The tools, the resource and the prompt read that identity, never an argument. No tool input,
   prompt argument or resource template has a company or user field, and `isolation.test.ts`
   checks that.

The company was chosen at consent and is carried in the token. To work in another company, a person
disconnects and connects again.

## The note keys, the admin tool and the tests (README prompt 6)

Every note is stored under one key:

```text
org:<orgId>:user:<userId>:note:<noteId>
```

- The company and the person come from the verified identity, never from the model. `list_notes`
  lists only the caller's prefix, `org:<orgId>:user:<userId>:note:`, so it can't reach anyone
  else's keys.
- Both IDs must match the safe pattern, which has no `:`. So no ID can end its part of the key
  early and step into another prefix. `src/tenant.ts` builds every key and refuses anything else.
- `get_note` and `delete_note` build the key from the caller's own prefix, so another person's note
  ID finds nothing. The answer is the same "not found" as for an ID that never existed, so it gives
  nothing away.
- A person in two companies has two separate sets of notes, one for each company they connect with.

**`list_company_members`** (`src/tools/list-company-members.ts`) is for admins only. It lists the
people in the caller's company (name, email, role and the date they joined), oldest first, 50 at a
time with a cursor. A member gets a clear error: "Only company admins can list members. Your role
in this company is member." The role is the one the guard read from D1 for this request.

The tests that prove it:
- `isolation.test.ts`: two companies and three people. Company A has an admin and a member, and
  company B's admin is also a member of company A. Every attempt to read, delete, list or open
  another person's note fails (0 successes). Every owner still gets their own notes, the person in
  both companies sees two separate sets, and every stored key (100%) starts with the owner's
  prefix.
- `roles.test.ts`: an admin gets exactly their own company's members, paged as 50 and 5 for 55. A
  member gets the forbidden error and no member data. A promoted member can list, and is refused
  again once demoted. A removed person gets 403 -32001 on every kind of request (3 of 3). A role
  this step doesn't know (`owner`) is refused.

## Deploy, secrets and connecting from each client (README prompt 7)

**Secrets.**
- `BETTER_AUTH_SECRET` is the only secret. In production it was set with `wrangler secret put`,
  using a new random value made on this machine and piped straight in, never shown:

  ```bash
  node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | npx wrangler secret put BETTER_AUTH_SECRET
  ```
- Locally it lives in `.dev.vars`, which git ignores. `.dev.vars.example` holds placeholders, and
  its `change-me` is too short on purpose, so a copied example fails closed.
- `BETTER_AUTH_URL` isn't secret. It is a plain var in `wrangler.jsonc` (the live origin), and
  `http://localhost:8787` in `.dev.vars`.
- If the secret is missing or shorter than 32 characters, `/mcp`, `/api/auth/*`, the pages and
  discovery answer 500 "Server is not configured.", and the log names the setting, never its value.

**Deploy**, each step after the learner's yes:

```bash
npx wrangler d1 migrations apply learn-mcp-step-04-auth --remote
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" | npx wrangler secret put BETTER_AUTH_SECRET
npm run deploy
```

- **2026-12-04, the first deploy.** Before it, `npm ci`, the typecheck and all 201 tests then in
  the suite passed. The dry run's upload was 3,762.60 KiB (663.23 KiB gzipped), far under the
  64 MiB limit. After it, the live `/mcp` answered 401, all five discovery addresses answered 200,
  and steps 01, 02 and 03 still listed their tools. For a few minutes some Cloudflare locations
  answered `error code: 1042` while the new workers.dev address spread.
- **The live session cookie** is `__Secure-better-auth.session_token; HttpOnly; Secure; SameSite=Lax`.
- **CPU**, measured on 2026-12-04 with a test account: sign-up 90 ms, sign-in 43 and 55 ms, and
  requests that hash no password 9 to 53 ms, all `ok`. Requests without a password cost about as
  much, so most of the CPU goes into building Better Auth for each request, and fewer iterations
  wouldn't bring sign-in under the free plan's 10 ms. The learner kept 100,000 iterations and
  watched for Error 1102 during the live checks. None came. If it ever does, the fix is the Workers
  Paid plan.
- **2026-12-05, a redeploy** with the consent-page fix, as version
  `cd6d47d5-6753-4a29-b4cf-858a3889fd30`.

**Connecting, a checklist.**

claude.ai:
1. Go to **+**, then **Plugins**, **Add** and **Add custom connector**. Paste the `/mcp` URL and
   name it `Stockroom step 04`.
2. Connect. The server's sign-in page opens: sign in, or create an account.
3. If you belong to more than one company, choose one. The consent page shows the app ("Claude"),
   where it comes from (`claude.ai`) and the company. Allow it.
4. Ask Claude to save a note, then to list your notes. A new note can take up to a minute to show
   in a list.
5. If another connector has tools with the same names (steps 02 and 03 do), name this one in the
   prompt: "Use Stockroom step 04 to list my notes."

Claude Desktop:
1. It shares the claude.ai account's connectors, so there is no new sign-in.
2. In Manual permission mode it asks before each tool. Choose **Allow once**.

ChatGPT:
1. Open **Plugins**, then **Add** and **Add custom MCP server**. Paste the URL and choose OAuth. Its
   advanced settings find every endpoint and pick the client document by default.
2. Sign in and allow, as above. Check that the consent page names your own company: a browser still
   signed in as someone else shows their company, so sign out first.
3. In a chat, pick the plugin with @, then list or save notes.

Test on the deployed server, not on `npm run dev` (the README's tip).

## Security review (README prompt 8)

Done on 2026-12-04, before the deploy, so its one fix shipped with the first deploy. It covered
`step-04-auth/src/`, `wrangler.jsonc`, and the parts of Better Auth 1.7.29 the server relies on,
read in the installed packages.

| Area | Result |
| --- | --- |
| Token validation | Sound. Two new tests |
| Return addresses | Sound |
| Secrets | Sound |
| CORS | Sound |
| Forms and cookies | Sound. The live cookie was checked after the deploy |
| The client-document fetcher | Sound, with one accepted risk |
| The pages | Sound |
| Limits and paths | **One fix**: an unused app-management API was on |
| Storage and logs | Sound. One new test |

One more finding came later, from the live checks, and is fixed too: see "One small issue, now
fixed" under "Live checks".

### The fix: an unused API let any signed-in person make and change OAuth apps

- **What was found**: the OAuth provider has six HTTP paths for signed-in people:
  - `/oauth2/create-client`, `/oauth2/get-client`, `/oauth2/get-clients` and
    `/oauth2/update-client`, which make, read and change apps
  - `/oauth2/client/rotate-secret`, which rotates an app's secret
  - `/oauth2/delete-client`, which deletes an app

  Before the fix, curl against the local Worker got 401 or 400 from each of them. That means the
  path was live and asked for a session or a body; a turned-off path answers 404.
- **The risk**: low. Anyone can already register an app with no account, through dynamic
  registration. But this API allowed more:
  - apps with secrets
  - changing an app after it was registered, its return addresses included
  - choosing a key address (`jwks_uri`) and a logout address (`backchannel_logout_uri`), which the
    server fetches later

  This step uses none of it.
- **The fix**: the six paths are turned off with `disabledPaths` (`CLIENT_MANAGEMENT_PATHS_OFF` in
  `src/auth/auth.ts`). After the fix, curl sent a GET and a POST to each of the 45 turned-off and
  server-only paths, and every answer was 404. `/api/auth/jwks` and discovery still answered 200.
- **The tests** are in `test/security.test.ts`:
  - the six paths answer 404
  - every turned-off path, and the provider's server-only admin paths, answer 404
  - a turned-off path stays 404 when it is spelled differently (with a trailing slash, a doubled
    slash, capital letters or an encoded slash)

### What was checked and needed no fix

1. **Token validation.**
   - `requireMcpAuth` (from `@better-auth/mcp`) checks each token with jose's `jwtVerify`
     against the server's own keys. It checks:
     - the signature
     - the issuer, `<origin>/api/auth`
     - the audience, `<origin>/mcp`
     - the expiry
     - that `azp` (the app the token was issued to) is present
     - the `notes` scope; a token without it gets 403 `insufficient_scope`
   - Our guard, `src/auth/mcp-guard.ts`, then needs `sub` and `org_id` to match the safe-ID
     pattern, and the person to be a member of that company now. The membership is read from D1 on
     every request.
   - **The algorithm**: the keys are EdDSA, and jose only uses a key of the type the token's
     header names. So an unsigned token (`alg: none`) is refused, and so is an HS256 token signed
     with the server's public key as the secret. A new test covers both.
   - Other kinds of token can't stand in for an access token. OpenID ID tokens are addressed to the
     app: their audience is its client ID. The JWT plugin's own `/token` path is turned off.
   - **Evidence**:
     - `auth-unauthorized.test.ts`: an expired token, a malformed one, an altered one, one for
       another server, one from another sign-in service, no company, IDs outside the pattern, and
       no `notes` scope
     - `security.test.ts`: an unsigned token, HS256 with the public key, and no `azp`
2. **Return addresses.**
   - The provider matches the requested address exactly against the registered ones. Only a
     native app's loopback address may change its port, as RFC 8252 allows.
   - An address with a fragment or a user name is refused.
   - Registration requires https for web apps, except on loopback hosts.
   - The CIMD plugin checks the return addresses in a client ID metadata document before it accepts
     the document.
   - **Evidence**: `auth-flow.test.ts`, "never redirects to a return address that wasn't registered
     (0 of 3)".
3. **Secrets.**
   - A scan of the whole repo found neither the local `BETTER_AUTH_SECRET` nor the Cloudflare
     account ID in any file. It found no JWT-like string outside `node_modules`.
   - `.dev.vars` is git-ignored, and no env file is tracked.
   - The guard on secrets: if the secret is missing or shorter than 32 characters, the Worker
     refuses sign-in with 500 "Server is not configured.". It logs which setting is wrong, never
     the value.
   - Production gets the secret through `wrangler secret put`.
4. **CORS.**
   - `Access-Control-Allow-Origin: *` appears only on:
     - the discovery documents
     - `/api/auth/oauth2/token`, `/api/auth/oauth2/register` and `/api/auth/jwks`
     - `/mcp`
   - It never comes with credentials: the server removes that header.
   - Tokens travel in the `Authorization` header, never in cookies.
   - The sign-in pages and the session paths send no CORS headers.
   - **Evidence**: `auth-unauthorized.test.ts`, "gives the session-cookie routes no CORS", and the
     preflight test.
5. **Forms and cookies.**
   - A form POST to any page must carry this server's own `Origin`, or it gets 403. This is tested
     in `auth-flow.test.ts` and `choose-company.test.ts`.
   - Better Auth checks the Origin on its own paths too.
   - Cookies are `HttpOnly` and `SameSite=Lax`. With an https origin, Better Auth also makes them
     `Secure` and adds the `__Secure-` prefix, as the live cookie shows. Locally, over http, they
     aren't `Secure`, as expected.
6. **The client-document fetcher** (`src/auth/client-document-fetch.ts`).
   - It refuses 301, 302, 303, 307 and 308. It passes 304 through, so the plugin can revalidate a
     cached document.
   - It fetches only https URLs that name a domain. It refuses a user name or password, an IP
     address, localhost and a single-label name.
   - It gives up after 5 seconds, and refuses a body over 64 KiB.
   - `client-document-fetch.test.ts` has one test for each case.
   - Before our fetcher runs, the CIMD plugin refuses a client ID URL whose host isn't publicly
     routable (`isPublicRoutableHost`). The provider runs the same check on the two other addresses
     it fetches, `jwks_uri` and `backchannel_logout_uri`.
   - **Accepted risk**: a public name that resolves to a special-use address.
     - Neither check looks up DNS, and a Worker can't pin the address it connects to.
     - Cloudflare's docs say a Worker's `fetch` can't target IP addresses directly. They also say a
       Worker reaches a private network only through a Workers VPC binding with a connector:
       Cloudflare Tunnel, Cloudflare Mesh or Cloudflare WAN.
     - This Worker has no such binding, so such a fetch has no private network of ours to reach.
7. **The pages.**
   - Every value placed in a page goes through `escapeHtml`, which escapes `&`, `<`, `>`, `"` and
     `'`.
   - The CSP is `default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri
     'none'`. No script can run, and no other site can frame the pages.
   - The pages also send `X-Frame-Options: DENY`, `Referrer-Policy: same-origin` and
     `Cache-Control: no-store`.
   - There is no `form-action`, on purpose (research R12). Chrome applies it to the redirect after a
     form post, and our forms end by sending the browser back to the app's own address.
   - Better Auth's own error page escapes the description, and allows only safe characters in the
     error code.
8. **Limits.** They count per address (`cf-connecting-ip`), in D1:

   | Path | Most requests a minute | Set by |
   | --- | --- | --- |
   | sign-in | 10 | this server |
   | sign-up | 5 | this server |
   | token | 20 | the provider's built-in limit |
   | authorize | 30 | the provider's built-in limit |
   | register | 5 | the provider's built-in limit |
   | revoke | 30 | the provider's built-in limit |

   **Evidence**: `auth-flow.test.ts`, "refuses the eleventh sign-in attempt in a minute from one
   address with 429".
9. **Storage and logs.**
   - Passwords are hashed with PBKDF2-SHA256 at 100,000 iterations, the cap built into the Workers
     runtime. Each has a 16-byte salt, and the check compares in constant time
     (`password.test.ts`).
   - The provider stores tokens and authorization codes hashed (`storeTokens: "hashed"` is its
     default).
   - Every SQL statement binds its values. The one template string inserts a fixed column list,
     never input.
   - Our log lines print fixed text or an error's kind.
   - Better Auth logs a failed sign-in as "User not found" or "Invalid password", without the
     email address.
   - New test: a whole connection, a refresh, a tool call, a broken token and a wrong password
     leave no password, email address or token in any log line.

### Accepted risks

- **The DNS gap** described in check 6.
- **Open dynamic registration**: anyone can add an app, up to 5 a minute per address. It is the
  fallback for apps without a client ID metadata document (research R8). Unused apps could be
  cleared out later.
- **Shared app servers**: when an app's own servers make the token requests, everyone who connects
  through that app shares its addresses. The per-address limits (20 token requests a minute) could
  then slow a busy launch. That is fine at this step's scale, and the live checks saw no 429.
- **Two more limits**, listed under "Known limits": email addresses aren't verified, and PBKDF2 runs
  below OWASP's 600,000 iterations.

## Authorization extensions (README prompt 9, the write-up)

### What the extensions add

The core MCP sign-in is the flow this step built: a person signs in and approves the app in a
browser. The official authorization extensions (the `ext-auth` repository) cover two cases that
flow doesn't fit:

- **OAuth Client Credentials**, for machines with no person behind them, such as a background
  service or a CI pipeline. The machine signs in with its own credentials and gets a token for
  itself.
- **Enterprise-Managed Authorization**, for companies.
  - The company's identity provider (such as Okta) decides which employees may use which MCP
    servers.
  - Staff don't approve each server one by one, and IT grants or removes access in one place.

Both are opt-in. A client declares support in each request's capabilities, and neither extension is
ever on by default.

### How Enterprise-Managed Authorization differs from single sign-on

- **Single sign-on (SSO)**: the company's identity provider only replaces our password form.
  - The person still goes through our pages in a browser. They sign in at the company's provider,
    then see our company choice and consent page, and approve the app.
  - Our server decides what they may do.
- **Enterprise-Managed Authorization**: the identity provider also decides access.
  1. The AI app is already signed in with the company account. It asks the identity provider for a
     pass for our server, called an ID-JAG (Identity Assertion JWT Authorization Grant).
  2. The identity provider checks the company's policy first. If the employee isn't allowed, it
     refuses.
  3. The app swaps the pass for our access token at our token endpoint. There is no visit to our
     sign-in pages and no consent click.

  Removing an employee in the identity provider stops new passes everywhere at once.
- So SSO answers "who is this person?". Enterprise-Managed Authorization also answers "may this
  person's AI app use this server?", and the company's IT team decides.

### What this server would need to accept an ID-JAG

1. **A new grant at our token endpoint**, `urn:ietf:params:oauth:grant-type:jwt-bearer`, with the
   ID-JAG as the assertion. The app gets the ID-JAG from the identity provider through a token
   exchange. That request asks for `urn:ietf:params:oauth:token-type:id-jag`, names our issuer as
   the audience, and names `<origin>/mcp` as the resource.
2. **Checks on the ID-JAG**, before trusting anything in it:
   - its signature, against the identity provider's published keys (JWKS)
   - its issuer, which must be an identity provider that a company has registered with us
   - its audience, which must be our issuer, `<origin>/api/auth`
   - its expiry
   - its client ID, which must name the app presenting it

   Also worth doing: refuse a pass whose ID (`jti`) was already used.
3. **Mapping the person.**
   - The subject (`sub`), with the issuer, is the stable link to one of our people.
   - A person may have had an account before the company set this up. Match them by the `email`
     claim once, then store the link.
   - This server doesn't verify email addresses, so an email match should count only for addresses
     in the company's own domains.
4. **Mapping the company.** The identity provider belongs to one company, so the token's `org_id`
   is that company. The person must be a member, or the company's policy could add them.
5. **Issuing our own access token, as today**: audience `<origin>/mcp`, the `org_id`, the `notes`
   scope and a short expiry. Nothing changes at `/mcp`: the guard still reads the membership and
   role from D1 on every call.
6. **Advertising the extension** in our authorization metadata, so clients know the server takes
   part.

### Does Better Auth support it yet?

No, so nothing is built in this step.

- `@better-auth/oauth-provider` 1.7.29, the version this step uses, has grants that include the
  authorization code, refresh token and client credentials grants. A search of the installed
  package found no `jwt-bearer` grant and no mention of ID-JAG.
- The 1.8 beta adds:
  - provider extensions, which let a companion plugin add its own grant
  - a token-exchange plugin

  Its reference page doesn't mention ID-JAG or the jwt-bearer grant. A later version might make an
  ID-JAG grant possible to add, but none exists today.
- The MCP docs list products that accept ID-JAGs, such as Okta and Auth0, and server libraries such
  as Cloudflare's `workers-oauth-provider`, where it is experimental. Changing the auth library is
  outside this bootcamp's stack. The stack uses Better Auth for its open-source SSO plugin.

### Sources

- [MCP: Authorization extensions](https://modelcontextprotocol.io/extensions/auth/overview)
- [MCP: Enterprise-Managed Authorization](https://modelcontextprotocol.io/extensions/auth/enterprise-managed-authorization)
- [Better Auth 1.8 beta: OAuth provider reference](https://better-auth.com/docs/beta/plugins/oauth-provider/reference)
- [Cloudflare Workers: known issues (fetch to IP addresses)](https://developers.cloudflare.com/workers/platform/known-issues/)
- [Cloudflare Workers VPC](https://developers.cloudflare.com/workers-vpc/)

## Live checks

Run on 2026-12-04 against the live `/mcp` URL, with made-up test accounts (`rep.a@stockroom.test`
and `rep.b@stockroom.test`). `wrangler tail` showed each call arrive.

| Check | Result |
| --- | --- |
| claude.ai, as Rep A | Connected, saved the Karachi Foods note and listed it (`claude.png`) |
| Isolation, as Rep B in the MCP Inspector | No notes, and Rep A's note ID is "not found" (`inspector-isolation.png`) |
| Roles, as Rep A in claude.ai | "Who is in my company?" called `list_company_members`: Rep A is the only member, as admin |
| ChatGPT, as Rep A | Saw the Claude note and saved one, and Claude then saw it (`chatgpt.png`) |
| Claude Desktop, as Rep A | Listed both notes, after **Allow once** in Manual mode |

claude.ai uses resources and prompts: it asked for `resources/list`, and its menu shows the
"Summarize this week's notes" prompt. ChatGPT asked only for `server/discover`, `tools/list` and
`tools/call`, so it still shows neither.

### What the checks showed

- **A save takes a moment to show in lists.** In claude.ai, `list_notes` 1 and 5 seconds after the
  save came back empty, and the note appeared a minute later. Workers KV is eventually consistent
  (up to about 60 seconds), as the plan expected. The screenshot keeps the whole exchange.
- **CPU stayed over the free plan's 10 ms, but nothing failed.** The 46 requests during the
  claude.ai, Inspector and ChatGPT checks used 1 to 118 ms of CPU (median 38 ms), and the 5 in the
  Claude Desktop check 53 to 146 ms. All were `ok`, with no Error 1102. The decision stands: keep
  100,000 PBKDF2 iterations and watch for 1102.
- **No 429 answers.** The rate limits slowed no client.
- **One small issue, now fixed.** The consent page looked up the app's name through Better Auth
  without passing on the visitor's address (`cf-connecting-ip`). So Better Auth warned in the log
  and used one shared rate-limit bucket for that lookup. If that bucket had run out, the page would
  have shown the app's web address instead of its name. Fixed on 2026-12-05: the lookup now passes
  on the address (one header in `page-routes.ts`), and a new test proves the count lands on the
  visitor's own address. After the redeploy, Rep A signed in through the live pages up to the
  consent page, which named the app "Claude", and signed out without allowing. A read-only count
  on D1 then found one row keyed by the visitor's address and no shared one.
- **The local network got in the way.** This computer's DNS gave `*.workers.dev` addresses that
  timed out, while Cloudflare's resolver (1.1.1.1) gave working ones. For the checks, the test
  browser used Cloudflare's secure DNS, and the command-line tools used a small preload that looks
  names up through 1.1.1.1. The server itself was never down: claude.ai and ChatGPT reached it from
  their own servers the whole time.
- **A mix-up the consent page caught.** The test browser was still signed in as Rep B when ChatGPT
  asked to connect, so the consent page named Rep B's company. It wasn't allowed. The browser
  signed out, the request started again, and Rep A signed in. Showing the company on the consent
  page is what made the mistake visible.

## Screenshots

All are cropped, with no real name or email. The accounts are made-up test accounts.

| File | What it shows |
| --- | --- |
| [claude.png](claude.png) | claude.ai using Stockroom step 04 as Rep A: the Karachi Foods note saved, the first two lists still empty, and the list a minute later that shows it |
| [chatgpt.png](chatgpt.png) | ChatGPT with the Stockroom step 04 plugin, as Rep A: the list shows the note saved in Claude, then a Lahore Traders note is saved |
| [inspector-isolation.png](inspector-isolation.png) | The MCP Inspector signed in as Rep B: `get_note` with Rep A's note ID answers "No note has the ID …" |

## End-of-step review

Graded with the Panaversity AI Method on 2026-12-05. A failed test or checklist item would outweigh
any grade.

| Area | Grade | Evidence |
| --- | --- | --- |
| Correctness | 9.5 / 10 | The typecheck is clean, and all 202 tests pass. The first full run on 2026-12-05 timed out in `isolation.test.ts`'s setup hook, so the hook limit was raised, and the next full run passed. The live checks in claude.ai, Claude Desktop, ChatGPT and the Inspector matched every expected result, and the consent-page fix was checked live. A member being refused wasn't shown live: `roles.test.ts` proves it, and a live demo would need a one-off SQL change. |
| Security and tenant isolation | 9.5 / 10 for this step | The security review turned off one unused API, with tests. The live checks found one shared rate-limit bucket, fixed with a test and a redeploy. The token checks, the Origin check, the page headers and the fetcher all have tests. `isolation.test.ts` finds 0 successes across people, and every key carries the owner's prefix. No tool takes a company or a person. A scan of 86 files on 2026-12-05 found no secret, account ID, token or private email. Still open, under "Known limits": PBKDF2 below OWASP's figure, unverified email addresses, open dynamic registration and the DNS gap. |
| Clarity | 9.5 / 10 | Each Better Auth setting has a comment saying why. The guard lists its three checks at the top of `mcp-guard.ts`. Every refusal tells the person what to do next. This file answers each README prompt, with evidence and dates. |

Fixed during the review: `vitest.config.ts` now gives setup hooks 30 seconds, because they sign
people in through the whole OAuth flow, and Vitest's default is 10 seconds.

The README's submission checklist:
- **Checked:** the code is only in this folder; no secrets (`.dev.vars.example` only, and the scan
  is clean); deployed, with a working `/mcp`; works in claude.ai and Claude Desktop; works in
  ChatGPT; `claude.png` and `chatgpt.png` show Rep A's own notes in each client through the
  signed-in connector, cropped; the live URL on the first line.
- **Waiting for the learner:** the defence video and its link. The Reflection is done: the learner
  chose each of the three lines on 2026-12-05, and Claude wrote them out.
- **At hand-off:** the fork sync, the commit, the `step-04-done` tag and the push.
- **Later:** the submission form, filled in once, after the last step and before 13 Dec.

### Second AI review

Done on 2026-12-05 by Codex CLI 0.162.1 (OpenAI), with its default model at high reasoning effort,
in read-only mode and without Claude's grades. Its Windows sandbox refused every command, so it
got the folder's files in its prompt instead: the same files as the review zip, without `.dev.vars`,
`node_modules/`, `.wrangler/`, the lockfile and the generated types.

| Area | Codex's grade |
| --- | --- |
| Correctness | 9 / 10 |
| Security and tenant isolation | 8 / 10 |
| Clarity | 9 / 10 |

- **Its one finding (low):** the client-document fetcher checks the URL's host name, but not the
  address the name resolves to, so a public name that points at a special-use address passes. Its
  fix: an egress service that resolves, checks and pins the address.
- **Weighed:** this is the accepted risk already recorded as security check 6, and the reason for
  Codex's 8. Its fix needs a service outside this bootcamp's stack, and a Worker can't pin an
  address itself. A DNS lookup before the fetch wouldn't close the gap either, because the fetch
  resolves the name again. So it stays an accepted risk. The fetcher's header comment now says when
  it must be revisited: if this Worker ever gets a Workers VPC binding, the one way a Worker reaches
  a private network.
- **Sound, in its review:** the guard's checks on every request, the single key builder that
  refuses `:`, the company choice and consent flow, the admin tool's role check, and the fetcher's
  rules for redirects, size and time.
- **It couldn't check** the tests, the deployed server or the packages, because it ran nothing.
  Claude's test runs and the live checks above cover those.

After the review, on the final code, the typecheck was clean and all 202 tests passed again.

## Known limits

- **Email addresses aren't verified.** Anyone can sign up with any address. That is one reason
  invitations are off, and why an email match for a future ID-JAG should trust only a company's own
  domains.
- **Passwords use 100,000 PBKDF2 iterations**, the cap built into the Workers runtime, below
  OWASP's 600,000 for PBKDF2-SHA256. The rate limits and the test-only accounts make it acceptable
  for this step.
- **No invitations.** The organization plugin's invitation and member paths are off, so each person
  is only in their personal company unless someone adds them in the database. The tests do that
  with SQL.
- **Each client registers its own way.** claude.ai and ChatGPT use client ID metadata documents.
  The MCP Inspector uses dynamic registration, which stays open to anyone (5 a minute per address)
  as the spec's deprecated fallback.
- **Refresh tokens.** Each refresh returns a new refresh token and retires the old one, so an old
  one fails if used again. A refresh token lasts 30 days. An access token can't be cancelled before
  its hour ends, but the guard reads the membership on every call, so a removed person is refused
  at once.
- **KV takes up to about 60 seconds to spread.** A new note can be missing from lists for a minute,
  as claude.ai showed.
- **The list-changed hint is dropped.** It would reach every listener, other companies' clients
  included, so clients see a change the next time they list.
- **CPU above the free plan's 10 ms.** Every auth and MCP request uses more (median 38 ms in the
  live checks), and all still end `ok`. Cloudflare allows going over "infrequently". Heavy use
  would need the Workers Paid plan.

## Project defence

Recorded by the learner (up to five minutes: it works, one tool end to end, one tenant-isolation
decision, one change made). The link will go here.

## Reflection

- What I learned: The company comes from the token, never from the model. The person picks their
  company on the consent page when they connect, the token carries it as `org_id`, and every note
  key starts with it. So in the live check, Rep B saw no notes and got "not found" for Rep A's
  note, and `isolation.test.ts` proves the same on every run.
- What was hard and how I got past it: This computer's DNS gave `*.workers.dev` addresses that
  timed out, so the live server looked down when it wasn't. Cloudflare's resolver (1.1.1.1) gave
  working addresses, so I set the test browser to Cloudflare's secure DNS, and gave the
  command-line tools a small preload that looks names up through 1.1.1.1. claude.ai and ChatGPT
  reached the server from their own servers the whole time.
- What I will learn next on my own: Single sign-on with Better Auth's SSO plugin (OIDC and SAML),
  so that a client company's people can sign in with the company's own accounts, such as Google
  Workspace or Microsoft, instead of a password made just for this server.
