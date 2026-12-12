# Contract: publishing and delivering events

The outbox to the queue to each subscriber's webhook (research R7 to R12). Poll doesn't use any of
this: it reads the outbox directly.

## Raising (inside the change's transaction)

`recordOrderEvents(db, ctx, order)` is called by `saveOrder` after `createOrder`, in the same
`withTenant(..., "write")` transaction:

1. The company's next `seq`, then an insert of `order.created` with the order's number, date, total,
   currency and customer name.
2. If the order's month is the current UTC month: the month's revenue and the playbook's
   `monthly_revenue_target`.
3. If the target is set and the revenue is at or above it, and no row has
   `sales.threshold_reached:<month>:<target>`: the next `seq`, then an insert of the threshold event.
4. It returns the new events' IDs.

`applyBatch` (imports) runs steps 2 and 3 only, once per batch, after its orders (FR-012).

## Publishing

- **Fast path**: right after commit, the request sends one message per new event. A failed send is
  logged as `event.publish_failed`, and the request still answers normally.
- **Relay** (cron `7 * * * *`, actor `service:outbox-relay`), per company found in D1:
  - Re-send unpublished events that aren't set aside and are older than 2 minutes, up to 100 a run.
  - Delete events older than 30 days (the restrictive policy allows nothing else).
  - Log one line per company: `{ org, actor, event: "outbox.relay", resent, deleted }`.

## The message (`learn-mcp-step-15-events`)

```json
{ "v": 1, "envelope": { "orgId": "…", "userId": "…", "requestId": "…" }, "event_id": "uuid", "continued": 0 }
```

Strict schema: a message that fails it is logged and acknowledged.

**Queue settings**:

- `max_batch_size: 1` and `max_concurrency: 1`: one event at a time on the free compute.
- `max_retries: 4`, with delays of 30, 60, 120 and 240 seconds, set by the code.
- Dead-letter queue: `learn-mcp-step-15-events-dlq`.

`src/events/queue-names.ts` repeats the names and the retries. `test/build/queue-config.test.ts`
fails if they differ from `wrangler.jsonc`.

## The consumer, per message

1. The schema.
2. `resolveTier` for the envelope's company.
3. `withTenant(write)`:
   `UPDATE event_outbox SET published_at = coalesce(published_at, now()) WHERE org_id = $1 AND event_id = $2 AND set_aside_at IS NULL RETURNING …`.
   No row means acknowledge.
4. The company's current members from D1.
5. For each member, `claimDeliveries(event)` on their `UserState` gives their due subscriptions,
   leased for 60 seconds.
6. For each due subscription:
   - the URL checks again;
   - a signed POST;
   - `recordDelivery` with `delivered`, or the failure's reason.
7. **The outcome**:
   - Every claimed delivery is done or final: acknowledge.
   - Any failure that may pass: `retry({ delaySeconds })`.
   - Past 15 sends: send a continuation (`continued + 1`, at most 20) and acknowledge.

**The dead-letter consumer**:

- Marks the event `set_aside_at = now()`, with `set_aside_reason = "delivery failed after 5 tries"`.
- Marks the leased or failed ledger entries `failed`.
- Logs `event.set_aside` and acknowledges.

## URL rules (at subscribe, before the handshake, and before every delivery)

- An absolute `https:` URL, with no user name or password, and at most 2,048 characters.
- **The host**:
  - A domain name with a dot.
  - Not an IP address.
  - Not `localhost`, `*.localhost`, `*.local`, `*.internal` or `*.home.arpa`.
- **What the name resolves to**: DNS over HTTPS (A and AAAA) returns at least one address, and every
  address is globally routable (research R10 lists the refused ranges).
- **Each request**: `redirect: "manual"`, and any 3xx is a failure. A 5-second timeout. At most 4 KiB
  of an answer is read.

## The webhook request

```http
POST <url>
Content-Type: application/json
webhook-id: msg_<24 random bytes, base64url>
webhook-timestamp: <unix seconds>
webhook-signature: v1,<base64 HMAC-SHA256(secret bytes, webhook-id + "." + webhook-timestamp + "." + body)>
X-MCP-Subscription-Id: sub_<32 hex>

{"eventId":"uuid","name":"order.created","timestamp":"2026-12-11T09:30:00.000Z","data":{…},"cursor":"<opaque>"}
```

- The secret bytes are the base64 after `whsec_`.
- `webhook-id` is the same on every try of one delivery. The timestamp and signature are new each time.
- For 10 minutes after a refresh changed the secret, `webhook-signature` carries two signatures,
  space-separated: `v1,<with the new secret> v1,<with the old one>`. A receiver accepts either.
- **The body's `cursor` is a safe watermark**, as the extension's text requires: a position at or
  before which every event of this name the subscription was handed has been acknowledged or given up
  on. It never includes the event being sent, so a receiver that persists it skips nothing, even when
  retries arrive out of order. The delivery ledger (US4) computes it; before the ledger, it is the
  subscription's start position, which is always safe. It has the poll cursor's form, so a client can
  catch up with `events/poll` from it.

**Outcomes**:

| Answer | Result | Retry |
|---|---|---|
| 2xx | `delivered` | no |
| 410, 413 | `failed` (final for this event; the subscription stays) | no |
| other 4xx | `failed`, `http_4xx` | yes |
| 3xx | `failed`, `http_4xx` (never followed) | yes |
| 5xx | `failed`, `http_5xx` | yes |
| timeout, refused, TLS | `failed`, its reason | yes |
| URL check failed | `failed`, `connection_refused` | yes, and checked again next time |

## The handshake (inside `events/subscribe`)

- **The request**: the same request shape, with the body `{"type":"verification","challenge":"<32 random bytes, base64url>"}`
  and `webhook-id: msg_verification_<random>`.
- **Accepted**: a 2xx JSON answer whose `challenge` equals the nonce, compared in constant time.
- **Anything else**: `CallbackEndpointError`.
  - A redirect or a wrong or missing echo is `challenge_failed`.
  - Otherwise the reason is `timeout`, `connection_refused`, `tls_error`, `http_4xx` or `http_5xx`.

## Logs

- Each line starts with `org`, then `request`, then the `event` name (`event.published`,
  `event.delivered`, `event.delivery_failed`, `event.set_aside`, `outbox.relay`), plus `event_id` and
  `subscription`.
- Never: a URL's path or query, a secret, a signature, or event content.
