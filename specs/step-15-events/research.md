# Research: Step 15 Events

**Sources read for this plan (2026-12-11)**:

- The step README, except the Practice questions (lines 118 to 218, never opened).
- The Events overview (`modelcontextprotocol.io/extensions/events/overview`).
- SEP-3415, the Events extension (`modelcontextprotocol.io/seps/3415-events-extension.md`), almost all
  of it word for word. About 74 characters near offset 119,800 were not read.
- The client support matrix (`modelcontextprotocol.io/extensions/client-matrix`).
- Cloudflare's Workers limits page, through Context7.
- Step 14's code.

**Not read**: the extension's GitHub repo (`modelcontextprotocol/ext-events`, the current normative text
under `specification/beta/events/`). Fetching it was refused, so it wasn't tried again. The SEP calls
itself "a historical record of the design as accepted", so later changes may be missing (Risks in
plan.md).

## R1. What the Events extension asks of a server

**Decision**: build to SEP-3415, which is Final, with the extension in Beta. Use the version that goes
with MCP 2026-07-28. The server declares the extension, answers the four methods it offers, and
returns the SEP's errors.

- **Declaring it**: `server/discover` returns
  `capabilities.extensions["io.modelcontextprotocol/events"]: {}`. Leaving out `listChanged` means
  false, because the two events never change at run time. A client may declare the extension on each
  request in `_meta["io.modelcontextprotocol/clientCapabilities"]`. The server doesn't require that,
  because poll and webhook both work without it.
- **The methods**:
  - `events/list` returns the event types.
  - `events/poll` returns the events after a cursor.
  - `events/subscribe` and `events/unsubscribe` handle webhooks.
  - `events/stream` (push) is answered `Unsupported` (R3).
  - There is no method that lists subscriptions: "The client owns its list of subscriptions."
- **An event (occurrence)**: `eventId`, `name`, `timestamp` (ISO 8601), `data` (matches the type's
  `payloadSchema`), and, for push and webhook, `cursor`.
  - Deduplication is per subscription, by `eventId`.
  - Poll is in order within a subscription.
  - Webhook ordering is best effort, by `timestamp`.
- **Errors** (the SEP's table; the codes are provisional, after the three already used):

  | Name | Code | When |
  |---|---|---|
  | `InvalidParams` | `-32602` | arguments, cursor, URL or secret not valid |
  | `NotFound` | `-32023` | `data.kind`: `"event"` or `"subscription"` |
  | `Forbidden` | `-32024` | access gone (only in the `terminated` signal here; R12) |
  | `ResourceExhausted` | `-32025` | `data.limit`, `data.max` |
  | `Unsupported` | `-32026` | `data: { feature: "deliveryMode", value: "push" }` |
  | `CallbackEndpointError` | `-32027` | webhook only; `data.reason` from a fixed list |

  Step 14's Tasks gate already uses `-32021`.
- **Rationale**: these are the SEP's MUSTs for a server that offers poll and webhook. Anything optional
  is left out unless the spec needs it.
- **Alternatives**: a custom `subscribe_to_events` tool. This was rejected, because the step is about
  the standard extension. The fallback tool covers clients without it (R14).

## R2. Client support, and how to see it live

**Decision**: test each client as it really is. The fallback tool is the path for anything the client
doesn't do. A small script polls the live server, which proves events arrive end to end even where no
client supports the extension.

- **What the matrix shows**:
  - The page has no date. It says "Most of these implementations predate SEP-3415 reaching Final".
  - The Events cell is blank for Claude (web), Claude Desktop and Claude Code.
  - The Events cell says "Webhook" for ChatGPT.
  - The README's support note says the same as of November 2026.
- **claude.ai**: no Events support. The model calls `list_recent_events` after an order and after the
  threshold is crossed. NOTES.md records the support status with the date.
- **ChatGPT**:
  - If it calls `events/subscribe` with its own webhook URL, `wrangler tail` shows the call. The
    handshake and a real delivery then prove the webhook path.
  - If it doesn't, the fallback tool and a support note are used, as in step 14.
- **The script**: `scripts/live-events.mjs`, outside the Worker. It signs in a made-up account, calls
  `events/poll`, places an order, and polls again until `order.created` arrives (SC-001). It never
  prints a token.

## R3. Which delivery modes the server offers

**Decision**: offer **poll and webhook** for both events. Answer `events/stream` with `Unsupported`.

- **Poll**:
  - The SEP says it "works for stateless and serverless servers with no outbound HTTP and no
    long-lived connections".
  - This server is stateless (`createMcpHandler`, with nothing kept between requests). Each poll is
    one read under the rules.
  - It needs no subscription state.
- **Webhook**:
  - It is the only mode ChatGPT lists.
  - The README's URL checks are written for it.
  - It needs state held by the server (R9) and outbound requests (R10 and R11), which the Worker can
    do from its queue consumer.
- **Push**:
  - The SEP says "A serverless server cannot push". Push "has to keep a connection per subscription,
    which scale-to-zero and connection-capped deployments cannot do."
  - A Worker request could hold an SSE stream, but an event raised by another request would then need
    a Durable Object that holds open streams. That is a different design, which no listed Claude or
    ChatGPT build would use.
- **Alternatives**: all three modes (rejected: push, as above); webhook only (rejected: poll is the
  stateless mode and costs one query a call).

## R4. What the installed SDK gives

**Decision**: build the extension from the SDK's public pieces, as step 14 built Tasks. Add no new
package.

- `@modelcontextprotocol/server` 2.4.0 has no Events code: no file in `node_modules/@modelcontextprotocol`
  names the extension. The SEP says TypeScript SDK support is still in review (typescript-sdk#3209,
  under experimental `ext/events` subpaths).
- `server.server.registerCapabilities({ extensions: { [EVENTS_EXTENSION]: {} } })`, and
  `setRequestHandler(method, { params, result }, handler)` with Zod schemas for `events/list`,
  `events/poll`, `events/subscribe`, `events/unsubscribe` and `events/stream`. These are the calls
  `src/tasks/extension.ts` uses.
- Errors are thrown as the SDK's protocol errors with the SEP's code and `data`, as step 14 returns
  its task errors.
- **To check first in implement**: whether the SDK's Streamable HTTP layer validates the 2026-07-28
  `Mcp-Method` and `Mcp-Name` headers for custom methods (`HeaderMismatch`, `-32020`). A raw request
  test proves it either way (Risks).

## R5. The two events and their content

**Decision**: small payloads that carry IDs and amounts. Each is defined by one Zod schema, which gives
the type, the check before insert, and the `payloadSchema` (`z.toJSONSchema`).

- **`order.created`**:
  - `{ order_id, order_date, total, currency, customer_name }`.
  - `order_id` is the company's order number, which `list_orders` shows.
  - `total` is text with two decimals, as every amount on this server.
  - `customer_name` is cut to 100 characters, with control characters removed.
  - No email, phone, address, city or order lines (FR-005).
- **`sales.threshold_reached`**: `{ month, total, threshold, currency }`, with `month` as `YYYY-MM`.
- **Each event type's `inputSchema`**: an empty strict object (`{}`). There are no filters, so
  `arguments` must be `{}`, and anything else is `InvalidParams`.
- **Each description**:
  - says the content is the company's data, not instructions (FR-008);
  - says what to do next (FR-025, R15);
  - says the event is never taken back.
- **Rationale**: the SEP asks for minimal payloads that let the client triage, then fetch full content
  with tools. Amounts as text keep the cents exact.

## R6. The monthly threshold

**Decision**: the threshold is the company playbook's **`monthly_revenue_target`** (step 10).

- **Where it is**:
  - It is already `numeric(14,2)`, above zero or null, per company, in the company's own database.
  - Only an admin may set or clear it, with `update_company_playbook`.
  - It is read without a cache, so the transaction that places an order reads the current value
    (`playbookFrom(db)`).
- **The month's total**: the same as `get_sales_summary` counts.
  - It is `sum(quantity × unit_price)` over the month's orders and their lines, by `order_date`, as
    `monthly_revenue` does in `src/sales/questions.ts`.
  - The model sees the same number in the event and in the chart.
- **Only the current month (UTC)** raises the event, the UTC month the server's periods already use.
  An order dated in an earlier month still counts for that month, but raises nothing, because the
  event is news about this month. This also keeps an import of past orders from raising events for
  old months.
- **Not used**: step 07's `sales_threshold` setting. It is the per-order line above which
  `list_orders` marks an order large, not a monthly target.
- **Alternatives**: a new `monthly_sales_threshold` setting (rejected: a second target beside the
  playbook's would disagree with the company-playbook skill).

## R7. The transactional outbox

**Decision**: a table `public.event_outbox` in each company database (the shared one and Saffron's).
It is written in the same transaction as the change that caused the event, and it is also the event
log that poll and `list_recent_events` read (data-model.md).

- **`order.created`**:
  - `saveOrder` (`create_order`, and `submit_draft` through it) calls `recordOrderEvents(db, ctx, order)`
    inside its write transaction, after `createOrder`.
  - If the order rolls back, the event goes with it.
  - If the order commits, the event is saved.
- **`sales.threshold_reached`**:
  - The same call, and an import batch's transaction (`applyBatch`), check the current month.
  - When the total is at or above the target and no event exists for that month and target, one is
    added with the key `sales.threshold_reached:<YYYY-MM>:<threshold>`.
  - `UNIQUE (org_id, dedup_key)` is the backstop. A new target or a new month gives a new key, so it
    raises again (FR-011).
- **Imports**: raise only the threshold event, never `order.created` per row (FR-012).
- **Order, per company**:
  - Every event gets the next number from `event_sequences`, one counter row per company. It is
    updated in the same transaction (`INSERT … ON CONFLICT DO UPDATE … RETURNING`).
  - The row lock is held to commit, so numbers commit in order. A reader that saw number 7 never
    finds a 6 committed later.
  - The writers already hold the company's order lock (`LOCK_ORDER_NUMBERS`) anyway.
  - The counter never goes back, even when old events are deleted.
- **Why not one global sequence**: a `bigserial` shared by every company in the shared database would
  let a company read, from the gaps in its own cursors, how many events other companies raise. That
  is a small cross-tenant leak, and per-company numbers have none.
- **Why the threshold record isn't in a Durable Object** (the README: "Decide where subscriptions and
  threshold state live"):
  - A Durable Object can't join the Postgres transaction.
  - Marked "sent" before commit, a rolled-back order would lose the month's event.
  - Marked after commit, a failed mark would let the next order raise a second one.
  - So the record of which month and target raised an event lives in the outbox row itself, atomic
    with the order. NOTES.md explains the trade-off.
- **Cost to `create_order`**: three or four more statements in the open transaction (the counter, one
  insert, the month's total, maybe one more insert), well under SC-002's 1 second.

## R8. Publishing through the queue

**Decision**: publish in two ways. A fast path right after commit, and an hourly relay that picks up
anything the fast path missed.

- **Fast path**:
  - After `withTenant` commits, the request sends one message per new event to
    `learn-mcp-step-15-events`: `{ v: 1, envelope, event_id }`, with no payload. The consumer reads the
    content under the rules, so no customer name ever sits in a queue.
  - A failed send is logged and left to the relay. The order's answer never waits on a delivery.
- **Relay** (cron `7 * * * *`, under its own service identity `service:outbox-relay`):
  - It reads the companies from D1 and each one's tier with `resolveTier`.
  - For each company, it re-sends events that are unpublished, not set aside and more than 2 minutes
    old, up to 100 a run.
  - It deletes events more than 30 days old.
  - Its log lines name the service, not a person (AGENTS.md: work with no person behind it).
- **Hourly, not every minute**:
  - On Neon's free plan a compute suspends after 5 idle minutes, so each relay run keeps one compute
    awake about 5 minutes.
  - Hourly, that is about 15 compute-hours a month for each of the two databases.
  - Every few minutes would keep both computes awake around the clock and pass the free allowance.
  - A lost fast-path send is rare (a failed `send()` or an evicted isolate between commit and send),
    so an hour's delay for that case is the price.
- **Free-plan room**: 1 of the account's 5 cron triggers; 4 queues in all for the step.
- **Alternatives**:
  - Send before commit (rejected: a queue outage would then fail orders).
  - A Durable Object alarm as the relay (rejected: nothing can schedule it in the same transaction,
    so it misses the same crash).

## R9. Where subscriptions live

**Decision**: per person, in each user's **`UserState`** Durable Object (`org:<orgId>:user:<userId>`,
step 11), as the README's "What you will build" describes.

- **What the object holds**: the person's webhook subscriptions, each with its verified URL and the
  client's secret, plus the ledger of the events it has delivered. These are stored under the
  synchronous KV API, beside the draft and the change limit.
- **Fan-out**:
  - The consumer lists the company's **current** members from D1, then asks each member's object for
    its due deliveries.
  - A removed member isn't on the list, so a removal stops deliveries at the next event with no
    separate check (FR-016, authority at run time).
  - `remove_member` also clears the removed person's subscriptions, as a best effort, so a later
    re-invitation doesn't revive them. The subscription TTL bounds it in any case.
- **The trade-off (for NOTES.md)**:
  - Per user is simple and keeps each person's state in their own object, named from the verified
    token.
  - A company-wide event, though, touches every member's object: one call each.
  - One object per company would fan out in one call, but it would hold every member's subscriptions
    and secrets in one place, and would need its own membership check.
  - At bootcamp size (a few members), per user costs a handful of internal calls an event, against
    the free plan's 1,000 internal subrequests. Past a few hundred members, a per-company index object
    would be the change.
- **Poll needs no subscription**: the client keeps its cursor.

## R10. Webhook URL checks

**Decision**: check each URL in the server, when given and again right before every request (the
handshake and each delivery). These are the README's three rules, plus the step 04 client-document
fetcher's host rules.

- **https only**, with no user name or password in the URL.
- **A host name, not an IP address.** A real domain with a dot; not `localhost`, `*.localhost`,
  `*.local`, `*.internal`, `*.home.arpa` or a one-word name. This is the same as `checkedUrl` in
  `src/auth/client-document-fetch.ts`.
- **What the name resolves to**:
  - DNS over HTTPS (`cloudflare-dns.com/dns-query`, A and AAAA, JSON) must return at least one
    address.
  - Every address must be globally routable. Refused: `0.0.0.0/8`, `10/8`, `100.64/10`, `127/8`,
    `169.254/16`, `172.16/12`, `192.0.0/24`, `192.0.2/24`, `192.168/16`, `198.18/15`,
    `198.51.100/24`, `203.0.113/24`, `224/4` and above; `::/128`, `::1`, `::ffff:0:0/96`
    (IPv4-mapped), `64:ff9b::/96`, `100::/64`, `2001:db8::/32`, `fc00::/7`, `fe80::/10`, `ff00::/8`.
    These come from the IANA special-purpose registries, as the SEP asks.
- **No redirects followed**: `redirect: "manual"`, and any 3xx is a failure.
- **5 seconds** per request; the challenge's answer is read up to 4 KiB.
- **What is left**:
  - A Worker can't pin the address it checked, so a name that changes its DNS between the check and
    the request (DNS rebinding) isn't fully closed.
  - That is safe while this Worker has no Workers VPC binding, the one way a Worker reaches a private
    network, as step 04's review recorded. It goes in NOTES.md's known limits.
- **Testing**: the checks, the resolver and the sender take an injected `fetch`, as
  `createClientDocumentFetch` does, so tests touch no network.

## R11. Signing, and the handshake

**Decision**: Standard Webhooks, as the SEP profiles it.

- **The secret**:
  - The client gives `whsec_` plus base64 of 24 to 64 random bytes. Anything else is
    `InvalidParams`.
  - The server never makes one, never logs it and never returns it.
- **Each request's headers**:
  - `webhook-id` is `msg_` plus 24 random bytes in base64url. It is made once per delivery, reused on
    retries, and never derived from `eventId`. Control messages use `msg_<type>_<random>`.
  - `webhook-timestamp` is in Unix seconds and is new on every try.
  - `webhook-signature: v1,<base64 HMAC-SHA256(secret, id + "." + timestamp + "." + body)>`.
  - `X-MCP-Subscription-Id` carries the subscription ID.
  - `Content-Type: application/json`.
- **The subscription ID**: `sub_` plus 32 hex characters of SHA-256 over the canonical key: the
  company, the person, the URL, the event name and the arguments.
  - It is deterministic, as the SEP asks, and never accepted as input.
  - Two companies, or two people, never share one.
- **The handshake**:
  - It happens inside `events/subscribe`, for a new subscription, or a URL not yet verified for this
    person: a signed `{"type":"verification","challenge":"<nonce>"}`.
  - The endpoint must answer 2xx with `{"challenge":"<nonce>"}`, compared in constant time.
  - Otherwise the call fails with `-32027` and a reason: `challenge_failed`, `timeout`,
    `connection_refused`, `tls_error`, `http_4xx` or `http_5xx`. A redirect counts as
    `challenge_failed`.
  - Verification is kept per person and URL while a subscription to it lives.

## R12. Delivering, retrying, and duplicates

**Decision**: the consumer sends; each member's object keeps the delivery ledger.

- **Per message**:
  1. The schema.
  2. The tier, fresh.
  3. One write statement: mark the event `published_at` and read it back under the rules. If it's
     missing, acknowledge.
  4. The current members from D1.
  5. For each member, `claimDeliveries(event)` returns their unexpired subscriptions to that event
     that are not yet delivered and not leased, and leases each one for 60 seconds.
  6. The URL is checked again, and the event is signed and sent.
  7. `recordDelivery` stores `delivered`, or a failure, with its reason.
- **Duplicates**:
  - A message delivered twice finds the ledger saying `delivered`, or leased, and sends nothing
    (FR-014).
  - The one gap is a receiver that accepted a delivery just before the consumer died. Its retry has
    the same `webhook-id` and `eventId`, which Standard Webhooks receivers deduplicate.
- **Retries**:
  - The queue allows 4 retries (5 tries) with delays of 30, 60, 120 and 240 seconds, about 7.5
    minutes in all. That is within the SEP's "3 to 5 attempts … no more than 10 to 15 minutes".
  - A `410` or `413` ends that subscription's delivery of that event with no retry, and doesn't end
    the subscription.
- **Set aside**:
  - When the tries run out, the dead-letter consumer marks the event `set_aside_at` with the reason,
    and acknowledges it.
  - The event stays readable by poll and `list_recent_events` (FR-013).
- **Budget**:
  - The free plan allows 50 external subrequests per invocation.
  - A send costs one; each new host costs two DNS lookups, cached for the invocation.
  - The consumer stops at 15 sends and enqueues a continuation of the same message (not a retry, at
    most 20 in a chain). The ledger makes the continuation skip what is done.
  - Each person may have at most 4 webhook subscriptions (two events, two URLs).
  - Sends go one at a time, within the free plan's 6 open connections.
- **Revoked access**:
  - A removal stops deliveries at the next event, because fan-out covers only current members.
  - `remove_member` clears the person's subscriptions with one call to their object, with no network
    request, so the tool stays fast.
  - The SEP's webhook `terminated` message isn't sent. The removed person's client learns at its next
    refresh, which the `/mcp` guard refuses because they are no longer a member. This goes in NOTES.md's
    known limits.
- **Ledger retention**: entries are kept 7 days, trimmed by the object when it handles a delivery.

## R13. Poll and cursors

**Decision**: `events/poll` reads `event_outbox` under the rules, by the company's sequence number.

- **The cursor**: base64url of `{"v":1,"s":<seq>,"t":<ms when issued>}`. It is opaque to clients and
  checked with Zod; a bad one is `InvalidParams`.
- **`cursor: null`**: starts from now. It returns no events and the cursor at the newest event.
- **Otherwise**: the events after `s`, oldest first.
  - `maxEvents` defaults to 50, at most 100.
  - `hasMore` is true when more wait.
  - `nextPollMs` is 10,000.
  - `truncated` is true when the cursor is older than the 30-day window, or when `maxAgeMs` left
    some events out.
- **Committed but not yet published**: poll sees such events. They are facts already, and poll doesn't
  depend on the queue.
- **A cursor from another company** gives only the caller's own events after that number, which leaks
  nothing (R7).
- **Webhook subscribe with a cursor**: there is no webhook replay. `truncated` is true when the cursor
  is behind the newest event, and the client catches up with `events/poll` from the same cursor.
  Replay is optional per the SEP.

## R14. The fallback tool

**Decision**: `list_recent_events`, which is read-only and open to any member or admin.

- **Input**: an optional `name` (one of the two), an optional `cursor` (from the last page), and an
  optional `limit` (1 to 50, default 20). The input is strict, so `org_id` or `user_id` is refused.
- **Output**: the same rows poll reads, newest first: `eventId`, `name`, `timestamp`, `data`, plus
  `next_cursor`.
- **The text**: one line per event, saying what to do next (R15).
- **Window**: 30 days (FR-023 asks for at least 7).
- **Contract**: contracts/list-recent-events.md.

## R15. From an event to a task or a screen

**Decision**: the next step travels with the event, in the description and in the fallback tool's
text. NOTES.md shows one flow.

- **`sales.threshold_reached`**: start `generate_sales_report` with `start_month` and `end_month` set
  to the event's month (step 14's task, or `start_sales_report` without Tasks), or show the sales
  chart with `get_sales_summary` for that month (its screen).
- **`order.created`**: show the order with `list_orders` (its screen).
- **The example flow**:
  1. The threshold is crossed.
  2. ChatGPT's webhook gets the event, or claude.ai lists it.
  3. The model opens the chart for the month.
  4. The model offers the month's report task.
- **The SEP's rule**: receiving an event doesn't authorize acting, so each next step is an ordinary
  tool call under the caller's role.

## R16. Testing events in the Workers runtime

**Decision**: the step 12 and 14 test patterns, plus injected outbound requests.

- **The consumer**: `createMessageBatch` and `getQueueResult` from `cloudflare:test`, as
  `test/helpers/imports.ts` does. The events consumer takes an injected transport (`fetch`, and the
  resolver built on it).
- **The relay**: called directly, and once through `scheduled` with `createScheduledController`.
- **`events/*`**: raw 2026-07-28 requests, as `test/helpers/tasks-client.ts` sends.
  - `events/subscribe` reaches the network only for the handshake. Its test uses an endpoint at a
    test host that the injected transport answers.
  - The transport is chosen by a module-level factory that only tests replace (the step 04 fetcher's
    pattern). Nothing in `env` switches it.
- **Both tiers**: the existing fixtures (a shared-tier company and Saffron's dedicated database).
- **One file per run**, as always on this machine.

## R17. The copy and the resources

**Decision**: copy step 14 into `step-15-events/` per AGENTS.md "Copying a step".

- **Step 15's own resources**:
  - Worker `learn-mcp-step-15`.
  - D1 `learn-mcp-step-15-auth`.
  - A KV namespace.
  - Neon branch `step-15` from `step-14` in `learn-mcp-2`.
  - Two Hyperdrive configurations (the shared branch and Saffron's database, as step 14 set them up).
  - Its own `USER_STATE` namespace.
  - Queues `learn-mcp-step-15-order-imports` and its dead-letter queue, plus the new
    `learn-mcp-step-15-events` and `learn-mcp-step-15-events-dlq`.
  - Workflow `learn-mcp-step-15-sales-report`.
  - One cron trigger.
- **Migration**: `db/migrations/0019_event_outbox.sql`, on every tenant database.
- **No new npm package.**
- **Before anything new**: the type check and every step 14 test pass on the copy (FR-002).
