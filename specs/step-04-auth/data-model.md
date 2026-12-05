# Data Model: Step 04 Auth

Two stores, each with one job:
- **D1** `learn-mcp-step-04-auth` (binding `DB`): auth data only, as AGENTS.md says. Its schema
  comes from Better Auth's CLI (research R3).
- **Workers KV** `learn-mcp-step-04-notes` (binding `NOTES`): the notes, now under per-person keys.

Nothing is kept in the Worker's memory between requests.

## D1: the sign-in tables

The exact columns come from `npx auth generate` for the chosen plugins and are committed as
`migrations/0001_better_auth.sql`. These are the tables the step relies on. The generated file is
the authority; the tests fail if a name used here is wrong.

| Table | Comes from | What this step uses |
| --- | --- | --- |
| `user` | core | `id`, `name`, `email` (unique), `createdAt`. A person. |
| `account` | core | the person's email-and-password account: `providerId = "credential"`, and `password` in our PBKDF2 format (research R10) |
| `session` | core, plus the organization plugin | the browser session on the sign-in pages, and `activeOrganizationId`, the company chosen at connect |
| `verification` | core | unused in this step (no email verification), but created |
| `organization` | organization plugin | `id`, `name`, `slug` (unique), `createdAt`. A company (tenant). |
| `member` | organization plugin | `id`, `organizationId`, `userId`, `role`, `createdAt`. A membership. |
| `invitation` | organization plugin | unused: its HTTP paths are turned off (research R7) |
| `jwks` | `jwt()` | the Ed25519 signing keys. The private key is encrypted with `BETTER_AUTH_SECRET`. |
| `oauthClient` | `mcp()` (OAuth provider) | registered apps: a client-document URL or an assigned ID, the name, the return addresses |
| `oauthConsent` | `mcp()` | one person's consent for one app, per reference (the company) |
| `oauthRefreshToken`, `oauthAccessToken` | `mcp()` | stored hashed (`storeTokens: "hashed"` is the default). The names are confirmed by the generated file. |
| `rateLimit` | core, `storage: "database"` | sign-in attempt counts, shared by every copy of the Worker (research R14) |

### Rules this step adds on top of the library

- **Role**: `member.role` is `member` or `admin`. Any other value is refused when it is read (fail
  closed), so a stray `owner` row grants nothing.
- **Personal company**: created once per person, at sign-up, in one D1 batch:
  - an `organization` row: `id = crypto.randomUUID()`, `name = "<name>'s company"`,
    `slug = personal-<userId>`
  - a `member` row: that person, role `admin`

  The post-login step creates it only if no organization with that slug exists (repair), never
  when the person was later removed from it (research R7).
- **Membership lookup** on every `/mcp` request:
  `SELECT role FROM member WHERE userId = ?1 AND organizationId = ?2 LIMIT 1`. The plan adds an
  index on `(userId, organizationId)` if the generated schema lacks one.
- **Member list** for `list_company_members`: `member` joined to `user` for one `organizationId`,
  oldest first by `(member.createdAt, member.id)`, at most 50 rows per page.

## The identity a request carries

Built by the `/mcp` wrapper from the verified token and the membership row, and passed to the MCP
server as `authInfo.extra.identity`:

| Field | From | Notes |
| --- | --- | --- |
| `userId` | token `sub` | must match `^[A-Za-z0-9_-]{1,64}$`, so it can't break a key |
| `orgId` | token `org_id` | the same pattern. A token without it is refused as invalid. |
| `role` | `member.role`, read on this request | `member` or `admin` |
| `clientId` | token `azp` | the connected app, for logs |

## The access token

A JWT signed with EdDSA by the `jwt()` plugin:
- `iss`: `${BETTER_AUTH_URL}/api/auth`
- `aud`: `${BETTER_AUTH_URL}/mcp`
- `sub`: the person
- `azp`: the client
- `scope`: includes `notes`
- `exp`
- `org_id`: from `customAccessTokenClaims` and the consent's reference ID

Lifetimes are the provider's defaults: access 1 hour, refresh 30 days, code 10 minutes (research
R5, spec Assumptions).

## KV: notes per person

| Key | Value | Metadata |
| --- | --- | --- |
| `org:<orgId>:user:<userId>:note:<noteId>` | the note as JSON, unchanged from step 03 | unchanged from step 03 |

- `<noteId>` keeps step 03's form, `note_` plus 16 characters that sort newest first, so a prefix
  list stays newest first.
- Listing reads only the prefix `org:<orgId>:user:<userId>:note:`.
- Getting or deleting builds the key from the caller's identity and the ID, so another person's ID
  finds nothing and gets the same not-found message.
- One helper builds every key from the identity (`src/tenant.ts`), and refuses an ID outside the
  pattern above.

## State changes

```text
membership:   (none) --sign-up--> admin of personal company
              member <--promote / demote (SQL in this step)--> admin
              member or admin --remove (SQL in this step)--> (none)
Each change takes effect on the person's next /mcp request (R6).

connection:   no token --401 + discovery--> sign in --> [choose company] --> consent
              --allow--> token (org_id fixed) --refresh--> token (same org_id)
              --deny--> nothing granted
```
