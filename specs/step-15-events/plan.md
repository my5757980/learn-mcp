# Implementation Plan: Step 15 Events

**Branch**: `main` (no feature branch) | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/step-15-events/spec.md`

## Summary

Step 15 copies step 14's multi-tenant server and adds two events through the MCP Events extension
(`io.modelcontextprotocol/events`, SEP-3415, Beta), in the same Worker that serves `/mcp`.

**The events**:

- `order.created`: the order's number, date, total, currency and customer name, nothing more.
- `sales.threshold_reached`: the month, its revenue, the target and the currency. It is raised once per
  company, month and target, for the current UTC month, when revenue reaches the playbook's
  `monthly_revenue_target` (step 10; research R5 and R6).

**Raising them** (the transactional outbox, research R7):

- `create_order` and `submit_draft` (through `saveOrder`) write the event to `event_outbox` in the
  same transaction as the order. Import batches write only the threshold event.
- A rolled-back change leaves no event; a committed one always has its event.
- Each company's events are numbered by their own counter, in commit order.

**Publishing** (research R8):

- Right after commit, the request sends one small message per event (the envelope and the event ID)
  to `learn-mcp-step-15-events`.
- An hourly relay re-sends anything still unpublished, and deletes events older than 30 days.

**Delivery** (research R3, R9 to R13):

- **Poll** (`events/poll`): reads the outbox under the rules, with per-company cursors. It is
  stateless, and works for any client.
- **Webhook** (`events/subscribe`, `events/unsubscribe`):
  - The subscription lives in each person's `UserState`, after the URL checks and a signed handshake.
  - The queue consumer fans out to the company's current members only, checks each URL again, and
    signs (Standard Webhooks) and sends.
  - Each person's object keeps a ledger, so a duplicate message delivers nothing twice.
  - There are 5 tries in about 7.5 minutes, then the dead-letter queue sets the event aside.
- **Push**: answered `Unsupported`, because a serverless server can't hold a connection per
  subscription.

**The fallback**: `list_recent_events` returns the same events, newest first, for clients without the
extension (Claude today; research R2 and R14).

**The next step**: the descriptions and the fallback's text lead from a threshold event to the month's
chart or report task, and from an order to `list_orders` (research R15).

**New in Neon**: migration `0019_event_outbox.sql` (data-model.md). No new npm package.

## Technical Context

- **Language/Version**: TypeScript 7 (type check only), Node 26 for the scripts (unchanged).
- **Primary Dependencies**: as step 14 (`agents` 0.34.1, `@modelcontextprotocol/server` 2.4.0, Zod 4).
  No new package. The extension is built from `registerCapabilities` and `setRequestHandler`, as
  step 14 built Tasks (research R4). The SDK has no Events support yet.
- **Storage**:
  - As step 14: D1 for sign-in, KV for the cache, Neon through Hyperdrive in two tiers, the `UserState`
    Durable Objects, the Workflow.
  - Neon migration `0019`: `event_outbox` and `event_sequences`, with forced row-level security.
  - New keys in `UserState`: subscriptions and the delivery ledger.
- **Queues**: the two import queues, plus `learn-mcp-step-15-events` and its dead-letter queue.
- **Cron**: one trigger, hourly (`7 * * * *`).
- **Testing**:
  - Vitest 5.1.2 with `@cloudflare/vitest-plugin` 1.10.2 in the Workers runtime.
  - The consumers are driven with `createMessageBatch` and `getQueueResult`, the relay with
    `createScheduledController`, and `events/*` through raw 2026-07-28 requests.
  - Outbound requests (DNS over HTTPS and webhooks) go through an injected `fetch` (research R16).
- **Target Platform**: Cloudflare Workers (`learn-mcp-step-15`) on the Workers Free plan, on the
  second free account; claude.ai, Claude Desktop and ChatGPT.
- **Project Type**: a remote MCP server (one Worker) with one Durable Object class, two queue producers,
  four queue consumers, one Workflow and one cron trigger, now also serving the Events extension.
- **Performance Goals**:
  - `create_order` at most 1 second slower than step 14 (SC-002): three or four statements in the open
    transaction and one `send()` after commit.
  - An event seen within 30 seconds (SC-001): poll at once; the webhook through the queue in seconds.
- **Constraints**:
  - Workers Free: 50 external subrequests and 6 open connections per invocation, 10 ms CPU, 5 cron
    triggers per account. Hence the consumer's 15-send budget and continuations.
  - Neon free computes suspend after 5 idle minutes, hence the hourly relay (research R8).
  - About 0.5 to 1 GB of free memory here, so tests run one file at a time.
- **Scale/Scope**: two events, four extension methods (plus `events/stream` refused), one tool, one
  migration, two queues, one cron, two companies in two tiers.

## Constitution Check

*GATE: passed before Phase 0, and re-checked after Phase 1.* Constitution v1.0.0.

- [x] **G1 Scope traces to the step README, and no bootcamp-owned file is modified.** ✅
  - **The stories map to the README's six prompts**:
    - copy;
    - read the docs and plan;
    - define the two events;
    - emit through an outbox and a queue, with the subscriptions decision and the URL checks;
    - connect to tasks and widgets;
    - the fallback, the tests, deploy and trigger.
  - They also map to its testing targets and its submission checklist.
  - `update-agent-context.ps1` is skipped, because it rewrites `CLAUDE.md`.
  - One new path outside the step folder, which is not bootcamp-owned: the step's CI workflow.
- [x] **G2 Tenant isolation is designed and its tests are named.** ✅
  - **The design**:
    - **Events**:
      - Every event row carries `org_id`, under forced row-level security.
      - Poll and the fallback read in a transaction with the caller's company set.
      - Cursors are per-company numbers, so they reveal nothing about other companies (research R7).
    - **Subscriptions**:
      - They live in `org:<orgId>:user:<userId>` objects, named from the token.
      - The key and ID include the company and the person, and the ID is never accepted as input.
    - **Fan-out**:
      - It uses the envelope's company: that company's current members from D1, then their own
        objects.
      - A removed member is not a recipient, which is authority at run time (research R9).
    - **Background work**:
      - Every message carries the envelope, and the consumer reads the tier again and the event under
        the rules.
      - The relay works one company at a time, as `service:outbox-relay`.
    - **Inputs**:
      - The tool's input is strict.
      - The methods take a name, `{}` arguments, a cursor and a URL, never a company or person.
  - **The tests**:
    - `test/tenancy/cross-tenant.test.ts`, in both directions and both tiers: deliveries, poll, the
      fallback, unsubscribe and a foreign cursor.
    - `test/events/delivery.test.ts`: a removed member gets nothing.
    - `test/row-level-security.test.ts` and `test/connector-role.test.ts`: the two tables.
    - `test/strict-inputs.test.ts`: the new tool.
- [x] **G3 Secrets go through `.dev.vars` and `wrangler secret put`.** ✅
  - No new server secret.
  - Webhook secrets are the clients' own: kept only in the person's object, never logged or returned.
  - Messages and events hold no token or secret.
- [x] **G4 Every Testing target maps to a test or a manual check.** ✅
  - No cross-company events, and duplicate delivery ignored: the test files in quickstart section 2.
  - Claude and ChatGPT: quickstart section 5. Each event is seen by the extension or the fallback,
    with the support note.
- [x] **G5 Stack and spec comply.** ✅
  - `createMcpHandler`, SDK v2, Zod 4, MCP 2026-07-28; the Events extension as SEP-3415 says, Beta,
    with a fallback tool, as AGENTS.md asks for extensions still rolling out.
  - Queues for fan-out with idempotent consumers and a dead-letter queue. Durable Objects for
    subscriptions, as AGENTS.md's store table names them. Neon is the source of truth.
  - Nothing is kept in Worker memory between requests.
- [x] **G6 The step is isolated.** ✅
  - It has its own folder, Worker, D1 database, KV namespace, Neon branch and two Hyperdrive
    configurations.
  - It also has its own Durable Object namespace, four queues, Workflow, cron trigger and test
    cluster.
  - Step 14 keeps all of its own.
- [x] **G7 Human in the loop.** ✅
  - Claude doesn't commit or push unless the learner asks for this step.
  - The resources, the secret, the deploy and anything on the live branch wait for one yes.

**Re-check after Phase 1**: still ✅ on all seven.

- No new npm package. One Neon migration, applied to every tenant database.
- **The connector role**:
  - It gains `INSERT` and `SELECT` on the two tables, and `UPDATE` only on the outbox's delivery
    columns and the counter.
  - `DELETE` only for events past 30 days, through a restrictive policy.

## Spec changes made while planning

spec.md is updated in six places:

- **FR-010 and the Assumptions**: the monthly target is the playbook's `monthly_revenue_target` (step
  10), set or cleared by an admin with `update_company_playbook`, not a new company setting. Step 07's
  `sales_threshold` is the per-order "large order" line, not a monthly target (research R6).
- **FR-011 and an edge case**: only the current UTC month raises the threshold event. An order dated in
  an earlier month counts for that month, but raises nothing (research R6).
- **FR-015**: decided. Poll and webhook are offered; push is answered `Unsupported` (research R3).
- **FR-019**: decided. Subscriptions live per person in `UserState`. The record of which month and
  target raised an event lives in the outbox, atomic with the order, because a Durable Object can't
  join the transaction (research R7 and R9).
- **FR-016**: a removal also clears the person's subscriptions. The SEP's webhook `terminated` message
  isn't sent, which is a known limit (research R12).
- **FR-013 and the Assumptions**: 5 tries over about 7.5 minutes, then set aside (research R12).

## Project Structure

### Documentation (this feature)

```text
specs/step-15-events/
├── plan.md              # this file
├── research.md          # R1 to R17
├── data-model.md        # migration 0019, the UserState keys, the message, an event's fields
├── quickstart.md        # setup, tests, live setup, the test plan for each client
├── contracts/
│   ├── events-extension.md   # the capability, events/list, poll, subscribe, unsubscribe, stream, errors
│   ├── event-delivery.md     # raising, publishing, the consumer, URL rules, the webhook request, handshake
│   └── list-recent-events.md # the fallback tool, and what changes in other tools
├── checklists/requirements.md
└── tasks.md             # /sp.tasks
```

### Source Code (the step folder is the project root)

```text
step-15-events/
├── db/migrations/0019_event_outbox.sql  # event_outbox, event_sequences, rules, grants
├── src/
│   ├── index.ts                    # queue routing for the events queues; scheduled() for the relay
│   ├── server.ts                   # registers the events extension and list_recent_events
│   ├── events/
│   │   ├── names.ts                # extension ID, event names, error codes, limits, retention (pure)
│   │   ├── catalog.ts              # the two events: Zod payloads, descriptions, events/list entries (pure)
│   │   ├── cursor.ts               # encode and check cursors (pure)
│   │   ├── outbox.ts               # recordOrderEvents, recordThresholdEvent; read, page, purge, unpublished
│   │   ├── publish.ts              # the message schema; send after commit
│   │   ├── extension.ts            # the capability; events/list, poll, subscribe, unsubscribe, stream
│   │   ├── consumer.ts             # the events consumer and the dead-letter consumer
│   │   ├── relay.ts                # the hourly relay and purge (service identity)
│   │   ├── queue-names.ts          # names and retries, matched against wrangler.jsonc by a test
│   │   └── webhook/
│   │       ├── url.ts              # URL and host rules; globally routable addresses (pure)
│   │       ├── resolve.ts          # DNS over HTTPS, through the injected fetch
│   │       ├── sign.ts             # secret form, webhook-id, Standard Webhooks signature (pure)
│   │       ├── transport.ts        # the injected fetch: the module-level default only tests replace
│   │       └── send.ts             # one checked, signed POST; outcome and reason; the handshake
│   ├── state/user-state.ts         # subscriptions and the delivery ledger (new methods)
│   ├── tools/
│   │   ├── list-recent-events.ts   # the fallback tool
│   │   ├── create-order.ts         # saveOrder records events in its transaction, publishes after
│   │   ├── remove-member.ts        # also clears the removed person's subscriptions
│   │   └── update-company-playbook.ts  # description: the target is also the event's threshold
│   └── imports/store.ts, consumer.ts   # a batch records the threshold event; publish after commit
├── scripts/live-events.mjs         # the scripted live check (poll, order, threshold); prints no token
├── test/
│   ├── events/                     # catalog, cursor, webhook-url, sign, subscription (pure);
│   │                               # migration, resolve, extension, raise, poll, subscribe,
│   │                               # delivery, relay, authority
│   ├── state/user-state-events.test.ts  # subscriptions and the delivery ledger
│   ├── helpers/events-client.ts, webhook-fake.ts  # raw events/* calls; the fake transport
│   ├── list-recent-events.test.ts
│   ├── capabilities.test.ts        # server/discover lists the events extension
│   ├── tenancy/cross-tenant.test.ts  # the event attempts
│   ├── row-level-security.test.ts, connector-role.test.ts, strict-inputs.test.ts
│   └── build/queue-config.test.ts, cron-config.test.ts  # the events queues; the trigger
├── wrangler.jsonc                  # step-15 names; events queues; cron; compatibility_date
└── NOTES.md
```

**Structure Decision**: the extension gets its own folder, `src/events/`, as Tasks got `src/tasks/` in
step 14. Its rules (payloads, cursors, URLs, addresses, signatures) are pure and tested without a
database or network. Only `extension.ts`, `consumer.ts`, `relay.ts` and `webhook/send.ts` touch
requests, queues or the network.

## Risks

- **The spec text**: the extension's GitHub repo couldn't be read; the SEP is the accepted design, and
  later changes may be missing (research, top). Before writing `extension.ts`, try that repo once more
  through another route, if the learner allows. Any difference goes in "Changed while building".
- **Client support**: Claude lists none, and ChatGPT's webhook support "predates SEP-3415 reaching
  Final" and may follow a draft. The fallback tool and the poll script prove the server either way;
  the tail shows what ChatGPT does (research R2).
- **SDK headers**: if the SDK checks `Mcp-Method` or `Mcp-Name` for custom methods, raw requests must
  send them. The first `events/poll` test proves it on the wire (research R4).
- **DNS rebinding**: not fully closed on Workers (no address pinning); safe while there is no Workers
  VPC binding (research R10). Recorded in NOTES.md.
- **Neon compute**: the hourly relay wakes both computes 24 times a day (about 15 compute-hours a month
  each); more often would pass the free allowance (research R8).

## Changed while building

- **The extension's text (T007, 2026-12-11)**: read in full from `modelcontextprotocol/ext-events`,
  `specification/beta/events/events.mdx` (blob `a9550a5`). The GitHub tool listed the folder, and the
  file was downloaded read-only and checked against that blob ID. It is SEP-3415's design. These
  details change the contracts, which were updated before US1:
  1. **`ttlMs` is never refused for its size**: "there is no rejection path for TTL values", and a
     server may clamp a short suggestion up to its floor. So a given `ttlMs` is clamped to between 60
     seconds and 7 days, where the plan refused one below 60,000. `null` (no expiry) still gets 7 days.
  2. **An absent `cursor` means `null`**, in poll and subscribe alike.
  3. **The webhook cursor is a safe watermark**, in each delivery body and each refresh result: every
     event the subscription was handed, up to it, was acknowledged or given up on. A refresh of a live
     subscription treats the given cursor as a no-op, with `truncated: false`. `truncated: true` comes
     only when a new or lapsed subscription is given a cursor behind the newest position, since there
     is still no webhook replay (R13). The ledger (US4) computes the watermark. Before it, the body
     carries the subscription's start position, which is always safe.
  4. **Secret rotation**: a refresh with a new secret replaces it, and for 10 minutes deliveries carry
     both signatures (`v1,<new> v1,<old>`), as the text's SHOULD asks.
  5. **`Mcp-Name`**: on `events/poll`, `events/stream`, `events/subscribe` and `events/unsubscribe`, a
     missing header or one that differs from `params.name` is refused with HTTP 400 and
     `HeaderMismatch` (`-32020`). T023 finds out whether the SDK already does this.
  6. **Verification is per person and URL**: the person's live subscription to the same URL, for
     either event, counts as verified, so a second name never repeats the challenge.
  - **Left out, as the text allows**: `deliveryStatus`, suspension, `gap` envelopes (a live
    subscription skips nothing), `v1a` signing, the well-known receiver document, and `listChanged`.
  - **Known limits, against a SHOULD**: no per-host rate limit on challenges (the change limit, 20 a
    minute per person, bounds them); no `terminated` envelope when a member is removed (R12); no
    address pinning against DNS rebinding (R10).
- **While building (T023 to T064)**: the SDK checks `Mcp-Name` only for its own methods, so
  `src/events/gate.ts` checks it for `events/*`; both events queues use `max_batch_timeout: 0`;
  `list_recent_events` writes amounts with the currency first, as the contract's example shows.
- **The live work (T066 to T074, 2026-12-11)**:
  - `scripts/live-events.mjs` was tried against the live server, not `npm run dev`, because a local
    run with signed-in people needed more memory than was free. Its first run found that
    `resources/read` needs the URI in `Mcp-Name`; the second run passed all 15 checks.
  - The example flow (T065) comes from the claude.ai check, not a local Inspector run.
  - Neither client called an `events/*` method: claude.ai, as the matrix says, and ChatGPT, although
    the matrix lists webhooks. Both used `list_recent_events`, so NOTES.md records the support note.
  - The test database's port moved to 15439 in the git-ignored `.env.test`, because Windows had
    reserved 54339 after a restart.

## Complexity Tracking

No gate is violated. Two choices go past the smallest change, for a reason the spec gives:

| Choice | Why | Simpler option rejected because |
|---|---|---|
| A per-company counter table beside the outbox | cursors that commit in order and never reveal other companies' volume | a global `bigserial` leaks other companies' event counts, and `max(seq)+1` restarts after a purge |
| Continuation messages in the consumer | stay within 50 external subrequests per invocation | retrying for budget would use up the 5 tries meant for failures |
