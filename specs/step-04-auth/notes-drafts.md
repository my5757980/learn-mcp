# Drafts for step 04's NOTES.md

Claude drafted these sections from the security review (T046) and the authorization extensions
docs (T048). Read them, change anything that doesn't sound like you, and T060 moves them into
`step-04-auth/NOTES.md`.

## Security review (README prompt 8)

Done on 2026-12-04, before the deploy, so its one fix ships with the first deploy. It covered
`step-04-auth/src/`, `wrangler.jsonc`, and the parts of Better Auth 1.7.29 the server relies on,
read in the installed packages.

| Area | Result |
| --- | --- |
| Token validation | Sound. Two new tests |
| Return addresses | Sound |
| Secrets | Sound |
| CORS | Sound |
| Forms and cookies | Sound. The live cookies are checked after the deploy |
| The client-document fetcher | Sound, with one accepted risk |
| The pages | Sound |
| Limits and paths | **One fix**: an unused app-management API was on |
| Storage and logs | Sound. One new test |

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
     `Secure` and adds the `__Secure-` prefix. Locally, over http, they aren't `Secure`, as
     expected. The deploy phase checks the live cookies.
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
   - Our three log lines print fixed text or an error's kind.
   - Better Auth logs a failed sign-in as "User not found" or "Invalid password", without the
     email address.
   - New test: a whole connection, a refresh, a tool call, a broken token and a wrong password
     leave no password, email address or token in any log line.

### Accepted risks and known limits

- **The DNS gap** described in check 6.
- **Open dynamic registration**: anyone can add an app, up to 5 a minute per address. It is the
  fallback for apps without a client ID metadata document (research R8). Unused apps could be
  cleared out later.
- **Shared app servers**: when an app's own servers make the token requests, everyone who connects
  through that app shares its addresses. The per-address limits (20 token requests a minute) could
  then slow a busy launch. That is fine at this step's scale. If the live checks show 429 answers,
  raise the limits.
- **Two limits already listed**: email addresses aren't verified, and PBKDF2 runs below OWASP's
  600,000 iterations.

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

## Live checks (T054 to T059)

Run on 2026-12-04 against `https://learn-mcp-step-04.yaseen-fde.workers.dev/mcp`, with made-up
test accounts (`rep.a@stockroom.test` and `rep.b@stockroom.test`). `wrangler tail` showed each call
arrive.

| Check | Result |
| --- | --- |
| claude.ai, as Rep A | Connected, saved the Karachi Foods note and listed it (`claude.png`) |
| Isolation, as Rep B in the MCP Inspector | No notes, and A's note ID is "not found" (`inspector-isolation.png`) |
| Roles, as Rep A in claude.ai | `list_company_members` shows Rep A as admin |
| ChatGPT, as Rep A | Saw the Claude note and saved one, and Claude saw it (`chatgpt.png`) |
| Claude Desktop, as Rep A | Listed both notes, after "Allow once" in Manual mode |

### How each client signed in

| Client | Registration | Client type | Scopes asked | Refresh token |
| --- | --- | --- | --- | --- |
| claude.ai | Client ID metadata document, `https://claude.ai/oauth/mcp-oauth-client-metadata` | Public, PKCE | `notes offline_access` | Yes |
| ChatGPT | Client ID metadata document, `https://chatgpt.com/oauth/client.json` | Confidential, signs its token requests (`private_key_jwt`) | `openid email offline_access notes` | Yes |
| MCP Inspector 2.17.0 | Dynamic registration (`/oauth2/register`) | Public, PKCE | `notes offline_access` | Yes |

Both chat apps used a client ID metadata document, which the 2026-07-28 spec prefers. Only the
Inspector registered itself. claude.ai uses resources and prompts: it asked for `resources/list`,
and its menu shows the "Summarize this week's notes" prompt. ChatGPT asked only for
`server/discover`, `tools/list` and `tools/call`, so it still shows neither.

### What the checks showed

- **A save takes a moment to show in lists.** In claude.ai, `list_notes` 1 and 5 seconds after the
  save came back empty, and the note appeared a minute later. Workers KV is eventually consistent
  (up to about 60 seconds), as the plan expected. The screenshot keeps Claude's first reply.
- **CPU stayed over the free plan's 10 ms, but nothing failed.** The 46 requests during the claude.ai,
  Inspector and ChatGPT checks used 1 to 118 ms of CPU (median 38 ms), and the 5 in the Claude Desktop
  check 53 to 146 ms. All were `ok`, with no Error 1102. The decision stands: keep 100,000 PBKDF2
  iterations and watch for 1102.
- **No 429 answers.** The rate limits slowed no client.
- **One small issue, now fixed.** The consent page looked up the app's name through Better Auth
  without passing on the visitor's address (`cf-connecting-ip`). So Better Auth warned in the log
  and used one shared rate-limit bucket for that lookup. If that bucket had run out, the page would
  have shown the app's web address instead of its name. Fixed on 2026-12-05: the lookup now passes
  on the address (one header in `page-routes.ts`), a new test proves the count lands on the
  visitor's own address, and after the redeploy a live sign-in up to the consent page left one
  row keyed by the visitor's address and no shared one.
- **The local network got in the way.** This computer's DNS gave `*.workers.dev` addresses that
  timed out, while Cloudflare's resolver (1.1.1.1) gave working ones. For the checks, the test
  browser used Cloudflare's secure DNS, and the command-line tools used a small preload that looks
  names up through 1.1.1.1. The server itself was never down: claude.ai and ChatGPT reached it from
  their own servers the whole time.
- **A mix-up the consent page caught.** The test browser was still signed in as Rep B when ChatGPT
  asked to connect, so the consent page named Rep B's company. It wasn't allowed. The browser
  signed out, the request started again, and Rep A signed in. Showing the company on the consent
  page is what made the mistake visible.
