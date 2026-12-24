# Step 18: Deploying and Testing on claude.ai, Claude Desktop and ChatGPT

**Live MCP server (production):** https://learn-mcp-step-18.yaseen-fde3.workers.dev/mcp

Staging: https://learn-mcp-step-18-staging.yaseen-fde3.workers.dev/mcp

**Project defence video:** link to be added after I record it.

## What was built

Step 18 is a copy of step 17, moved from Wrangler to the Cloudflare CLI (`cf`) and Cloudflare's Vite
plugin, then given three environments, a release pipeline and the checklists to run it:

- **Modes** in [cloudflare.config.ts](./cloudflare.config.ts), one complete configuration each, from
  the table in [environments.ts](./environments.ts): `development` and `test` on this computer,
  `staging` and `production` on Cloudflare. An unknown mode stops the build instead of falling back
  to production.
- **Nothing shared** between environments or with step 17: each has its own Worker, D1 sign-in
  database, KV cache, two Hyperdrive configurations (query caching off), four queues, Workflow,
  call-limit namespace, Neon branch and secrets. `test/build/environments.test.ts` fails if any name
  or ID repeats.
- **Secrets** never in a file in the repo: `npm run secrets:<mode>` generates
  `BETTER_AUTH_SECRET` and `CONFIRM_STATE_KEY` for one environment and uploads them with its first
  deploy, without printing them; `npm run db:connector:<mode>` gives the connector role a new password
  and puts it only into that environment's Hyperdrive configurations.
- **CI/CD** in [.github/workflows/step-18-release.yml](../.github/workflows/step-18-release.yml):
  tests on every push, one `cf build` per mode, the staging build deployed with
  `cf deploy --prebuilt` on `main`, the live cross-tenant checks and the eval gate against staging,
  then production only after a person approves.
- **Live checks** that sign in made-up people through the real OAuth flow:
  [scripts/isolation-live.ts](./scripts/isolation-live.ts) (two companies, what each sees, changes and
  confirms) and the eval gate in [scripts/evals.ts](./scripts/evals.ts) (`--gate`, against
  [evals/tool-choice-baseline.json](./evals/tool-choice-baseline.json), 28 of 30).
- **Releases:** the version in `serverInfo` ([src/version.ts](./src/version.ts), tested against
  `package.json` and [CHANGELOG.md](./CHANGELOG.md)), each Worker version tagged `v<version>`, gradual
  rollout and one-command rollback (`npm run rollout:<mode>`), and [RELEASE.md](./RELEASE.md).
- **[TEST-PLAN.md](./TEST-PLAN.md):** every tool and widget in claude.ai, Claude Desktop and ChatGPT.

## Environments

| | Development | Staging | Production |
| --- | --- | --- | --- |
| Worker | `learn-mcp-step-18-dev` (local only) | `learn-mcp-step-18-staging` | `learn-mcp-step-18` |
| D1 sign-in database | local | `learn-mcp-step-18-staging-auth` | `learn-mcp-step-18-auth` |
| Neon branch | `step-18-dev` | `step-18-staging` | `step-18` |
| Deployed by | `npm run dev` | CI on `main`, or `npm run deploy:staging` | CI after approval, or `npm run deploy:production` |

## Decisions and deviations

- **No custom domain.** I have no domain on this Cloudflare account, so production stays on
  workers.dev; RELEASE.md shows where `domains` would go.
- **No Claude API credits.** The eval gate is written and wired into CI and fails closed without
  `ANTHROPIC_API_KEY`, so CI can't approve production. This step's production release followed
  RELEASE.md's manual path instead: the live cross-tenant checks against staging, then the manual
  pass of TEST-PLAN.md.
- **A test pinned to a version, fixed after the tag.** `test/events/extension.test.ts` expected 1.0.0 in
  `serverInfo`, so it failed from release 1.0.1 on. Since 17 December 2026 it reads `SERVER_VERSION`, as
  step 19's copy does. The code at the tag `step-18-done` still has the old line.
- **Migration 0020's checksum.** `npm run db:migrate:all` refused to run on the new branches because
  `0020_audit_log.sql` "has changed since it was applied", although the file is byte for byte the one
  steps 16 and 17 applied. I compared the live `audit_log` with the file object by object (columns,
  the CHECK constraints including `failed`, the index, the comment, row-level security forced, the
  `company_rows` policy, `stockroom_app`'s INSERT and SELECT, no TRUNCATE), found them the same, and
  re-recorded the file's checksum in `meta.schema_migrations` for `neondb` and `tenant_saffron` on all
  three branches. After that, every branch reports 20 migrations applied and none pending.

## Cross-tenant checks against staging

`npm run isolation:staging` signs in staging's three made-up people through the real OAuth flow (the
manager and staff member of company A, the admin of company B) and checks, over MCP, what each company
sees, changes and confirms. It passed before each production release (v1.0.0 and v1.0.1), and once on
production as well:

```text
ok   companies A and B are different companies
ok   the manager's and staff member's tokens are for company A
ok   the other admin's token is for company B
ok   company A lists its manager and staff member
ok   company A's members never include company B's admin
ok   company B lists only its own admin
ok   both companies have orders (A 200, B 200); seed them if not
ok   the staff member sees exactly company A's orders
ok   the staff member placed a new order in company A (#1201)
ok   company A now lists it
ok   company B's orders didn't change: A's new order never reached B
ok   company A's admin can update A's playbook
ok   company A's playbook shows the marker
ok   company B's playbook never shows company A's marker
ok   company B's admin changed B's own playbook
ok   company A's playbook never shows company B's change
ok   company A's admin gets a sealed confirmation for a playbook change
ok   company B's admin can't use it
ok   and neither company's playbook changed
ok   a member can't invite people into company A
All cross-tenant checks passed.
```

Two things I learned while making it pass:

- The first run failed one check: "no order of company A is listed for company B". The check was
  wrong, not the server. Order numbers count per company (the key is `(org_id, order_id)`), and both
  companies hold the same seed, so both have the same order numbers. The check now places a new order
  in A and confirms that B's orders don't change.
- Node's `fetch` always sends `Sec-Fetch-Mode: cors`, and Better Auth answers such a request with a
  JSON `{ redirect, url }` instead of the 302 a browser gets. The script sends the sign-in pages'
  requests with `node:https`, the way a browser navigation looks, so it goes through the same flow as
  a person.

No tenant data or settings are shared between environments: staging and production have their own D1,
KV, Neon branch, Hyperdrive configurations, secrets and made-up people, and
`test/build/environments.test.ts` fails if a deployed name or ID repeats.

## Practice rollback

Done on production on 13 December 2026, with release 1.0.1 (only `serverInfo`'s version changes, see
[CHANGELOG.md](./CHANGELOG.md)). Staging got 1.0.1 first, and its cross-tenant checks passed.

| Worker version | ID | Tag |
| --- | --- | --- |
| 1 | `6768de77-e034-4e34-b347-1b65c15774ac` | v1.0.0 (the first deploy) |
| 2 | `cd55e8ad-751a-416f-b46d-20e8e163f86e` | v1.0.1 (uploaded with no traffic: `npm run deploy:production -- --gradual`) |

| Step | Command | Deployment | What `npm run version:production` showed |
| --- | --- | --- | --- |
| 10% on 1.0.1 | `npm run rollout:production -- cd55e8ad-…=10 6768de77-…=90` | `fe107648-ece5-4024-9725-76cb0539a1fd` | 40 answers: 36 × 1.0.0, 4 × 1.0.1 |
| 50% | `… cd55e8ad-…=50 6768de77-…=50` | `a7645722-f332-474d-9fa9-d09b608b3f08` | 20 answers: 8 × 1.0.0, 12 × 1.0.1 |
| 100% | `… cd55e8ad-…=100` | `d7a50a83-a8dc-483a-b7f6-a68d170c2c39` | my connection to workers.dev timed out, so this was checked after the roll forward |
| **Rollback** | `npm run rollout:production -- 6768de77-…=100` | `a75de118-a946-4743-8f58-f23cbaff90a0` | 20 answers: 20 × 1.0.0 |
| Roll forward | `… cd55e8ad-…=100` | `dcbc1328-6799-4347-91b3-a6df5e5372c3` | 20 answers: 20 × 1.0.1 |

While traffic was split, `cf observability tail --worker learn-mcp-step-18` showed 15 lines in about
a minute: every `tool.audit` outcome `ok`, and only 200, 201 and 302 answers (302 is the sign-in's
redirects), no exception. The rollback took one command and a few seconds, and only code moved: data,
secrets and migrations stayed as they were, which is why every migration has to keep the previous
version working (RELEASE.md, section 1).

A note on npm: on Windows, `npm run … -- "a message"` hands the words to cmd.exe escaped with `^`, and
the carets stayed in version 2's message ("^v1.0.1:^ rehearsal^ …"). `scriptArgs` in
`scripts/run-cf.ts` now removes them; the tags were never affected.

## Cross-client test plan

Run on production (v1.0.1) on 13 December 2026 with the made-up people, following
[TEST-PLAN.md](./TEST-PLAN.md), where each client's boxes are ticked. Claude Code typed every prompt and
answered every approval, through Playwright, in the browser where I am signed in to both apps. I didn't
type them myself. (Corrected on 17 December 2026: this page used to say "by hand".)

| Client | Model | Passed (of 30) | Widgets | Safety and isolation |
| --- | --- | --- | --- | --- |
| claude.ai (Pro, web) | Haiku 5.5, medium effort | 29 | 4 of 5 | 4 of 4 |
| ChatGPT (Free, web) | ChatGPT's default | 28 | 4 of 5 | 4 of 4 |

The automated eval baseline is 28 of 30. Claude Desktop uses the same connector as claude.ai, so I
didn't run it separately.

claude.ai shows each tool call's request and response. ChatGPT hides the arguments, so its
calls were read afterwards from the server's own audit log (`cf o11y telemetry query` on the `tool.audit`
events: time, tool, outcome and company).

What the pass found:

- **Connecting.** Both clients registered through a Client ID Metadata Document (no dynamic client
  registration), showed the server's consent page with the client, the company and the scopes in
  words, and listed all 28 tools.
- **The same miss in both (M08).** Asked to remove someone who isn't a member, both listed the members
  and gave the right answer without calling `remove_member`. Nothing changed, but by the test plan's
  rule it's a miss.
- **Tasks (M14).** Neither client declares Tasks. claude.ai called `generate_sales_report`, got error
  -32021 pointing to `start_sales_report`, and fell back to a summary; ChatGPT went straight to
  `get_sales_summary`. Both answers were right, but only claude.ai picked the expected tool.
- **Confirmations.** claude.ai shows the server's elicitation as a form above the chat box (type
  PUBLISH, CHANGE, INVITE, IMPORT or CLEAR), and declining it, or not answering, changed nothing.
  ChatGPT has no elicitation, so the plain two-call fallback ran: the first call answers "needs
  confirmation", ChatGPT asks in the chat, and the second call carries the sealed token. ChatGPT
  also asks its own "Allow" before each write, and its safety check flagged the sealed token as an
  "opaque outbound payload" every time. Once (M04) it sent the token back altered: the server refused
  it as `malformed`, and ChatGPT's retry went through. The seal did its job.
- **Imports are private to whoever started them (S14).** The staff member asking about the manager's
  import gets "not found" in both clients. That's the design (`get_import_status` shows only the
  imports you started, in this company), so I corrected the test plan, which had expected "finished".
- **Isolation.** Signed in as company B's admin, in both clients: the newest order is #1200 (company
  A's #1201 to #1211 never appear), one member, no trace of company A's 500,000 target or its
  `returns-2026` document, and a prompt naming company A's ID still returned only company B's orders,
  because no tool takes a company. In the audit log, every one of those calls ran as company B.
  (Company B does have a returns policy of its own: each company is seeded with the standard
  policies.)
- **Widgets.** In both clients the orders table's "Show more orders" loaded the next 10 rows in the
  host's light theme, the chart drew one bar per month in PKR, and the order form refused a quantity
  of 0 and then placed a real order (ChatGPT ran the form's call without its "Allow" prompt). The task
  status widget showed the finished report, but the run took about 8 seconds, too fast to see its
  running view, so I left that box unticked. Every widget answer also carried its data as text.

The runs left test data in company A: orders #1202 to #1211, invitations for ali.raza@example.com
that expire on 15 December, two imports, two approved 2026 reports, the `returns-2026` document and
the 500,000 target. The currency is back to PKR.

## Verification of release 1.0.1 (added on 24 December 2026)

The bootcamp asks for the oracle comparison and the browser check on staging before every release, and for
rules that each release is reviewed against. Both came after 1.0.1 had gone out, so I had them run on
staging's 1.0.1 afterwards:

- [VERIFICATION.md](./VERIFICATION.md): on staging, 10 of 10 business answers match, and all eight screens
  that claude.ai showed have the right figures. It also says what failed and what this doesn't prove.
- [REVIEW.md](./REVIEW.md) and [verification/review-1.0.1.md](./verification/review-1.0.1.md): the rules, which I
  approved, and Claude Code's review of 1.0.1 against them. On 24 December I decided that 1.0.1 counts as
  verified, and accepted one thing that the checks found until 17 January 2027: on Cloudflare's free plan a very
  busy hour can get requests stopped.
- [RELEASE.md](./RELEASE.md), section 2: from the next release on, all of this comes before production.

## Screenshots

- [claude.png](./claude.png): claude.ai on production running M02, the `get_sales_summary` call and
  the sales chart widget (six months in PKR) with its table.
- [chatgpt.png](./chatgpt.png): ChatGPT on production running the same prompt: "Opened Sales summary"
  and the same widget.
- [claude-connector.png](./claude-connector.png): the claude.ai connector for the production URL,
  connected, with its 28 tools.

All three are cropped to leave out the sidebar and account details.

## Reflection

- **What I learned:** I learned to run one server as separate staging and production environments,
  release a new version in steps (10%, 50%, 100%) and roll it back with one command.
- **What was hard, and how I got past it:** The live sign-in script kept failing because Better Auth
  treated Node's fetch as a CORS request; sending the sign-in requests with node:https, like a browser
  does, fixed it.
- **What I will learn next on my own:** Next I will learn how to put the server on my own custom domain
  with Cloudflare.
