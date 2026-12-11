# Step 11 notes: Per-User State with Durable Objects

**Live MCP server:** https://learn-mcp-step-11.yaseen-fde2.workers.dev/mcp

This is Stockroom's server from step 10 with one Durable Object class, `UserState`, defined and
bound in the same Worker that serves `/mcp`. Each person in each company gets their own object,
named `org:<orgId>:user:<userId>` from the verified token:

- **A draft order**, built over several messages with four new tools: `add_to_draft`, `view_draft`,
  `clear_draft` and `submit_draft`. The draft lasts 24 hours after its last change. `submit_draft`
  turns it into one order with `create_order`'s own steps, and two sends at once record one order.
- **A change limit**: at most 20 changes in any rolling minute, checked first in all nine write
  tools (`create_order`, `update_company_settings`, `update_company_playbook`, `invite_member`,
  `remove_member`, `add_policy_document`, `add_to_draft`, `clear_draft` and `submit_draft`). A
  refusal says how many seconds to wait.

The design is in `specs/step-11-durable-objects/` (spec, plan, research, data model, contracts and
tasks).

## Where each kind of data lives

| Store | What it holds in this step | Consistency | When it goes |
| --- | --- | --- | --- |
| **Neon**, through two Hyperdrive configurations | the business records: orders, customers, products, settings, playbooks and policies, under forced row-level security | strong, in transactions | kept |
| **D1** `learn-mcp-step-11-auth` | sign-in only: people, sessions, companies and roles (Better Auth) | strong | kept |
| **Workers KV** `CACHE` | copies of each company's settings (60 seconds) and tier (5 minutes), keyed `org:<orgId>:…` | eventual: a copy can be stale until it expires | expires |
| **Durable Object** `UserState` | one person's draft, a short "being sent" mark, and the times of their changes in the last minute | strong: one object answers one call at a time | its alarm (below) |

The object is SQLite-backed, the default for new classes and the only kind on the Workers Free
plan. It uses the storage's synchronous key-value API (`ctx.storage.kv`): every method does its
storage work without an `await`, so one person's calls never interleave. Two simultaneous sends
are two calls to one object, and only the first can mark the draft as being sent.

**The alarm**: each object has at most one. Every method that changes storage sets it for the next
thing that goes stale: one minute after the newest change time, or 24 hours after the draft's last
change. When it rings, it drops change times older than a minute, deletes a draft 24 hours old
(unless a send began less than a minute ago), and sets itself again, or deletes itself when nothing
is left. Viewing a draft changes nothing, so it doesn't keep a draft alive. An alarm can run late,
so the object also checks the 24 hours on every call: a draft past them is never shown or sent.

## Why the handler stays stateless

The `/mcp` handler is still Cloudflare's `createMcpHandler`, with a fresh `McpServer` for every
request. The Worker keeps nothing in memory between requests, so any instance in any location can
answer any call. What must outlive a request lives in a store chosen for it, and the per-person
state lives in the person's object, reached by a name built from the verified company and user.

The old `McpAgent` pattern instead gives each MCP session its own object, so state belongs to a
session. That doesn't fit here:

- the 2026-07-28 spec removed protocol sessions;
- a new chat, a reconnect or a second client is a new session, but a draft belongs to a person in a
  company, so it must survive all three;
- a name from a session ID knows nothing about the company, while `org:<orgId>:user:<userId>` keeps
  each company's state apart by construction.

## Objects with no requests, and when an object is the wrong choice

From Cloudflare's docs, checked on 2026-12-09
([lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/),
[pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)):

- After its last request, an object stays in memory for a few seconds. An idle object that can't
  hibernate is evicted after 70 to 140 seconds without requests or events. Its storage stays.
- The next call, or the alarm, creates it again: the constructor runs, and the object reads what it
  needs from storage. `UserState` keeps nothing in memory, so eviction loses nothing; a test evicts
  an object and finds its draft.
- Duration is billed only while an object runs, or sits idle without being able to hibernate. Thanks
  to the alarm, an idle person's object ends up storing nothing at all.

An object is the wrong choice for:

- **business records**: they need queries across people (reports, `list_orders`) and stay in Neon;
- **data many people read**: a company's settings are read on every call by everyone, so a cached
  copy in KV fits better than one object per company that every call must reach;
- **one counter for everything**: a single object answers one call at a time, so one global object
  would become everyone's queue;
- **approximate limits at the edge**: the rate-limiting binding below is cheaper when exact counts
  don't matter.

## The limit, compared with Cloudflare's rate-limiting binding

From the [rate-limiting binding's docs](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/),
checked on 2026-12-09:

| | `UserState` (this step) | Rate-limiting binding |
| --- | --- | --- |
| Where the count lives | one object per person per company, the same everywhere | a separate count in each Cloudflare location; counts don't combine worldwide |
| Accuracy | exact: 25 simultaneous calls get exactly 20 slots (tested) | approximate: counts update in the background, so a burst can pass more than the limit |
| Window | any rolling 60 seconds | a period of 10 or 60 seconds |
| Answer | allowed, or the whole seconds until a slot frees | `success` true or false, with no wait |
| Cost | one more call per write, to the object's location | a local check |

A client calling from two places, or ChatGPT and claude.ai at once, would see two counts with the
binding, and the refusal couldn't say how long to wait. The binding fits coarse abuse protection,
such as calls per IP address, where exact counts don't matter.

## Tenant isolation

- Every object name is built by one helper (`src/state/user-state-client.ts`) from step 07's
  `tenantObjectName`, which reads the verified context. No tool takes a company ID, user ID or
  object name as input, and the strict input check refuses any extra field.
- The draft stores only product codes, quantities and a customer number. Names, prices and the
  total are read from the caller's own company database each time the draft is shown, and a code
  that isn't the company's own is refused before it reaches the object.
- The cross-tenant suite has five new attempts, each run in both directions, between a shared and a
  dedicated company:
  - **15**: the same user ID in two companies gets two drafts.
  - **16**: two people in one company get two drafts.
  - **17**: the other company's customer and product codes are refused. A draft holding them,
    written straight into a person's object as a bug might, shows none of the other company's names
    or prices, and sending it records no order anywhere.
  - **18**: a removed member's next call to each of the four draft tools is refused (403) with the
    same token, while their draft waits, untouched, for its 24 hours.
  - **19**: the same user ID's limit in one company is used up, and their limit in the other company
    is untouched.
- To check that the suite can see a leak, a temporary change left the company out of the object's
  name. Attempt 15 then failed in both directions, and the file was restored byte for byte.

## Going live

All on 2026-12-09.

- **Neon**: the free plan's 10 branches were all in use. The plan suggested deleting
  `step-07-dev`, but it had a child branch then, so Claude deleted `step-08-dev` instead: no
  children, no Hyperdrive configuration pointing at it, and only step 08's git-ignored `.env` naming
  it. Then the branch `step-11`, made from `step-10`, with `neondb` and `tenant_saffron` both at 15
  migrations: step 11 adds none.
- **Cloudflare**: the first account has 9 of the Free plan's 10 Hyperdrive configurations, and step
  11 needs two. Removing step 06's would break a server that must keep running until it is graded,
  and a paid plan is the learner's own choice. A second account under the same sign-in is allowed
  only once the sign-in is seven days old (from 2026-12-10), so the learner signed up a new free
  Cloudflare account with a different sign-in the same day. Its workers.dev subdomain is
  `yaseen-fde2`. Steps 01 to 10 keep running on the first account.
- **Resources**, all new on the second account: the D1 database `learn-mcp-step-11-auth` with both
  sign-in migrations, the KV namespace `learn-mcp-step-11-cache`, and the Hyperdrive configurations
  `learn-mcp-step-11` and `learn-mcp-step-11-saffron` (caching off), after
  `npm run db:connector:live` gave the connector role a new password on the `step-11` branch.
  `BETTER_AUTH_SECRET` was set from random bytes and never printed.
- **Deploy**: version `fad4b208-99cf-4f86-bb7d-2df42ce34a96`, 5,584.83 KiB (1,151.91 KiB gzipped),
  startup 181 ms, with `USER_STATE` bound to `UserState`. Without a token, `/mcp` answers 401 with
  `WWW-Authenticate`.
- **People and data**: four made-up people signed up on the live pages (each company's admin and
  member). `db:tenant:saffron:live` made Saffron in the new D1, each admin invited their member with
  `invite_member`, `db:seed:live` copied the demo sales into the shared company, and `embed:live`
  loaded its policies and product embeddings. Saffron's data was already on the branch.
- **Scripted check, as each company's member** (`live-check` script, shared company in PKR, Saffron
  in AED): a draft built over three calls, viewed with its estimate, and sent (orders 1201 and 1203);
  the draft empty afterwards and `list_orders` showing the order; after a quiet minute, 25 quick
  changes gave 20 accepted and 5 refused with "Try again in N seconds"; one change accepted after the
  wait. `wrangler tail` logged 72 tool calls, all HTTP 200, and 129 `UserState` events.
- **ChatGPT**, as Saffron's made-up member (AED): the draft was built over three messages (customer
  1; 5 of P-01; 3 of P-02 and P-01 changed to 8), shown with its estimate, and sent as order #1204;
  "Show my last order" listed it. Then the 40 quick changes: ChatGPT calls tools one at a time, about
  4 seconds each (40 changes took 2 minutes 39 seconds), which stays under 20 a minute, so none was
  refused. To show the refusal, a script used up the same person's 20 changes at once, and the next
  change asked in ChatGPT was refused with "try again in 45 seconds". After the wait the change was
  accepted. This also shows the limit is one count per person across clients. ChatGPT's refusal
  message says the draft held 40, its own guess; the next answer shows the draft really held 45, the
  script's last change. See `chatgpt.png`.
- **claude.ai**, as the shared company's made-up member (PKR): the same draft over three messages,
  shown, and sent as order #1202; "Show my last order" listed it. For the limit, a script again used
  up the same person's 20 changes, after a quiet minute, and then "Set P-01 to 9 in my draft" was
  refused: "Too many changes: you can make 20 changes a minute, and you have made 20 in the last
  minute. Nothing was changed. Try again in 45 seconds." Claude waited the 45 seconds on its own and
  the change went through. It also noticed the script's changes ("the P-01 quantity changed … without
  any action from me") and warned before any send. See `claude.png`. (The account's own usage limit
  stopped the first try at 17:50 PKT; the check ran after it reset at 18:20.)
- **The objects**: Cloudflare's API lists the namespace `learn-mcp-step-11_UserState` with 4
  objects that hold stored data. The dashboard didn't open in the browser Claude used, so this
  evidence comes from the API instead.

## Mistakes and how they were fixed

- **A save could outlast the send's mark.** Reading `db.ts` showed a save could take longer than
  60 seconds (connect, then up to nine statements). So `submit_draft` rolls back a save still
  running 40 seconds after the send began, before COMMIT; `finishSend` clears only while its own
  mark lasts; and an interrupted send's mark no longer blocks changes, it only makes the next send
  warn once.
- **A shell edit dropped code.** A one-line edit sent through the shell lost a template string with
  backticks, leaving `return ;` in `create-order.ts`. Reading the file back caught it, and the Edit
  tool fixed it. Code with backticks is no longer edited through the shell.
- **Attempt 8 of the cross-tenant suite timed out** once it made 105 calls (21 tools, five fields
  each). It passed alone, so it got its own 60-second limit, as attempt 14 has.
- **The plan's branch couldn't be deleted** (Going live, above): listing parents and children first
  caught it.
- **A code that wasn't in the draft counted as a change.** A review test caught it (Review rounds,
  below).
- **A password that starts with "-".** During step 12's live setup, `db:connector:live` made a
  random password that began with "-", and Wrangler read `--origin-password <value>` as short flags.
  The same code is in this step, so `db/connector.ts` here now passes `--origin-password=<value>` as
  one argument too, with a new test (14 of 14 pass). The test was written after the fix, so it was
  never seen failing.

## Review rounds

- **Round 1 (a second Claude agent, review only, 2026-12-09).** It found no cross-tenant leak and
  nothing of high severity. Fixed, each with a failing test first:
  - **The commit deadline had no test.** A new test, in both tiers, saves after the deadline. It
    finds the order rolled back, the log line written and the draft kept. With the check removed for
    one run, it failed in both tiers.
  - **An expired draft was called kept.** When a draft's 24 hours ran out during a send that then
    failed, the answer said "The draft is kept", but the alarm deleted it at once. The object now
    deletes it with the mark, and the answer says so.
  - **A change was claimed that never happened.** When the draft couldn't be shown after a change,
    the answer said "The draft was changed" even when nothing had. It now says which. Writing that
    test showed that a code that wasn't in the draft had counted as a change.
  - **New tests**:
    - the database, or the person's object, failing in each draft tool;
    - four changes at the same moment, none lost;
    - a change after 20 hours restarting the 24 hours;
    - attempt 19 of the cross-tenant suite: using up one company's limit leaves the same person
      ID's limit in the other, in both directions.
  - **The contracts' example texts** now match the answers word for word.

  Recorded without a change: a member who is removed and added back within 24 hours finds their own
  draft again. Nobody else ever saw it, and the spec's scenario covers the removed person's own
  calls, which are refused.

- **Round 2 (Codex CLI, review only, 2026-12-09).** Codex read a copy of the step with no secrets,
  with every tool turned off, so it could only read. It found one problem, of medium severity, and
  nothing about tenant isolation:
  - **A draft past its 24 hours could still be sent if its alarm ran late.** Only the alarm deleted
    an expired draft, and an alarm can run late. Until then, `view_draft` still showed the draft,
    `submit_draft` could turn it into an order, and `add_to_draft` brought it back with a new 24
    hours. Now the object checks the 24 hours on every call. Such a draft counts as no draft: it
    isn't shown, a new change starts a new draft, clearing deletes it, and sending answers "The
    draft is empty". The alarm still comes to delete it.
  - **Tests first:** two new object tests and one tool test, in both tiers, failed before the change
    and pass after it. A third object test makes sure the alarm is still set for an expired draft.
    One older test aged the draft before the send began. It now ages the draft during the save, so
    the 24 hours still run out mid-send, which is the case it tests.

## How to run and test

From `step-11-durable-objects/`:

- `npm install`, then copy `.dev.vars.example` to `.dev.vars` with a new `BETTER_AUTH_SECRET`.
- The tests need PostgreSQL with pgvector: name its `bin` folder in `.env.test` as `PG_BIN`. Then
  `npm run typecheck` and `npm test`. On a small computer run one file at a time with
  `npx vitest run <file>`, never two runs at once: they share the test database.
- The object's tests are in `test/state/`: they store an old time in the object, then run its
  alarm, so nothing waits a day or a minute.
- The last full run (2026-12-09, after round 2): the type check, 65 Workers test files with 1,020
  tests, and 11 Node test files (the screens and the skills build) with 121 tests, all passing. The
  files ran one after another in groups of five to ten, on a 4 GB computer.
- `npm run dev` serves the Worker on http://localhost:8787 for the MCP Inspector at `/mcp`.
- The `:live` scripts read `.env.live`, which points at the `step-11` branch and is never committed.
- `npm run deploy` publishes `learn-mcp-step-11`, only with the learner's yes.

## Known limits

- **The limit is per person per company.** A company with ten people can make ten times as many
  changes. Company-wide quotas belong to plans and usage (step 20).
- **A failed write still uses a slot**: the limit comes first, so a call that then fails its own
  checks (a product not found, a member calling an admin tool) has used it.
- **An interrupted send** (the Worker stopped between saving the order and clearing the draft) asks
  the person to check `list_orders` once. An idempotency key on orders would remove that question;
  it needs a migration, and fits best where retries are automatic, as with step 12's queues.
- **The estimate can change**: the draft holds no prices, so the total is the catalog's when sent.
- **Viewing doesn't keep a draft alive**: only a change restarts the 24 hours.
- **One draft per person per company.**
- **A member removed and added back within 24 hours** finds their own draft again: it waits in their
  own object until its 24 hours end.
- **Step 10's known limits carry over.**

## Credits

- **The code, the tests and these notes**: written by Claude in Claude Code, from the spec, plan
  and tasks in `specs/step-11-durable-objects/`, which the learner approved.
- **Neon**: Claude deleted `step-08-dev` and made the `step-11` branch with Neon's command-line
  tool, after the learner left the live setup's choices to Claude.
- **The data** is step 05's made-up demo data and step 08's policies. Every name in it is made up,
  and so are the test accounts.

## Submission checklist

- [ ] Fork synced with the bootcamp repo
- [ ] All code in `step-11-durable-objects/` and pushed
- [ ] No secrets committed (`.dev.vars.example` only)
- [x] Deployed to the learner's own Cloudflare account, and `/mcp` works
- [x] Tenant isolation: every object is named `org:<orgId>:user:<userId>` from the verified token,
  never from tool input, and the cross-tenant suite passes
- [x] Works in claude.ai
- [x] Works in ChatGPT
- [x] `claude.png` and `chatgpt.png` in this folder, cropped, showing a draft built over several
  messages and sent, and the limit's refusal
- [x] NOTES.md starts with the live `/mcp` URL
- [x] Reflection: the learner's three lines, below
- [x] Tagged `step-11-done` and pushed: done on 2026-12-10
- [ ] Submitted through the form: later, once, after the last step, before 13 Dec

## Practice questions

Optional and not graded. The learner's own answers to the README's practice questions can go here.

## Reflection

The learner chose each line on 2026-12-10, and Claude wrote it out.

- What I learned: Naming each person's object from the verified company and user
  (`org:<orgId>:user:<userId>`) keeps every company's state apart by construction.
- What was hard and how I got past it: Neon had no room for a new branch. Listing each branch's
  parents and children first stopped me from deleting one that another branch depended on.
- What I will learn next on my own: Queues for background work (step 12).
