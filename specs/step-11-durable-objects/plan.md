# Implementation Plan: Step 11 Per-User State with Durable Objects

**Branch**: `main` (no feature branch) | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/step-11-durable-objects/spec.md`

## Summary

Step 11 copies step 10's multi-tenant server and adds one Durable Object class, `UserState`, defined
and bound in the same Worker that serves `/mcp`.

**One object per person per company**:

- Its name is `org:<orgId>:user:<userId>`, built by step 07's `tenantObjectName` from the verified
  context. One helper is the only code that turns a context into an object (research R2).
- The `/mcp` handler stays Cloudflare's stateless `createMcpHandler`, with a fresh `McpServer` per
  request. No object is tied to an MCP session, unlike the old `McpAgent` pattern.

**What the object holds** (data-model.md):

- the person's draft order: a customer, up to 20 lines, and when it last changed;
- a short "being sent" mark while the draft becomes an order;
- the times of the person's changes in the last minute, for the limit.

It keeps them in the synchronous KV storage of a SQLite-backed object. Each method does its storage
work without an `await`, so one person's calls are handled strictly one at a time (research R4).

**Four new tools**: `add_to_draft`, `view_draft`, `clear_draft` and `submit_draft`.

- The draft stores only codes, quantities and a customer number. Names and current prices are read
  from the company's own database whenever the draft is shown (research R9).
- `submit_draft` sends in two steps: the object marks the draft as being sent, so only one send can
  run; the Worker records the order with `create_order`'s own function in one write transaction; the
  object clears the draft only after the save (research R10).

**The limit**: the first line of each of the nine write tools asks the person's object for a slot.
At most 20 changes are accepted in any rolling 60 seconds. The refusal gives the limit and a whole
number of seconds to wait. If the object can't be reached, the write is refused (research R5 to R7).

**Clean-up**: the object's one alarm wakes it when the next thing it stores goes stale: one minute
after the last change (the change times) or 24 hours after the draft's last change (the draft). An
idle object ends up storing nothing (research R11).

**Nothing else changes**: no Neon migration, no new npm package, and every step 10 tool keeps its
inputs and answers apart from the limit refusal.

## Technical Context

- **Language/Version**: TypeScript 7 (type check only), Node 26 for the scripts, TSX for the screens
  (unchanged).
- **Primary Dependencies**: as step 10. No new package:
  - `DurableObject` comes from `cloudflare:workers`, which the runtime provides;
  - the tests use `runInDurableObject` and `runDurableObjectAlarm` from `cloudflare:test`, part of
    `@cloudflare/vitest-plugin` 1.10.2.
- **Storage**: as step 10 (D1 for sign-in, KV for the cache, Neon through Hyperdrive in two tiers),
  plus the `UserState` namespace: SQLite-backed, declared by the Wrangler migration tag `v1`. No Neon
  migration.
- **Testing**: Vitest 5.1.2 with `@cloudflare/vitest-plugin` 1.10.2, in the Workers runtime. Each
  test uses its own made-up person, so no object carries state between tests (research R12).
- **Target Platform**: Cloudflare Workers (`learn-mcp-step-11`) on the Workers Free plan; claude.ai,
  Claude Desktop and ChatGPT.
- **Project Type**: a remote MCP server (one Worker) with one Durable Object class.
- **Performance Goals**:
  - A write tool adds one call to the person's object before its own work.
  - `add_to_draft` and `clear_draft` add two calls to the object and up to two small read
    transactions (check, then show).
  - Reading tools, skills, resources and screens never call the object; `view_draft` reads the
    draft only.
- **Constraints**:
  - About 0.5 GB of free memory here, so tests run one file at a time.
  - The learner's free plans are nearly full (research R14): Neon 10 of 10 branches, Hyperdrive 9 of
    10 configurations, D1 7 of 10 databases.
  - Durable Objects on the Free plan: SQLite-backed classes only, 100,000 requests a day.
- **Scale/Scope**: one Durable Object class, four new tools, one new line in six step 10 tools, two
  companies, no migration.

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - Every story maps to the step README's build instructions, testing targets and submission
    checklist.
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - One new path outside the step folder, not bootcamp-owned: the CI workflow in
    `.github/workflows/`.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - **The design**:
    - An object's name comes only from the verified context, through `tenantObjectName`. One helper,
      `userState(ctx)`, is the only code that calls `getByName`.
    - Every new tool's input is a strict object, so `org_id`, `user_id` or a name is refused.
    - The object holds no company data and never opens a database connection.
    - The draft's customer and products are checked, and later shown, through `withTenant` under
      forced row-level security in the caller's own database.
    - `submit_draft` records the order with `create_order`'s function in the same way.
    - The guard re-checks membership on every request, so a removed person never reaches their
      object again.
  - **The tests**:
    - `test/state/user-state.test.ts`: the same person ID in two companies gets two objects.
    - `test/draft-tools.test.ts`: two people in one company never see each other's drafts.
    - `test/tenancy/cross-tenant.test.ts`: drafts and limits in both directions and both tiers;
      another company's customer or product refused by `add_to_draft`.
    - `test/write-limit-tools.test.ts`: one person's limit never touches another person, or the same
      person in another company.
    - `test/strict-inputs.test.ts`: every new tool refuses `org_id`, `user_id` and a name.
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅ The object holds no secret.
  The sign-in secret is new, and the example files keep their placeholders.
- [x] **G4 Every Testing target maps to a test or a manual check.** ✅
  - The automated targets (FR-023): the test files above, plus the pure modules' tests.
  - claude.ai, Claude Desktop and ChatGPT: quickstart section 5.
  - The dashboard location: quickstart section 5, recorded in NOTES.md with the date.
- [x] **G5 Stack and spec comply.** ✅
  - `createMcpHandler`, SDK v2, Zod 4 strict objects, MCP 2026-07-28.
  - The Durable Object is defined and bound in the Worker that serves `/mcp` and driven from MCP
    tools, as AGENTS.md asks. It is small per-person state, not a business database.
  - No `McpAgent`, no client-specific API.
- [x] **G6 The step is isolated.** ✅
  - Its own folder, Worker, D1 database, KV namespace, Neon branch, two Hyperdrive configurations,
    test cluster and Durable Object namespace (a namespace belongs to one Worker).
  - Step 10 keeps all of its own.
- [x] **G7 Human in the loop.** ✅
  - Claude doesn't commit or push unless the learner asks for this step.
  - Making room under the free limits is the learner's choice (research R14). The resources, the
    secret, the deploy and anything on the live branch wait for one yes.

**Re-check after Phase 1**: still ✅ on all seven.

- No new npm package, no migration, no new database right.
- The object's storage holds codes, quantities, a customer number and times, nothing else.

## Project Structure

### Documentation (this feature)

```text
specs/step-11-durable-objects/
├── plan.md              # this file
├── research.md          # R1 to R14
├── data-model.md        # the object's storage, the draft's states, the limit, what the tools show
├── quickstart.md        # setup, tests, live setup and checks
├── contracts/
│   ├── mcp-tools.md     # the four draft tools, the limit refusal
│   └── user-state.md    # the object's RPC methods and alarm
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (the step folder is the project root)

```text
step-11-durable-objects/
├── src/
│   ├── index.ts                    # also exports UserState
│   ├── server.ts                   # registers the four draft tools
│   ├── state/
│   │   ├── user-state.ts           # the UserState class: RPC methods, alarm
│   │   ├── user-state-client.ts    # userState(ctx): the only getByName
│   │   ├── limit.ts                # takeSlot (pure), the limit's numbers
│   │   └── draft.ts                # the draft's types and rules (pure)
│   ├── sales/drafts.ts             # describeDraft: names and prices, in the caller's company
│   └── tools/
│       ├── write-limit.ts          # refuseOverLimit: every write tool's first line
│       ├── draft-view.ts           # the shared output schema and text
│       ├── add-to-draft.ts, view-draft.ts, clear-draft.ts, submit-draft.ts
│       └── six step 10 write tools # one new first line each
├── test/
│   ├── state/limit.test.ts, draft.test.ts, user-state.test.ts
│   ├── draft-tools.test.ts
│   ├── write-limit-tools.test.ts
│   ├── tenancy/cross-tenant.test.ts   # extended
│   └── helpers/tool-arguments.ts      # the four new tools
├── NOTES.md, claude.png, chatgpt.png
└── wrangler.jsonc                     # the object's binding and migration, step 11's resources

.github/workflows/step-11-durable-objects.yml   # at the fork root
```

**Structure Decision**:

- One Worker in the step folder, as in step 10.
- Everything the object runs sits in `src/state/`, and its rules are pure modules with no runtime
  import, so they are tested on their own.
- The draft's database reads sit in `src/sales/` beside the order queries they reuse.
- Each tool's file stays readable on its own: the limit is one visible line at its top.

## Design Notes

### A draft, end to end

1. **add_to_draft**: the SDK checks the input; the handler takes a slot (one call to the object);
   `describeDraft` checks the new customer and products in the caller's company (one read
   transaction) and refuses with `create_order`'s wording if any is missing; the object applies the
   change; `describeDraft` shows the whole draft.
2. **view_draft**: the object returns the draft; `describeDraft` adds names, prices and the estimate.
   It takes no slot and changes nothing.
3. **clear_draft**: a slot, then the object removes the lines (or the draft), then the rest is shown.
4. **submit_draft**:
   1. a slot, then `order_date` is checked as in `create_order`, before anything is marked;
   2. `beginSend`: refused if incomplete, busy or interrupted (contracts/user-state.md);
   3. `readSettings`, then `createOrder` in one write transaction, exactly as `create_order` does;
   4. success: `finishSend`, then `create_order`'s answer; failure: `abortSend`, then
      `failedOrderResult`'s text plus "The draft is kept".

### The limit, end to end

1. The SDK checks the input, so a malformed call is refused before it can count.
2. The handler's first line is `const refused = await refuseOverLimit(ctx, NAME); if (refused) return refused;`.
3. `refuseOverLimit` asks the person's object for a slot:
   - allowed: the tool goes on;
   - refused: the limit's error, with the seconds the object computed;
   - the call throws: a logged reference and the "couldn't be checked" error.
4. Twenty-five simultaneous calls are 25 requests to one object. It answers them one at a time, so
   exactly 20 get a slot.

"Accepted" in FR-015 means accepted by the limit: a call that then fails its own checks (a product
not found, a member calling an admin tool) still used its slot. That keeps the check first and the
same in every tool.

### Clean-up, end to end

1. Every method that changes storage ends by setting the one alarm to the earliest of: the newest
   change time plus 60 seconds, and the draft's last change plus 24 hours. With nothing stored, it
   deletes the alarm.
2. `alarm()` drops change times older than 60 seconds, deletes a draft that is 24 hours old (unless a
   send started less than 60 seconds ago), then sets the alarm again the same way.
3. Between requests the runtime evicts an idle object from memory; its storage stays, and the alarm
   still wakes it. When everything has gone stale, the object stores nothing.

### The live setup (after the learner's choice and one yes)

Quickstart section 4. First, one question with the options for the full Neon branch list and the
Hyperdrive limit (research R14). Then the resources, the secret, the deploy and the made-up sign-ups,
as in step 10.

### Known limits, for NOTES.md

- **The limit is per person per company.** A company with ten people can make ten times as many
  changes. Company-wide quotas belong to plans and usage (step 20).
- **A failed write still uses a slot**, as above.
- **An interrupted send** (the Worker stopped between saving the order and clearing the draft) asks
  the person to check `list_orders` once. An idempotency key on orders would remove that question;
  it needs a migration and is the better fit when retries are automatic, as with step 12's queues.
- **The estimate can change**: the draft holds no prices, so the total is the catalog's when sent.
- **Viewing doesn't keep a draft alive**: only a change restarts the 24 hours.
- **One draft per person per company.**
- **Tests don't wait a day**: they store an old time in the object, then run its alarm.
- **Some clients send "parallel" calls one by one**, so a live check needs more than 20 calls.
- **Step 10's known limits carry over.**

## Spec Amendments

- **FR-006**:
  - **Was**: "A store MUST hold only that person's draft and their recent changes' times."
  - **Now**: "… only that person's draft, whether it is being sent, and their recent changes' times."
  - **Why**: the "being sent" mark is what keeps one draft from becoming two orders (FR-012,
    research R10).
- **FR-021**:
  - **Was**: "A store MUST keep only the last 60 seconds of change times."
  - **Now**: "A store MUST never count a change time older than 60 seconds, MUST drop old times at
    each change, and MUST delete them all one minute after the last change."
  - **Why**: deleting each time at its exact second would wake the object once per change. One wake
    per burst keeps an idle store empty, and the count is exact either way (research R11).
- **FR-015** (a clarification, not a change): "accepted changes" are calls the limit accepted,
  whether or not the tool then succeeded.

## Decisions worth an ADR (only with the learner's consent)

📋 Architectural decision detected: per-person state lives in one Durable Object per person per
company, reached by RPC from the stateless handler. A two-step send (the object's mark, the order
saved by `create_order`'s function, then the draft cleared) keeps one draft to one order without an
idempotency key, and a rolling-window limit is checked first in every write tool. The alternatives
were one `McpAgent` object per session, Postgres tables for drafts and counters, Cloudflare's
rate-limiting binding, and an idempotency column on orders. Document reasoning and tradeoffs? Run
`/sp.adr per-user-state-durable-objects`.

## Complexity Tracking

No constitution gate is violated. The two-step send adds three small methods to the object
(`beginSend`, `finishSend`, `abortSend`); a single "submit" method can't keep the draft safe when
the save fails or its outcome is unknown, as FR-011 and FR-012 require.

## Changed while building

- **A whole-draft clear reports the customer it removed** (T010), as a `customer` change to `null`,
  so `DraftChange` allows `to: null` (data-model.md).
- **`add_to_draft` is marked destructive** (T017): it may replace the customer or a quantity, as
  `update_company_settings` overwrites values (contracts/mcp-tools.md).
- **The send's 60 seconds are now enforced, not assumed** (T019 to T021): checking db.ts showed a
  save could take longer than the mark lasts, so a save still running 40 seconds after the send began
  is rolled back before COMMIT; `finishSend` clears only while its own mark lasts; and an interrupted
  send's mark no longer blocks changes, it only makes the next send warn (research R10,
  contracts/user-state.md).
- **The submit refusals have their final wording** (T021), in contracts/mcp-tools.md.
- **`refuseOverLimit` takes the tool's name** (T031), for the log line when the person's object
  can't be reached.
- **No step 10 test met the limit** (T032): none makes more than 20 changes as one person within a
  minute. Attempt 8 of the cross-tenant suite now makes 105 calls (21 tools, five fields), so it got
  its own 60-second time limit, as attempt 14 has.
- **Step 11 runs on a second free Cloudflare account** (T035 to T037). The learner left the choice
  to Claude, within the requirements. Removing step 06's Hyperdrive configuration would break a
  server that SUBMITTING.md says must keep running until it is graded, and a paid plan is the
  learner's own choice. So step 11 uses a second free account, made with the dashboard's Create
  Account button under the same sign-in (Cloudflare's changelog of 2026-08-04). That is the costs
  guide's own route for the D1 limit. Cloudflare allows it once the user is seven days old, which
  this sign-in is from 2026-12-10, 07:30 UTC (research R14).
  - **Then, the same day** (T036): to avoid the wait, the learner signed up a new free Cloudflare
    account with a different sign-in, and step 11 went live there on 2026-12-09. Its workers.dev
    subdomain is `yaseen-fde2`; steps 01 to 10 keep running on the first account.
- **The connector password goes as one argument** (found in step 12's live setup): a random
  password that begins with "-" was read by Wrangler as flags. `db/connector.ts` now passes
  `--origin-password=<value>`, with a test for such a password.
- **The limit's refusal in ChatGPT** (T042): ChatGPT calls tools one at a time, about 4 seconds
  each, so prompt 7's 40 changes never passed 20 a minute. A script used up the same person's 20
  changes first, and the next change asked in ChatGPT was refused.
- **`step-08-dev` was deleted, not `step-07-dev`** (T036): `step-07-dev` has a child branch
  (`step-08-dev`). `step-08-dev` has none, no Hyperdrive configuration points at it, and only step
  08's git-ignored `.env` named it.
- **Round 1 of the end-of-step review** (T045) changed three answers and added tests:
  - `abortSend` now deletes a draft whose 24 hours ran out during a send that failed, and
    `submit_draft` says so. Before, the answer said "The draft is kept", and the alarm deleted the
    draft at once.
  - An answer whose draft can't be shown no longer claims a change that didn't happen. A code that
    wasn't in the draft counts as no change.
  - The contracts' texts now match the code.

  The new tests cover the commit deadline, the database or the object failing in each draft tool,
  simultaneous changes, the 24 hours restarting, and the limit in the cross-tenant suite (attempt
  19). Recorded without a change: a member removed and added back within 24 hours finds their own
  draft again.
- **Round 2 (Codex, review only)** (T046) found one problem, of medium severity: a draft past its
  24 hours could still be viewed, changed or sent if its alarm ran late, since only the alarm deleted
  it. Now every call treats such a draft as no draft (`getDraft` gives `null`, `addToDraft` starts a
  new one, `clearFromDraft` deletes it, `beginSend` answers `empty`), and the alarm is still set for
  it, so it is deleted (contracts/user-state.md). Tests first: two new object tests and one tool test
  in each tier failed before the change. One test moved its 24 hours into the save, so they still run
  out during the send.
