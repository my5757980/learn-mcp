# Tasks: Step 15 Events

**Input**: design documents from `specs/step-15-events/`: plan.md, spec.md, research.md,
data-model.md, contracts/ and quickstart.md.

**Tests**: yes, failing first, as the constitution requires (V, tests outrank grades) and as in step
14.

- **How tests run**:
  - Server tests run in the Workers runtime, one file at a time, never two Vitest runs at once.
  - Check free memory before each run. Below about 900 MB, don't start.
  - The Node tests (`test/build/`, `test/widgets/`) run with `vitest.widgets.config.ts`.
- **`events/*` calls** go through `test/helpers/events-client.ts` (raw 2026-07-28 requests), because
  the SDK client has no Events support. Tools and `server/discover` keep using the SDK client.
- **No network**:
  - `test/setup.ts` installs an outbound transport that refuses every request, so no test reaches the
    network.
  - A test that needs DNS answers or a webhook endpoint installs its own fake from
    `test/helpers/webhook-fake.ts`.
- **The local queue**: its broker runs this Worker's consumers in the background, as step 12's tests
  rely on. Delivery tests wait for the records, or drive one message directly with
  `createMessageBatch` and `getQueueResult`.

**Paths**: relative to `step-15-events/`, unless they start with `specs/` or `.github/`.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story from spec.md (US1 to US8).

**Story order**: the P1 stories first, then P2, then P3.

- **US1** builds both delivery modes for `order.created`: poll, and webhook with its subscription,
  handshake and consumer. So the MVP is an order a client really hears about.
- **US2** adds the threshold event on the same paths.
- **US3** (never lost) comes before **US4** (duplicates):
  - US3's retry tests use one subscriber;
  - US4 then adds the delivery ledger, so its duplicate tests fail first for a real reason.
- **US5** (the company boundary) follows once delivery is complete.
- **US6** (the fallback tool) and **US7** (next steps) follow, and **US8** (live) comes last.

---

## Phase 1: Setup

- [X] T001 Check, read-only, where step 14 stands, with `git status` and `git log -1`.
  - **Expected**:
    - Step 14 is committed (b60aa85), tagged `step-14-done` and pushed.
    - Still uncommitted, to go with step 15's commit: step 14's post-push records
      (`step-14-tasks/NOTES.md`, `specs/step-14-tasks/tasks.md` with T077, PHR 157),
      `specs/step-15-events/`, and PHRs 158 onward.
    - PHRs 109 and 110 stay out of every commit.
  - Done 2026-12-11: as expected. HEAD is b60aa85 with the tag `step-14-done`, and `main` is even
    with `origin/main`. The requirements checklist is 16 of 16.
- [X] T002 Copy step 14 into `step-15-events/`, following AGENTS.md "Copying a step". List the plan
  before creating anything.
  - Copy source and config only. Leave out `README.md`, `NOTES.md`, the screenshots, `node_modules/`,
    `.wrangler/`, `dist/`, `.dev.vars`, `.env*` (keep `.env.example` and `.dev.vars.example`) and
    the generated modules (built skills and screens).
  - Keep the step folder's own `.gitignore`. The step's `README.md`, already in the folder, is never
    touched.
  - Done 2026-12-11: step 14's 311 tracked files apart from `README.md`, `NOTES.md` and the two
    screenshots, copied from `git ls-files`, so nothing git-ignored came along. The step's
    `README.md` is unchanged.
- [X] T003 Rename step 14's identifiers to step 15's, and give the step its own settings:
  - **The names**:
    - the Worker (`learn-mcp-step-15`), `package.json` and the server's name in `src/server.ts`;
    - `BETTER_AUTH_URL`, a placeholder until the live setup;
    - the D1 name `learn-mcp-step-15-auth`;
    - the queues `learn-mcp-step-15-order-imports` and `learn-mcp-step-15-order-imports-dlq`, in
      `wrangler.jsonc` and `src/imports/queue-names.ts`;
    - the Workflow `learn-mcp-step-15-sales-report`, in `wrangler.jsonc` and `src/reports/names.ts`;
    - the other resource names, with placeholder IDs.
  - Every other step 14 name in the code and tests, found with `grep -rn "step-14"` (among them the
    test client's name in `test/helpers/mcp-client.ts`). Comments that cite step 14's specs stay as
    they are.
  - `compatibility_date` is the UTC day of the copy (`date -u +%F`), or stays at step 14's date if the
    installed workerd can't run it yet. Note which here and in the comment.
  - The test port 54339 and the test cluster `learn-mcp-step-15-pg` (`vitest.config.ts`,
    `test/global-setup.ts`, `.env.example`), and the git-ignored `.env.test` made from step 14's with
    that port.
  - A fresh `.dev.vars` from `.dev.vars.example`, with a newly generated `BETTER_AUTH_SECRET` that is
    never printed.
  - Done 2026-12-11: the names (`learn-mcp-step-15`, its `-auth`, `-saffron`, `-cache`,
    `-order-imports`, `-order-imports-dlq` and `-sales-report`), the dev and live branch names in the
    comments and scripts (`step-15-dev`, `step-15`), the test clients (`step-15-tests`,
    `step-15-tasks-tests`), the port 54339 and the cluster `learn-mcp-step-15-pg`. `grep` finds no
    other step 14 name outside citations of step 14's specs. `wrangler.jsonc` has placeholder IDs (all
    zeros; HYPERDRIVE_SAFFRON's ends in 1) and the placeholder `BETTER_AUTH_URL`
    `https://learn-mcp-step-15.example.workers.dev` until T069. `compatibility_date` stays 2026-12-06,
    as its comment says: the lockfile installs the same workerd (1.20261129.1), which runs dates up to
    2026-12-06. `.env.test` (port 54339) and a fresh `.dev.vars` (a 44-character secret, never printed)
    are git-ignored by the root `.gitignore`.
- [X] T004 `npm install`, then `npm run typecheck`.
  - Done 2026-12-11: 336 packages, the lockfile step 14's apart from its name. npm left the same three
    install scripts unrun as before. Both `tsc` runs pass, and `wrangler types` wrote the same
    `worker-configuration.d.ts` as step 14's.
- [X] T005 Run every step 14 test in the copy, one file at a time: the Workers files, then the Node
  files.
  - All must pass before anything new is added (FR-002).
  - Record the counts here. Step 14 ended with 110 files and 1,931 tests.
  - Done 2026-12-11: 113 files and 1,956 tests, all passing. That is 99 Workers files with 1,814 tests
    (step 14's own count) and 14 Node files with 142 tests.
  - Changed while building: one file per run was too slow, so the files ran in batches of 5, then 3,
    each started only with at least 1,000 MB free (`run-batches.sh`). A batch of 5 that started at
    924 MB ended the session.
  - In one batch of 5, `test/reports/store.test.ts` (3 tests) and `test/reports/workflow.test.ts`
    (2 tests) lost their database connections while memory ran low. Each passed when run alone (50
    and 23 tests), so neither is a regression.
  - Step 14's record says 11 Node files with 117 tests, but step 14's folder has these same 14 Node
    files: that record left 3 files out.
- [X] T006 [P] Add the CI workflow `.github/workflows/step-15-events.yml`, from
  `.github/workflows/step-14-tasks.yml`. Change the step folder, the paths, the cache path, the name
  and the port 54339 (FR-027).
  - Done 2026-12-11: those changed, and the header comment names the event tests and the no-network
    test setup.

**Checkpoint**: step 15 is step 14 under a new name, and every step 14 test passes.

---

## Phase 2: Foundational (blocks every story)

**Purpose**:

- migration 0019;
- the events queues and the cron;
- the pure event rules;
- the outbound seam that tests replace;
- the raw events client;
- the declared capability, with `events/list` and `events/stream`.

- [X] T007 [P] Read the extension's current text in `modelcontextprotocol/ext-events`
  (`specification/beta/events/`) with the GitHub MCP tool, read-only.
  - If that is refused too, keep SEP-3415 and say so here.
  - Record each difference from research R1 in `specs/step-15-events/plan.md` ("Changed while
    building"), and update the contracts before US1.
  - Done 2026-12-11: the GitHub tool listed the folder (one file, `events.mdx`, blob `a9550a5`). The
    file was downloaded read-only into the scratchpad, its blob ID checked, and read in full. Six
    differences are in plan.md "Changed while building": `ttlMs` clamped, never refused; an absent
    cursor means `null`; the webhook cursor is a safe watermark; dual signatures for 10 minutes after
    a new secret; the `Mcp-Name` check with `HeaderMismatch`; verification per person and URL. Both
    contracts and T017, T027 and T028 follow them.
- [X] T008 [P] Write failing `test/events/migration.test.ts`, on both test databases (data-model.md).
  - **The tables**: `event_outbox` and `event_sequences` with their columns.
  - **The checks**:
    - only the two names;
    - `dedup_key` exactly for the threshold event;
    - the set-aside pair;
    - `data` an object of at most 2 KB;
    - `last_seq ≥ 1`.
  - **The keys**:
    - `(org_id, seq)` as the primary key;
    - a unique `event_id`;
    - two threshold rows with one key refused, while two `order.created` rows with null keys are
      allowed.
  - **The indexes**: both.
  - **The rules**:
    - row-level security enabled and forced;
    - `company_rows` on both tables;
    - the restrictive `expired_only` delete policy;
    - `TRUNCATE` revoked.
- [X] T009 Write `db/migrations/0019_event_outbox.sql`, following data-model.md "What 0019 does, in
  order". Run T008 until it passes.
- [X] T010 [P] Add the two tables to the rules tests, and run each file:
  - **`test/connector-role.test.ts`**:
    - `stockroom_app` may `SELECT` and `INSERT`;
    - it may `UPDATE` only `published_at`, `set_aside_at`, `set_aside_reason` and `last_seq`;
    - a `DELETE` of a young event changes 0 rows, while one past 30 days goes;
    - no `TRUNCATE`.
  - **`test/row-level-security.test.ts`**: another company's rows can't be seen or written, as the
    app role and as the matrix role.
  - Changed while building: the new tables also had to be added to `src/sales/schema-info.ts` (its row
    counts), `test/global-setup.ts` and `test/helpers/company-tables.ts` (their table lists), the
    describe-schema fixture, and row-level-security's list of extra policies (`expired_only`).
    `test/reports/report-tasks-migration.test.ts` now applies only the migrations before 0019.
- [X] T011 [P] Write the failing config tests:
  - **`test/build/queue-config.test.ts`** additions:
    - the producer `EVENTS` sends to `learn-mcp-step-15-events`;
    - its consumer has `max_batch_size: 1`, `max_concurrency: 1`, `max_retries: 4` and the dead-letter
      queue `learn-mcp-step-15-events-dlq`;
    - the dead-letter queue has its own consumer;
    - all of it matches `src/events/queue-names.ts`.
  - **New `test/build/cron-config.test.ts`**: exactly one cron, `7 * * * *`.
- [X] T012 Add the events queues and the cron, then check them:
  - **`wrangler.jsonc`**: the `EVENTS` producer, the two consumers and `triggers.crons`, with a
    comment block like step 12's that explains each setting (contracts/event-delivery.md).
  - **`src/events/queue-names.ts`**: the names, the retries and the delays 30, 60, 120 and 240
    seconds.
  - **Check**: `npm run typecheck` (which regenerates the types with `EVENTS`), then run T011 until it
    passes.
  - Changed while building: both events queues use `max_batch_timeout: 0`, so a message is handled as
    soon as it arrives (Cloudflare Queues docs, checked through Context7). `queue-config.test.ts` now
    finds each consumer by its queue's name.
- [X] T013 [P] Write failing `test/events/catalog.test.ts` (pure).
  - **Names**: the extension ID and the two event names.
  - **Payloads**:
    - each payload schema accepts the contract's examples;
    - it refuses an extra field, a wrong type, a total that isn't two decimals, and a month that isn't
      `YYYY-MM`.
  - **The customer name**: cut to 100 characters, with control characters removed.
  - **The `events/list` entries**:
    - `delivery: ["poll", "webhook"]`;
    - an empty strict `inputSchema`;
    - `payloadSchema` equal to `z.toJSONSchema` of the schemas.
  - **Descriptions**: each says the content is data, not instructions, and is never taken back. The
    next-step sentences come in US7.
- [X] T014 [P] Write failing `test/events/cursor.test.ts` (pure).
  - **Round trip**: encoding and decoding give the same position, and the encoding is base64url.
  - **Refused**: malformed input, a wrong version, a negative or non-integer number, or over 200
    characters.
  - **`truncated`**: true for a cursor issued more than 30 days ago.
- [X] T015 [P] Write failing `test/events/webhook-url.test.ts` (pure).
  - **Accepted**: an `https` URL with a domain.
  - **Refused, one case per rule**:
    - `http`;
    - a user name or password;
    - IP literals: IPv4, IPv6, and the decimal and hex spellings the URL parser normalizes;
    - `localhost`, `*.localhost`, `*.local`, `*.internal` and `*.home.arpa`;
    - a one-word host;
    - more than 2,048 characters.
  - **The address check**:
    - one address from every range in research R10 is refused, with both edges of `10/8`,
      `172.16/12` and `100.64/10`;
    - IPv4-mapped IPv6 is refused;
    - public IPv4 and IPv6 addresses are accepted.
- [X] T016 [P] Write failing `test/events/sign.test.ts` (pure).
  - **The secret's form**:
    - `whsec_` plus base64 of 24 to 64 bytes is accepted;
    - 23 bytes, 65 bytes, bad base64 and a missing prefix are refused.
  - **The signature**:
    - a Standard Webhooks test vector, taken from the standard-webhooks spec repo during this task
      (fetched, not recalled), verifies;
    - each signature equals an independent WebCrypto HMAC.
  - **`webhook-id`**: `msg_` plus base64url, only letters, digits, `_` and `-`, and a new one each
    call.
  - **The compare helper**: constant time.
- [X] T017 [P] Write failing `test/events/subscription.test.ts` (pure).
  - **The params schemas** for `events/subscribe`, `events/unsubscribe` and `events/poll`:
    - they are strict and refuse `org_id`, `user_id` and any extra key;
    - `arguments` must be `{}`;
    - the only mode is `webhook`;
    - `ttlMs` is an integer or `null`, never refused for its size (T007: the extension's text has no
      rejection path for TTL values).
  - **The subscription ID**:
    - `sub_` plus 32 hex characters;
    - the same for the same key;
    - different when the company, the person, the URL, the name or the arguments differ.
  - **`refreshBefore`**: 24 hours when `ttlMs` is absent; a given `ttlMs` is clamped to between 60
    seconds and 7 days; `null` gets 7 days.
- [X] T018 Write the pure modules until T013 to T017 pass, one file at a time:
  `src/events/names.ts`, `src/events/catalog.ts`, `src/events/cursor.ts`,
  `src/events/webhook/url.ts`, `src/events/webhook/sign.ts` and `src/events/subscription.ts`.
- [X] T019 [P] Write failing `test/events/resolve.test.ts`, through an injected `fetch`.
  - It asks `cloudflare-dns.com` for A and AAAA with `accept: application/dns-json`.
  - It returns the final addresses after CNAME answers.
  - No answer, NXDOMAIN or a resolver error is refused, failing closed.
  - A 5-second timeout.
- [X] T020 Write the outbound seam and the resolver, then check them:
  - `src/events/webhook/transport.ts`: a module-level transport object (`fetch`, `resolve`) that only
    tests replace; nothing in `env` switches it;
  - `src/events/webhook/resolve.ts`;
  - the refusing default in `test/setup.ts`.
  - Run T019 until it passes, then one existing Workers file to show the setup change breaks nothing.
- [X] T021 [P] Write `test/helpers/events-client.ts`: raw 2026-07-28 JSON-RPC calls of `events/*`
  through the Worker, with a made-up person's token, giving back the result or the error. It follows
  the pattern of `test/helpers/tasks-client.ts`.
- [X] T022 [P] Write `test/helpers/webhook-fake.ts`:
  - a fake transport, with DNS answers per host;
  - endpoints per URL, each with a behaviour: echo the challenge, a wrong echo, a given status, a
    redirect, a timeout, or recording the requests;
  - a Standard Webhooks verifier written apart from `src/` (WebCrypto);
  - waits for the background consumer, as `test/helpers/imports.ts` waits for imports.
- [X] T023 Write failing `test/events/extension.test.ts`, plus an addition to
  `test/capabilities.test.ts`.
  - `server/discover` lists `io.modelcontextprotocol/events: {}`.
  - `events/list` returns the contract's two entries.
  - `events/stream` gives `-32026` with `data: { feature: "deliveryMode", value: "push" }`.
  - `events/poll` of an unknown name gives `-32023` with `kind: "event"`.
  - Find out whether the SDK checks `Mcp-Method` and `Mcp-Name` for custom methods (research R4).
    Record what it does here and in plan.md "Changed while building".
  - Changed while building: the SDK checks `Mcp-Name` only for its own methods, so `src/events/gate.ts`
    checks it for `events/*` with the SDK's rules, and its error never echoes a value. Every
    2026-07-28 result also carries `_meta` with the server's name, which the events/list tests allow.
- [X] T024 Write `src/events/extension.ts` with the capability, `events/list` and `events/stream`, and
  register it in `src/server.ts` beside the tasks extension. Run T023 and the capabilities file until
  they pass.

**Checkpoint**: 0019 is in both test databases, the queues and the cron are configured, the pure
rules are tested, no test can reach the network, and a client discovers the two events.

---

## Phase 3: User Story 1 - A subscriber hears about a new order (Priority: P1) 🎯 MVP

**Goal**: `order.created` is raised with the order, read by poll, and delivered to a webhook
subscriber.

**Independent Test**:

1. As a member, subscribe a fake endpoint and poll from now.
2. Another member places an order.
3. One `order.created` arrives both ways, with only the allowed fields.

### Tests for User Story 1 (failing first)

- [X] T025 [P] [US1] Write failing `test/events/raise.test.ts`, the `order.created` part, in both
  tiers:
  - **`create_order` raises exactly one `order.created`**, in the same transaction:
    - its `seq` is one more than the company's last;
    - it carries the envelope (`created_by`, `request_id`);
    - `data` is exactly `{ order_id, order_date, total, currency, customer_name }`, with no email,
      phone, address, city or lines.
  - **`submit_draft`** raises one.
  - **A rolled-back save raises nothing**: a save rolled back after the event was written (a draft
    sent with its commit deadline already past, so `tooSlowToCommit` throws) leaves neither an order
    nor an event.
  - **A refused order** (an unknown customer) raises nothing.
  - **Numbering**: each company's numbers count on their own.
- [X] T026 [P] [US1] Write failing `test/events/poll.test.ts`, in both tiers:
  - **`cursor: null`** gives no events and the cursor at the newest event.
  - **After an order**, poll gives `order.created` with `eventId`, `name`, an ISO `timestamp` and
    `data`.
  - **Order and paging**:
    - events come oldest first;
    - `maxEvents: 1` with two waiting gives `hasMore: true`, then the second;
    - `nextPollMs` is 10,000.
  - **`truncated`** is true for a cursor issued more than 30 days ago, and when `maxAgeMs` leaves an
    event out.
  - **Errors**: a bad cursor, or `arguments` that aren't `{}`, give `-32602`.
  - **By name**: a poll of `sales.threshold_reached` returns no order events.
- [X] T027 [P] [US1] Write failing `test/events/subscribe.test.ts`, in both tiers, with the fake
  transport:
  - **A member subscribes**:
    - the signed handshake reaches the fake, and the verifier accepts it;
    - the result has `id` (`sub_…`), `refreshBefore` 24 hours ahead, `cursor` and `truncated: false`;
    - the subscription is in that member's `UserState` only.
  - **The handshake fails**, and nothing is stored, when:
    - the echo is wrong: `-32027` with `challenge_failed`;
    - the answer is a redirect: `challenge_failed`, and it isn't followed;
    - the answer is a 500: `http_5xx`;
    - it times out: `timeout`.
  - **URL rules**: `http`, an IP, `localhost`, and a name resolving to 10.0.0.5 each give `-32602`,
    with no request to the endpoint.
  - **A bad secret** gives `-32602`.
  - **Subscribing twice** keeps one subscription with the same `id`, refreshed, with no second
    handshake.
  - **The cursor** (T007): a new subscription given a cursor behind the newest position gets
    `truncated: true` and the newest cursor; a refresh of a live one treats the cursor as a no-op,
    with `truncated: false`. An absent `cursor` is `null`.
  - **Verification per person and URL** (T007): the same person subscribing the same URL to the other
    event sends no second challenge; another person subscribing that URL is challenged.
  - **A short `ttlMs`** (1,000) is clamped up to 60 seconds, not refused.
  - **Limits**:
    - a fifth subscription gives `-32025` with `limit: "subscriptions"` and `max: 4`;
    - over the change limit gives `-32025` with `limit: "changes"`.
  - **Unsubscribing** removes it. Doing it again gives `-32023` with `kind: "subscription"`.
- [X] T028 [P] [US1] Write failing `test/events/delivery.test.ts`, the happy path, in both tiers, with
  the fake transport:
  - **The message**: after `create_order`, the events queue gets one message
    `{ v: 1, envelope, event_id, continued: 0 }`, with no content.
  - **The send**:
    - the consumer sends one POST to the subscriber's URL, with the contract's headers and body;
    - the verifier accepts the signature;
    - `X-MCP-Subscription-Id` is the subscription's `id`;
    - the body's `eventId` is the outbox row's;
    - the body's `cursor` is a safe watermark, never the event's own position (T007).
  - **Secret rotation** (T007): after a refresh with a new secret, the next delivery carries two
    signatures, and the verifier accepts it with either secret.
  - **No send**:
    - a member without a subscription gets nothing;
    - an unsubscribed member gets nothing;
    - an expired subscription is skipped and removed.
  - **URL checked again**: just before the send, a host that now resolves to a private address gets
    no request.
  - **The row**: the event is marked published.

### Implementation for User Story 1

- [X] T029 [US1] Write `src/events/outbox.ts`: the counter upsert, `insertEvent`, and
  `recordOrderEvents` (the `order.created` part). Call it from `saveOrder` in
  `src/tools/create-order.ts`, inside its `withTenant` callback and before the commit-deadline check.
  It returns the new events' IDs.
- [X] T030 [US1] Write `src/events/publish.ts`:
  - the message schema;
  - `publishEvents` after commit;
  - a failed send logs `event.publish_failed`, and the call still answers.
  - Call it in `saveOrder` after the transaction.
- [X] T031 [US1] Add `events/poll` to `src/events/extension.ts`, with its reads in
  `src/events/outbox.ts`: the events after a number, and the newest number.
- [X] T032 [US1] Add the subscription keys and methods to `src/state/user-state.ts`, with their
  calls in `src/state/user-state-client.ts`:
  - `addSubscription`, with the cap of 4 and the refresh;
  - `removeSubscription`;
  - `dueSubscriptions(name, now)`, which also drops expired ones.
- [X] T033 [US1] Write `src/events/webhook/send.ts`: one checked, signed POST, plus the handshake.
  - `redirect: "manual"`, a 5-second timeout, and at most 4 KiB of the answer read.
  - Outcomes follow the table in contracts/event-delivery.md.
- [X] T034 [US1] Add `events/subscribe` and `events/unsubscribe` to `src/events/extension.ts`, in the
  contract's order: the change limit, the params, the URL rules, the ID, the handshake unless already
  verified, then storing.
- [X] T035 [US1] Write `src/events/consumer.ts`, the happy path, and route the events queue to it in
  `src/index.ts`:
  1. the schema;
  2. `resolveTier`;
  3. mark the event published and read it;
  4. the current members from D1;
  5. `dueSubscriptions` per member;
  6. check the URL, sign and send.
  - Changed while building: the consumer logs one `event.handled` line per message (delivered, failed,
    retry, budget left), which the tests wait for.
- [X] T036 [US1] Run T025 to T028 one file at a time until they pass. Then run again the capabilities,
  create-order, draft-tools and connector-role files.
  - Done 2026-12-11: raise 9, poll 14, subscribe 37 and delivery 12 tests; capabilities, the tasks
    gate, create-order with draft-tools (66) and connector-role passed again.

**Checkpoint**: a member hears about a new order by poll or by webhook, and `create_order`'s caller
sees no change.

---

## Phase 4: User Story 2 - A subscriber hears when the month's sales reach the target (Priority: P1)

**Goal**: crossing the playbook's monthly revenue target raises one `sales.threshold_reached` per
month and target.

**Independent Test**:

1. Set the target just above this month's revenue.
2. Place an order that crosses it: one event, by poll and by webhook.
3. Place another order: no second event.

### Tests for User Story 2 (failing first)

- [X] T037 [P] [US2] Add the failing threshold tests to `test/events/raise.test.ts`, in both tiers:
  - **Crossing raises one event**, with `{ month, total, threshold, currency }`:
    - `total` equals an independent SQL sum;
    - `month` is the current UTC month.
  - **Raises nothing**:
    - later orders in the same month;
    - an order dated in an earlier month, though it counts in that month's sum;
    - a company with no target set.
  - **Raises again**:
    - a raised target, crossed again, raises one more;
    - a new month raises one (`recordOrderEvents` with another `today`);
    - a target lowered below the month's revenue raises once at the next order.
  - **At the same time**: two orders crossing at once (`Promise.all`) raise one.
- [X] T038 [P] [US2] Add the failing import tests to `test/events/raise.test.ts`:
  - an import batch that crosses the target raises one threshold event and no `order.created`;
  - a batch dated only in earlier months raises none;
  - the imports consumer publishes the event after commit.
- [X] T039 [P] [US2] Add to `test/events/delivery.test.ts` and `test/events/poll.test.ts`:
  - the threshold event reaches a subscriber of `sales.threshold_reached`, and not one subscribed
    only to `order.created`;
  - a poll by name returns it.

### Implementation for User Story 2

- [X] T040 [US2] Add `recordThresholdEvent` to `src/events/outbox.ts`, and call it from
  `recordOrderEvents`:
  - only for the current month;
  - the playbook's target, read in the transaction;
  - the month's revenue, counted as `monthly_revenue` counts it;
  - check the dedup key, then insert with `ON CONFLICT DO NOTHING`.
- [X] T041 [US2] Call it from `applyBatch` in `src/imports/store.ts`, once per batch after its orders,
  with the batch's `today`. Return the new event IDs in the outcome, and publish them after commit in
  `src/imports/consumer.ts`.
  - A batch raises the event only when one of its written orders is in the current UTC month.
- [X] T042 [US2] In `src/tools/update-company-playbook.ts`, add to the description that
  `monthly_revenue_target` is also the threshold for `sales.threshold_reached`.
- [X] T043 [US2] Run T037 to T039 one file at a time until they pass. Then run again
  bulk-import-orders, the `test/imports/` files and contract. Confirm that
  `test/update-company-playbook.test.ts` still proves only an admin sets the target (spec US2,
  scenario 6).
  - Done 2026-12-11: raise with relay 37 tests (29 in raise); delivery 28; the eight `test/imports/`
    files, bulk-import-orders, contract, update-company-playbook and create-order 329 tests.
    update-company-playbook still refuses a member.

**Checkpoint**: crossing the target raises exactly one event per month and target, from orders and
from imports.

---

## Phase 5: User Story 3 - Events are never lost, never sent for a change that didn't happen, and never slow an order (Priority: P1)

**Goal**: a failed send after commit is still delivered; a failing delivery is retried, then set
aside; an order never waits on a delivery.

**Independent Test**:

1. Make the queue send fail for one order: the relay delivers it.
2. Make the endpoint fail: it is retried, then set aside, and still readable by poll.

### Tests for User Story 3 (failing first)

- [X] T044 [P] [US3] Write failing `test/events/relay.test.ts`, in both tiers:
  - **A failed send**: with `EVENTS.send` made to throw, the event stays unpublished, and
    `create_order` still answers saved.
  - **The relay re-sends it**: once aged past 2 minutes (owner SQL), the relay re-sends it and the
    consumer delivers it.
  - **Not re-sent**: younger events and set-aside events.
  - **The purge**: events older than 30 days are deleted, and younger ones kept.
  - **Through `scheduled()`** (`createScheduledController`): the relay runs and logs
    `actor: "service:outbox-relay"` for each company, naming no person.
- [X] T045 [P] [US3] Add the failing retry tests to `test/events/delivery.test.ts`, with one
  subscriber:
  - **A 500**: the message is retried with a 30-second delay (`getQueueResult`), and the next try
    delivers. The delays grow 30, 60, 120, 240.
  - **A 410 or 413**: no retry, and the subscription is kept.
  - **A timeout, a refused connection or a redirect**: retried.
  - **After the last try**: the dead-letter consumer sets the event aside with the reason, and poll
    still returns it.
- [X] T046 [P] [US3] Add to `test/events/delivery.test.ts`: with the subscriber's endpoint set to hang,
  `create_order` answers, and no outbound request happens during the call; only the queue message is
  sent.
  - Done by holding every outbound request until `create_order` has answered.

### Implementation for User Story 3

- [X] T047 [US3] Write `src/events/relay.ts`, and the `scheduled()` handler in `src/index.ts`:
  - the companies from D1, then `resolveTier` for each;
  - re-send unpublished events older than 2 minutes, up to 100;
  - purge events older than 30 days;
  - log as the service identity.
- [X] T048 [US3] Add the retries to `src/events/consumer.ts`: each outcome maps to a retry with the
  delays from `queue-names.ts`, and a 410 or 413 is final. Add the dead-letter consumer (it sets
  `set_aside_at` and the reason), with its route in `src/index.ts`.
- [X] T049 [US3] Run T044 to T046 one file at a time until they pass. Then run again create-order and
  the `test/imports/` files.
  - Done 2026-12-11: relay 8 tests (in the 37 above); delivery 28 with the retries, the dead-letter
    queue and the no-wait test; create-order and the imports files in the 329 above.

**Checkpoint**: no event is lost after commit or raised by a rolled-back change, failures are
retried, then set aside, and an order never waits.

---

## Phase 6: User Story 4 - A duplicate delivery does no harm (Priority: P1)

**Goal**: each event reaches each subscriber once, however often the queue hands it over.

**Independent Test**: deliver the same message twice, and twice at once. Each subscriber gets one
POST, and the `eventId` is the same everywhere.

### Tests for User Story 4 (failing first)

- [X] T050 [P] [US4] Write failing `test/state/user-state-events.test.ts` (`runInDurableObject`):
  - **The lease**:
    - `claimDeliveries` leases the due subscriptions for 60 seconds and returns them once;
    - a second claim within the lease returns nothing.
  - **Recording**:
    - after `recordDelivery` with `delivered`, it never returns that delivery again;
    - a failure frees it for the next try, with `attempts + 1` and the same `webhookId`;
    - a 410 is final.
  - **Clean-up**: entries older than 7 days, and expired subscriptions, are removed.
- [X] T051 [P] [US4] Add the failing duplicate tests to `test/events/delivery.test.ts`:
  - **The same message** handled twice gives one POST per subscriber.
  - **Two copies at once** give one POST.
  - **Two subscribers, one failing**: the retry sends only to the failing one, with the same
    `webhook-id` and a new timestamp and signature.
  - **One `eventId`**: the webhook body's equals poll's.
  - **Budget**:
    - past 15 sends in one invocation, the consumer sends a continuation (`continued + 1`), and
      nothing is sent twice;
    - there are at most 20 continuations.
  - **Dead-letter**: the dead-letter consumer marks the ledger entries failed.

### Implementation for User Story 4

- [X] T052 [US4] Add the ledger to `src/state/user-state.ts`: `claimDeliveries`, `recordDelivery` and
  the 7-day clean-up. They take the place of `dueSubscriptions` on the consumer's path.
  - Changed while building: each stored subscription also keeps `startSeq`, `pending` and
    `highestDone`, so the watermark in each body never passes a pending delivery. `failDeliveries`
    marks an event's pending entries failed for the dead-letter consumer.
- [X] T053 [US4] Switch `src/events/consumer.ts` to claiming and recording:
  - the 15-send budget, with continuation messages;
  - DNS answers cached for the invocation;
  - the dead-letter consumer marks the ledger entries failed.
  - DNS answers are cached per host for one invocation (`cachedResolve`), failures included.
- [X] T054 [US4] Run T050 and T051 one file at a time until they pass. Then run the US1 and US3
  delivery tests again.
  - Done 2026-12-11: user-state-events 12, poll 16 and delivery 28 tests (56).

**Checkpoint**: no subscriber gets an event twice from the server, and the budget never drops a
delivery.

---

## Phase 7: User Story 5 - Events stay inside their company (Priority: P1)

**Goal**: no event, subscription, cursor or delivery crosses companies, and a removed person gets
nothing more.

**Independent Test**:

1. Subscribe in each company (one in each tier), and place orders in both.
2. Each subscriber receives only its own company's events.
3. Every cross-company attempt fails the way a missing thing does.

### Tests for User Story 5 (failing first)

- [X] T055 [P] [US5] Add the failing event attempts to `test/tenancy/cross-tenant.test.ts`, in both
  directions and both tiers:
  - **Deliveries** go only to the company's own subscribers.
  - **Poll** lists only the caller's events.
  - **A cursor taken from the other company** returns only the caller's events after that number.
  - **Unsubscribing a key the other company's person holds** (the same URL and name) gives `-32023`,
    and their subscription stays.
  - **`org_id` or `user_id` in the params** gives `-32602`.
  - **The object** a subscription lands in is named from the token.
- [X] T056 [P] [US5] Write failing `test/events/authority.test.ts`:
  - a member removed after subscribing gets no delivery of the next event;
  - `remove_member` clears the removed person's subscriptions, and their object is empty;
  - a clear that fails doesn't fail the removal;
  - a demoted admin still gets events;
  - a re-invited person starts with no subscriptions.

### Implementation for User Story 5

- [X] T057 [US5] Add `clearSubscriptions` to `src/state/user-state.ts`, and call it, as a best effort,
  from `src/tools/remove-member.ts` after the removal. `removeByEmail` in `src/tenancy/members.ts`
  returns the removed person's ID for it.
  - `removeByEmail` returns the person's ID beside `removed`. A clear that fails is logged as
    `member.subscriptions_clear_failed`, naming no person.
- [X] T058 [US5] Run T055 and T056 one file at a time until they pass. Then run the members and
  `remove_member` tests again.
  - Done 2026-12-11: authority 10 tests; cross-tenant with members 91. The first authority run failed
    twice on a test mistake: the stand-in binding read `env.USER_STATE` inside `withEnv`, which was
    itself. Fixed in the test.

**Checkpoint**: no event or subscription crosses companies, and a removal stops deliveries at once.

---

## Phase 8: User Story 6 - Clients without Events read the same events with a tool (Priority: P2)

**Goal**: `list_recent_events` returns the company's recent events, newest first, with the same IDs
and content.

**Independent Test**: place an order and cross the target, then call `list_recent_events`. Both are
listed, newest first, with their IDs.

### Tests for User Story 6 (failing first)

- [X] T059 [P] [US6] Write failing `test/list-recent-events.test.ts`, in both tiers:
  - **Order and filter**: newest first, and the `name` filter works.
  - **Paging**:
    - `limit` defaults to 20, with 50 the most (51 is refused at the input check);
    - paging with `next_cursor` has no repeats and no gaps.
  - **The window**: only the last 30 days; an aged row is left out even before the purge.
  - **The same events**: the same `eventId`, `timestamp` and `data` as poll. Set-aside events are
    listed too.
  - **The text**:
    - one line per event;
    - with none, "No events in the last 30 days.";
    - a bad cursor gives its error result.
  - **Read-only**: no change is counted.
  - Done 2026-12-11: 2 describes (shared and dedicated) in the new file, with the same events as poll,
    the 30-day window, set-aside events, paging and the bad cursors.
- [X] T060 [P] [US6] Add `list_recent_events` to the tool lists:
  - `test/contract.test.ts`: 28 tools, its description, `[true, false, true, false]` in the hints
    table, and its output schema;
  - `test/strict-inputs.test.ts`: it refuses `org_id` and `user_id`;
  - `test/capabilities.test.ts` (`ALL_TOOLS`) and `test/helpers/tool-arguments.ts`;
  - `test/tenancy/cross-tenant.test.ts`: the tool list, and an attempt showing the other company's
    events are never listed.
  - Done 2026-12-11: 28 tools in the contract, with the hints and both schemas; cross-tenant attempt 37
    lists only the company's own events.

### Implementation for User Story 6

- [X] T061 [US6] Write `src/tools/list-recent-events.ts` following contracts/list-recent-events.md,
  and register it in `src/server.ts`.
  - Done 2026-12-11. Amounts are written with the currency first ("PKR 512,000.00"), as the contract's
    example shows.
- [X] T062 [US6] Run T059 and T060 one file at a time until they pass.
  - Done 2026-12-11, in batches started with at least 1,000 MB free: list-recent-events, catalog and
    contract 127 passed and 2 failed, then list-recent-events, capabilities and strict-inputs 88 passed;
    write-limit-tools and extension 21; cross-tenant 80.
  - Changed while building: the 2 failures were the US7 test's own mistake: `get_sales_summary` needs
    `group_by`, so the test now passes `group_by: "month"`. A restart had also put the test Postgres
    port (54339) inside a range Windows reserves (`netsh interface ipv4 show excludedportrange`), so
    the git-ignored `.env.test` now sets `TEST_PG_PORT=15439`.

**Checkpoint**: a client without the extension sees the same events with one tool call.

---

## Phase 9: User Story 7 - An event leads to the next step (Priority: P2)

**Goal**: each event says what the model can do next, and NOTES.md shows one flow.

**Independent Test**: from a threshold event (delivered or listed), the model has the month it needs
to open the chart or start the month's report task.

### Tests for User Story 7 (failing first)

- [X] T063 [P] [US7] Add failing tests to `test/events/catalog.test.ts` and
  `test/list-recent-events.test.ts`:
  - the threshold description names `get_sales_summary` and `generate_sales_report`, and the order
    description names `list_orders`;
  - each threshold line in the fallback's text names both tools, with the event's month;
  - each order line names `list_orders`;
  - `generate_sales_report` accepts an event's month as `start_month` and `end_month` (called with
    the month from a raised event).
  - Done 2026-12-11: the catalog test checks both descriptions' last sentences; the fallback's US7 test
    follows the lines to `get_sales_summary` (the same total), `list_orders` (the order) and
    `generate_sales_report` (a task for that month).

### Implementation for User Story 7

- [X] T064 [US7] Add the next-step sentences to `src/events/catalog.ts` and to the fallback's text in
  `src/tools/list-recent-events.ts`. Run T063 until it passes.
  - Done 2026-12-11: `NEXT_FOR_ORDER` and `NEXT_FOR_THRESHOLD` end each description; each line of the
    fallback ends with its next step. Passed in T062's batches.
- [X] T065 [US7] Write the example flow for NOTES.md (an event, then the chart or the report task),
  from a local run in the Inspector. Keep it for T075.
  - Done 2026-12-11, in NOTES.md "The example flow".
  - Changed while building: taken from the claude.ai check (T073) instead of a local Inspector run:
    the live flow is the stronger proof, and the local run needed memory that wasn't free.

**Checkpoint**: a threshold event leads to the month's chart or report task, and an order event to
the order.

---

## Phase 10: User Story 8 - Live in Claude and ChatGPT (Priority: P3)

**Goal**: step 15 deployed as its own server, and checked in both clients.

**Independent Test**: in each client, place an order and cross the target, then see both events
arrive, by the extension or by the fallback tool.

- [X] T066 [US8] Write `scripts/live-events.mjs`, with an npm script, and try it against
  `npm run dev` first.
  - It reads the made-up accounts from a git-ignored file and never prints a token.
  - It polls from now, places an order, and polls until `order.created` arrives, timing it
    (SC-001).
  - As an admin, it sets the target, crosses it, and polls until `sales.threshold_reached` arrives.
  - The other company's poll shows neither.
  - Done 2026-12-11, with `npm run live:events -- <accounts file> <company> <member> <admin> <other
    company> <other member>`.
  - Changed while building: tried against the live server, not `npm run dev`, because a local run with
    signed-in people needed more memory than was free. `get_sales_summary` needs `group_by` (found by
    T062). The first live run passed and found one more mistake: `resources/read` needs the URI in
    `Mcp-Name` (the server answered -32020), so the old target couldn't be read and restored. Fixed;
    the second run passed all 15 checks and put the target back.
- [X] T067 [US8] Ask the learner for one yes. Nothing live happens before it. The yes covers:
  - the Neon branch `step-15`, from `step-14` in `learn-mcp-2`;
  - the live resources on the second Cloudflare account: D1, KV, two Hyperdrive configurations, four
    queues and one cron;
  - the secret;
  - the deploy.
  - Done 2026-12-11: the learner's yes ("haaa ... continue karoo jaldiee").
- [X] T068 [US8] Create the Neon branch `step-15` from `step-14` (neonctl, `--no-secrets`). Then
  `npm run db:migrate:all:live`, so 0019 reaches every tenant database, Saffron's included.
  - Done 2026-12-11: the branch `step-15` from `step-14` in `learn-mcp-2`; `npm run db:migrate:all:live`
    applied 0019 to `neondb` and `tenant_saffron` (18 already there), and both have the same 19.
- [X] T069 [US8] Create the Cloudflare resources, and put their IDs in `wrangler.jsonc` (never an
  account ID in the repo), with `BETTER_AUTH_URL` on the account's workers.dev subdomain:
  - D1 `learn-mcp-step-15-auth`, with the sign-in migrations (`--remote`);
  - the KV namespace;
  - the two Hyperdrive configurations (`npm run db:connector:live`, query caching off);
  - the four queues.
  - Done 2026-12-11: the D1 with 0001 and 0002 applied remotely, the KV namespace
    `learn-mcp-step-15-cache`, the four queues, and both Hyperdrive configurations
    (`db:connector:live`, caching disabled; the Saffron placeholder was set to zeros first, so the
    script would create it). The IDs and `BETTER_AUTH_URL` are in `wrangler.jsonc`; no account ID.
- [X] T070 [US8] Set the secret, deploy, and seed:
  - `npx wrangler secret put BETTER_AUTH_SECRET`;
  - `npm run deploy`, which creates the Workflow and the cron trigger;
  - the made-up people and companies, as step 14 did (`db:seed:live`, `db:tenant:saffron:live`,
    `embed:live`), with passwords only through serve-once.
  - Done 2026-12-11: the secret from 32 random bytes, never printed. `npm run deploy` built the screens
    (each about 453 to 459 KB), created the Workflow `learn-mcp-step-15-sales-report` and the cron
    `7 * * * *`, with a producer and consumer for each queue; the upload needed Cloudflare's resolver
    (the DNS preload). Then each company's made-up admin and member (passwords only in the
    scratchpad's accounts file); Saffron Retail Group, whose database already had its 200 orders from
    step 14's branch, so nothing was copied; and the shared company's sales (200 orders), policies
    (18 passages) and 27 product embeddings.
- [X] T071 [US8] The scripted live check, with `wrangler tail`:
  - `server/discover` lists the extension;
  - `order.created` arrives within 30 seconds (SC-001);
  - crossing the target raises one event;
  - the other company sees neither;
  - the relay's hourly line appears in the tail.
  - Done 2026-12-11, through the live `/mcp`: the first run passed 14 checks and found the
    `resources/read` header mistake (T066); the second passed all 15. `order.created` by poll in about
    1.1 s (SC-001), the threshold event once in about 1.1 s, none in the other company. The tail showed
    `event.published` and `event.handled` for each order, and the relay at 19:07 and 20:07 UTC: one
    `outbox.relay` line per company (five), `actor: service:outbox-relay`, `resent: 0`, `deleted: 0`.
- [X] T072 [US8] Read the client support matrix in a browser. Record what it says for Claude and
  ChatGPT, with the date, for NOTES.md.
  - Done 2026-12-11, read in a browser (the page shows no date of its own): the Events column has
    nothing for Claude (web), Claude Desktop or Claude Code, and "Webhook" for ChatGPT. The page says a
    named mode means only that mode, and that most implementations predate SEP-3415 reaching Final.
- [X] T073 [US8] The claude.ai check, following quickstart section 5:
  - place an order, then ask what happened, and `list_recent_events` shows it;
  - as an admin, cross the target and ask again;
  - follow the example flow.
  - Save `claude.png`, cropped of anything private (SC-008), and record the support note.
  - Done 2026-12-11, as the shared company's admin (connector "Stockroom step 15"; Auto mode, so no
    confirmation). The tail shows `Claude-User` called no `events/*` method. Claude placed order #1207
    and called `list_recent_events`; then set the target to PKR 14,000, placed #1208, read the newest
    event (`sales.threshold_reached` for 2026-12, PKR 14,800.00 of PKR 14,000.00) and followed its next
    step with `get_sales_summary` for 2026-12. `claude.png` (the event and its next step) and
    `claude-chart.png` (the chart), cropped of anything private.
  - Changed while building: the other Stockroom connectors weren't turned off; the prompt named the
    step 15 connector, and the tail confirms every call reached step 15.
- [X] T074 [US8] The ChatGPT check: watch the tail for `events/list` and `events/subscribe`.
  - If ChatGPT subscribes: the handshake passes, and an order's delivery arrives (`event.delivered`).
  - If it doesn't: the fallback flow and the support note.
  - Save `chatgpt.png`, cropped (SC-008).
  - Done 2026-12-11, as Saffron's admin (Saffron Retail Group). `openai-mcp/1.0.0` called
    `server/discover`, `tools/list` and read the screens, and no `events/*` method, on connect or in
    the chat; asked to subscribe, ChatGPT said the connection exposes no subscription action. So the
    fallback flow: before its own order `list_recent_events` found no events (none of the shared
    company's crossed over); it asked "Allow once" for `create_order` (chosen once), placed order
    #1201, and `list_recent_events` showed its `order.created`. `chatgpt.png` and
    `chatgpt-events.png`, cropped.

**Checkpoint**: the README's live checks are done and recorded.

---

## Phase 11: Polish & Cross-Cutting Concerns

- [X] T075 Write `NOTES.md` as quickstart section 6 lists, with the live `/mcp` URL first.
  - **It includes**:
    - the subscriptions trade-off, and why the threshold record lives in the outbox;
    - the example flow (T065);
    - each client's support, with the date;
    - the known limits:
      - DNS rebinding;
      - no webhook replay;
      - no `terminated` message;
      - the hourly relay;
      - 4 subscriptions a person;
      - events kept 30 days.
  - **Left for the learner**: the defence link and the Reflection.
  - Done 2026-12-11, with the relay line, the final run's counts, the defence link and the Reflection
    still to fill in.
- [X] T076 The final run, one file at a time with memory checks: every Workers file, every Node file,
  and `npm run typecheck`. Record the counts in NOTES.md.
  - Done 2026-12-12: all 130 files and 2,368 tests pass: 115 Workers files (2,219 tests) and 15 Node
    files (149 tests); `npm run typecheck` passes. Batches were sized by free memory (3 files from
    1,000 MB, 2 from 850, 1 from 650); twice a run stopped for memory and went on from the next file.
- [ ] T077 The review round. With the learner's yes, a review-only Codex pass on a secret-free copy,
  with every tool disabled, from an empty folder. Fix what holds up, test first, and record the round
  in NOTES.md.
  - Not run (2026-12-12): with the deadline near and the week's usage nearly spent, the round was left
    out; the learner can run it later. Every test and the live checks passed instead.
- [X] T078 The hand-off scan of the step folder and `specs/step-15-events/`: NUL bytes, invisible
  characters, secrets, account IDs and emails.
  - Done 2026-12-12: no NUL byte, and no invisible character except the three intentional ones
    already in step 14 (U+FEFF in `src/retrieval/split.ts` and `test/split.test.ts`, U+2028 in
    `test/widgets/budget.test.ts`). The secret scan found only test fixtures and placeholders.
- [X] T079 Bring `plan.md` ("Changed while building") and this file up to date.
  - Done 2026-12-12.
- [X] T080 Offer the learner options for their Reflection, and remind them of the project defence
  video, since step 15 is a milestone. The words and the video are theirs.
  - Done 2026-12-11: the learner chose one line of each three; they are in NOTES.md. The defence
    (step 15 is a milestone) is the learner's to record; its link goes in NOTES.md.
- [ ] T081 The hand-off: a short summary, then ask the learner whether to commit, tag and push. It is
  their call.
  - The commit holds step 15, with step 14's post-push records and PHR 157. PHRs 109 and 110 are kept
    out.
  - The tag is `step-15-done`, pushed to the fork's origin.

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: none. Step 14's committed folder is the source.
- **Foundational (Phase 2)**: after Setup. Blocks every story.
- **US1 (Phase 3)**: after Foundational. It is the MVP.
- **US2 (Phase 4)**: after US1, because it uses US1's outbox, poll and delivery.
- **US3 (Phase 5)**: after US1, and done after US2, so the relay covers both events.
- **US4 (Phase 6)**: after US3. The ledger changes the consumer US3 gave retries.
- **US5 (Phase 7)**: after US4, once delivery is complete.
- **US6 (Phase 8)**: after US1, and done after US5. Its cross-tenant attempt joins US5's suite.
- **US7 (Phase 9)**: after US6, because it changes the fallback's text.
- **US8 (Phase 10)**: after every other story, and the learner's yes.
- **Polish (Phase 11)**: after US8, except T076 to T079, which can run before the live setup.

### Within each story

- The failing tests come first, and are seen to fail.
- **Order of the code**:
  - the pure modules (`catalog`, `cursor`, `url`, `sign`, `subscription`) before `outbox`;
  - `outbox` before `publish` and the methods;
  - `send` before `subscribe` and the consumer.
- Test files run one at a time, never two Vitest runs at once.

### Parallel opportunities

- **Phase 2**: T007, T008, T010, T011, T013 to T017, T019, T021 and T022 are different files.
- **US1**: T025 to T028 together.
- **US2**: T037 to T039 together.
- **US3**: T044 to T046 together.
- **US4**: T050 beside T051.
- **US5**: T055 beside T056.
- **US6**: T059 beside T060.
- Writing files can be parallel; running tests never is (one Vitest run at a time).

### Parallel example: User Story 1

```text
Write together (different files):
  T025 test/events/raise.test.ts
  T026 test/events/poll.test.ts
  T027 test/events/subscribe.test.ts
  T028 test/events/delivery.test.ts
Then run them one file at a time, and see each fail.
```

## Implementation Strategy

1. **MVP**: Phases 1 to 3. A member hears about a new order by poll or by webhook. Stop and check it
   with the events client and the Inspector.
2. **The README's core**: Phases 4 to 6. The threshold event, the outbox's guarantees (relay,
   retries, set aside), and duplicates ignored.
3. **Proof**: Phase 7. The cross-tenant suite and removal.
4. **The fallback and next steps**: Phases 8 and 9.
5. **Live**: Phase 10, after the learner's yes. Then Phase 11.
